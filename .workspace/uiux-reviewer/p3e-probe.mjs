// Check drawer Escape behaviour for the find bar, input width at docked 900, and focus ring styling.
import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const argv = process.argv.slice(2);
const arg = (n, d) => { const i = argv.indexOf(`--${n}`); return i >= 0 && argv[i + 1] ? argv[i + 1] : d; };
const DIST = arg('dist');
const OUT = arg('out');
fs.mkdirSync(OUT, { recursive: true });
const BASE = '/task-management/';
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const server = http.createServer((req, res) => {
  let rel = decodeURIComponent(req.url.split('?')[0]);
  if (!rel.startsWith(BASE)) return res.writeHead(404).end('x');
  rel = rel.slice(BASE.length) || 'index.html';
  if (rel.endsWith('/')) rel += 'index.html';
  fs.readFile(path.join(DIST, rel), (err, buf) => {
    if (err) return res.writeHead(404).end('x');
    res.writeHead(200, { 'content-type': MIME[path.extname(rel)] ?? 'application/octet-stream' }).end(buf);
  });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const APP = `http://127.0.0.1:${server.address().port}${BASE}`;
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const report = {};

const seed = async (page) => {
  await page.evaluate(async () => {
    const open = indexedDB.open('PersonalTaskPlannerDB');
    const db = await new Promise((res, rej) => { open.onerror = () => rej(open.error); open.onsuccess = () => res(open.result); });
    const now = new Date().toISOString();
    const tx = db.transaction(['chatThreads', 'chatMessages', 'chatTabs'], 'readwrite');
    tx.objectStore('chatThreads').put({ id: 'thr-global-1', scopeKey: 'global', scopeType: 'global', title: 'Chat', createdAt: now, updatedAt: now });
    tx.objectStore('chatTabs').put({ id: 'tab-global-1', threadId: 'thr-global-1', scopeKey: 'global', type: 'chat', title: 'Hội thoại chung', order: 1, active: true, createdAt: now, updatedAt: now });
    const dm = [
      { id: 'd1', role: 'user', content: 'Lập kế hoạch cho hoá đơn tháng 12' },
      { id: 'd2', role: 'assistant', content: 'Đã xong báo cáo tuần' },
      { id: 'd3', role: 'user', content: 'Hoá đơn nào còn thiếu?' },
    ];
    for (const m of dm) tx.objectStore('chatMessages').put({ ...m, threadId: 'thr-global-1', createdAt: now, updatedAt: now });
    await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
  });
};

const launch = async (viewport, theme) => {
  const ctx = await browser.newContext({ viewport });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.addInitScript((t) => { try { window.localStorage.setItem('taskmate_theme', t); } catch {} }, theme);
  await page.goto(APP, { waitUntil: 'load' });
  await page.waitForTimeout(3000);
  await seed(page);
  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(2600);
  await page.evaluate(() => document.querySelector('[data-testid="stripe-btn-ai_chat"]')?.click());
  await page.waitForTimeout(1600);
  return { ctx, page, errs };
};

try {
  // A. 1280 docked drawer: Escape inside the find bar.
  {
    const { ctx, page, errs } = await launch({ width: 1280, height: 900 }, 'light');
    const input = page.locator('[data-testid="transcript-search-bar"] input');
    await input.focus();
    await page.keyboard.type('hoa don');
    await page.waitForTimeout(300);
    const before = await page.evaluate(() => ({
      value: document.querySelector('[data-testid="transcript-search-bar"] input')?.value,
      count: document.querySelector('[data-testid="transcript-search-count"]')?.textContent,
      drawerVisible: Boolean(document.querySelector('[data-testid="ai-chat-widget"]')),
    }));
    await page.keyboard.press('Escape');
    await page.waitForTimeout(350);
    const after = await page.evaluate(() => ({
      bar: Boolean(document.querySelector('[data-testid="transcript-search-bar"]')),
      value: document.querySelector('[data-testid="transcript-search-bar"] input')?.value ?? null,
      drawerVisible: Boolean(document.querySelector('[data-testid="ai-chat-widget"]')),
      tinted: document.querySelectorAll('[data-search-match="true"]').length,
    }));
    report.drawerEscape1280 = { before, after };
    await page.screenshot({ path: path.join(OUT, 'p3-drawer-escape-1280.png') });

    // focus ring + native clear control
    await page.evaluate(() => document.querySelector('[data-testid="transcript-search-bar"] input')?.focus());
    report.focusRing = await page.evaluate(() => {
      const i = document.querySelector('[data-testid="transcript-search-bar"] input');
      const cs = getComputedStyle(i);
      const webkit = getComputedStyle(i, '::-webkit-search-cancel-button');
      return {
        outline: `${cs.outlineStyle} ${cs.outlineWidth} ${cs.outlineColor}`,
        borderColorFocused: cs.borderColor,
        boxShadow: cs.boxShadow,
        appearance: cs.appearance,
        webkitClearDisplay: webkit.display,
        webkitClearOpacity: webkit.opacity,
      };
    });
    report.drawerEscapeErrors = errs;
    await ctx.close();
  }

  // B. 900 docked drawer: search bar geometry (input width) — Tauri minWidth.
  {
    const { ctx, page, errs } = await launch({ width: 900, height: 700 }, 'light');
    await page.evaluate(() => document.querySelector('[data-testid="transcript-search-bar"] input')?.focus());
    await page.keyboard.type('hoa don');
    await page.waitForTimeout(300);
    report.drawer900Typed = await page.evaluate(() => {
      const bar = document.querySelector('[data-testid="transcript-search-bar"]');
      const input = bar?.querySelector('input');
      const count = bar?.querySelector('[data-testid="transcript-search-count"]');
      const ir = input?.getBoundingClientRect();
      const cr = count?.getBoundingClientRect();
      const btns = [...(bar?.querySelectorAll('button') ?? [])].map((b) => { const r = b.getBoundingClientRect(); return { label: b.getAttribute('aria-label'), x: Math.round(r.x), w: Math.round(r.width) }; });
      return {
        inputW: ir ? Math.round(ir.width) : null,
        count: { text: count?.textContent, x: cr ? Math.round(cr.x) : null, w: cr ? Math.round(cr.width) : null },
        buttons: btns,
        barOverflowX: bar ? bar.scrollWidth - bar.clientWidth : null,
        bar: bar ? (() => { const r = bar.getBoundingClientRect(); return { x: Math.round(r.x), right: Math.round(r.right), w: Math.round(r.width) }; })() : null,
        panel: (() => { const p = document.querySelector('[id="right-panel"]')?.getBoundingClientRect(); return p ? { x: Math.round(p.x), right: Math.round(p.right), w: Math.round(p.width) } : null; })(),
      };
    });
    await page.screenshot({ path: path.join(OUT, 'p3-drawer-900-typed.png') });
    report.drawer900Errors = errs;
    await ctx.close();
  }

  // C. Banner unreachable check: with checkpoint, is there ANY interrupted status UI besides the tab?
  {
    const { ctx, page, errs } = await launch({ width: 1280, height: 900 }, 'light');
    report.bannerAbsent = await page.evaluate(() => {
      const alerts = document.querySelectorAll('.ant-alert').length;
      const tab = document.querySelector('[role="tab"]:not(.ant-dropdown-trigger)');
      return {
        alerts,
        tabLabel: tab?.getAttribute('aria-label'),
        tabText: (tab?.textContent ?? '').trim(),
        bodyHasTiepTuc: /Tiếp tục/.test(document.body.innerText),
        bodyHasBoQua: /Bỏ qua/.test(document.body.innerText),
        bodyHasGianDoan: /gián đoạn/i.test(document.body.innerText),
      };
    });
    await page.screenshot({ path: path.join(OUT, 'p3-banner-absent.png') });
    report.bannerErrors = errs;
    await ctx.close();
  }
} finally {
  await browser.close();
  server.close();
}
fs.writeFileSync(path.join(OUT, 'p3e-report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
