// Kiểm tra rule focus ring của TAB: thêm thẳng rule mạnh hơn để xác định có phải inline `outline:none` thắng hay không.
import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
const DIST = process.argv[2]; const OUT = process.argv[3]; const TAG = process.argv[4] || 'i';
fs.mkdirSync(OUT, { recursive: true });
const BASE = '/task-management/';
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const server = http.createServer((req, res) => { let rel = decodeURIComponent(req.url.split('?')[0]); if (!rel.startsWith(BASE)) return res.writeHead(404).end('x'); rel = rel.slice(BASE.length) || 'index.html'; if (rel.endsWith('/')) rel += 'index.html'; fs.readFile(path.join(DIST, rel), (err, buf) => { if (err) return res.writeHead(404).end('x'); res.writeHead(200, { 'content-type': MIME[path.extname(rel)] ?? 'application/octet-stream' }).end(buf); }); });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const APP = `http://127.0.0.1:${server.address().port}${BASE}`;
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const out = {};
try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  await page.goto(APP, { waitUntil: 'load' });
  await page.waitForFunction(async () => { const o = indexedDB.open('PersonalTaskPlannerDB'); const d = await new Promise((res, rej) => { o.onerror = () => rej(o.error); o.onsuccess = () => res(o.result); }); const n = [...d.objectStoreNames]; d.close(); return n.includes('chatTabs'); }, null, { timeout: 30000 });
  await page.waitForTimeout(900);
  await page.evaluate(async () => {
    const o = indexedDB.open('PersonalTaskPlannerDB'); const db = await new Promise((res, rej) => { o.onerror = () => rej(o.error); o.onsuccess = () => res(o.result); });
    const now = new Date().toISOString(); const tx = db.transaction(['chatThreads', 'chatMessages', 'chatTabs'], 'readwrite');
    for (const s of ['chatThreads', 'chatMessages', 'chatTabs']) tx.objectStore(s).clear();
    tx.objectStore('chatThreads').put({ id: 'thr-A', scopeKey: 'global', scopeType: 'global', title: 'Chat', createdAt: now, updatedAt: now });
    tx.objectStore('chatThreads').put({ id: 'thr-B', scopeKey: 'global:chat:thr-B', scopeType: 'global', title: 'Chat 2', createdAt: now, updatedAt: now });
    tx.objectStore('chatTabs').put({ id: 'tab-A', threadId: 'thr-A', scopeKey: 'global', type: 'chat', title: 'Hội thoại chung', order: 1, active: true, createdAt: now, updatedAt: now, checkpoint: { requestId: '11111111-1111-4111-8111-111111111111', step: 'streaming', startedAt: now, status: 'interrupted' } });
    tx.objectStore('chatTabs').put({ id: 'tab-B', threadId: 'thr-B', scopeKey: 'global', type: 'chat', title: 'Hội thoại hai', order: 2, active: false, createdAt: now, updatedAt: now });
    await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); }); db.close();
  });
  await page.reload({ waitUntil: 'load' }); await page.waitForTimeout(2600);
  const has = await page.evaluate(() => Boolean(document.querySelector('[data-testid="ai-chat-widget"]')));
  if (!has) await page.evaluate(() => document.querySelector('[data-testid="stripe-btn-ai_chat"]')?.click());
  await page.waitForTimeout(1800);
  await page.evaluate(() => document.getElementById('chat-tab-tab-A')?.focus());
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(300);
  out.before = await page.evaluate(() => { const el = document.getElementById('chat-tab-tab-B'); const cs = getComputedStyle(el); return { fv: el.matches(':focus-visible'), inline: el.style.outline, computed: `${cs.outlineStyle} ${cs.outlineWidth} ${cs.outlineColor}` }; });
  // Inject a high-specificity rule to test whether the inline style is the blocker.
  const tag = await page.addStyleTag({ content: `.ai-chat-tab-bar [role="tab"]:focus-visible { outline: 2px solid red !important; }` });
  out.afterImportant = await page.evaluate(() => { const el = document.getElementById('chat-tab-tab-B'); const cs = getComputedStyle(el); return { computed: `${cs.outlineStyle} ${cs.outlineWidth} ${cs.outlineColor}` }; });
  await page.locator('#chat-tab-tab-B').screenshot({ path: path.join(OUT, `i-${TAG}-tabB-important.png`) });
  // Remove the test rule, then strip inline outline: only the shipped rule remains.
  await page.evaluate(() => { document.querySelectorAll('style').forEach((st) => { if ((st.textContent || '').includes('outline: 2px solid red')) st.remove(); }); });
  await page.evaluate(() => { document.querySelectorAll('.ai-chat-tab-bar [role="tab"]').forEach((el) => { el.style.outline = ''; }); });
  await page.evaluate(() => document.getElementById('chat-tab-tab-A')?.focus());
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(250);
  out.afterStripInline = await page.evaluate(() => { const el = document.getElementById('chat-tab-tab-B'); const cs = getComputedStyle(el); return { fv: el.matches(':focus-visible'), computed: `${cs.outlineStyle} ${cs.outlineWidth} ${cs.outlineColor}`, offset: cs.outlineOffset }; });
  await page.locator('#chat-tab-tab-B').screenshot({ path: path.join(OUT, `i-${TAG}-tabB-stripped.png`) });
} finally { await browser.close(); server.close(); }
fs.writeFileSync(path.join(OUT, `i-${TAG}.json`), JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
