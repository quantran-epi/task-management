// MEDIUM-2 qua đường retry: bấm "Thử lại" rồi đo nhãn tab ở +250ms / +800ms.
import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const DIST = process.argv[2]; const OUT = process.argv[3]; const TAG = process.argv[4] || 'r';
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
const out = { steps: [] };
try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(e.message));
  await page.route('**/*', async (route) => {
    const u = route.request().url();
    if (/anthropic|openai|chat\/completions|\/messages/i.test(u)) {
      const n = (out.hits = (out.hits ?? 0) + 1);
      await new Promise((r) => setTimeout(r, 2500));
      // First call fails so the error card (and "Thử lại") appears; second call succeeds slowly.
      return route.fulfill({ status: n === 1 ? 500 : 200, contentType: (/messages|\/chat/i.test(u) ? 'application/json' : 'text/plain'),
        body: n === 1 ? JSON.stringify({ error: { message: 'simulated upstream failure' } }) : (route.request().url().includes('/messages') ? JSON.stringify({ id: 'msg_1', type: 'message', role: 'assistant', content: [{ type: 'text', text: 'Đã xong.' }], model: 'claude-3', stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 } }) : 'data: [DONE]\n\n') }).catch(() => {});
    }
    await route.continue().catch(() => {});
  });
  await page.goto(APP, { waitUntil: 'load' });
  await page.waitForFunction(async () => {
    const o = indexedDB.open('PersonalTaskPlannerDB');
    const d = await new Promise((res, rej) => { o.onerror = () => rej(o.error); o.onsuccess = () => res(o.result); });
    const n = [...d.objectStoreNames]; d.close(); return n.includes('chatTabs');
  }, null, { timeout: 30000 });
  await page.waitForTimeout(900);
  await page.evaluate(async () => {
    const o = indexedDB.open('PersonalTaskPlannerDB');
    const db = await new Promise((res, rej) => { o.onerror = () => rej(o.error); o.onsuccess = () => res(o.result); });
    const now = new Date().toISOString();
    const tx = db.transaction(['chatThreads', 'chatMessages', 'chatTabs'], 'readwrite');
    for (const s of ['chatThreads', 'chatMessages', 'chatTabs']) tx.objectStore(s).clear();
    tx.objectStore('chatThreads').put({ id: 'thr-A', scopeKey: 'global', scopeType: 'global', title: 'Chat', createdAt: now, updatedAt: now });
    tx.objectStore('chatTabs').put({ id: 'tab-A', threadId: 'thr-A', scopeKey: 'global', type: 'chat', title: 'Hội thoại chung', order: 1, active: true, createdAt: now, updatedAt: now });
    tx.objectStore('chatMessages').put({ id: 'u1', role: 'user', content: 'Câu hỏi thử', threadId: 'thr-A', createdAt: now, updatedAt: now });
    tx.objectStore('chatMessages').put({ id: 'a1', role: 'assistant', content: '', threadId: 'thr-A', createdAt: now, updatedAt: now, error: { code: 'request_failed', message: 'Lỗi giả lập' } });
    await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
    db.close();
  });
  await page.reload({ waitUntil: 'load' }); await page.waitForTimeout(2800);
  const has = await page.evaluate(() => Boolean(document.querySelector('[data-testid="ai-chat-widget"]')));
  if (!has) await page.evaluate(() => document.querySelector('[data-testid="stripe-btn-ai_chat"]')?.click());
  await page.waitForTimeout(1800);
  const tabLabel = () => page.evaluate(() => {
    const t = [...document.querySelectorAll('[role="tab"]')].find((x) => x.id.startsWith('chat-tab-'));
    return { aria: t?.getAttribute('aria-label') ?? null, hasDismiss: Boolean(t?.querySelector('button[aria-label^="Bỏ dấu gián đoạn"]')),
      bodyHasError: /Thử lại/.test(document.body.innerText) };
  });
  out.before = await tabLabel();
  const clicked = await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find((x) => x.getAttribute('aria-label') === 'Thử lại'); if (!b) return false; b.click(); return true; });
  out.clickedRetry = clicked;
  await page.waitForTimeout(250); out.s250 = await tabLabel();
  await page.waitForTimeout(550); out.s800 = await tabLabel();
  await page.waitForTimeout(700); out.s1500 = await tabLabel();
  await page.screenshot({ path: path.join(OUT, `r-${TAG}.png`) });
  out.errors = errs;
  await ctx.close();
} finally { await browser.close(); server.close(); }
fs.writeFileSync(path.join(OUT, `r-${TAG}.json`), JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
