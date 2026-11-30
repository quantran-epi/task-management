import { assertApprovedModel, launch, seed, openChat, send, snapshot, dbDump } from './lib.mjs';
assertApprovedModel();
const out = {};
const { browser, page, pageErrors } = await launch();
const shot = (n) => page.screenshot({ path: `.planning/quick/261130-q5y-fix-to-n-b-finding-m-phase-2-task-1-unif/uat/${n}` });
try {
  await seed(page);
  await openChat(page);

  // One long turn, then Stop mid-stream.
  await send(page, 'Viết một bài dài 600 từ về lịch sử máy tính, chia nhiều đoạn.');
  const t0 = Date.now();
  while (!(await page.locator('[aria-label="Dừng sinh phản hồi"]').count())) {
    if (Date.now() - t0 > 60000) break;
    await page.waitForTimeout(200);
  }
  await page.waitForTimeout(2500); // let some tokens stream
  const before = await snapshot(page);
  out.beforeStop = { stopBtn: before.stopBtn, queueChip: before.queueChip, streamedChars: (before.widgetText || '').length };
  await shot('t2-before-stop.png');

  await page.getByLabel('Dừng sinh phản hồi').first().click();
  await page.waitForTimeout(4000);
  const s = await snapshot(page);
  const dump = await dbDump(page);
  out.afterStop = {
    stopBtnGone: !s.stopBtn,
    sendBtnBack: s.sendBtn,
    queueChip: s.queueChip,
    inlineErrorCard: await page.locator('[data-testid="inline-api-error-card"]').count(),
    errorCopyPresent: /Không thể hoàn tất phản hồi AI|request_failed|Yêu cầu đã bị hủy/.test(s.bodyText),
    userRows: dump.chatMessages.filter(m => m.role === 'user').length,
  };
  await shot('t2-after-stop.png');

  // Next turn must start cleanly.
  await send(page, 'Trả lời đúng một chữ: SAU-STOP');
  let ok = false; const t1 = Date.now();
  for (;;) {
    await page.waitForTimeout(2000);
    const sn = await snapshot(page);
    if (/SAU-STOP/.test(sn.widgetText || '') && !sn.stopBtn) { ok = true; break; }
    if (Date.now() - t1 > 120000) break;
  }
  const d2 = await dbDump(page);
  out.afterStopNewTurn = { worked: ok, assistants: d2.chatMessages.filter(m => m.role === 'assistant').map(m => (m.content || '').slice(0, 40)) };
  await shot('t2-recovered.png');
  out.pageErrors = pageErrors;
} catch (e) { out.error = String(e); try { await shot('t2-error.png'); } catch {} }
finally { await browser.close(); console.log(JSON.stringify(out, null, 2)); }
