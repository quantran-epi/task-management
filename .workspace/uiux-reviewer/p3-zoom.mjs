import { chromium } from 'playwright';
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const DIST="/tmp/uiux3-dist";
const BASE='/task-management/';
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2'};
const server=http.createServer((req,res)=>{let rel=decodeURIComponent(req.url.split('?')[0]);if(!rel.startsWith(BASE))return res.writeHead(404).end('x');rel=rel.slice(BASE.length)||'index.html';if(rel.endsWith('/'))rel+='index.html';fs.readFile(path.join(DIST,rel),(err,buf)=>{if(err)return res.writeHead(404).end('x');res.writeHead(200,{'content-type':MIME[path.extname(rel)]??'application/octet-stream'}).end(buf);});});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const APP=`http://127.0.0.1:${server.address().port}${BASE}`;
const browser=await chromium.launch({channel:'chrome',headless:true});
for(const theme of ['light','dark']){
  const ctx=await browser.newContext({viewport:{width:1280,height:900},deviceScaleFactor:3});
  const page=await ctx.newPage();
  await page.addInitScript(t=>{try{localStorage.setItem('taskmate_theme',t)}catch{}},theme);
  await page.goto(APP,{waitUntil:'load'}); await page.waitForTimeout(3000);
  await page.evaluate(async()=>{const open=indexedDB.open('PersonalTaskPlannerDB');const db=await new Promise((res,rej)=>{open.onerror=()=>rej(open.error);open.onsuccess=()=>res(open.result)});const now=new Date().toISOString();const tx=db.transaction(['aiTeams','aiLeads','chatThreads','chatMessages'],'readwrite');tx.objectStore('aiTeams').put({id:'team-1',name:'Nhóm một',leadId:'lead-1',budgetTokens:100000,createdAt:now,updatedAt:now});tx.objectStore('aiLeads').put({id:'lead-1',name:'Lan',role:'Lead',createdAt:now,updatedAt:now});tx.objectStore('chatThreads').put({id:'thr-game-1',scopeKey:'game:team-1',scopeType:'game',entityId:'team-1',title:'AI Office',createdAt:now,updatedAt:now});for(const m of [{id:'g1',role:'user',content:'Chuẩn bị báo cáo'},{id:'g2',role:'assistant',content:'Báo cáo xong',agentId:'lead-1'},{id:'g3',role:'assistant',content:'Hoá đơn xong',agentId:'lead-1'}])tx.objectStore('chatMessages').put({...m,threadId:'thr-game-1',createdAt:now,updatedAt:now});await new Promise((res,rej)=>{tx.oncomplete=res;tx.onerror=()=>rej(tx.error)})});
  await page.reload({waitUntil:'load'}); await page.waitForTimeout(2600);
  await page.evaluate(()=>{[...document.querySelectorAll('button, [role="button"]')].find(b=>/AI Staff|Nhân sự AI/i.test(b.getAttribute('aria-label')||b.getAttribute('title')||''))?.click()});
  await page.waitForTimeout(1200);
  await page.evaluate(()=>{[...document.querySelectorAll('button, [role="button"]')].find(b=>/Mở AI Office 3D/i.test(b.getAttribute('aria-label')||''))?.click()});
  await page.waitForTimeout(3000);
  const box=await page.evaluate(()=>{const b=document.querySelector('.ai-office-game__chat-open')?.closest('.ant-badge')?.getBoundingClientRect();return b?{x:Math.max(0,b.x-16),y:Math.max(0,b.y-12),width:b.width+40,height:b.height+30}:null});
  if(box){await page.screenshot({path:path.join(OUT,`zoom-badge-${theme}.png`),clip:box});}
  await ctx.close();
}
await browser.close(); server.close();
