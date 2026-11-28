// UAT thật cho debug svg-raw-docx-embed. Chạy sau `npm run dev -- --port 5183 --strictPort`.
// Reproduces: generate_image fail -> SVG fallback -> executeAiTool generate_file/pptx ->
// artifact.content -> chat-card re-download -> DOCX/PPTX zip inspection.
const { chromium } = require('playwright');
const { execFileSync } = require('node:child_process');
const { mkdirSync, writeFileSync, readFileSync } = require('node:fs');
const path = require('node:path');

const DIR = __dirname;
const DOWNLOADS = path.join(DIR, 'downloads');
const SHOTS = path.join(DIR, 'shots');
mkdirSync(DOWNLOADS, { recursive: true });
mkdirSync(SHOTS, { recursive: true });

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const URL = 'http://localhost:5183/task-management/';
const SVG = '<svg viewBox="0 0 120 60"><rect width="120" height="60" fill="#1677ff"/></svg>';

const results = { cases: [], errors: [], zips: {}, screenshots: [] };
let browser;

function zipEntries(file) {
  return execFileSync('unzip', ['-Z1', file], { encoding: 'utf8' }).trim().split('\n');
}
function docxXml(file) {
  return execFileSync('unzip', ['-p', file, 'word/document.xml'], { encoding: 'utf8' });
}

async function reloadModules(page) {
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.evaluate(async () => {
    Object.defineProperty(window, 'showSaveFilePicker', { value: undefined, configurable: true });
    const tools = await import('/task-management/src/services/ai/aiTools.ts');
    const fileExport = await import('/task-management/src/utils/fileExport.ts');
    const pptxExport = await import('/task-management/src/utils/pptxExport.ts');
    const resolver = await import('/task-management/src/utils/documentImageResolver.ts');
    window.__uat = {
      executeAiTool: tools.executeAiTool,
      exportContentAsFile: fileExport.exportContentAsFile,
      exportPresentationAsFile: pptxExport.exportPresentationAsFile,
      deserializeDocumentImages: resolver.deserializeDocumentImages,
    };
  });
}

async function downloadSave(trigger, filename, arg) {
  const [download] = await Promise.all([
    trigger.page.waitForEvent('download'),
    arg === undefined ? trigger.page.evaluate(trigger.fn) : trigger.page.evaluate(trigger.fn, arg),
  ]);
  const file = path.join(DOWNLOADS, filename);
  await download.saveAs(file);
  return file;
}

async function run() {
  browser = await chromium.launch({ executablePath: CHROME, headless: true });
  const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', (err) => pageErrors.push(String(err)));
  await page.goto(URL, { waitUntil: 'domcontentloaded' });
  await reloadModules(page);

  // Case 0: generate_image failure endpoint stub deterministic, no credentials.
  const failure = await page.evaluate(async () => {
    const originalFetch = window.fetch;
    window.fetch = async (input) => {
      if (String(input).endsWith('/v1/images/generations')) throw new Error('no image model: sk-uat-stub');
      return originalFetch(input);
    };
    let result;
    try {
      result = await window.__uat.executeAiTool('generate_image', { prompt: 'blue bar' }, {});
    } finally {
      window.fetch = originalFetch;
    }
    const parsed = JSON.parse(result);
    return { error: parsed.error || '', hasSvg: (parsed.error || '').includes('```svg'), leaked: (parsed.error || '').includes('sk-uat-stub') };
  });
  if (!failure.hasSvg || failure.leaked) throw new Error(`case0 fail: ${JSON.stringify(failure)}`);
  results.cases.push({ case: 0, name: 'generate_image failure -> redacted SVG fallback', pass: true, detail: failure });

  // Case 1: full path generate_file -> artifact.content -> re-download -> DOCX zip.
  const toolDocx = await page.evaluate(async (svg) => {
    const content = `# Báo cáo\n\n## Hình\n\n\`\`\`svg\n${svg}\n\`\`\``;
    const result = JSON.parse(
      await window.__uat.executeAiTool('generate_file', { filename: 'baocao.docx', format: 'docx', content }, {})
    );
    return result;
  }, SVG);
  if (toolDocx.content.includes('<svg') || toolDocx.content.includes('```svg')) {
    throw new Error(`case1 artifact carries raw SVG: ${toolDocx.content.slice(0, 200)}`);
  }
  const docxFile = await downloadSave(
    {
      page,
      fn: async (artifact) => {
        const images = window.__uat.deserializeDocumentImages(artifact.images);
        await window.__uat.exportContentAsFile(artifact.content, artifact.filename, 'docx', true, images);
      },
    },
    'uat-docx.docx',
    toolDocx
  );
  const docxEntries = zipEntries(docxFile);
  results.zips['case1-docx'] = docxEntries;
  const media = docxEntries.filter((name) => /^word\/media\/.*\.png$/.test(name));
  const xml = docxXml(docxFile);
  if (media.length === 0 || xml.includes('<svg') || xml.includes('&lt;svg')) {
    throw new Error(`case1 DOCX bad: media=${media.join(',')} xmlHasSvg=${xml.includes('<svg')}`);
  }
  results.cases.push({ case: 1, name: 'generate_file -> artifact -> DOCX has real PNG media, no raw SVG text', pass: true, media, xmlHasSvg: false });

  // Case 2: generate_pptx -> artifact -> re-download -> PPTX zip.
  const toolPptx = await page.evaluate(async (svg) => {
    const markdownContent = `# Deck\n\n## Slide\n\n\`\`\`svg\n${svg}\n\`\`\``;
    const result = JSON.parse(
      await window.__uat.executeAiTool('generate_pptx', { filename: 'deck.pptx', markdownContent }, {})
    );
    return result;
  }, SVG);
  if (toolPptx.content.includes('<svg') || toolPptx.content.includes('```svg')) {
    throw new Error(`case2 artifact carries raw SVG: ${toolPptx.content.slice(0, 200)}`);
  }
  const pptxFile = await downloadSave(
    {
      page,
      fn: async (artifact) => {
        const images = window.__uat.deserializeDocumentImages(artifact.images);
        await window.__uat.exportPresentationAsFile(artifact.content, artifact.filename, undefined, true, images);
      },
    },
    'uat-pptx.pptx',
    toolPptx
  );
  const pptxEntries = zipEntries(pptxFile);
  results.zips['case2-pptx'] = pptxEntries;
  const pptxMedia = pptxEntries.filter((name) => /^ppt\/media\/.*\.png$/.test(name));
  if (pptxMedia.length === 0) throw new Error(`case2 PPTX no PNG: ${pptxEntries.join(',')}`);
  results.cases.push({ case: 2, name: 'generate_pptx -> artifact -> PPTX has real PNG media', pass: true, media: pptxMedia });

  // Case 3: bare inline <svg> (no fence) -> DOCX media.
  const bareTool = await page.evaluate(async (svg) => {
    const result = JSON.parse(
      await window.__uat.executeAiTool('generate_file', { filename: 'bare.docx', format: 'docx', content: `# T\n\n${svg}` }, {})
    );
    return result;
  }, SVG);
  if (bareTool.content.includes('<svg')) throw new Error(`case3 artifact carries raw SVG: ${bareTool.content.slice(0, 200)}`);
  const bareFile = await downloadSave(
    {
      page,
      fn: async (artifact) => {
        const images = window.__uat.deserializeDocumentImages(artifact.images);
        await window.__uat.exportContentAsFile(artifact.content, artifact.filename, 'docx', true, images);
      },
    },
    'uat-bare.docx',
    bareTool
  );
  const bareMedia = zipEntries(bareFile).filter((name) => /^word\/media\/.*\.png$/.test(name));
  if (bareMedia.length === 0) throw new Error(`case3 DOCX no PNG: ${zipEntries(bareFile).join(',')}`);
  results.cases.push({ case: 3, name: 'bare inline <svg> -> DOCX has real PNG media', pass: true, media: bareMedia });

  // Screenshot: banner over real app UI (light).
  try {
    await page.evaluate(() => {
      const el = document.createElement('div');
      el.id = 'uat-banner';
      el.style.cssText = 'position:fixed;top:80px;left:50%;transform:translateX(-50%);z-index:99999;padding:12px 20px;border-radius:8px;background:#1677ff;color:#fff;font:14px sans-serif';
      el.textContent = 'svg-raw-docx-embed UAT: DOCX/PPTX media verified';
      document.body.appendChild(el);
    });
    const shot = path.join(SHOTS, 'uat-light.png');
    await page.screenshot({ path: shot });
    results.screenshots.push(shot);
  } catch (err) {
    results.errors.push(`screenshot skipped: ${err}`);
  }

  if (pageErrors.length) throw new Error(`page errors: ${pageErrors.join(' | ')}`);
}

(async () => {
  try {
    await run();
  } catch (err) {
    results.errors.push(String(err && err.stack ? err.stack : err));
  } finally {
    if (browser) await browser.close();
    writeFileSync(path.join(DIR, 'uat-result.json'), JSON.stringify(results, null, 2));
    console.log(JSON.stringify(results, null, 2));
  }
  process.exit(results.errors.length ? 1 : 0);
})();
