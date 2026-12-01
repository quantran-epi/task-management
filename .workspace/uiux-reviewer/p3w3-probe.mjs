// Final gate: M1@375, bar 360/375/420/480 labels+aria, camera rects 900/1280, H1 badge pixels, L1 overlap.
import { chromium } from 'playwright';
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import zlib from 'node:zlib';
const DIST = process.argv[2]; const OUT = process.argv[3];
fs.mkdirSync(OUT, { recursive: true });
const BASE = '/task-management/';
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const server = http.createServer((req, res) => { let rel = decodeURIComponent(req.url.split('?')[0]); if (!rel.startsWith(BASE)) return res.writeHead(404).end('x'); rel = rel.slice(BASE.length) || 'index.html'; if (rel.endsWith('/')) rel += 'index.html'; fs.readFile(path.join(DIST, rel), (err, buf) => { if (err) return res.writeHead(404).end('x'); res.writeHead(200, { 'content-type': MIME[path.extname(rel)] ?? 'application/octet-stream' }).end(buf); }); });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const APP = `http://127.0.0.1:${server.address().port}${BASE}`;
const browser = await chromium.launch({ channel: 'chrome', headless: true });

function decodePng(buf){let pos=8,w=0,h=0,bd=0,ct=0;const idat=[];while(pos<buf.length){const len=buf.readUInt32BE(pos);const type=buf.toString('ascii',pos+4,pos+8);const data=buf.subarray(pos+8,pos+8+len);if(type==='IHDR'){w=data.readUInt32BE(0);h=data.readUInt32BE(4);bd=data[8];ct=data[9];if(data[12]!==0)throw new Error('interlaced');}else if(type==='IDAT')idat.push(data);else if(type==='IEND')break;pos+=12+len;}
if(bd!==8)throw new Error('bd'+bd);const ch=ct===6?4:ct===2?3:0;const raw=zlib.inflateSync(Buffer.concat(idat));const stride=w*ch;const out=Buffer.alloc(h*stride);
for(let y=0;y<h;y++){const f=raw[y*(stride+1)];const line=raw.subarray(y*(stride+1)+1,(y+1)*(stride+1));const cur=out.subarray(y*stride,(y+1)*stride);const prev=y>0?out.subarray((y-1)*stride,y*stride):null;
for(let x=0;x<stride;x++){const a=x>=ch?cur[x-ch]:0;const b=prev?prev[x]:0;const c=prev&&x>=ch?prev[x-ch]:0;let v=line[x];if(f===1)v+=a;else if(f===2)v+=b;else if(f===3)v+=(a+b)>>1;else if(f===4){const p=a+b-c,pa=Math.abs(p-a),pb=Math.abs(p-b),pc=Math.abs(p-c);v+=(pa<=pb&&pa<=pc)?a:(pb<=pc?b:c);}cur[x]=v&255;}}
return {w,h,ch,data:out};}
const lum=([r,g,b])=>{const f=v=>{v/=255;return v<=0.03928?v/12.92:Math.pow((v+0.055)/1.055,2.4)};return 0.2126*f(r)+0.7152*f(g)+0.0722*f(b)};
const cr=(a,b)=>{const l1=lum(a),l2=lum(b);return (Math.max(l1,l2)+0.05)/(Math.min(l1,l2)+0.05)};
const hex=([r,g,b])=>'#'+[r,g,b].map(v=>v.toString(16).padStart(2,'0')).join('');

const seed = (page) => page.evaluate(async () => {
  const open = indexedDB.open('PersonalTaskPlannerDB');
  const db = await new Promise((res, rej) => { open.onerror = () => rej(open.error); open.onsuccess = () => res(open.result); });
  const now = new Date().toISOString();
  const tx = db.transaction(['aiTeams', 'aiLeads', 'aiEmployees', 'chatThreads', 'chatMessages', 'chatTabs'], 'readwrite');
  tx.objectStore('aiTeams').put({ id: 'team-1', name: 'Nhóm một', leadId: 'lead-1', budgetTokens: 100000, createdAt: now, updatedAt: now });
  tx.objectStore('aiLeads').put({ id: 'lead-1', name: 'Lan', role: 'Lead', createdAt: now, updatedAt: now });
  tx.objectStore('aiEmployees').put({ id: 'emp-1', name: 'Minh', role: 'Dev', leadId: 'lead-1', createdAt: now, updatedAt: now });
  tx.objectStore('chatThreads').put({ id: 'thr-game-1', scopeKey: 'game:team-1', scopeType: 'game', entityId: 'team-1', title: 'AI Office', createdAt: now, updatedAt: now });
  for (const m of [{ id: 'g1', role: 'user', content: 'Chuẩn bị báo cáo tuần này' }, { id: 'g2', role: 'assistant', content: 'Báo cáo tuần đã xong, còn hoá đơn tháng 12.', agentId: 'lead-1' }, { id: 'g3', role: 'assistant', content: 'Hoá đơn tháng 12 cần duyệt.', agentId: 'lead-1' }])
    tx.objectStore('chatMessages').put({ ...m, threadId: 'thr-game-1', createdAt: now, updatedAt: now });
  tx.objectStore('chatThreads').put({ id: 'thr-global-1', scopeKey: 'global', scopeType: 'global', title: 'Chat', createdAt: now, updatedAt: now });
  tx.objectStore('chatTabs').put({ id: 'tab-global-1', threadId: 'thr-global-1', scopeKey: 'global', type: 'chat', title: 'Hội thoại chung', order: 1, active: true, createdAt: now, updatedAt: now });
  for (const m of [{ id: 'd1', role: 'user', content: 'Lập kế hoạch cho hoá đơn tháng 12' }, { id: 'd2', role: 'assistant', content: 'Đã xong báo cáo tuần' }])
    tx.objectStore('chatMessages').put({ ...m, threadId: 'thr-global-1', createdAt: now, updatedAt: now });
  await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
});
const launch = async (viewport, theme = 'light', scale = 1) => {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: scale });
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(e.message));
  await page.addInitScript((t) => { try { localStorage.setItem('taskmate_theme', t); } catch {} }, theme);
  await page.goto(APP, { waitUntil: 'load' });
  await page.waitForFunction(async () => { const o = indexedDB.open('PersonalTaskPlannerDB'); const d = await new Promise((res, rej) => { o.onerror = () => rej(o.error); o.onsuccess = () => res(o.result); }); const n = [...d.objectStoreNames]; d.close(); return n.includes('chatTabs'); }, null, { timeout: 30000 });
  await page.waitForTimeout(900); await seed(page);
  await page.reload({ waitUntil: 'load' }); await page.waitForTimeout(2600);
  return { ctx, page, errs };
};
const openGame = async (page) => {
  await page.evaluate(() => { [...document.querySelectorAll('button,[role="button"]')].find((b) => /AI Staff|Nhân sự AI/i.test(b.getAttribute('aria-label') || b.getAttribute('title') || ''))?.click(); });
  await page.waitForTimeout(1200);
  await page.evaluate(() => { [...document.querySelectorAll('button,[role="button"]')].find((b) => /Mở AI Office 3D/i.test(b.getAttribute('aria-label') || ''))?.click(); });
  await page.waitForTimeout(3000);
};
const report = {};
try {
  // 1. M1 at 1280 and 375 (real click).
  for (const w of [1280, 375]) {
    const { ctx, page, errs } = await launch({ width: w, height: w === 375 ? 812 : 900 });
    await openGame(page);
    await page.click('.ai-office-game__chat-open');
    await page.waitForTimeout(900);
    await page.click('[data-testid="transcript-search-bar"] input');
    await page.keyboard.type('hoa don');
    await page.waitForTimeout(400);
    const before = await page.evaluate(() => ({ modal: Boolean(document.querySelector('.ai-office-game__chat-modal')), value: document.querySelector('[data-testid="transcript-search-bar"] input')?.value, active: document.activeElement?.tagName }));
    await page.keyboard.press('Escape'); await page.waitForTimeout(400);
    const a1 = await page.evaluate(() => ({ modal: Boolean(document.querySelector('.ai-office-game__chat-modal')), value: document.querySelector('[data-testid="transcript-search-bar"] input')?.value ?? null, tinted: document.querySelectorAll('.ai-office-game__chat-msg[style*="inset"]').length }));
    await page.keyboard.press('Escape'); await page.waitForTimeout(400);
    const a2 = await page.evaluate(() => ({ modal: Boolean(document.querySelector('.ai-office-game__chat-modal')) }));
    report[`m1_${w}`] = { before, a1, a2, errors: errs, verdict: before.modal && a1.modal && a1.value === '' && a1.tinted === 0 && !a2.modal ? 'PASS' : 'FAIL' };
    await page.screenshot({ path: path.join(OUT, `g1-${w}.png`) });
    await ctx.close();
  }
  // 2. bar at 360/375/420/480, empty + typed, visible label + aria.
  for (const w of [360, 375, 420, 480]) {
    const { ctx, page, errs } = await launch({ width: w, height: 812 });
    await openGame(page);
    await page.click('.ai-office-game__chat-open');
    await page.waitForTimeout(900);
    await page.click('[data-testid="transcript-search-bar"] input');
    await page.keyboard.type('hoa don');
    await page.waitForTimeout(450);
    report[`bar_${w}`] = await page.evaluate(() => {
      const bar = document.querySelector('[data-testid="transcript-search-bar"]');
      const modal = document.querySelector('.ai-office-game__chat-modal');
      const mr = modal.getBoundingClientRect();
      const ctrls = [...bar.querySelectorAll('input, button')];
      const worst = Math.max(...ctrls.map((el) => el.getBoundingClientRect().right));
      const countEl = bar.querySelector('[data-testid="transcript-search-count"]');
      const clear = [...bar.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === 'Xoá tìm kiếm');
      return {
        inputW: Math.round(bar.querySelector('input').getBoundingClientRect().width),
        overflowX: bar.scrollWidth - bar.clientWidth,
        worstOverModalPx: Math.max(0, Math.round(worst - mr.right)),
        countVisible: countEl.textContent,
        countAria: countEl.getAttribute('aria-label'),
        countAriaLive: countEl.getAttribute('aria-live'),
        clearVisible: clear.textContent,
        clearAria: clear.getAttribute('aria-label'),
        barH: Math.round(bar.getBoundingClientRect().height),
      };
    });
    report[`bar_${w}`].errors = errs;
    report[`bar_${w}`].verdict = report[`bar_${w}`].worstOverModalPx === 0 && report[`bar_${w}`].overflowX === 0 && report[`bar_${w}`].inputW >= 84 ? 'PASS' : 'FAIL';
    await page.screenshot({ path: path.join(OUT, `bar-${w}.png`) });
    await ctx.close();
  }
  // 3. camera: rects at 900/1280, hit test at 375/480.
  for (const w of [375, 480, 900, 1280]) {
    const { ctx, page, errs } = await launch({ width: w, height: w < 900 ? 812 : 900 });
    await openGame(page);
    report[`cam_${w}`] = await page.evaluate(() => {
      const st = document.querySelector('.ai-office-game__stage').getBoundingClientRect();
      const row = document.querySelector('.ai-office-game__camera');
      const items = [...row.querySelectorAll('button, .ant-badge')].map((el) => {
        const b = el.getBoundingClientRect();
        const cx = b.x + b.width / 2, cy = b.y + b.height / 2;
        const top = (cx >= 0 && cy >= 0 && cx < innerWidth && cy < innerHeight) ? document.elementFromPoint(cx, cy) : null;
        return { t: (el.textContent ?? '').trim().slice(0, 10) || el.getAttribute('aria-label'), hit: Boolean(top && (el === top || el.contains(top))),
          outR: Math.round(Math.max(0, b.right - st.right)), outB: Math.round(Math.max(0, b.bottom - st.bottom)), outL: Math.round(Math.max(0, st.left - b.left)), outT: Math.round(Math.max(0, st.top - b.top)) };
      });
      return { total: items.length, clickable: items.filter((i) => i.hit).length,
        fullyInside: items.filter((i) => !i.outR && !i.outB && !i.outL && !i.outT).length, items, errors: [] };
    });
    report[`cam_${w}`].errors = errs;
    await ctx.close();
  }
  // 4/5. H1 + L1 regression at 1280 (light + dark).
  for (const theme of ['light', 'dark']) {
    const { ctx, page, errs } = await launch({ width: 1280, height: 900 }, theme, 2);
    await openGame(page);
    const info = await page.evaluate(() => {
      const btn = document.querySelector('.ai-office-game__chat-open');
      const badge = btn?.closest('.ant-badge')?.querySelector('.ant-badge-count');
      if (!badge) return null;
      const br = badge.getBoundingClientRect();
      const stage = document.querySelector('.ai-office-game__stage').getBoundingClientRect();
      const walker = document.createTreeWalker(btn, NodeFilter.SHOW_TEXT);
      const ranges = []; let n;
      while ((n = walker.nextNode())) { const r = document.createRange(); r.selectNodeContents(n); const b = r.getBoundingClientRect(); ranges.push({ text: n.textContent, x: b.x, right: b.right, y: b.y, bottom: b.bottom }); }
      const t = ranges[0];
      return {
        rect: { x: br.x, y: br.y, w: br.width, h: br.height }, text: badge.textContent,
        insideStage: br.left >= stage.left && br.right <= stage.right && br.top >= stage.top && br.bottom <= stage.bottom,
        labelOverlapX: t ? Math.max(0, Math.min(t.right, br.right) - Math.max(t.x, br.x)) : null,
        labelOverlapY: t ? Math.max(0, Math.min(t.bottom, br.bottom) - Math.max(t.y, br.y)) : null,
      };
    });
    const shot = await page.screenshot({ clip: { x: Math.max(0, info.rect.x - 2), y: Math.max(0, info.rect.y - 2), width: info.rect.w + 4, height: info.rect.h + 4 } });
    fs.writeFileSync(path.join(OUT, `badge-${theme}.png`), shot);
    const img = decodePng(shot);
    const freq = new Map();
    for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) { const i = (y * img.w + x) * img.ch; const k = `${img.data[i]},${img.data[i + 1]},${img.data[i + 2]}`; freq.set(k, (freq.get(k) ?? 0) + 1); }
    const fill = [...freq.entries()].sort((a, b) => b[1] - a[1])[0][0].split(',').map(Number);
    const cx = (img.w - 1) / 2, cy = (img.h - 1) / 2, R = Math.min(cx, cy) * 0.72;
    const inner = new Map();
    for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) { const dx = x - cx, dy = y - cy; if (dx * dx + dy * dy > R * R) continue; const i = (y * img.w + x) * img.ch; const k = `${img.data[i]},${img.data[i + 1]},${img.data[i + 2]}`; inner.set(k, (inner.get(k) ?? 0) + 1); }
    const glyph = [...inner.entries()].filter(([k]) => k !== fill.join(',')).map(([k, c]) => ({ rgb: k.split(',').map(Number), c })).sort((a, b) => b.c - a.c)[0];
    report[`badge_${theme}`] = { ...info, fill: hex(fill), glyph: glyph ? hex(glyph.rgb) : null, contrast: glyph ? Number(cr(fill, glyph.rgb).toFixed(2)) : null, errors: errs,
      verdict: glyph && cr(fill, glyph.rgb) >= 4.5 && info.insideStage && info.labelOverlapX === 0 ? 'PASS' : 'FAIL' };
    await page.screenshot({ path: path.join(OUT, `full-${theme}.png`) });
    await ctx.close();
  }
} finally { await browser.close(); server.close(); }
fs.writeFileSync(path.join(OUT, 'g-report.json'), JSON.stringify(report, null, 2));
for (const [k, v] of Object.entries(report)) if (v.verdict !== 'FAIL') console.log(k, v.verdict ?? '', JSON.stringify(k.startsWith('bar_') ? { inputW: v.inputW, ovf: v.overflowX, over: v.worstOverModalPx, count: v.countVisible, aria: v.countAria, clear: v.clearVisible } : k.startsWith('cam_') ? { click: v.clickable + '/' + v.total, inside: v.fullyInside, bad: v.items.filter((i) => !i.hit || i.outR || i.outB) } : k.startsWith('badge_') ? { fill: v.fill, glyph: v.glyph, cr: v.contrast, in: v.insideStage, ovX: v.labelOverlapX } : v));
for (const [k, v] of Object.entries(report)) if (v.verdict === 'FAIL') console.log('FAILED', k, JSON.stringify(v));
