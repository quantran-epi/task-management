import { assertApprovedModel, launch, seed, openChat, send, snapshot, dbDump, CR_ID } from './lib.mjs';
assertApprovedModel();
const out = { steps: [] };
const { browser, page, pageErrors } = await launch();
const log = (k, v) => { out.steps.push({ [k]: v }); };
try {
  await seed(page);
  await openChat(page);

  // Turn 1 — a mutation that must park on the approval card.
  await send(page, `Tạo một task mới tên "UAT-Q5Y-1" trong CR ${CR_ID}, ước lượng 30 phút.`);
  const card = page.getByTestId('ai-mutation-approval');
  await card.waitFor({ state: 'visible', timeout: 120000 });
  log('approvalCardVisible', true);
  await page.screenshot({ path: '.planning/quick/261130-q5y-fix-to-n-b-finding-m-phase-2-task-1-unif/uat/t1-parked.png' });

  // Composer state while parked.
  const composerDisabledWhileParked = await page.getByLabel('Nội dung tin nhắn trò chuyện AI').isDisabled();
  log('composerDisabledWhileParked', composerDisabledWhileParked);

  // Turn 2 — send while parked. Must queue, must NOT hide the card, must NOT drop text.
  await send(page, 'Đếm từ 1 đến 3, mỗi số một dòng.');
  await page.waitForTimeout(1500);
  let snap = await snapshot(page);
  log('afterSecondSend', {
    approvalCard: snap.approvalCard,
    approvalTag: snap.approvalTag,
    queueChip: snap.queueChip,
    stopBtn: snap.stopBtn,
  });
  await page.screenshot({ path: '.planning/quick/261130-q5y-fix-to-n-b-finding-m-phase-2-task-1-unif/uat/t1-queued.png' });

  // Approve → queued turn must run.
  await card.getByRole('button', { name: 'Chấp thuận' }).click();
  const t0 = Date.now();
  for (;;) {
    await page.waitForTimeout(1500);
    snap = await snapshot(page);
    const queuedGone = snap.queueChip.length === 0;
    const idle = !snap.stopBtn;
    if ((queuedGone && idle && !snap.approvalCard) || Date.now() - t0 > 180000) break;
  }
  await page.waitForTimeout(3000);
  snap = await snapshot(page);
  const dump = await dbDump(page);
  out.afterApprove = {
    elapsedMs: Date.now() - t0,
    queueChip: snap.queueChip,
    stopBtn: snap.stopBtn,
    approvalCard: snap.approvalCard,
    tasksCreated: dump.tasks.filter(t => /UAT-Q5Y-1/.test(t.name)).map(t => ({ id: t.id, name: t.name, crId: t.crId })),
    chatRoles: dump.chatMessages.filter(m => m.threadId).map(m => m.role),
    assistantHasCount: dump.chatMessages.filter(m => m.role === 'assistant').map(m => (m.content || '').slice(0, 120)),
  };
  out.widgetTextTail = (snap.widgetText || '').slice(-1200);
  await page.screenshot({ path: '.planning/quick/261130-q5y-fix-to-n-b-finding-m-phase-2-task-1-unif/uat/t1-after-approve.png' });
  out.pageErrors = pageErrors;
} catch (e) {
  out.error = String(e);
  try { await page.screenshot({ path: '.planning/quick/261130-q5y-fix-to-n-b-finding-m-phase-2-task-1-unif/uat/t1-error.png' }); } catch {}
} finally {
  await browser.close();
  console.log(JSON.stringify(out, null, 2));
}
