import { chromium } from '@playwright/test';

export const APP = 'http://localhost:5173/task-management/';
export const ENDPOINT = 'http://localhost:3000';
export const TOKEN = process.env.ANTHROPIC_AUTH_TOKEN;

/**
 * Model policy (coordinator, 2026-11-30): UAT runs ONLY `cc-high` -> `deepseek-v4.1-flash`.
 * `cc-low` and `cc-medium` were remapped to `gemini-3.8-flash-n` (NOT approved) and are
 * banned until the gateway is fixed. Every run MUST go through the guard first:
 *
 *   Q5Y_MODEL=cc-high Q5Y_EXPECT_MODEL=deepseek-v4.1-flash \
 *     node .workspace/automation-tester/scripts/gateway-check.mjs
 */
export const MODEL = process.env.Q5Y_MODEL || 'cc-high';
export const EXPECTED_MODEL = process.env.Q5Y_EXPECT_MODEL || 'deepseek-v4.1-flash';

/** Refuse to run UAT on anything but the approved alias/model pair. */
export function assertApprovedModel() {
  if (MODEL !== 'cc-high' && !process.env.Q5Y_MODEL_EXPLICIT_OK) {
    throw new Error(
      `Refusing to run UAT on model alias "${MODEL}". Only cc-high (deepseek-v4.1-flash) is approved; ` +
        'cc-low/cc-medium now resolve to gemini-3.8-flash-n. Set Q5Y_MODEL_EXPLICIT_OK=1 only with an explicit approval.'
    );
  }
  return { model: MODEL, expected: EXPECTED_MODEL };
}

export const CR_ID = '11111111-1111-4111-8111-111111111111';

export async function launch({ width = 1440, height = 900 } = {}) {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const context = await browser.newContext({ viewport: { width, height } });
  const page = await context.newPage();
  const pageErrors = [];
  const consoleErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  return { browser, context, page, pageErrors, consoleErrors };
}

export async function seed(page) {
  await page.goto(APP, { waitUntil: 'load' });
  await page.waitForTimeout(3000);
  await page.evaluate(async ({ ENDPOINT, TOKEN, MODEL, CR_ID }) => {
    await new Promise((resolve, reject) => {
      const open = indexedDB.open('PersonalTaskPlannerDB');
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result;
        const tx = db.transaction(['settings', 'changeRequests'], 'readwrite');
        const s = tx.objectStore('settings');
        s.put({ key: 'ninerouter_endpoint', value: ENDPOINT });
        s.put({ key: 'ninerouter_api_key', value: TOKEN });
        s.put({ key: 'ninerouter_default_model', value: MODEL });
        const now = new Date().toISOString();
        tx.objectStore('changeRequests').put({
          id: CR_ID, name: 'UAT CR', code: 'CR-UAT-001', status: 'Open', type: 'ENHANCEMENT',
          targets: [], createdAt: now, updatedAt: now,
        });
        tx.oncomplete = () => resolve(undefined);
        tx.onerror = () => reject(tx.error);
      };
    });
  }, { ENDPOINT, TOKEN, MODEL, CR_ID });
  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(3500);
}

export async function openChat(page) {
  await page.keyboard.press('Alt+3');
  const widget = page.getByTestId('ai-chat-widget');
  await widget.waitFor({ state: 'visible', timeout: 15000 });
  return widget;
}

export async function send(page, text) {
  const box = page.getByLabel('Nội dung tin nhắn trò chuyện AI');
  await box.click();
  await box.fill(text);
  await page.keyboard.press('Meta+Enter');
}

export async function snapshot(page) {
  return page.evaluate(() => {
    const q = (sel) => document.querySelector(sel);
    const txt = (sel) => q(sel)?.textContent?.trim() ?? null;
    const widget = q('[data-testid="ai-chat-widget"]');
    return {
      widget: Boolean(widget),
      widgetText: widget?.innerText?.slice(0, 3000) ?? null,
      queueChip: [...document.querySelectorAll('*')].filter(el => el.children.length === 0 && /Đang xếp hàng/.test(el.textContent || '')).map(el => el.textContent.trim()),
      approvalTag: [...document.querySelectorAll('*')].filter(el => el.children.length === 0 && el.textContent.trim() === 'Chờ phê duyệt').length,
      approvalCard: Boolean(q('[data-testid="ai-mutation-approval"]')),
      bodyText: document.body.innerText,
      stopBtn: Boolean(document.querySelector('[aria-label="Dừng sinh phản hồi"]')),
      sendBtn: Boolean(document.querySelector('[aria-label="Gửi tin nhắn"]')),
    };
  });
}

export async function dbDump(page) {
  return page.evaluate(async () => {
    return new Promise((resolve, reject) => {
      const open = indexedDB.open('PersonalTaskPlannerDB');
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result;
        const names = [...db.objectStoreNames];
        if (!names.includes('tasks')) return resolve({ tasks: [], chatMessages: [] });
        const tx = db.transaction(['tasks', 'chatMessages']);
        const tasks = [];
        tx.objectStore('tasks').openCursor().onsuccess = (e) => { const c = e.target.result; if (c) { tasks.push(c.value); c.continue(); } };
        const msgs = [];
        tx.objectStore('chatMessages').openCursor().onsuccess = (e) => { const c = e.target.result; if (c) { msgs.push(c.value); c.continue(); } };
        tx.oncomplete = () => resolve({ tasks, chatMessages: msgs });
      };
    });
  });
}
