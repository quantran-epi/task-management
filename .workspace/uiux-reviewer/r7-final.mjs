// Task 2 UI findings probe (final):
//  1) Clear button: tooltip wording, disabled affordance, confirm step
//  2) Flash on restore: sample the ACTIVE channel log from modal open
import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const DIST = process.argv[2];
const OUT = process.argv[3];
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
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.goto(APP, { waitUntil: 'load' });
  await page.waitForTimeout(3000);
  await page.evaluate(async () => {
    const open = indexedDB.open('PersonalTaskPlannerDB');
    const db = await new Promise((res, rej) => { open.onerror = () => rej(open.error); open.onsuccess = () => res(open.result); });
    const now = new Date().toISOString();
    const tx = db.transaction(['aiTeams', 'aiLeads', 'aiEmployees', 'chatThreads', 'chatMessages'], 'readwrite');
    tx.objectStore('aiTeams').put({ id: 'team-1', name: 'Nhóm một', leadId: 'lead-1', budgetTokens: 100000, createdAt: now, updatedAt: now });
    tx.objectStore('aiLeads').put({ id: 'lead-1', name: 'Lan', role: 'Lead', createdAt: now, updatedAt: now });
    tx.objectStore('aiEmployees').put({ id: 'emp-1', name: 'Minh', role: 'Dev', leadId: 'lead-1', createdAt: now, updatedAt: now });
    tx.objectStore('chatThreads').put({ id: 'thr-game-1', scopeKey: 'game:team-1', scopeType: 'game', entityId: 'team-1', title: 'AI Office', createdAt: now, updatedAt: now });
    for (const [i, m] of [
      { id: 'm1', role: 'user', content: 'Tin cũ một' },
      { id: 'm2', role: 'assistant', content: 'Trả lời cũ hai', agentId: 'lead-1' },
      { id: 'm3', role: 'user', content: 'Tin cũ ba' },
    ].entries()) {
      tx.objectStore('chatMessages').put({ ...m, threadId: 'thr-game-1', createdAt: `2026-11-30T10:00:0${i}.000Z`, updatedAt: now });
    }
    await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
  });
  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(2500);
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

  // Switch the modal to the channel that HAS agent replies, THEN sample the flash.
  const flashSamples = await page.evaluate(async () => {
    const t0 = performance.now();
    const samples = [];
    document.querySelector('.ai-office-game__tag')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    for (let i = 0; i < 50; i += 1) {
      const log = document.querySelector('.ai-office-game__chat-log');
      const empty = log?.querySelector('.ai-office-game__empty') ?? null;
      samples.push({
        t: Math.round(performance.now() - t0),
        logPresent: Boolean(log),
        msgCount: log ? log.querySelectorAll('.ai-office-game__chat-msg').length : 0,
        emptyInLog: Boolean(empty),
      });
      await new Promise((r) => setTimeout(r, 40));
    }
    return samples;
  });
  report.flash = flashSamples;

  report.clear = await page.evaluate(() => {
    const btn = document.querySelector('.ai-office-game__chat-clear');
    if (!btn) return { present: false };
    const cs = getComputedStyle(btn);
    return {
      present: true,
      text: (btn.textContent || '').trim(),
      title: btn.getAttribute('title'),
      ariaLabel: btn.getAttribute('aria-label'),
      ariaDisabled: btn.getAttribute('aria-disabled'),
      disabled: btn.disabled,
      cursor: cs.cursor,
      opacity: cs.opacity,
      color: cs.color,
      background: cs.backgroundColor,
      focused: document.activeElement === btn,
    };
  });
  report.modalA11y = await page.evaluate(() => {
    const m = document.querySelector('.ai-office-game__chat-modal');
    if (!m) return null;
    return {
      role: m.getAttribute('role'),
      ariaModal: m.getAttribute('aria-modal'),
      ariaLabel: m.getAttribute('aria-label'),
      logRole: m.querySelector('.ai-office-game__chat-log')?.getAttribute('role'),
      logAriaLive: m.querySelector('.ai-office-game__chat-log')?.getAttribute('aria-live'),
    };
  });
  report.pageErrors = errs;
  await page.screenshot({ path: path.join(OUT, 'r7-modal.png') });
  await ctx.close();
} finally {
  await browser.close();
  server.close();
}

fs.writeFileSync(path.join(OUT, 'r7-report.json'), JSON.stringify(report, null, 2));
const f = report.flash ?? [];
const withEmpty = f.filter((s) => s.emptyInLog);
const msgCounts = f.map((s) => s.msgCount);
console.log('flash samples:', f.length);
console.log('  first with 0 msgs at t=', f.find((s) => s.msgCount === 0)?.t ?? 'never', 'ms');
console.log('  empty placeholder in log:', withEmpty.length, 'samples', withEmpty.length ? `(t=${withEmpty[0].t}..${withEmpty[withEmpty.length - 1].t}ms)` : '');
console.log('  msgCount trace:', msgCounts.join(','));
console.log('clear:', JSON.stringify(report.clear));
console.log('modalA11y:', JSON.stringify(report.modalA11y));
console.log('pageErrors:', report.pageErrors);
