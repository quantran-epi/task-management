import { chromium } from 'playwright';
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const DIST = process.argv[2];
const BASE = '/task-management/';
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const server = http.createServer((req, res) => { let rel = decodeURIComponent(req.url.split('?')[0]); if (!rel.startsWith(BASE)) return res.writeHead(404).end('x'); rel = rel.slice(BASE.length) || 'index.html'; if (rel.endsWith('/')) rel += 'index.html'; fs.readFile(path.join(DIST, rel), (err, buf) => { if (err) return res.writeHead(404).end('x'); res.writeHead(200, { 'content-type': MIME[path.extname(rel)] ?? 'application/octet-stream' }).end(buf); }); });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const APP = `http://127.0.0.1:${server.address().port}${BASE}`;
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
page.on('pageerror', (e) => console.log('PAGEERR', e.message));
await page.goto(APP, { waitUntil: 'load' });
await page.waitForTimeout(4000);
console.log(await page.evaluate(async () => {
  const o = indexedDB.open('PersonalTaskPlannerDB');
  const db = await new Promise((res, rej) => { o.onerror = () => rej(o.error); o.onsuccess = () => res(o.result); });
  const names = [...db.objectStoreNames];
  try {
    const tx = db.transaction(['chatThreads', 'chatMessages', 'chatTabs'], 'readwrite');
    tx.onerror = () => console.log('txerror', tx.error && tx.error.message);
    tx.objectStore('chatTabs').put({ id: 'x', threadId: 'y', scopeKey: 'global', type: 'chat', title: 't', order: 1, active: true, createdAt: 'a', updatedAt: 'a' });
    await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
    return { names, ok: true };
  } catch (e) { return { names, err: String(e) }; }
}));
await browser.close(); server.close();
