// P3-H1 re-measure: what colour does the unread badge actually render, in both themes?
// Reads computed styles off the live element, and recomputes the WCAG ratio from them so the
// number is derived from what Chrome painted, not from the source.
import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const argv = process.argv.slice(2);
const arg = (n, d) => { const i = argv.indexOf(`--${n}`); return i >= 0 && argv[i + 1] ? argv[i + 1] : d; };
const DIST = arg('dist'); const OUT = arg('out');
if (!DIST || !OUT) { console.error('usage: p3h1-measure.mjs --dist <dir> --out <dir>'); process.exit(2); }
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

const parseRgb = (s) => (s.match(/\d+/g) ?? []).slice(0, 3).map(Number);
const lin = (c) => { const x = c / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
const lum = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
const ratio = (a, b) => { const la = lum(a), lb = lum(b); const hi = Math.max(la, lb), lo = Math.min(la, lb); return Math.round(((hi + 0.05) / (lo + 0.05)) * 100) / 100; };

try {
  for (const theme of ['light', 'dark']) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await ctx.newPage();
    await page.addInitScript((t) => { try { localStorage.setItem('taskmate_theme', t); } catch {} }, theme);
    await page.goto(APP, { waitUntil: 'load' });
    await page.waitForTimeout(3000);
    await page.evaluate(async () => {
      const open = indexedDB.open('PersonalTaskPlannerDB');
      const db = await new Promise((res, rej) => { open.onerror = () => rej(open.error); open.onsuccess = () => res(open.result); });
      const now = new Date().toISOString();
      const tx = db.transaction(['aiTeams', 'aiLeads', 'chatThreads', 'chatMessages'], 'readwrite');
      tx.objectStore('aiTeams').put({ id: 'team-1', name: 'Nhóm một', leadId: 'lead-1', budgetTokens: 100000, createdAt: now, updatedAt: now });
      tx.objectStore('aiLeads').put({ id: 'lead-1', name: 'Lan', role: 'Lead', createdAt: now, updatedAt: now });
      tx.objectStore('chatThreads').put({ id: 'thr-game-1', scopeKey: 'game:team-1', scopeType: 'game', entityId: 'team-1', title: 'AI Office', createdAt: now, updatedAt: now });
      // Two AGENT rows and no cursor => the badge shows 2.
      for (const m of [
        { id: 'g2', role: 'assistant', content: 'Báo cáo tuần đã xong.', agentId: 'lead-1' },
        { id: 'g3', role: 'assistant', content: 'Hoá đơn cần duyệt.', agentId: 'lead-1' },
      ]) tx.objectStore('chatMessages').put({ ...m, threadId: 'thr-game-1', createdAt: now, updatedAt: now });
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

    const badge = await page.evaluate(() => {
      const el = document.querySelector('.ai-office-game__chat-open')?.closest('.ant-badge')?.querySelector('.ant-badge-count');
      if (!el) return { error: 'no badge (count 0?)' };
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return {
        text: el.textContent ?? null,
        bg: cs.backgroundColor,
        fg: cs.color,
        fontSize: cs.fontSize,
        visible: r.width > 0 && r.height > 0,
        ariaOnButton: document.querySelector('.ai-office-game__chat-open')?.getAttribute('aria-label') ?? null,
      };
    });
    if (badge.error) report[theme] = badge;
    else {
      report[theme] = { ...badge, contrast: ratio(parseRgb(badge.fg), parseRgb(badge.bg)) };
    }
    await page.screenshot({ path: path.join(OUT, `p3h1-badge-${theme}.png`) });
    await ctx.close();
  }
} finally {
  await browser.close();
  server.close();
}
fs.writeFileSync(path.join(OUT, 'p3h1-report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
