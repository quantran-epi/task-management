// MEDIUM-2 (đường gửi + đường retry) với cấu hình AI giả: endpoint http://ai.test, key giả.
import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const DIST = process.argv[2]; const OUT = process.argv[3]; const TAG = process.argv[4] || 't';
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
const out = { calls: [] };

const seedBase = async (page, withErrorRow) => page.evaluate(async (withErr) => {
  const o = indexedDB.open('PersonalTaskPlannerDB');
  const db = await new Promise((res, rej) => { o.onerror = () => rej(o.error); o.onsuccess = () => res(o.result); });
  const now = new Date().toISOString();
  const tx = db.transaction(['chatThreads', 'chatMessages', 'chatTabs', 'settings'], 'readwrite');
  for (const s of ['chatThreads', 'chatMessages', 'chatTabs']) tx.objectStore(s).clear();
  const st = tx.objectStore('settings');
  st.put({ key: 'ninerouter_api_key', value: 'test-key' });
  st.put({ key: 'ninerouter_endpoint', value: 'http://ai.test' });
  st.put({ key: 'ninerouter_default_model', value: 'gpt-4o' });
  tx.objectStore('chatThreads').put({ id: 'thr-A', scopeKey: 'global', scopeType: 'global', title: 'Chat', createdAt: now, updatedAt: now });
  tx.objectStore('chatTabs').put({ id: 'tab-A', threadId: 'thr-A', scopeKey: 'global', type: 'chat', title: 'Hội thoại chung', order: 1, active: true, createdAt: now, updatedAt: now });
  tx.objectStore('chatMessages').put({ id: 'u1', role: 'user', content: 'Câu hỏi thử', threadId: 'thr-A', createdAt: now, updatedAt: now });
  if (withErr) tx.objectStore('chatMessages').put({ id: 'a1', role: 'assistant', content: '', threadId: 'thr-A', createdAt: now, updatedAt: now, error: { code: 'request_failed', message: 'Lỗi giả lập' } });
  await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
  db.close();
}, withErrorRow);

const tabLabel = (page) => page.evaluate(() => {
  const t = [...document.querySelectorAll('[role="tab"]')].find((x) => x.id.startsWith('chat-tab-'));
  return { aria: t?.getAttribute('aria-label') ?? null, hasDismiss: Boolean(t?.querySelector('button[aria-label^="Bỏ dấu gián đoạn"]')),
    hasRetry: [...document.querySelectorAll('button')].some((b) => b.getAttribute('aria-label') === 'Thử lại'),
    hasStop: [...document.querySelectorAll('button')].some((b) => b.getAttribute('aria-label') === 'Dừng sinh phản hồi') };
});

const mkctx = async () => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(e.message));
  await page.route('http://ai.test/**', async (route) => {
    const failThis = out.mode === 'send-first-fails' ? out.calls.filter((c) => c.phase === 'send').length === 0 : false;
    out.calls.push({ url: route.request().url(), phase: out.phase });
    await new Promise((r) => setTimeout(r, 2500));
    if (failThis) return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: { message: 'simulated upstream failure' } }) }).catch(() => {});
    return route.fulfill({ status: 200, contentType: 'text/event-stream',
      body: 'data: {"id":"c1","object":"chat.completion.chunk","choices":[{"index":0,"delta":{"role":"assistant","content":"Đã xong."},"finish_reason":null}]}\n\ndata: {"id":"c1","object":"chat.completion.chunk","choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n' }).catch(() => {});
  });
  await page.goto(APP, { waitUntil: 'load' });
  await page.waitForFunction(async () => {
    const o = indexedDB.open('PersonalTaskPlannerDB');
    const d = await new Promise((res, rej) => { o.onerror = () => rej(o.error); o.onsuccess = () => res(o.result); });
    const n = [...d.objectStoreNames]; d.close(); return n.includes('chatTabs') && n.includes('settings');
  }, null, { timeout: 30000 });
  await page.waitForTimeout(900);
  return { ctx, page, errs };
};

const openDrawer = async (page) => {
  const has = await page.evaluate(() => Boolean(document.querySelector('[data-testid="ai-chat-widget"]')));
  if (!has) await page.evaluate(() => document.querySelector('[data-testid="stripe-btn-ai_chat"]')?.click());
  await page.waitForTimeout(1800);
};

try {
  // ---- A. send path ----
  {
    out.phase = 'send';
    const { ctx, page, errs } = await mkctx();
    await seedBase(page, false);
    await page.reload({ waitUntil: 'load' }); await page.waitForTimeout(2800);
    await openDrawer(page);
    await page.locator('textarea[aria-label="Nội dung tin nhắn trò chuyện AI"]').fill('Kiểm tra nhãn tab');
    out.sendBefore = await tabLabel(page);
    await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === 'Gửi tin nhắn')?.click());
    await page.waitForTimeout(250); out.send250 = await tabLabel(page);
    await page.waitForTimeout(550); out.send800 = await tabLabel(page);
    await page.waitForTimeout(700); out.send1500 = await tabLabel(page);
    await page.screenshot({ path: path.join(OUT, `t-${TAG}-send.png`) });
    out.sendErrors = errs;
    await ctx.close();
  }
  // ---- B. retry path (error row seeded + first call fails so a "Thử lại" exists) ----
  {
    out.phase = 'retry';
    out.calls = [];
    const { ctx, page, errs } = await mkctx();
    await seedBase(page, true);
    await page.reload({ waitUntil: 'load' }); await page.waitForTimeout(2800);
    await openDrawer(page);
    await page.waitForTimeout(1200);
    out.retryBefore = await tabLabel(page);
    // If the inline error card is not up, trigger it by sending one failing turn.
    if (!(await tabLabel(page)).hasRetry) {
      await page.locator('textarea[aria-label="Nội dung tin nhắn trò chuyện AI"]').fill('Gây lỗi');
      await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === 'Gửi tin nhắn')?.click());
      await page.waitForTimeout(5000);
      out.retryAfterFail = await tabLabel(page);
    }
    const clicked = await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find((x) => x.getAttribute('aria-label') === 'Thử lại'); if (!b) return false; b.click(); return true; });
    out.clickedRetry = clicked;
    await page.waitForTimeout(250); out.retry250 = await tabLabel(page);
    await page.waitForTimeout(550); out.retry800 = await tabLabel(page);
    await page.waitForTimeout(700); out.retry1500 = await tabLabel(page);
    await page.screenshot({ path: path.join(OUT, `t-${TAG}-retry.png`) });
    out.retryErrors = errs;
    await ctx.close();
  }
} finally { await browser.close(); server.close(); }
fs.writeFileSync(path.join(OUT, `t-${TAG}.json`), JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
