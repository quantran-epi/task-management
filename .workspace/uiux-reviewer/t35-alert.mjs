// Task 3.5: the new TOO_OLD copy must not break the alert layout. 3 versions + non-numeric.
import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const DIST = process.argv[2], OUT = process.argv[3];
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

const TMP = '/tmp/imp35';
fs.mkdirSync(TMP, { recursive: true });
const w = (n, o) => { const p = path.join(TMP, n); fs.writeFileSync(p, JSON.stringify(o, null, 2)); return p; };
const FILES = {
  v12: w('v12.json', { app: 'personal-task-planner', schemaVersion: 12, exportedAt: '2025-06-01T08:30:00.000Z', tables: {}, counts: {} }),
  v15: w('v15.json', { app: 'personal-task-planner', schemaVersion: 15, exportedAt: '2026-10-01T08:30:00.000Z', tables: {}, counts: {} }),
  v999999: w('vBig.json', { app: 'personal-task-planner', schemaVersion: 999999, exportedAt: '2026-10-01T08:30:00.000Z', tables: {}, counts: {} }),
};
// A TOO_OLD whose version is non-numeric never reaches the banner via schemaVersion (zod rejects
// the string first), so the 'cũ' fallback is exercised through the envelope-less path instead.

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const report = {};
try {
  for (const [width, height, theme] of [[1440, 1000, 'light'], [1440, 1000, 'dark'], [900, 900, 'light'], [375, 812, 'light']]) {
    const ctx = await browser.newContext({ viewport: { width, height } });
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    page.on('crash', () => errs.push('PAGE_CRASH'));
    await page.addInitScript((t) => { try { window.localStorage.setItem('taskmate_theme', t); } catch {} }, theme);
    await page.goto(APP, { waitUntil: 'load' });
    await page.waitForTimeout(3000);
    await page.evaluate(() => { [...document.querySelectorAll('button,[role="button"]')].find((x) => (x.getAttribute('aria-label') || '') === 'Settings')?.click(); });
    await page.waitForTimeout(1800);
    await page.evaluate(() => { [...document.querySelectorAll('[role="tab"], .ant-tabs-tab')].find((x) => /Sao lưu & Dữ liệu/.test(x.textContent || ''))?.click(); });
    await page.waitForTimeout(1400);
    const key = `${width}-${theme}`;
    report[key] = {};
    for (const [label, file] of Object.entries(FILES)) {
      const idx = await page.evaluate(() => [...document.querySelectorAll('input[type="file"]')]
        .findIndex((el) => /Nhập & Khôi phục/.test(el.closest('.ant-card')?.querySelector('.ant-card-head-title')?.textContent || '')));
      if (idx < 0) { report[key][label] = { error: 'no input' }; continue; }
      await page.locator('input[type="file"]').nth(idx).setInputFiles(file);
      await page.waitForTimeout(1700);
      report[key][label] = await page.evaluate(() => {
        const modal = document.querySelector('.ant-modal-body');
        if (!modal) return { modalOpen: false };
        const alert = modal.querySelector('.ant-alert-warning');
        if (!alert) return { modalOpen: true, alert: false };
        const desc = alert.querySelector('.ant-alert-description');
        const title = alert.querySelector('.ant-alert-title, .ant-alert-message');
        const aBody = document.querySelector('.ant-modal-body');
        const ar = alert.getBoundingClientRect();
        const br = aBody.getBoundingClientRect();
        const verticalOverflow = alert.scrollHeight - alert.clientHeight;
        const horizontalOverflow = desc ? desc.scrollWidth - desc.clientWidth : null;
        return {
          modalOpen: true,
          alert: true,
          descText: (desc?.textContent ?? '').trim(),
          titleText: (title?.textContent ?? '').trim(),
          alertRect: { w: Math.round(ar.width), h: Math.round(ar.height) },
          bodyRect: { w: Math.round(br.width), h: Math.round(br.height) },
          alertEscapesRight: Math.round((ar.right - br.right) * 100) / 100,
          verticalOverflow, horizontalOverflow,
          descScrollY: desc ? desc.scrollHeight - desc.clientHeight : null,
          // A clipped alert cuts the last glyph row; measure the desc's last line box vs its bottom.
          descBottomGap: desc ? Math.round((desc.getBoundingClientRect().bottom - desc.lastElementChild?.getBoundingClientRect?.().bottom) * 100) / 100 : null,
          table: Boolean(modal.querySelector('.ant-table')),
          hasNumericVersion: /\bv\d+\b/.test(desc?.textContent ?? ''),
          docScrollY: document.documentElement.scrollHeight - document.documentElement.clientHeight,
        };
      });
      await page.screenshot({ path: path.join(OUT, `t35-${label}-${key}.png`) });
      await page.evaluate(() => {
        const m = document.querySelector('.ant-modal');
        [...(m?.querySelectorAll('button') ?? [])].find((b) => /Hủy|Huỷ|Cancel/i.test(b.textContent || ''))?.click();
      });
      await page.waitForTimeout(900);
    }
    report[key].pageErrors = errs;
    await ctx.close();
  }
} finally {
  await browser.close();
  server.close();
}
fs.writeFileSync(path.join(OUT, 't35-report.json'), JSON.stringify(report, null, 2));
for (const [k, v] of Object.entries(report)) {
  if (k.endsWith('pageErrors')) continue;
  console.log(`\n=== ${k}`);
  for (const [label, r] of Object.entries(v)) {
    if (label === 'pageErrors') continue;
    if (r.error || !r.alert) { console.log(`  ${label}: ${JSON.stringify(r)}`); continue; }
    console.log(`  ${label.padEnd(8)} alert=${r.alertRect.w}x${r.alertRect.h} vOverflow=${r.verticalOverflow} hOverflow=${r.horizontalOverflow} descScrollY=${r.descScrollY} escapeR=${r.alertEscapesRight} table=${r.table}`);
    console.log(`           "${r.descText}"`);
  }
  console.log('  pageErrors:', JSON.stringify(v.pageErrors));
}
