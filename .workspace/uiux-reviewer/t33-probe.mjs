// R7-M2 verification (Task 3.3): chat header at 375 / 768 / 1280.
// Checks BOTH overflowX AND per-item right edge — overflowX=0 alone is a false PASS.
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
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const report = {};

async function openGameAt(width, height) {
  const ctx = await browser.newContext({ viewport: { width, height } });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.goto(APP, { waitUntil: 'load' });
  await page.waitForTimeout(3000);
  await page.evaluate(async () => {
    const open = indexedDB.open('PersonalTaskPlannerDB');
    const db = await new Promise((res, rej) => { open.onerror = () => rej(open.error); open.onsuccess = () => res(open.result); });
    const now = new Date().toISOString();
    const tx = db.transaction(['aiTeams', 'aiLeads', 'chatThreads'], 'readwrite');
    tx.objectStore('aiTeams').put({ id: 'team-1', name: 'Nhóm một', leadId: 'lead-1', budgetTokens: 100000, createdAt: now, updatedAt: now });
    tx.objectStore('aiLeads').put({ id: 'lead-1', name: 'Lan', role: 'Lead', createdAt: now, updatedAt: now });
    tx.objectStore('chatThreads').put({ id: 'thr-game-1', scopeKey: 'game:team-1', scopeType: 'game', entityId: 'team-1', title: 'AI Office', createdAt: now, updatedAt: now });
    await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
  });
  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(2400);
  for (let i = 0; i < 4; i += 1) {
    await page.evaluate(() => {
      [...document.querySelectorAll('button,[role="button"]')]
        .find((x) => /AI Staff|Nhân sự AI/i.test(x.getAttribute('aria-label') || x.getAttribute('title') || ''))?.click();
    });
    await page.waitForTimeout(900);
    const openBtn = await page.evaluate(() => {
      const b = [...document.querySelectorAll('button,[role="button"]')]
        .find((x) => /Mở AI Office 3D/i.test(x.getAttribute('aria-label') || ''));
      b?.click();
      return Boolean(b);
    });
    if (openBtn) break;
  }
  await page.waitForTimeout(3200);
  await page.evaluate(() => {
    document.querySelector('.ai-office-game__tag')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
  await page.waitForTimeout(1800);
  return { ctx, page, errs };
}

try {
  for (const [w, h] of [[375, 812], [768, 900], [1280, 900]]) {
    const { ctx, page, errs } = await openGameAt(w, h);
    report[w] = await page.evaluate(() => {
      const head = document.querySelector('.ai-office-game__chat-head');
      if (!head) return { error: 'no chat head' };
      const cs = getComputedStyle(head);
      const hb = head.getBoundingClientRect();
      const items = [...head.children].map((el) => {
        const b = el.getBoundingClientRect();
        const s = getComputedStyle(el);
        return {
          cls: (el.className || el.tagName).split(' ')[0],
          display: s.display,
          gridArea: s.gridArea,
          x: Math.round(b.x * 100) / 100,
          w: Math.round(b.width * 100) / 100,
          right: Math.round(b.right * 100) / 100,
          overflowRight: Math.round((b.right - hb.right) * 100) / 100,
          overflowLeft: Math.round((hb.left - b.left) * 100) / 100,
        };
      });
      const title = head.querySelector('.ai-office-game__chat-title');
      const titleText = title?.querySelector('b')?.textContent ?? '';
      // How many characters actually fit before ellipsis.
      const measure = document.createElement('span');
      const tb = title?.querySelector('b');
      let charsFit = null;
      if (tb) {
        const cs2 = getComputedStyle(tb);
        measure.style.cssText = `position:absolute;visibility:hidden;white-space:nowrap;font:${cs2.font};letter-spacing:${cs2.letterSpacing}`;
        document.body.appendChild(measure);
        const avail = tb.clientWidth;
        let n = 0;
        for (let i = 1; i <= titleText.length; i += 1) {
          measure.textContent = titleText.slice(0, i);
          if (measure.getBoundingClientRect().width > avail) break;
          n = i;
        }
        measure.remove();
        charsFit = n;
      }
      return {
        cols: cs.gridTemplateColumns,
        areas: cs.gridTemplateAreas,
        rowGap: cs.rowGap,
        headWidth: Math.round(hb.width * 100) / 100,
        headHeight: Math.round(hb.height * 100) / 100,
        overflowX: head.scrollWidth - head.clientWidth,
        titleWidth: title ? Math.round(title.getBoundingClientRect().width * 100) / 100 : null,
        titleText,
        charsBeforeEllipsis: charsFit,
        titleTruncated: tb ? tb.scrollWidth > tb.clientWidth : null,
        items,
        // display:none items have a zero rect, which reads as "left of the header".
        // Only laid-out items can overflow.
        anyItemOverflowsRight: items.some((i) => i.display !== 'none' && i.overflowRight > 0.5),
        anyItemOverflowsLeft: items.some((i) => i.display !== 'none' && i.overflowLeft > 0.5),
      };
    });
    report[w].pageErrors = errs;
    await page.screenshot({ path: path.join(OUT, `t33-header-${w}.png`) });
    await ctx.close();
  }
} finally {
  await browser.close();
  server.close();
}

fs.writeFileSync(path.join(OUT, 't33-report.json'), JSON.stringify(report, null, 2));
for (const w of [375, 768, 1280]) {
  const r = report[w];
  if (r.error) { console.log(`${w}: ERROR ${r.error}`); continue; }
  console.log(`\n--- ${w}px  head=${r.headWidth} ${r.cols}`);
  console.log(`    areas=${JSON.stringify(r.areas)} rowGap=${r.rowGap}`);
  console.log(`    title w=${r.titleWidth} charsBeforeEllipsis=${r.charsBeforeEllipsis}/${r.titleText.length} truncated=${r.titleTruncated}`);
  console.log(`    overflowX=${r.overflowX} itemOverflowRight=${r.anyItemOverflowsRight} itemOverflowLeft=${r.anyItemOverflowsLeft} pageErrors=${r.pageErrors.length}`);
  for (const i of r.items) console.log(`      ${i.cls.padEnd(30)} display=${String(i.display).padEnd(6)} area=${String(i.gridArea).padEnd(8)} w=${i.w} rightOverflow=${i.overflowRight}`);
}
