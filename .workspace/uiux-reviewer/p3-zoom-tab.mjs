import { chromium } from 'playwright';
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const DIST='/tmp/uiux3-dist'; const OUT='/tmp/uiux3-out';
const BASE='/task-management/';
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2'};
const server=http.createServer((req,res)=>{let rel=decodeURIComponent(req.url.split('?')[0]);if(!rel.startsWith(BASE))return res.writeHead(404).end('x');rel=rel.slice(BASE.length)||'index.html';if(rel.endsWith('/'))rel+='index.html';fs.readFile(path.join(DIST,rel),(err,buf)=>{if(err)return res.writeHead(404).end('x');res.writeHead(200,{'content-type':MIME[path.extname(rel)]??'application/octet-stream'}).end(buf);});});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const APP=`http://127.0.0.1:${server.address().port}${BASE}`;
const browser=await chromium.launch({channel:'chrome',headless:true});
try{
  const ctx=await browser.newContext({viewport:{width:1280,height:900},deviceScaleFactor:3});
  const page=await ctx.newPage();
  await page.goto(APP,{waitUntil:'load'}); await page.waitForTimeout(3000);
  await page.evaluate(async()=>{const open=indexedDB.open('PersonalTaskPlannerDB');const db=await new Promise((res,rej)=>{open.onerror=()=>rej(open.error);open.onsuccess=()=>res(open.result)});const now=new Date().toISOString();const tx=db.transaction(['aiTeams','aiLeads','chatThreads','chatMessages'],'readwrite');tx.objectStore('aiTeams').put({id:'team-1',name:'Nhóm một',leadId:'lead-1',budgetTokens:100000,createdAt:now,updatedAt:now});tx.objectStore('aiLeads').put({id:'lead-1',name:'Lan',role:'Lead',createdAt:now,updatedAt:now});tx.objectStore('chatThreads').put({id:'thr-game-1',scopeKey:'game:team-1',scopeType:'game',entityId:'team-1',title:'AI Office',createdAt:now,updatedAt:now});for(const m of [{id:'g1',role:'user',content:'Chuẩn bị báo cáo'},{id:'g2',role:'assistant',content:'Báo cáo xong',agentId:'lead-1'}])tx.objectStore('chatMessages').put({...m,threadId:'thr-game-1',createdAt:now,updatedAt:now});await new Promise((res,rej)=>{tx.oncomplete=res;tx.onerror=()=>rej(tx.error)})});
  await page.reload({waitUntil:'load'}); await page.waitForTimeout(2600);
  await page.evaluate(()=>{[...document.querySelectorAll('button, [role="button"]')].find(b=>/AI Staff|Nhân sự AI/i.test(b.getAttribute('aria-label')||b.getAttribute('title')||''))?.click()});
  await page.waitForTimeout(1200);
  await page.evaluate(()=>{[...document.querySelectorAll('button, [role="button"]')].find(b=>/Mở AI Office 3D/i.test(b.getAttribute('aria-label')||''))?.click()});
  await page.waitForTimeout(3000);
  // Game match tint: zoom on matched + unmatched rows.
  await page.evaluate(()=>document.querySelector('.ai-office-game__chat-open')?.click());
  await page.waitForTimeout(900);
  await page.evaluate(()=>document.querySelector('[data-testid="transcript-search-bar"] input')?.focus());
  await page.keyboard.type('bao cao');
  await page.waitForTimeout(400);
  const rows=await page.evaluate(()=>{const el=document.querySelector('.ai-office-game__chat-log');const b=el?.getBoundingClientRect();return b?{x:b.x,y:b.y,width:b.width,height:Math.min(b.height,220)}:null});
  if(rows) await page.screenshot({path:path.join(OUT,'zoom-game-match.png'),clip:rows});
  await ctx.close();

  // Checkpoint tab zoom.
  const ctx2=await browser.newContext({viewport:{width:1280,height:900},deviceScaleFactor:3});
  const p2=await ctx2.newPage();
  await p2.goto(APP,{waitUntil:'load'}); await p2.waitForTimeout(3000);
  await p2.evaluate(async()=>{const open=indexedDB.open('PersonalTaskPlannerDB');const db=await new Promise((res,rej)=>{open.onerror=()=>rej(open.error);open.onsuccess=()=>res(open.result)});const now=new Date().toISOString();const tx=db.transaction(['chatThreads','chatMessages','chatTabs'],'readwrite');tx.objectStore('chatThreads').put({id:'thr-global-1',scopeKey:'global',scopeType:'global',title:'Chat',createdAt:now,updatedAt:now});tx.objectStore('chatTabs').put({id:'tab-global-1',threadId:'thr-global-1',scopeKey:'global',type:'chat',title:'Hội thoại chung',order:1,active:true,createdAt:now,updatedAt:now,checkpoint:{requestId:'11111111-1111-4111-8111-111111111111',step:'streaming',startedAt:now,status:'interrupted'}});tx.objectStore('chatMessages').put({id:'d1',role:'user',content:'Việc sẽ bị cắt',threadId:'thr-global-1',createdAt:now,updatedAt:now});await new Promise((res,rej)=>{tx.oncomplete=res;tx.onerror=()=>rej(tx.error)})});
  await p2.reload({waitUntil:'load'}); await p2.waitForTimeout(2600);
  await p2.evaluate(()=>document.querySelector('[data-testid="stripe-btn-ai_chat"]')?.click());
  await p2.waitForTimeout(1800);
  const tab=await p2.evaluate(()=>{const t=[...document.querySelectorAll('[role="tab"]')].find(el=>/Hội thoại/.test(el.textContent||''));const b=t?.getBoundingClientRect();return b?{x:b.x-8,y:b.y-6,width:b.width+16,height:b.height+12}:null});
  if(tab) await p2.screenshot({path:path.join(OUT,'zoom-tab-interrupted.png'),clip:tab});
  await ctx2.close();
}finally{await browser.close();server.close();}
