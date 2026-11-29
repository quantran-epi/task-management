import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
const OUT='/Users/tranducquan/Working/Personal/task-management/.planning/quick/261129-t6u-production-audit-fixes';
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--no-sandbox']});
try{
 const results=[];
 for(const width of [1600,1280]){
  const ctx=await browser.newContext({viewport:{width,height:width===1600?900:800}});
  const page=await ctx.newPage();const errors=[];page.on('pageerror',e=>errors.push(String(e)));
  await page.addInitScript(()=>localStorage.setItem('taskmate_workbench_layout_v3',JSON.stringify({state:{leftActiveId:'ai_staff',openTabs:[{id:'ai_office_game',title:'AI Office 3D',viewType:'ai_office_game',closable:true,pinned:false}],activeTabId:'ai_office_game'},version:0})));
  await page.goto('http://127.0.0.1:5189/task-management/?form='+Date.now());
  await page.waitForSelector('.ai-office-game__camera',{timeout:15000});
  await page.evaluate(()=>new Promise((resolve,reject)=>{const o=indexedDB.open('PersonalTaskPlannerDB');o.onerror=()=>reject(o.error);o.onsuccess=()=>{const db=o.result;const tx=db.transaction(['aiEmployees','aiLeads','settings'],'readwrite');const now=new Date().toISOString();for(const s of ['aiEmployees','aiLeads','settings'])tx.objectStore(s).clear();for(let i=1;i<=3;i++)tx.objectStore('aiEmployees').put({id:'emp-'+i,name:'Emp '+i,role:'dev',capability:'code',persona:'',model:'local',createdAt:now,updatedAt:now});tx.objectStore('aiLeads').put({id:'lead-1',name:'Lead',role:'lead',capability:'plan',persona:'',model:'local',createdAt:now,updatedAt:now});tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);};}));
  await page.reload();
  await page.waitForSelector('.ai-office-game__tag',{timeout:15000});
  const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth);
  await page.getByRole('button',{name:'Mở lệnh CEO'}).click();
  await page.keyboard.press('Escape');
  await page.getByRole('button',{name:'Hướng dẫn nhanh'}).click();
  await page.keyboard.press('Escape');
  await page.locator('.ai-office-game__tag').first().click({timeout:15000}).catch(()=>page.locator('.ai-office-game__chat').first().click({timeout:15000}));
  await page.waitForSelector('.ai-office-game__chat-modal',{timeout:5000});
  const focused=await page.evaluate(()=>document.activeElement?.tagName==='TEXTAREA');
  const composer=page.locator('.ai-office-game__chat-compose textarea').first();
  await composer.fill('dòng một');
  await composer.press('Shift+Enter');
  await composer.type('dòng hai');
  const draft=await composer.inputValue();
  const clear=page.locator('.ai-office-game__chat-clear');
  await clear.click();
  const armed=await clear.textContent();
  await clear.click();
  const cleared=await page.locator('.ai-office-game__chat-log .ai-office-game__empty').count();
  await page.keyboard.press('Escape');
  const chatClosed=await page.locator('.ai-office-game__chat-modal').count()===0;
  assert.ok(draft.includes('\n'),'Shift+Enter must keep newline');
  assert.equal(overflow,0,`overflow ${overflow}`);
  assert.deepEqual(errors,[]);
  const screenshot=path.join(OUT,`form-${width}.png`);
  await page.screenshot({path:screenshot});
  results.push({width,overflow,focused,draft,armed,cleared,chatClosed,errors,screenshot});
  await ctx.close();
 }
 fs.writeFileSync(path.join(OUT,'form-evidence.json'),JSON.stringify({ts:new Date().toISOString(),results},null,2));
 console.log(JSON.stringify(results,null,2));
}finally{await browser.close();}
