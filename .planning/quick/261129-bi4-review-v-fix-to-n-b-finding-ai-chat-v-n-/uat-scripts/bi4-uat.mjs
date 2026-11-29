import { chromium } from 'playwright';

const BASE = 'http://localhost:5199/task-management/#/ai-popout?bi4=1';
let nav = 0;
const OUT = '.planning/quick/261129-bi4-review-v-fix-to-n-b-finding-ai-chat-v-n-';
const VIEWPORTS = [[1280, 800], [768, 800], [375, 720]];
const MODES = ['light', 'dark'];
const results = [];

const browser = await chromium.connectOverCDP('http://127.0.0.1:9333');
const context = browser.contexts()[0];
const page = context.pages().find((p) => p.url().includes('ai-popout')) ?? context.pages()[0];
const errors = [];
page.on('pageerror', (error) => errors.push(String(error)));
page.on('console', (msg) => { if (msg.type() === 'error') errors.push(`console: ${msg.text()}`); });

async function seed() {
  await page.evaluate(async () => {
    const open = indexedDB.open('TaskMateChatWindowDB');
    const db = await new Promise((resolve, reject) => {
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
      open.onupgradeneeded = () => {
        const d = open.result;
        if (!d.objectStoreNames.contains('aiEmployees')) d.createObjectStore('aiEmployees', { keyPath: 'id' });
        if (!d.objectStoreNames.contains('aiSkills')) d.createObjectStore('aiSkills', { keyPath: 'id' });
        if (!d.objectStoreNames.contains('settings')) d.createObjectStore('settings', { keyPath: 'key' });
      };
    });
    const now = new Date().toISOString();
    const clear = (store) => new Promise((resolve, reject) => {
      const request = db.transaction(store, 'readwrite').objectStore(store).clear();
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
    await clear('aiEmployees');
    await clear('aiSkills');
    const put = (store, row) => new Promise((resolve, reject) => {
      const request = db.transaction(store, 'readwrite').objectStore(store).put(row);
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
    await put('aiEmployees', {
      id: crypto.randomUUID(), name: 'Lan Văn Phòng', role: 'Frontend Dev',
      capability: 'React UI', persona: 'Senior Frontend', model: 'model-a',
      createdAt: now, updatedAt: now,
    });
    await put('aiSkills', {
      id: crypto.randomUUID(), name: 'Viết đặc tả',
      description: 'Quy trình đặc tả', body: '# Đặc tả', createdAt: now, updatedAt: now,
    });
    db.close();
  });
}

async function setMode(mode) {
  await page.evaluate((next) => {
    localStorage.setItem('taskmate_theme', next);
    localStorage.setItem('taskmate_palette', 'classic');
  }, mode);
}

async function load() {
  nav += 1;
  await page.goto(`http://localhost:5199/task-management/?nav=${nav}#/ai-popout?bi4=1`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="chat-standalone-panel-switch"]', { timeout: 15000 });
  await page.waitForTimeout(600);
}

async function forceMode(mode) {
  for (let i = 0; i < 2; i += 1) {
    const current = await page.evaluate(() => document.querySelector('.taskmate-workbench-theme')?.getAttribute('data-theme') ?? null);
    if (current === mode) return;
    await page.getByTestId('chat-theme-toggle').click();
    await page.waitForTimeout(400);
  }
}

async function metrics() {
  return page.evaluate(() => {
    const bar = document.querySelector('[data-testid="chat-standalone-panel-switch"]');
    const cs = bar ? getComputedStyle(bar) : null;
    return {
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
      barHeight: bar?.getBoundingClientRect().height ?? null,
      barBg: cs?.backgroundColor ?? null,
      headerBg: (() => {
        const h = document.querySelector('[data-testid="chat-standalone-header"]');
        return h ? getComputedStyle(h).backgroundColor : null;
      })(),
      mode: document.querySelector('.taskmate-workbench-theme')?.getAttribute('data-theme') ?? null,
      themeToggle: !!document.querySelector('[data-testid="chat-standalone-office-theme-toggle"]'),
      gear: !!document.querySelector('[data-testid="chat-standalone-office-settings"]'),
      office: !!document.querySelector('[data-testid="ai-office-view"]'),
      roster: document.body.innerText.includes('Lan Văn Phòng'),
    };
  });
}

async function capture(name) {
  await page.screenshot({ path: `${OUT}/${name}` });
}

await seed();
for (const mode of MODES) {
  await setMode(mode);
  for (const [width, height] of VIEWPORTS) {
    await page.setViewportSize({ width, height });
    await load();
    await forceMode(mode);

    const chatLabel = `chat-${width}-${mode}`;
    const chatMetrics = await metrics();
    await capture(`bi4-${chatLabel}.png`);

    const composer = page.getByLabel('Nội dung tin nhắn trò chuyện AI');
    await composer.fill('nháp sống bi4');
    await page.getByTestId('chat-standalone-panel-office').click();
    await page.waitForSelector('[data-testid="ai-office-view"]');
    await page.getByText('Lan Văn Phòng').first().waitFor({ timeout: 10000 });
    const officeMetrics = await metrics();
    const officeLabel = `office-${width}-${mode}`;
    await capture(`bi4-${officeLabel}.png`);

    const beforeMode = officeMetrics.mode;
    await page.getByTestId('chat-standalone-office-theme-toggle').click();
    await page.waitForTimeout(400);
    const afterToggleMode = await page.evaluate(() => document.querySelector('.taskmate-workbench-theme')?.getAttribute('data-theme') ?? null);

    await page.getByTestId('chat-standalone-office-settings').click();
    await page.getByText('AI Settings · tất cả').first().waitFor({ timeout: 10000 });
    const settingsOpen = await page.getByText('AI Settings · tất cả').first().isVisible();
    await page.getByLabel('Đóng Cài đặt AI').click();
    await page.waitForTimeout(400);

    await page.getByTestId('chat-standalone-panel-chat').click();
    const draft = await composer.inputValue();

    results.push({
      mode, width, height, label: `${chatLabel}/${officeLabel}`,
      chat: chatMetrics, office: officeMetrics,
      afterToggleMode, beforeMode, settingsOpen, draft,
    });
  }
}

console.log(JSON.stringify({ results, errors }, null, 2));
await browser.close();
