// Residual checks: badge-vs-label overlap, 375 typed overflow clipping, dark user-row match.
import { chromium } from 'playwright';
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const argv = process.argv.slice(2);
const arg = (n, d) => { const i = argv.indexOf(`--${n}`); return i >= 0 && argv[i + 1] ? argv[i + 1] : d; };
const DIST = arg('dist'); const OUT = arg('out');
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
const seed = (page) => page.evaluate(async () => {
  const open = indexedDB.open('PersonalTaskPlannerDB');
  const db = await new Promise((res, rej) => { open.onerror = () => rej(open.error); open.onsuccess = () => res(open.result); });
  const now = new Date().toISOString();
  const tx = db.transaction(['aiTeams', 'aiLeads', 'chatThreads', 'chatMessages', 'chatTabs'], 'readwrite');
  tx.objectStore('aiTeams').put({ id: 'team-1', name: 'Nhóm một', leadId: 'lead-1', budgetTokens: 100000, createdAt: now, updatedAt: now });
  tx.objectStore('aiLeads').put({ id: 'lead-1', name: 'Lan', role: 'Lead', createdAt: now, updatedAt: now });
  tx.objectStore('chatThreads').put({ id: 'thr-game-1', scopeKey: 'game:team-1', scopeType: 'game', entityId: 'team-1', title: 'AI Office', createdAt: now, updatedAt: now });
  for (const m of [
    { id: 'g1', role: 'user', content: 'Chuẩn bị báo cáo tuần này' },
    { id: 'g2', role: 'assistant', content: 'Báo cáo tuần đã xong, còn hoá đơn tháng 12.', agentId: 'lead-1' },
  ]) tx.objectStore('chatMessages').put({ ...m, threadId: 'thr-game-1', createdAt: now, updatedAt: now });
  tx.objectStore('chatThreads').put({ id: 'thr-global-1', scopeKey: 'global', scopeType: 'global', title: 'Chat', createdAt: now, updatedAt: now });
  tx.objectStore('chatTabs').put({ id: 'tab-global-1', threadId: 'thr-global-1', scopeKey: 'global', type: 'chat', title: 'Hội thoại chung', order: 1, active: true, createdAt: now, updatedAt: now });
  await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
});
const launch = async (viewport, theme) => {
  const ctx = await browser.newContext({ viewport });
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(e.message));
  await page.addInitScript((t) => { try { localStorage.setItem('taskmate_theme', t); } catch {} }, theme);
  await page.goto(APP, { waitUntil: 'load' });
  await page.waitForFunction(async () => {
    const open = indexedDB.open('PersonalTaskPlannerDB');
    const db = await new Promise((res, rej) => { open.onerror = () => rej(open.error); open.onsuccess = () => res(open.result); });
    const n = [...db.objectStoreNames]; db.close();
    return n.includes('chatTabs');
  }, null, { timeout: 30000 });
  await page.waitForTimeout(1000); await seed(page);
  await page.reload({ waitUntil: 'load' }); await page.waitForTimeout(2600);
  return { ctx, page, errs };
};
const openGame = async (page) => {
  await page.evaluate(() => { [...document.querySelectorAll('button, [role="button"]')].find((b) => /AI Staff|Nhân sự AI/i.test(b.getAttribute('aria-label') || b.getAttribute('title') || ''))?.click(); });
  await page.waitForTimeout(1200);
  await page.evaluate(() => { [...document.querySelectorAll('button, [role="button"]')].find((b) => /Mở AI Office 3D/i.test(b.getAttribute('aria-label') || ''))?.click(); });
  await page.waitForTimeout(3000);
};
const report = {};
try {
  // A. Badge vs label overlap (1280).
  {
    const { ctx, page, errs } = await launch({ width: 1280, height: 900 }, 'light');
    await openGame(page);
    report.badgeVsLabel = await page.evaluate(() => {
      const btn = document.querySelector('.ai-office-game__chat-open');
      const badge = btn?.closest('.ant-badge')?.querySelector('.ant-badge-count');
      if (!btn || !badge) return { error: 'missing' };
      const walker = document.createTreeWalker(btn, NodeFilter.SHOW_TEXT);
      const ranges = []; let n;
      while ((n = walker.nextNode())) { const r = document.createRange(); r.selectNodeContents(n); const b = r.getBoundingClientRect(); ranges.push({ text: n.textContent, x: b.x, right: b.right, y: b.y, bottom: b.bottom }); }
      const cr = badge.getBoundingClientRect();
      const t = ranges[0];
      const ox = t ? Math.max(0, Math.min(t.right, cr.right) - Math.max(t.x, cr.x)) : null;
      const oy = t ? Math.max(0, Math.min(t.bottom, cr.bottom) - Math.max(t.y, cr.y)) : null;
      return { text: t, badge: { x: cr.x, right: cr.right, y: cr.y, bottom: cr.bottom }, overlap: { x: ox, y: oy } };
    });
    report.badgeVsLabel.errors = errs;
    await ctx.close();
  }
  // B. 375 typed: is Xoá clipped by the bar / modal?
  {
    const { ctx, page, errs } = await launch({ width: 375, height: 812 }, 'light');
    await openGame(page);
    await page.evaluate(() => document.querySelector('.ai-office-game__chat-open')?.click());
    await page.waitForTimeout(900);
    await page.evaluate(() => document.querySelector('[data-testid="transcript-search-bar"] input')?.focus());
    await page.keyboard.type('hoa don');
    await page.waitForTimeout(350);
    report.clip375 = await page.evaluate(() => {
      const bar = document.querySelector('[data-testid="transcript-search-bar"]');
      const modal = document.querySelector('.ai-office-game__chat-modal');
      const clear = [...bar.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === 'Xoá tìm kiếm');
      const br = bar.getBoundingClientRect(); const mr = modal.getBoundingClientRect(); const cr = clear.getBoundingClientRect();
      return {
        bar: { x: Math.round(br.x), right: Math.round(br.right) },
        modal: { x: Math.round(mr.x), right: Math.round(mr.right) },
        clear: { x: Math.round(cr.x), right: Math.round(cr.right) },
        clearBeyondBar: Math.round(cr.right - br.right),
        clearBeyondModal: Math.round(cr.right - mr.right),
        barOverflowX: bar.scrollWidth - bar.clientWidth,
        barH: Math.round(br.height),
      };
    });
    report.clip375.errors = errs;
    await page.screenshot({ path: path.join(OUT, 'v-game375-typed.png') });
    await ctx.close();
  }
  // C. Dark: matched user row background.
  {
    const { ctx, page, errs } = await launch({ width: 1280, height: 900 }, 'dark');
    await openGame(page);
    await page.evaluate(() => document.querySelector('.ai-office-game__chat-open')?.click());
    await page.waitForTimeout(900);
    const before = await page.evaluate(() => { const el = document.querySelector('.ai-office-game__chat-msg.user'); return el ? getComputedStyle(el).backgroundColor : null; });
    await page.evaluate(() => document.querySelector('[data-testid="transcript-search-bar"] input')?.focus());
    await page.keyboard.type('bao cao');
    await page.waitForTimeout(350);
    report.darkUserRow = {
      before,
      after: await page.evaluate(() => [...document.querySelectorAll('.ai-office-game__chat-msg')].map((el) => ({ cls: el.className, bg: getComputedStyle(el).backgroundColor }))),
      errors: errs,
    };
    await page.screenshot({ path: path.join(OUT, 'v-dark-userrow.png') });
    await ctx.close();
  }
} finally { await browser.close(); server.close(); }
fs.writeFileSync(path.join(OUT, 'v2-report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
