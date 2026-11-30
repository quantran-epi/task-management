// Round 6 probe: prove the live region is visually inert after the sr-only fix.
// Asserts computed style AND that the header/bubble do not grow vs a reference (no layout line).
//
//   node .workspace/uiux-reviewer/r6-visually-hidden.mjs --dist /tmp/q5y-r6-dist \
//        --out .planning/quick/261130-q5y-.../vat
import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const argv = process.argv.slice(2);
const arg = (n, d) => {
  const i = argv.indexOf(`--${n}`);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : d;
};
const DIST = arg('dist');
const OUT = arg('out');
if (!DIST || !OUT) {
  console.error('usage: r6-visually-hidden.mjs --dist <dir> --out <dir>');
  process.exit(2);
}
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
const results = [];

try {
  for (const width of [1280, 768]) {
    for (const theme of ['light', 'dark']) {
      const ctx = await browser.newContext({ viewport: { width, height: 800 } });
      const page = await ctx.newPage();
      await page.addInitScript((t) => {
        try { window.localStorage.setItem('taskmate_theme', t); } catch {}
      }, theme);
      await page.goto(APP, { waitUntil: 'load' });
      await page.waitForTimeout(2400);
      let opened = false;
      for (let i = 0; i < 6 && !opened; i += 1) {
        await page.waitForTimeout(i * 350);
        await page.keyboard.press('Alt+3');
        const w = page.getByTestId('ai-chat-widget');
        if ((await w.count()) === 0) continue;
        try { await w.waitFor({ state: 'visible', timeout: 6000 }); opened = true; } catch {}
      }
      if (!opened) {
        results.push({ width, theme, error: 'drawer did not open' });
        await ctx.close();
        continue;
      }
      await page.waitForTimeout(500);

      const measured = await page.evaluate(() => {
        const w = document.querySelector('[data-testid="ai-chat-widget"]');
        const title = w.querySelector('span.ant-typography');
        const header = title.parentElement;
        const row = [...header.children].filter((el) => el !== title && el.tagName === 'DIV').pop();
        const proto = document.querySelector('.ant-tag');
        const mk = (cls, text) => {
          const el = proto.cloneNode(true);
          el.className = proto.className.replace(/ant-tag-(default|success|processing|warning|error)/g, `ant-tag-${cls}`);
          el.textContent = text;
          el.style.cssText = 'margin:0;font-size:var(--font-size-small,12px);';
          return el;
        };
        const live = w.querySelector('[data-testid="ai-turn-status-live"]');
        if (!live) return { error: 'no live region in DOM' };
        const cs = getComputedStyle(live);
        const rect = live.getBoundingClientRect();
        const headerBefore = header.getBoundingClientRect().height;

        const probes = [];
        for (const [state, tags] of [
          ['stream', [['processing', 'Đang trả lời…']]],
          ['stream+queue', [['processing', 'Đang trả lời…'], ['default', 'Đang xếp hàng · 3 lượt']]],
          ['approval+queue', [['warning', 'Chờ phê duyệt'], ['default', '+3']]],
        ]) {
          row.innerHTML = '';
          for (const [c, t] of tags) row.appendChild(mk(c, t));
          const r2 = live.getBoundingClientRect();
          probes.push({
            state,
            headerHeight: Math.round(header.getBoundingClientRect().height * 100) / 100,
            rowHeight: Math.round(row.getBoundingClientRect().height * 100) / 100,
            liveRect: { x: Math.round(r2.x), y: Math.round(r2.y), w: Math.round(r2.width * 100) / 100, h: Math.round(r2.height * 100) / 100 },
            liveStatic: { w: cs.width, h: cs.height },
          });
        }
        return {
          liveStyle: {
            position: cs.position,
            width: cs.width,
            height: cs.height,
            clip: cs.clip,
            clipPath: cs.clipPath,
            overflow: cs.overflow,
            margin: cs.margin,
            padding: cs.padding,
            border: cs.borderWidth,
            whiteSpace: cs.whiteSpace,
            display: cs.display,
            visibility: cs.visibility,
            opacity: cs.opacity,
          },
          liveRect: { x: Math.round(rect.x), y: Math.round(rect.y), w: Math.round(rect.width * 100) / 100, h: Math.round(rect.height * 100) / 100 },
          liveText: (live.textContent || '').trim().slice(0, 90),
          headerHeightBefore: Math.round(headerBefore * 100) / 100,
          probes,
        };
      });

      await page.screenshot({
        path: path.join(OUT, `r6-${width}-${theme}.png`),
        fullPage: false,
      });
      results.push({ width, theme, ...measured });
      await ctx.close();
    }
  }
} finally {
  await browser.close();
  server.close();
}

fs.writeFileSync(path.join(OUT, 'r6-live-visually-hidden.json'), JSON.stringify(results, null, 2));

const HIDDEN_STYLE = (s) =>
  s.position === 'absolute' &&
  (s.width === '1px' || s.width === '0.5px' || parseFloat(s.width) <= 1.5) &&
  (s.height === '1px' || s.height === '0.5px' || parseFloat(s.height) <= 1.5) &&
  (/rect\(0(px)?, 0(px)?, 0(px)?, 0(px)?\)/.test(s.clip) || s.clipPath !== 'none') &&
  s.overflow === 'hidden';

let fails = 0;
for (const r of results) {
  if (r.error) {
    fails += 1;
    console.log(`FAIL ${r.width}/${r.theme}: ${r.error}`);
    continue;
  }
  const styled = HIDDEN_STYLE(r.liveStyle);
  const heights = r.probes.map((p) => p.headerHeight);
  const heightStable = new Set(heights).size === 1;
  const noLayoutLine = r.liveRect.h <= 1.5 && r.liveRect.w <= 1.5;
  const ok = styled && heightStable && noLayoutLine;
  if (!ok) fails += 1;
  console.log(
    `${ok ? 'PASS' : 'FAIL'} ${r.width}/${r.theme} pos=${r.liveStyle.position} ${r.liveStyle.width}x${r.liveStyle.height} ` +
      `clip=${r.liveStyle.clip} overflow=${r.liveStyle.overflow} liveRect=${r.liveRect.w}x${r.liveRect.h} ` +
      `headerH=${heights.join('/')} text="${r.liveText}"`
  );
}
console.log(`\nTOTAL ${results.length} cells, ${fails} FAIL`);
if (fails > 0) process.exitCode = 1;
