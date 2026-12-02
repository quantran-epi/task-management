// Ảnh bao quanh tab (không crop sát) để thấy outline-offset 2px; light + dark; 3 trạng thái.
import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
const DIST = process.argv[2]; const OUT = process.argv[3]; const TAG = process.argv[4] || 'p';
fs.mkdirSync(OUT, { recursive: true });
const BASE = '/task-management/';
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const server = http.createServer((req, res) => { let rel = decodeURIComponent(req.url.split('?')[0]); if (!rel.startsWith(BASE)) return res.writeHead(404).end('x'); rel = rel.slice(BASE.length) || 'index.html'; if (rel.endsWith('/')) rel += 'index.html'; fs.readFile(path.join(DIST, rel), (err, buf) => { if (err) return res.writeHead(404).end('x'); res.writeHead(200, { 'content-type': MIME[path.extname(rel)] ?? 'application/octet-stream' }).end(buf); }); });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const APP = `http://127.0.0.1:${server.address().port}${BASE}`;
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const out = {};
const seed = (page) => page.evaluate(async () => {
  const o = indexedDB.open('PersonalTaskPlannerDB'); const db = await new Promise((res, rej) => { o.onerror = () => rej(o.error); o.onsuccess = () => res(o.result); });
  const now = new Date().toISOString(); const tx = db.transaction(['chatThreads', 'chatMessages', 'chatTabs'], 'readwrite');
  for (const s of ['chatThreads', 'chatMessages', 'chatTabs']) tx.objectStore(s).clear();
  tx.objectStore('chatThreads').put({ id: 'thr-A', scopeKey: 'global', scopeType: 'global', title: 'Chat', createdAt: now, updatedAt: now });
  tx.objectStore('chatThreads').put({ id: 'thr-B', scopeKey: 'global:chat:thr-B', scopeType: 'global', title: 'Chat 2', createdAt: now, updatedAt: now });
  tx.objectStore('chatTabs').put({ id: 'tab-A', threadId: 'thr-A', scopeKey: 'global', type: 'chat', title: 'Hội thoại chung', order: 1, active: true, createdAt: now, updatedAt: now, checkpoint: { requestId: '11111111-1111-4111-8111-111111111111', step: 'streaming', startedAt: now, status: 'interrupted' } });
  tx.objectStore('chatTabs').put({ id: 'tab-B', threadId: 'thr-B', scopeKey: 'global', type: 'chat', title: 'Hội thoại hai', order: 2, active: false, createdAt: now, updatedAt: now });
  await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); }); db.close();
});
const mk = async (theme) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  await page.addInitScript((t) => { try { localStorage.setItem('taskmate_theme', t); } catch {} }, theme);
  await page.goto(APP, { waitUntil: 'load' });
  await page.waitForFunction(async () => { const o = indexedDB.open('PersonalTaskPlannerDB'); const d = await new Promise((res, rej) => { o.onerror = () => rej(o.error); o.onsuccess = () => res(o.result); }); const n = [...d.objectStoreNames]; d.close(); return n.includes('chatTabs'); }, null, { timeout: 30000 });
  await page.waitForTimeout(900); await seed(page); await page.reload({ waitUntil: 'load' }); await page.waitForTimeout(2600);
  const has = await page.evaluate(() => Boolean(document.querySelector('[data-testid="ai-chat-widget"]')));
  if (!has) await page.evaluate(() => document.querySelector('[data-testid="stripe-btn-ai_chat"]')?.click());
  await page.waitForTimeout(1800);
  return { ctx, page };
};
const clipBar = (page) => page.evaluate(() => { const bar = document.querySelector('.ai-chat-tab-bar'); const r = bar.getBoundingClientRect(); return { x: Math.max(0, Math.round(r.x) - 8), y: Math.max(0, Math.round(r.y) - 8), width: Math.min(500, Math.round(r.width) + 16), height: Math.round(r.height) + 16 }; });
try {
  for (const theme of ['light', 'dark']) {
    const { ctx, page } = await mk(theme);
    const r = {};
    // A. keyboard focus on inactive tab
    await page.evaluate(() => document.getElementById('chat-tab-tab-A')?.focus());
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(300);
    r.tabFocus = await page.evaluate(() => { const el = document.getElementById('chat-tab-tab-B'); const cs = getComputedStyle(el); return { fv: el.matches(':focus-visible'), outline: `${cs.outlineStyle} ${cs.outlineWidth} ${cs.outlineColor}`, offset: cs.outlineOffset }; });
    await page.screenshot({ path: path.join(OUT, `p-${TAG}-${theme}-tabB-keyboard.png`), clip: await clipBar(page) });
    // B. focus dismiss
    await page.evaluate(() => document.querySelector('#chat-tab-tab-A button[aria-label^="Bỏ dấu gián đoạn"]')?.focus());
    await page.waitForTimeout(250);
    r.dismissFocus = await page.evaluate(() => { const b = document.querySelector('#chat-tab-tab-A button[aria-label^="Bỏ dấu gián đoạn"]'); const cs = getComputedStyle(b); return { fv: b.matches(':focus-visible'), outline: `${cs.outlineStyle} ${cs.outlineWidth} ${cs.outlineColor}`, offset: cs.outlineOffset }; });
    await page.screenshot({ path: path.join(OUT, `p-${TAG}-${theme}-dismiss-keyboard.png`), clip: await clipBar(page) });
    // C. mouse click on tab
    const box = await page.evaluate(() => { const el = document.getElementById('chat-tab-tab-A'); const b = el.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; });
    await page.mouse.click(box.x, box.y);
    await page.waitForTimeout(350);
    r.mouse = await page.evaluate(() => { const el = document.getElementById('chat-tab-tab-A'); const cs = getComputedStyle(el); return { fv: el.matches(':focus-visible'), outline: `${cs.outlineStyle} ${cs.outlineWidth} ${cs.outlineColor}` }; });
    await page.screenshot({ path: path.join(OUT, `p-${TAG}-${theme}-mouse.png`), clip: await clipBar(page) });
    // D. mouse click on dismiss
    const dbox = await page.evaluate(() => { const b = document.querySelector('#chat-tab-tab-A button[aria-label^="Bỏ dấu gián đoạn"]'); if (!b) return null; const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
    if (dbox) { await page.mouse.click(dbox.x, dbox.y); await page.waitForTimeout(500);
      r.mouseDismiss = await page.evaluate(() => ({ hasDismiss: Boolean(document.querySelector('button[aria-label^="Bỏ dấu gián đoạn"]')), active: document.activeElement?.id || document.activeElement?.tagName }));
      await page.screenshot({ path: path.join(OUT, `p-${TAG}-${theme}-after-mouse-dismiss.png`), clip: await clipBar(page) }); }
    out[theme] = r;
    await ctx.close();
  }
} finally { await browser.close(); server.close(); }
fs.writeFileSync(path.join(OUT, `p-${TAG}.json`), JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
