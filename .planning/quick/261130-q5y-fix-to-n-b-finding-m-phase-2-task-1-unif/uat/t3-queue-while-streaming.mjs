import { assertApprovedModel, launch, seed, openChat, send, snapshot } from './lib.mjs';
assertApprovedModel();
const out = {};
const { browser, page } = await launch();
try {
  await seed(page);
  await openChat(page);
  const box = page.getByLabel('Nội dung tin nhắn trò chuyện AI');

  await send(page, 'Viết 12 đoạn văn, mỗi đoạn 5 câu, về một chủ đề bất kỳ.');
  const t0 = Date.now();
  while (!(await page.locator('[aria-label="Dừng sinh phản hồi"]').count())) {
    if (Date.now() - t0 > 60000) break;
    await page.waitForTimeout(200);
  }
  out.stopVisibleAfterMs = Date.now() - t0;
  out.textareaDisabledWhileRunning = await box.isDisabled();
  out.sendButtonCount = await page.locator('[aria-label="Gửi tin nhắn"]').count();

  // Try typing into the (possibly disabled) composer like a user would.
  let typed = false;
  try {
    await box.click({ timeout: 3000 });
    await page.keyboard.type('Tin thứ hai khi đang chạy', { delay: 10 });
    typed = true;
  } catch (e) { out.typeError = String(e).slice(0, 200); }
  out.typedIntoComposer = typed;
  out.composerValue = await box.inputValue().catch(() => null);

  // Force a submit attempt through Enter in composer.
  try { await box.press('Meta+Enter', { timeout: 2000 }); } catch {}
  await page.waitForTimeout(1500);
  const snap = await snapshot(page);
  out.afterForcedSubmit = {
    queueChip: snap.queueChip,
    stopBtn: snap.stopBtn,
    widgetTail: (snap.widgetText || '').slice(-500),
    hasSecondText: /Tin thứ hai khi đang chạy/.test(snap.widgetText || ''),
  };

  // Keyboard path via drawer-level shortcut: is there any global send? (No.) Stop then verify composer enabled.
  await page.locator('[aria-label="Dừng sinh phản hồi"]').first().click().catch(() => {});
  await page.waitForTimeout(2500);
  out.afterStop = {
    textareaDisabled: await box.isDisabled(),
    queueChip: (await snapshot(page)).queueChip,
    stopBtn: (await snapshot(page)).stopBtn,
  };
  await page.screenshot({ path: '.planning/quick/261130-q5y-fix-to-n-b-finding-m-phase-2-task-1-unif/uat/t3-queue-while-running.png' });
} catch (e) { out.error = String(e); } finally { await browser.close(); console.log(JSON.stringify(out, null, 2)); }
