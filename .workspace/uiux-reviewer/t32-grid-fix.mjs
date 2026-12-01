// Test the proposed responsive grid fix at 375px by injecting it live.
import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
const DIST = process.argv[2], OUT = process.argv[3];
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
const b = await chromium.launch({ channel: 'chrome', headless: true });
const page = await (await b.newContext({ viewport: { width: 375, height: 812 } })).newPage();
await page.goto(APP, { waitUntil: 'load' }); await page.waitForTimeout(3000);
await page.evaluate(async () => {
  const open = indexedDB.open('PersonalTaskPlannerDB');
  const db = await new Promise((res, rej) => { open.onerror = () => rej(open.error); open.onsuccess = () => res(open.result); });
  const now = new Date().toISOString();
  const tx = db.transaction(['aiTeams','aiLeads','chatThreads'], 'readwrite');
  tx.objectStore('aiTeams').put({ id:'team-1', name:'Nhóm một', leadId:'lead-1', budgetTokens:100000, createdAt:now, updatedAt:now });
  tx.objectStore('aiLeads').put({ id:'lead-1', name:'Lan', role:'Lead', createdAt:now, updatedAt:now });
  tx.objectStore('chatThreads').put({ id:'thr-game-1', scopeKey:'game:team-1', scopeType:'game', entityId:'team-1', title:'AI Office', createdAt:now, updatedAt:now });
  await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
});
await page.reload({ waitUntil: 'load' }); await page.waitForTimeout(2400);
await page.evaluate(() => { [...document.querySelectorAll('button,[role="button"]')].find(x=>/AI Staff|Nhân sự AI/i.test(x.getAttribute('aria-label')||x.getAttribute('title')||''))?.click(); });
await page.waitForTimeout(1300);
await page.evaluate(() => { [...document.querySelectorAll('button,[role="button"]')].find(x=>/Mở AI Office 3D/i.test(x.getAttribute('aria-label')||''))?.click(); });
await page.waitForTimeout(3000);
await page.evaluate(() => { document.querySelector('.ai-office-game__tag')?.dispatchEvent(new MouseEvent('click',{bubbles:true})); });
await page.waitForTimeout(1600);

const read = () => page.evaluate(() => {
  const head = document.querySelector('.ai-office-game__chat-head');
  const cs = getComputedStyle(head);
  const t = head.querySelector('.ai-office-game__chat-title')?.getBoundingClientRect();
  return { cols: cs.gridTemplateColumns, headWidth: Math.round(head.getBoundingClientRect().width), titleW: t?Math.round(t.width*100)/100:null };
});
const before = await read();
await page.evaluate(() => {
  const head = document.querySelector('.ai-office-game__chat-head');
  head.style.gridTemplateColumns = 'auto auto minmax(80px, 1fr) auto';
  head.style.gridTemplateAreas = '"close avatar name switch"';
});
await page.waitForTimeout(300);
const after = await read();

// How much room does the header actually have, and what does the modal allow?
const box = await page.evaluate(() => {
  const modal = document.querySelector('.ai-office-game__chat-modal');
  const head = document.querySelector('.ai-office-game__chat-head');
  const game = document.querySelector('.ai-office-game');
  const m = modal.getBoundingClientRect(), h = head.getBoundingClientRect(), g = game?.getBoundingClientRect();
  return {
    modal: { x: Math.round(m.x), w: Math.round(m.width) },
    head: { x: Math.round(h.x), w: Math.round(h.width) },
    game: g ? { x: Math.round(g.x), w: Math.round(g.width), h: Math.round(g.height) } : null,
    childWidths: [...head.children].map((el) => ({ cls: el.className.split(' ')[0], w: Math.round(el.getBoundingClientRect().width), display: getComputedStyle(el).display })),
  };
});
await page.screenshot({ path: path.join(OUT, 't32-375-fixed.png') });
console.log(JSON.stringify({ before, after, box }, null, 2));
await b.close(); server.close();
