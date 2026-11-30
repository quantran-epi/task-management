import { assertApprovedModel, launch, seed, openChat, send, dbDump, CR_ID } from './lib.mjs';
assertApprovedModel();
const out = {};
const { browser, page, pageErrors } = await launch();
try {
  await seed(page);
  await openChat(page);
  await send(page, `Tạo task "UAT-Q5Y-PROBE" trong CR ${CR_ID}.`);
  await page.getByTestId('ai-mutation-approval').waitFor({ state: 'visible', timeout: 120000 });
  await send(page, 'Đếm từ 1 đến 3.');
  await page.waitForTimeout(1500);
  out.dom = await page.evaluate(() => {
    const widget = document.querySelector('[data-testid="ai-chat-widget"]');
    const text = widget?.innerText ?? '';
    return {
      hasQueueChip: /Đang xếp hàng/.test(text),
      hasPendingCopy: /Đang chờ phê duyệt/.test(text),
      hasApprovalTag: /Chờ phê duyệt/.test(text),
      cardVisible: Boolean(document.querySelector('[data-testid="ai-mutation-approval"]')),
      liveRegions: [...document.querySelectorAll('[role="status"][aria-live]')].map(e => (e.textContent || '').trim()).filter(Boolean).slice(0, 6),
    };
  });
  await page.screenshot({ path: '.planning/quick/261130-q5y-fix-to-n-b-finding-m-phase-2-task-1-unif/uat/t1b-parked-queue.png' });
  // approve and confirm queued turn runs
  await page.getByTestId('ai-mutation-approval').getByRole('button', { name: 'Chấp thuận' }).click();
  const t0 = Date.now();
  for (;;) { await page.waitForTimeout(2000); const n = await page.locator('[aria-label="Dừng sinh phản hồi"]').count(); if (!n && Date.now() - t0 > 6000) break; if (Date.now() - t0 > 120000) break; }
  const dump = await dbDump(page);
  out.after = {
    tasks: dump.tasks.filter(t => /UAT-Q5Y-PROBE/.test(t.name)).length,
    assistantContents: dump.chatMessages.filter(m => m.role === 'assistant').map(m => (m.content || '').slice(0, 50)),
  };
  out.pageErrors = pageErrors;
} catch (e) { out.error = String(e); }
finally { await browser.close(); console.log(JSON.stringify(out, null, 2)); }
