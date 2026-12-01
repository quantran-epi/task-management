// Task 3.4 verification: ImportPreviewModal TOO_OLD/TOO_NEW/mixed/corrupt.
// Measures contrast, table visibility decisions, label translation, envelope display, 375 width.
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

const TMP = '/tmp/imp34';
fs.mkdirSync(TMP, { recursive: true });
const w = (n, o) => { const p = path.join(TMP, n); fs.writeFileSync(p, JSON.stringify(o, null, 2)); return p; };
const base = (over = {}) => ({
  app: 'personal-task-planner', schemaVersion: 16, exportedAt: '2026-11-30T10:00:00.000Z',
  tables: {}, counts: {}, ...over,
});
const FILES = {
  tooOld: w('tooOld.json', { app: 'personal-task-planner', schemaVersion: 12, exportedAt: '2025-06-01T08:30:00.000Z', tables: {}, counts: {} }),
  tooOldPlusBadApp: w('tooOldBadApp.json', { app: 'wrong-app', schemaVersion: 12, exportedAt: '2025-06-01T08:30:00.000Z', tables: {}, counts: {} }),
  tooNew: w('tooNew.json', { app: 'personal-task-planner', schemaVersion: 999, exportedAt: '2027-01-15T12:00:00.000Z', tables: {}, counts: {} }),
  corrupt: w('corrupt.json', base({ tables: { tasks: 'not-an-array' } })),
  unknownKey: w('unknownKey.json', base({ schemaVersion: 'sixteen' })),
};

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const report = {};

const readModal = () => ({
  // @ts-ignore
});

async function run(page, file, label, theme, width) {
  const idx = await page.evaluate(() => [...document.querySelectorAll('input[type="file"]')]
    .findIndex((el) => /Nhập & Khôi phục/.test(el.closest('.ant-card')?.querySelector('.ant-card-head-title')?.textContent || '')));
  if (idx < 0) return { error: 'no backup input' };
  await page.locator('input[type="file"]').nth(idx).setInputFiles(file);
  await page.waitForTimeout(1700);

  const snap = await page.evaluate(() => {
    const modal = document.querySelector('.ant-modal-body');
    if (!modal) return { modalOpen: false };
    const alerts = [...modal.querySelectorAll('.ant-alert')].map((a) => {
      const icon = a.querySelector('.ant-alert-icon');
      const msg = a.querySelector('.ant-alert-message');
      const desc = a.querySelector('.ant-alert-description');
      const cs = msg ? getComputedStyle(msg) : null;
      const dcs = desc ? getComputedStyle(desc) : null;
      const bg = getComputedStyle(a).backgroundColor;
      return {
        type: (a.className.match(/ant-alert-(warning|error|info|success)/) || [])[1] ?? null,
        message: (msg?.textContent ?? '').trim(),
        description: (desc?.textContent ?? '').trim(),
        messageColor: cs?.color ?? null,
        messageFontSize: cs?.fontSize ?? null,
        descColor: dcs?.color ?? null,
        descFontSize: dcs?.fontSize ?? null,
        bg,
        hasIcon: Boolean(icon),
        rect: (() => { const b = a.getBoundingClientRect(); return { w: Math.round(b.width), h: Math.round(b.height) }; })(),
        descScrollOverflow: desc ? desc.scrollHeight - desc.clientHeight : null,
        descScrollOverflowX: desc ? desc.scrollWidth - desc.clientWidth : null,
      };
    });
    const descs = [...modal.querySelectorAll('.ant-descriptions-item')].map((it) => ({
      label: (it.querySelector('.ant-descriptions-item-label')?.textContent ?? '').trim(),
      value: (it.querySelector('.ant-descriptions-item-content')?.textContent ?? '').trim(),
    }));
    const table = modal.querySelector('.ant-table');
    const cellTags = [...modal.querySelectorAll('.ant-table-tbody .ant-tag')].map((t) => (t.textContent || '').trim());
    const codeCells = [...modal.querySelectorAll('.ant-table-tbody code, .ant-table-tbody .ant-typography code')].map((c) => ({
      text: (c.textContent || '').trim(),
      fontFamily: getComputedStyle(c).fontFamily,
      fontSize: getComputedStyle(c).fontSize,
      whiteSpace: getComputedStyle(c).whiteSpace,
      overflow: c.scrollWidth > c.clientWidth,
      width: Math.round(c.getBoundingClientRect().width),
    }));
    const bodyRect = modal.getBoundingClientRect();
    return {
      modalOpen: true,
      alerts,
      descriptions: descs,
      hasTable: Boolean(table),
      tableRowCount: modal.querySelectorAll('.ant-table-tbody tr').length,
      tableTags: cellTags,
      codeCells,
      modalWidth: Math.round(bodyRect.width),
      modalScrollOverflowX: modal.scrollWidth - modal.clientWidth,
      modalScrollOverflowY: modal.scrollHeight - modal.clientHeight,
      bodyText: modal.innerText.replace(/\s+/g, ' ').slice(0, 600),
    };
  });
  await page.screenshot({ path: path.join(OUT, `t34-${label}-${theme}-${width}.png`) });
  await page.evaluate(() => {
    const m = document.querySelector('.ant-modal');
    [...(m?.querySelectorAll('button') ?? [])].find((b) => /Hủy|Huỷ|Cancel/i.test(b.textContent || ''))?.click();
  });
  await page.waitForTimeout(900);
  return snap;
}

try {
  for (const [width, theme] of [[1440, 'light'], [1440, 'dark'], [375, 'light']]) {
    const ctx = await browser.newContext({ viewport: { width, height: 1000 } });
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    await page.addInitScript((t) => {
      try { window.localStorage.setItem('taskmate_theme', t); } catch {}
    }, theme);
    await page.goto(APP, { waitUntil: 'load' });
    await page.waitForTimeout(3000);
    await page.evaluate(() => {
      [...document.querySelectorAll('button,[role="button"]')].find((x) => (x.getAttribute('aria-label') || '') === 'Settings')?.click();
    });
    await page.waitForTimeout(1800);
    await page.evaluate(() => {
      [...document.querySelectorAll('[role="tab"], .ant-tabs-tab')].find((x) => /Sao lưu & Dữ liệu/.test(x.textContent || ''))?.click();
    });
    await page.waitForTimeout(1400);

    const key = `${width}-${theme}`;
    report[key] = {};
    for (const [label, file] of Object.entries(FILES)) {
      report[key][label] = await run(page, file, label, theme, width);
    }
    report[key].pageErrors = errs;
    await ctx.close();
  }
} finally {
  await browser.close();
  server.close();
}

fs.writeFileSync(path.join(OUT, 't34-report.json'), JSON.stringify(report, null, 2));
for (const key of Object.keys(report)) {
  console.log(`\n===== ${key}`);
  for (const label of Object.keys(FILES)) {
    const r = report[key][label];
    if (!r || r.error) { console.log(`  ${label}: ${JSON.stringify(r)}`); continue; }
    const alerts = r.alerts.map((a) => `[${a.type}] "${a.message}"`).join(' | ');
    console.log(`  ${label.padEnd(18)} alerts=${r.alerts.length} table=${r.hasTable} rows=${r.tableRowCount}  ${alerts}`);
    console.log(`     descriptions: ${r.descriptions.map((d) => `${d.label}=${d.value}`).join(' ; ')}`);
    if (r.cellTags?.length) console.log(`     tags: ${JSON.stringify(r.cellTags)}`);
    if (r.codeCells?.length) console.log(`     code: ${JSON.stringify(r.codeCells)}`);
  }
}
