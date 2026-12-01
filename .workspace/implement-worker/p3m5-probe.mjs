import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
const DIST = process.argv[2];
const BASE = '/task-management/';
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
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
const ctx = await browser.newContext({ viewport: { width: 375, height: 812 } });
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
await page.waitForTimeout(500);

const dump = (label) => page.evaluate((label) => {
  const modal = document.querySelector('.ai-office-game__chat-modal');
  const bar = document.querySelector('[data-testid="transcript-search-bar"]');
  const mr = modal.getBoundingClientRect();
  const kids = [...bar.children].map((el) => {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return { tag: el.tagName, text: (el.textContent ?? '').trim().slice(0, 20), x: Math.round(r.x), right: Math.round(r.right), w: Math.round(r.width), flex: cs.flex, minW: cs.minWidth, whiteSpace: cs.whiteSpace };
  });
  const group = bar.children[1];
  const gk = group ? [...group.children].map((el) => {
    const r = el.getBoundingClientRect();
    return { tag: el.tagName, text: (el.textContent ?? '').trim().slice(0, 16), right: Math.round(r.right), w: Math.round(r.width), minW: getComputedStyle(el).minWidth };
  }) : [];
  const worst = Math.max(0, ...[...bar.querySelectorAll('button'), bar.querySelector('[data-testid="transcript-search-count"]')].filter(Boolean).map((el) => el.getBoundingClientRect().right - mr.right));
  return { label, modal: [Math.round(mr.x), Math.round(mr.right), Math.round(mr.width)], bar: [Math.round(bar.getBoundingClientRect().width), bar.getBoundingClientRect().height], overflowX: bar.scrollWidth - bar.clientWidth, worst: Math.round(worst * 10) / 10, kids, groupKids: gk };
}, label);

console.log(JSON.stringify(await dump('as-is'), null, 1));

// Candidate: let the group shrink AND its count label wrap, keep buttons rows intact.
const variants = {
  'group flex1 wrap': () => {
    const bar = document.querySelector('[data-testid="transcript-search-bar"]');
    const group = bar.children[1];
    group.style.flex = '1 1 auto';
    group.style.minWidth = '0';
    group.style.flexWrap = 'wrap';
    group.style.rowGap = '2px';
  },
  'group flex1 wrap + count wrap': () => {
    const bar = document.querySelector('[data-testid="transcript-search-bar"]');
    const group = bar.children[1];
    group.style.flex = '1 1 auto';
    group.style.minWidth = '0';
    group.style.flexWrap = 'wrap';
    group.style.rowGap = '2px';
    const count = bar.querySelector('[data-testid="transcript-search-count"]');
    count.style.whiteSpace = 'normal';
    count.style.minWidth = '0';
    count.style.overflowWrap = 'anywhere';
    count.style.lineHeight = '1.2';
  },
};
for (const [name, fn] of Object.entries(variants)) {
  await page.evaluate(`(${fn.toString()})()`);
  await page.waitForTimeout(200);
  const d = await dump(name);
  console.log(JSON.stringify({ label: d.label, bar: d.bar, overflowX: d.overflowX, worst: d.worst, groupKids: d.groupKids, kids: d.kids }, null, 1));
}
await page.screenshot({ path: '/tmp/p3m5-probe.png' });
await browser.close(); server.close();
