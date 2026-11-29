import { chromium } from 'playwright';
const browser = await chromium.connectOverCDP('http://127.0.0.1:9333');
const ctx = browser.contexts()[0];
for (const page of ctx.pages()) {
  console.log('URL', page.url());
  console.log('TITLE', await page.title());
  console.log('BODY', (await page.locator('body').innerText().catch(()=>'')).slice(0,400));
  console.log('ROOT_HTML', (await page.locator('#root').innerHTML().catch(()=>'')).slice(0,200));
}
await browser.close();
