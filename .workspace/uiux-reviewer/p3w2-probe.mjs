// Camera row exact rects vs stage at 900/1280 (horizontal clipping of the F button).
import { chromium } from 'playwright';
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const DIST = process.argv[2]; const OUT = process.argv[3];
fs.mkdirSync(OUT, { recursive: true });
const BASE = '/task-management/';
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const server = http.createServer((req, res) => { let rel = decodeURIComponent(req.url.split('?')[0]); if (!rel.startsWith(BASE)) return res.writeHead(404).end('x'); rel = rel.slice(BASE.length) || 'index.html'; if (rel.endsWith('/')) rel += 'index.html'; fs.readFile(path.join(DIST, rel), (err, buf) => { if (err) return res.writeHead(404).end('x'); res.writeHead(200, { 'content-type': MIME[path.extname(rel)] ?? 'application/octet-stream' }).end(buf); }); });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const APP = `http://127.0.0.1:${server.address().port}${BASE}`;
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const seed = (page) => page.evaluate(async () => {
  const open = indexedDB.open('PersonalTaskPlannerDB');
  const db = await new Promise((res, rej) => { open.onerror = () => rej(open.error); open.onsuccess = () => res(open.result); });
  const now = new Date().toISOString();
  const tx = db.transaction(['aiTeams', 'aiLeads', 'chatThreads'], 'readwrite');
  tx.objectStore('aiTeams').put({ id: 'team-1', name: 'Nhóm một', leadId: 'lead-1', budgetTokens: 100000, createdAt: now, updatedAt: now });
  tx.objectStore('aiLeads').put({ id: 'lead-1', name: 'Lan', role: 'Lead', createdAt: now, updatedAt: now });
  tx.objectStore('chatThreads').put({ id: 'thr-game-1', scopeKey: 'game:team-1', scopeType: 'game', entityId: 'team-1', title: 'AI Office', createdAt: now, updatedAt: now });
  await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
});
const out = {};
try {
  for (const [w, h] of [[1280, 900], [900, 700], [768, 800], [560, 760]]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h } });
    const page = await ctx.newPage();
    await page.goto(APP, { waitUntil: 'load' });
    await page.waitForFunction(async () => { const o = indexedDB.open('PersonalTaskPlannerDB'); const d = await new Promise((res, rej) => { o.onerror = () => rej(o.error); o.onsuccess = () => res(o.result); }); const n = [...d.objectStoreNames]; d.close(); return n.includes('chatTabs'); }, null, { timeout: 30000 });
    await page.waitForTimeout(900); await seed(page);
    await page.reload({ waitUntil: 'load' }); await page.waitForTimeout(2600);
    await page.evaluate(() => { [...document.querySelectorAll('button,[role="button"]')].find((b) => /AI Staff|Nhân sự AI/i.test(b.getAttribute('aria-label') || b.getAttribute('title') || ''))?.click(); });
    await page.waitForTimeout(1200);
    await page.evaluate(() => { [...document.querySelectorAll('button,[role="button"]')].find((b) => /Mở AI Office 3D/i.test(b.getAttribute('aria-label') || ''))?.click(); });
    await page.waitForTimeout(3000);
    out[w] = await page.evaluate(() => {
      const st = document.querySelector('.ai-office-game__stage').getBoundingClientRect();
      const row = document.querySelector('.ai-office-game__camera');
      const rr = row.getBoundingClientRect();
      const items = [...row.querySelectorAll('button, .ant-badge')].map((el) => {
        const b = el.getBoundingClientRect();
        return { t: (el.textContent ?? '').trim().slice(0, 10) || el.getAttribute('aria-label'), left: Math.round(b.left), right: Math.round(b.right), top: Math.round(b.top), bottom: Math.round(b.bottom),
          outL: Math.round(Math.max(0, st.left - b.left)), outR: Math.round(Math.max(0, b.right - st.right)), outT: Math.round(Math.max(0, st.top - b.top)), outB: Math.round(Math.max(0, b.bottom - st.bottom)) };
      });
      return { stage: { l: Math.round(st.left), r: Math.round(st.right), t: Math.round(st.top), b: Math.round(st.bottom) }, camera: { l: Math.round(rr.left), r: Math.round(rr.right), t: Math.round(rr.top), b: Math.round(rr.bottom), w: Math.round(rr.width), h: Math.round(rr.height), scrollW: row.scrollWidth, clientW: row.clientWidth, overflowX: row.scrollWidth - row.clientWidth },
        worstOutRight: Math.max(...items.map((i) => i.outR)), items };
    });
    await page.screenshot({ path: path.join(OUT, `x-camera-${w}.png`) });
    await ctx.close();
  }
} finally { await browser.close(); server.close(); }
fs.writeFileSync(path.join(OUT, 'x-report.json'), JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
