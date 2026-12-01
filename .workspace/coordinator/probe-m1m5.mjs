// Two open findings, measured in real Chrome against a static build:
//   P3-M1 — Escape while typing in the game modal's search box must clear the query, not close the modal.
//   P3-M5 — with a query typed at 375px, no control may render outside the chat modal.
import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const DIST = process.argv[process.argv.indexOf('--dist') + 1];
const OUT = process.argv[process.argv.indexOf('--out') + 1];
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

const seed = (page) => page.evaluate(async () => {
  const open = indexedDB.open('PersonalTaskPlannerDB');
  const db = await new Promise((res, rej) => { open.onerror = () => rej(open.error); open.onsuccess = () => res(open.result); });
  const now = new Date().toISOString();
  const tx = db.transaction(['aiTeams', 'aiLeads', 'chatThreads', 'chatMessages'], 'readwrite');
  tx.objectStore('aiTeams').put({ id: 'team-1', name: 'Nhóm một', leadId: 'lead-1', budgetTokens: 100000, createdAt: now, updatedAt: now });
  tx.objectStore('aiLeads').put({ id: 'lead-1', name: 'Lan', role: 'Lead', createdAt: now, updatedAt: now });
  tx.objectStore('chatThreads').put({ id: 'thr-game-1', scopeKey: 'game:team-1', scopeType: 'game', entityId: 'team-1', title: 'AI Office', createdAt: now, updatedAt: now });
  for (const m of [
    { id: 'g1', role: 'user', content: 'hoa don thang 12 can duyet' },
    { id: 'g2', role: 'assistant', content: 'hoa don thang 12 da kiem tra xong', agentId: 'lead-1' },
  ]) tx.objectStore('chatMessages').put({ ...m, threadId: 'thr-game-1', createdAt: now, updatedAt: now });
  await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
});

const openGameChat = async (page) => {
  await page.waitForTimeout(3000);
  await seed(page);
  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(2600);
  await page.evaluate(() => { [...document.querySelectorAll('button,[role="button"]')].find((b) => /AI Staff|Nhân sự AI/i.test(b.getAttribute('aria-label') || b.getAttribute('title') || ''))?.click(); });
  await page.waitForTimeout(1200);
  await page.evaluate(() => { [...document.querySelectorAll('button,[role="button"]')].find((b) => /Mở AI Office 3D/i.test(b.getAttribute('aria-label') || ''))?.click(); });
  await page.waitForTimeout(3000);
  await page.click('.ai-office-game__chat-open');
  await page.waitForTimeout(900);
};

const out = {};
try {
  // ---------- P3-M5: 375px, query typed ----------
  {
    const ctx = await browser.newContext({ viewport: { width: 375, height: 812 } });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => { out.pageerror = e.message; });
    await page.goto(APP, { waitUntil: 'load' });
    await openGameChat(page);
    const box = await page.$('[data-testid="transcript-search-bar"] input');
    await box.click();
    await page.keyboard.type('hoa don');
    await page.waitForTimeout(700);
    out.m5 = await page.evaluate(() => {
      const modal = document.querySelector('.ai-office-game__chat-modal');
      const bar = document.querySelector('[data-testid="transcript-search-bar"]');
      const mr = modal.getBoundingClientRect();
      const br = bar.getBoundingClientRect();
      const controls = [...bar.querySelectorAll('input, button')].map((el) => {
        const r = el.getBoundingClientRect();
        return {
          label: ((el.textContent || '').trim() || el.getAttribute('aria-label') || 'input').slice(0, 14),
          right: Math.round(r.right),
          overModal: Math.max(0, Math.round((r.right - mr.right) * 10) / 10),
        };
      });
      return {
        modal: { left: Math.round(mr.left), right: Math.round(mr.right) },
        bar: { left: Math.round(br.left), right: Math.round(br.right), scrollWidth: bar.scrollWidth, clientWidth: bar.clientWidth },
        barOverflowX: bar.scrollWidth - bar.clientWidth,
        controls,
        worstOverModalPx: Math.max(0, ...controls.map((c) => c.overModal)),
        count: document.querySelector('[data-testid="transcript-search-count"]')?.textContent ?? null,
      };
    });
    await page.screenshot({ path: path.join(OUT, 'm5-375-typed.png') });
    await ctx.close();
  }

  // ---------- P3-M1: Esc in the search box must not close the modal ----------
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => { out.pageerror = e.message; });
    await page.goto(APP, { waitUntil: 'load' });
    await openGameChat(page);
    const input = await page.$('[data-testid="transcript-search-bar"] input');
    await input.click();
    await page.keyboard.type('hoa don');
    await page.waitForTimeout(500);
    const before = await page.evaluate(() => ({
      modal: !!document.querySelector('.ai-office-game__chat-modal'),
      value: document.querySelector('[data-testid="transcript-search-bar"] input')?.value ?? null,
      active: document.activeElement?.tagName ?? null,
    }));
    await page.keyboard.press('Escape');
    await page.waitForTimeout(600);
    const after1 = await page.evaluate(() => ({
      modal: !!document.querySelector('.ai-office-game__chat-modal'),
      value: document.querySelector('[data-testid="transcript-search-bar"] input')?.value ?? null,
    }));
    // A second Escape, now with an EMPTY query, should be allowed to close the modal.
    await page.keyboard.press('Escape');
    await page.waitForTimeout(600);
    const after2 = await page.evaluate(() => ({ modal: !!document.querySelector('.ai-office-game__chat-modal') }));
    out.m1 = { before, after1, after2 };
    await page.screenshot({ path: path.join(OUT, 'm1-after-esc.png') });
    await ctx.close();
  }
} finally { await browser.close(); server.close(); }
fs.writeFileSync(path.join(OUT, 'm1m5-report.json'), JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
