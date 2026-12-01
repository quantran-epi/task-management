import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
const DIST = process.argv[2], OUT = process.argv[3];
fs.mkdirSync(OUT, { recursive: true });
const BASE='/task-management/';
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2'};
const server=http.createServer((q,s)=>{let r=decodeURIComponent(q.url.split('?')[0]);if(!r.startsWith(BASE))return s.writeHead(404).end('x');r=r.slice(BASE.length)||'index.html';if(r.endsWith('/'))r+='index.html';fs.readFile(path.join(DIST,r),(e,b)=>{if(e)return fs.readFile(path.join(DIST,'index.html'),(e2,h)=>s.writeHead(200,{'content-type':'text/html'}).end(h));s.writeHead(200,{'content-type':MIME[path.extname(r)]??'application/octet-stream'}).end(b);});});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const APP=`http://127.0.0.1:${server.address().port}${BASE}`;
const TMP='/tmp/imp34';fs.mkdirSync(TMP,{recursive:true});
const tooOld=path.join(TMP,'o.json');
fs.writeFileSync(tooOld,JSON.stringify({app:'personal-task-planner',schemaVersion:12,exportedAt:'2025-06-01T08:30:00.000Z',tables:{},counts:{}}));

const b=await chromium.launch({channel:'chrome',headless:true});
const out={};
for (const theme of ['light','dark']) {
  const ctx=await b.newContext({viewport:{width:1440,height:1000}});
  const p=await ctx.newPage();
  await p.addInitScript((t)=>{try{window.localStorage.setItem('taskmate_theme',t)}catch{}},theme);
  await p.goto(APP,{waitUntil:'load'}); await p.waitForTimeout(3000);
  await p.evaluate(()=>{[...document.querySelectorAll('button,[role="button"]')].find(x=>(x.getAttribute('aria-label')||'')==='Settings')?.click();});
  await p.waitForTimeout(1800);
  await p.evaluate(()=>{[...document.querySelectorAll('[role="tab"],.ant-tabs-tab')].find(x=>/Sao lưu & Dữ liệu/.test(x.textContent||''))?.click();});
  await p.waitForTimeout(1400);
  const idx=await p.evaluate(()=>[...document.querySelectorAll('input[type=file]')].findIndex(el=>/Nhập & Khôi phục/.test(el.closest('.ant-card')?.querySelector('.ant-card-head-title')?.textContent||'')));
  await p.locator('input[type=file]').nth(idx).setInputFiles(tooOld);
  await p.waitForTimeout(1800);
  out[theme]=await p.evaluate(()=>{
    const alert=document.querySelector('.ant-modal-body .ant-alert');
    if(!alert) return null;
    // Walk the alert: find every leaf text node's parent and its computed color.
    const leaves=[...alert.querySelectorAll('*')].filter(el=>el.children.length===0 && (el.textContent||'').trim());
    const bg=(el)=>{let n=el;while(n&&n!==document.documentElement){const c=getComputedStyle(n).backgroundColor;if(c&&c!=='rgba(0, 0, 0, 0)'&&c!=='transparent')return c;n=n.parentElement;}return getComputedStyle(document.body).backgroundColor;};
    const items=leaves.slice(0,8).map(el=>{
      const cs=getComputedStyle(el);
      return {text:(el.textContent||'').trim().slice(0,40), color:cs.color, fontSize:cs.fontSize, fontWeight:cs.fontWeight, bg:bg(el), cls:(el.className||'').toString().slice(0,50)};
    });
    const icon=alert.querySelector('.ant-alert-icon, .anticon');
    const ab=alert.getBoundingClientRect();
    return {
      alertClass: alert.className,
      alertBg: getComputedStyle(alert).backgroundColor,
      alertBorder: getComputedStyle(alert).borderColor,
      iconPresent: Boolean(icon),
      iconColor: icon?getComputedStyle(icon).color:null,
      iconName: icon?.className||null,
      alertRect: {w:Math.round(ab.width),h:Math.round(ab.height)},
      alertScrollY: alert.scrollHeight-alert.clientHeight,
      leaves: items,
    };
  });
  await ctx.close();
}
await b.close(); server.close();
fs.writeFileSync(path.join(OUT,'t34-contrast.json'),JSON.stringify(out,null,2));

// WCAG
const parse=(c)=>{const m=c.match(/rgba?\(([^)]+)\)/);if(!m)return null;const p=m[1].split(',').map(x=>parseFloat(x.trim()));return {r:p[0],g:p[1],b:p[2],a:p.length>3?p[3]:1};};
const lin=(v)=>{v/=255;return v<=0.03928?v/12.92:Math.pow((v+0.055)/1.055,2.4)};
const L=(c)=>0.2126*lin(c.r)+0.7152*lin(c.g)+0.0722*lin(c.b);
const ratio=(fg,bg)=>{const a=L(fg),b2=L(bg);const[hi,lo]=a>b2?[a,b2]:[b2,a];return ((hi+0.05)/(lo+0.05));};
for(const [theme,v] of Object.entries(out)){
  if(!v){console.log(theme,'NO ALERT');continue;}
  console.log(`--- ${theme} alertBg=${v.alertBg} icon=${v.iconPresent}(${v.iconName}) h=${v.alertRect.h} scrollY=${v.alertScrollY}`);
  for(const l of v.leaves){
    const f=parse(l.color), g=parse(l.bg);
    const cr = f&&g ? ratio(f,g).toFixed(2)+':1' : 'n/a';
    console.log(`    ${cr.padEnd(8)} ${l.fontSize} w${l.fontWeight}  "${l.text}"  (${l.color} on ${l.bg})`);
  }
}
