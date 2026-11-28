const { chromium } = require('/Users/tranducquan/Working/Personal/task-management/node_modules/playwright');

(async () => {
  const browser = await chromium.launch({
    executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    headless: true,
  });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('http://localhost:5173/', { waitUntil: 'networkidle' });
  await page.waitForSelector('.taskmate-workbench-theme');

  const read = () => page.evaluate(() => {
    const wrapper = document.querySelector('.taskmate-workbench-theme');
    const w = getComputedStyle(wrapper);
    const root = document.querySelector('.workbench-root');
    return {
      wrapperBg: w.backgroundImage,
      wrapperBgColor: w.backgroundColor,
      wrapperBgAttachment: w.backgroundAttachment,
      wrapperBgSize: w.backgroundSize,
      wrapperBgPosition: w.backgroundPosition,
      accent: w.getPropertyValue('--accent').trim(),
      mode: wrapper.getAttribute('data-theme'),
      palette: wrapper.getAttribute('data-palette'),
      pageScrollW: document.documentElement.scrollWidth,
      pageClientW: document.documentElement.clientWidth,
      appScrollW: root?.scrollWidth,
      appClientW: root?.clientWidth,
    };
  });

  const results = [];
  const assert = (condition, message) => { if (!condition) errors.push(message); };
  for (const mode of ['light', 'dark']) {
    if (await page.evaluate(() => document.querySelector('.taskmate-workbench-theme')?.getAttribute('data-theme')) !== mode) {
      await page.getByRole('button', { name: 'Chuyển đổi giao diện sáng/tối' }).click();
      await page.waitForTimeout(120);
    }
    for (const label of ['Mặc định', 'Biển', 'Rừng', 'Tím']) {
      await page.getByRole('button', { name: 'Đổi bảng màu giao diện' }).click();
      await page.getByRole('menuitem', { name: label }).click();
      await page.waitForTimeout(120);
      const sample = await read();
      assert(sample.wrapperBg !== 'none' && sample.wrapperBg.includes('gradient'), `${mode}/${label}: wrapperBg missing gradient`);
      assert(sample.wrapperBgAttachment.includes('local'), `${mode}/${label}: wrapperBgAttachment not local`);
      assert(sample.pageScrollW <= sample.pageClientW + 1, `${mode}/${label}: page horizontal overflow`);
      assert(sample.appScrollW <= sample.appClientW + 1, `${mode}/${label}: app horizontal overflow`);
      results.push({ wantMode: mode, wantPalette: label, ...sample });
    }
    await page.screenshot({ path: `/Users/tranducquan/Working/Personal/task-management/.planning/quick/261128-t09-a-gradient-palette-v-background-t-ng-app/t09-${mode}.png` });
  }
  console.log(JSON.stringify({ results, errors }, null, 2));
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
