import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
const DIST=process.argv[2],OUT=process.argv[3];fs.mkdirSync(OUT,{recursive:true});
const BASE='/task-management/';
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2'};
const server=http.createServer((q,s)=>{let r=decodeURIComponent(q.url.split('?')[0]);if(!r.startsWith(BASE))return s.writeHead(404).end('x');r=r.slice(BASE.length)||'index.html';if(r.endsWith('/'))r+='index.html';fs.readFile(path.join(DIST,r),(e,b)=>{if(e)return fs.readFile(path.join(DIST,'index.html'),(e2,h)=>s.writeHead(200,{'content-type':'text/html'}).end(h));s.writeHead(200,{'content-type':MIME[path.extname(r)]??'application/octet-stream'}).end(b);});});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const APP=`http://127.0.0.1:${server.address().port}${BASE}`;
const TMP='/tmp/imp34';fs.mkdirSync(TMP,{recursive:true});
const f=path.join(TMP,'corrupt2.json');
fs.writeFileSync(f,JSON.stringify({app:'personal-task-planner',schemaVersion:16,exportedAt:'2026-11-30T10:00:00.000Z',tables:{tasks:'not-an-array'},counts:{}}));
const b=await chromium.launch({channel:'chrome',headless:true});
const out={};
for(const w of [Math.round(900),375,768,1440]){
  const ctx=await b.newContext({viewport:{width:w,height:1000}});
  const p=await ctx.newPage();
  await p.goto(APP,{waitUntil:'load'});await p.waitForTimeout(3000);
  await p.evaluate(()=>{[...document.querySelectorAll('button,[role="button"]')].find(x=>(x.getAttribute('aria-label')||'')==='Settings')?.click();});
  await p.waitForTimeout(1800);
  await p.evaluate(()=>{[...document.querySelectorAll('[role="tab"],.ant-tabs-tab')].find(x=>/Sao lưu & Dữ liệu/.test(x.textContent||''))?.click();});
  await p.waitForTimeout(1400);
  const idx=await p.evaluate(()=>[...document.querySelectorAll('input[type=file]')].findIndex(el=>/Nhập & Khôi phục/.test(el.closest('.ant-card')?.querySelector('.ant-card-head-title')?.textContent||'')));
  await p.locator('input[type=file]').nth(idx).setInputFiles(f);
  await p.waitForTimeout(1800);
  out[w]=await p.evaluate(()=>{
    const body=document.querySelector('.ant-modal-body');
    const heads=[...body.querySelectorAll('.ant-table-thead th')].map(th=>({t:(th.textContent||'').trim(),w:Math.round(th.getBoundingClientRect().width)}));
    const cells=[...body.querySelectorAll('.ant-table-tbody td')].map(td=>({t:(td.textContent||'').trim().slice(0,20),w:Math.round(td.getBoundingClientRect().width),h:Math.round(td.getBoundingClientRect().height)}));
    const descItems=[...body.querySelectorAll('.ant-descriptions-item')].length
      || [...body.querySelectorAll('th.ant-descriptions-item-label, .ant-descriptions-item-label')].length;
    const descCells=[...body.querySelectorAll('.ant-descriptions-item-label, .ant-descriptions-item-content')].map(el=>({
      cls:el.className.includes('label')?'label':'content',
      text:(el.textContent||'').trim().slice(0,24),
      w:Math.round(el.getBoundingClientRect().width),
      h:Math.round(el.getBoundingClientRect().height),
    }));
    const table=body.querySelector('.ant-table');
    return {
      modalW:Math.round(body.getBoundingClientRect().width),
      tableW: table?Math.round(table.getBoundingClientRect().width):null,
      tableScrollX: table?table.scrollWidth-table.clientWidth:null,
      heads, cells, descItems, descCells,
      bodyScrollX: body.scrollWidth-body.clientWidth,
      lineCounts: [...body.querySelectorAll('.ant-descriptions-item-content, .ant-table-tbody td')].map(td=>{
        const texts=[];const walk=(n)=>{if(n.nodeType===3&&n.textContent.trim())texts.push(n);else if(n.nodeType===1)n.childNodes.forEach(walk);};walk(td);
        const r=document.createRange();const tops=new Set();
        texts.forEach(t=>{r.selectNodeContents(t);[...r.getClientRects()].filter(x=>x.width>0).forEach(x=>tops.add(Math.round(x.top)));});
        const cs=getComputedStyle(td);
        return {text:(td.textContent||'').trim().slice(0,26),w:Math.round(td.getBoundingClientRect().width),
          h:Math.round(td.getBoundingClientRect().height),lines:tops.size,lineHeight:cs.lineHeight,fontSize:cs.fontSize,
          ws:cs.whiteSpace, wordBreak:cs.wordBreak, overflowWrap:cs.overflowWrap};
      }),
      descTable: (()=>{const d=body.querySelector('.ant-descriptions');
        const tb=[...d.querySelectorAll('tr')].map(tr=>[...tr.children].map(td=>Math.round(td.getBoundingClientRect().width)));
        const t=body.querySelector('.ant-table');
        const tt=[...t.querySelectorAll('colgroup col')].map(c=>c.getAttribute('style')||c.style.width);
        return {descRowWidths:tb, tableColgroup:tt, tableLayout:getComputedStyle(t).tableLayout};})(),
    };
  });
  await p.screenshot({path:path.join(OUT,`t34-375-${w}.png`)});
  await ctx.close();
}
await b.close();server.close();
fs.writeFileSync(path.join(OUT,'t34-375.json'),JSON.stringify(out,null,2));
for(const [w,r] of Object.entries(out)){
  console.log(`\n=== ${w}px modal=${r.modalW} table=${r.tableW} tableScrollX=${r.tableScrollX} bodyScrollX=${r.bodyScrollX}`);
  console.log('  thead:', JSON.stringify(r.heads));
  console.log('  cells:', JSON.stringify(r.cells));
  const narrow=r.descCells.filter(c=>c.w<50);
  if(narrow.length) console.log('  NARROW descriptions cells:', JSON.stringify(narrow));
}
