// Toast thật-markup ở 1280/1440/1680/900/560/375: rect, overlap ray, trong stage, ảnh chụp vùng stage.
import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
const DIST = process.argv[2]; const OUT = process.argv[3]; const TAG = process.argv[4] || 't';
fs.mkdirSync(OUT, { recursive: true });
const BASE = '/task-management/';
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const server = http.createServer((req, res) => { let rel = decodeURIComponent(req.url.split('?')[0]); if (!rel.startsWith(BASE)) return res.writeHead(404).end('x'); rel = rel.slice(BASE.length) || 'index.html'; if (rel.endsWith('/')) rel += 'index.html'; fs.readFile(path.join(DIST, rel), (err, buf) => { if (err) return res.writeHead(404).end('x'); res.writeHead(200, { 'content-type': MIME[path.extname(rel)] ?? 'application/octet-stream' }).end(buf); }); });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const APP = `http://127.0.0.1:${server.address().port}${BASE}`;
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const out = {};
const seed = (page) => page.evaluate(async () => {
  const o = indexedDB.open('PersonalTaskPlannerDB'); const db = await new Promise((res, rej) => { o.onerror = () => rej(o.error); o.onsuccess = () => res(o.result); });
  const now = new Date().toISOString();
  const stores = ['aiTeams', 'aiLeads', 'aiEmployees'].filter((s) => db.objectStoreNames.contains(s));
  const tx = db.transaction(stores, 'readwrite');
  tx.objectStore('aiTeams').put({ id: 'team-1', name: 'Nhóm một', leadId: 'lead-1', budgetTokens: 100000, createdAt: now, updatedAt: now });
  tx.objectStore('aiLeads').put({ id: 'lead-1', name: 'Lan', role: 'Lead', createdAt: now, updatedAt: now });
  if (db.objectStoreNames.contains('aiEmployees')) tx.objectStore('aiEmployees').put({ id: 'emp-1', name: 'Minh', role: 'Dev', leadId: 'lead-1', createdAt: now, updatedAt: now });
  await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); }); db.close();
});
try {
  for (const [w, h] of [[1280, 900], [1440, 900], [1680, 900], [900, 800], [560, 800], [375, 812]]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, reducedMotion: 'reduce' });
    const page = await ctx.newPage(); const errs = []; page.on('pageerror', (e) => errs.push(e.message));
    await page.goto(APP, { waitUntil: 'load' });
    await page.waitForFunction(async () => { const o = indexedDB.open('PersonalTaskPlannerDB'); const d = await new Promise((res, rej) => { o.onerror = () => rej(o.error); o.onsuccess = () => res(o.result); }); const n = [...d.objectStoreNames]; d.close(); return n.includes('aiTeams'); }, null, { timeout: 30000 });
    await page.waitForTimeout(900); await seed(page); await page.reload({ waitUntil: 'load' }); await page.waitForTimeout(2400);
    await page.evaluate(() => { [...document.querySelectorAll('button,[role="button"]')].find((b) => /AI Staff|Nhân sự AI/i.test(b.getAttribute('aria-label') || b.getAttribute('title') || ''))?.click(); });
    await page.waitForTimeout(1200);
    await page.evaluate(() => { [...document.querySelectorAll('button,[role="button"]')].find((b) => /Mở AI Office 3D/i.test(b.getAttribute('aria-label') || ''))?.click(); });
    await page.waitForTimeout(3000);
    const r = await page.evaluate(() => {
      const host = document.querySelector('.ai-office-game__toasts');
      if (!host) return { error: 'no host' };
      host.innerHTML = '';
      const text = 'Đã giao T-002 cho Minh — hoá đơn tháng 12';
      const mk = (kind, t) => { const s = document.createElement('span'); s.className = 'ai-office-game__toast ' + kind; s.textContent = t; host.appendChild(s); return s; };
      const t1 = mk('success', 'Xong T-001 · emp-1');
      const t2 = mk('queue', text);
      const stage = document.querySelector('.ai-office-game__stage').getBoundingClientRect();
      const side = document.querySelector('.ai-office-game__side')?.getBoundingClientRect();
      const rr = (el) => { const b = el.getBoundingClientRect(); return { left: Math.round(b.left), right: Math.round(b.right), top: Math.round(b.top), bottom: Math.round(b.bottom), w: Math.round(b.width), h: Math.round(b.height) }; };
      return { host: rr(host), hostRight: getComputedStyle(host).right,
        stage: { left: Math.round(stage.left), right: Math.round(stage.right), top: Math.round(stage.top), bottom: Math.round(stage.bottom), w: Math.round(stage.width), h: Math.round(stage.height) },
        rail: side ? { left: Math.round(side.left), right: Math.round(side.right), top: Math.round(side.top), bottom: Math.round(side.bottom) } : null,
        items: [t1, t2].map((el) => ({ text: el.textContent, rect: rr(el), opacity: getComputedStyle(el).opacity, fontSize: getComputedStyle(el).fontSize })) };
    });
    // wait a frame so any animation is settled (reduced motion also kills it)
    await page.waitForTimeout(400);
    const after = await page.evaluate(() => {
      const stage = document.querySelector('.ai-office-game__stage').getBoundingClientRect();
      const side = document.querySelector('.ai-office-game__side')?.getBoundingClientRect();
      const items = [...document.querySelectorAll('.ai-office-game__toast')].map((el) => {
        const b = el.getBoundingClientRect();
        const pts = [[0.1, 0.5], [0.5, 0.5], [0.9, 0.5]].map(([fx, fy]) => { const x = b.left + b.width * fx, y = b.top + b.height * fy; const t = document.elementFromPoint(x, y); return Boolean(t && (t === el || el.contains(t))); });
        return { text: el.textContent, right: Math.round(b.right), left: Math.round(b.left), opacity: getComputedStyle(el).opacity,
          overlapRail: side ? Math.round(Math.max(0, Math.min(b.right, side.right) - Math.max(b.left, side.left))) : 0,
          inStage: b.left >= stage.left - 1 && b.right <= stage.right + 1 && b.top >= stage.top - 1 && b.bottom <= stage.bottom + 1,
          gapRail: side && side.left > stage.right ? Math.round(side.left - b.right) : null, pts };
      });
      const clip = { x: Math.round(stage.x), y: Math.round(stage.y), width: Math.round(Math.min(stage.width, 600)), height: Math.round(Math.min(stage.height, 200)) };
      return { items, clip };
    });
    out[w] = { ...r, after: after.items, errors: errs };
    await page.screenshot({ path: path.join(OUT, `t-${TAG}-toast-${w}.png`), clip: after.clip });
    await ctx.close();
  }
} finally { await browser.close(); server.close(); }
fs.writeFileSync(path.join(OUT, `t-${TAG}.json`), JSON.stringify(out, null, 2));
for (const [w, v] of Object.entries(out)) {
  console.log('==', w, 'hostRight', v.hostRight, 'stage', JSON.stringify(v.stage), 'rail', JSON.stringify(v.rail));
  for (const it of v.after || []) console.log('   ', JSON.stringify(it));
}
