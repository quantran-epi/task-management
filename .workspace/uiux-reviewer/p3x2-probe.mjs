// Corrected: camera nested-node filter; tab dismiss focus/keyboard/click measured against real chat tabs.
import { chromium } from 'playwright';
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const DIST = process.argv[2]; const OUT = process.argv[3]; const TAG = process.argv[4] || 'h';
fs.mkdirSync(OUT, { recursive: true });
const BASE = '/task-management/';
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const server = http.createServer((req, res) => { let rel = decodeURIComponent(req.url.split('?')[0]); if (!rel.startsWith(BASE)) return res.writeHead(404).end('x'); rel = rel.slice(BASE.length) || 'index.html'; if (rel.endsWith('/')) rel += 'index.html'; fs.readFile(path.join(DIST, rel), (err, buf) => { if (err) return res.writeHead(404).end('x'); res.writeHead(200, { 'content-type': MIME[path.extname(rel)] ?? 'application/octet-stream' }).end(buf); }); });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const APP = `http://127.0.0.1:${server.address().port}${BASE}`;
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const seedGame = (page) => page.evaluate(async () => {
  const o = indexedDB.open('PersonalTaskPlannerDB');
  const db = await new Promise((res, rej) => { o.onerror = () => rej(o.error); o.onsuccess = () => res(o.result); });
  const now = new Date().toISOString();
  const tx = db.transaction(['aiTeams', 'aiLeads', 'chatThreads', 'chatMessages'], 'readwrite');
  tx.objectStore('aiTeams').put({ id: 'team-1', name: 'Nhóm một', leadId: 'lead-1', budgetTokens: 100000, createdAt: now, updatedAt: now });
  tx.objectStore('aiLeads').put({ id: 'lead-1', name: 'Lan', role: 'Lead', createdAt: now, updatedAt: now });
  tx.objectStore('chatThreads').put({ id: 'thr-game-1', scopeKey: 'game:team-1', scopeType: 'game', entityId: 'team-1', title: 'AI Office', createdAt: now, updatedAt: now });
  tx.objectStore('chatMessages').put({ id: 'g2', role: 'assistant', content: 'Báo cáo tuần đã xong.', agentId: 'lead-1', threadId: 'thr-game-1', createdAt: now, updatedAt: now });
  await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
});
const seedTabs = (page) => page.evaluate(async () => {
  const o = indexedDB.open('PersonalTaskPlannerDB');
  const db = await new Promise((res, rej) => { o.onerror = () => rej(o.error); o.onsuccess = () => res(o.result); });
  const now = new Date().toISOString();
  const tx = db.transaction(['chatThreads', 'chatMessages', 'chatTabs'], 'readwrite');
  tx.objectStore('chatThreads').put({ id: 'thr-A', scopeKey: 'global', scopeType: 'global', title: 'Chat', createdAt: now, updatedAt: now });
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
  const errs = []; page.on('pageerror', (e) => errs.push(e.message));
  await page.addInitScript((t) => { try { localStorage.setItem('taskmate_theme', t); } catch {} }, theme);
  await page.goto(APP, { waitUntil: 'load' });
  await page.waitForFunction(async () => { const o = indexedDB.open('PersonalTaskPlannerDB'); const d = await new Promise((res, rej) => { o.onerror = () => rej(o.error); o.onsuccess = () => res(o.result); }); const n = [...d.objectStoreNames]; d.close(); return n.includes('chatTabs'); }, null, { timeout: 30000 });
  await page.waitForTimeout(800);
  return { ctx, page, errs };
};
const report = {};
try {
  // Camera: top-level controls only (skip nodes nested inside another matched node).
  for (const theme of ['light']) for (const w of [1280, 1440, 1680]) {
    const { ctx, page, errs } = await launch({ width: w, height: 900 }, theme);
    await seedGame(page); await page.reload({ waitUntil: 'load' }); await page.waitForTimeout(2500);
    await page.evaluate(() => { [...document.querySelectorAll('button,[role="button"]')].find((b) => /AI Staff|Nhân sự AI/i.test(b.getAttribute('aria-label') || b.getAttribute('title') || ''))?.click(); });
    await page.waitForTimeout(1200);
    await page.evaluate(() => { [...document.querySelectorAll('button,[role="button"]')].find((b) => /Mở AI Office 3D/i.test(b.getAttribute('aria-label') || ''))?.click(); });
    await page.waitForTimeout(3000);
    report[`cam${w}`] = await page.evaluate(() => {
      const st = document.querySelector('.ai-office-game__stage').getBoundingClientRect();
      const row = document.querySelector('.ai-office-game__camera');
      const rr = row.getBoundingClientRect();
      const all = [...row.querySelectorAll('button, .ant-badge')];
      // Keep only outermost nodes; then describe what a user actually sees/click targets.
      const nodes = all.filter((el) => !all.some((o) => o !== el && o.contains(el)));
      const items = nodes.map((el) => {
        const b = el.getBoundingClientRect();
        const cx = b.x + b.width / 2, cy = b.y + b.height / 2;
        const top = document.elementFromPoint(cx, cy);
        const clickable = all.find((c) => c === top || c.contains(top));
        return { label: (el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 18), left: Math.round(b.left), right: Math.round(b.right), top: Math.round(b.top), bottom: Math.round(b.bottom), w: Math.round(b.width),
          hitTarget: clickable ? (clickable.getAttribute('aria-label') || clickable.textContent?.trim().slice(0, 12)) : null,
          hitSelf: Boolean(clickable && (clickable === el || el.contains(clickable))) };
      });
      const lines = new Map();
      for (const it of items) (lines.get(it.top) ?? lines.set(it.top, []).get(it.top)).push(it);
      const overlaps = [];
      for (const [y, list] of lines) { list.sort((a, b) => a.left - b.left); for (let i = 1; i < list.length; i++) { const g = list[i].left - list[i - 1].right; if (g < 3) overlaps.push({ y, a: list[i - 1].label, b: list[i].label, gap: g }); } }
      const lineCount = new Set(items.map((i) => i.bottom)).size;
      return {
        stage: { left: Math.round(st.left), right: Math.round(st.right), w: Math.round(st.width) },
        camera: { left: Math.round(rr.left), right: Math.round(rr.right), top: Math.round(rr.top), h: Math.round(rr.height), w: Math.round(rr.width), lines: lineCount, overflowX: row.scrollWidth - row.clientWidth },
        outsideStage: items.filter((i) => i.left < st.left - 0.5 || i.right > st.right + 0.5 || i.top < st.top - 0.5 || i.bottom > st.bottom + 0.5).map((i) => i.label),
        unclickable: items.filter((i) => !i.hitSelf).map((i) => ({ label: i.label, hitTarget: i.hitTarget })),
        overlaps, items,
        minimap: (() => { const m = document.querySelector('.ai-office-game__minimap')?.getBoundingClientRect(); return m ? { right: Math.round(m.right), bottom: Math.round(m.bottom), outR: Math.round(Math.max(0, m.right - st.right)) } : null; })(),
      };
    });
    report[`cam${w}`].errors = errs;
    await page.screenshot({ path: path.join(OUT, `c-${TAG}-${w}-${theme}.png`) });
    await ctx.close();
  }

  // Tab dismiss: geometry, click, focus-visible, Enter/Space, arrows.
  for (const theme of ['light', 'dark']) {
    const { ctx, page, errs } = await launch({ width: 1280, height: 900 }, theme);
    await seedTabs(page); await page.reload({ waitUntil: 'load' }); await page.waitForTimeout(2500);
    await page.evaluate(() => document.querySelector('[data-testid="stripe-btn-ai_chat"]')?.click());
    await page.waitForTimeout(1800);
    const sel = '[role="tab"][id^="chat-tab-"]';
    const geom = await page.evaluate((sel) => {
      const tabs = [...document.querySelectorAll(sel)];
      const t = tabs.find((el) => /Hội thoại chung/.test(el.textContent || ''));
      const d = t?.querySelector('button[aria-label^="Bỏ dấu gián đoạn"]');
      const c = t ? [...t.querySelectorAll('button')].find((b) => /^Đóng /.test(b.getAttribute('aria-label') || '')) : null;
      const R = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return { l: Math.round(r.left), r: Math.round(r.right), t: Math.round(r.top), b: Math.round(r.bottom), w: Math.round(r.width), h: Math.round(r.height), cx: Math.round(r.left + r.width / 2), cy: Math.round(r.top + r.height / 2) }; };
      return { tabCount: tabs.length, tabRect: R(t), dismiss: R(d), dismissAria: d?.getAttribute('aria-label'), dismissTitle: d?.getAttribute('title'), dismissTabIndex: d?.tabIndex,
        close: R(c), closeAria: c?.getAttribute('aria-label'), gap: (d && c) ? Math.round(c.getBoundingClientRect().left - d.getBoundingClientRect().right) : null,
        dismissInteractiveEls: d ? [...d.querySelectorAll('*')].length : null };
    }, sel);
    const out = { geom, errors: errs };

    // Keyboard focus via Tab from the tab element (dismiss is nested inside role=tab).
    await page.evaluate((sel) => document.querySelector(`${sel}[aria-selected="true"]`)?.focus(), sel);
    const focusPath = [];
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press('Tab');
      const st = await page.evaluate(() => { const el = document.activeElement; const cs = el ? getComputedStyle(el) : null;
        return { aria: el?.getAttribute?.('aria-label') ?? null, tag: el?.tagName, cls: String(el?.className ?? '').slice(0, 24),
          outline: cs ? `${cs.outlineStyle}/${cs.outlineWidth}/${cs.outlineColor}` : null, focusVisible: el ? el.matches(':focus-visible') : null, boxShadow: cs?.boxShadow ?? null }; });
      focusPath.push(st);
      if (st.aria && st.aria.startsWith('Bỏ dấu gián đoạn')) break;
    }
    out.tabKeyPath = focusPath;
    out.dismissReachableByTab = focusPath.some((s) => s.aria && s.aria.startsWith('Bỏ dấu gián đoạn'));

    // Direct focus: what does focus-visible look like?
    out.focusStyle = await page.evaluate(() => {
      const d = document.querySelector('[role="tab"][id^="chat-tab-"] button[aria-label^="Bỏ dấu gián đoạn"]');
      if (!d) return null;
      d.focus();
      const cs = getComputedStyle(d);
      return { focusVisible: d.matches(':focus-visible'), outlineStyle: cs.outlineStyle, outlineWidth: cs.outlineWidth, outlineColor: cs.outlineColor, boxShadow: cs.boxShadow, activeEl: document.activeElement === d };
    });
    // Space activation (after re-focusing) — use a fresh reload-safe state check.
    const beforeSpace = await page.evaluate(() => Boolean(document.querySelector('[role="tab"][id^="chat-tab-"] button[aria-label^="Bỏ dấu gián đoạn"]')));
    await page.keyboard.press('Space');
    await page.waitForTimeout(600);
    out.space = { before: beforeSpace, cleared: await page.evaluate(() => !document.querySelector('[role="tab"][id^="chat-tab-"] button[aria-label^="Bỏ dấu gián đoạn"]')) };

    // Reload to restore the marker, then real mouse click + tab-switch check.
    await page.reload({ waitUntil: 'load' }); await page.waitForTimeout(2500);
    await page.evaluate(() => document.querySelector('[data-testid="stripe-btn-ai_chat"]')?.click());
    await page.waitForTimeout(1800);
    const beforeClick = await page.evaluate(() => {
      const d = document.querySelector('[role="tab"][id^="chat-tab-"] button[aria-label^="Bỏ dấu gián đoạn"]');
      const t = d?.closest('[role="tab"]');
      const r = d?.getBoundingClientRect();
      return { exists: Boolean(d), selectedTab: t?.getAttribute('aria-selected'), tabId: t?.id, pt: r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null };
    });
    if (beforeClick.pt) {
      await page.mouse.click(beforeClick.pt.x, beforeClick.pt.y);
      await page.waitForTimeout(700);
      out.mouse = {
        before: beforeClick,
        after: await page.evaluate(() => {
          const d = document.querySelector('[role="tab"][id^="chat-tab-"] button[aria-label^="Bỏ dấu gián đoạn"]');
          const sel = document.querySelector('[role="tab"][id^="chat-tab-"][aria-selected="true"]');
          return { dismissed: !d, selectedTabId: sel?.id };
        }),
      };
    }

    // Arrow navigation from a chat tab.
    await page.evaluate(() => document.querySelector('[role="tab"][id^="chat-tab-"][aria-selected="true"]')?.focus());
    const arrowStart = await page.evaluate(() => document.activeElement?.id);
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(300);
    out.arrows = { start: arrowStart, after: await page.evaluate(() => document.activeElement?.id) };

    report[`tab_${theme}`] = out;
    await page.screenshot({ path: path.join(OUT, `t-${TAG}-${theme}.png`) });
    await ctx.close();
  }
} finally { await browser.close(); server.close(); }
fs.writeFileSync(path.join(OUT, `x-${TAG}.json`), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 1));
