import { assertApprovedModel, launch, seed, openChat, send, snapshot, dbDump, CR_ID } from './lib.mjs';
assertApprovedModel();
const out = {};
const { browser, page, pageErrors } = await launch();
try {
  await seed(page);
  await openChat(page);
  await send(page, `Tạo task "UAT-Q5Y-TYPED" trong CR ${CR_ID}.`);
  const card = page.getByTestId('ai-mutation-approval');
  await card.waitFor({ state: 'visible', timeout: 120000 });
  out.cardVisible = true;
  out.placeholder = await page.getByLabel('Nội dung tin nhắn trò chuyện AI').getAttribute('placeholder');
  // Typed "có" path.
  await send(page, 'có');
  await page.waitForTimeout(1000);
  let s = await snapshot(page);
  out.afterTypedYes = { cardStill: s.approvalCard, stopBtn: s.stopBtn, tail: (s.widgetText || '').slice(-400) };
  const t0 = Date.now();
  for (;;) {
    await page.waitForTimeout(2000);
    s = await snapshot(page);
    if (!s.approvalCard && !s.stopBtn && Date.now() - t0 > 4000) break;
    if (Date.now() - t0 > 120000) break;
  }
  const dump = await dbDump(page);
  out.final = {
    tasks: dump.tasks.filter(t => /UAT-Q5Y-TYPED/.test(t.name)).map(t => t.name),
    tail: (s.widgetText || '').slice(-600),
  };
  await page.screenshot({ path: '.planning/quick/261130-q5y-fix-to-n-b-finding-m-phase-2-task-1-unif/uat/t6-typed-approval.png' });
  out.pageErrors = pageErrors;
} catch (e) { out.error = String(e); } finally { await browser.close(); console.log(JSON.stringify(out, null, 2)); }
