// Compare two candidate fixes for R4-L4 on the same build:
//   A: row marginLeft:auto + title flex '1 1 0px'   (what I proposed — may starve the title)
//   B: row marginLeft:auto only                      (title keeps '1 1 auto')
// Reports, per cell: does the row wrap to its own line, is it flush-RIGHT when it does,
// and how much title width survives.
import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const DIST = process.argv[2];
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

const VARIANTS = {
  A_flex0: { titleFlex: '1 1 0px' },
  B_auto: { titleFlex: null },
};
const CELLS = [];
for (const w of [1280, 1024, 768, 375]) {
  for (const fake of [null, 320, 380]) CELLS.push({ w, fake });
}

const out = [];
for (const cell of CELLS) {
  for (const [name, v] of Object.entries(VARIANTS)) {
    const page = await (await browser.newContext({ viewport: { width: cell.w, height: 800 } })).newPage();
    await page.goto(APP, { waitUntil: 'load' });
    await page.waitForTimeout(2200);
    let opened = false;
    for (let i = 0; i < 3 && !opened; i += 1) {
      await page.keyboard.press('Alt+3');
      const widget = page.getByTestId('ai-chat-widget');
      if ((await widget.count()) === 0) continue;
      try {
        await widget.waitFor({ state: 'visible', timeout: 8000 });
        opened = true;
      } catch {}
    }
    if (!opened) {
      console.log(`SKIP ${cell.w}/${cell.fake ?? 'pane'} ${name}: drawer did not open`);
      await page.close();
      continue;
    }
    await page.waitForTimeout(500);
    const res = await page.evaluate(({ fake, variant }) => {
      const w = document.querySelector('[data-testid="ai-chat-widget"]');
      if (fake) {
        const host = w.parentElement;
        if (host) {
          host.style.width = `${fake}px`;
          host.style.minWidth = `${fake}px`;
          host.style.position = 'fixed';
          host.style.right = '0';
          host.style.top = '0';
          host.style.height = '100vh';
        }
        w.style.width = `${fake}px`;
      }
      const title = w.querySelector('span.ant-typography');
      const header = title.parentElement;
      const row = [...header.children].filter((el) => el !== title && el.tagName === 'DIV').pop();
      // Inject the bigger of the two real states (approval + queue) to stress the header.
      const proto = document.querySelector('.ant-tag');
      row.innerHTML = '';
      for (const [cls, text] of [['warning', 'Chờ phê duyệt'], ['default', '+3']]) {
        const el = proto.cloneNode(true);
        el.className = proto.className.replace(/ant-tag-(default|success|processing|warning|error)/g, `ant-tag-${cls}`);
        el.textContent = text;
        el.style.cssText = 'margin:0;font-size:var(--font-size-small,12px);';
        row.appendChild(el);
      }
      // Apply candidate fix
      row.style.marginLeft = 'auto';
      if (variant.titleFlex) title.style.flex = variant.titleFlex;

      const headerCS = getComputedStyle(header);
      const pr = parseFloat(headerCS.paddingRight) || 0;
      const pl = parseFloat(headerCS.paddingLeft) || 0;
      const hb = header.getBoundingClientRect();
      const tb = title.getBoundingClientRect();
      const rb = row.getBoundingClientRect();
      return {
        headerW: Math.round(hb.width),
        ownLine: rb.top >= tb.bottom - 1,
        titleFlexApplied: getComputedStyle(title).flex,
        rowW: Math.round(rb.width * 100) / 100,
        availW: Math.round(hb.width - pl - pr),
        rowRightGap: Math.round((hb.right - pr - rb.right) * 100) / 100,
        rowLeftGap: Math.round((rb.left - hb.left - pl) * 100) / 100,
        titleW: Math.round(Math.min(tb.width, title.clientWidth)),
        tagOverTitle: [...row.children].reduce((acc, el) => {
          const b = el.getBoundingClientRect();
          const w2 = Math.min(tb.right, b.right) - Math.max(tb.left, b.left);
          const h2 = Math.min(tb.bottom, b.bottom) - Math.max(tb.top, b.top);
          return acc + (w2 > 0 && h2 > 0 ? Math.round(w2 * h2) : 0);
        }, 0),
      };
    }, { fake: cell.fake, variant: v });
    out.push({ vp: cell.w, fake: cell.fake, variant: name, ...res });
    await page.close();
  }
}
await browser.close();
server.close();

fs.writeFileSync('/tmp/r4-l4-variants.json', JSON.stringify(out, null, 2));
for (const r of out) {
  const fit = r.ownLine
    ? (r.rowLeftGap > 2 && Math.abs(r.rowRightGap) <= 2 ? 'WRAP-FLUSH-RIGHT' : `WRAP-BAD left=${r.rowLeftGap} right=${r.rowRightGap}`)
    : (Math.abs(r.rowRightGap) <= 2 ? 'SAME-LINE' : `SAME-LINE-BAD right=${r.rowRightGap}`);
  console.log(`${r.vp}/${String(r.fake ?? 'pane').padEnd(5)} ${r.variant.padEnd(9)} ${fit.padEnd(24)} titleW=${String(r.titleW).padStart(4)} flex=${String(r.titleFlexApplied).padEnd(10)} rowW=${r.rowW}/${r.availW} over=${r.tagOverTitle}`);
}
