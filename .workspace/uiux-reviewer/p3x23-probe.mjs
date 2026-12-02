// Đo thật toast bằng trigger thật: window.__aiOfficeGame.finish? -> nếu không có, dùng MutationObserver
// + chờ toast từ run hoàn tất (chạy xong assignment). Đồng thời đo contrast chữ toast.
import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
const DIST = process.argv[2]; const OUT = process.argv[3]; const TAG = process.argv[4] || 'r';
fs.mkdirSync(OUT, { recursive: true });
const BASE = '/task-management/';
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const server = http.createServer((req, res) => { let rel = decodeURIComponent(req.url.split('?')[0]); if (!rel.startsWith(BASE)) return res.writeHead(404).end('x'); rel = rel.slice(BASE.length) || 'index.html'; if (rel.endsWith('/')) rel += 'index.html'; fs.readFile(path.join(DIST, rel), (err, buf) => { if (err) return res.writeHead(404).end('x'); res.writeHead(200, { 'content-type': MIME[path.extname(rel)] ?? 'application/octet-stream' }).end(buf); }); });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const APP = `http://127.0.0.1:${server.address().port}${BASE}`;
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const out = {};
try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage(); const errs = []; page.on('pageerror', (e) => errs.push(e.message));
  await page.goto(APP, { waitUntil: 'load' });
  await page.waitForFunction(async () => { const o = indexedDB.open('PersonalTaskPlannerDB'); const d = await new Promise((res, rej) => { o.onerror = () => rej(o.error); o.onsuccess = () => res(o.result); }); const n = [...d.objectStoreNames]; d.close(); return n.includes('aiTeams'); }, null, { timeout: 30000 });
  await page.waitForTimeout(900);
  await page.evaluate(async () => {
    const o = indexedDB.open('PersonalTaskPlannerDB'); const db = await new Promise((res, rej) => { o.onerror = () => rej(o.error); o.onsuccess = () => res(o.result); });
    const now = new Date().toISOString();
    const stores = ['aiTeams', 'aiLeads', 'aiEmployees'].filter((s) => db.objectStoreNames.contains(s));
    const tx = db.transaction(stores, 'readwrite');
    tx.objectStore('aiTeams').put({ id: 'team-1', name: 'Nhóm một', leadId: 'lead-1', budgetTokens: 100000, createdAt: now, updatedAt: now });
    tx.objectStore('aiLeads').put({ id: 'lead-1', name: 'Lan', role: 'Lead', createdAt: now, updatedAt: now });
    if (db.objectStoreNames.contains('aiEmployees')) tx.objectStore('aiEmployees').put({ id: 'emp-1', name: 'Minh', role: 'Dev', leadId: 'lead-1', createdAt: now, updatedAt: now });
    await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); }); db.close();
  });
  await page.reload({ waitUntil: 'load' }); await page.waitForTimeout(2400);
  await page.evaluate(() => { [...document.querySelectorAll('button,[role="button"]')].find((b) => /AI Staff|Nhân sự AI/i.test(b.getAttribute('aria-label') || b.getAttribute('title') || ''))?.click(); });
  await page.waitForTimeout(1200);
  await page.evaluate(() => { [...document.querySelectorAll('button,[role="button"]')].find((b) => /Mở AI Office 3D/i.test(b.getAttribute('aria-label') || ''))?.click(); });
  await page.waitForTimeout(3000);
  out.api = await page.evaluate(() => ({ keys: Object.keys(window.__aiOfficeGame || {}), type: typeof window.__aiOfficeGame }));
  // Chờ toast thật xuất hiện tối đa 25s (run có thể hoàn tất).
  const seen = await page.evaluate(async () => {
    const host = document.querySelector('.ai-office-game__toasts');
    if (!host) return { error: 'no host' };
    const t0 = performance.now();
    while (performance.now() - t0 < 25000) {
      const span = host.querySelector('.ai-office-game__toast');
      if (span) {
        const b = span.getBoundingClientRect();
        const side = document.querySelector('.ai-office-game__side').getBoundingClientRect();
        const stage = document.querySelector('.ai-office-game__stage').getBoundingClientRect();
        const cs = getComputedStyle(span);
        return { found: true, text: span.textContent, cls: span.className, fontSize: cs.fontSize,
          rect: { left: Math.round(b.left), right: Math.round(b.right), top: Math.round(b.top), bottom: Math.round(b.bottom) },
          bg: cs.backgroundColor, fg: cs.color, opacity: cs.opacity,
          gapToRail: Math.round(side.left - b.right), overlapRail: Math.round(Math.max(0, Math.min(b.right, side.right) - Math.max(b.left, side.left))),
          insideStage: b.left >= stage.left && b.right <= stage.right && b.top >= stage.top && b.bottom <= stage.bottom };
      }
      await new Promise((r) => setTimeout(r, 200));
    }
    return { found: false };
  });
  out.realToast = seen;
  await page.screenshot({ path: path.join(OUT, `y-${TAG}-real-toast.png`) });
  out.errs = errs;
  await ctx.close();
} finally { await browser.close(); server.close(); }
fs.writeFileSync(path.join(OUT, `y-${TAG}.json`), JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
