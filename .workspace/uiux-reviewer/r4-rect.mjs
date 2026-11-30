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

const out = {};
for (const [vp, tags] of [
  [1280, [{ c: 'default', t: 'Đang xếp hàng · 3 lượt' }]],
  [1280, [{ c: 'warning', t: 'Chờ phê duyệt' }, { c: 'default', t: '+3' }]],
]) {
  const page = await (await browser.newContext({ viewport: { width: vp, height: 800 } })).newPage();
  await page.goto(APP, { waitUntil: 'load' });
  await page.waitForTimeout(2500);
  await page.keyboard.press('Alt+3');
  await page.getByTestId('ai-chat-widget').waitFor({ state: 'visible', timeout: 15000 });
  await page.waitForTimeout(600);
  const key = `${vp}-${tags.length}`;
  out[key] = await page.evaluate((tagList) => {
    const w = document.querySelector('[data-testid="ai-chat-widget"]');
    const title = w.querySelector('span.ant-typography');
    const header = title.parentElement;
    const row = [...header.children].filter((el) => el !== title && el.tagName === 'DIV').pop();
    const proto = document.querySelector('.ant-tag');
    row.innerHTML = '';
    for (const t of tagList) {
      const el = proto.cloneNode(true);
      el.className = proto.className.replace(/ant-tag-(default|success|processing|warning|error)/g, `ant-tag-${t.c}`);
      el.textContent = t.t;
      el.style.cssText = 'margin:0;font-size:var(--font-size-small,12px);';
      row.appendChild(el);
    }
    const r = (el) => { const b = el.getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height), right: Math.round(b.right), bottom: Math.round(b.bottom) }; };
    const cs = getComputedStyle(header);
    return {
      header: { ...r(header), paddingLeft: cs.paddingLeft, paddingRight: cs.paddingRight, justifyContent: cs.justifyContent, flexWrap: cs.flexWrap },
      title: { ...r(title), flex: getComputedStyle(title).flex, text: title.textContent.trim() },
      row: { ...r(row), flexShrink: getComputedStyle(row).flexShrink, marginLeft: getComputedStyle(row).marginLeft, justifyContent: getComputedStyle(row).justifyContent },
      tags: [...row.children].map((el) => ({ text: el.textContent, ...r(el) })),
    };
  }, tags.map((x) => ({ c: x.c, t: x.t })));
  await page.close();
}
console.log(JSON.stringify(out, null, 2));
await browser.close();
server.close();
