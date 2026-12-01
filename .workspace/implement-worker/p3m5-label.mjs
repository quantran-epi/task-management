import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
const DIST = process.argv[2];
const BASE = '/task-management/';
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png' };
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
const VW = Number(process.argv[3] || 375);
const ctx = await browser.newContext({ viewport: { width: VW, height: 812 } });
const page = await ctx.newPage();
await page.goto(APP, { waitUntil: 'load' });
await page.waitForTimeout(2800);
await page.evaluate(async () => {
  const open = indexedDB.open('PersonalTaskPlannerDB');
  const db = await new Promise((res, rej) => { open.onerror = () => rej(open.error); open.onsuccess = () => res(open.result); });
  const now = new Date().toISOString();
  const tx = db.transaction(['aiTeams', 'aiLeads', 'chatThreads', 'chatMessages'], 'readwrite');
  tx.objectStore('aiTeams').put({ id: 'team-1', name: 'N', leadId: 'lead-1', budgetTokens: 100000, createdAt: now, updatedAt: now });
  tx.objectStore('aiLeads').put({ id: 'lead-1', name: 'Lan', role: 'Lead', createdAt: now, updatedAt: now });
  tx.objectStore('chatThreads').put({ id: 'thr-game-1', scopeKey: 'game:team-1', scopeType: 'game', entityId: 'team-1', title: 'g', createdAt: now, updatedAt: now });
  for (const m of [
    { id: 'g1', role: 'user', content: 'Chuẩn bị báo cáo tuần này' },
    { id: 'g2', role: 'assistant', content: 'Báo cáo tuần đã xong, còn hoá đơn tháng 12.', agentId: 'lead-1' },
    { id: 'g3', role: 'assistant', content: 'Hoá đơn tháng 12 cần duyệt trước thứ Sáu.', agentId: 'lead-1' },
  ]) tx.objectStore('chatMessages').put({ ...m, threadId: 'thr-game-1', createdAt: now, updatedAt: now });
  await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
});
await page.reload({ waitUntil: 'load' });
await page.waitForTimeout(2400);
await page.evaluate(() => { [...document.querySelectorAll('button')].find((b) => /AI Staff|Nhân sự AI/i.test(b.getAttribute('aria-label') || b.title || ''))?.click(); });
await page.waitForTimeout(1100);
await page.evaluate(() => { [...document.querySelectorAll('button')].find((b) => /Mở AI Office 3D/i.test(b.getAttribute('aria-label') || ''))?.click(); });
await page.waitForTimeout(2600);
await page.evaluate(() => document.querySelector('.ai-office-game__chat-open')?.click());
await page.waitForTimeout(800);
await page.locator('[data-testid="transcript-search-bar"] input').click();
await page.keyboard.type('hoa don');
await page.waitForTimeout(450);
const res = await page.evaluate(() => {
  const bar = document.querySelector('[data-testid="transcript-search-bar"]');
  const modal = document.querySelector('.ai-office-game__chat-modal');
  const count = bar.querySelector('[data-testid="transcript-search-count"]');
  const clear = [...bar.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === 'Xoá tìm kiếm');
  const group = bar.children[1];
  const out = { barWidth: Math.round(bar.getBoundingClientRect().width) };
  const read = (tag) => {
    const mr = modal.getBoundingClientRect();
    const els = [...bar.querySelectorAll('button, [data-testid="transcript-search-count"], input')];
    const worst = Math.max(0, ...els.map((el) => el.getBoundingClientRect().right - mr.right));
    out[tag] = { worst: Math.round(worst * 10) / 10, ovf: bar.scrollWidth - bar.clientWidth };
  };
  const full = count.textContent;
  clear.textContent = '\u2715'; read('full+icon');
  count.textContent = full.replace(/^(\d+) kết quả$/, '$1/$1'); read('compact+icon');
  count.textContent = full; clear.textContent = 'Xoá tìm'; read('full+label');
  if (false) { group.style.flex = '1 1 auto'; }
  return out;
});
console.log(JSON.stringify(res));
await browser.close(); server.close();
