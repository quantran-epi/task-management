// ImportPreviewModal UI probe: newer / older / corrupt backup, via the real Settings > Import path.
import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const DIST = process.argv[2];
const OUT = process.argv[3];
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

const TMP = '/tmp/imp-fixtures';
fs.mkdirSync(TMP, { recursive: true });
const mk = (schemaVersion, tables, counts = {}) => ({ app: 'personal-task-planner', schemaVersion, exportedAt: '2026-11-30T10:00:00.000Z', tables, counts });
const w = (n, o) => { const p = path.join(TMP, n); fs.writeFileSync(p, JSON.stringify(o, null, 2)); return p; };
const FILES = {
  newer: w('newer.json', mk(999, {})),
  corrupt: w('corrupt.json', mk(16, { tasks: 'not-an-array' })),
  older: w('older.json', { app: 'personal-task-planner', schemaVersion: 12, exportedAt: '2025-01-01T00:00:00.000Z', tables: {} }),
  legacyTables: w('legacy.json', mk(12, { projects: [] })),
};

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const report = {};
try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.goto(APP, { waitUntil: 'load' });
  await page.waitForTimeout(3200);

  // TitleBar gear -> Settings tab -> "Sao lưu & Dữ liệu"
  const clickedGear = await page.evaluate(() => {
    const b = [...document.querySelectorAll('button,[role="button"]')]
      .find((x) => (x.getAttribute('aria-label') || '') === 'Settings');
    b?.click();
    return Boolean(b);
  });
  await page.waitForTimeout(1800);
  const clickedTab = await page.evaluate(() => {
    const t = [...document.querySelectorAll('[role="tab"], .ant-tabs-tab')]
      .find((x) => /Sao lưu & Dữ liệu/.test(x.textContent || ''));
    t?.click();
    return Boolean(t);
  });
  await page.waitForTimeout(1400);
  report.nav = { clickedGear, clickedTab };
  report.fileInputs = await page.locator('input[type="file"]').count();
  report.inputOwners = await page.evaluate(() => [...document.querySelectorAll('input[type="file"]')].map((el) => {
    const card = el.closest('.ant-card');
    return { accept: el.getAttribute('accept'), cardTitle: (card?.querySelector('.ant-card-head-title')?.textContent || '').trim() };
  }));
  report.cardPresent = await page.evaluate(() => /Nhập & Khôi phục dữ liệu/.test(document.body.innerText));

  for (const [label, file] of Object.entries(FILES)) {
    // The backup card owns its own input; another file input (docs) exists on the page.
    const idx = await page.evaluate(() => [...document.querySelectorAll('input[type="file"]')]
      .findIndex((el) => /Nhập & Khôi phục/.test(el.closest('.ant-card')?.querySelector('.ant-card-head-title')?.textContent || '')));
    if (idx < 0) { report[label] = { error: 'no backup file input' }; continue; }
    await page.locator('input[type="file"]').nth(idx).setInputFiles(file);
    await page.waitForTimeout(1700);
    report[label] = await page.evaluate(() => {
      const modal = document.querySelector('.ant-modal-body');
      if (!modal) return { modalOpen: false, bodyExcerpt: document.body.innerText.slice(0, 400) };
      const alerts = [...modal.querySelectorAll('.ant-alert')].map((a) => ({
        type: (a.className.match(/ant-alert-(warning|error|info|success)/) || [])[1] ?? null,
        message: (a.querySelector('.ant-alert-message')?.textContent ?? '').trim(),
        description: (a.querySelector('.ant-alert-description')?.textContent ?? '').trim(),
      }));
      const okBtn = [...(modal.closest('.ant-modal')?.querySelectorAll('button') ?? [])].find((b) => /khôi phục/i.test(b.textContent || ''));
      return {
        modalOpen: true,
        alerts,
        hasTable: Boolean(modal.querySelector('.ant-table')),
        tableRowCount: modal.querySelectorAll('.ant-table-tbody tr').length,
        tableHeaders: [...modal.querySelectorAll('.ant-table-thead th')].map((th) => (th.textContent || '').trim()),
        restoreButton: okBtn ? { text: (okBtn.textContent || '').trim(), disabled: okBtn.disabled } : null,
        text: modal.innerText.replace(/\s+/g, ' ').slice(0, 700),
        title: (modal.closest('.ant-modal')?.querySelector('.ant-modal-title')?.textContent ?? '').trim(),
        footerButtons: [...(modal.closest('.ant-modal')?.querySelectorAll('.ant-modal-footer button') ?? [])].map((b) => ({ text: (b.textContent || '').trim(), disabled: b.disabled })),
      };
    });
    await page.screenshot({ path: path.join(OUT, `imp-${label}.png`) });
    await page.evaluate(() => {
      const m = document.querySelector('.ant-modal');
      [...(m?.querySelectorAll('button') ?? [])].find((b) => /Hủy|Huỷ|Cancel/i.test(b.textContent || ''))?.click();
    });
    await page.waitForTimeout(900);
  }
  report.pageErrors = errs;
  await ctx.close();
} finally {
  await browser.close();
  server.close();
}

fs.writeFileSync(path.join(OUT, 'imp-report.json'), JSON.stringify(report, null, 2));
for (const k of ['newer', 'older', 'legacyTables', 'corrupt']) {
  const r = report[k];
  console.log(`--- ${k}:`, r?.modalOpen ? `alerts=${r.alerts.length} table=${r.hasTable} rows=${r.tableRowCount}` : JSON.stringify(r));
  for (const a of r?.alerts ?? []) console.log(`    [${a.type}] ${a.message}`);
  if (r?.restoreButton) console.log(`    button: ${r.restoreButton.text} disabled=${r.restoreButton.disabled}`);
}
console.log('nav:', JSON.stringify(report.nav), 'pageErrors:', report.pageErrors);
