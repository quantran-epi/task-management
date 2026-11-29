import { chromium } from '@playwright/test';
const BASE = 'http://127.0.0.1:4185/task-management/';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const context = await browser.newContext({ viewport: { width: 1400, height: 900 } });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.addInitScript(() => {
  window.localStorage.setItem('taskmate_workbench_layout_v3', JSON.stringify({
    state: { leftActiveId: 'ai_staff', rightActiveId: null, bottomActiveId: null,
      openTabs: [{ id: 'ai_office_game', title: 'AI Office 3D', viewType: 'ai_office_game', closable: true, pinned: false }],
      activeTabId: 'ai_office_game' }, version: 0 }));
});
await page.goto(BASE);
await page.waitForTimeout(1800);
const opener = page.getByLabel('Mở AI Office 3D');
if (await opener.count()) {
  await opener.first().click();
  await page.waitForTimeout(1800);
}
const result = await page.evaluate(() => {
  const q = (s) => document.querySelector(s);
  const text = (s) => q(s)?.textContent?.trim() ?? '';
  const rail = q('.ai-office-game__leader-rail');
  const hud = q('.ai-office-game__flow-hud');
  const delegate = q('.ai-office-game__delegate');
  const rect = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; };
  return {
    game: Boolean(q('.ai-office-game')),
    hud: text('.ai-office-game__flow-hud'),
    rail: text('.ai-office-game__leader-rail'),
    delegate: text('.ai-office-game__delegate'),
    disabled: delegate?.disabled ?? null,
    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    hudRect: rect(hud), railRect: rect(rail),
    fps: window.__aiOfficeGame?.metrics().fps ?? null,
  };
});
await page.screenshot({ path: '.planning/quick/261129-v3o-office-flow-v3-ceo-leader-delegate/v3o-1400.png' });
console.log(JSON.stringify({ result, errors }, null, 2));
await context.close();
await browser.close();
