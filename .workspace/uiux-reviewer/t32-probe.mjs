// Task 3.2 verification: disabled affordance, tooltip on disabled, labels, 375px grid.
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

async function openGame(page) {
  await page.evaluate(() => {
    [...document.querySelectorAll('button, [role="button"]')]
      .find((b) => /AI Staff|Nhân sự AI/i.test(b.getAttribute('aria-label') || b.getAttribute('title') || ''))?.click();
  });
  await page.waitForTimeout(1300);
  await page.evaluate(() => {
    [...document.querySelectorAll('button, [role="button"]')]
      .find((b) => /Mở AI Office 3D/i.test(b.getAttribute('aria-label') || ''))?.click();
  });
  await page.waitForTimeout(3000);
  await page.evaluate(() => {
    document.querySelector('.ai-office-game__tag')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
  await page.waitForTimeout(1800);
}

async function seed(page) {
  await page.evaluate(async () => {
    const open = indexedDB.open('PersonalTaskPlannerDB');
    const db = await new Promise((res, rej) => { open.onerror = () => rej(open.error); open.onsuccess = () => res(open.result); });
    const now = new Date().toISOString();
    const tx = db.transaction(['aiTeams', 'aiLeads', 'chatThreads'], 'readwrite');
    tx.objectStore('aiTeams').put({ id: 'team-1', name: 'Nhóm một', leadId: 'lead-1', budgetTokens: 100000, createdAt: now, updatedAt: now });
    tx.objectStore('aiLeads').put({ id: 'lead-1', name: 'Lan', role: 'Lead', createdAt: now, updatedAt: now });
    tx.objectStore('chatThreads').put({ id: 'thr-game-1', scopeKey: 'game:team-1', scopeType: 'game', entityId: 'team-1', title: 'AI Office', createdAt: now, updatedAt: now });
    await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
  });
}

try {
  for (const theme of ['light', 'dark']) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    await page.addInitScript((t) => {
      try { window.localStorage.setItem('taskmate_theme', t); } catch {}
    }, theme);
    await page.goto(APP, { waitUntil: 'load' });
    await page.waitForTimeout(3000);
    await seed(page);
    await page.reload({ waitUntil: 'load' });
    await page.waitForTimeout(2400);
    await openGame(page);

    // --- 1) disabled vs enabled computed style
    const styleProbe = await page.evaluate(() => {
      const btn = document.querySelector('.ai-office-game__chat-clear');
      if (!btn) return { error: 'no clear button' };
      const read = (el) => {
        const cs = getComputedStyle(el);
        return { color: cs.color, background: cs.backgroundColor, borderColor: cs.borderColor, cursor: cs.cursor, opacity: cs.opacity };
      };
      const cloned = btn.cloneNode(true);
      cloned.disabled = false;
      btn.after(cloned);
      const enabledCss = read(cloned);
      const wasDisabled = btn.disabled;
      btn.disabled = true;
      const disabledCss = read(btn);
      btn.disabled = wasDisabled;
      cloned.remove();
      return { enabledCss, disabledCss, originallyDisabled: wasDisabled };
    });
    report[`${theme}_style`] = styleProbe;

    // --- 2) antd Tooltip on a disabled button
    await page.evaluate(() => {
      const btn = document.querySelector('.ai-office-game__chat-clear');
      if (btn) btn.disabled = true;
    });
    const btnBox = await page.evaluate(() => {
      const b = document.querySelector('.ai-office-game__chat-clear')?.getBoundingClientRect();
      return b ? { x: b.x + b.width / 2, y: b.y + b.height / 2 } : null;
    });
    let tooltip = { attempted: false };
    if (btnBox) {
      await page.mouse.move(btnBox.x, btnBox.y);
      await page.waitForTimeout(900);
      tooltip = await page.evaluate(() => {
        const t = document.querySelector('.ant-tooltip');
        return {
          attempted: true,
          present: Boolean(t),
          text: (t?.textContent ?? '').trim(),
          hidden: t ? getComputedStyle(t).display === 'none' || t.classList.contains('ant-tooltip-hidden') : null,
        };
      });
    }
    report[`${theme}_tooltip`] = tooltip;
    await page.screenshot({ path: path.join(OUT, `t32-tooltip-${theme}.png`) });

    // --- 3) labels: header text content + title attributes
    report[`${theme}_labels`] = await page.evaluate(() => {
      const head = document.querySelector('.ai-office-game__chat-head');
      const clear = head?.querySelector('.ai-office-game__chat-clear');
      return {
        headerText: (head?.innerText ?? '').replace(/\s+/g, ' ').trim(),
        clearText: (clear?.textContent ?? '').trim(),
        clearTitleAttr: clear?.getAttribute('title'),
        clearAriaLabel: clear?.getAttribute('aria-label'),
        hasEnglishContext: /Context: global|auto-compact/.test(head?.innerText ?? ''),
        hasKeptVietnameseContext: /Context ban đầu/.test(document.body.innerText),
        switchText: (head?.querySelector('.ai-office-game__chat-switch')?.textContent ?? '').trim(),
      };
    });
    report[`${theme}_pageErrors`] = errs;
    await ctx.close();
  }

  // --- 4) 375px header grid
  const ctx = await browser.newContext({ viewport: { width: 375, height: 812 } });
  const page = await ctx.newPage();
  await page.goto(APP, { waitUntil: 'load' });
  await page.waitForTimeout(3000);
  await seed(page);
  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(2400);
  await openGame(page);
  report.grid375 = await page.evaluate(() => {
    const head = document.querySelector('.ai-office-game__chat-head');
    if (!head) return { error: 'no header' };
    const cs = getComputedStyle(head);
    const items = [...head.children].map((el) => {
      const b = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      return {
        cls: el.className.split(' ')[0] || el.tagName,
        area: s.gridArea || s.gridRowStart,
        display: s.display,
        x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height),
      };
    });
    const headBox = head.getBoundingClientRect();
    return {
      cols: cs.gridTemplateColumns,
      areas: cs.gridTemplateAreas,
      headWidth: Math.round(headBox.width),
      headHeight: Math.round(headBox.height),
      visibleItems: items.filter((i) => i.display !== 'none'),
      allItems: items,
      overflowX: head.scrollWidth - head.clientWidth,
    };
  });
  await page.screenshot({ path: path.join(OUT, 't32-375-header.png') });
  await ctx.close();
} finally {
  await browser.close();
  server.close();
}

fs.writeFileSync(path.join(OUT, 't32-report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
