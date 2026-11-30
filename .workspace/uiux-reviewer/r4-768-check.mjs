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
const page = await (await browser.newContext({ viewport: { width: 768, height: 900 } })).newPage();
await page.goto(APP, { waitUntil: 'load' });
await page.waitForTimeout(2500);
for (let i = 0; i < 3; i++) {
  await page.keyboard.press('Alt+3');
  if (await page.getByTestId('ai-chat-widget').count()) break;
  await page.waitForTimeout(800);
}
await page.getByTestId('ai-chat-widget').waitFor({ state: 'visible', timeout: 15000 });
await page.waitForTimeout(600);

const out = await page.evaluate(() => {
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
  const snapshot = (label) => {
    const h = header.getBoundingClientRect();
    const t = title.getBoundingClientRect();
    const r = row.getBoundingClientRect();
    const cs = getComputedStyle(header);
    return {
      label,
      headerW: Math.round(h.width),
      padL: cs.paddingLeft,
      padR: cs.paddingRight,
      titleW: Math.round(t.width),
      titleFlex: getComputedStyle(title).flex,
      rowW: Math.round(r.width),
      rowTop: Math.round(r.top),
      titleBottom: Math.round(t.bottom),
      rowLeft: Math.round(r.left),
      rowRight: Math.round(r.right),
      availLeft: Math.round(h.left + parseFloat(cs.paddingLeft)),
      availRight: Math.round(h.right - parseFloat(cs.paddingRight)),
      rowRightGap: Math.round((h.right - parseFloat(cs.paddingRight) - r.right) * 100) / 100,
      rowLeftGap: Math.round((r.left - h.left - parseFloat(cs.paddingLeft)) * 100) / 100,
      rowMarginLeft: getComputedStyle(row).marginLeft,
    };
  };
  const results = [];
  for (const [state, tags] of [['queue', [['default', 'Đang xếp hàng · 3 lượt']]], ['both', [['warning', 'Chờ phê duyệt'], ['default', '+3']]]]) {
    row.innerHTML = '';
    for (const [c, t] of tags) row.appendChild(mk(c, t));
    results.push(snapshot(`${state} — as committed`));
    row.style.marginLeft = 'auto';
    results.push(snapshot(`${state} — + marginLeft:auto`));
    title.style.flex = '1 1 0px';
    results.push(snapshot(`${state} — + marginLeft:auto + flex 1 1 0px`));
    title.style.flex = '';
    row.style.marginLeft = '';
  }
  return results;
});
for (const r of out) {
  console.log(`${r.label.padEnd(42)} header=${r.headerW} avail=[${r.availLeft},${r.availRight}] titleW=${r.titleW} flex=${r.titleFlex} rowW=${r.rowW} row=[${r.rowLeft},${r.rowRight}] gapL=${r.rowLeftGap} gapR=${r.rowRightGap} ml=${r.rowMarginLeft} wrapped=${r.rowTop >= r.titleBottom - 1}`);
}
await browser.close();
server.close();
