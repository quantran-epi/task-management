// Does the interrupted marker render as ONE control at >=24x24, and does it sit alone (no second
// ✕ beyond the tab's own close button)? Seeds a tab whose checkpoint says "interrupted", which is
// what a previous app exit leaves on the row.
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
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const page = await ctx.newPage();
await page.goto(APP, { waitUntil: 'load' });
await page.waitForTimeout(3000);
await page.evaluate(async () => {
  const open = indexedDB.open('PersonalTaskPlannerDB');
  const db = await new Promise((res, rej) => { open.onerror = () => rej(open.error); open.onsuccess = () => res(open.result); });
  const now = new Date().toISOString();
  const tx = db.transaction(['chatThreads', 'chatTabs'], 'readwrite');
  tx.objectStore('chatThreads').put({ id: 'thr-global-1', scopeKey: 'global', scopeType: 'global', title: 'Chat', createdAt: now, updatedAt: now });
  tx.objectStore('chatTabs').put({
    id: 'tab-1', threadId: 'thr-global-1', scopeKey: 'global', type: 'chat', title: 'Hội thoại chung', order: 1, active: true,
    createdAt: now, updatedAt: now,
    checkpoint: { requestId: 'req-1', step: 'streaming', startedAt: now, status: 'interrupted' },
  });
  await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
});
await page.reload({ waitUntil: 'load' });
await page.waitForTimeout(2600);
await page.evaluate(() => document.querySelector('[data-testid="stripe-btn-ai_chat"]')?.click());
await page.waitForTimeout(1600);
const out = await page.evaluate(() => {
  const tab = [...document.querySelectorAll('[role="tab"]')].find((t) => t.querySelector('button[aria-label^="Bỏ dấu gián đoạn"]'));
  if (!tab) return { error: 'no tab' };
  const marker = tab.querySelector('button[aria-label^="Bỏ dấu gián đoạn"]');
  const close = tab.querySelector('button[aria-label^="Đóng "]');
  const label = tab.getAttribute('aria-label');
  const r = marker?.getBoundingClientRect();
  const cr = close?.getBoundingClientRect();
  return {
    tabLabel: label,
    marker: marker ? { w: Math.round(r.width), h: Math.round(r.height), tabIndex: marker.tabIndex } : null,
    closeBtn: cr ? { w: Math.round(cr.width), h: Math.round(cr.height) } : null,
    // Every ✕-ish control inside the tab, so "two ✕" is measurable rather than eyeballed.
    buttons: [...tab.querySelectorAll('button')].map((b) => ({ label: b.getAttribute('aria-label'), w: Math.round(b.getBoundingClientRect().width), h: Math.round(b.getBoundingClientRect().height) })),
    tabHeight: Math.round(tab.getBoundingClientRect().height),
  };
});
console.log(JSON.stringify(out, null, 1));
await page.screenshot({ path: '/tmp/p3dismiss.png' });
await browser.close(); server.close();
