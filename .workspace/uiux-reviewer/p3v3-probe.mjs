// Confirm: clicking the game search input then pressing Escape (real user path, no focus() by script).
import { chromium } from 'playwright';
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const argv = process.argv.slice(2);
const arg = (n, d) => { const i = argv.indexOf(`--${n}`); return i >= 0 && argv[i + 1] ? argv[i + 1] : d; };
const DIST = arg('dist'); const OUT = arg('out');
fs.mkdirSync(OUT, { recursive: true });
const BASE = '/task-management/';
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const server = http.createServer((req, res) => {
  let rel = decodeURIComponent(req.url.split('?')[0]);
  if (!rel.startsWith(BASE)) return res.writeHead(404).end('x');
  rel = rel.slice(BASE.length) || 'index.html';
  if (rel.endsWith('/')) rel += 'index.html';
  fs.readFile(path.join(DIST, rel), (err, buf) => { if (err) return res.writeHead(404).end('x'); res.writeHead(200, { 'content-type': MIME[path.extname(rel)] ?? 'application/octet-stream' }).end(buf); });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const APP = `http://127.0.0.1:${server.address().port}${BASE}`;
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const report = {};
try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  await page.goto(APP, { waitUntil: 'load' });
  await page.waitForFunction(async () => {
    const open = indexedDB.open('PersonalTaskPlannerDB');
    const db = await new Promise((res, rej) => { open.onerror = () => rej(open.error); open.onsuccess = () => res(open.result); });
    const n = [...db.objectStoreNames]; db.close(); return n.includes('chatTabs');
  }, null, { timeout: 30000 });
  await page.evaluate(async () => {
    const open = indexedDB.open('PersonalTaskPlannerDB');
    const db = await new Promise((res, rej) => { open.onerror = () => rej(open.error); open.onsuccess = () => res(open.result); });
    const now = new Date().toISOString();
    const tx = db.transaction(['aiTeams', 'aiLeads', 'chatThreads', 'chatMessages'], 'readwrite');
    tx.objectStore('aiTeams').put({ id: 'team-1', name: 'Nhóm một', leadId: 'lead-1', budgetTokens: 100000, createdAt: now, updatedAt: now });
    tx.objectStore('aiLeads').put({ id: 'lead-1', name: 'Lan', role: 'Lead', createdAt: now, updatedAt: now });
    tx.objectStore('chatThreads').put({ id: 'thr-game-1', scopeKey: 'game:team-1', scopeType: 'game', entityId: 'team-1', title: 'AI Office', createdAt: now, updatedAt: now });
    for (const m of [{ id: 'g1', role: 'user', content: 'Báo cáo tuần của tôi' }, { id: 'g2', role: 'assistant', content: 'Báo cáo tuần đã xong.', agentId: 'lead-1' }]) tx.objectStore('chatMessages').put({ ...m, threadId: 'thr-game-1', createdAt: now, updatedAt: now });
    await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
  });
  await page.reload({ waitUntil: 'load' }); await page.waitForTimeout(2600);
  await page.evaluate(() => { [...document.querySelectorAll('button, [role="button"]')].find((b) => /AI Staff|Nhân sự AI/i.test(b.getAttribute('aria-label') || b.getAttribute('title') || ''))?.click(); });
  await page.waitForTimeout(1200);
  await page.evaluate(() => { [...document.querySelectorAll('button, [role="button"]')].find((b) => /Mở AI Office 3D/i.test(b.getAttribute('aria-label') || ''))?.click(); });
  await page.waitForTimeout(3000);
  await page.click('.ai-office-game__chat-open');
  await page.waitForTimeout(900);
  // Real user path: CLICK the input, type, press Escape (no scripted focus()).
  await page.click('[data-testid="transcript-search-bar"] input');
  await page.keyboard.type('báo cáo');
  await page.waitForTimeout(350);
  const before = await page.evaluate(() => ({
    modal: Boolean(document.querySelector('.ai-office-game__chat-modal')),
    value: document.querySelector('[data-testid="transcript-search-bar"] input')?.value,
    count: document.querySelector('[data-testid="transcript-search-count"]')?.textContent,
    focused: document.activeElement?.tagName,
  }));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  const after = await page.evaluate(() => ({
    modal: Boolean(document.querySelector('.ai-office-game__chat-modal')),
    value: document.querySelector('[data-testid="transcript-search-bar"] input')?.value ?? null,
    count: document.querySelector('[data-testid="transcript-search-count"]')?.textContent ?? null,
    tinted: document.querySelectorAll('.ai-office-game__chat-msg[style*="inset"]').length,
  }));
  report.escByUserClick = { before, after };
  // Second Escape (bar already empty) SHOULD close the modal.
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  report.escSecond = await page.evaluate(() => ({ modal: Boolean(document.querySelector('.ai-office-game__chat-modal')) }));
  report.errors = [];
  await ctx.close();
} finally { await browser.close(); server.close(); }
fs.writeFileSync(path.join(OUT, 'v3-report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
