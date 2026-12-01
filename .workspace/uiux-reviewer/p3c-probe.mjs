// Phase 3 follow-up 2: Escape semantics in game search, narrow-width layout (game modal + drawer), dark match tint.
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
    if (err) return fs.readFile(path.join(DIST, 'index.html'), (e, h) => res.writeHead(200, { 'content-type': 'text/html' }).end(h));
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
    const tx = db.transaction(['aiTeams', 'aiLeads', 'aiEmployees', 'chatThreads', 'chatMessages', 'chatTabs'], 'readwrite');
    tx.objectStore('aiTeams').put({ id: 'team-1', name: 'Nhóm một', leadId: 'lead-1', budgetTokens: 100000, createdAt: now, updatedAt: now });
    tx.objectStore('aiLeads').put({ id: 'lead-1', name: 'Lan', role: 'Lead', createdAt: now, updatedAt: now });
    tx.objectStore('aiEmployees').put({ id: 'emp-1', name: 'Minh', role: 'Dev', leadId: 'lead-1', createdAt: now, updatedAt: now });
    tx.objectStore('chatThreads').put({ id: 'thr-game-1', scopeKey: 'game:team-1', scopeType: 'game', entityId: 'team-1', title: 'AI Office', createdAt: now, updatedAt: now });
    const rows = [
      { id: 'g1', role: 'user', content: 'Chuẩn bị báo cáo tuần này' },
      { id: 'g2', role: 'assistant', content: 'Báo cáo tuần đã xong, còn hoá đơn tháng 12.', agentId: 'lead-1' },
      { id: 'g3', role: 'assistant', content: 'Hoá đơn tháng 12 cần duyệt trước thứ Sáu.', agentId: 'lead-1' },
    ];
    for (const m of rows) tx.objectStore('chatMessages').put({ ...m, threadId: 'thr-game-1', createdAt: now, updatedAt: now });
    // global drawer thread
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

const openGame = async (page) => {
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
  return { ctx, page, errs };
};

try {
  // A. Escape inside the game search input: clear vs close?
  {
    const { ctx, page, errs } = await launch({ width: 1280, height: 900 }, 'light');
    await openGame(page);
    await page.evaluate(() => document.querySelector('.ai-office-game__chat-open')?.click());
    await page.waitForTimeout(800);
    await page.evaluate(() => document.querySelector('[data-testid="transcript-search-bar"] input')?.focus());
    await page.keyboard.type('hoa don');
    await page.waitForTimeout(300);
    const before = await page.evaluate(() => ({
      modal: Boolean(document.querySelector('.ai-office-game__chat-modal')),
      value: document.querySelector('[data-testid="transcript-search-bar"] input')?.value,
      count: document.querySelector('[data-testid="transcript-search-count"]')?.textContent,
    }));
    await page.keyboard.press('Escape');
    await page.waitForTimeout(350);
    const after = await page.evaluate(() => ({
      modal: Boolean(document.querySelector('.ai-office-game__chat-modal')),
      bar: Boolean(document.querySelector('[data-testid="transcript-search-bar"]')),
      value: document.querySelector('[data-testid="transcript-search-bar"] input')?.value ?? null,
      count: document.querySelector('[data-testid="transcript-search-count"]')?.textContent ?? null,
      tinted: document.querySelectorAll('.ai-office-game__chat-msg[style*="inset"]').length,
    }));
    report.escapeInGameSearch = { before, after };
    report.escapeErrors = errs;
    await ctx.close();
  }

  // B. Narrow widths: game modal at 375; drawer docked at 900 and 375.
  {
    const { ctx, page, errs } = await launch({ width: 375, height: 812 }, 'light');
    await openGame(page);
    await page.evaluate(() => document.querySelector('.ai-office-game__chat-open')?.click());
    await page.waitForTimeout(900);
    report.gameModal375 = await page.evaluate(() => {
      const modal = document.querySelector('.ai-office-game__chat-modal');
      const bar = document.querySelector('[data-testid="transcript-search-bar"]');
      const input = bar?.querySelector('input');
      const count = bar?.querySelector('[data-testid="transcript-search-count"]');
      const btns = [...(bar?.querySelectorAll('button') ?? [])].map((b) => { const r = b.getBoundingClientRect(); return { label: b.getAttribute('aria-label'), x: Math.round(r.x), right: Math.round(r.right), w: Math.round(r.width) }; });
      const mr = modal?.getBoundingClientRect();
      const br = bar?.getBoundingClientRect();
      const ir = input?.getBoundingClientRect();
      const cr = count?.getBoundingClientRect();
      return {
        modal: mr ? { x: Math.round(mr.x), right: Math.round(mr.right), w: Math.round(mr.width) } : null,
        bar: br ? { x: Math.round(br.x), right: Math.round(br.right), w: Math.round(br.width) } : null,
        input: ir ? { w: Math.round(ir.width) } : null,
        count: cr ? { x: Math.round(cr.x), right: Math.round(cr.right), w: Math.round(cr.width) } : null,
        overflowX: bar ? bar.scrollWidth - bar.clientWidth : null,
        barOverflowsModalRight: br && mr ? Math.round(br.right) > Math.round(mr.right) : null,
        inputTooSmall: ir ? Math.round(ir.width) < 40 : null,
        buttons: btns,
        viewport: window.innerWidth,
      };
    });
    await page.screenshot({ path: path.join(OUT, 'p3-game-modal-375.png') });
    report.gameModal375Errors = errs;
    await ctx.close();
  }
  {
    const { ctx, page, errs } = await launch({ width: 900, height: 700 }, 'light');
    await page.evaluate(() => document.querySelector('[data-testid="stripe-btn-ai_chat"]')?.click());
    await page.waitForTimeout(1500);
    report.drawer900 = await page.evaluate(() => {
      const bar = document.querySelector('[data-testid="transcript-search-bar"]');
      const panel = document.querySelector('[id="right-panel"]');
      const pr = panel?.getBoundingClientRect();
      const br = bar?.getBoundingClientRect();
      return {
        panel: pr ? { x: Math.round(pr.x), right: Math.round(pr.right), w: Math.round(pr.width) } : null,
        bar: br ? { x: Math.round(br.x), right: Math.round(br.right), w: Math.round(br.width) } : null,
        overflowX: bar ? bar.scrollWidth - bar.clientWidth : null,
      };
    });
    await page.screenshot({ path: path.join(OUT, 'p3-drawer-900.png') });
    report.drawer900Errors = errs;
    await ctx.close();
  }

  // C. Dark-mode game match tint: compare matched vs unmatched row backgrounds.
  {
    const { ctx, page, errs } = await launch({ width: 1280, height: 900 }, 'dark');
    await openGame(page);
    await page.evaluate(() => document.querySelector('.ai-office-game__chat-open')?.click());
    await page.waitForTimeout(800);
    await page.evaluate(() => document.querySelector('[data-testid="transcript-search-bar"] input')?.focus());
    await page.keyboard.type('hoa don');
    await page.waitForTimeout(350);
    report.darkTint = await page.evaluate(() => {
      const rows = [...document.querySelectorAll('.ai-office-game__chat-msg')].map((el) => {
        const cs = getComputedStyle(el);
        return {
          id: el.getAttribute('data-chat-message-id'),
          text: (el.textContent ?? '').slice(0, 30),
          bg: cs.backgroundColor,
          shadow: cs.boxShadow,
        };
      });
      return rows;
    });
    await page.screenshot({ path: path.join(OUT, 'p3-game-search-dark2.png') });
    report.darkTintErrors = errs;
    await ctx.close();
  }
} finally {
  await browser.close();
  server.close();
}

fs.writeFileSync(path.join(OUT, 'p3c-report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
