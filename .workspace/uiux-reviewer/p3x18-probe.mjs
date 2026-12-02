// Verify focus ring (3 mục): (1) tab inactive bằng bàn phím có outline accent; (2) nút bỏ dấu có outline;
// (3) click chuột vào tab KHÔNG hiện outline. Light + dark, DSR 2 để thấy viền.
import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
const DIST = process.argv[2]; const OUT = process.argv[3]; const TAG = process.argv[4] || 'r';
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
  const page = await ctx.newPage(); const errs = []; page.on('pageerror', (e) => errs.push(e.message));
  await page.addInitScript((t) => { try { localStorage.setItem('taskmate_theme', t); } catch {} }, theme);
  await page.goto(APP, { waitUntil: 'load' });
  await page.waitForFunction(async () => { const o = indexedDB.open('PersonalTaskPlannerDB'); const d = await new Promise((res, rej) => { o.onerror = () => rej(o.error); o.onsuccess = () => res(o.result); }); const n = [...d.objectStoreNames]; d.close(); return n.includes('chatTabs'); }, null, { timeout: 30000 });
  await page.waitForTimeout(900); await seed(page); await page.reload({ waitUntil: 'load' }); await page.waitForTimeout(2600);
  const has = await page.evaluate(() => Boolean(document.querySelector('[data-testid="ai-chat-widget"]')));
  if (!has) await page.evaluate(() => document.querySelector('[data-testid="stripe-btn-ai_chat"]')?.click());
  await page.waitForTimeout(1800);
  return { ctx, page, errs };
};
const styleOf = (page, sel) => page.evaluate((s) => {
  const el = document.querySelector(s); if (!el) return null;
  const cs = getComputedStyle(el);
  return { sel: s, id: el.id || null, role: el.getAttribute('role'), aria: el.getAttribute('aria-label'),
    focused: document.activeElement === el,
    focusVisible: (() => { try { return el.matches(':focus-visible'); } catch { return null; } })(),
    outlineStyle: cs.outlineStyle, outlineWidth: cs.outlineWidth, outlineColor: cs.outlineColor, outlineOffset: cs.outlineOffset,
    boxShadow: cs.boxShadow, accent: getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || getComputedStyle(el).getPropertyValue('--accent').trim() };
}, sel);
try {
  for (const theme of ['light', 'dark']) {
    const { ctx, page, errs } = await mk(theme);
    const res = {};

    // --- 1. Tab INACTIVE qua bàn phím: focus tab A (active) rồi ArrowRight -> tab B (inactive)
    await page.evaluate(() => document.getElementById('chat-tab-tab-A')?.focus());
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(300);
    res.keyboardTabInactive = await styleOf(page, '#chat-tab-tab-B');
    await page.locator('#chat-tab-tab-B').screenshot({ path: path.join(OUT, `r-${TAG}-${theme}-tabB-keyboard.png`) });

    // --- 3. Click chuột vào tab (tab A) -> KHÔNG outline
    const box = await page.evaluate(() => { const el = document.getElementById('chat-tab-tab-A'); const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
    await page.mouse.click(box.x, box.y);
    await page.waitForTimeout(400);
    const mouseA = await styleOf(page, '#chat-tab-tab-A');
    const mouseB = await styleOf(page, '#chat-tab-tab-B');
    res.mouseClick = { clickedTabA: mouseA, prevTabB: mouseB };
    await page.locator('#chat-tab-tab-A').screenshot({ path: path.join(OUT, `r-${TAG}-${theme}-after-mouse.png`) });

    // --- 2. Focus nút bỏ dấu (programmatic, vì tabIndex -1)
    const dsel = '#chat-tab-tab-A button[aria-label^="Bỏ dấu gián đoạn"]';
    await page.evaluate((s) => document.querySelector(s)?.focus(), dsel);
    await page.waitForTimeout(250);
    res.keyboardDismiss = await styleOf(page, dsel);
    await page.locator('#chat-tab-tab-A').screenshot({ path: path.join(OUT, `r-${TAG}-${theme}-dismiss-focus.png`) });

    // --- regression: outline:none vẫn còn trên tab khi không focus (không bị rule mới phá)
    await page.evaluate(() => document.activeElement?.blur());
    await page.waitForTimeout(200);
    res.idleNoOutline = await styleOf(page, '#chat-tab-tab-A');

    res.errs = errs;
    out[theme] = res;
    await ctx.close();
  }
} finally { await browser.close(); server.close(); }
fs.writeFileSync(path.join(OUT, `r-${TAG}.json`), JSON.stringify(out, null, 2));
const short = (s) => s ? { focused: s.focused, fv: s.focusVisible, outline: `${s.outlineStyle} ${s.outlineWidth} ${s.outlineColor}`, offset: s.outlineOffset, shadow: s.boxShadow, accent: s.accent } : null;
for (const t of ['light', 'dark']) {
  console.log('==', t);
  console.log(' kb tab inactive ', JSON.stringify(short(out[t].keyboardTabInactive)));
  console.log(' mouse tab A     ', JSON.stringify(short(out[t].mouseClick.clickedTabA)));
  console.log(' mouse prev tabB ', JSON.stringify(short(out[t].mouseClick.prevTabB)));
  console.log(' kb dismiss      ', JSON.stringify(short(out[t].keyboardDismiss)));
  console.log(' idle tab A      ', JSON.stringify(short(out[t].idleNoOutline)));
  console.log(' errors          ', JSON.stringify(out[t].errs));
}
