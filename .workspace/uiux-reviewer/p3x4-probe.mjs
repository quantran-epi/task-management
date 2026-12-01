// Focused: dismiss button — mouse click, Enter, Space, Tab reach, arrow keys; tab switch side effects.
import { chromium } from 'playwright';
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const DIST = process.argv[2]; const OUT = process.argv[3];
fs.mkdirSync(OUT, { recursive: true });
const BASE = '/task-management/';
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const server = http.createServer((req, res) => { let rel = decodeURIComponent(req.url.split('?')[0]); if (!rel.startsWith(BASE)) return res.writeHead(404).end('x'); rel = rel.slice(BASE.length) || 'index.html'; if (rel.endsWith('/')) rel += 'index.html'; fs.readFile(path.join(DIST, rel), (err, buf) => { if (err) return res.writeHead(404).end('x'); res.writeHead(200, { 'content-type': MIME[path.extname(rel)] ?? 'application/octet-stream' }).end(buf); }); });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const APP = `http://127.0.0.1:${server.address().port}${BASE}`;
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const seed = (page) => page.evaluate(async () => {
  const o = indexedDB.open('PersonalTaskPlannerDB');
  const db = await new Promise((res, rej) => { o.onerror = () => rej(o.error); o.onsuccess = () => res(o.result); });
  const now = new Date().toISOString();
  const tx = db.transaction(['chatThreads', 'chatMessages', 'chatTabs'], 'readwrite');
  // Idempotent: the app may already own `scopeKey: 'global'` (unique index) from a previous boot.
  tx.objectStore('chatThreads').clear();
  tx.objectStore('chatTabs').clear();
  tx.objectStore('chatMessages').clear();
  tx.objectStore('chatThreads').put({ id: 'thr-A', scopeKey: 'global', scopeType: 'global', title: 'Chat', createdAt: now, updatedAt: now });
  tx.objectStore('chatThreads').put({ id: 'thr-B', scopeKey: 'global:chat:thr-B', scopeType: 'global', title: 'Chat 2', createdAt: now, updatedAt: now });
  tx.objectStore('chatTabs').put({ id: 'tab-A', threadId: 'thr-A', scopeKey: 'global', type: 'chat', title: 'Hội thoại chung', order: 1, active: true, createdAt: now, updatedAt: now,
    checkpoint: { requestId: '11111111-1111-4111-8111-111111111111', step: 'streaming', startedAt: now, status: 'interrupted' } });
  tx.objectStore('chatTabs').put({ id: 'tab-B', threadId: 'thr-B', scopeKey: 'global', type: 'chat', title: 'Hội thoại hai', order: 2, active: false, createdAt: now, updatedAt: now });
  tx.objectStore('chatMessages').put({ id: 'd1', role: 'user', content: 'Việc sẽ bị cắt', threadId: 'thr-A', createdAt: now, updatedAt: now });
  await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
});
const openDrawer = async (page) => {
  await page.goto(APP, { waitUntil: 'load' });
  await page.waitForFunction(async () => { const o = indexedDB.open('PersonalTaskPlannerDB'); const d = await new Promise((res, rej) => { o.onerror = () => rej(o.error); o.onsuccess = () => res(o.result); }); const n = [...d.objectStoreNames]; d.close(); return n.includes('chatTabs'); }, null, { timeout: 30000 });
  await page.waitForTimeout(700);
  await seed(page);
  await page.reload({ waitUntil: 'load' }); await page.waitForTimeout(2400);
  // The stripe button TOGGLES: only click when the drawer is not already open, or the second
  // call would close the very panel we came back to measure.
  const open = await page.evaluate(() => Boolean(document.querySelector('[data-testid="ai-chat-widget"]')));
  if (!open) {
    await page.evaluate(() => document.querySelector('[data-testid="stripe-btn-ai_chat"]')?.click());
  }
  await page.waitForTimeout(1700);
};
const state = (page) => page.evaluate(() => {
  const d = document.querySelector('[role="tab"][id^="chat-tab-"] button[aria-label^="Bỏ dấu gián đoạn"]');
  const sel = document.querySelector('[role="tab"][id^="chat-tab-"][aria-selected="true"]');
  const active = document.activeElement;
  return { hasDismiss: Boolean(d), selectedTab: sel?.id ?? null, activeAria: active?.getAttribute?.('aria-label') ?? null, activeTag: active?.tagName, activeIsDismiss: active === d,
    dismissRect: d ? (() => { const r = d.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), x: r.left, y: r.top }; })() : null };
});
const out = {};
try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(e.message));

  // A. Mouse click.
  await openDrawer(page);
  const s0 = await state(page);
  await page.mouse.click(s0.dismissRect.x + s0.dismissRect.w / 2, s0.dismissRect.y + s0.dismissRect.h / 2);
  await page.waitForTimeout(800);
  out.mouse = { before: s0, after: await state(page) };
  await page.screenshot({ path: path.join(OUT, 'd-mouse-after.png') });

  // B. Enter after focusing the dismiss directly (show focus ring).
  await openDrawer(page);
  await page.evaluate(() => document.querySelector('[role="tab"][id^="chat-tab-"] button[aria-label^="Bỏ dấu gián đoạn"]')?.focus());
  out.focus = await page.evaluate(() => {
    const d = document.querySelector('[role="tab"][id^="chat-tab-"] button[aria-label^="Bỏ dấu gián đoạn"]');
    if (!d) return { missing: true, tabCount: document.querySelectorAll('[role="tab"][id^="chat-tab-"]').length, bodyHasInterrupted: /gián đoạn/i.test(document.body.innerText) };
    const cs = getComputedStyle(d);
    return { focusVisible: d.matches(':focus-visible'), outline: `${cs.outlineStyle}/${cs.outlineWidth}/${cs.outlineColor}`, boxShadow: cs.boxShadow, tabIndex: d.tabIndex, active: document.activeElement === d };
  });
  await page.screenshot({ path: path.join(OUT, 'd-focus-ring.png') });
  const beforeEnter = await state(page);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(700);
  out.enter = { before: beforeEnter, after: await state(page) };

  // C. Space after focusing the dismiss.
  await openDrawer(page);
  await page.evaluate(() => document.querySelector('[role="tab"][id^="chat-tab-"] button[aria-label^="Bỏ dấu gián đoạn"]')?.focus());
  const beforeSpace = await state(page);
  await page.keyboard.press('Space');
  await page.waitForTimeout(700);
  out.space = { before: beforeSpace, after: await state(page) };

  // D. Tab reach from the selected tab; record full focus path + outline.
  await openDrawer(page);
  await page.evaluate(() => document.querySelector('[role="tab"][id^="chat-tab-"][aria-selected="true"]')?.focus());
  const tpath = [];
  for (let i = 0; i < 10; i++) {
    await page.keyboard.press('Tab');
    const st = await page.evaluate(() => { const el = document.activeElement; const cs = el ? getComputedStyle(el) : null;
      return { aria: el?.getAttribute?.('aria-label') ?? null, tag: el?.tagName, outline: cs ? `${cs.outlineStyle}/${cs.outlineWidth}` : null, fv: el?.matches?.(':focus-visible') ?? null }; });
    tpath.push(st);
    if (st.aria && st.aria.startsWith('Bỏ dấu gián đoạn')) break;
  }
  out.tabPath = tpath;

  // E. Arrow keys from the selected tab (must still move within tablist).
  await page.evaluate(() => document.querySelector('[role="tab"][id^="chat-tab-"][aria-selected="true"]')?.focus());
  const a0 = await page.evaluate(() => ({ active: document.activeElement?.id, sel: document.querySelector('[role="tab"][aria-selected="true"]')?.id }));
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(300);
  const a1 = await page.evaluate(() => ({ active: document.activeElement?.id, sel: document.querySelector('[role="tab"][aria-selected="true"]')?.id }));
  await page.keyboard.press('Enter');
  await page.waitForTimeout(400);
  const a2 = await page.evaluate(() => ({ active: document.activeElement?.id, sel: document.querySelector('[role="tab"][aria-selected="true"]')?.id }));
  out.arrows = { start: a0, afterRight: a1, afterEnter: a2 };

  out.errors = errs;
  await ctx.close();
} finally { await browser.close(); server.close(); }
fs.writeFileSync(path.join(OUT, 'f-report.json'), JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 1));
