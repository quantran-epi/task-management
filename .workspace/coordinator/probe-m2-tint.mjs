// P3-M2 / P3-L4 after the fix: does a matching USER row keep its own fill, and is the AGENT
// tint actually visible against the log?
import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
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
  fs.readFile(path.join(DIST, rel), (err, buf) => {
    if (err) return fs.readFile(path.join(DIST, 'index.html'), (e, h) => res.writeHead(200, { 'content-type': 'text/html' }).end(h));
    res.writeHead(200, { 'content-type': MIME[path.extname(rel)] ?? 'application/octet-stream' }).end(buf);
  });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const APP = `http://127.0.0.1:${server.address().port}${BASE}`;
const browser = await chromium.launch({ channel: 'chrome', headless: true });

/** `rgb(r, g, b)` AND `color(srgb r g b)` (0..1) both come out of getComputedStyle. */
const parseRgb = (s) => {
  const n = (s.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
  return s.startsWith('color(') ? n.map((v) => v * 255) : n;
};
const lin = (c) => { const x = c / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
const lum = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
const ratio = (a, b) => { const la = lum(a), lb = lum(b); const hi = Math.max(la, lb), lo = Math.min(la, lb); return Math.round(((hi + 0.05) / (lo + 0.05)) * 100) / 100; };

const out = {};
try {
  for (const theme of ['light', 'dark']) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => { (out[theme] ??= {}).pageerror = e.message; });
    await page.addInitScript((t) => { try { localStorage.setItem('taskmate_theme', t); } catch {} }, theme);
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
        { id: 'g1', role: 'user', content: 'hoa don thang 12 can duyet' },
        { id: 'g2', role: 'assistant', content: 'hoa don thang 12 da kiem tra', agentId: 'lead-1' },
      ]) tx.objectStore('chatMessages').put({ ...m, threadId: 'thr-game-1', createdAt: now, updatedAt: now });
      await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
    });
    await page.reload({ waitUntil: 'load' });
    await page.waitForTimeout(2600);
    await page.evaluate(() => { [...document.querySelectorAll('button,[role="button"]')].find((b) => /AI Staff|Nhân sự AI/i.test(b.getAttribute('aria-label') || b.getAttribute('title') || ''))?.click(); });
    await page.waitForTimeout(1200);
    await page.evaluate(() => { [...document.querySelectorAll('button,[role="button"]')].find((b) => /Mở AI Office 3D/i.test(b.getAttribute('aria-label') || ''))?.click(); });
    await page.waitForTimeout(3000);
    await page.evaluate(() => document.querySelector('.ai-office-game__chat-open')?.click());
    await page.waitForTimeout(900);

    const before = await page.evaluate(() => {
      const q = (s) => document.querySelector(s);
      const bg = (el) => el ? getComputedStyle(el).backgroundColor : null;
      return {
        log: bg(q('.ai-office-game__chat-log')),
        user: bg(q('.ai-office-game__chat-msg.user')),
        agent: bg(q('.ai-office-game__chat-msg.agent')),
      };
    });

    await page.evaluate(() => document.querySelector('[data-testid="transcript-search-bar"] input')?.focus());
    await page.keyboard.type('hoa don');
    await page.waitForTimeout(700);

    const after = await page.evaluate(() => {
      const q = (s) => document.querySelector(s);
      const bg = (el) => el ? getComputedStyle(el).backgroundColor : null;
      const user = q('.ai-office-game__chat-msg.user');
      const agent = q('.ai-office-game__chat-msg.agent');
      return {
        log: bg(q('.ai-office-game__chat-log')),
        user: bg(user),
        agent: bg(agent),
        userShadow: user ? getComputedStyle(user).boxShadow : null,
        agentShadow: agent ? getComputedStyle(agent).boxShadow : null,
        count: q('[data-testid="transcript-search-count"]')?.textContent ?? null,
        clearLabel: [...document.querySelectorAll('[data-testid="transcript-search-bar"] button')].map((b) => b.textContent).join('|'),
        inputType: q('[data-testid="transcript-search-bar"] input')?.getAttribute('type') ?? null,
      };
    });

    out[theme] = {
      before, after,
      userFillPreserved: before.user === after.user,
      // P3-L4: is the agent tint visible against the log it sits on?
      agentTintVsLog: before.log && after.agent ? ratio(parseRgb(after.agent), parseRgb(before.log)) : null,
      agentTintVsBefore: before.agent && after.agent ? ratio(parseRgb(after.agent), parseRgb(before.agent)) : null,
    };
    await page.screenshot({ path: path.join(OUT, `m2-${theme}.png`) });
    await ctx.close();
  }
} finally { await browser.close(); server.close(); }
fs.writeFileSync(path.join(OUT, 'm2-report.json'), JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
