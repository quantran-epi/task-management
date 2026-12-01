// Force the Clear button's disabled state in the DOM and measure how it LOOKS.
// (The React state that drives `disabled` needs a live turn; the CSS question is
// independent of how the prop got there.)
import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const DIST = process.argv[2];
const OUT = process.argv[3];
fs.mkdirSync(OUT, { recursive: true });
const BASE = '/task-management/';
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const server = http.createServer((req, res) => {
  let rel = decodeURIComponent(req.url.split('?')[0]);
  if (!rel.startsWith(BASE)) return res.writeHead(404).end('x');
  rel = rel.slice(BASE.length) || 'index.html';
  if (rel.endsWith('/')) rel += 'index.html';
  fs.readFile(path.join(DIST, rel), (err, buf) => {
    if (err) return fs.readFile(path.join(DIST, 'index.html'), (e, h) => res.writeHead(200, { 'content-type': 'text/html' }).end(h));
    res.writeHead(200, { 'content-type': MIME[path.extname(rel)] ?? 'application/octet-stream' }).end(buf);
  });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const APP = `http://127.0.0.1:${server.address().port}${BASE}`;
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const report = {};

try {
  for (const theme of ['light', 'dark']) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await ctx.newPage();
    await page.addInitScript((t) => {
      try { window.localStorage.setItem('taskmate_theme', t); } catch {}
    }, theme);
    await page.goto(APP, { waitUntil: 'load' });
    await page.waitForTimeout(3000);
    await page.evaluate(async () => {
      const open = indexedDB.open('PersonalTaskPlannerDB');
      const db = await new Promise((res, rej) => { open.onerror = () => rej(open.error); open.onsuccess = () => res(open.result); });
      const now = new Date().toISOString();
      const tx = db.transaction(['aiTeams', 'aiLeads', 'aiEmployees', 'chatThreads'], 'readwrite');
      tx.objectStore('aiTeams').put({ id: 'team-1', name: 'Nhóm một', leadId: 'lead-1', budgetTokens: 100000, createdAt: now, updatedAt: now });
      tx.objectStore('aiLeads').put({ id: 'lead-1', name: 'Lan', role: 'Lead', createdAt: now, updatedAt: now });
      tx.objectStore('chatThreads').put({ id: 'thr-game-1', scopeKey: 'game:team-1', scopeType: 'game', entityId: 'team-1', title: 'AI Office', createdAt: now, updatedAt: now });
      await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
    });
    await page.reload({ waitUntil: 'load' });
    await page.waitForTimeout(2200);
    await page.evaluate(() => {
      [...document.querySelectorAll('button, [role="button"]')]
        .find((b) => /AI Staff|Nhân sự AI/i.test(b.getAttribute('aria-label') || b.getAttribute('title') || ''))?.click();
    });
    await page.waitForTimeout(1200);
    await page.evaluate(() => {
      [...document.querySelectorAll('button, [role="button"]')]
        .find((b) => /Mở AI Office 3D/i.test(b.getAttribute('aria-label') || ''))?.click();
    });
    await page.waitForTimeout(2800);
    await page.evaluate(() => {
      document.querySelector('.ai-office-game__tag')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await page.waitForTimeout(1600);

    const measure = (label) => page.evaluate((lbl) => {
      const btn = document.querySelector('.ai-office-game__chat-clear');
      if (!btn) return { label: lbl, present: false };
      const cs = getComputedStyle(btn);
      const enabled = document.createElement('button');
      enabled.className = btn.className;
      enabled.textContent = btn.textContent;
      btn.parentElement?.appendChild(enabled);
      const cse = getComputedStyle(enabled);
      const snapshot = {
        label: lbl,
        disabled: btn.disabled,
        resultant: { color: cs.color, bg: cs.backgroundColor, opacity: cs.opacity, cursor: cs.cursor, borderColor: cs.borderColor },
        enabledRef: { color: cse.color, bg: cse.backgroundColor, opacity: cse.opacity, cursor: cse.cursor, borderColor: cse.borderColor },
      };
      enabled.remove();
      return snapshot;
    }, label);

    const enabledState = await measure('enabled');
    await page.evaluate(() => {
      const btn = document.querySelector('.ai-office-game__chat-clear');
      if (btn) { btn.disabled = true; btn.setAttribute('title', 'Dừng lượt đang chạy trước khi xoá'); }
    });
    await page.waitForTimeout(200);
    const disabledState = await measure('disabled');
    await page.screenshot({ path: path.join(OUT, `r7-clear-disabled-${theme}.png`) });

    report[theme] = { enabledState, disabledState };
    await ctx.close();
  }
} finally {
  await browser.close();
  server.close();
}

fs.writeFileSync(path.join(OUT, 'r7-clear-disabled.json'), JSON.stringify(report, null, 2));
for (const [theme, r] of Object.entries(report)) {
  const a = r.enabledState.resultant;
  const b = r.disabledState.resultant;
  const changed = JSON.stringify(a) !== JSON.stringify(b);
  console.log(`${theme}: looksDifferentWhenDisabled=${changed}`);
  console.log('  enabled :', JSON.stringify(a));
  console.log('  disabled:', JSON.stringify(b));
}
