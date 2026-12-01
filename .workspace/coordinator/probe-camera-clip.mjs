// Independent check: does the 💬 Chat control (and its unread badge) sit INSIDE the clipped stage?
// The camera row overflows the stage at narrow widths (pre-existing P3-L2); moving the chat button
// earlier in the row is only a fix if the button is actually reachable at 1280.
import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const argv = process.argv.slice(2);
const arg = (n, d) => { const i = argv.indexOf(`--${n}`); return i >= 0 && argv[i + 1] ? argv[i + 1] : d; };
const DIST = arg('dist'); const OUT = arg('out');
if (!DIST || !OUT) { console.error('usage: probe-camera-clip.mjs --dist <dir> --out <dir>'); process.exit(2); }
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
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const report = {};

try {
  for (const w of [1280, 900, 375]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: w === 375 ? 812 : 900 } });
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    await page.goto(APP, { waitUntil: 'load' });
    await page.waitForTimeout(3000);
    await page.evaluate(async () => {
      const open = indexedDB.open('PersonalTaskPlannerDB');
      const db = await new Promise((res, rej) => { open.onerror = () => rej(open.error); open.onsuccess = () => res(open.result); });
      const now = new Date().toISOString();
      const tx = db.transaction(['aiTeams', 'aiLeads', 'chatThreads', 'chatMessages'], 'readwrite');
      tx.objectStore('aiTeams').put({ id: 'team-1', name: 'Nhóm một', leadId: 'lead-1', budgetTokens: 100000, createdAt: now, updatedAt: now });
      tx.objectStore('aiLeads').put({ id: 'lead-1', name: 'Lan', role: 'Lead', createdAt: now, updatedAt: now });
      tx.objectStore('chatThreads').put({ id: 'thr-game-1', scopeKey: 'game:team-1', scopeType: 'game', entityId: 'team-1', title: 'AI Office', createdAt: now, updatedAt: now });
      for (const m of [
        { id: 'g2', role: 'assistant', content: 'Báo cáo tuần đã xong.', agentId: 'lead-1' },
        { id: 'g3', role: 'assistant', content: 'Hoá đơn cần duyệt.', agentId: 'lead-1' },
      ]) tx.objectStore('chatMessages').put({ ...m, threadId: 'thr-game-1', createdAt: now, updatedAt: now });
      await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
    });
    await page.reload({ waitUntil: 'load' });
    await page.waitForTimeout(2600);
    await page.evaluate(() => {
      [...document.querySelectorAll('button, [role="button"]')]
        .find((b) => /AI Staff|Nhân sự AI/i.test(b.getAttribute('aria-label') || b.getAttribute('title') || ''))?.click();
    });
    await page.waitForTimeout(1200);
    await page.evaluate(() => {
      [...document.querySelectorAll('button, [role="button"]')]
        .find((b) => /Mở AI Office 3D/i.test(b.getAttribute('aria-label') || ''))?.click();
    });
    await page.waitForTimeout(3000);

    report[w] = await page.evaluate(() => {
      const stage = document.querySelector('.ai-office-game__stage');
      if (!stage) return { error: 'no stage' };
      const sr = stage.getBoundingClientRect();
      const row = document.querySelector('.ai-office-game__camera');
      const controls = [...(row?.querySelectorAll('button') ?? [])].map((b) => {
        const r = b.getBoundingClientRect();
        // Centre-point hit test: is the element the topmost thing at its own middle?
        const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
        const top = document.elementFromPoint(cx, cy);
        return {
          label: (b.textContent || '').trim().slice(0, 12),
          insideStageX: r.left >= sr.left - 0.5 && r.right <= sr.right + 0.5,
          insideStageY: r.top >= sr.top - 0.5 && r.bottom <= sr.bottom + 0.5,
          hitTestable: !!top && (top === b || b.contains(top)),
        };
      });
      const badge = document.querySelector('.ai-office-game__chat-open')?.closest('.ant-badge')?.querySelector('.ant-badge-count');
      const chatBtn = document.querySelector('.ai-office-game__chat-open');
      const cr = chatBtn?.getBoundingClientRect();
      const bdr = badge?.getBoundingClientRect();
      return {
        stage: { left: Math.round(sr.left), right: Math.round(sr.right), top: Math.round(sr.top), bottom: Math.round(sr.bottom) },
        controls,
        chat: cr ? { left: Math.round(cr.left), right: Math.round(cr.right), top: Math.round(cr.top), bottom: Math.round(cr.bottom) } : null,
        badge: bdr ? { left: Math.round(bdr.left), right: Math.round(bdr.right), top: Math.round(bdr.top), bottom: Math.round(bdr.bottom) } : null,
        badgeInsideStage: bdr ? bdr.left >= sr.left - 0.5 && bdr.right <= sr.right + 0.5 && bdr.top >= sr.top - 0.5 && bdr.bottom <= sr.bottom + 0.5 : null,
        chatInsideStage: cr ? cr.left >= sr.left - 0.5 && cr.right <= sr.right + 0.5 && cr.top >= sr.top - 0.5 && cr.bottom <= sr.bottom + 0.5 : null,
      };
    });
    report[w].errors = errs;
    await page.screenshot({ path: path.join(OUT, `camera-${w}.png`) });
    await ctx.close();
  }
} finally {
  await browser.close();
  server.close();
}
fs.writeFileSync(path.join(OUT, 'camera-clip-report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
