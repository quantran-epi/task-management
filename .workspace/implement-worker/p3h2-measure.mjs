// P3-H2 re-measure: does the search input keep a usable width at the two widths the reviewer
// found broken (docked drawer 900px, game modal 375px)? Builds nothing itself — takes a static
// dist so the numbers describe the committed tree.
import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const argv = process.argv.slice(2);
const arg = (n, d) => { const i = argv.indexOf(`--${n}`); return i >= 0 && argv[i + 1] ? argv[i + 1] : d; };
const DIST = arg('dist');
const OUT = arg('out');
if (!DIST || !OUT) { console.error('usage: p3h2-measure.mjs --dist <dir> --out <dir>'); process.exit(2); }
fs.mkdirSync(OUT, { recursive: true });

const BASE = '/task-management/';
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const server = http.createServer((req, res) => {
  let rel = decodeURIComponent(req.url.split('?')[0]);
  if (!rel.startsWith(BASE)) return res.writeHead(404).end('x');
  rel = rel.slice(BASE.length) || 'index.html';
  if (rel.endsWith('/')) rel += 'index.html';
  fs.readFile(path.join(DIST, rel), (err, buf) => {
    if (err) return fs.readFile(path.join(DIST, 'index.html'), (e, h) => res.writeHead(200, { 'content-type': 'text/html' }).end(h));
    res.writeHead(200, { 'content-type': MIME[path.extname(rel)] ?? 'application/octet-stream' }).end(buf);
  });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const APP = `http://127.0.0.1:${server.address().port}${BASE}`;
const browser = await chromium.launch({ channel: 'chrome', headless: true });

const GAME_ROWS = [
  { id: 'g1', role: 'user', content: 'Chuẩn bị báo cáo tuần này' },
  { id: 'g2', role: 'assistant', content: 'Báo cáo tuần đã xong, còn hoá đơn tháng 12.', agentId: 'lead-1' },
  { id: 'g3', role: 'assistant', content: 'Hoá đơn tháng 12 cần duyệt trước thứ Sáu.', agentId: 'lead-1' },
  { id: 'g4', role: 'user', content: 'Cảm ơn, kiểm tra giúp tôi.' },
  { id: 'g5', role: 'assistant', content: 'Đã kiểm tra xong. Hoá đơn khớp sổ.', agentId: 'lead-1' },
];

async function seed(page) {
  await page.evaluate(async ({ messages }) => {
    const open = indexedDB.open('PersonalTaskPlannerDB');
    const db = await new Promise((res, rej) => { open.onerror = () => rej(open.error); open.onsuccess = () => res(open.result); });
    const now = new Date().toISOString();
    const tx = db.transaction(['aiTeams', 'aiLeads', 'aiEmployees', 'chatThreads', 'chatMessages', 'chatTabs'], 'readwrite');
    tx.objectStore('aiTeams').put({ id: 'team-1', name: 'Nhóm một', leadId: 'lead-1', budgetTokens: 100000, createdAt: now, updatedAt: now });
    tx.objectStore('aiLeads').put({ id: 'lead-1', name: 'Lan', role: 'Lead', createdAt: now, updatedAt: now });
    tx.objectStore('aiEmployees').put({ id: 'emp-1', name: 'Minh', role: 'Dev', leadId: 'lead-1', createdAt: now, updatedAt: now });
    tx.objectStore('chatThreads').put({ id: 'thr-game-1', scopeKey: 'game:team-1', scopeType: 'game', entityId: 'team-1', title: 'AI Office', createdAt: now, updatedAt: now });
    for (const m of messages) tx.objectStore('chatMessages').put({ ...m, threadId: 'thr-game-1', createdAt: now, updatedAt: now });
    tx.objectStore('chatThreads').put({ id: 'thr-global-1', scopeKey: 'global', scopeType: 'global', title: 'Chat', createdAt: now, updatedAt: now });
    tx.objectStore('chatTabs').put({ id: 'tab-global-1', threadId: 'thr-global-1', scopeKey: 'global', type: 'chat', title: 'Hội thoại chung', order: 1, active: true, createdAt: now, updatedAt: now });
    for (const m of [
      { id: 'd1', role: 'user', content: 'Lập kế hoạch cho hoá đơn tháng 12' },
      { id: 'd2', role: 'assistant', content: 'Đã xong báo cáo tuần' },
      { id: 'd3', role: 'user', content: 'Hoá đơn nào còn thiếu?' },
    ]) tx.objectStore('chatMessages').put({ ...m, threadId: 'thr-global-1', createdAt: now, updatedAt: now });
    await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
  }, { messages: GAME_ROWS });
}

/** Everything this finding is about, measured on the live element. */
const measure = (page, scopeSelector) => page.evaluate((sel) => {
  const bar = document.querySelector(sel ? `${sel} [data-testid="transcript-search-bar"]` : '[data-testid="transcript-search-bar"]');
  if (!bar) return { error: 'no search bar' };
  const input = bar.querySelector('input');
  const count = bar.querySelector('[data-testid="transcript-search-count"]');
  const buttons = [...bar.querySelectorAll('button')];
  const wrap = bar.parentElement?.getBoundingClientRect();
  const ir = input.getBoundingClientRect();
  const cr = count?.getBoundingClientRect();
  const br = bar.getBoundingClientRect();
  return {
    inputWidth: Math.round(ir.width),
    inputHeight: Math.round(ir.height),
    countWidth: Math.round(cr?.width ?? 0),
    barWidth: Math.round(br.width),
    barHeight: Math.round(br.height),
    parentWidth: wrap ? Math.round(wrap.width) : null,
    // Horizontal overflow OR the button row being pushed to its own line = the wrap doing its job.
    overflowX: bar.scrollWidth - bar.clientWidth,
    barRows: new Set(buttons.map((b) => Math.round(b.getBoundingClientRect().top))).size,
    buttonsSameRowAsInput: buttons.every((b) => Math.abs(b.getBoundingClientRect().top - ir.top) < ir.height),
  };
}, scopeSelector);

const report = {};
try {
  // ---------- A. Game modal at 375px (the tightest host) ----------
  {
    const ctx = await browser.newContext({ viewport: { width: 375, height: 780 } });
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    await page.goto(APP, { waitUntil: 'load' });
    await page.waitForTimeout(3000);
    await seed(page);
    await page.reload({ waitUntil: 'load' });
    await page.waitForTimeout(2600);
    await page.evaluate(() => {
      [...document.querySelectorAll('button, [role="button"]')]
        .find((b) => /AI Staff|Nhân sự AI/i.test(b.getAttribute('aria-label') || b.getAttribute('title') || ''))?.click();
    });
    await page.waitForTimeout(1200);
    await page.evaluate(() => {
      [...document.querySelectorAll('button, [role="button"]')]
        .find((b) => /Mở AI Office 3D/i.test(b.getAttribute('aria-label') || ''))?.click();
    });
    await page.waitForTimeout(3000);
    await page.evaluate(() => document.querySelector('.ai-office-game__chat-open')?.click());
    await page.waitForTimeout(900);
    report.game375 = await measure(page, '.ai-office-game__chat-modal');
    report.game375.errors = errs;
    await page.screenshot({ path: path.join(OUT, 'p3h2-game-375.png') });
    await ctx.close();
  }

  // ---------- B. Docked drawer at 900px viewport ----------
  {
    const ctx = await browser.newContext({ viewport: { width: 900, height: 800 } });
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    await page.goto(APP, { waitUntil: 'load' });
    await page.waitForTimeout(3000);
    await seed(page);
    await page.reload({ waitUntil: 'load' });
    await page.waitForTimeout(2600);
    await page.evaluate(() => document.querySelector('[data-testid="stripe-btn-ai_chat"]')?.click());
    await page.waitForTimeout(1600);
    report.drawer900 = await measure(page, null);
    // With a query typed the count label takes its widest form — measure that too, it is the
    // state the reviewer measured.
    await page.evaluate(() => {
      const input = document.querySelector('[data-testid="transcript-search-bar"] input');
      if (input) { input.focus(); }
    });
    await page.keyboard.type('hoa don');
    await page.waitForTimeout(400);
    report.drawer900Typed = await measure(page, null);
    report.drawer900Typed.countText = await page.evaluate(
      () => document.querySelector('[data-testid="transcript-search-count"]')?.textContent ?? null
    );
    report.drawer900Typed.errors = errs;
    await page.screenshot({ path: path.join(OUT, 'p3h2-drawer-900.png') });
    await ctx.close();
  }

  // ---------- C. Drawer at 1280 (regression: must not have got worse) ----------
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await ctx.newPage();
    await page.goto(APP, { waitUntil: 'load' });
    await page.waitForTimeout(3000);
    await seed(page);
    await page.reload({ waitUntil: 'load' });
    await page.waitForTimeout(2600);
    await page.evaluate(() => document.querySelector('[data-testid="stripe-btn-ai_chat"]')?.click());
    await page.waitForTimeout(1600);
    report.drawer1280 = await measure(page, null);
    await page.screenshot({ path: path.join(OUT, 'p3h2-drawer-1280.png') });
    await ctx.close();
  }
} finally {
  await browser.close();
  server.close();
}
fs.writeFileSync(path.join(OUT, 'p3h2-report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
