import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const OUT = resolve('.planning/quick/261128-web-virtualize-commandpalettemodal-search-re');
mkdirSync(OUT, { recursive: true });
const URL = 'http://127.0.0.1:5199/.planning/quick/261128-web-virtualize-commandpalettemodal-search-re/harness/palette-uat.html';

const ctx = await chromium.launchPersistentContext('/tmp/palette-uat-chrome-profile', {
  channel: 'chrome',
  headless: true,
  viewport: { width: 1280, height: 900 },
});
const page = ctx.pages()[0] ?? await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));

async function openPalette(mode) {
  await page.goto(URL, { waitUntil: 'networkidle' });
  await page.evaluate((m) => localStorage.setItem('taskmate_theme', m), mode);
  await page.reload({ waitUntil: 'networkidle' });
  await page.getByPlaceholder(/Tìm công việc/).waitFor();
  const input = page.getByPlaceholder(/Tìm công việc/);
  await input.fill('@ palettematch');
  await page.waitForFunction(() => {
    const root = document.querySelector('[role="listbox"][aria-label="Kết quả tìm kiếm lệnh"]');
    return root && root.querySelectorAll('[data-index]').length > 0;
  });
  return input;
}

async function collect() {
  const results = page.locator('[role="listbox"][aria-label="Kết quả tìm kiếm lệnh"]');
  const count = await results.locator('[data-index]').count();
  const totalHeight = await results.locator('> div').first().evaluate((el) => el.style.height);
  const text = await results.innerText();
  return { count, totalHeight, text };
}

// Light: virtualized rows, prefix filter, screenshot.
let input = await openPalette('light');
const light = await collect();
if (!(light.count <= 25 && light.count > 0)) throw new Error(`virtual window count out of range: ${light.count}`);
if (!light.totalHeight.startsWith('3360')) throw new Error(`total size not virtualized: ${light.totalHeight}`);
if (light.text.includes('Tạo công việc:')) throw new Error('@ prefix leaks action item');
await page.screenshot({ path: `${OUT}/web-results-light-1280.png` });

// Keyboard: index 0 is first task under @; ArrowDown -> second task, Enter navigates.
await input.press('ArrowDown');
await input.press('Enter');
const navigated = await page.getByTestId('navigated').innerText();
if (!navigated.includes('insight')) throw new Error(`Enter did not navigate: ${navigated}`);

// Empty state.
await page.getByTestId('open-palette').click();
await input.fill('@ khong-co-task-nao-ca');
await page.getByText('Không tìm thấy kết quả phù hợp').waitFor();

// Dark: same virtualized view, screenshot + empty screenshot.
input = await openPalette('dark');
const dark = await collect();
if (dark.count <= 0 || dark.count > 25) throw new Error(`dark window count out of range: ${dark.count}`);
await page.screenshot({ path: `${OUT}/web-results-dark-1280.png` });
await input.fill('@ khong-co-task-nao-ca');
await page.getByText('Không tìm thấy kết quả phù hợp').waitFor();
await page.screenshot({ path: `${OUT}/web-empty-dark-1280.png` });

console.log(JSON.stringify({ light, dark, navigated, errors, screenshots: 3 }));
await ctx.close();
