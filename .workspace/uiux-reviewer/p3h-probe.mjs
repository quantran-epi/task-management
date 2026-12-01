// Badge vs label overlap; drawer 1280 input width.
import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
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
  fs.readFile(path.join(DIST, rel), (err, buf) => {
    if (err) return res.writeHead(404).end('x');
    res.writeHead(200, { 'content-type': MIME[path.extname(rel)] ?? 'application/octet-stream' }).end(buf);
  });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const APP = `http://127.0.0.1:${server.address().port}${BASE}`;
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const report = {};
try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  await page.goto(APP, { waitUntil: 'load' });
  await page.waitForTimeout(3000);
  await page.evaluate(async () => {
    const open = indexedDB.open('PersonalTaskPlannerDB');
    const db = await new Promise((res, rej) => { open.onerror = () => rej(open.error); open.onsuccess = () => res(open.result); });
    const now = new Date().toISOString();
    const tx = db.transaction(['aiTeams', 'aiLeads', 'chatThreads', 'chatMessages', 'chatTabs'], 'readwrite');
    tx.objectStore('aiTeams').put({ id: 'team-1', name: 'Nhóm một', leadId: 'lead-1', budgetTokens: 100000, createdAt: now, updatedAt: now });
    tx.objectStore('aiLeads').put({ id: 'lead-1', name: 'Lan', role: 'Lead', createdAt: now, updatedAt: now });
    tx.objectStore('chatThreads').put({ id: 'thr-game-1', scopeKey: 'game:team-1', scopeType: 'game', entityId: 'team-1', title: 'AI Office', createdAt: now, updatedAt: now });
    tx.objectStore('chatMessages').put({ id: 'g2', role: 'assistant', content: 'Báo cáo tuần đã xong.', agentId: 'lead-1', threadId: 'thr-game-1', createdAt: now, updatedAt: now });
    tx.objectStore('chatThreads').put({ id: 'thr-global-1', scopeKey: 'global', scopeType: 'global', title: 'Chat', createdAt: now, updatedAt: now });
    tx.objectStore('chatTabs').put({ id: 'tab-global-1', threadId: 'thr-global-1', scopeKey: 'global', type: 'chat', title: 'Hội thoại chung', order: 1, active: true, createdAt: now, updatedAt: now });
    tx.objectStore('chatMessages').put({ id: 'd1', role: 'user', content: 'Lập kế hoạch cho hoá đơn tháng 12', threadId: 'thr-global-1', createdAt: now, updatedAt: now });
    await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
  });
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
  report.badgeOverlap = await page.evaluate(() => {
    const btn = document.querySelector('.ai-office-game__chat-open');
    const badge = btn?.closest('.ant-badge')?.querySelector('.ant-badge-count');
    if (!btn || !badge) return { error: 'missing' };
    const br = btn.getBoundingClientRect();
    const cr = badge.getBoundingClientRect();
    // Locate the text node range for the button label.
    const walker = document.createTreeWalker(btn, NodeFilter.SHOW_TEXT);
    const ranges = [];
    let n;
    while ((n = walker.nextNode())) {
      const r = document.createRange();
      r.selectNodeContents(n);
      const b = r.getBoundingClientRect();
      ranges.push({ text: n.textContent, x: Math.round(b.x), right: Math.round(b.right), y: Math.round(b.y), bottom: Math.round(b.bottom) });
    }
    const textBox = ranges[0];
    const overlapX = textBox ? Math.max(0, Math.min(textBox.right, cr.right) - Math.max(textBox.x, cr.x)) : null;
    const overlapY = textBox ? Math.max(0, Math.min(textBox.bottom, cr.bottom) - Math.max(textBox.y, cr.y)) : null;
    return {
      button: { x: Math.round(br.x), right: Math.round(br.right), y: Math.round(br.y), bottom: Math.round(br.bottom) },
      text: textBox,
      badge: { x: Math.round(cr.x), right: Math.round(cr.right), y: Math.round(cr.y), bottom: Math.round(cr.bottom) },
      overlap: { x: overlapX, y: overlapY },
      badgeFontSize: getComputedStyle(badge).fontSize,
      badgeLineHeight: getComputedStyle(badge).lineHeight,
    };
  });

  await page.evaluate(() => document.querySelector('[data-testid="stripe-btn-ai_chat"]')?.click());
  await page.waitForTimeout(1600);
  report.drawer1280 = await page.evaluate(() => {
    const bar = document.querySelector('[data-testid="transcript-search-bar"]');
    const input = bar?.querySelector('input');
    const br = bar?.getBoundingClientRect();
    const ir = input?.getBoundingClientRect();
    const count = bar?.querySelector('[data-testid="transcript-search-count"]');
    const cr = count?.getBoundingClientRect();
    return {
      barW: br ? Math.round(br.width) : null,
      inputW: ir ? Math.round(ir.width) : null,
      inputPlaceholderVisible: input ? input.getBoundingClientRect().width >= 80 : null,
      countW: cr ? Math.round(cr.width) : null,
      overflowX: bar ? bar.scrollWidth - bar.clientWidth : null,
    };
  });
  await page.screenshot({ path: path.join(OUT, 'p3-drawer-1280.png') });
  await ctx.close();
} finally { await browser.close(); server.close(); }
fs.writeFileSync(path.join(OUT, 'p3h-report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
