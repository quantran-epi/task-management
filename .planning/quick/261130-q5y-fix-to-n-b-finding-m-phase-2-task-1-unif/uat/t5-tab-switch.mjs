import { assertApprovedModel, launch, seed, openChat, send, snapshot, dbDump } from './lib.mjs';
assertApprovedModel();
const out = {};
const { browser, page, pageErrors } = await launch();
const shot = (n) => page.screenshot({ path: `.planning/quick/261130-q5y-fix-to-n-b-finding-m-phase-2-task-1-unif/uat/${n}` });
try {
  await seed(page);
  await openChat(page);
  await send(page, 'Viết 15 đoạn văn ngắn về biển, mỗi đoạn 4 câu.');
  await page.waitForTimeout(1200);
  out.started = { stopBtn: (await snapshot(page)).stopBtn };

  // Create a second chat tab while turn 1 runs on the first, then switch back and forth.
  await page.getByLabel('Mở tab chat AI mới').click();
  await page.waitForTimeout(800);
  await shot('t5-second-tab.png');
  const tabBar = page.getByLabel('Thanh tab hội thoại AI');
  const tabButtons = tabBar.getByRole('tab');
  out.tabCount = await tabButtons.count();
  const labels = await tabButtons.allInnerTexts();
  out.tabs = labels;

  // Switch to tab 1 by clicking its label.
  await tabBar.getByRole('tab', { name: /Cuộc trò chuyện #1/ }).click({ force: true });
  await page.waitForTimeout(1200);
  const s1 = await snapshot(page);
  out.backOnTab1 = { stopBtn: s1.stopBtn, tail: (s1.widgetText || '').slice(-300), queueChip: s1.queueChip };
  await shot('t5-back-tab1.png');

  // Close the drawer (Alt+3), wait, reopen — the turn must still be alive.
  await page.keyboard.press('Alt+3');
  await page.waitForTimeout(4000);
  out.drawerClosed = (await page.getByTestId('ai-chat-widget').count()) === 0;
  await page.keyboard.press('Alt+3');
  await page.getByTestId('ai-chat-widget').waitFor({ state: 'visible', timeout: 15000 });
  await page.waitForTimeout(1000);
  const s2 = await snapshot(page);
  out.reopened = { stopBtn: s2.stopBtn, tail: (s2.widgetText || '').slice(-500) };
  await shot('t5-reopened.png');

  // Let it finish and verify the full answer persisted.
  const t0 = Date.now();
  for (;;) {
    await page.waitForTimeout(3000);
    const s = await snapshot(page);
    if (!s.stopBtn && Date.now() - t0 > 5000) break;
    if (Date.now() - t0 > 180000) break;
  }
  const dump = await dbDump(page);
  const assistants = dump.chatMessages.filter(m => m.role === 'assistant');
  out.final = {
    assistantChars: assistants.map(m => (m.content || '').length),
    hasParagraphing: assistants.some(m => ((m.content || '').match(/\n\n/g) || []).length >= 5),
    elapsedMs: Date.now() - t0,
  };
  out.pageErrors = pageErrors;
} catch (e) { out.error = String(e); try { await shot('t5-error.png'); } catch {} }
finally { await browser.close(); console.log(JSON.stringify(out, null, 2)); }
