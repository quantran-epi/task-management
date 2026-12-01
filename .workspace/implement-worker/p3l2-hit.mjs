import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
const DIST = process.argv[2];
const BASE = '/task-management/';
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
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
for (const width of [375, 420, 480, 520, 600, 700]) {
  const ctx = await browser.newContext({ viewport: { width, height: 780 } });
  const page = await ctx.newPage();
  await page.goto(APP, { waitUntil: 'load' });
  await page.waitForTimeout(2800);
  await page.evaluate(async () => {
    const open = indexedDB.open('PersonalTaskPlannerDB');
    const db = await new Promise((res, rej) => { open.onerror = () => rej(open.error); open.onsuccess = () => res(open.result); });
    const now = new Date().toISOString();
    const tx = db.transaction(['aiTeams', 'aiLeads', 'chatThreads'], 'readwrite');
    tx.objectStore('aiTeams').put({ id: 'team-1', name: 'N', leadId: 'lead-1', budgetTokens: 100000, createdAt: now, updatedAt: now });
    tx.objectStore('aiLeads').put({ id: 'lead-1', name: 'Lan', role: 'Lead', createdAt: now, updatedAt: now });
    tx.objectStore('chatThreads').put({ id: 'thr-game-1', scopeKey: 'game:team-1', scopeType: 'game', entityId: 'team-1', title: 'g', createdAt: now, updatedAt: now });
    await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
  });
  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(2400);
  await page.evaluate(() => { [...document.querySelectorAll('button')].find((b) => /AI Staff|Nhân sự AI/i.test(b.getAttribute('aria-label') || b.title || ''))?.click(); });
  await page.waitForTimeout(1100);
  await page.evaluate(() => { [...document.querySelectorAll('button')].find((b) => /Mở AI Office 3D/i.test(b.getAttribute('aria-label') || ''))?.click(); });
  await page.waitForTimeout(2600);
  const r = await page.evaluate(() => {
    const bar = document.querySelector('.ai-office-game__camera');
    const vis = (el) => {
      const cs = getComputedStyle(el);
      const rc = el.getBoundingClientRect();
      let hidden = false;
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
        const s = getComputedStyle(p);
        if (s.overflow !== 'visible' && (rc.bottom > p.getBoundingClientRect().bottom + 0.5 || rc.right > p.getBoundingClientRect().right + 0.5)) { hidden = true; break; }
      }
      const cx = rc.x + rc.width / 2, cy = rc.y + rc.height / 2;
      const hit = document.elementFromPoint(cx, cy);
      const desc = hit ? (hit.tagName + "." + String(hit.className || "").split(" ").slice(0,2).join(".")).slice(0,60) : null;
      return { hitDesc: desc, text: (el.textContent ?? '').trim().slice(0, 12), rect: [Math.round(rc.x), Math.round(rc.y), Math.round(rc.width), Math.round(rc.height)], clippedByAncestor: hidden, hittable: Boolean(hit && el.contains(hit)), opacity: cs.opacity, display: cs.display };
    };
    const panel = (sel) => { const el = document.querySelector(sel); if (!el) return null; const r = el.getBoundingClientRect(); return { sel, rect: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)], z: getComputedStyle(el).zIndex, pos: getComputedStyle(el).position }; };
    return { bar: vis(bar), children: [...bar.children].map(vis), panels: [".ai-office-game__side-chip", ".ai-office-game__side-list", ".ai-office-game__chat-open", ".ai-office-game__overlay", ".ai-office-game__hud", ".ai-office-game__stage"].map(panel) };
  });
  console.log(width, JSON.stringify(r));
  await ctx.close();
}
await browser.close(); server.close();
