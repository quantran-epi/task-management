import { chromium } from '@playwright/test';
import { assertApprovedModel, ENDPOINT, TOKEN, MODEL } from './lib.mjs';
assertApprovedModel();
const BASE = 'http://localhost:5173/task-management/';
const out = { steps: [] };
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const context = await browser.newContext({ viewport: { width: 1600, height: 950 } });
const page = await context.newPage();
const pageErrors = []; page.on('pageerror', (e) => pageErrors.push(e.message));
const shot = (n) => page.screenshot({ path: `.planning/quick/261130-q5y-fix-to-n-b-finding-m-phase-2-task-1-unif/uat/${n}` });
try {
  await page.addInitScript(() => {
    window.localStorage.setItem('taskmate_workbench_layout_v3', JSON.stringify({
      state: { leftActiveId: 'ai_staff', rightActiveId: null, bottomActiveId: null,
        openTabs: [{ id: 'ai_office_game', title: 'AI Office 3D', viewType: 'ai_office_game', closable: true, pinned: false }],
        activeTabId: 'ai_office_game' }, version: 0 }));
  });
  await page.goto(BASE, { waitUntil: 'load' });
  await page.waitForTimeout(1500);
  await page.evaluate(async ({ ENDPOINT, TOKEN, MODEL }) => {
    await new Promise((resolve, reject) => {
      const open = indexedDB.open('PersonalTaskPlannerDB');
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result;
        const stores = [...db.objectStoreNames];
        const tx = db.transaction(['aiEmployees', 'aiLeads', 'settings'], 'readwrite');
        const now = new Date().toISOString();
        tx.objectStore('settings').put({ key: 'ninerouter_endpoint', value: ENDPOINT });
        tx.objectStore('settings').put({ key: 'ninerouter_api_key', value: TOKEN });
        tx.objectStore('settings').put({ key: 'ninerouter_default_model', value: MODEL });
        if (stores.includes('aiEmployees')) {
          const emp = tx.objectStore('aiEmployees'); emp.clear();
          emp.put({ id: 'emp-q5y-1', name: 'Alpha Dev', role: 'dev', capability: 'code', persona: '', model: 'local', createdAt: now, updatedAt: now });
          emp.put({ id: 'emp-q5y-2', name: 'Beta QA', role: 'qa', capability: 'test', persona: '', model: 'local', createdAt: now, updatedAt: now });
        }
        if (stores.includes('aiLeads')) {
          const lead = tx.objectStore('aiLeads'); lead.clear();
          lead.put({ id: 'lead-q5y', name: 'Luka Lead', role: 'lead', capability: 'plan', persona: '', model: 'local', createdAt: now, updatedAt: now });
        }
        tx.oncomplete = () => resolve(undefined);
        tx.onerror = () => reject(tx.error);
      };
    });
  }, { ENDPOINT, TOKEN, MODEL });
  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(4000);
  out.gameLoaded = await page.locator('.ai-office-game').count();

  await page.locator('.ai-office-game__tag').first().click({ force: true });
  await page.waitForTimeout(600);
  const modal = page.getByRole('dialog', { name: 'Hội thoại Văn phòng AI' });
  await modal.waitFor({ state: 'visible', timeout: 10000 });
  out.modalOpened = true;

  const composer = modal.locator('textarea');
  await composer.fill('Viết 10 đoạn văn ngắn về văn phòng.');
  await modal.getByRole('button', { name: 'Gửi' }).click();
  await page.waitForTimeout(700);
  out.afterFirstSend = {
    stopBtn: await modal.getByRole('button', { name: 'Dừng' }).count(),
    sendDisabled: await modal.getByRole('button', { name: 'Gửi' }).isDisabled(),
    sendEnabledWithDraft: null,
  };
  // Second send while the first is running: game composer stays enabled (queue path).
  await composer.fill('Sau đó liệt kê 5 đồ uống.');
  out.afterFirstSend.sendEnabledWithDraft = !(await modal.getByRole('button', { name: 'Gửi' }).isDisabled());
  await modal.getByRole('button', { name: 'Gửi' }).click();
  await page.waitForTimeout(800);
  out.afterSecondSend = {
    queueHint: await modal.locator('.ai-office-game__chat-actions .ai-office-game__chat-hint').allInnerTexts(),
    logText: (await modal.locator('.ai-office-game__chat-log').innerText()).slice(0, 500),
    stopBtn: await modal.getByRole('button', { name: 'Dừng' }).count(),
  };
  await shot('t4-game-queued.png');

  // Close the modal mid-turn; reopen → state must survive (no abort).
  await modal.getByRole('button', { name: 'Đóng hội thoại' }).click();
  await page.waitForTimeout(3000);
  out.modalClosed = (await page.locator('.ai-office-game__chat-modal').count()) === 0;
  await page.locator('.ai-office-game__tag').first().click({ force: true });
  await page.waitForTimeout(1000);
  const modal2 = page.getByRole('dialog', { name: 'Hội thoại Văn phòng AI' });
  out.reopened = {
    visible: await modal2.isVisible(),
    stopBtn: await modal2.getByRole('button', { name: 'Dừng' }).count(),
    hints: await modal2.locator('.ai-office-game__chat-actions .ai-office-game__chat-hint').allInnerTexts(),
    logText: (await modal2.locator('.ai-office-game__chat-log').innerText()).slice(0, 800),
  };
  await shot('t4-game-reopened.png');

  // Let it finish, then check both answers landed in the transcript.
  const t0 = Date.now();
  let finalLog = '';
  for (;;) {
    await page.waitForTimeout(3000);
    finalLog = await modal2.locator('.ai-office-game__chat-log').innerText();
    const running = await modal2.getByRole('button', { name: 'Dừng' }).count();
    if (!running && Date.now() - t0 > 8000) break;
    if (Date.now() - t0 > 180000) break;
  }
  out.final = { logTail: finalLog.slice(-1200), elapsedMs: Date.now() - t0 };
  await shot('t4-game-final.png');
  out.pageErrors = pageErrors;
} catch (e) {
  out.error = String(e);
  try { await shot('t4-game-error.png'); } catch {}
} finally { await context.close(); await browser.close(); console.log(JSON.stringify(out, null, 2)); }
