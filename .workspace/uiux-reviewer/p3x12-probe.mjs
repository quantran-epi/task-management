// Chốt: Enter/Space có thật sự kích hoạt, active chat-tab không đổi, focus ring khi Tab thật,
// và đếm dấu ✕ thực tế trên một tab.
import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const DIST = process.argv[2]; const OUT = process.argv[3]; const TAG = process.argv[4] || 'f';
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
const out = {};

const seed = (page) => page.evaluate(async () => {
  const o = indexedDB.open('PersonalTaskPlannerDB');
  const db = await new Promise((res, rej) => { o.onerror = () => rej(o.error); o.onsuccess = () => res(o.result); });
  const now = new Date().toISOString();
  const tx = db.transaction(['chatThreads', 'chatMessages', 'chatTabs'], 'readwrite');
  for (const s of ['chatThreads', 'chatMessages', 'chatTabs']) tx.objectStore(s).clear();
  tx.objectStore('chatThreads').put({ id: 'thr-A', scopeKey: 'global', scopeType: 'global', title: 'Chat', createdAt: now, updatedAt: now });
  tx.objectStore('chatThreads').put({ id: 'thr-B', scopeKey: 'global:chat:thr-B', scopeType: 'global', title: 'Chat 2', createdAt: now, updatedAt: now });
  tx.objectStore('chatTabs').put({ id: 'tab-A', threadId: 'thr-A', scopeKey: 'global', type: 'chat', title: 'Hội thoại chung', order: 1, active: true, createdAt: now, updatedAt: now,
    checkpoint: { requestId: '11111111-1111-4111-8111-111111111111', step: 'streaming', startedAt: now, status: 'interrupted' } });
  tx.objectStore('chatTabs').put({ id: 'tab-B', threadId: 'thr-B', scopeKey: 'global', type: 'chat', title: 'Hội thoại hai', order: 2, active: false, createdAt: now, updatedAt: now });
  await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
  db.close();
});

const chatState = (page) => page.evaluate(async () => {
  const active = [...document.querySelectorAll('[role="tab"][aria-selected="true"]')].find((t) => t.id.startsWith('chat-tab-'));
  const tabs = [...document.querySelectorAll('[role="tab"]')].filter((t) => t.id.startsWith('chat-tab-'));
  const marked = tabs.find((t) => t.querySelector('button[aria-label^="Bỏ dấu gián đoạn"]'));
  const glyphs = marked ? [...marked.querySelectorAll('svg')].map((s) => ({ cls: s.getAttribute('data-icon') ?? s.getAttribute('class') ?? 'svg',
    color: getComputedStyle(s.closest('button,span') ?? s).color, w: Math.round(s.getBoundingClientRect().width) })) : [];
  const btn = marked?.querySelector('button[aria-label^="Bỏ dấu gián đoạn"]');
  const cs = btn ? getComputedStyle(btn) : null;
  return { activeId: active?.id ?? null, markedTabId: marked?.id ?? null, hasDismiss: Boolean(btn),
    dismissRect: btn ? (() => { const r = btn.getBoundingClientRect(); return { w: +r.width.toFixed(1), h: +r.height.toFixed(1), x: Math.round(r.x), y: Math.round(r.y) }; })() : null,
    glyphs, focusOnDismiss: btn ? document.activeElement === btn : false,
    focusVisible: btn ? (() => { try { return btn.matches(':focus-visible'); } catch { return null; } })() : null,
    outline: cs ? `${cs.outlineStyle} ${cs.outlineWidth} ${cs.outlineColor}` : null };
});

const mk = async () => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(e.message));
  await page.goto(APP, { waitUntil: 'load' });
  await page.waitForFunction(async () => {
    const o = indexedDB.open('PersonalTaskPlannerDB');
    const d = await new Promise((res, rej) => { o.onerror = () => rej(o.error); o.onsuccess = () => res(o.result); });
    const n = [...d.objectStoreNames]; d.close(); return n.includes('chatTabs');
  }, null, { timeout: 30000 });
  await page.waitForTimeout(900);
  await seed(page);
  await page.reload({ waitUntil: 'load' }); await page.waitForTimeout(2600);
  const has = await page.evaluate(() => Boolean(document.querySelector('[data-testid="ai-chat-widget"]')));
  if (!has) await page.evaluate(() => document.querySelector('[data-testid="stripe-btn-ai_chat"]')?.click());
  await page.waitForTimeout(1800);
  return { ctx, page, errs };
};

// Real Tab presses until focus lands on the dismiss button.
const tabToDismiss = async (page) => {
  const path = [];
  await page.evaluate(() => document.getElementById('chat-tab-tab-A')?.focus());
  for (let i = 0; i < 15; i++) {
    await page.keyboard.press('Tab');
    const st = await page.evaluate(() => {
      const el = document.activeElement; const cs = el ? getComputedStyle(el) : null;
      return { aria: el?.getAttribute?.('aria-label') ?? el?.tagName ?? null,
        focusVisible: (() => { try { return el?.matches(':focus-visible'); } catch { return null; } })(),
        outline: cs ? `${cs.outlineStyle} ${cs.outlineWidth} ${cs.outlineColor}` : null };
    });
    path.push(st);
    if ((st.aria || '').startsWith('Bỏ dấu gián đoạn')) return { reached: true, presses: i + 1, path };
  }
  return { reached: false, presses: null, path };
};

try {
  {
    const { ctx, page, errs } = await mk();
    out.initial = await chatState(page);
    await page.screenshot({ path: path.join(OUT, `f-${TAG}-initial.png`) });
    // real keyboard focus
    const reach = await tabToDismiss(page);
    out.reach = { ...reach, state: await chatState(page) };
    await page.screenshot({ path: path.join(OUT, `f-${TAG}-focus.png`) });
    // Enter activates
    await page.keyboard.press('Enter');
    await page.waitForTimeout(900);
    out.afterEnter = await chatState(page);
    await ctx.close();
  }
  {
    const { ctx, page } = await mk();
    await tabToDismiss(page);
    await page.keyboard.press(' ');
    await page.waitForTimeout(900);
    out.afterSpace = await chatState(page);
    await ctx.close();
  }
} finally { await browser.close(); server.close(); }
fs.writeFileSync(path.join(OUT, `f-${TAG}.json`), JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
