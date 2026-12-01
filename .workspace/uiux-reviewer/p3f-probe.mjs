// 375 camera row: is the chat button clipped / does the row overflow its box?
import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const argv = process.argv.slice(2);
const arg = (n, d) => { const i = argv.indexOf(`--${n}`); return i >= 0 && argv[i + 1] ? argv[i + 1] : d; };
const DIST = arg('dist'); const OUT = arg('out');
fs.mkdirSync(OUT, { recursive: true });
const BASE = '/task-management/';
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const server = http.createServer((req, res) => {
  let rel = decodeURIComponent(req.url.split('?')[0]);
  if (!rel.startsWith(BASE)) return res.writeHead(404).end('x');
  rel = rel.slice(BASE.length) || 'index.html';
  if (rel.endsWith('/')) rel += 'index.html';
  fs.readFile(path.join(DIST, rel), (err, buf) => {
    if (err) return res.writeHead(404).end('x');
    res.writeHead(200, { 'content-type': MIME[path.extname(rel)] ?? 'application/octet-stream' }).end(buf);
  });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const APP = `http://127.0.0.1:${server.address().port}${BASE}`;
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const report = {};
try {
  for (const w of [320, 375, 480, 560]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: 812 } });
    const page = await ctx.newPage();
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
      tx.objectStore('chatMessages').put({ id: 'g2', role: 'assistant', content: 'Báo cáo tuần đã xong.', agentId: 'lead-1', threadId: 'thr-game-1', createdAt: now, updatedAt: now });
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
    report[w] = await page.evaluate(() => {
      const row = document.querySelector('.ai-office-game__camera');
      if (!row) return { error: 'no row' };
      const r = row.getBoundingClientRect();
      const stage = document.querySelector('.ai-office-game__stage')?.getBoundingClientRect();
      const chat = document.querySelector('.ai-office-game__chat-open')?.getBoundingClientRect();
      const items = [...row.children].map((el) => {
        const b = el.getBoundingClientRect();
        return { text: (el.textContent ?? '').slice(0, 14), display: getComputedStyle(el).display, y: Math.round(b.y), bottom: Math.round(b.bottom), visibleInRow: b.bottom <= r.bottom + 0.5 && b.top >= r.top - 0.5 };
      });
      return {
        row: { x: Math.round(r.x), y: Math.round(r.y), right: Math.round(r.right), bottom: Math.round(r.bottom), w: Math.round(r.width), h: Math.round(r.height) },
        stage: stage ? { x: Math.round(stage.x), right: Math.round(stage.right), bottom: Math.round(stage.bottom), w: Math.round(stage.width), h: Math.round(stage.height) } : null,
        overflowX: row.scrollWidth - row.clientWidth,
        overflowY: row.scrollHeight - row.clientHeight,
        itemsOutsideRowBox: items.filter((i) => i.display !== 'none' && !i.visibleInRow),
        chat: chat ? { x: Math.round(chat.x), right: Math.round(chat.right), bottom: Math.round(chat.bottom), insideStage: stage ? (chat.right <= stage.right && chat.bottom <= stage.bottom) : null } : null,
        totalItems: items.filter((i) => i.display !== 'none').length,
        rowLines: new Set(items.filter((i) => i.display !== 'none').map((i) => i.y)).size,
      };
    });
    await page.screenshot({ path: path.join(OUT, `p3-camera-${w}.png`) });
    await ctx.close();
  }
} finally { await browser.close(); server.close(); }
fs.writeFileSync(path.join(OUT, 'p3f-report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
