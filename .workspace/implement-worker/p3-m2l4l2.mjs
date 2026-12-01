// P3-M2 / P3-L4 / P3-L2 re-measure. Runs against a static dist of the CURRENT tree, so the
// numbers describe what ships. Prints raw computed colours; the ratio is computed here, not typed.
import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const argv = process.argv.slice(2);
const arg = (n, d) => { const i = argv.indexOf(`--${n}`); return i >= 0 && argv[i + 1] ? argv[i + 1] : d; };
const DIST = arg('dist'); const OUT = arg('out'); const TAG = arg('tag', 'after');
if (!DIST || !OUT) { console.error('usage: p3-m2l4l2.mjs --dist <dir> --out <dir> [--tag before|after]'); process.exit(2); }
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

// Chrome reports `color-mix` results as `color(srgb 0..1 0..1 0..1)` while plain fills stay
// `rgb(0..255 ...)`. Reading the srgb floats as 0-255 produced a nonsense 20.9:1, so normalize.
const parseRgb = (s) => {
  const nums = (s.match(/[\d.]+/g) ?? []).map(Number);
  if (s.startsWith('color(srgb')) return nums.slice(0, 3).map((x) => Math.round(x * 255));
  return nums.slice(0, 3);
};
const lin = (c) => { const x = c / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
const lum = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
const ratio = (a, b) => { const la = lum(a), lb = lum(b); const hi = Math.max(la, lb), lo = Math.min(la, lb); return Math.round(((hi + 0.05) / (lo + 0.05)) * 100) / 100; };

const ROWS = [
  { id: 'g1', role: 'user', content: 'Chuẩn bị báo cáo tuần này' },
  { id: 'g2', role: 'assistant', content: 'Báo cáo tuần đã xong, còn hoá đơn tháng 12.', agentId: 'lead-1' },
  { id: 'g3', role: 'assistant', content: 'Hoá đơn tháng 12 cần duyệt trước thứ Sáu.', agentId: 'lead-1' },
  { id: 'g4', role: 'user', content: 'Cảm ơn, kiểm tra hoá đơn giúp tôi.' },
];

async function seed(page) {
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
}

async function openGame(page) {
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
}

const report = {};
try {
  // ---------- M2 + L4: colours of user / agent rows, before and during a search ----------
  for (const theme of ['light', 'dark']) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await ctx.newPage();
    await page.addInitScript((t) => { try { localStorage.setItem('taskmate_theme', t); } catch {} }, theme);
    await page.goto(APP, { waitUntil: 'load' });
    await page.waitForTimeout(3000);
    await seed(page);
    await page.reload({ waitUntil: 'load' });
    await page.waitForTimeout(2600);
    await openGame(page);
    await page.evaluate(() => document.querySelector('.ai-office-game__chat-open')?.click());
    await page.waitForTimeout(900);

    const read = () => page.evaluate(() => {
      const log = document.querySelector('.ai-office-game__chat-log');
      const logBg = log ? getComputedStyle(log).backgroundColor : null;
      const rows = [...document.querySelectorAll('.ai-office-game__chat-log .ai-office-game__chat-msg')].map((el) => {
        const cs = getComputedStyle(el);
        return {
          id: el.getAttribute('data-chat-message-id'),
          role: el.classList.contains('user') ? 'user' : 'agent',
          bg: cs.backgroundColor,
          shadow: cs.boxShadow,
          active: el.getAttribute('data-search-active') === 'true',
          text: (el.textContent ?? '').trim().slice(0, 28),
        };
      });
      return { logBg, rows };
    });

    const base = await read();
    await page.evaluate(() => document.querySelector('[data-testid="transcript-search-bar"] input')?.focus());
    await page.keyboard.type('hoa don');
    await page.waitForTimeout(500);
    // Walk the matches until the ACTIVE one is a USER row (g4): that is the row the finding is
    // about. Matches are g2 (agent), g3 (agent), g4 (user) — two presses from the first.
    const presses = await page.evaluate(() => {
      const btn = () => document.querySelector('[data-testid="transcript-search-bar"] button[aria-label="Kết quả sau"]');
      let n = 0;
      for (; n < 6 && !document.querySelector('.ai-office-game__chat-msg.user[data-search-active="true"]'); n++) {
        btn()?.click();
      }
      return n;
    });
    await page.waitForTimeout(400);
    const searched = await read();

    const ratioOf = (bg) => (bg && base.logBg ? ratio(parseRgb(bg), parseRgb(base.logBg)) : null);
    const shape = (rows) => rows.map((r) => ({ ...r, contrastVsLog: ratioOf(r.bg) }));
    report[theme] = {
      logBg: base.logBg,
      base: shape(base.rows),
      searched: shape(searched.rows),
      pressesToUserActive: presses,
    };
    await page.screenshot({ path: path.join(OUT, `p3-${TAG}-search-${theme}.png`) });
    await ctx.close();
  }

  // ---------- L2: is the camera row inside the clipped stage at 375 / 480? ----------
  for (const width of [375, 480]) {
    const ctx = await browser.newContext({ viewport: { width, height: 780 } });
    const page = await ctx.newPage();
    await page.goto(APP, { waitUntil: 'load' });
    await page.waitForTimeout(3000);
    await seed(page);
    await page.reload({ waitUntil: 'load' });
    await page.waitForTimeout(2600);
    await openGame(page);
    report[`camera${width}`] = await page.evaluate(() => {
      const stage = document.querySelector('.ai-office-game__stage')?.getBoundingClientRect();
      const bar = document.querySelector('.ai-office-game__camera');
      const br = bar?.getBoundingClientRect();
      const buttons = [...(bar?.querySelectorAll('button') ?? [])].map((b) => {
        const r = b.getBoundingClientRect();
        const inside = stage ? r.top >= stage.top - 1 && r.bottom <= stage.bottom + 1 && r.right <= stage.right + 1 : false;
        // Also ask the browser directly: a point inside the control must hit that control.
        const cx = Math.min(Math.max(r.x + r.width / 2, 0), window.innerWidth - 1);
        const cy = Math.min(Math.max(r.y + r.height / 2, 0), window.innerHeight - 1);
        const hit = document.elementFromPoint(cx, cy);
        return { label: (b.textContent ?? '').trim().slice(0, 12), inside, clickable: Boolean(hit && b.contains(hit)) };
      });
      return {
        stage: stage ? { top: Math.round(stage.top), bottom: Math.round(stage.bottom), right: Math.round(stage.right) } : null,
        bar: br ? { top: Math.round(br.top), bottom: Math.round(br.bottom), right: Math.round(br.right), h: Math.round(br.height) } : null,
        total: buttons.length,
        insideCount: buttons.filter((b) => b.inside).length,
        clickableCount: buttons.filter((b) => b.clickable).length,
        buttons,
      };
    });
    await page.screenshot({ path: path.join(OUT, `p3-${TAG}-camera-${width}.png`) });
    await ctx.close();
  }
} finally {
  await browser.close();
  server.close();
}
fs.writeFileSync(path.join(OUT, `p3-${TAG}-report.json`), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
