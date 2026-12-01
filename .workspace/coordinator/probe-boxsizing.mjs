import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
const DIST = process.argv[2];
const BASE = '/task-management/';
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.woff2': 'font/woff2' };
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
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
await page.goto(`http://127.0.0.1:${server.address().port}${BASE}`, { waitUntil: 'load' });
await page.waitForTimeout(3000);
await page.evaluate(async () => {
  const open = indexedDB.open('PersonalTaskPlannerDB');
  const db = await new Promise((res, rej) => { open.onerror = () => rej(open.error); open.onsuccess = () => res(open.result); });
  const now = new Date().toISOString();
  const tx = db.transaction(['aiTeams', 'aiLeads'], 'readwrite');
  tx.objectStore('aiTeams').put({ id: 'team-1', name: 'N', leadId: 'lead-1', budgetTokens: 1, createdAt: now, updatedAt: now });
  tx.objectStore('aiLeads').put({ id: 'lead-1', name: 'Lan', role: 'Lead', createdAt: now, updatedAt: now });
  await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
});
await page.reload({ waitUntil: 'load' });
await page.waitForTimeout(2600);
await page.evaluate(() => { [...document.querySelectorAll('button,[role="button"]')].find((b) => /AI Staff|Nhân sự AI/i.test(b.getAttribute('aria-label') || b.getAttribute('title') || ''))?.click(); });
await page.waitForTimeout(1200);
await page.evaluate(() => { [...document.querySelectorAll('button,[role="button"]')].find((b) => /Mở AI Office 3D/i.test(b.getAttribute('aria-label') || ''))?.click(); });
await page.waitForTimeout(3000);
console.log(JSON.stringify(await page.evaluate(() => {
  const g = (s) => { const el = document.querySelector(s); if (!el) return null; const cs = getComputedStyle(el); return { boxSizing: cs.boxSizing, width: cs.width, borderLeft: cs.borderLeftWidth, offsetWidth: el.offsetWidth, rectWidth: el.getBoundingClientRect().width }; };
  return { html: g('html'), body: g('body'), root: g('#root'), side: g('.ai-office-game__side'), rootChild: (() => { const el = document.querySelector('#root > *'); if (!el) return null; return { tag: el.tagName, boxSizing: getComputedStyle(el).boxSizing }; })() };
}), null, 1));
await browser.close(); server.close();
