// P3-M1 (Esc closes the chat modal while a search query is live) + P3-M5 (the search bar's
// control cluster overflows a 375px modal). Measures the live modal, and for M5 reports the worst
// right-edge overhang of any control plus the widths at 375/480/900/1280.
import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const argv = process.argv.slice(2);
const arg = (n, d) => { const i = argv.indexOf(`--${n}`); return i >= 0 && argv[i + 1] ? argv[i + 1] : d; };
const DIST = arg('dist'); const OUT = arg('out'); const TAG = arg('tag', 'after');
if (!DIST || !OUT) { console.error('usage: p3-m1m5.mjs --dist <dir> --out <dir> [--tag ...]'); process.exit(2); }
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

const ROWS = [
  { id: 'g1', role: 'user', content: 'Chuẩn bị báo cáo tuần này' },
  { id: 'g2', role: 'assistant', content: 'Báo cáo tuần đã xong, còn hoá đơn tháng 12.', agentId: 'lead-1' },
  { id: 'g3', role: 'assistant', content: 'Hoá đơn tháng 12 cần duyệt trước thứ Sáu.', agentId: 'lead-1' },
  { id: 'g4', role: 'user', content: 'Cảm ơn, kiểm tra hoá đơn giúp tôi.' },
];

async function seedAndOpen(page) {
  await page.evaluate(async ({ rows }) => {
    const open = indexedDB.open('PersonalTaskPlannerDB');
    const db = await new Promise((res, rej) => { open.onerror = () => rej(open.error); open.onsuccess = () => res(open.result); });
    const now = new Date().toISOString();
    const tx = db.transaction(['aiTeams', 'aiLeads', 'chatThreads', 'chatMessages'], 'readwrite');
    tx.objectStore('aiTeams').put({ id: 'team-1', name: 'N', leadId: 'lead-1', budgetTokens: 100000, createdAt: now, updatedAt: now });
    tx.objectStore('aiLeads').put({ id: 'lead-1', name: 'Lan', role: 'Lead', createdAt: now, updatedAt: now });
    tx.objectStore('chatThreads').put({ id: 'thr-game-1', scopeKey: 'game:team-1', scopeType: 'game', entityId: 'team-1', title: 'g', createdAt: now, updatedAt: now });
    for (const m of rows) tx.objectStore('chatMessages').put({ ...m, threadId: 'thr-game-1', createdAt: now, updatedAt: now });
    await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
  }, { rows: ROWS });
  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(2600);
  await page.evaluate(() => {
    [...document.querySelectorAll('button')].find((b) => /AI Staff|Nhân sự AI/i.test(b.getAttribute('aria-label') || b.title || ''))?.click();
  });
  await page.waitForTimeout(1200);
  await page.evaluate(() => {
    [...document.querySelectorAll('button')].find((b) => /Mở AI Office 3D/i.test(b.getAttribute('aria-label') || ''))?.click();
  });
  await page.waitForTimeout(3000);
  await page.evaluate(() => document.querySelector('.ai-office-game__chat-open')?.click());
  await page.waitForTimeout(900);
}

const state = (page) => page.evaluate(() => {
  const modal = document.querySelector('.ai-office-game__chat-modal');
  const input = document.querySelector('[data-testid="transcript-search-bar"] input');
  return {
    modalOpen: Boolean(modal) && !modal.hidden,
    value: input ? input.value : null,
    activeTag: document.activeElement?.tagName ?? null,
  };
});

const geometry = (page) => page.evaluate(() => {
  const modal = document.querySelector('.ai-office-game__chat-modal');
  const bar = document.querySelector('[data-testid="transcript-search-bar"]');
  if (!modal || !bar) return { error: 'missing modal/bar' };
  const mr = modal.getBoundingClientRect();
  const br = bar.getBoundingClientRect();
  const count = bar.querySelector('[data-testid="transcript-search-count"]');
  const buttons = [...bar.querySelectorAll('button')];
  const worst = Math.max(
    0,
    ...[...buttons, count].filter(Boolean).map((el) => Math.round((el.getBoundingClientRect().right - mr.right) * 10) / 10)
  );
  // Text must stay present and readable, just not laid out where it overflows.
  const countLabel = count ? (count.textContent ?? '') : null;
  const countVisible = count ? count.getBoundingClientRect().width > 0 && getComputedStyle(count).visibility !== 'hidden' : false;
  const clearBtn = buttons.find((b) => b.getAttribute('aria-label') === 'Xoá tìm kiếm');
  const clearLabel = clearBtn ? clearBtn.getAttribute('aria-label') : null;
  const runtime = modal.closest('.ai-office-game')?.getBoundingClientRect();
  return {
    modal: [Math.round(mr.x), Math.round(mr.right), Math.round(mr.width)],
    bar: [Math.round(br.x), Math.round(br.right), Math.round(br.width), Math.round(br.height)],
    barOverflowX: bar.scrollWidth - bar.clientWidth,
    rootOverflowX: runtime ? Math.round(document.querySelector('.ai-office-game__chat-modal').scrollWidth - document.querySelector('.ai-office-game__chat-modal').clientWidth) : null,
    worstOverModalPx: worst,
    countLabel,
    countVisible,
    countAriaLabel: count ? count.getAttribute('aria-label') : null,
    countAriaLive: count ? count.getAttribute('aria-live') : null,
    clearVisibleText: clearBtn ? (clearBtn.textContent ?? '') : null,
    clearAriaLabel: clearLabel,
    barRows: new Set([...bar.children].map((el) => Math.round(el.getBoundingClientRect().top))).size,
  };
});

const report = {};
try {
  // ---------- M1: Escape twice while a query is live ----------
  for (const width of [1280, 375]) {
    const ctx = await browser.newContext({ viewport: { width, height: width === 375 ? 812 : 900 } });
    const page = await ctx.newPage();
    await page.goto(APP, { waitUntil: 'load' });
    await page.waitForTimeout(3000);
    await seedAndOpen(page);
    const input = page.locator('[data-testid="transcript-search-bar"] input');
    await input.click();
    await page.keyboard.type('hoa don');
    await page.waitForTimeout(400);
    const before = await state(page);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
    const after1 = await state(page);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
    const after2 = await state(page);
    report[`esc${width}`] = { before, after1, after2 };
    await page.screenshot({ path: path.join(OUT, `p3-${TAG}-esc-${width}.png`) });
    await ctx.close();
  }

  // ---------- M5: search bar geometry at four widths ----------
  for (const [width, height] of [[375, 812], [480, 812], [900, 800], [1280, 900]]) {
    const ctx = await browser.newContext({ viewport: { width, height } });
    const page = await ctx.newPage();
    await page.goto(APP, { waitUntil: 'load' });
    await page.waitForTimeout(3000);
    await seedAndOpen(page);
    await page.locator('[data-testid="transcript-search-bar"] input').click();
    await page.keyboard.type('hoa don');
    await page.waitForTimeout(500);
    report[`bar${width}`] = await geometry(page);
    await page.screenshot({ path: path.join(OUT, `p3-${TAG}-bar-${width}.png`) });
    await ctx.close();
  }
} finally {
  await browser.close();
  server.close();
}
fs.writeFileSync(path.join(OUT, `p3-${TAG}-m1m5.json`), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
