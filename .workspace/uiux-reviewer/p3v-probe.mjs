// Phase 3 verdict round: pixel-level badge contrast + search bar geometry + camera badge clipping.
import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const argv = process.argv.slice(2);
const arg = (n, d) => { const i = argv.indexOf(`--${n}`); return i >= 0 && argv[i + 1] ? argv[i + 1] : d; };
const DIST = arg('dist'); const OUT = arg('out');
if (!DIST || !OUT) { console.error('usage: p3v.mjs --dist <dir> --out <dir>'); process.exit(2); }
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

/* ---- minimal PNG decoder: 8-bit RGB/RGBA, no interlace ---- */
function decodePng(buf) {
  let pos = 8, w = 0, h = 0, bitDepth = 0, colorType = 0;
  const idat = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos); const type = buf.toString('ascii', pos + 4, pos + 8);
    const data = buf.subarray(pos + 8, pos + 8 + len);
    if (type === 'IHDR') {
      w = data.readUInt32BE(0); h = data.readUInt32BE(4); bitDepth = data[8]; colorType = data[9];
      if (data[12] !== 0) throw new Error('interlaced PNG unsupported');
    } else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    pos += 12 + len;
  }
  if (bitDepth !== 8) throw new Error('bitDepth ' + bitDepth);
  const channels = colorType === 6 ? 4 : colorType === 2 ? 3 : 0;
  if (!channels) throw new Error('colorType ' + colorType);
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = w * channels;
  const out = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y++) {
    const filter = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const cur = out.subarray(y * stride, (y + 1) * stride);
    const prev = y > 0 ? out.subarray((y - 1) * stride, y * stride) : null;
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? cur[x - channels] : 0;
      const b = prev ? prev[x] : 0;
      const c = prev && x >= channels ? prev[x - channels] : 0;
      let v = line[x];
      if (filter === 1) v += a;
      else if (filter === 2) v += b;
      else if (filter === 3) v += (a + b) >> 1;
      else if (filter === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v += (pa <= pb && pa <= pc) ? a : (pb <= pc ? b : c); }
      cur[x] = v & 255;
    }
  }
  return { w, h, channels, data: out };
}
const px = (img, x, y) => { const i = (y * img.w + x) * img.channels; return [img.data[i], img.data[i + 1], img.data[i + 2]]; };
const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
const cr = (a, b) => { const l1 = lum(a), l2 = lum(b); return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05); };

/* ---- seeding ---- */
const seed = async (page) => page.evaluate(async () => {
  const open = indexedDB.open('PersonalTaskPlannerDB');
  const db = await new Promise((res, rej) => { open.onerror = () => rej(open.error); open.onsuccess = () => res(open.result); });
  const now = new Date().toISOString();
  const tx = db.transaction(['aiTeams', 'aiLeads', 'aiEmployees', 'chatThreads', 'chatMessages', 'chatTabs'], 'readwrite');
  tx.objectStore('aiTeams').put({ id: 'team-1', name: 'Nhóm một', leadId: 'lead-1', budgetTokens: 100000, createdAt: now, updatedAt: now });
  tx.objectStore('aiLeads').put({ id: 'lead-1', name: 'Lan', role: 'Lead', createdAt: now, updatedAt: now });
  tx.objectStore('aiEmployees').put({ id: 'emp-1', name: 'Minh', role: 'Dev', leadId: 'lead-1', createdAt: now, updatedAt: now });
  tx.objectStore('chatThreads').put({ id: 'thr-game-1', scopeKey: 'game:team-1', scopeType: 'game', entityId: 'team-1', title: 'AI Office', createdAt: now, updatedAt: now });
  const g = [
    { id: 'g1', role: 'user', content: 'Chuẩn bị báo cáo tuần này' },
    { id: 'g2', role: 'assistant', content: 'Báo cáo tuần đã xong, còn hoá đơn tháng 12.', agentId: 'lead-1' },
    { id: 'g3', role: 'assistant', content: 'Hoá đơn tháng 12 cần duyệt trước thứ Sáu.', agentId: 'lead-1' },
  ];
  for (const m of g) tx.objectStore('chatMessages').put({ ...m, threadId: 'thr-game-1', createdAt: now, updatedAt: now });
  tx.objectStore('chatThreads').put({ id: 'thr-global-1', scopeKey: 'global', scopeType: 'global', title: 'Chat', createdAt: now, updatedAt: now });
  tx.objectStore('chatTabs').put({ id: 'tab-global-1', threadId: 'thr-global-1', scopeKey: 'global', type: 'chat', title: 'Hội thoại chung', order: 1, active: true, createdAt: now, updatedAt: now });
  for (const m of [
    { id: 'd1', role: 'user', content: 'Lập kế hoạch cho hoá đơn tháng 12' },
    { id: 'd2', role: 'assistant', content: 'Đã xong báo cáo tuần' },
    { id: 'd3', role: 'user', content: 'Hoá đơn nào còn thiếu?' },
  ]) tx.objectStore('chatMessages').put({ ...m, threadId: 'thr-global-1', createdAt: now, updatedAt: now });
  await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
});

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

const launch = async (viewport, theme) => {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.addInitScript((t) => { try { window.localStorage.setItem('taskmate_theme', t); } catch {} }, theme);
  await page.goto(APP, { waitUntil: 'load' });
  // Wait until the app has created its schema (chatTabs appears only after Dexie opens).
  await page.waitForFunction(async () => {
    const open = indexedDB.open('PersonalTaskPlannerDB');
    const db = await new Promise((res, rej) => { open.onerror = () => rej(open.error); open.onsuccess = () => res(open.result); });
    const names = [...db.objectStoreNames];
    db.close();
    return names.includes('chatTabs') && names.includes('chatMessages');
  }, null, { timeout: 30000 });
  await page.waitForTimeout(1200);
  await seed(page);
  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(2600);
  return { ctx, page, errs };
};

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const report = {};

try {
  /* A. Badge: rendered-pixel contrast, both themes, 1280. */
  for (const theme of ['light', 'dark']) {
    const { ctx, page, errs } = await launch({ width: 1280, height: 900 }, theme);
    await openGame(page);
    const info = await page.evaluate(() => {
      const btn = document.querySelector('.ai-office-game__chat-open');
      const badge = btn?.closest('.ant-badge')?.querySelector('.ant-badge-count');
      if (!badge) return null;
      const r = badge.getBoundingClientRect();
      const stage = document.querySelector('.ai-office-game__stage')?.getBoundingClientRect();
      const bs = getComputedStyle(badge);
      return {
        rect: { x: r.x, y: r.y, w: r.width, h: r.height },
        text: badge.textContent,
        cssBg: bs.backgroundColor, cssColor: bs.color, fontSize: bs.fontSize,
        insideStage: stage ? (r.left >= stage.left && r.right <= stage.right && r.top >= stage.top && r.bottom <= stage.bottom) : null,
        stageRight: stage ? Math.round(stage.right) : null, badgeRight: Math.round(r.right),
      };
    });
    const shot = await page.screenshot({
      clip: { x: Math.max(0, info.rect.x - 2), y: Math.max(0, info.rect.y - 2), width: info.rect.w + 4, height: info.rect.h + 4 },
    });
    fs.writeFileSync(path.join(OUT, `v-badge-${theme}.png`), shot);
    const img = decodePng(shot);
    // Background: the most common colour (the pill fill). Ink: the pixel furthest from it.
    const freq = new Map();
    for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) {
      const p = px(img, x, y); const k = p.join(',');
      freq.set(k, (freq.get(k) ?? 0) + 1);
    }
    const sorted = [...freq.entries()].sort((a, b) => b[1] - a[1]);
    const bg = sorted[0][0].split(',').map(Number);
    let worst = null, worstCr = Infinity;
    for (const [k, count] of freq) {
      if (count < 6) continue; // ignore anti-alias fringes
      const p = k.split(',').map(Number);
      const ratio = cr(bg, p);
      if (ratio < worstCr) { worstCr = ratio; worst = p; }
    }
    report[`badge_${theme}`] = {
      ...info,
      pixelBg: bg,
      pixelInk: worst,
      pixelContrast: Number(worstCr.toFixed(2)),
      cssContrast: Number(cr(
        info.cssBg.match(/\d+/g).slice(0, 3).map(Number),
        info.cssColor.match(/\d+/g).slice(0, 3).map(Number)
      ).toFixed(2)),
      distinctColors: sorted.slice(0, 6),
      errors: errs,
    };
    await page.screenshot({ path: path.join(OUT, `v-game-${theme}.png`) });
    await ctx.close();
  }

  /* B. Search bar geometry: 1280 drawer, 900 drawer, 375 game modal. */
  const barProbe = async (page) => page.evaluate(() => {
    const bar = document.querySelector('[data-testid="transcript-search-bar"]');
    if (!bar) return { error: 'no bar' };
    const input = bar.querySelector('input');
    const ir = input.getBoundingClientRect();
    const br = bar.getBoundingClientRect();
    const countEl = bar.querySelector('[data-testid="transcript-search-count"]');
    const cr2 = countEl.getBoundingClientRect();
    const rowYs = new Set();
    for (const el of bar.querySelectorAll('input, button, [data-testid="transcript-search-count"]')) {
      const b = el.getBoundingClientRect();
      if (b.width > 0) rowYs.add(Math.round(b.y));
    }
    const btns = [...bar.querySelectorAll('button')].map((b) => {
      const r = b.getBoundingClientRect();
      return { label: b.getAttribute('aria-label'), x: Math.round(r.x), w: Math.round(r.width), y: Math.round(r.y) };
    });
    return {
      inputW: Math.round(ir.width),
      inputX: Math.round(ir.x),
      barW: Math.round(br.width),
      barH: Math.round(br.height),
      barRows: rowYs.size,
      countText: countEl.textContent,
      countW: Math.round(cr2.width),
      buttons: btns,
      overflowX: bar.scrollWidth - bar.clientWidth,
      inputCharsVisible: (() => { // how many placeholder chars fit at the input width
        const cs = getComputedStyle(input);
        const canvas = document.createElement('canvas');
        const ctx2 = canvas.getContext('2d');
        ctx2.font = `${cs.fontSize} ${cs.fontFamily}`;
        const text = input.getAttribute('placeholder') ?? '';
        const pad = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
        const avail = ir.width - pad - 4;
        let n = 0;
        for (let i = 1; i <= text.length; i++) if (ctx2.measureText(text.slice(0, i)).width <= avail) n = i;
        return { fits: n, total: text.length, text };
      })(),
    };
  });

  for (const theme of ['light']) {
    for (const [w, h, tag] of [[1280, 900, 'drawer1280'], [900, 700, 'drawer900']]) {
      const { ctx, page, errs } = await launch({ width: w, height: h }, theme);
      await page.evaluate(() => document.querySelector('[data-testid="stripe-btn-ai_chat"]')?.click());
      await page.waitForTimeout(1600);
      const empty = await barProbe(page);
      await page.evaluate(() => document.querySelector('[data-testid="transcript-search-bar"] input')?.focus());
      await page.keyboard.type('hoa don');
      await page.waitForTimeout(350);
      const typed = await barProbe(page);
      report[`${tag}_${theme}`] = { empty, typed, errors: errs };
      await page.screenshot({ path: path.join(OUT, `v-${tag}-${theme}.png`) });
      await ctx.close();
    }
  }
  {
    const { ctx, page, errs } = await launch({ width: 375, height: 812 }, 'light');
    await openGame(page);
    await page.evaluate(() => document.querySelector('.ai-office-game__chat-open')?.click());
    await page.waitForTimeout(900);
    const empty = await barProbe(page);
    await page.evaluate(() => document.querySelector('[data-testid="transcript-search-bar"] input')?.focus());
    await page.keyboard.type('hoa don');
    await page.waitForTimeout(350);
    const typed = await barProbe(page);
    report.game375 = { empty, typed, errors: errs };
    await page.screenshot({ path: path.join(OUT, 'v-game375.png') });
    await ctx.close();
  }

  /* C. Esc in game search no longer closes the modal; camera badge clipping at 3 widths. */
  {
    const { ctx, page, errs } = await launch({ width: 1280, height: 900 }, 'light');
    await openGame(page);
    await page.evaluate(() => document.querySelector('.ai-office-game__chat-open')?.click());
    await page.waitForTimeout(800);
    await page.evaluate(() => document.querySelector('[data-testid="transcript-search-bar"] input')?.focus());
    await page.keyboard.type('hoa don');
    await page.waitForTimeout(300);
    const before = await page.evaluate(() => ({
      modal: Boolean(document.querySelector('.ai-office-game__chat-modal')),
      value: document.querySelector('[data-testid="transcript-search-bar"] input')?.value,
      tinted: document.querySelectorAll('.ai-office-game__chat-msg[style*="inset"]').length,
    }));
    await page.keyboard.press('Escape');
    await page.waitForTimeout(350);
    const after = await page.evaluate(() => ({
      modal: Boolean(document.querySelector('.ai-office-game__chat-modal')),
      value: document.querySelector('[data-testid="transcript-search-bar"] input')?.value ?? null,
      tinted: document.querySelectorAll('.ai-office-game__chat-msg[style*="inset"]').length,
    }));
    report.gameEsc = { before, after, errors: errs };
    await ctx.close();
  }
  for (const w of [1280, 900, 480, 375]) {
    const { ctx, page, errs } = await launch({ width: w, height: w === 375 ? 812 : 900 }, 'light');
    await openGame(page);
    report[`camera${w}`] = await page.evaluate(() => {
      const stage = document.querySelector('.ai-office-game__stage')?.getBoundingClientRect();
      const btn = document.querySelector('.ai-office-game__chat-open');
      const badge = btn?.closest('.ant-badge')?.querySelector('.ant-badge-count');
      const br = btn?.getBoundingClientRect();
      const dr = badge?.getBoundingClientRect();
      const inside = (r) => Boolean(r && stage && r.left >= stage.left - 0.5 && r.right <= stage.right + 0.5 && r.top >= stage.top - 0.5 && r.bottom <= stage.bottom + 0.5);
      return {
        stage: stage ? { right: Math.round(stage.right), bottom: Math.round(stage.bottom) } : null,
        button: br ? { x: Math.round(br.x), right: Math.round(br.right), bottom: Math.round(br.bottom), insideStage: inside(br) } : null,
        badge: dr ? { x: Math.round(dr.x), right: Math.round(dr.right), bottom: Math.round(dr.bottom), insideStage: inside(dr), clippedRightPx: stage ? Math.max(0, Math.round(dr.right - stage.right)) : null } : null,
      };
    });
    report[`camera${w}`].errors = errs;
    await page.screenshot({ path: path.join(OUT, `v-camera-${w}.png`) });
    await ctx.close();
  }

  /* D. Highlight on a matched USER row (P3-M2) + interrupted tab (P3-M3) still as measured. */
  {
    const { ctx, page, errs } = await launch({ width: 1280, height: 900 }, 'light');
    await openGame(page);
    await page.evaluate(() => document.querySelector('.ai-office-game__chat-open')?.click());
    await page.waitForTimeout(800);
    const before = await page.evaluate(() => {
      const el = document.querySelector('.ai-office-game__chat-msg.user');
      return el ? getComputedStyle(el).backgroundColor : null;
    });
    await page.evaluate(() => document.querySelector('[data-testid="transcript-search-bar"] input')?.focus());
    await page.keyboard.type('bao cao');
    await page.waitForTimeout(350);
    report.userRowMatch = {
      before,
      after: await page.evaluate(() => [...document.querySelectorAll('.ai-office-game__chat-msg')].map((el) => ({
        cls: el.className, bg: getComputedStyle(el).backgroundColor, shadow: getComputedStyle(el).boxShadow,
      }))),
      errors: errs,
    };
    await ctx.close();
  }
  {
    const { ctx, page, errs } = await launch({ width: 1280, height: 900 }, 'light');
    await page.evaluate(async () => {
      const open = indexedDB.open('PersonalTaskPlannerDB');
      const db = await new Promise((res, rej) => { open.onerror = () => rej(open.error); open.onsuccess = () => res(open.result); });
      const now = new Date().toISOString();
      const tx = db.transaction(['chatTabs'], 'readwrite');
      tx.objectStore('chatTabs').put({ id: 'tab-global-1', threadId: 'thr-global-1', scopeKey: 'global', type: 'chat', title: 'Hội thoại chung', order: 1, active: true, createdAt: now, updatedAt: now, checkpoint: { requestId: '11111111-1111-4111-8111-111111111111', step: 'streaming', startedAt: now, status: 'interrupted' } });
      await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
    });
    await page.reload({ waitUntil: 'load' });
    await page.waitForTimeout(2600);
    await page.evaluate(() => document.querySelector('[data-testid="stripe-btn-ai_chat"]')?.click());
    await page.waitForTimeout(1800);
    report.interruptedTab = await page.evaluate(() => {
      const tab = [...document.querySelectorAll('[role="tab"]')].find((el) => /Hội thoại/.test(el.textContent ?? ''));
      const alertCount = document.querySelectorAll('.ant-alert').length;
      return {
        ariaLabel: tab?.getAttribute('aria-label') ?? null,
        visibleText: (tab?.textContent ?? '').trim(),
        titleAttr: tab?.getAttribute('title') ?? null,
        alertCount,
        hasTiepTuc: /Tiếp tục/.test(document.body.innerText),
        hasDaHieu: /Đã hiểu/.test(document.body.innerText),
      };
    });
    report.interruptedTab.errors = errs;
    await page.screenshot({ path: path.join(OUT, 'v-interrupted-tab.png') });
    await ctx.close();
  }
} finally {
  await browser.close();
  server.close();
}

fs.writeFileSync(path.join(OUT, 'v-report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
