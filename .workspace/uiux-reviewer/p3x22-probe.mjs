// Toast verify: chèn toast thật vào host §.ai-office-game__toasts (cùng markup/class component render),
// đo rect, overlap với ray, elementFromPoint, và chụp ảnh 1280/1440/1680 light+dark.
// Kèm đo trước (giả lập right:130px) để tái hiện số 191px của coordinator.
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
const openGame = async (page) => {
  await page.evaluate(() => { [...document.querySelectorAll('button,[role="button"]')].find((b) => /AI Staff|Nhân sự AI/i.test(b.getAttribute('aria-label') || b.getAttribute('title') || ''))?.click(); });
  await page.waitForTimeout(1200);
  await page.evaluate(() => { [...document.querySelectorAll('button,[role="button"]')].find((b) => /Mở AI Office 3D/i.test(b.getAttribute('aria-label') || ''))?.click(); });
  await page.waitForTimeout(3000);
};
const probeToast = (page) => page.evaluate(() => {
  const host = document.querySelector('.ai-office-game__toasts');
  const stage = document.querySelector('.ai-office-game__stage')?.getBoundingClientRect();
  const side = document.querySelector('.ai-office-game__side')?.getBoundingClientRect();
  if (!host) return { error: 'no toast host' };
  // Use the exact markup the component renders.
  host.innerHTML = '';
  const mk = (kind, text) => { const s = document.createElement('span'); s.className = 'ai-office-game__toast ' + kind; s.textContent = text; s.style.pointerEvents = 'auto'; host.appendChild(s); return s; };
  const t1 = mk('success', 'Xong T-001 · emp-1');
  const t2 = mk('queue', 'Đã giao T-002 cho Minh');
  const rect = (el) => { const b = el.getBoundingClientRect(); return { left: Math.round(b.left), right: Math.round(b.right), top: Math.round(b.top), bottom: Math.round(b.bottom), w: Math.round(b.width), h: Math.round(b.height) }; };
  const items = [t1, t2].map((el) => {
    const r = rect(el);
    const cs = getComputedStyle(el);
    // Sample a few points; count how many land on the rail instead of the toast.
    const pts = [[0.2, 0.5], [0.5, 0.5], [0.8, 0.5], [0.95, 0.5]].map(([fx, fy]) => {
      const x = r.left + r.w * fx, y = r.top + r.h * fy;
      const top = document.elementFromPoint(x, y);
      return { x: Math.round(x), onToast: Boolean(top && (top === el || el.contains(top))), topCls: (top?.className?.toString?.() || top?.tagName || '').slice(0, 30) };
    });
    return { text: el.textContent, rect: r, fontSize: cs.fontSize, visibility: cs.visibility, opacity: cs.opacity,
      vsRail: side ? { overlapX: Math.round(Math.max(0, Math.min(r.right, Math.round(side.right)) - Math.max(r.left, Math.round(side.left)))) } : null,
      vsStage: stage ? { outLeft: Math.round(Math.max(0, stage.left - r.left)), outRight: Math.round(Math.max(0, r.right - stage.right)), outTop: Math.round(Math.max(0, stage.top - r.top)), outBottom: Math.round(Math.max(0, r.bottom - stage.bottom)) } : null,
      points: pts, hiddenUnderRail: pts.some((p) => !p.onToast) };
  });
  const hs = rect(host);
  const cs = getComputedStyle(host);
  return { host: { ...hs, right: cs.right, zIndex: cs.zIndex }, stage: stage ? { left: Math.round(stage.left), right: Math.round(stage.right), top: Math.round(stage.top), bottom: Math.round(stage.bottom) } : null,
    rail: side ? { left: Math.round(side.left), right: Math.round(side.right), zIndex: getComputedStyle(document.querySelector('.ai-office-game__side')).zIndex } : null,
    gapToRail: side ? Math.round(side.left - Math.max(...[t1, t2].map((el) => el.getBoundingClientRect().right))) : null,
    items };
});
// Reproduce the old `right:130px` for a before/after number.
const withOldRight = (page) => page.evaluate(() => {
  const host = document.querySelector('.ai-office-game__toasts');
  const side = document.querySelector('.ai-office-game__side')?.getBoundingClientRect();
  host.style.right = '130px';
  const items = [...host.querySelectorAll('.ai-office-game__toast')];
  items.forEach((el) => { el.style.pointerEvents = 'auto'; });
  const out = items.map((el) => { const b = el.getBoundingClientRect(); return { left: Math.round(b.left), right: Math.round(b.right),
    overlapRail: side ? Math.round(Math.max(0, Math.min(Math.round(b.right), Math.round(side.right)) - Math.max(Math.round(b.left), Math.round(side.left)))) : null,
    onToast: (() => { const x = b.left + b.width / 2, y = b.top + b.height / 2; const t = document.elementFromPoint(x, y); return Boolean(t && (t === el || el.contains(t))); })() }; });
  host.style.right = '';
  return out;
});
const out = {};
try {
  for (const theme of ['light', 'dark']) {
    for (const w of [1280, 1440, 1680]) {
      const ctx = await browser.newContext({ viewport: { width: w, height: 900 }, deviceScaleFactor: 2 });
      const page = await ctx.newPage(); const errs = []; page.on('pageerror', (e) => errs.push(e.message));
      await page.addInitScript((t) => { try { localStorage.setItem('taskmate_theme', t); } catch {} }, theme);
      await page.goto(APP, { waitUntil: 'load' });
      await page.waitForFunction(async () => { const o = indexedDB.open('PersonalTaskPlannerDB'); const d = await new Promise((res, rej) => { o.onerror = () => rej(o.error); o.onsuccess = () => res(o.result); }); const n = [...d.objectStoreNames]; d.close(); return n.includes('aiTeams'); }, null, { timeout: 30000 });
      await page.waitForTimeout(900); await seed(page); await page.reload({ waitUntil: 'load' }); await page.waitForTimeout(2400);
      await openGame(page);
      out[`${w}_${theme}`] = { ...(await probeToast(page)), oldRight: await withOldRight(page), errors: errs };
      const sh = await page.evaluate(() => { const s = document.querySelector('.ai-office-game__stage').getBoundingClientRect(); return { x: Math.round(s.x), y: Math.round(s.y), width: Math.round(s.width), height: 120 }; });
      await page.screenshot({ path: path.join(OUT, `t-${TAG}-toast-${w}-${theme}.png`), clip: sh });
      await ctx.close();
    }
  }
} finally { await browser.close(); server.close(); }
fs.writeFileSync(path.join(OUT, `t-${TAG}.json`), JSON.stringify(out, null, 2));
for (const [k, v] of Object.entries(out)) {
  if (v.error) { console.log(k, 'ERROR', v.error); continue; }
  console.log(k, 'hostRight', v.host.right, 'z', v.host.zIndex, 'gapToRail', v.gapToRail, 'rail', JSON.stringify(v.rail));
  for (const it of v.items) console.log('   ', JSON.stringify({ text: it.text, rect: it.rect, overlapRail: it.vsRail?.overlapX, outStage: it.vsStage, hidden: it.hiddenUnderRail, pts: it.points.map((p) => p.onToast) }));
  console.log('   oldRight130', JSON.stringify(v.oldRight));
}
