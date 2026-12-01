// Đợt sau chốt: (1) camera bar + minimap ở 1280/1440/1680 light+dark; (2) nút bỏ dấu gián đoạn trên tab.
import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const DIST = process.argv[2]; const OUT = process.argv[3]; const TAG = process.argv[4] || 'head';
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

const seedGame = (page) => page.evaluate(async () => {
  const open = indexedDB.open('PersonalTaskPlannerDB');
  const db = await new Promise((res, rej) => { open.onerror = () => rej(open.error); open.onsuccess = () => res(open.result); });
  const now = new Date().toISOString();
  const stores = ['aiTeams', 'aiLeads', 'aiEmployees', 'chatThreads', 'chatMessages'].filter((s) => db.objectStoreNames.contains(s));
  const tx = db.transaction(stores, 'readwrite');
  tx.objectStore('aiTeams').put({ id: 'team-1', name: 'Nhóm một', leadId: 'lead-1', budgetTokens: 100000, createdAt: now, updatedAt: now });
  tx.objectStore('aiLeads').put({ id: 'lead-1', name: 'Lan', role: 'Lead', createdAt: now, updatedAt: now });
  if (db.objectStoreNames.contains('aiEmployees')) tx.objectStore('aiEmployees').put({ id: 'emp-1', name: 'Minh', role: 'Dev', leadId: 'lead-1', createdAt: now, updatedAt: now });
  tx.objectStore('chatThreads').put({ id: 'thr-game-1', scopeKey: 'game:team-1', scopeType: 'game', entityId: 'team-1', title: 'AI Office', createdAt: now, updatedAt: now });
  tx.objectStore('chatMessages').put({ id: 'g2', role: 'assistant', content: 'Báo cáo tuần đã xong.', agentId: 'lead-1', threadId: 'thr-game-1', createdAt: now, updatedAt: now });
  await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
});

const seedTabsInterrupted = (page) => page.evaluate(async () => {
  const open = indexedDB.open('PersonalTaskPlannerDB');
  const db = await new Promise((res, rej) => { open.onerror = () => rej(open.error); open.onsuccess = () => res(open.result); });
  const now = new Date().toISOString();
  const tx = db.transaction(['chatThreads', 'chatMessages', 'chatTabs'], 'readwrite');
  tx.objectStore('chatThreads').put({ id: 'thr-A', scopeKey: 'global', scopeType: 'global', title: 'Chat', createdAt: now, updatedAt: now });
  // `chatThreads.scopeKey` is UNIQUE: extra threads key as `${scope}:chat:${id}` (see chatTabRepo.ensureOrdinaryThread).
  tx.objectStore('chatThreads').put({ id: 'thr-B', scopeKey: 'global:chat:thr-B', scopeType: 'global', title: 'Chat 2', createdAt: now, updatedAt: now });
  tx.objectStore('chatTabs').put({ id: 'tab-A', threadId: 'thr-A', scopeKey: 'global', type: 'chat', title: 'Hội thoại chung', order: 1, active: true, createdAt: now, updatedAt: now,
    checkpoint: { requestId: '11111111-1111-4111-8111-111111111111', step: 'streaming', startedAt: now, status: 'interrupted' } });
  tx.objectStore('chatTabs').put({ id: 'tab-B', threadId: 'thr-B', scopeKey: 'global', type: 'chat', title: 'Hội thoại hai', order: 2, active: false, createdAt: now, updatedAt: now });
  tx.objectStore('chatMessages').put({ id: 'd1', role: 'user', content: 'Việc sẽ bị cắt', threadId: 'thr-A', createdAt: now, updatedAt: now });
  await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
});

const launch = async (viewport, theme) => {
  const ctx = await browser.newContext({ viewport });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.addInitScript((t) => { try { localStorage.setItem('taskmate_theme', t); } catch {} }, theme);
  await page.goto(APP, { waitUntil: 'load' });
  await page.waitForFunction(async () => {
    const o = indexedDB.open('PersonalTaskPlannerDB');
    const d = await new Promise((res, rej) => { o.onerror = () => rej(o.error); o.onsuccess = () => res(o.result); });
    const n = [...d.objectStoreNames]; d.close();
    return n.includes('chatTabs');
  }, null, { timeout: 30000 });
  await page.waitForTimeout(900);
  return { ctx, page, errs };
};

const openGame = async (page) => {
  await page.evaluate(() => { [...document.querySelectorAll('button,[role="button"]')].find((b) => /AI Staff|Nhân sự AI/i.test(b.getAttribute('aria-label') || b.getAttribute('title') || ''))?.click(); });
  await page.waitForTimeout(1200);
  await page.evaluate(() => { [...document.querySelectorAll('button,[role="button"]')].find((b) => /Mở AI Office 3D/i.test(b.getAttribute('aria-label') || ''))?.click(); });
  await page.waitForTimeout(3000);
};

const cameraProbe = (page) => page.evaluate(() => {
  const stage = document.querySelector('.ai-office-game__stage')?.getBoundingClientRect();
  const row = document.querySelector('.ai-office-game__camera');
  const mini = document.querySelector('.ai-office-game__minimap');
  if (!stage || !row) return { error: 'missing' };
  const rr = row.getBoundingClientRect();
  const nodes = [...row.querySelectorAll('button, .ant-badge, .ai-office-game__time-pill, .ai-office-game__camera-note')];
  const items = nodes.map((el) => {
    const b = el.getBoundingClientRect();
    const cx = b.x + b.width / 2, cy = b.y + b.height / 2;
    const top = (cx >= 0 && cy >= 0 && cx < innerWidth && cy < innerHeight) ? document.elementFromPoint(cx, cy) : null;
    const cs = getComputedStyle(el);
    return {
      label: (el.textContent ?? '').trim().slice(0, 16) || el.getAttribute('aria-label'),
      left: Math.round(b.left), right: Math.round(b.right), top: Math.round(b.top), bottom: Math.round(b.bottom), w: Math.round(b.width), h: Math.round(b.height),
      outL: Math.round(Math.max(0, stage.left - b.left)), outR: Math.round(Math.max(0, b.right - stage.right)),
      outT: Math.round(Math.max(0, stage.top - b.top)), outB: Math.round(Math.max(0, b.bottom - stage.bottom)),
      hit: Boolean(top && (el === top || el.contains(top))),
      hitIs: top ? (top.className?.toString().slice(0, 40) || top.tagName) : null,
      textClipped: el.scrollWidth > el.clientWidth + 1,
      fontSize: cs.fontSize,
    };
  });
  // Horizontal gaps between consecutive controls on the same line.
  const byLine = new Map();
  for (const it of items) {
    const k = it.top;
    (byLine.get(k) ?? byLine.set(k, []).get(k)).push(it);
  }
  const gaps = [];
  for (const [y, list] of byLine) {
    list.sort((a, b) => a.left - b.left);
    for (let i = 1; i < list.length; i++) {
      const prev = list[i - 1], cur = list[i];
      const g = cur.left - prev.right;
      if (g < 4) gaps.push({ y, a: prev.label, b: cur.label, gap: g });
    }
  }
  return {
    stage: { left: Math.round(stage.left), right: Math.round(stage.right), top: Math.round(stage.top), bottom: Math.round(stage.bottom), w: Math.round(stage.width), h: Math.round(stage.height) },
    camera: { left: Math.round(rr.left), right: Math.round(rr.right), w: Math.round(rr.width), h: Math.round(rr.height), rows: new Set(items.map((i) => i.top)).size,
      overflowX: row.scrollWidth - row.clientWidth, wrap: getComputedStyle(row).flexWrap, maxWidth: getComputedStyle(row).maxWidth },
    minimap: mini ? (() => { const m = mini.getBoundingClientRect(); return { left: Math.round(m.left), right: Math.round(m.right), bottom: Math.round(m.bottom),
      outR: Math.round(Math.max(0, m.right - stage.right)), outB: Math.round(Math.max(0, m.bottom - stage.bottom)), display: getComputedStyle(mini).display }; })() : null,
    controls: items.length,
    notClickable: items.filter((i) => !i.hit).map((i) => i.label),
    outsideStage: items.filter((i) => i.outL || i.outR || i.outT || i.outB).map((i) => ({ label: i.label, outL: i.outL, outR: i.outR, outT: i.outT, outB: i.outB })),
    clippedText: items.filter((i) => i.textClipped).map((i) => i.label),
    touching: gaps,
    items,
  };
});

const report = {};
try {
  // ---------- 1. Camera + minimap: 1280/1440/1680 × light/dark ----------
  for (const theme of ['light', 'dark']) {
    for (const w of [1280, 1440, 1680]) {
      const { ctx, page, errs } = await launch({ width: w, height: 900 }, theme);
      await seedGame(page);
      await page.reload({ waitUntil: 'load' }); await page.waitForTimeout(2600);
      await openGame(page);
      report[`camera_${w}_${theme}`] = { ...(await cameraProbe(page)), errors: errs };
      await page.screenshot({ path: path.join(OUT, `cam-${TAG}-${w}-${theme}.png`) });
      await ctx.close();
    }
  }

  // ---------- 2. Tab dismiss button: 1280 × light/dark ----------
  for (const theme of ['light', 'dark']) {
    const { ctx, page, errs } = await launch({ width: 1280, height: 900 }, theme);
    await seedTabsInterrupted(page);
    await page.reload({ waitUntil: 'load' }); await page.waitForTimeout(2600);
    await page.evaluate(() => document.querySelector('[data-testid="stripe-btn-ai_chat"]')?.click());
    await page.waitForTimeout(1800);

    const geom = await page.evaluate(() => {
      const tabs = [...document.querySelectorAll('[role="tab"]')].filter((t) => t.id.startsWith('chat-tab-'));
      const target = tabs.find((t) => /Hội thoại chung/.test(t.textContent ?? ''));
      if (!target) return { error: 'no interrupted tab' };
      const dismiss = target.querySelector('button[aria-label^="Bỏ dấu gián đoạn"]');
      const close = [...target.querySelectorAll('button')].find((b) => /^Đóng /.test(b.getAttribute('aria-label') || ''));
      const rect = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return { left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), bottom: Math.round(r.bottom), w: Math.round(r.width), h: Math.round(r.height) }; };
      const dr = rect(dismiss); const cr = rect(close);
      const distance = dr && cr ? Math.round(cr.left - dr.right) : null;
      return {
        activeTabId: target.id, activeSelected: target.getAttribute('aria-selected'),
        tabAria: target.getAttribute('aria-label'),
        dismiss: dismiss ? { rect: dr, ariaLabel: dismiss.getAttribute('aria-label'), title: dismiss.getAttribute('title'), tabIndex: dismiss.tabIndex,
          outline: getComputedStyle(dismiss).outlineStyle, focusVisible: (() => { try { return dismiss.matches(':focus-visible'); } catch { return null; } })() } : null,
        close: close ? { rect: cr, ariaLabel: close.getAttribute('aria-label'), tabIndex: close.tabIndex } : null,
        gapBetweenTwoX: distance,
        meets24: dr ? (dr.w >= 24 && dr.h >= 24) : null,
        meets44: dr ? (dr.w >= 44 && dr.h >= 44) : null,
      };
    });
    report[`tab_${theme}`] = { geom, errors: errs };
    await page.screenshot({ path: path.join(OUT, `tab-${TAG}-${theme}.png`) });

    // Real mouse click on the dismiss: tab must NOT change, marker must clear.
    const box = await page.evaluate(() => {
      const btn = document.querySelector('[role="tab"] button[aria-label^="Bỏ dấu gián đoạn"]');
      if (!btn) return null;
      const r = btn.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    });
    if (box) {
      const activeBefore = await page.evaluate(() => document.querySelector('[role="tab"][aria-selected="true"]')?.id);
      await page.mouse.click(box.x, box.y);
      await page.waitForTimeout(700);
      report[`tab_${theme}`].clickResult = await page.evaluate(async (activeBefore) => {
        const activeAfter = document.querySelector('[role="tab"][aria-selected="true"]')?.id;
        const btnGone = !document.querySelector('[role="tab"] button[aria-label^="Bỏ dấu gián đoạn"]');
        const o = indexedDB.open('PersonalTaskPlannerDB');
        const db = await new Promise((res, rej) => { o.onerror = () => rej(o.error); o.onsuccess = () => res(o.result); });
        const tab = await new Promise((res) => { const r = db.transaction('chatTabs').objectStore('chatTabs').get('tab-A'); r.onsuccess = () => res(r.result); });
        db.close();
        return { activeBefore, activeAfter, tabSwitched: activeBefore !== activeAfter, btnGone, checkpoint: tab?.checkpoint ?? null };
      }, activeBefore);
    }

    // Keyboard: reach, focus ring, Enter / Space.
    await page.evaluate(() => document.querySelector('[role="tab"][aria-selected="true"]')?.focus());
    const kb = { steps: [] };
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press('Tab');
      const st = await page.evaluate(() => {
        const el = document.activeElement;
        const cs = el ? getComputedStyle(el) : null;
        return {
          tag: el?.tagName, aria: el?.getAttribute?.('aria-label') ?? null, cls: el?.className?.toString?.().slice(0, 30),
          outline: cs ? `${cs.outlineStyle} ${cs.outlineWidth} ${cs.outlineColor}` : null,
          boxShadow: cs?.boxShadow ?? null,
          focusVisible: (() => { try { return el?.matches(':focus-visible'); } catch { return null; } })(),
          rect: el ? (() => { const r = el.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height) }; })() : null,
        };
      });
      kb.steps.push(st);
      if (st.aria && st.aria.startsWith('Bỏ dấu gián đoạn')) break;
    }
    const reached = kb.steps.some((s) => s.aria && s.aria.startsWith('Bỏ dấu gián đoạn'));
    if (reached) {
      // Enter
      await page.keyboard.press('Enter');
      await page.waitForTimeout(600);
      kb.enterCleared = await page.evaluate(() => !document.querySelector('[role="tab"] button[aria-label^="Bỏ dấu gián đoạn"]'));
      kb.enterTabSwitched = await page.evaluate(() => document.querySelector('[role="tab"][aria-selected="true"]')?.id !== 'chat-tab-tab-A');
    }
    report[`tab_${theme}`].keyboard = { reached, ...kb };

    // Arrow navigation still works on the tablist.
    const arrow = await page.evaluate(() => {
      const first = document.querySelector('[role="tab"][aria-selected="true"]');
      first?.focus();
      return document.activeElement?.id;
    });
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(250);
    report[`tab_${theme}`].arrows = {
      start: arrow,
      afterRight: await page.evaluate(() => document.activeElement?.id),
      bodyHasInterrupted: await page.evaluate(() => /Bị gián đoạn/.test(document.body.innerText)),
    };
    await ctx.close();
  }
} finally { await browser.close(); server.close(); }
fs.writeFileSync(path.join(OUT, `u-${TAG}.json`), JSON.stringify(report, null, 2));
for (const [k, v] of Object.entries(report)) {
  if (k.startsWith('camera_')) {
    console.log(k, 'camera', JSON.stringify(v.camera), 'minimap', JSON.stringify(v.minimap));
    console.log('   outside', JSON.stringify(v.outsideStage), 'notClick', JSON.stringify(v.notClickable), 'clipped', JSON.stringify(v.clippedText), 'touching', JSON.stringify(v.touching));
  } else if (k.startsWith('tab_')) {
    console.log(k, 'geom', JSON.stringify(v.geom?.dismiss), 'close', JSON.stringify(v.geom?.close), 'gapX', v.geom?.gapBetweenTwoX, 'meets24', v.geom?.meets24, 'meets44', v.geom?.meets44);
    if (v.clickResult) console.log('   click', JSON.stringify(v.clickResult));
    if (v.keyboard) console.log('   keyboard reached', v.keyboard.reached, 'steps', JSON.stringify(v.keyboard.steps.map((s) => s.aria ?? s.tag)), 'enterCleared', v.keyboard.enterCleared, 'enterTabSwitched', v.keyboard.enterTabSwitched);
    if (v.arrows) console.log('   arrows', JSON.stringify(v.arrows));
  }
}
