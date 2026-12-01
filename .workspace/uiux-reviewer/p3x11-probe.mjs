// MEDIUM-2 chốt: (A) gửi bình thường — checkpoint ghi ngay nhưng nhãn KHÔNG "Bị gián đoạn";
// (B) lượt lỗi → "Thử lại" → nhãn KHÔNG "Bị gián đoạn" suốt lúc retry chạy.
import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const DIST = process.argv[2]; const OUT = process.argv[3]; const TAG = process.argv[4] || 't2';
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

const seed = (page) => page.evaluate(async () => {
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
  await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
  db.close();
});

const snap = (page) => page.evaluate(async () => {
  const o = indexedDB.open('PersonalTaskPlannerDB');
  const db = await new Promise((res, rej) => { o.onerror = () => rej(o.error); o.onsuccess = () => res(o.result); });
  const rows = await new Promise((res) => { const r = db.transaction('chatTabs').objectStore('chatTabs').getAll(); r.onsuccess = () => res(r.result); });
  db.close();
  const t = [...document.querySelectorAll('[role="tab"]')].find((x) => x.id.startsWith('chat-tab-'));
  return { aria: t?.getAttribute('aria-label') ?? null,
    hasDismiss: Boolean(t?.querySelector('button[aria-label^="Bỏ dấu gián đoạn"]')),
    hasRetry: [...document.querySelectorAll('button')].some((b) => b.getAttribute('aria-label') === 'Thử lại'),
    hasStop: [...document.querySelectorAll('button')].some((b) => b.getAttribute('aria-label') === 'Dừng sinh phản hồi'),
    checkpoint: (rows.find((r) => r.id === 'tab-A') ?? {}).checkpoint ?? null };
});

const mkctx = async () => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(e.message));
  let n = 0;
  await page.route('http://ai.test/**', async (route) => {
    n += 1; out.calls.push({ n, url: route.request().url() });
    await new Promise((r) => setTimeout(r, 2500));
    // Fail every chat call until the probe flips `out.allowOk` (internal retries included).
    const isChat = /\/v1\/chat\/completions/.test(route.request().url());
    if (isChat && !out.allowOk) return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: { message: 'simulated upstream failure' } }) }).catch(() => {});
    return route.fulfill({ status: 200, contentType: 'text/event-stream',
      body: 'data: {"id":"c1","object":"chat.completion.chunk","choices":[{"index":0,"delta":{"role":"assistant","content":"Đã xong."},"finish_reason":null}]}\n\ndata: {"id":"c1","object":"chat.completion.chunk","choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n' }).catch(() => {});
  });
  await page.goto(APP, { waitUntil: 'load' });
  await page.waitForFunction(async () => {
    const o = indexedDB.open('PersonalTaskPlannerDB');
    const d = await new Promise((res, rej) => { o.onerror = () => rej(o.error); o.onsuccess = () => res(o.result); });
    const nn = [...d.objectStoreNames]; d.close(); return nn.includes('chatTabs') && nn.includes('settings');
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
  // ---- A. normal send: checkpoint written immediately, badge must NOT show interrupted ----
  {
    out.allowOk = true;
    const { ctx, page, errs } = await mkctx();
    await seed(page); await page.reload({ waitUntil: 'load' }); await page.waitForTimeout(2800);
    await openDrawer(page);
    await page.locator('textarea[aria-label="Nội dung tin nhắn trò chuyện AI"]').fill('Kiểm tra nhãn tab');
    out.before = await snap(page);
    await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === 'Gửi tin nhắn')?.click());
    await page.waitForTimeout(250); out.a250 = await snap(page);
    await page.waitForTimeout(550); out.a800 = await snap(page);
    await page.screenshot({ path: path.join(OUT, `t2-${TAG}-send.png`) });
    out.aErrors = errs;
    await ctx.close();
  }
  // ---- B. retry: first turn fails (500), click "Thử lại", second turn succeeds slowly ----
  {
    out.calls = [];
    out.allowOk = false;
    const { ctx, page, errs } = await mkctx();
    await seed(page); await page.reload({ waitUntil: 'load' }); await page.waitForTimeout(2800);
    await openDrawer(page);
    await page.locator('textarea[aria-label="Nội dung tin nhắn trò chuyện AI"]').fill('Lượt sẽ lỗi');
    await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === 'Gửi tin nhắn')?.click());
    // wait for the error card
    let hasRetry = false;
    for (let i = 0; i < 40; i++) {
      await page.waitForTimeout(500);
      hasRetry = await page.evaluate(() => [...document.querySelectorAll('button')].some((b) => b.getAttribute('aria-label') === 'Thử lại'));
      if (hasRetry) break;
    }
    out.afterFail = { hasRetry, ...(await snap(page)) };
    out.allowOk = true;
    const clicked = await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find((x) => x.getAttribute('aria-label') === 'Thử lại'); if (!b) return false; b.click(); return true; });
    out.clickedRetry = clicked;
    const series = [];
    for (const t of [250, 550, 700, 1000, 1500]) { await page.waitForTimeout(t); series.push({ at: t, ...(await snap(page)) }); }
    out.retrySeries = series;
    await page.screenshot({ path: path.join(OUT, `t2-${TAG}-retry.png`) });
    out.bErrors = errs;
    await ctx.close();
  }
} finally { await browser.close(); server.close(); }
fs.writeFileSync(path.join(OUT, `t2-${TAG}.json`), JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
