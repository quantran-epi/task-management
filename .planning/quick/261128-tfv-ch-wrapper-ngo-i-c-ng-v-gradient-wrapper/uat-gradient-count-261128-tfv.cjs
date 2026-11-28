const { chromium } = require('/Users/tranducquan/Working/Personal/task-management/node_modules/playwright');

const SHOT_DIR = '/Users/tranducquan/Working/Personal/task-management/.planning/quick/261128-tfv-ch-wrapper-ngo-i-c-ng-v-gradient-wrapper';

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

  const read = (wantMode, wantPalette) => page.evaluate(({ wantMode, wantPalette }) => {
    const wrappers = [...document.querySelectorAll('.taskmate-workbench-theme')];
    const outer = wrappers[0];
    const gradientCount = wrappers.filter((el) => getComputedStyle(el).backgroundImage.includes('gradient')).length;
    return {
      wantMode,
      wantPalette,
      wrapperCount: wrappers.length,
      gradientCount,
      outerGradient: getComputedStyle(outer).backgroundImage.includes('gradient'),
      accent: getComputedStyle(outer).getPropertyValue('--accent').trim(),
      perWrapper: wrappers.map((el) => ({
        backgroundImage: getComputedStyle(el).backgroundImage,
        backgroundColor: getComputedStyle(el).backgroundColor,
      })),
    };
  }, { wantMode, wantPalette });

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
      const sample = await read(mode, label);
      assert(sample.gradientCount === 1, `${mode}/${label}: gradientCount=${sample.gradientCount}, expected 1`);
      assert(sample.outerGradient === true, `${mode}/${label}: outer wrapper missing gradient`);
      assert(sample.wrapperCount >= 2, `${mode}/${label}: wrapperCount=${sample.wrapperCount}, nested case not exercised`);
      assert(sample.accent !== '', `${mode}/${label}: empty accent`);
      results.push(sample);
    }
    await page.screenshot({ path: `${SHOT_DIR}/tfv-${mode}.png` });
  }
  console.log(JSON.stringify({ results, errors }, null, 2));
  await browser.close();
  if (errors.length > 0) process.exit(1);
})().catch((e) => { console.error(e); process.exit(1); });
