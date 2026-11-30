import { assertApprovedModel, launch, seed, openChat, send, snapshot, dbDump } from './lib.mjs';
assertApprovedModel();
const { browser, page, pageErrors, consoleErrors } = await launch();
try {
  await seed(page);
  await openChat(page);
  await send(page, 'Trả lời đúng một chữ: OK');
  const t0 = Date.now();
  let snap;
  for (;;) {
    snap = await snapshot(page);
    if (!snap.stopBtn || Date.now() - t0 > 120000) break;
    await page.waitForTimeout(1000);
  }
  await page.waitForTimeout(3000);
  snap = await snapshot(page);
  const dump = await dbDump(page);
  await page.screenshot({ path: '.planning/quick/261130-q5y-fix-to-n-b-finding-m-phase-2-task-1-unif/uat/t0-smoke.png', fullPage: false });
  console.log(JSON.stringify({
    elapsedMs: Date.now() - t0,
    widgetText: snap.widgetText,
    msgCount: dump.chatMessages.length,
    roles: dump.chatMessages.map(m => m.role),
    pageErrors, consoleErrors: consoleErrors.filter(e => !/antd:|Failed to load resource/.test(e)).slice(0, 10),
  }, null, 2));
} finally { await browser.close(); }
