// Phase 3 UI/UX probe: game chat badge/search, drawer search, interrupted banner, highlight contrast.
import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const argv = process.argv.slice(2);
const arg = (n, d) => { const i = argv.indexOf(`--${n}`); return i >= 0 && argv[i + 1] ? argv[i + 1] : d; };
const DIST = arg('dist');
const OUT = arg('out');
if (!DIST || !OUT) { console.error('usage: p3-probe.mjs --dist <dir> --out <dir>'); process.exit(2); }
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

const GAME_ROWS = [
  { id: 'g1', role: 'user', content: 'Chuẩn bị báo cáo tuần này' },
  { id: 'g2', role: 'assistant', content: 'Báo cáo tuần đã xong, còn hoá đơn tháng 12.', agentId: 'lead-1' },
  { id: 'g3', role: 'assistant', content: 'Hoá đơn tháng 12 cần duyệt trước thứ Sáu.', agentId: 'lead-1' },
  { id: 'g4', role: 'user', content: 'Cảm ơn, kiểm tra giúp tôi.' },
  { id: 'g5', role: 'assistant', content: 'Đã kiểm tra xong. Hoá đơn khớp sổ.', agentId: 'lead-1' },
];

async function seed(page, { checkpoint } = {}) {
  await page.evaluate(async ({ messages, checkpoint }) => {
    const open = indexedDB.open('PersonalTaskPlannerDB');
    const db = await new Promise((res, rej) => { open.onerror = () => rej(open.error); open.onsuccess = () => res(open.result); });
    const now = new Date().toISOString();
    const stores = ['aiTeams', 'aiLeads', 'aiEmployees', 'chatThreads', 'chatMessages', 'chatTabs'];
    const tx = db.transaction(stores, 'readwrite');
    tx.objectStore('aiTeams').put({ id: 'team-1', name: 'Nhóm một', leadId: 'lead-1', budgetTokens: 100000, createdAt: now, updatedAt: now });
    tx.objectStore('aiLeads').put({ id: 'lead-1', name: 'Lan', role: 'Lead', createdAt: now, updatedAt: now });
    tx.objectStore('aiEmployees').put({ id: 'emp-1', name: 'Minh', role: 'Dev', leadId: 'lead-1', createdAt: now, updatedAt: now });
    tx.objectStore('chatThreads').put({ id: 'thr-game-1', scopeKey: 'game:team-1', scopeType: 'game', entityId: 'team-1', title: 'AI Office', createdAt: now, updatedAt: now });
    for (const m of messages) {
      tx.objectStore('chatMessages').put({ ...m, threadId: 'thr-game-1', createdAt: now, updatedAt: now });
    }
    // Global drawer thread + tab (checkpoint optional).
    tx.objectStore('chatThreads').put({ id: 'thr-global-1', scopeKey: 'global', scopeType: 'global', title: 'Chat', createdAt: now, updatedAt: now });
    const tab = {
      id: 'tab-global-1', threadId: 'thr-global-1', scopeKey: 'global', type: 'chat',
      title: 'Hội thoại chung', order: 1, active: true, createdAt: now, updatedAt: now,
    };
    if (checkpoint) tab.checkpoint = checkpoint;
    tx.objectStore('chatTabs').put(tab);
    const globalMsgs = [
      { id: 'd1', role: 'user', content: 'Lập kế hoạch cho hoá đơn tháng 12', createdAt: now },
      { id: 'd2', role: 'assistant', content: 'Đã xong báo cáo tuần', createdAt: now },
      { id: 'd3', role: 'user', content: 'Hoá đơn nào còn thiếu?', createdAt: now },
      { id: 'd4', role: 'assistant', content: 'Không liên quan', createdAt: now },
    ];
    for (const m of globalMsgs) {
      tx.objectStore('chatMessages').put({ ...m, threadId: 'thr-global-1', updatedAt: now });
    }
    await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
  }, { messages: GAME_ROWS, checkpoint });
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

async function openDrawer(page) {
  await page.evaluate(() => document.querySelector('[data-testid="stripe-btn-ai_chat"]')?.click());
  await page.waitForTimeout(1500);
}

const newPage = async (viewport, theme) => {
  const ctx = await browser.newContext({ viewport });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.addInitScript((t) => {
    try { window.localStorage.setItem('taskmate_theme', t); } catch {}
  }, theme);
  await page.goto(APP, { waitUntil: 'load' });
  await page.waitForTimeout(3000);
  return { ctx, page, errs };
};

try {
  // ---------- A. Game: chat button + badge ----------
  for (const theme of ['light', 'dark']) {
    const { ctx, page, errs } = await newPage({ width: 1280, height: 900 }, theme);
    await seed(page);
    await page.reload({ waitUntil: 'load' });
    await page.waitForTimeout(2600);
    await openGame(page);

    const btnState = await page.evaluate(() => {
      const btn = document.querySelector('.ai-office-game__chat-open');
      if (!btn) return { error: 'no chat button' };
      const b = btn.getBoundingClientRect();
      const badge = btn.closest('.ant-badge')?.querySelector('.ant-badge-count');
      const br = badge?.getBoundingClientRect();
      const cs = badge ? getComputedStyle(badge) : null;
      return {
        ariaLabel: btn.getAttribute('aria-label'),
        text: btn.textContent,
        rect: { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) },
        badgeText: badge?.textContent ?? null,
        badgeVisible: br ? br.width > 0 && br.height > 0 : false,
        badgeRect: br ? { x: Math.round(br.x), y: Math.round(br.y), w: Math.round(br.width), h: Math.round(br.height) } : null,
        badgeStyle: cs ? { bg: cs.backgroundColor, color: cs.color, fontSize: cs.fontSize } : null,
      };
    });
    report[`${theme}_chatButton`] = btnState;
    await page.screenshot({ path: path.join(OUT, `p3-game-badge-${theme}.png`) });

    // Open modal, search inside channel.
    await page.evaluate(() => document.querySelector('.ai-office-game__chat-open')?.click());
    await page.waitForTimeout(900);
    await page.screenshot({ path: path.join(OUT, `p3-game-modal-${theme}.png`) });

    const searchBar = await page.evaluate(() => {
      const bar = document.querySelector('[data-testid="transcript-search-bar"]');
      if (!bar) return { error: 'no search bar' };
      const input = bar.querySelector('input');
      const btns = [...bar.querySelectorAll('button')].map((b) => ({ label: b.getAttribute('aria-label'), disabled: b.disabled }));
      const br = bar.getBoundingClientRect();
      const modal = document.querySelector('.ai-office-game__chat-modal')?.getBoundingClientRect();
      return {
        inputCount: bar.querySelectorAll('input').length,
        inputAria: input?.getAttribute('aria-label'),
        placeholder: input?.getAttribute('placeholder'),
        count: bar.querySelector('[data-testid="transcript-search-count"]')?.textContent ?? null,
        buttons: btns,
        rect: { x: Math.round(br.x), y: Math.round(br.y), w: Math.round(br.width), h: Math.round(br.height) },
        modalWidth: modal ? Math.round(modal.width) : null,
        overflowX: bar.scrollWidth - bar.clientWidth,
      };
    });
    report[`${theme}_gameSearchEmpty`] = searchBar;

    // Type with diacritics-free query; check count + disabled + focus.
    await page.evaluate(() => {
      const input = document.querySelector('[data-testid="transcript-search-bar"] input');
      input?.focus();
    });
    await page.keyboard.type('hoa don');
    await page.waitForTimeout(400);
    const typed = await page.evaluate(() => {
      const bar = document.querySelector('[data-testid="transcript-search-bar"]');
      const countEl = bar.querySelector('[data-testid="transcript-search-count"]');
      const input = bar.querySelector('input');
      const matches = [...document.querySelectorAll('.ai-office-game__chat-msg')]
        .filter((el) => el.style.boxShadow && el.style.boxShadow.includes('inset'))
        .map((el) => ({ id: el.getAttribute('data-chat-message-id'), active: el.getAttribute('data-search-active'), bg: el.style.background, shadow: el.style.boxShadow, textColor: getComputedStyle(el).color }));
      return {
        inputValue: input?.value,
        count: countEl?.textContent,
        ariaLive: countEl?.getAttribute('aria-live'),
        focusOnInput: document.activeElement === input,
        matches,
        buttons: [...bar.querySelectorAll('button')].map((b) => ({ label: b.getAttribute('aria-label'), disabled: b.disabled })),
        outline: (() => { const cs = getComputedStyle(input); return { outlineStyle: cs.outlineStyle, outlineWidth: cs.outlineWidth, borderColor: cs.borderColor }; })(),
      };
    });
    report[`${theme}_gameSearchTyped`] = typed;
    await page.screenshot({ path: path.join(OUT, `p3-game-search-${theme}.png`) });

    // Enter / Shift+Enter / Escape keyboard path.
    await page.keyboard.press('Enter');
    await page.waitForTimeout(250);
    const afterEnter = await page.evaluate(() => ({
      count: document.querySelector('[data-testid="transcript-search-count"]')?.textContent,
      active: [...document.querySelectorAll('.ai-office-game__chat-msg[data-search-active="true"]')].map((el) => el.getAttribute('data-chat-message-id')),
      activeShadow: document.querySelector('.ai-office-game__chat-msg[data-search-active="true"]')?.style.boxShadow ?? null,
      activeBg: document.querySelector('.ai-office-game__chat-msg[data-search-active="true"]')?.style.background ?? null,
    }));
    report[`${theme}_gameSearchEnter`] = afterEnter;
    await page.screenshot({ path: path.join(OUT, `p3-game-search-active-${theme}.png`) });
    await page.keyboard.press('Shift+Enter');
    await page.waitForTimeout(200);
    report[`${theme}_gameSearchShiftEnter`] = await page.evaluate(() => ({
      count: document.querySelector('[data-testid="transcript-search-count"]')?.textContent,
      active: [...document.querySelectorAll('.ai-office-game__chat-msg[data-search-active="true"]')].map((el) => el.getAttribute('data-chat-message-id')),
    }));
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    report[`${theme}_gameSearchEscape`] = await page.evaluate(() => ({
      barStillThere: Boolean(document.querySelector('[data-testid="transcript-search-bar"]')),
      count: document.querySelector('[data-testid="transcript-search-count"]')?.textContent ?? null,
      tinted: document.querySelectorAll('.ai-office-game__chat-msg[style*="inset"]').length,
    }));
    report[`${theme}_gameErrors`] = errs;
    await ctx.close();
  }

  // ---------- B. Game camera row at narrow viewport ----------
  {
    const { ctx, page, errs } = await newPage({ width: 375, height: 812 }, 'light');
    await seed(page);
    await page.reload({ waitUntil: 'load' });
    await page.waitForTimeout(2600);
    await openGame(page);
    const camera = await page.evaluate(() => {
      const row = document.querySelector('.ai-office-game__camera');
      if (!row) return { error: 'no camera row' };
      const r = row.getBoundingClientRect();
      const items = [...row.children].map((el) => {
        const b = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return { cls: el.className?.toString().slice(0, 40) || el.tagName, x: Math.round(b.x), right: Math.round(b.right), w: Math.round(b.width), display: cs.display, text: (el.textContent ?? '').slice(0, 20) };
      });
      const chatBtn = document.querySelector('.ai-office-game__chat-open')?.getBoundingClientRect();
      return {
        row: { x: Math.round(r.x), right: Math.round(r.right), w: Math.round(r.width), y: Math.round(r.y) },
        stageWidth: Math.round(document.querySelector('.ai-office-game__stage')?.getBoundingClientRect().width ?? 0),
        overflowX: row.scrollWidth - row.clientWidth,
        items,
        chatBtn: chatBtn ? { x: Math.round(chatBtn.x), right: Math.round(chatBtn.right) } : null,
        viewport: window.innerWidth,
      };
    });
    report.camera375 = camera;
    await page.screenshot({ path: path.join(OUT, 'p3-game-camera-375.png') });
    report.camera375Errors = errs;
    await ctx.close();
  }

  // ---------- C. Drawer: search bar + highlight contrast ----------
  for (const theme of ['light', 'dark']) {
    const { ctx, page, errs } = await newPage({ width: 1280, height: 900 }, theme);
    await seed(page);
    await page.reload({ waitUntil: 'load' });
    await page.waitForTimeout(2600);
    await openDrawer(page);

    const drawerSearch = await page.evaluate(() => {
      const bar = document.querySelector('[data-testid="transcript-search-bar"]');
      if (!bar) return { error: 'no search bar' };
      const br = bar.getBoundingClientRect();
      const input = bar.querySelector('input');
      const cs = input ? getComputedStyle(input) : null;
      return {
        inputAria: input?.getAttribute('aria-label'),
        placeholder: input?.getAttribute('placeholder'),
        rect: { x: Math.round(br.x), y: Math.round(br.y), w: Math.round(br.width), h: Math.round(br.height) },
        style: cs ? { fontSize: cs.fontSize, color: cs.color, background: cs.backgroundColor, borderColor: cs.borderColor } : null,
        count: bar.querySelector('[data-testid="transcript-search-count"]')?.textContent ?? null,
        buttons: [...bar.querySelectorAll('button')].map((b) => ({ label: b.getAttribute('aria-label'), disabled: b.disabled })),
      };
    });
    report[`${theme}_drawerSearchEmpty`] = drawerSearch;

    await page.evaluate(() => document.querySelector('[data-testid="transcript-search-bar"] input')?.focus());
    await page.keyboard.type('hoa don');
    await page.waitForTimeout(400);
    const drawerTyped = await page.evaluate(() => {
      const bar = document.querySelector('[data-testid="transcript-search-bar"]');
      const rows = [...document.querySelectorAll('[data-search-match="true"]')].map((el) => {
        const rowCs = getComputedStyle(el);
        const bubble = el.querySelector('[class*="ant-"]') ?? el.firstElementChild;
        return {
          id: el.getAttribute('data-chat-message-id'),
          background: rowCs.backgroundColor,
          boxShadow: rowCs.boxShadow,
          textColor: rowCs.color,
          childShadow: bubble ? getComputedStyle(bubble).boxShadow : null,
        };
      });
      return {
        count: bar.querySelector('[data-testid="transcript-search-count"]')?.textContent,
        rows,
        buttons: [...bar.querySelectorAll('button')].map((b) => ({ label: b.getAttribute('aria-label'), disabled: b.disabled })),
      };
    });
    report[`${theme}_drawerSearchTyped`] = drawerTyped;
    await page.screenshot({ path: path.join(OUT, `p3-drawer-search-${theme}.png`) });

    await page.keyboard.press('Enter');
    await page.waitForTimeout(300);
    const active = await page.evaluate(() => {
      const rows = [...document.querySelectorAll('[data-search-match="true"]')].map((el) => {
        const bubble = el.querySelector('.ant-typography, [style*="box-shadow"]') ?? el.firstElementChild;
        return {
          id: el.getAttribute('data-chat-message-id'),
          rowShadow: getComputedStyle(el).boxShadow,
          bubbleShadow: bubble ? getComputedStyle(bubble).boxShadow : null,
        };
      });
      return { count: document.querySelector('[data-testid="transcript-search-count"]')?.textContent, rows };
    });
    report[`${theme}_drawerSearchActive`] = active;
    await page.screenshot({ path: path.join(OUT, `p3-drawer-search-active-${theme}.png`) });
    report[`${theme}_drawerErrors`] = errs;
    await ctx.close();
  }

  // ---------- D. Interrupted banner (checkpoint on a remount) ----------
  for (const theme of ['light', 'dark']) {
    const { ctx, page, errs } = await newPage({ width: 1280, height: 900 }, theme);
    await seed(page, {
      checkpoint: {
        requestId: '11111111-1111-4111-8111-111111111111',
        step: 'streaming',
        startedAt: new Date().toISOString(),
        status: 'interrupted',
      },
    });
    await page.reload({ waitUntil: 'load' });
    await page.waitForTimeout(2600);
    await openDrawer(page);
    await page.waitForTimeout(1200);

    const banner = await page.evaluate(() => {
      const alerts = [...document.querySelectorAll('.ant-alert')].map((el) => ({
        type: [...el.classList].find((c) => c.startsWith('ant-alert-')),
        text: (el.textContent ?? '').replace(/\s+/g, ' ').trim(),
        rect: (() => { const b = el.getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) }; })(),
        buttons: [...el.querySelectorAll('button')].map((b) => b.textContent?.trim()),
      }));
      const tab = document.querySelector('[role="tab"]');
      return {
        alerts,
        tabAria: tab?.getAttribute('aria-label') ?? null,
        tabBadge: tab?.querySelector('.ant-badge-status-dot')?.className ?? null,
        bodyHasBannerText: /gián đoạn/i.test(document.body.innerText),
      };
    });
    report[`${theme}_banner`] = banner;
    await page.screenshot({ path: path.join(OUT, `p3-banner-${theme}.png`) });
    report[`${theme}_bannerErrors`] = errs;
    await ctx.close();
  }
} finally {
  await browser.close();
  server.close();
}

fs.writeFileSync(path.join(OUT, 'p3-report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
