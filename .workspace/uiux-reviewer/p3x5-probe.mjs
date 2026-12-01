// Xác nhận: khi focus ở nút bỏ dấu gián đoạn, Delete/Backspace có đóng cả tab không (handler ở tab gốc).
import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const DIST = process.argv[2]; const OUT = process.argv[3]; const TAG = process.argv[4] || 'head';
fs.mkdirSync(OUT, { recursive: true });
const BASE = '/task-management/';
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const server = http.createServer((req, res) => {
  let rel = decodeURIComponent(req.url.split('?')[0]);
  if (!rel.startsWith(BASE)) return res.writeHead(404).end('x');
  rel = rel.slice(BASE.length) || 'index.html';
  if (rel.endsWith('/')) rel += 'index.html';
  fs.readFile(path.join(DIST, rel), (err, buf) => { if (err) return res.writeHead(404).end('x'); res.writeHead(200, { 'content-type': MIME[path.extname(rel)] ?? 'application/octet-stream' }).end(buf); });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const APP = `http://127.0.0.1:${server.address().port}${BASE}`;
const browser = await chromium.launch({ channel: 'chrome', headless: true });

const launch = async () => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.addInitScript(() => { try { localStorage.setItem('taskmate_theme', 'light'); } catch {} });
  await page.goto(APP, { waitUntil: 'load' });
  await page.waitForFunction(async () => {
    const o = indexedDB.open('PersonalTaskPlannerDB');
    const d = await new Promise((res, rej) => { o.onerror = () => rej(o.error); o.onsuccess = () => res(o.result); });
    const n = [...d.objectStoreNames]; d.close();
    return n.includes('chatTabs');
  }, null, { timeout: 30000 });
  await page.waitForTimeout(900);
  await page.evaluate(async () => {
    const o = indexedDB.open('PersonalTaskPlannerDB');
    const db = await new Promise((res, rej) => { o.onerror = () => rej(o.error); o.onsuccess = () => res(o.result); });
    const now = new Date().toISOString();
    const stores = ['chatThreads', 'chatMessages', 'chatTabs'];
    const tx = db.transaction(stores, 'readwrite');
    for (const s of stores) tx.objectStore(s).clear();
    tx.objectStore('chatThreads').put({ id: 'thr-A', scopeKey: 'global', scopeType: 'global', title: 'Chat', createdAt: now, updatedAt: now });
    tx.objectStore('chatThreads').put({ id: 'thr-B', scopeKey: 'global:chat:thr-B', scopeType: 'global', title: 'Chat 2', createdAt: now, updatedAt: now });
    tx.objectStore('chatTabs').put({ id: 'tab-A', threadId: 'thr-A', scopeKey: 'global', type: 'chat', title: 'Hội thoại chung', order: 1, active: true, createdAt: now, updatedAt: now,
      checkpoint: { requestId: '11111111-1111-4111-8111-111111111111', step: 'streaming', startedAt: now, status: 'interrupted' } });
    tx.objectStore('chatTabs').put({ id: 'tab-B', threadId: 'thr-B', scopeKey: 'global', type: 'chat', title: 'Hội thoại hai', order: 2, active: false, createdAt: now, updatedAt: now });
    tx.objectStore('chatMessages').put({ id: 'd1', role: 'user', content: 'Việc sẽ bị cắt', threadId: 'thr-A', createdAt: now, updatedAt: now });
    await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
    db.close();
  });
  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(2600);
  const hasWidget = await page.evaluate(() => Boolean(document.querySelector('[data-testid="ai-chat-widget"]')));
  if (!hasWidget) await page.evaluate(() => document.querySelector('[data-testid="stripe-btn-ai_chat"]')?.click());
  await page.waitForTimeout(1800);
  return { ctx, page, errs };
};

const state = (page) => page.evaluate(async () => {
  const tabs = [...document.querySelectorAll('[role="tab"]')].filter((t) => t.id.startsWith('chat-tab-'));
  const o = indexedDB.open('PersonalTaskPlannerDB');
  const db = await new Promise((res, rej) => { o.onerror = () => rej(o.error); o.onsuccess = () => res(o.result); });
  const all = await new Promise((res) => { const r = db.transaction('chatTabs').objectStore('chatTabs').getAll(); r.onsuccess = () => res(r.result); });
  db.close();
  return { tabIds: tabs.map((t) => t.id), dbTabs: all.map((t) => ({ id: t.id, checkpoint: t.checkpoint ?? null })),
    active: document.activeElement?.getAttribute?.('aria-label') ?? document.activeElement?.id ?? null };
});

const focusDismiss = async (page) => {
  const ok = await page.evaluate(() => {
    const b = document.querySelector('[role="tab"] button[aria-label^="Bỏ dấu gián đoạn"]');
    if (!b) return false;
    b.focus();
    return document.activeElement === b;
  });
  return ok;
};

const report = {};
try {
  for (const key of ['Delete', 'Backspace']) {
    const { ctx, page, errs } = await launch();
    const before = await state(page);
    const focused = await focusDismiss(page);
    await page.keyboard.press(key);
    await page.waitForTimeout(800);
    const after = await state(page);
    report[key] = { focused, before, after, errs,
      closedTab: before.dbTabs.length !== after.dbTabs.length,
      dismissed: !JSON.stringify(after).includes('Bỏ dấu') && after.dbTabs.every((t) => !t.checkpoint) };
    await page.screenshot({ path: path.join(OUT, `k-${TAG}-${key}.png`) });
    await ctx.close();
  }
} finally { await browser.close(); server.close(); }
fs.writeFileSync(path.join(OUT, `k-${TAG}.json`), JSON.stringify(report, null, 2));
for (const [k, v] of Object.entries(report)) console.log(k, 'focused', v.focused, 'closedTab', v.closedTab, 'dismissed', v.dismissed, 'before', JSON.stringify(v.before.dbTabs), 'after', JSON.stringify(v.after.dbTabs), 'errs', v.errs);
