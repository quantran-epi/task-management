// Do toasts sit on top of the side rail? `.ai-office-game__toasts { right: 130px }` is another
// hand-copied number from before the rail's width got a name (`--ai-office-side-w: 321px`).
// Measures the toast box against the rail box at several widths, plus elementFromPoint.
import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
const DIST = process.argv[process.argv.indexOf('--dist') + 1];
const OUT = process.argv[process.argv.indexOf('--out') + 1];
const WIDTHS = (process.env.WIDTHS ?? '1280,1440,1680').split(',').map(Number);
fs.mkdirSync(OUT, { recursive: true });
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
const APP = `http://127.0.0.1:${server.address().port}${BASE}`;
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const out = {};
try {
  for (const w of WIDTHS) {
    const ctx = await browser.newContext({ viewport: { width: w, height: 900 } });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => { (out[w] ??= {}).pageError = e.message; });
    await page.goto(APP, { waitUntil: 'load' });
    await page.waitForTimeout(3000);
    await page.evaluate(async () => {
      const open = indexedDB.open('PersonalTaskPlannerDB');
      const db = await new Promise((res, rej) => { open.onerror = () => rej(open.error); open.onsuccess = () => res(open.result); });
      const now = new Date().toISOString();
      const tx = db.transaction(['aiTeams', 'aiLeads'], 'readwrite');
      tx.objectStore('aiTeams').put({ id: 'team-1', name: 'Nhóm một', leadId: 'lead-1', budgetTokens: 100000, createdAt: now, updatedAt: now });
      tx.objectStore('aiLeads').put({ id: 'lead-1', name: 'Lan', role: 'Lead', createdAt: now, updatedAt: now });
      await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
    });
    await page.reload({ waitUntil: 'load' });
    await page.waitForTimeout(2600);
    await page.evaluate(() => { [...document.querySelectorAll('button,[role="button"]')].find((b) => /AI Staff|Nhân sự AI/i.test(b.getAttribute('aria-label') || b.getAttribute('title') || ''))?.click(); });
    await page.waitForTimeout(1200);
    await page.evaluate(() => { [...document.querySelectorAll('button,[role="button"]')].find((b) => /Mở AI Office 3D/i.test(b.getAttribute('aria-label') || ''))?.click(); });
    await page.waitForTimeout(3000);
    // Inject a toast through the same DOM shape the component renders, without touching app state.
    const box = await page.evaluate(() => {
      const host = document.querySelector('.ai-office-game__toasts');
      if (!host) return { error: 'toasts host missing' };
      const span = document.createElement('span');
      span.className = 'ai-office-game__toast success';
      span.textContent = 'Đã giao assignment cho Nguyễn Văn A';
      host.appendChild(span);
      const side = document.querySelector('.ai-office-game__side');
      const stage = document.querySelector('.ai-office-game__stage');
      const t = span.getBoundingClientRect();
      const s = side.getBoundingClientRect();
      const st = stage.getBoundingClientRect();
      const overlapX = Math.min(t.right, s.right) - Math.max(t.left, s.left);
      const overlapY = Math.min(t.bottom, s.bottom) - Math.max(t.top, s.top);
      const probe = document.elementFromPoint(t.left + 4, t.top + 4);
      const res = {
        toast: { left: Math.round(t.left), right: Math.round(t.right), top: Math.round(t.top), width: Math.round(t.width) },
        rail: { left: Math.round(s.left), right: Math.round(s.right), width: Math.round(s.width) },
        stageRight: Math.round(st.right),
        overlap: { x: Math.round(overlapX), y: Math.round(overlapY), covers: overlapX > 0 && overlapY > 0 },
        topLeftHit: probe ? `${probe.className || probe.tagName}#${probe.id}` : null,
        behindRail: probe ? !!probe.closest('.ai-office-game__side') : null,
      };
      span.remove();
      return res;
    });
    out[w] = { ...out[w], ...box };
    await ctx.close();
  }
} finally {
  await browser.close();
  server.close();
}
fs.writeFileSync(path.join(OUT, 'toast-rail.json'), JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
