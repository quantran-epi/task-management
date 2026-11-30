import { assertApprovedModel, launch, seed, openChat, send } from './lib.mjs';
assertApprovedModel();
const out = { samples: [] };
const { browser, page } = await launch();
try {
  await seed(page);
  await openChat(page);
  await send(page, 'Viết 400 từ về Hà Nội.');
  // Poll for the moment the composer is disabled (turn running) and then queue a second send.
  const box = page.getByLabel('Nội dung tin nhắn trò chuyện AI');
  const t0 = Date.now();
  let disabledAt = null;
  while (Date.now() - t0 < 20000) {
    if (await box.isDisabled()) { disabledAt = Date.now() - t0; break; }
    await page.waitForTimeout(100);
  }
  out.disabledAtMs = disabledAt;
  if (disabledAt === null) {
    out.note = 'composer never disabled; unable to queue from UI during running turn';
  } else {
    // Disabled composer = UI cannot add a queued turn while running. Confirm.
    out.canTypeWhileRunning = false;
  }
  // Second path: send while turn 1 is *preparing* (before disable), then poll the chip.
  await page.waitForTimeout(2000);
  // Wait until turn finishes.
  for (;;) {
    if (!(await page.locator('[aria-label="Dừng sinh phản hồi"]').count())) break;
    if (Date.now() - t0 > 120000) break;
    await page.waitForTimeout(1000);
  }
  // Fresh turn: send immediately twice (queue while prelude).
  await send(page, 'Viết 400 từ về Huế.');
  await page.waitForTimeout(80);
  try { await box.fill('Sau đó liệt kê 5 món bún.'); await box.press('Meta+Enter'); } catch (e) { out.secondSendError = String(e).slice(0, 120); }
  for (let i = 0; i < 40; i++) {
    const s = await page.evaluate(() => ({
      chip: [...document.querySelectorAll('*')].filter(el => el.children.length === 0 && /Đang xếp hàng/.test(el.textContent || '')).map(el => el.textContent.trim()),
      statusTags: [...document.querySelectorAll('.ant-tag')].map(el => el.textContent.trim()).filter(Boolean).slice(0, 6),
      stop: Boolean(document.querySelector('[aria-label="Dừng sinh phản hồi"]')),
    }));
    out.samples.push({ t: i * 250, ...s });
    await page.waitForTimeout(250);
  }
} catch (e) { out.error = String(e); } finally { await browser.close(); console.log(JSON.stringify(out, null, 2)); }
