// Task 2 UI: chat modal Clear button + transcript restore flash.
import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const argv = process.argv.slice(2);
const arg = (n, d) => { const i = argv.indexOf(`--${n}`); return i >= 0 && argv[i + 1] ? argv[i + 1] : d; };
const DIST = arg('dist'); const OUT = arg('out');
if (!DIST || !OUT) { console.error('usage: r7-game.mjs --dist <dir> --out <dir>'); process.exit(2); }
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

async function seed(page, msgs) {
  await page.evaluate(async (messages) => {
    const open = indexedDB.open('PersonalTaskPlannerDB');
    const db = await new Promise((res, rej) => { open.onerror = () => rej(open.error); open.onsuccess = () => res(open.result); });
    const now = new Date().toISOString();
    const tx = db.transaction(['aiTeams', 'aiLeads', 'aiEmployees', 'chatThreads', 'chatMessages'], 'readwrite');
    tx.objectStore('aiTeams').put({
      id: 'team-1', name: 'Nhóm một', leadId: 'lead-1', budgetTokens: 100000,
      createdAt: now, updatedAt: now,
    });
    tx.objectStore('aiLeads').put({ id: 'lead-1', name: 'Lan', role: 'Lead', createdAt: now, updatedAt: now });
    tx.objectStore('aiEmployees').put({ id: 'emp-1', name: 'Minh', role: 'Dev', leadId: 'lead-1', createdAt: now, updatedAt: now });
    tx.objectStore('chatThreads').put({ id: 'thr-game-1', scopeKey: 'game:team-1', scopeType: 'game', entityId: 'team-1', title: 'AI Office', createdAt: now, updatedAt: now });
    for (const m of messages) tx.objectStore('chatMessages').put({ ...m, threadId: 'thr-game-1', createdAt: now, updatedAt: now });
    await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
  }, msgs);
}

async function openGame(page) {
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
}

try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  await page.goto(APP, { waitUntil: 'load' });
  await page.waitForTimeout(3000);
  await seed(page, [
    { id: 'm1', role: 'user', content: 'Tin cũ một' },
    { id: 'm2', role: 'assistant', content: 'Trả lời cũ hai', agentId: 'lead-1' },
    { id: 'm3', role: 'user', content: 'Tin cũ ba' },
  ]);
  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(2500);
  await openGame(page);

  // --- B) flash check: sample the channel log every 50ms from the moment the modal opens.
  const flash = await page.evaluate(async () => {
    const samples = [];
    const openBtn = [...document.querySelectorAll('button, [role="button"]')]
      .find((b) => /Hội thoại|Chat/i.test(b.getAttribute('aria-label') || '') && /ai-office/i.test(b.className || ''));
    // Open the chat modal via the game's own tag/chat trigger.
    const trigger = document.querySelector('.ai-office-game__tag') || openBtn;
    if (trigger) trigger.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    const t0 = performance.now();
    for (let i = 0; i < 40; i += 1) {
      const empties = [...document.querySelectorAll('.ai-office-game__empty')];
      const empty = empties.find((el) => el.offsetParent !== null) ?? null;
      const msgEls = document.querySelectorAll('.ai-office-game__chat-msg, .ai-office-game__msg, [class*="chat-log"] > *');
      samples.push({
        t: Math.round(performance.now() - t0),
        emptyCount: empties.length,
        visibleEmptyCount: empties.filter((el) => el.offsetParent !== null).length,
        emptyInActiveLog: Boolean(document.querySelector('.ai-office-game__chat-log .ai-office-game__empty')),
        chatLogCount: document.querySelectorAll('.ai-office-game__chat-log').length,
        emptyVisible: Boolean(empty),
        emptyText: empty?.textContent?.trim() ?? null,
        textCount: msgEls.length,
        logText: (document.querySelector('.ai-office-game__chat-log')?.textContent ?? '').slice(0, 120),
      });
      await new Promise((r) => setTimeout(r, 50));
    }
    return samples;
  });
  report.flashSamples = flash;

  const clearBtn = await page.evaluate(() => {
    const btn = document.querySelector('.ai-office-game__chat-clear');
    if (!btn) return null;
    const cs = getComputedStyle(btn);
    return {
      text: btn.textContent,
      title: btn.getAttribute('title'),
      ariaLabel: btn.getAttribute('aria-label'),
      disabled: btn.disabled,
      cursor: cs.cursor,
      opacity: cs.opacity,
      color: cs.color,
      backgroundColor: cs.backgroundColor,
    };
  });
  report.clearButton = clearBtn;
  report.pageErrors = pageErrors;
  await page.screenshot({ path: path.join(OUT, 'r7-chat-modal.png') });
  await ctx.close();
} finally {
  await browser.close();
  server.close();
}

fs.writeFileSync(path.join(OUT, 'r7-game.json'), JSON.stringify(report, null, 2));
const fl = report.flashSamples ?? [];
const sawEmpty = fl.filter((s) => s.emptyVisible);
console.log('samples', fl.length, 'sawEmptyPlaceholder', sawEmpty.length);
if (sawEmpty.length) console.log('  first empty at t=', sawEmpty[0].t, 'ms, last at', sawEmpty[sawEmpty.length - 1].t, 'ms');
console.log('messages visible first/last sample:', fl[0]?.textCount, '/', fl[fl.length - 1]?.textCount);
console.log('clearButton:', JSON.stringify(report.clearButton, null, 2));
console.log('pageErrors:', report.pageErrors);
