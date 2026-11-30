// Round 6 step 2: prove the live region no longer takes a layout line.
// Compares widget layout with the committed (sr-only) live region against the same DOM with the
// live region display:none, and against the Round-5 visible styling re-applied.
//
//   node .workspace/uiux-reviewer/r6-no-line.mjs --dist /tmp/q5y-r6-dist --out <dir>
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
  console.error('usage: r6-no-line.mjs --dist <dir> --out <dir>');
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
const rows = [];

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
        rows.push({ width, theme, error: 'drawer did not open' });
        await ctx.close();
        continue;
      }
      await page.waitForTimeout(500);

      const r = await page.evaluate(() => {
        const w = document.querySelector('[data-testid="ai-chat-widget"]');
        const title = w.querySelector('span.ant-typography');
        const header = title.parentElement;
        const row = [...header.children].filter((el) => el !== title && el.tagName === 'DIV').pop();

        // Paint a realistic state + inject a live region with EXACTLY the committed style so the
        // measurement does not depend on whether the turn is currently announcing.
        row.innerHTML = '';
        const proto = document.querySelector('.ant-tag');
        for (const [cls, text] of [['processing', 'Đang trả lời…'], ['default', 'Đang xếp hàng · 3 lượt']]) {
          const el = proto.cloneNode(true);
          el.className = proto.className.replace(/ant-tag-(default|success|processing|warning|error)/g, `ant-tag-${cls}`);
          el.textContent = text;
          el.style.cssText = 'margin:0;font-size:var(--font-size-small,12px);';
          row.appendChild(el);
        }
        const live = document.createElement('div');
        live.setAttribute('role', 'status');
        live.setAttribute('aria-live', 'polite');
        live.setAttribute('data-testid', 'r6-live-probe');
        live.textContent = '3 lượt đang xếp hàng — Đang trả lời…';
        header.insertAdjacentElement('afterend', live);

        const measure = () => ({
          headerH: Math.round(header.getBoundingClientRect().height * 100) / 100,
          headerBottom: Math.round(header.getBoundingClientRect().bottom * 100) / 100,
          widgetH: Math.round(w.getBoundingClientRect().height * 100) / 100,
          // The real proof: where the NEXT sibling starts. A block that occupies a line pushes
          // it down; an sr-only box does not.
          nextSiblingTop: Math.round(live.nextElementSibling.getBoundingClientRect().top * 100) / 100,
          liveRect: (() => {
            const b = live.getBoundingClientRect();
            return { w: Math.round(b.width * 100) / 100, h: Math.round(b.height * 100) / 100 };
          })(),
        });

        // (a) committed sr-only style
        live.setAttribute(
          'style',
          'position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0;'
        );
        const srOnly = measure();

        // (b) removed from flow entirely — the "no line at all" reference
        live.style.display = 'none';
        const removed = measure();

        // (c) Round-5 visible styling — must be TALLER, proving the probe can see the difference
        live.style.display = '';
        live.setAttribute(
          'style',
          'margin:0 0 var(--gap-8);font-size:var(--font-size-small);color:currentColor;'
        );
        const visible = measure();

        live.remove();
        return { srOnly, removed, visible };
      });

      rows.push({ width, theme, ...r });
      await page.screenshot({ path: path.join(OUT, `r6-noline-${width}-${theme}.png`) });
      await ctx.close();
    }
  }
} finally {
  await browser.close();
  server.close();
}

fs.writeFileSync(path.join(OUT, 'r6-no-layout-line.json'), JSON.stringify(rows, null, 2));

let fails = 0;
for (const r of rows) {
  if (r.error) { fails += 1; console.log(`FAIL ${r.width}/${r.theme}: ${r.error}`); continue; }
  const noLine = Math.abs(r.srOnly.nextSiblingTop - r.removed.nextSiblingTop) < 0.6;
  // Control: the Round-5 visible styling MUST push the sibling down, or the probe is blind.
  const controlSees = r.visible.nextSiblingTop > r.removed.nextSiblingTop + 5;
  const ok = noLine && r.srOnly.liveRect.h <= 1.5 && controlSees;
  if (!ok) fails += 1;
  console.log(
    `${ok ? 'PASS' : 'FAIL'} ${r.width}/${r.theme} ` +
      `srOnly{nextTop=${r.srOnly.nextSiblingTop} live=${r.srOnly.liveRect.w}x${r.srOnly.liveRect.h}} ` +
      `removed{nextTop=${r.removed.nextSiblingTop}} visible{nextTop=${r.visible.nextSiblingTop} liveH=${r.visible.liveRect.h}} ` +
      `pushedBy=${Math.round((r.visible.nextSiblingTop - r.removed.nextSiblingTop) * 100) / 100}px`
  );
}
console.log(`\nTOTAL ${rows.length} cells, ${fails} FAIL`);
if (fails > 0) process.exitCode = 1;
