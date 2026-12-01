import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
const DIST = process.argv[2];
const BASE = '/task-management/';
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png' };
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
for (const w of [900, 1280, 1440, 1680, 375, 480]) {
  const ctx = await browser.newContext({ viewport: { width: w, height: 900 } });
  const page = await ctx.newPage();
  await page.goto(APP, { waitUntil: 'load' });
  await page.waitForTimeout(2800);
  await page.evaluate(async () => {
    const open = indexedDB.open('PersonalTaskPlannerDB');
    const db = await new Promise((res, rej) => { open.onerror = () => rej(open.error); open.onsuccess = () => res.open ? res(open.result) : res(open.result); });
    const now = new Date().toISOString();
    const tx = db.transaction(['aiTeams', 'aiLeads'], 'readwrite');
    tx.objectStore('aiTeams').put({ id: 'team-1', name: 'N', leadId: 'lead-1', budgetTokens: 100000, createdAt: now, updatedAt: now });
    tx.objectStore('aiLeads').put({ id: 'lead-1', name: 'Lan', role: 'Lead', createdAt: now, updatedAt: now });
    await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
  });
  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(2400);
  await page.evaluate(() => { [...document.querySelectorAll('button,[role="button"]')].find((b) => /AI Staff|Nhân sự AI/i.test(b.getAttribute('aria-label') || b.getAttribute('title') || ''))?.click(); });
  await page.waitForTimeout(1100);
  await page.evaluate(() => { [...document.querySelectorAll('button,[role="button"]')].find((b) => /Mở AI Office 3D/i.test(b.getAttribute('aria-label') || ''))?.click(); });
  await page.waitForTimeout(2800);
  out[w] = await page.evaluate(() => {
    const cam = document.querySelector('.ai-office-game__camera');
    if (!cam) return { error: 'no camera' };
    const r = cam.getBoundingClientRect();
    const tops = new Set([...cam.children].filter((el) => el.getBoundingClientRect().width > 0).map((el) => Math.round(el.getBoundingClientRect().top)));
    return { camH: Math.round(r.height), camW: Math.round(r.width), rows: tops.size };
  });
  await ctx.close();
}
console.log(JSON.stringify(out));
await browser.close(); server.close();
