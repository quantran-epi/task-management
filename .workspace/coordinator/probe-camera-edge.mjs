// Does the camera bar (and the F button at its right end) sit inside the stage?
// The bar is positioned with a hard-coded `right: 312px` while the side rail is 320px + 1px border.
import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
const DIST = process.argv[process.argv.indexOf('--dist') + 1];
const OUT = process.argv[process.argv.indexOf('--out') + 1];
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
  for (const w of [1280, 1440, 1680, 900]) {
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
    out[w] = { ...out[w], ...(await page.evaluate(() => {
      const stage = document.querySelector('.ai-office-game__stage');
      const side = document.querySelector('.ai-office-game__side');
      const cam = document.querySelector('.ai-office-game__camera');
      const mini = document.querySelector('.ai-office-game__minimap');
      if (!stage || !cam) return { error: 'missing' };
      const s = stage.getBoundingClientRect();
      const c = cam.getBoundingClientRect();
      const sd = side?.getBoundingClientRect();
      const buttons = [...cam.querySelectorAll('button')].map((b) => {
        const r = b.getBoundingClientRect();
        const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
        const top = document.elementFromPoint(cx, cy);
        return { label: (b.textContent || '').trim().slice(0, 3), pastStage: Math.round((r.right - s.right) * 10) / 10, clickable: !!top && (top === b || b.contains(top)) };
      });
      return {
        stageLeft: Math.round(s.left), stageRight: Math.round(s.right), sideLeft: sd ? Math.round(sd.left) : null,
        camLeft: Math.round(c.left), camPastStageLeft: Math.round((s.left - c.left) * 10) / 10,
        camWidth: Math.round(c.width), stageWidth: Math.round(s.width),
        camRight: Math.round(c.right), camPastStage: Math.round((c.right - s.right) * 10) / 10,
        camPastSide: sd ? Math.round((c.right - sd.left) * 10) / 10 : null,
        miniPastStage: mini ? Math.round((mini.getBoundingClientRect().right - s.right) * 10) / 10 : null,
        buttons,
        blocked: buttons.filter((b) => !b.clickable).map((b) => b.label),
      };
    })) };
    await page.screenshot({ path: path.join(OUT, `w${w}.png`) });
    await ctx.close();
  }
} finally { await browser.close(); server.close(); }
fs.writeFileSync(path.join(OUT, 'camera-edge.json'), JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
