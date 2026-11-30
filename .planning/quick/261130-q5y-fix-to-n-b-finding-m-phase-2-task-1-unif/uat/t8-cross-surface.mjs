import { chromium } from '@playwright/test';
import { assertApprovedModel, ENDPOINT, TOKEN, MODEL } from './lib.mjs';
assertApprovedModel();
const BASE = 'http://localhost:5173/task-management/';
const CR_ID = '11111111-1111-4111-8111-111111111111';
const out = {};
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const context = await browser.newContext({ viewport: { width: 1600, height: 950 } });
const page = await context.newPage();
const pageErrors = []; page.on('pageerror', (e) => pageErrors.push(e.message));
const shot = (n) => page.screenshot({ path: `.planning/quick/261130-q5y-fix-to-n-b-finding-m-phase-2-task-1-unif/uat/${n}` });
try {
  await page.addInitScript(() => {
    window.localStorage.setItem('taskmate_workbench_layout_v3', JSON.stringify({
      state: { leftActiveId: 'ai_staff', rightActiveId: null, bottomActiveId: null, openTabs: [{ id: 'ai_office_game', title: 'AI Office 3D', viewType: 'ai_office_game', closable: true, pinned: false }], activeTabId: 'ai_office_game' }, version: 0 }));
  });
  await page.goto(BASE, { waitUntil: 'load' });
  await page.waitForTimeout(1500);
  await page.evaluate(async ({ ENDPOINT, TOKEN, MODEL, CR_ID }) => {
    await new Promise((resolve, reject) => {
      const open = indexedDB.open('PersonalTaskPlannerDB');
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result;
        const now = new Date().toISOString();
        const tx = db.transaction(['settings', 'changeRequests', 'aiEmployees', 'aiLeads'], 'readwrite');
        const s = tx.objectStore('settings');
        s.put({ key: 'ninerouter_endpoint', value: ENDPOINT });
        s.put({ key: 'ninerouter_api_key', value: TOKEN });
        s.put({ key: 'ninerouter_default_model', value: MODEL });
        tx.objectStore('changeRequests').put({ id: CR_ID, name: 'UAT CR', code: 'CR-UAT-001', status: 'Open', type: 'ENHANCEMENT', targets: [], createdAt: now, updatedAt: now });
        const emp = tx.objectStore('aiEmployees'); emp.clear();
        emp.put({ id: 'emp-q5y-1', name: 'Alpha Dev', role: 'dev', capability: 'code', persona: '', model: 'local', createdAt: now, updatedAt: now });
        const lead = tx.objectStore('aiLeads'); lead.clear();
        lead.put({ id: 'lead-q5y', name: 'Luka Lead', role: 'lead', capability: 'plan', persona: '', model: 'local', createdAt: now, updatedAt: now });
        tx.oncomplete = () => resolve(undefined);
        tx.onerror = () => reject(tx.error);
      };
    });
  }, { ENDPOINT, TOKEN, MODEL, CR_ID });
  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(3000);

  await page.waitForTimeout(6000);
  await page.locator('.ai-office-game__tag').first().click({ force: true, timeout: 20000 }).catch(async () => { await page.evaluate(() => { const t = document.querySelector('.ai-office-game__tag'); t?.dispatchEvent(new MouseEvent('click', { bubbles: true })); }); });
  const modal = page.getByRole('dialog', { name: 'Hội thoại Văn phòng AI' });
  await modal.waitFor({ state: 'visible', timeout: 15000 });

  // Game turn parks an approval card.
  await modal.locator('textarea').fill(`Tạo task "GAME-CARD" trong CR ${CR_ID}.`);
  await modal.getByRole('button', { name: 'Gửi' }).click();
  const gameApproval = modal.getByRole('status', { name: 'Xác nhận thay đổi dữ liệu' });
  await gameApproval.waitFor({ state: 'visible', timeout: 120000 });
  out.gameCardParked = true;
  await shot('t8-game-parked.png');

  // Open drawer and type "yes" — must NOT resolve the game card.
  await page.keyboard.press('Alt+3');
  const widget = page.getByTestId('ai-chat-widget');
  await widget.waitFor({ state: 'visible', timeout: 15000 });
  const box = page.getByLabel('Nội dung tin nhắn trò chuyện AI').last();
  await box.click();
  await box.fill('yes');
  await page.keyboard.press('Meta+Enter');
  await page.waitForTimeout(2500);
  // Game card must survive; a new drawer turn may start with "yes" as ordinary text.
  out.afterDrawerYes = {
    gameCardStill: await gameApproval.isVisible().catch(() => false),
    drawerWidgetText: (await widget.innerText()).slice(0, 400),
  };
  await shot('t8-after-drawer-yes.png');

  // Resolve the game card from the game modal itself.
  await page.keyboard.press('Alt+3');
  await page.waitForTimeout(500);
  if (await gameApproval.isVisible().catch(() => false)) {
    await gameApproval.getByRole('button', { name: 'Chấp thuận' }).click();
    out.gameCardApproved = true;
  }
  const t0 = Date.now();
  let stillStop = true;
  for (;;) {
    await page.waitForTimeout(2000);
    stillStop = (await modal.getByRole('button', { name: 'Dừng' }).count()) > 0;
    if (!stillStop && Date.now() - t0 > 5000) break;
    if (Date.now() - t0 > 120000) break;
  }
  const dup = await page.evaluate(async () => new Promise((resolve) => {
    const open = indexedDB.open('PersonalTaskPlannerDB');
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction(['tasks']);
      const rows = [];
      tx.objectStore('tasks').openCursor().onsuccess = (e) => { const c = e.target.result; if (c) { rows.push(c.value); c.continue(); } };
      tx.oncomplete = () => resolve(rows.filter((r) => /GAME-CARD/.test(r.name || '')).map((r) => r.name));
    };
  }));
  out.finalTasks = dup;
  await shot('t8-final.png');
  out.pageErrors = pageErrors;
} catch (e) { out.error = String(e); try { await shot('t8-error.png'); } catch {} }
finally { await context.close(); await browser.close(); console.log(JSON.stringify(out, null, 2)); }
