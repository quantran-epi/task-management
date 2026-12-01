// Vòng verify sau c619939e: 5 mục nút bỏ dấu + MEDIUM-2 (+250ms) + retry + 1 dấu ✕.
import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const DIST = process.argv[2]; const OUT = process.argv[3]; const TAG = process.argv[4] || 'c6';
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

const openDb = `async () => { const o = indexedDB.open('PersonalTaskPlannerDB'); const d = await new Promise((res, rej) => { o.onerror = () => rej(o.error); o.onsuccess = () => res(o.result); }); return d; }`;

const seedTabs = (page) => page.evaluate(async (openDbSrc) => {
  const getDb = eval('(' + openDbSrc + ')');
  const db = await getDb();
  const now = new Date().toISOString();
  const tx = db.transaction(['chatThreads', 'chatMessages', 'chatTabs'], 'readwrite');
  for (const s of ['chatThreads', 'chatMessages', 'chatTabs']) tx.objectStore(s).clear();
  tx.objectStore('chatThreads').put({ id: 'thr-A', scopeKey: 'global', scopeType: 'global', title: 'Chat', createdAt: now, updatedAt: now });
  tx.objectStore('chatThreads').put({ id: 'thr-B', scopeKey: 'global:chat:thr-B', scopeType: 'global', title: 'Chat 2', createdAt: now, updatedAt: now });
  tx.objectStore('chatTabs').put({ id: 'tab-A', threadId: 'thr-A', scopeKey: 'global', type: 'chat', title: 'Hội thoại chung', order: 1, active: true, createdAt: now, updatedAt: now,
    checkpoint: { requestId: '11111111-1111-4111-8111-111111111111', step: 'streaming', startedAt: now, status: 'interrupted' } });
  tx.objectStore('chatTabs').put({ id: 'tab-B', threadId: 'thr-B', scopeKey: 'global', type: 'chat', title: 'Hội thoại hai', order: 2, active: false, createdAt: now, updatedAt: now });
  tx.objectStore('chatMessages').put({ id: 'd1', role: 'user', content: 'Việc sẽ bị cắt', threadId: 'thr-A', createdAt: now, updatedAt: now });
  await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
  db.close();
}, openDb);

const launch = async (theme = 'light') => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(e.message));
  await page.addInitScript((t) => { try { localStorage.setItem('taskmate_theme', t); } catch {} }, theme);
  await page.goto(APP, { waitUntil: 'load' });
  await page.waitForFunction(async () => {
    const o = indexedDB.open('PersonalTaskPlannerDB');
    const d = await new Promise((res, rej) => { o.onerror = () => rej(o.error); o.onsuccess = () => res(o.result); });
    const n = [...d.objectStoreNames]; d.close(); return n.includes('chatTabs');
  }, null, { timeout: 30000 });
  await page.waitForTimeout(900);
  return { ctx, page, errs };
};

const openDrawer = async (page) => {
  const has = await page.evaluate(() => Boolean(document.querySelector('[data-testid="ai-chat-widget"]')));
  if (!has) await page.evaluate(() => document.querySelector('[data-testid="stripe-btn-ai_chat"]')?.click());
  await page.waitForTimeout(1800);
};

const snap = (page) => page.evaluate(async (openDbSrc) => {
  const getDb = eval('(' + openDbSrc + ')');
  const db = await getDb();
  const rows = await new Promise((res) => { const r = db.transaction('chatTabs').objectStore('chatTabs').getAll(); r.onsuccess = () => res(r.result); });
  db.close();
  const tabs = [...document.querySelectorAll('[role="tab"]')].filter((t) => t.id.startsWith('chat-tab-'));
  const dismissBtns = [...document.querySelectorAll('[role="tab"] button[aria-label^="Bỏ dấu gián đoạn"]')];
  const closeBtns = [...document.querySelectorAll('[role="tab"] button[aria-label^="Đóng "]')];
  const desc = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return {
    w: +r.width.toFixed(1), h: +r.height.toFixed(1), x: Math.round(r.x), y: Math.round(r.y),
    tabIndex: el.tabIndex, aria: el.getAttribute('aria-label'), title: el.getAttribute('title'),
    outline: `${cs.outlineStyle} ${cs.outlineWidth} ${cs.outlineColor}`, focusVisible: (() => { try { return el.matches(':focus-visible'); } catch { return null; } })() }; };
  const activeTab = tabs.find((t) => t.getAttribute('aria-selected') === 'true');
  const inactiveTab = tabs.find((t) => t.getAttribute('aria-selected') !== 'true');
  const inTab = (tab) => tab ? [...tab.querySelectorAll('button')].map((b) => ({ aria: b.getAttribute('aria-label'), ...desc(b) })) : [];
  return {
    activeId: activeTab?.id ?? null, inactiveId: inactiveTab?.id ?? null,
    activeTabAria: activeTab?.getAttribute('aria-label') ?? null, inactiveTabAria: inactiveTab?.getAttribute('aria-label') ?? null,
    dbTabs: rows.map((t) => ({ id: t.id, checkpoint: t.checkpoint ?? null })),
    dismissCount: dismissBtns.length,
    dismissActive: desc(dismissBtns.find((b) => activeTab?.contains(b)) ?? null),
    dismissInactive: desc(dismissBtns.find((b) => inactiveTab?.contains(b)) ?? null),
    closeCount: closeBtns.length,
    buttonsActiveTab: inTab(activeTab),
    bodyText: document.body.innerText.slice(0, 400),
  };
}, openDb);

const report = {};
try {
  // ---------- 1-5: keyboard + target + tabIndex ----------
  {
    const { ctx, page, errs } = await launch();
    await seedTabs(page); await page.reload({ waitUntil: 'load' }); await page.waitForTimeout(2600);
    await openDrawer(page);
    report.marker = { initial: await snap(page), errors: errs };
    await page.screenshot({ path: path.join(OUT, `m-${TAG}-initial.png`) });

    // inactive tab's dismiss tabIndex
    const focusCtl = (label) => page.evaluate((lab) => {
      const b = [...document.querySelectorAll('[role="tab"] button')].find((x) => (x.getAttribute('aria-label') || '') === lab);
      if (!b) return null; b.focus(); return document.activeElement === b;
    }, label);

    // Enter on active-tab dismiss
    const activeDismissLabel = report.marker.initial.dismissActive?.aria;
    const focusedEnter = await focusCtl(activeDismissLabel);
    const beforeEnter = await page.evaluate(() => ({ active: document.querySelector('[role="tab"][aria-selected="true"]')?.id, has: Boolean(document.querySelector('button[aria-label^="Bỏ dấu gián đoạn"]')) }));
    await page.keyboard.press('Enter');
    await page.waitForTimeout(900);
    const afterEnter = await page.evaluate(() => ({ active: document.querySelector('[role="tab"][aria-selected="true"]')?.id, has: Boolean(document.querySelector('button[aria-label^="Bỏ dấu gián đoạn"]')) }));
    const dbAfterEnter = await page.evaluate(async (openDbSrc) => { const getDb = eval('(' + openDbSrc + ')'); const db = await getDb(); const r = await new Promise((res) => { const q = db.transaction('chatTabs').objectStore('chatTabs').get('tab-A'); q.onsuccess = () => res(q.result); }); db.close(); return r?.checkpoint ?? null; }, openDb);
    report.enter = { focusedEnter, beforeEnter, afterEnter, checkpoint: dbAfterEnter };
    await page.screenshot({ path: path.join(OUT, `m-${TAG}-after-enter.png`) });

    // Space (re-seed)
    await seedTabs(page); await page.reload({ waitUntil: 'load' }); await page.waitForTimeout(2600);
    await openDrawer(page);
    const focusedSpace = await focusCtl(activeDismissLabel);
    const beforeSpace = await page.evaluate(() => ({ active: document.querySelector('[role="tab"][aria-selected="true"]')?.id, has: Boolean(document.querySelector('button[aria-label^="Bỏ dấu gián đoạn"]')) }));
    await page.keyboard.press(' ');
    await page.waitForTimeout(900);
    report.space = { focusedSpace, before: beforeSpace, after: await page.evaluate(() => ({ active: document.querySelector('[role="tab"][aria-selected="true"]')?.id, has: Boolean(document.querySelector('button[aria-label^="Bỏ dấu gián đoạn"]')) })) };
    await page.screenshot({ path: path.join(OUT, `m-${TAG}-after-space.png`) });

    // Delete / Backspace must NOT close the tab
    for (const key of ['Delete', 'Backspace']) {
      await seedTabs(page); await page.reload({ waitUntil: 'load' }); await page.waitForTimeout(2600);
      await openDrawer(page);
      const focused = await focusCtl(activeDismissLabel);
      const beforeTabs = await page.evaluate(() => [...document.querySelectorAll('[role="tab"]')].filter((t) => t.id.startsWith('chat-tab-')).map((t) => t.id));
      await page.keyboard.press(key);
      await page.waitForTimeout(900);
      const after = await page.evaluate(async (openDbSrc) => {
        const getDb = eval('(' + openDbSrc + ')'); const db = await getDb();
        const rows = await new Promise((res) => { const r = db.transaction('chatTabs').objectStore('chatTabs').getAll(); r.onsuccess = () => res(r.result); });
        db.close();
        return { domTabs: [...document.querySelectorAll('[role="tab"]')].filter((t) => t.id.startsWith('chat-tab-')).map((t) => t.id),
          dbTabs: rows.map((t) => t.id), hasDismiss: Boolean(document.querySelector('button[aria-label^="Bỏ dấu gián đoạn"]')) };
      }, openDb);
      report[key] = { focused, beforeTabs, after, closedTab: beforeTabs.length !== after.dbTabs.length || beforeTabs.length !== after.domTabs.length };
      await page.screenshot({ path: path.join(OUT, `m-${TAG}-after-${key}.png`) });
    }

    // Tab order + arrows still fine
    await seedTabs(page); await page.reload({ waitUntil: 'load' }); await page.waitForTimeout(2600);
    await openDrawer(page);
    await page.evaluate(() => document.querySelector('[role="tab"][aria-selected="true"]')?.focus());
    const tabPath = [];
    for (let i = 0; i < 8; i++) { await page.keyboard.press('Tab'); tabPath.push(await page.evaluate(() => document.activeElement?.getAttribute?.('aria-label') ?? document.activeElement?.tagName)); }
    await page.evaluate(() => document.querySelector('[role="tab"][aria-selected="true"]')?.focus());
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(250);
    report.tabOrder = { tabPath, arrowRight: await page.evaluate(() => document.activeElement?.id) };
    await ctx.close();
  }

  // ---------- MEDIUM-2: send a normal turn, sample at +250 / +800 ----------
  {
    const { ctx, page, errs } = await launch();
    // add artificial latency to the model call so prelude is slow (like production)
    await page.route('**/*', async (route) => {
      const u = route.request().url();
      if (/anthropic|openai|chat\/completions|messages/i.test(u)) { await new Promise((r) => setTimeout(r, 2500)); }
      await route.continue().catch(() => {});
    });
    await page.evaluate(async (openDbSrc) => {
      const getDb = eval('(' + openDbSrc + ')'); const db = await getDb();
      const now = new Date().toISOString();
      const tx = db.transaction(['chatThreads', 'chatMessages', 'chatTabs'], 'readwrite');
      for (const s of ['chatThreads', 'chatMessages', 'chatTabs']) tx.objectStore(s).clear();
      tx.objectStore('chatThreads').put({ id: 'thr-A', scopeKey: 'global', scopeType: 'global', title: 'Chat', createdAt: now, updatedAt: now });
      tx.objectStore('chatTabs').put({ id: 'tab-A', threadId: 'thr-A', scopeKey: 'global', type: 'chat', title: 'Hội thoại chung', order: 1, active: true, createdAt: now, updatedAt: now });
      await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
      db.close();
    }, openDb);
    await page.reload({ waitUntil: 'load' }); await page.waitForTimeout(2600);
    await openDrawer(page);
    const ta = page.locator('textarea[aria-label="Nội dung tin nhắn trò chuyện AI"]');
    await ta.fill('Kiểm tra nhãn tab');
    const tabLabel = () => page.evaluate(() => {
      const t = [...document.querySelectorAll('[role="tab"]')].find((x) => x.id.startsWith('chat-tab-'));
      return { aria: t?.getAttribute('aria-label') ?? null, hasDismiss: Boolean(t?.querySelector('button[aria-label^="Bỏ dấu gián đoạn"]')) };
    });
    const t0 = Date.now();
    await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === 'Gửi tin nhắn')?.click());
    const s250 = await page.waitForTimeout(250).then(tabLabel);
    const s800 = await page.waitForTimeout(550).then(tabLabel);
    const s1500 = await page.waitForTimeout(700).then(tabLabel);
    report.send = { t0, s250, s800, s1500, errors: errs };
    await page.screenshot({ path: path.join(OUT, `m-${TAG}-send.png`) });
    await ctx.close();
  }
} finally { await browser.close(); server.close(); }
fs.writeFileSync(path.join(OUT, `m-${TAG}.json`), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
