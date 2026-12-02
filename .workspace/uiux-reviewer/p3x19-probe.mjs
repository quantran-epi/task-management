// Chẩn đoán: (a) vì sao rule focus ring không ăn trên tab; (b) nút dismiss có outline khi focus bằng keyboard modality.
import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
const DIST = process.argv[2]; const OUT = process.argv[3]; const TAG = process.argv[4] || 'q';
fs.mkdirSync(OUT, { recursive: true });
const BASE = '/task-management/';
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const server = http.createServer((req, res) => { let rel = decodeURIComponent(req.url.split('?')[0]); if (!rel.startsWith(BASE)) return res.writeHead(404).end('x'); rel = rel.slice(BASE.length) || 'index.html'; if (rel.endsWith('/')) rel += 'index.html'; fs.readFile(path.join(DIST, rel), (err, buf) => { if (err) return res.writeHead(404).end('x'); res.writeHead(200, { 'content-type': MIME[path.extname(rel)] ?? 'application/octet-stream' }).end(buf); }); });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const APP = `http://127.0.0.1:${server.address().port}${BASE}`;
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const out = {};
try {
  const theme = process.env.THEME || 'light';
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  await page.addInitScript((t) => { try { localStorage.setItem('taskmate_theme', t); } catch {} }, theme);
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

  // 1) Cascade: inline style vs rule
  await page.evaluate(() => document.getElementById('chat-tab-tab-A')?.focus());
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(300);
  out.cascade = await page.evaluate(() => {
    const tb = document.getElementById('chat-tab-tab-B');
    const cs = getComputedStyle(tb);
    const matches = [];
    for (const sheet of document.styleSheets) {
      let rules = []; try { rules = [...sheet.cssRules]; } catch { continue; }
      for (const r of rules) {
        if (r.selectorText && /ai-chat-tab-bar/.test(r.selectorText)) matches.push({ selector: r.selectorText, css: r.cssText.replace(/\s+/g, ' ').slice(0, 200) });
      }
    }
    return { inlineStyleAttr: tb.getAttribute('style'), fv: tb.matches(':focus-visible'),
      outline: [cs.outlineStyle, cs.outlineWidth, cs.outlineColor, cs.outlineOffset].join(' | '),
      matchesRule: tb.matches(".ai-chat-tab-bar [role='tab']:focus-visible"),
      ruleSheets: matches };
  });

  // 2) Dismiss: keyboard modality (ArrowRight pressed) then focus()
  out.dismissKeyboardModality = await page.evaluate(() => {
    const b = document.querySelector('#chat-tab-tab-A button[aria-label^="Bỏ dấu gián đoạn"]');
    b.focus();
    const cs = getComputedStyle(b);
    return { fv: b.matches(':focus-visible'), focused: document.activeElement === b,
      outline: [cs.outlineStyle, cs.outlineWidth, cs.outlineColor, cs.outlineOffset].join(' | '),
      inlineStyleAttr: b.getAttribute('style')?.slice(0, 160) ?? null };
  });
  await page.locator('#chat-tab-tab-A').screenshot({ path: path.join(OUT, `q-${TAG}-dismiss-kb.png`) });

  // 3) Same but after a real Tab key (fresh doc focus) — check :focus-visible heuristic
  out.dismissAfterTabKey = await page.evaluate(() => {
    const b = document.querySelector('#chat-tab-tab-A button[aria-label^="Bỏ dấu gián đoạn"]');
    b.blur();
    return { blurred: document.activeElement === document.body };
  });
  await page.keyboard.press('Tab');
  await page.evaluate(() => { const b = document.querySelector('#chat-tab-tab-A button[aria-label^="Bỏ dấu gián đoạn"]'); b?.focus(); });
  await page.waitForTimeout(150);
  out.dismissAfterTabKey = await page.evaluate(() => { const b = document.querySelector('#chat-tab-tab-A button[aria-label^="Bỏ dấu gián đoạn"]'); const cs = getComputedStyle(b);
    return { focused: document.activeElement === b, fv: b.matches(':focus-visible'), outline: [cs.outlineStyle, cs.outlineWidth, cs.outlineColor, cs.outlineOffset].join(' | ') }; });
  await page.locator('#chat-tab-tab-A').screenshot({ path: path.join(OUT, `q-${TAG}-dismiss-after-tab.png`) });

  // 4) Mouse click on tab: must have no ring
  const box = await page.evaluate(() => { const el = document.getElementById('chat-tab-tab-A'); const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  await page.mouse.click(box.x, box.y);
  await page.waitForTimeout(300);
  out.mouseClick = await page.evaluate(() => { const el = document.getElementById('chat-tab-tab-A'); const cs = getComputedStyle(el);
    return { focused: document.activeElement === el, fv: el.matches(':focus-visible'), outline: [cs.outlineStyle, cs.outlineWidth, cs.outlineColor].join(' | ') }; });
  await page.locator('#chat-tab-tab-A').screenshot({ path: path.join(OUT, `q-${TAG}-mouse.png`) });
} finally { await browser.close(); server.close(); }
fs.writeFileSync(path.join(OUT, `q-${TAG}.json`), JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
