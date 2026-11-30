#!/usr/bin/env node
// Round 4 UI/UX geometry probe (read-only). Injects the committed tag shape into the
// REAL drawer header row, then measures title × tag-row intersection AREA (not scrollWidth).
//
//   node .workspace/uiux-reviewer/r4-probe.mjs --dist /tmp/q5y-r4-dist --out <evidence-dir>
//
// Requires: playwright (repo node_modules), a built dist at base '/task-management/'.
import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const argv = process.argv.slice(2);
const arg = (name, def) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : def;
};
const DIST = arg('dist');
const OUT = arg('out');
// Negative control: apply the R3-M1 fix (header wraps, title shrinks, tag row keeps its size)
// inline on a build that predates it. Probe must then report 0 overlap.
const APPLY_FIX = argv.includes('--fix-css');
if (!DIST || !OUT) {
  console.error('usage: r4-probe.mjs --dist <built dir> --out <evidence dir>');
  process.exit(2);
}
fs.mkdirSync(OUT, { recursive: true });

const BASE = '/task-management/';
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
};

const server = http.createServer((req, res) => {
  let rel = decodeURIComponent(req.url.split('?')[0]);
  if (!rel.startsWith(BASE)) return res.writeHead(404).end('outside base');
  rel = rel.slice(BASE.length);
  if (rel === '' || rel.endsWith('/')) rel += 'index.html';
  const file = path.join(DIST, rel);
  if (!file.startsWith(path.resolve(DIST))) return res.writeHead(403).end('nope');
  fs.readFile(file, (err, buf) => {
    if (err) {
      // SPA fallback
      return fs.readFile(path.join(DIST, 'index.html'), (e2, html) => {
        if (e2) return res.writeHead(404).end('404');
        res.writeHead(200, { 'content-type': MIME['.html'] }).end(html);
      });
    }
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] ?? 'application/octet-stream' }).end(buf);
  });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const ORIGIN = `http://127.0.0.1:${server.address().port}`;
const APP = ORIGIN + BASE;

const VIEWPORTS = process.env.R4_SMOKE
  ? [{ w: 1280, h: 800 }]
  : [
      { w: 1280, h: 800 },
      { w: 1024, h: 800 },
      { w: 768, h: 900 },
      { w: 375, h: 812 },
    ];
const THEMES = process.env.R4_SMOKE ? ['light'] : ['light', 'dark'];
// The docked right pane is a % of the viewport, so at 375 it collapses to ~67px — a workbench
// artifact, not a drawer width. Fake widths (320 = MIN, 380 = DEFAULT) exercise the header at the
// sizes a floating drawer really gets, by pinning the widget box before measuring.
const FAKE_WIDTHS = process.env.R4_SMOKE
  ? [null]
  : process.env.R4_FAKE_ONLY
    ? [320, 380]
    : [null, 320, 380];
// Tag shapes taken from the committed AiChatWidget tag row (verbatim text + antd color prop).
const STATES = {
  queue: [{ color: 'default', text: 'Đang xếp hàng · 3 lượt' }],
  both: [
    { color: 'warning', text: 'Chờ phê duyệt' },
    { color: 'default', text: '+3' },
  ],
};

const round = (n) => Math.round(n * 100) / 100;
const area = (a, b) => {
  const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
  const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  return w > 0 && h > 0 ? round(w * h) : 0;
};

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const evidence = [];

try {
  for (const theme of THEMES) {
    for (const vp of VIEWPORTS.filter((v) => !process.env.R4_VP || String(v.w) === process.env.R4_VP)) {
      for (const [state, tags] of Object.entries(STATES)) {
        for (const fakeWidth of FAKE_WIDTHS) {
        const ctx = await browser.newContext({ viewport: { width: vp.w, height: vp.h } });
        const page = await ctx.newPage();
        const pageErrors = [];
        page.on('pageerror', (e) => pageErrors.push(e.message));
        await page.addInitScript((t) => {
          try {
            window.localStorage.setItem('taskmate_theme', t);
          } catch {}
        }, theme);
        await page.goto(APP, { waitUntil: 'load' });
        await page.waitForTimeout(2500);

        // Open the drawer the same way the app does (Alt+3), then inject into the REAL header row.
        const opened = await (async () => {
          for (let attempt = 0; attempt < 6; attempt += 1) {
            await page.waitForTimeout(attempt * 400);
            await page.keyboard.press('Alt+3');
            const widget = page.getByTestId('ai-chat-widget');
            if ((await widget.count()) === 0) continue;
            try {
              await widget.waitFor({ state: 'visible', timeout: 8000 });
              return true;
            } catch {}
          }
          return false;
        })();
        if (!opened) {
          evidence.push({ theme, vp: vp.w, state, error: 'drawer did not open', pageErrors });
          await ctx.close();
          continue;
        }
        await page.waitForTimeout(500);

        const widgetWidth = await page.evaluate((w) => {
          const el = document.querySelector('[data-testid="ai-chat-widget"]');
          if (!el) return 0;
          if (w) {
            // Pin the drawer to a real drawer width (MIN 320 / DEFAULT 380) inside the pane.
            const host = el.parentElement;
            if (host) {
              host.style.width = `${w}px`;
              host.style.minWidth = `${w}px`;
              host.style.position = 'fixed';
              host.style.right = '0';
              host.style.top = '0';
              host.style.height = '100vh';
            }
            el.style.width = `${w}px`;
          }
          return Math.round(el.getBoundingClientRect().width);
        }, fakeWidth);
        await page.waitForTimeout(200);

        const injected = await page.evaluate(({ tagList, fixCss }) => {
          const widgetEl = document.querySelector('[data-testid="ai-chat-widget"]');
          const title = widgetEl?.querySelector('span.ant-typography');
          const header = title?.parentElement;
          if (!header) return { ok: false, why: 'no header/title' };
          const row = [...header.children].filter((el) => el !== title && el.tagName === 'DIV').pop();
          if (!row) return { ok: false, why: 'no tag row' };
          const want = tagList.map((t) => t.text);
          const have = [...row.children].map((el) => el.textContent.trim());
          // Prefer the COMMITTED markup when the live turn already paints this state; only
          // synthesize when the runtime has nothing to show.
          const native = have.length === want.length && want.every((t, i) => have[i] === t);
          if (!native) {
            // Clone a REAL antd tag from the app: a hand-built <span> has the wrong box
            // (0 7px padding, 18px line-height, border) and hides the overlap we must measure.
            const proto =
              document.querySelector('.ant-tag') ??
              widgetEl.querySelector('.ant-tag');
            if (!proto) return { ok: false, why: 'no .ant-tag in DOM to clone' };
            row.innerHTML = '';
            for (const t of tagList) {
              const el = proto.cloneNode(true);
              el.className = proto.className.replace(/ant-tag-(default|success|processing|warning|error)/g, `ant-tag-${t.color}`);
              el.textContent = t.text;
              el.style.cssText = 'margin:0;font-size:var(--font-size-small,12px);';
              el.removeAttribute('data-testid');
              el.removeAttribute('title');
              el.removeAttribute('aria-label');
              el.setAttribute('data-r4-injected', t.text);
              row.appendChild(el);
            }
          }
          if (fixCss) {
            header.style.flexWrap = 'wrap';
            title.style.minWidth = '0px';
            // basis 0 so the title ellipsizes BEFORE the row is pushed to a second line.
            title.style.flex = '1 1 0px';
            row.style.flexShrink = '0';
            row.style.minWidth = '0px';
            // R4-L4: when the row drops to its own line, `space-between` would leave it flush-left.
            row.style.marginLeft = 'auto';
          }
          return {
            mode: native ? 'native' : 'injected',
            ok: true,
            rowFlexWrap: getComputedStyle(row).flexWrap,
            rowFlexShrink: getComputedStyle(row).flexShrink,
            rowMinWidth: getComputedStyle(row).minWidth,
            titleMinWidth: getComputedStyle(title).minWidth,
            titleFlex: getComputedStyle(title).flex,
            headerFlexWrap: getComputedStyle(header).flexWrap,
            tagFontSizes: [...row.children].map((el) => getComputedStyle(el).fontSize),
          };
        }, { tagList: tags, fixCss: APPLY_FIX });

        if (!injected.ok) {
          evidence.push({ theme, vp: vp.w, state, error: injected.why, pageErrors });
          await ctx.close();
          continue;
        }
        await page.waitForTimeout(200);

        const geo = await page.evaluate(() => {
          const widgetEl = document.querySelector('[data-testid="ai-chat-widget"]');
          const title = widgetEl.querySelector('span.ant-typography');
          const header = title.parentElement;
          const row = [...header.children].filter((el) => el !== title && el.tagName === 'DIV').pop();
          const r = (el) => {
            const b = el.getBoundingClientRect();
            return { left: b.left, right: b.right, top: b.top, bottom: b.bottom, width: b.width, height: b.height };
          };
          const lines = (el) => new Set([...el.getClientRects()].map((x) => Math.round(x.top))).size;
          return {
            header: r(header),
            headerScroll: { scrollWidth: header.scrollWidth, clientWidth: header.clientWidth, scrollHeight: header.scrollHeight, clientHeight: header.clientHeight },
            title: r(title),
            titleScroll: { scrollWidth: title.scrollWidth, clientWidth: title.clientWidth },
            row: r(row),
            rowScroll: { scrollWidth: row.scrollWidth, clientWidth: row.clientWidth, scrollHeight: row.scrollHeight, clientHeight: row.clientHeight },
            tags: [...row.children].map((el) => ({ text: el.textContent, rect: r(el) })),
            headerLines: lines(header),
            rowLines: lines(row),
            // R4-L4: when the tag row drops to its own line, `space-between` on the header leaves
            // it flush-left. Compare each row line's right edge against the header's text edge.
            rowLineRects: [...row.getClientRects()].map((x) => ({
              left: x.left,
              right: x.right,
              top: x.top,
              bottom: x.bottom,
              width: x.width,
            })),
            headerPaddingRight: parseFloat(getComputedStyle(header).paddingRight) || 0,
            headerPaddingLeft: parseFloat(getComputedStyle(header).paddingLeft) || 0,
            rowJustify: getComputedStyle(row).justifyContent,
            headerJustify: getComputedStyle(header).justifyContent,
            bodyOverflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          };
        });

        // measure intersection areas in-page helper (rects are already flat objects)
        const titleRowArea = area(geo.title, geo.row);
        const tagAreas = geo.tags.map((t) => ({ text: t.text, overlapWithTitle: area(geo.title, t.rect) }));
        // Clipped = the tag escapes the header box on EITHER side. Catches the "đè trái thì hết
        // nhưng tràn phải" regression, which a pure overlap-area check would wave through.
        const clipped = geo.tags
          .filter((t) => t.rect.right > geo.header.right + 0.5 || t.rect.left < geo.header.left - 0.5)
          .map((t) => t.text);
        // Right-side drift measured separately so the report names the direction.
        const escapedRightPx = Math.max(
          0,
          ...geo.tags.map((t) => t.rect.right - geo.header.right)
        );
        const titleVisibleWidth = round(Math.min(geo.title.width, geo.titleScroll.clientWidth));

        // R4-L4 — wrap alignment. Only meaningful when the tag row sits on its own line. The
        // requirement is "flush RIGHT": a `space-between` header leaves a wrapped row at the
        // START edge (rightGap ~= 100px), which is the bug. A row that exactly fills the line has
        // rowLeftGap 0 legitimately, so left-gap can never be the FAIL signal — right-gap is.
        const titleBottom = geo.title.bottom;
        const rowOnOwnLine = geo.row.top >= titleBottom - 1;
        const availableRowWidth = round(
          geo.header.width - geo.headerPaddingLeft - geo.headerPaddingRight
        );
        const rowRightGap = round(geo.header.right - geo.headerPaddingRight - geo.row.right);
        const rowLeftGap = round(geo.row.left - geo.header.left - geo.headerPaddingLeft);
        // Row wider than the pane: no alignment can help; flagged on its own (`rowWiderThanPane`).
        const rowWiderThanPane = geo.row.width > availableRowWidth + 0.5;
        // Tolerance 2px: sub-pixel rounding in flex layout.
        const wrapMisaligned = rowOnOwnLine && !rowWiderThanPane && rowRightGap > 2;
        // The docked right panel is 18–50% of the viewport, so 768→165px and 1024→229px ARE real
        // drawer surfaces. Only the 375 viewport collapses below 100px (18% = 67px), where no
        // header can render at all — a workbench layout artifact, not an R3-M1 case. Record, never
        // assert that cell.
        const excluded = geo.header.width < 100 ? 'pane-too-narrow (workbench artifact)' : null;
        const titleTooShort = titleVisibleWidth < 40;

        const wTag = fakeWidth ? `w${fakeWidth}` : 'pane';
        const shot = path.join(OUT, `r4-${vp.w}-${theme}-${state}-${wTag}.png`);
        await page.screenshot({ path: shot, fullPage: false });

        evidence.push({
          theme,
          vp: vp.w,
          state,
          paneWidth: widgetWidth,
          fakeWidth,
          headerWidth: round(geo.header.width),
          headerOverflow: Math.max(
            0,
            (geo.headerScroll.scrollWidth ?? 0) - (geo.headerScroll.clientWidth ?? 0)
          ),
          titleRowOverlapArea: titleRowArea,
          titleTagOverlapAreas: tagAreas,
          tagClipped: clipped,
          tagsEscapedRightPx: round(escapedRightPx),
          titleVisibleWidth,
          titleTooShort,
          rowOnOwnLine,
          rowLeftGap,
          rowRightGap,
          availableRowWidth,
          rowWidth: round(geo.row.width),
          rowWiderThanPane,
          rowEdgeToHeaderEdgePx: round(geo.header.right - geo.row.right),
          wrapMisaligned,
          headerJustify: geo.headerJustify,
          rowJustify: geo.rowJustify,
          rowLineRects: geo.rowLineRects,
          excluded,
          titleTruncated: geo.titleScroll.scrollWidth > geo.titleScroll.clientWidth,
          rowOverflow: geo.rowScroll.scrollWidth - geo.rowScroll.clientWidth,
          headerLines: geo.headerLines,
          rowLines: geo.rowLines,
          bodyOverflowX: geo.bodyOverflowX,
          injected: {
            mode: injected.mode,
            headerFlexWrap: injected.headerFlexWrap,
            rowFlexShrink: injected.rowFlexShrink,
            titleMinWidth: injected.titleMinWidth,
            titleFlex: injected.titleFlex,
            tagFontSizes: injected.tagFontSizes,
          },
          screenshot: path.relative(OUT, shot),
          pageErrors,
        });
        await ctx.close();
        }
      }
    }
  }
} finally {
  await browser.close();
  server.close();
}

const outFile = path.join(OUT, 'r4-geometry-evidence.json');
fs.writeFileSync(outFile, JSON.stringify({ base: APP, evidence }, null, 2));

// PASS criteria (all must hold), asserted only on cells that are a real drawer surface:
//   1. rect(title) ∩ rect(row) area = 0            — no row-over-title
//   2. every rect(title) ∩ rect(tag) area = 0      — no tag-over-title (row box can lie)
//   3. no tag escapes the header box, left OR right (`tagClipped` = [])
//   4. tagsEscapedRightPx = 0                      — explicit right-edge guard
//   5. titleVisibleWidth >= 40px                   — ellipsis must not eat the label
//   6. headerOverflow <= 0, rowOverflow <= 0       — no internal scroll
//   7. bodyOverflowX <= 0, pageErrors = []
//   8. R4-L4: if the tag row wrapped to its own line, it must not sit flush-left
//      (rowOnOwnLine => rowLeftGap > 2px)
// Informational (never a FAIL): `rowWiderThanPane` / `rowEdgeToHeaderEdgePx` record how much of
// the header's right padding the chip eats in a very narrow docked pane.
const counts = { PASS: 0, FAIL: 0, EXCLUDED: 0 };
for (const e of evidence) {
  if (e.error) {
    counts.FAIL += 1;
    console.log(`FAIL ${e.vp}/${e.theme}/${e.state}/${e.fakeWidth ?? 'pane'}: ${e.error}`);
    continue;
  }
  const maxTagOverlap = Math.max(0, ...e.titleTagOverlapAreas.map((t) => t.overlapWithTitle));
  const reasons = [];
  if (e.titleRowOverlapArea !== 0) reasons.push(`rowOverTitle=${e.titleRowOverlapArea}`);
  if (maxTagOverlap !== 0) reasons.push(`tagOverTitle=${maxTagOverlap}`);
  if (e.tagClipped.length !== 0) reasons.push(`tagClipped=${e.tagClipped.length}`);
  if (e.tagsEscapedRightPx > 0.5) reasons.push(`escapedRight=${e.tagsEscapedRightPx}px`);
  if (e.titleTooShort) reasons.push(`titleOnly=${e.titleVisibleWidth}px`);
  if (e.headerOverflow > 0) reasons.push(`headerOverflow=${e.headerOverflow}`);
  if (e.rowOverflow > 0) reasons.push(`rowOverflow=${e.rowOverflow}`);
  if (e.bodyOverflowX > 0) reasons.push(`bodyOverflowX=${e.bodyOverflowX}`);
  if (e.pageErrors.length > 0) reasons.push(`pageErrors=${e.pageErrors.length}`);
  if (e.wrapMisaligned) reasons.push(`wrapNotFlushRight(rightGap=${e.rowRightGap}px)`);
  // A row that overflows the header's content box is the "wrap" case R4-L4 could not fix by
  // alignment; the row must shrink/wrap internally instead. Assert it, because 768 showed -13.25px.
  if (e.rowRightGap < -0.5) reasons.push(`rowOverflowsHeader(${e.rowRightGap}px)`);

  const verdict = e.excluded ? 'EXCLUDED' : reasons.length === 0 ? 'PASS' : 'FAIL';
  counts[verdict] += 1;
  console.log(
    `${verdict} ${e.vp}/${e.theme}/${e.state}/${e.fakeWidth ?? 'pane'} header=${e.headerWidth} ` +
      `row/tagOverlap=${e.titleRowOverlapArea}/${maxTagOverlap} clip=${e.tagClipped.length} ` +
      `right=${e.tagsEscapedRightPx} titleW=${e.titleVisibleWidth} lines=${e.headerLines}/${e.rowLines}` +
      (e.rowWiderThanPane ? ` NOTE rowEncroachesPadding=${round(e.rowWidth - e.availableRowWidth)}px edgeGap=${e.rowEdgeToHeaderEdgePx}px` : '') +
      (e.excluded ? ` [${e.excluded}]` : '') +
      (verdict === 'FAIL' ? ` REASONS: ${reasons.join(' ')}` : '')
  );
}
console.log(`\nTOTAL asserted=${counts.PASS + counts.FAIL} PASS=${counts.PASS} FAIL=${counts.FAIL} EXCLUDED=${counts.EXCLUDED}`);
if (counts.FAIL > 0) process.exitCode = 1;
