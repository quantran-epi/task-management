// Verify 48d0e9c6: (1) một dấu ✕ duy nhất + glyph cảnh báo; (2) Enter/Space trả focus về tab + focus ring.
import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
const DIST = process.argv[2]; const OUT = process.argv[3]; const TAG = process.argv[4] || 'g';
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
const glyphs = (page) => page.evaluate(() => {
  const t = document.getElementById('chat-tab-tab-A');
  const d = t?.querySelector('button[aria-label^="Bỏ dấu gián đoạn"]');
  const c = t ? [...t.querySelectorAll('button')].find((b) => /^Đóng /.test(b.getAttribute('aria-label') || '')) : null;
  const rr = (el) => el ? (() => { const b = el.getBoundingClientRect(); return { left: Math.round(b.left), right: Math.round(b.right), w: +b.width.toFixed(1), h: +b.height.toFixed(1) }; })() : null;
  return { dismiss: rr(d), close: rr(c), gap: d && c ? Math.round(c.getBoundingClientRect().left - d.getBoundingClientRect().right) : null,
    svgsInTab: [...t.querySelectorAll('svg')].map((s) => ({ icon: s.getAttribute('data-icon'), w: Math.round(s.getBoundingClientRect().width), color: getComputedStyle(s).color })),
    warningCount: t.querySelectorAll('.anticon-warning').length, closeCount: t.querySelectorAll('.anticon-close').length,
    allSvgIconsInTab: [...t.querySelectorAll('svg')].map((s) => s.getAttribute('data-icon')) };
});
try {
  for (const theme of ['light', 'dark']) {
    const { ctx, page, errs } = await mk(theme);
    out[theme] = { glyphs: await glyphs(page) };
    await page.locator('#chat-tab-tab-A').screenshot({ path: path.join(OUT, `g-${TAG}-${theme}-tab.png`) });
    // --- Enter: focus must return to the tab, not BODY
    const focusedDismiss = await page.evaluate(() => { const b = document.querySelector('#chat-tab-tab-A button[aria-label^="Bỏ dấu gián đoạn"]'); if (!b) return null; b.focus(); return document.activeElement === b ? b.getAttribute('aria-label') : null; });
    await page.keyboard.press('Enter');
    await page.waitForTimeout(1000);
    out[theme].enter = { focusedDismiss, focusAfter: await page.evaluate(() => { const el = document.activeElement; const cs = el ? getComputedStyle(el) : null; return {
      tag: el?.tagName ?? null, id: el?.id ?? null, role: el?.getAttribute?.('role') ?? null, aria: el?.getAttribute?.('aria-label') ?? null,
      focusVisible: (() => { try { return el?.matches(':focus-visible'); } catch { return null; } })(),
      outline: cs ? `${cs.outlineStyle} ${cs.outlineWidth} ${cs.outlineColor}` : null }; }),
      hasDismiss: await page.evaluate(() => Boolean(document.querySelector('button[aria-label^="Bỏ dấu gián đoạn"]'))) };
    await page.screenshot({ path: path.join(OUT, `g-${TAG}-${theme}-after-enter.png`) });
    out[theme].errs = errs;
    await ctx.close();
  }
  // --- Space on a fresh page
  {
    const { ctx, page, errs } = await mk('light');
    const focusedDismiss = await page.evaluate(() => { const b = document.querySelector('#chat-tab-tab-A button[aria-label^="Bỏ dấu gián đoạn"]'); if (!b) return null; b.focus(); return document.activeElement === b ? b.getAttribute('aria-label') : null; });
    await page.keyboard.press('Space');
    await page.waitForTimeout(1000);
    out.space = { focusedDismiss, focusAfter: await page.evaluate(() => { const el = document.activeElement; const cs = el ? getComputedStyle(el) : null; return {
      tag: el?.tagName ?? null, id: el?.id ?? null, role: el?.getAttribute?.('role') ?? null,
      focusVisible: (() => { try { return el?.matches(':focus-visible'); } catch { return null; } })(),
      outline: cs ? `${cs.outlineStyle} ${cs.outlineWidth} ${cs.outlineColor}` : null }; }),
      hasDismiss: await page.evaluate(() => Boolean(document.querySelector('button[aria-label^="Bỏ dấu gián đoạn"]'))) };
    await page.screenshot({ path: path.join(OUT, `g-${TAG}-space.png`) });
    out.space.errs = errs;
    await ctx.close();
  }
} finally { await browser.close(); server.close(); }
fs.writeFileSync(path.join(OUT, `g-${TAG}.json`), JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
