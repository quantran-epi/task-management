// Vòng verify 4 mục sau fix worker: P3-M1 (Esc 2 lần), P3-M5 (overflow 375/480), P3-L2 (hit-test 6 breakpoint), P3-H2 (ô nhập không tái phát).
import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const argv = process.argv.slice(2);
const arg = (n, d) => { const i = argv.indexOf(`--${n}`); return i >= 0 && argv[i + 1] ? argv[i + 1] : d; };
const DIST = arg('dist'); const OUT = arg('out');
if (!DIST || !OUT) { console.error('usage: p3w-probe.mjs --dist <dir> --out <dir>'); process.exit(2); }
fs.mkdirSync(OUT, { recursive: true });

const BASE = '/task-management/';
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const server = http.createServer((req, res) => {
  let rel = decodeURIComponent(req.url.split('?')[0]);
  if (!rel.startsWith(BASE)) return res.writeHead(404).end('x');
  rel = rel.slice(BASE.length) || 'index.html';
  if (rel.endsWith('/')) rel += 'index.html';
  fs.readFile(path.join(DIST, rel), (err, buf) => {
    if (err) return res.writeHead(404).end('x');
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
  const tx = db.transaction(['aiTeams', 'aiLeads', 'aiEmployees', 'chatThreads', 'chatMessages', 'chatTabs'], 'readwrite');
  tx.objectStore('aiTeams').put({ id: 'team-1', name: 'Nhóm một', leadId: 'lead-1', budgetTokens: 100000, createdAt: now, updatedAt: now });
  tx.objectStore('aiLeads').put({ id: 'lead-1', name: 'Lan', role: 'Lead', createdAt: now, updatedAt: now });
  tx.objectStore('aiEmployees').put({ id: 'emp-1', name: 'Minh', role: 'Dev', leadId: 'lead-1', createdAt: now, updatedAt: now });
  tx.objectStore('chatThreads').put({ id: 'thr-game-1', scopeKey: 'game:team-1', scopeType: 'game', entityId: 'team-1', title: 'AI Office', createdAt: now, updatedAt: now });
  for (const m of [
    { id: 'g1', role: 'user', content: 'Chuẩn bị báo cáo tuần này' },
    { id: 'g2', role: 'assistant', content: 'Báo cáo tuần đã xong, còn hoá đơn tháng 12.', agentId: 'lead-1' },
    { id: 'g3', role: 'assistant', content: 'Hoá đơn tháng 12 cần duyệt trước thứ Sáu.', agentId: 'lead-1' },
  ]) tx.objectStore('chatMessages').put({ ...m, threadId: 'thr-game-1', createdAt: now, updatedAt: now });
  tx.objectStore('chatThreads').put({ id: 'thr-global-1', scopeKey: 'global', scopeType: 'global', title: 'Chat', createdAt: now, updatedAt: now });
  tx.objectStore('chatTabs').put({ id: 'tab-global-1', threadId: 'thr-global-1', scopeKey: 'global', type: 'chat', title: 'Hội thoại chung', order: 1, active: true, createdAt: now, updatedAt: now });
  for (const m of [
    { id: 'd1', role: 'user', content: 'Lập kế hoạch cho hoá đơn tháng 12' },
    { id: 'd2', role: 'assistant', content: 'Đã xong báo cáo tuần' },
  ]) tx.objectStore('chatMessages').put({ ...m, threadId: 'thr-global-1', createdAt: now, updatedAt: now });
  await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
});

const launch = async (viewport, theme = 'light') => {
  const ctx = await browser.newContext({ viewport });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.addInitScript((t) => { try { localStorage.setItem('taskmate_theme', t); } catch {} }, theme);
  await page.goto(APP, { waitUntil: 'load' });
  await page.waitForFunction(async () => {
    const open = indexedDB.open('PersonalTaskPlannerDB');
    const db = await new Promise((res, rej) => { open.onerror = () => rej(open.error); open.onsuccess = () => res(open.result); });
    const n = [...db.objectStoreNames]; db.close();
    return n.includes('chatTabs');
  }, null, { timeout: 30000 });
  await page.waitForTimeout(1000);
  await seed(page);
  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(2600);
  return { ctx, page, errs };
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

const barGeometry = (page) => page.evaluate(() => {
  const bar = document.querySelector('[data-testid="transcript-search-bar"]');
  if (!bar) return { error: 'no bar' };
  const modal = document.querySelector('.ai-office-game__chat-modal') ?? document.querySelector('[id="right-panel"]');
  const br = bar.getBoundingClientRect();
  const mr = modal?.getBoundingClientRect();
  const controls = [...bar.querySelectorAll('input, button')].map((el) => {
    const r = el.getBoundingClientRect();
    return { label: el.getAttribute('aria-label') || el.tagName, right: Math.round(r.right), left: Math.round(r.left), y: Math.round(r.y), w: Math.round(r.width) };
  });
  const worst = controls.reduce((m, c) => Math.max(m, c.right), 0);
  const barRight = Math.round(br.right);
  const rowYs = new Set(controls.map((c) => c.y));
  return {
    inputW: Math.round(bar.querySelector('input')?.getBoundingClientRect().width ?? 0),
    bar: { left: Math.round(br.left), right: barRight, w: Math.round(br.width), h: Math.round(br.height), rows: rowYs.size },
    modal: mr ? { left: Math.round(mr.left), right: Math.round(mr.right), w: Math.round(mr.width) } : null,
    overflowX: bar.scrollWidth - bar.clientWidth,
    worstRight: worst,
    worstOverBarPx: Math.max(0, worst - barRight),
    worstOverModalPx: mr ? Math.max(0, worst - Math.round(mr.right)) : null,
    controls,
  };
});

const hitTest = (page) => page.evaluate(() => {
  const stage = document.querySelector('.ai-office-game__stage')?.getBoundingClientRect();
  const row = document.querySelector('.ai-office-game__camera');
  if (!stage || !row) return { error: 'missing camera' };
  const nodes = [...row.querySelectorAll('button, .ant-badge')];
  const items = nodes.map((el) => {
    const b = el.getBoundingClientRect();
    const cx = b.x + b.width / 2, cy = b.y + b.height / 2;
    const inside = b.left >= stage.left - 0.5 && b.right <= stage.right + 0.5 && b.top >= stage.top - 0.5 && b.bottom <= stage.bottom + 0.5;
    let hit = null;
    if (cx >= 0 && cy >= 0 && cx < innerWidth && cy < innerHeight) {
      const top = document.elementFromPoint(cx, cy);
      hit = el === top || el.contains(top);
    }
    return { text: (el.textContent ?? '').trim().slice(0, 12) || el.getAttribute('aria-label'), insideStage: inside, centerHit: hit, bottom: Math.round(b.bottom) };
  });
  return {
    stage: { right: Math.round(stage.right), bottom: Math.round(stage.bottom), h: Math.round(stage.height) },
    camera: (() => { const r = row.getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom), h: Math.round(r.height), overflowY: row.scrollHeight - row.clientHeight }; })(),
    total: items.length,
    inside: items.filter((i) => i.insideStage).length,
    clickable: items.filter((i) => i.centerHit).length,
    bad: items.filter((i) => !i.centerHit || !i.insideStage),
    items,
  };
});

const report = {};
try {
  // ---------- 1. P3-M1: Esc twice (real click path). ----------
  {
    const { ctx, page, errs } = await launch({ width: 1280, height: 900 });
    await openGame(page);
    await page.click('.ai-office-game__chat-open');
    await page.waitForTimeout(900);
    await page.click('[data-testid="transcript-search-bar"] input');
    await page.keyboard.type('hoa don');
    await page.waitForTimeout(400);
    const before = await page.evaluate(() => ({
      modal: Boolean(document.querySelector('.ai-office-game__chat-modal')),
      value: document.querySelector('[data-testid="transcript-search-bar"] input')?.value,
      count: document.querySelector('[data-testid="transcript-search-count"]')?.textContent,
      active: document.activeElement?.tagName,
      tinted: document.querySelectorAll('.ai-office-game__chat-msg[style*="inset"]').length,
    }));
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
    const afterFirst = await page.evaluate(() => ({
      modal: Boolean(document.querySelector('.ai-office-game__chat-modal')),
      bar: Boolean(document.querySelector('[data-testid="transcript-search-bar"]')),
      value: document.querySelector('[data-testid="transcript-search-bar"] input')?.value ?? null,
      count: document.querySelector('[data-testid="transcript-search-count"]')?.textContent ?? null,
      tinted: document.querySelectorAll('.ai-office-game__chat-msg[style*="inset"]').length,
      active: document.activeElement?.tagName,
    }));
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
    const afterSecond = await page.evaluate(() => ({
      modal: Boolean(document.querySelector('.ai-office-game__chat-modal')),
      bodyHasChat: Boolean(document.querySelector('.ai-office-game__chat-open')),
    }));
    report.p3m1 = { before, afterFirst, afterSecond, errors: errs,
      verdict: afterFirst.modal === true && afterFirst.value === '' && afterSecond.modal === false ? 'PASS' : 'FAIL' };
    await page.screenshot({ path: path.join(OUT, 'w-esc-after-first.png') });
    await ctx.close();
  }

  // ---------- 2. P3-M5 + 4. P3-H2: bar geometry at 375/480/900/1280 (typed and empty). ----------
  for (const [w, h] of [[375, 812], [480, 800], [900, 700], [1280, 900]]) {
    const { ctx, page, errs } = await launch({ width: w, height: h });
    await openGame(page);
    await page.click('.ai-office-game__chat-open');
    await page.waitForTimeout(900);
    const empty = await barGeometry(page);
    await page.click('[data-testid="transcript-search-bar"] input');
    await page.keyboard.type('hoa don');
    await page.waitForTimeout(400);
    const typed = await barGeometry(page);
    report[`bar${w}`] = {
      empty, typed, errors: errs,
      verdict: typed.worstOverModalPx === 0 && typed.overflowX === 0 && typed.inputW >= 84 ? 'PASS' : 'FAIL',
    };
    await page.screenshot({ path: path.join(OUT, `w-bar-${w}.png`) });
    await ctx.close();
  }

  // ---------- 3. P3-L2: hit-test all camera controls at 6 breakpoints. ----------
  for (const [w, h] of [[375, 812], [480, 800], [560, 760], [768, 800], [900, 700], [1280, 900]]) {
    const { ctx, page, errs } = await launch({ width: w, height: h });
    await openGame(page);
    const r = await hitTest(page);
    report[`camera${w}`] = { ...r, errors: errs, verdict: r.bad.length === 0 ? 'PASS' : 'FAIL' };
    await page.screenshot({ path: path.join(OUT, `w-camera-${w}.png`) });
    await ctx.close();
  }

  // ---------- Drawer surface: bar geometry at 900/1280 (same component, other host). ----------
  for (const [w, h] of [[900, 700], [1280, 900]]) {
    const { ctx, page, errs } = await launch({ width: w, height: h });
    await page.evaluate(() => document.querySelector('[data-testid="stripe-btn-ai_chat"]')?.click());
    await page.waitForTimeout(1600);
    const empty = await barGeometry(page);
    await page.click('[data-testid="transcript-search-bar"] input');
    await page.keyboard.type('hoa don');
    await page.waitForTimeout(400);
    const typed = await barGeometry(page);
    report[`drawer${w}`] = { empty, typed, errors: errs,
      verdict: typed.overflowX === 0 && typed.inputW >= 84 ? 'PASS' : 'FAIL' };
    await page.screenshot({ path: path.join(OUT, `w-drawer-${w}.png`) });
    await ctx.close();
  }
} finally {
  await browser.close();
  server.close();
}
fs.writeFileSync(path.join(OUT, 'w-report.json'), JSON.stringify(report, null, 2));
for (const [k, v] of Object.entries(report)) {
  if (k.endsWith('errors')) continue;
  console.log(k, v.verdict ?? '', JSON.stringify(
    v.verdict === undefined ? v :
    ('inputW' in (v.typed ?? v) ? { inputW: (v.typed ?? v).inputW, overflowX: (v.typed ?? v).overflowX, worstOverModalPx: (v.typed ?? v).worstOverModalPx, rows: (v.typed ?? v).bar?.rows, barH: (v.typed ?? v).bar?.h } :
     { inside: v.inside, clickable: v.clickable, total: v.total, bad: (v.bad ?? []).map((b) => b.text) })
  ));
}
