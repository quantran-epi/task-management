// R5-L1 probe: is the "live region" actually invisible? Count VISIBLE copies of the same
// status text between header tag, ai-turn-status-live, and the transcript bubble label.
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
const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
await page.goto(APP, { waitUntil: 'load' });
await page.waitForTimeout(2500);
for (let i = 0; i < 6; i++) {
  await page.waitForTimeout(i * 300);
  await page.keyboard.press('Alt+3');
  const w = page.getByTestId('ai-chat-widget');
  if ((await w.count()) === 0) continue;
  try { await w.waitFor({ state: 'visible', timeout: 6000 }); break; } catch {}
}
await page.waitForTimeout(600);

const out = await page.evaluate(() => {
  const w = document.querySelector('[data-testid="ai-chat-widget"]');
  // Force the live-region state so we can inspect it deterministically.
  const live = w.querySelector('[data-testid="ai-turn-status-live"]');
  const title = w.querySelector('span.ant-typography');
  const header = title.parentElement;
  const row = [...header.children].filter((el) => el !== title && el.tagName === 'DIV').pop();
  const proto = document.querySelector('.ant-tag');
  const tag = proto.cloneNode(true);
  tag.className = proto.className.replace(/ant-tag-\w+/g, 'ant-tag-default');
  tag.textContent = 'Đang trả lời…';
  tag.style.cssText = 'margin:0;font-size:var(--font-size-small,12px);';
  row.innerHTML = '';
  row.appendChild(tag);

  const describe = (el, label) => {
    if (!el) return { label, present: false };
    const cs = getComputedStyle(el);
    const b = el.getBoundingClientRect();
    const hiddenByClip = cs.clip === 'rect(0px, 0px, 0px, 0px)' || cs.clipPath !== 'none';
    const invisible =
      cs.display === 'none' ||
      cs.visibility === 'hidden' ||
      Number(cs.opacity) === 0 ||
      hiddenByClip ||
      (b.width <= 2 && b.height <= 2) ||
      cs.position === 'absolute' && b.width <= 2;
    return {
      label,
      present: true,
      text: el.textContent.trim().slice(0, 50),
      rect: { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) },
      visibleToUser: !invisible,
      clip: cs.clip,
      clipPath: cs.clipPath,
      position: cs.position,
      width: cs.width,
      height: cs.height,
      overflow: cs.overflow,
    };
  };
  return {
    headerTag: describe(tag, 'header tag'),
    liveRegion: describe(live, 'ai-turn-status-live'),
    bubbleLabels: [...w.querySelectorAll('*')]
      .filter((el) => el.children.length === 0 && /Đang trả lời|Chuẩn bị ngữ cảnh/.test(el.textContent || ''))
      .map((el) => describe(el, 'text node')),
  };
});
console.log(JSON.stringify(out, null, 2));
await browser.close();
server.close();
