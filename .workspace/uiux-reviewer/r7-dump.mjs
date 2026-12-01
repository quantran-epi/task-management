import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const DIST = process.argv[2];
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
const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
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
  tx.objectStore('chatMessages').put({ id: 'm1', threadId: 'thr-game-1', role: 'user', content: 'Tin cũ một', createdAt: '2026-11-30T10:00:00.000Z', updatedAt: now });
  tx.objectStore('chatMessages').put({ id: 'm2', threadId: 'thr-game-1', role: 'assistant', content: 'Trả lời cũ hai', agentId: 'lead-1', createdAt: '2026-11-30T10:00:01.000Z', updatedAt: now });
  tx.objectStore('chatMessages').put({ id: 'm3', threadId: 'thr-game-1', role: 'user', content: 'Tin cũ ba', createdAt: '2026-11-30T10:00:02.000Z', updatedAt: now });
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
await page.evaluate(() => {
  document.querySelector('.ai-office-game__tag')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
});
await page.waitForTimeout(2500);

const read = () => page.evaluate(() => {
  const log = document.querySelector('.ai-office-game__chat-log');
  const msgs = [...document.querySelectorAll('.ai-office-game__chat-msg')].map((el) => ({
    cls: el.className,
    text: (el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 60),
  }));
  const sel = document.querySelector('.ai-office-game__chat-switch-details select');
  return {
    channel: sel ? sel.value : null,
    msgCount: msgs.length,
    msgs,
  };
});

const perChannel = {};
const options = await page.evaluate(() => {
  const sel = document.querySelector('.ai-office-game__chat-switch-details select');
  return sel ? [...sel.options].map((o) => o.value) : [];
});
for (const ch of options) {
  await page.evaluate((channel) => {
    const sel = document.querySelector('.ai-office-game__chat-switch-details select');
    if (!sel) return;
    sel.value = channel;
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  }, ch);
  await page.waitForTimeout(700);
  perChannel[ch] = await read();
}
const dump = { perChannel };
console.log(JSON.stringify({ ...dump, pageErrors: errs }, null, 2));
await browser.close();
server.close();
