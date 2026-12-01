// Phase 3 follow-up: checkpoint->banner reachability, badge zero-hide, 900px camera row.
import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const argv = process.argv.slice(2);
const arg = (n, d) => { const i = argv.indexOf(`--${n}`); return i >= 0 && argv[i + 1] ? argv[i + 1] : d; };
const DIST = arg('dist');
const OUT = arg('out');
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

const seedBase = async (page, { cursor = null } = {}) => {
  await page.evaluate(async ({ cursor }) => {
    const open = indexedDB.open('PersonalTaskPlannerDB');
    const db = await new Promise((res, rej) => { open.onerror = () => rej(open.error); open.onsuccess = () => res(open.result); });
    const now = new Date().toISOString();
    const tx = db.transaction(['aiTeams', 'aiLeads', 'aiEmployees', 'chatThreads', 'chatMessages', 'chatTabs', 'settings'], 'readwrite');
    tx.objectStore('aiTeams').put({ id: 'team-1', name: 'Nhóm một', leadId: 'lead-1', budgetTokens: 100000, createdAt: now, updatedAt: now });
    tx.objectStore('aiLeads').put({ id: 'lead-1', name: 'Lan', role: 'Lead', createdAt: now, updatedAt: now });
    tx.objectStore('aiEmployees').put({ id: 'emp-1', name: 'Minh', role: 'Dev', leadId: 'lead-1', createdAt: now, updatedAt: now });
    tx.objectStore('chatThreads').put({ id: 'thr-game-1', scopeKey: 'game:team-1', scopeType: 'game', entityId: 'team-1', title: 'AI Office', createdAt: now, updatedAt: now });
    const rows = [
      { id: 'g1', role: 'user', content: 'Chuẩn bị báo cáo tuần này' },
      { id: 'g2', role: 'assistant', content: 'Báo cáo tuần đã xong, còn hoá đơn tháng 12.', agentId: 'lead-1' },
      { id: 'g3', role: 'assistant', content: 'Hoá đơn tháng 12 cần duyệt trước thứ Sáu.', agentId: 'lead-1' },
    ];
    for (const m of rows) tx.objectStore('chatMessages').put({ ...m, threadId: 'thr-game-1', createdAt: now, updatedAt: now });
    if (cursor) tx.objectStore('settings').put({ key: 'game_chat_last_read:thr-game-1', value: cursor });
    await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
  }, { cursor });
};

const seedCheckpoint = async (page) => {
  await page.evaluate(async () => {
    const open = indexedDB.open('PersonalTaskPlannerDB');
    const db = await new Promise((res, rej) => { open.onerror = () => rej(open.error); open.onsuccess = () => res(open.result); });
    const now = new Date().toISOString();
    const tx = db.transaction(['chatThreads', 'chatMessages', 'chatTabs'], 'readwrite');
    tx.objectStore('chatThreads').put({ id: 'thr-global-1', scopeKey: 'global', scopeType: 'global', title: 'Chat', createdAt: now, updatedAt: now });
    tx.objectStore('chatTabs').put({
      id: 'tab-global-1', threadId: 'thr-global-1', scopeKey: 'global', type: 'chat',
      title: 'Hội thoại chung', order: 1, active: true, createdAt: now, updatedAt: now,
      checkpoint: { requestId: '11111111-1111-4111-8111-111111111111', step: 'streaming', startedAt: now, status: 'interrupted' },
    });
    tx.objectStore('chatMessages').put({ id: 'd1', role: 'user', content: 'Việc sẽ bị cắt', threadId: 'thr-global-1', createdAt: now, updatedAt: now });
    await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
  });
};

const openGame = async (page) => {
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
};

try {
  // A. Badge hidden when everything is read (cursor = newest agent row).
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    await page.goto(APP, { waitUntil: 'load' });
    await page.waitForTimeout(3000);
    await seedBase(page, { cursor: { messageId: 'g3', at: '__NEWEST__' } });
    // Re-read actual createdAt of g3 to build a correct cursor.
    await page.evaluate(async () => {
      const open = indexedDB.open('PersonalTaskPlannerDB');
      const db = await new Promise((res, rej) => { open.onerror = () => rej(open.error); open.onsuccess = () => res(open.result); });
      const tx = db.transaction(['chatMessages', 'settings'], 'readwrite');
      const msg = await new Promise((res) => { const r = tx.objectStore('chatMessages').get('g3'); r.onsuccess = () => res(r.result); });
      tx.objectStore('settings').put({ key: 'game_chat_last_read:thr-game-1', value: { messageId: msg.id, at: msg.createdAt } });
      await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
    });
    await page.reload({ waitUntil: 'load' });
    await page.waitForTimeout(2600);
    await openGame(page);
    report.zeroUnread = await page.evaluate(() => {
      const btn = document.querySelector('.ai-office-game__chat-open');
      const badge = btn?.closest('.ant-badge');
      const count = badge?.querySelector('.ant-badge-count');
      return {
        ariaLabel: btn?.getAttribute('aria-label'),
        hasCountEl: Boolean(count),
        countDisplay: count ? getComputedStyle(count).display : null,
        countText: count?.textContent ?? null,
        countBox: count ? (() => { const b = count.getBoundingClientRect(); return { w: Math.round(b.width), h: Math.round(b.height) }; })() : null,
      };
    });
    await page.screenshot({ path: path.join(OUT, 'p3-zero-unread.png') });
    report.zeroUnreadErrors = errs;
    await ctx.close();
  }

  // B. 900px camera row (Tauri minWidth).
  {
    const ctx = await browser.newContext({ viewport: { width: 900, height: 700 } });
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    await page.goto(APP, { waitUntil: 'load' });
    await page.waitForTimeout(3000);
    await seedBase(page);
    await page.reload({ waitUntil: 'load' });
    await page.waitForTimeout(2600);
    await openGame(page);
    report.camera900 = await page.evaluate(() => {
      const row = document.querySelector('.ai-office-game__camera');
      const r = row?.getBoundingClientRect();
      const items = [...(row?.children ?? [])].map((el) => {
        const b = el.getBoundingClientRect();
        return { cls: el.className?.toString().slice(0, 36) || el.tagName, x: Math.round(b.x), right: Math.round(b.right), y: Math.round(b.y), display: getComputedStyle(el).display };
      });
      const tablet = document.querySelectorAll('.ai-office-game__kpi, .ai-office-game__toasts');
      return {
        row: r ? { x: Math.round(r.x), right: Math.round(r.right), w: Math.round(r.width), y: Math.round(r.y), h: Math.round(r.height) } : null,
        stage: (() => { const s = document.querySelector('.ai-office-game__stage')?.getBoundingClientRect(); return s ? { x: Math.round(s.x), right: Math.round(s.right), w: Math.round(s.width) } : null; })(),
        overflowX: row ? row.scrollWidth - row.clientWidth : null,
        items,
        rowsSpanned: new Set(items.map((i) => i.y)).size,
      };
    });
    await page.screenshot({ path: path.join(OUT, 'p3-camera-900.png') });
    report.camera900Errors = errs;
    await ctx.close();
  }

  // C. Checkpoint -> banner reachability: dump tab row + body text after drawer opens.
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    await page.addInitScript(() => { try { window.localStorage.setItem('taskmate_theme', 'light'); } catch {} });
    await page.goto(APP, { waitUntil: 'load' });
    await page.waitForTimeout(3000);
    await seedCheckpoint(page);
    await page.reload({ waitUntil: 'load' });
    await page.waitForTimeout(2600);
    report.tabBeforeOpen = await page.evaluate(async () => {
      const open = indexedDB.open('PersonalTaskPlannerDB');
      const db = await new Promise((res, rej) => { open.onerror = () => rej(open.error); open.onsuccess = () => res(open.result); });
      const tx = db.transaction(['chatTabs']);
      const tabs = await new Promise((res) => { const r = tx.objectStore('chatTabs').getAll(); r.onsuccess = () => res(r.result); });
      return tabs.map((t) => ({ id: t.id, scopeKey: t.scopeKey, active: t.active, checkpoint: t.checkpoint ?? null }));
    });
    await page.evaluate(() => document.querySelector('[data-testid="stripe-btn-ai_chat"]')?.click());
    await page.waitForTimeout(1800);
    report.drawerState = await page.evaluate(() => {
      const tabs = [...document.querySelectorAll('[role="tab"]')].map((t) => ({
        label: t.getAttribute('aria-label'),
        text: (t.textContent ?? '').trim(),
        classes: t.className.toString().slice(0, 60),
      }));
      const alerts = [...document.querySelectorAll('.ant-alert')].map((a) => ({ cls: a.className.toString().slice(0, 90), text: (a.textContent ?? '').replace(/\s+/g, ' ').trim() }));
      const statusLike = [...document.querySelectorAll('[role="status"]')].map((s) => ({
        role: s.getAttribute('role'), cls: s.className.toString().slice(0, 60), text: (s.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 120),
        display: getComputedStyle(s).display, visible: s.getBoundingClientRect().width > 0,
      }));
      return {
        tabs,
        alerts,
        statusLike,
        hasGianDoan: /gián đoạn/i.test(document.body.innerText),
        whereGianDoan: [...document.querySelectorAll('*')].filter((el) => el.children.length === 0 && /gián đoạn/i.test(el.textContent ?? '')).map((el) => ({ tag: el.tagName, cls: el.className.toString().slice(0, 40), text: el.textContent.trim().slice(0, 80), rect: (() => { const b = el.getBoundingClientRect(); return { w: Math.round(b.width), h: Math.round(b.height) }; })() })).slice(0, 5),
      };
    });
    await page.screenshot({ path: path.join(OUT, 'p3-checkpoint-drawer.png') });
    report.checkpointErrors = errs;
    await ctx.close();
  }
} finally {
  await browser.close();
  server.close();
}

fs.writeFileSync(path.join(OUT, 'p3b-report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
