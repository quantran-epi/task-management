// Check: does a matched USER row lose its accent-soft bubble background in the game?
import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const argv = process.argv.slice(2);
const arg = (n, d) => { const i = argv.indexOf(`--${n}`); return i >= 0 && argv[i + 1] ? argv[i + 1] : d; };
const DIST = arg('dist');
const OUT = arg('out');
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
    await page.addInitScript((t) => { try { window.localStorage.setItem('taskmate_theme', t); } catch {} }, theme);
    await page.goto(APP, { waitUntil: 'load' });
    await page.waitForTimeout(3000);
    await page.evaluate(async () => {
      const open = indexedDB.open('PersonalTaskPlannerDB');
      const db = await new Promise((res, rej) => { open.onerror = () => rej(open.error); open.onsuccess = () => res(open.result); });
      const now = new Date().toISOString();
      const tx = db.transaction(['aiTeams', 'aiLeads', 'chatThreads', 'chatMessages'], 'readwrite');
      tx.objectStore('aiTeams').put({ id: 'team-1', name: 'Nhóm một', leadId: 'lead-1', budgetTokens: 100000, createdAt: now, updatedAt: now });
      tx.objectStore('aiLeads').put({ id: 'lead-1', name: 'Lan', role: 'Lead', createdAt: now, updatedAt: now });
      tx.objectStore('chatThreads').put({ id: 'thr-game-1', scopeKey: 'game:team-1', scopeType: 'game', entityId: 'team-1', title: 'AI Office', createdAt: now, updatedAt: now });
      const rows = [
        { id: 'g1', role: 'user', content: 'Báo cáo tuần này của tôi' },
        { id: 'g2', role: 'assistant', content: 'Báo cáo tuần đã xong.', agentId: 'lead-1' },
      ];
      for (const m of rows) tx.objectStore('chatMessages').put({ ...m, threadId: 'thr-game-1', createdAt: now, updatedAt: now });
      await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
    });
    await page.reload({ waitUntil: 'load' });
    await page.waitForTimeout(2600);
    await page.evaluate(() => {
      [...document.querySelectorAll('button, [role="button"]')]
        .find((b) => /AI Staff|Nhân sự AI/i.test(b.getAttribute('aria-label') || b.getAttribute('title') || ''))?.click();
    });
    await page.waitForTimeout(1200);
    await page.evaluate(() => {
      [...document.querySelectorAll('button, [role="button"]')]
        .find((b) => /Mở AI Office 3D/i.test(b.getAttribute('aria-label') || ''))?.click();
    });
    await page.waitForTimeout(3000);
    await page.evaluate(() => document.querySelector('.ai-office-game__chat-open')?.click());
    await page.waitForTimeout(800);

    const before = await page.evaluate(() => {
      const el = document.querySelector('.ai-office-game__chat-msg.user');
      const cs = el ? getComputedStyle(el) : null;
      return el ? { bg: cs.backgroundColor, border: cs.borderColor, shadow: cs.boxShadow } : null;
    });
    await page.evaluate(() => document.querySelector('[data-testid="transcript-search-bar"] input')?.focus());
    await page.keyboard.type('bao cao');
    await page.waitForTimeout(350);
    const after = await page.evaluate(() => {
      const rows = [...document.querySelectorAll('.ai-office-game__chat-msg')].map((el) => {
        const cs = getComputedStyle(el);
        return { id: el.getAttribute('data-chat-message-id'), cls: el.className, bg: cs.backgroundColor, border: cs.borderColor, shadow: cs.boxShadow };
      });
      return { rows, count: document.querySelector('[data-testid="transcript-search-count"]')?.textContent };
    });
    report[theme] = { before, after };
    await page.screenshot({ path: path.join(OUT, `p3-userrow-match-${theme}.png`) });
    await ctx.close();
  }
} finally {
  await browser.close();
  server.close();
}
fs.writeFileSync(path.join(OUT, 'p3d-report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
