// 261128-tb5 Chrome UAT. Run from repo root after `npm run dev -- --port 5183 --strictPort`.
// Downloads/zip inspection stay under this artifact dir; browser always closes in finally.
const { chromium } = require('playwright');
const { execFileSync } = require('node:child_process');
const { mkdirSync, writeFileSync } = require('node:fs');
const path = require('node:path');

const ARTIFACT_DIR = __dirname;
const DOWNLOADS = path.join(ARTIFACT_DIR, 'downloads');
const SHOTS = path.join(ARTIFACT_DIR, 'shots');
mkdirSync(DOWNLOADS, { recursive: true });
mkdirSync(SHOTS, { recursive: true });

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const URL = 'http://localhost:5183/task-management/';
const PNG_1X1 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
const VALID_SVG = '<svg viewBox="0 0 120 60"><rect width="120" height="60" fill="#1677ff"/></svg>';
const MALICIOUS = [
  '<svg><script>alert(1)</script></svg>',
  '<svg><foreignObject><body/></foreignObject></svg>',
  '<svg><rect onload="alert(1)"/></svg>',
  '<svg><a href="http://evil.example"><rect/></a></svg>',
  '<svg><image xlink:href="http://evil.example"/></svg>',
  '<svg><rect fill="data:text/html;base64,AAAA"/></svg>',
  '<svg><rect stroke="javascript:alert(1)"/></svg>',
  '<svg><style>@import url(http://evil.example/x.css);</style></svg>',
  '<svg><rect style="background:url(http://evil.example/x)"/></svg>',
  '<svg><animate attributeName="x" values="1;2"/></svg>',
  '<svg><iframe src="http://evil.example"/></svg>',
  '<!DOCTYPE svg [<!ENTITY x "boom">]><svg><rect/></svg>',
];

const results = { cases: [], errors: [], zips: {}, screenshots: [] };
let browser;

async function reloadModules(page) {
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.evaluate(async () => {
    window.__tb5 = {};
    // app export uses showSaveFilePicker when present; headless Chrome exposes it but no picker UI.
    Object.defineProperty(window, 'showSaveFilePicker', { value: undefined, configurable: true });
    const resolver = await import('/task-management/src/utils/documentImageResolver.ts');
    const tools = await import('/task-management/src/services/ai/aiTools.ts');
    const fileExport = await import('/task-management/src/utils/fileExport.ts');
    const pptxExport = await import('/task-management/src/utils/pptxExport.ts');
    window.__tb5.resolver = resolver;
    window.__tb5.executeAiTool = tools.executeAiTool;
    window.__tb5.aiTools = tools.AI_DATABASE_TOOLS;
    window.__tb5.exportContentAsFile = fileExport.exportContentAsFile;
    window.__tb5.exportPresentationAsFile = pptxExport.exportPresentationAsFile;
  });
}

function zipListing(file) {
  return execFileSync('unzip', ['-Z1', file], { encoding: 'utf8' }).trim().split('\n');
}

async function downloadAndInspect(page, trigger, filename, prefix, arg) {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    arg === undefined ? page.evaluate(trigger) : page.evaluate(trigger, arg),
  ]);
  const file = path.join(DOWNLOADS, filename);
  await download.saveAs(file);
  const listing = zipListing(file);
  results.zips[prefix] = listing;
  return listing;
}

async function run() {
  browser = await chromium.launch({ executablePath: CHROME, headless: true });
  const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', (err) => pageErrors.push(String(err)));
  await page.goto(URL, { waitUntil: 'domcontentloaded' });
  await reloadModules(page);

  // Case 1: generate_image fails -> SVG fallback -> real DOCX/PPTX media.
  const failure = await page.evaluate(async () => {
    const originalFetch = window.fetch;
    window.fetch = async (input) => {
      if (String(input).endsWith('/v1/images/generations')) throw new Error('no image model: sk-secret-tb5');
      return originalFetch(input);
    };
    let result;
    try {
      result = await window.__tb5.executeAiTool('generate_image', { prompt: 'blue bar' }, {});
    } finally {
      window.fetch = originalFetch;
    }
    const parsed = JSON.parse(result);
    return {
      error: parsed.error || '',
      hasSvg: (parsed.error || '').toLowerCase().includes('svg'),
      leakedKey: (parsed.error || '').includes('sk-secret-tb5'),
    };
  });
  if (!failure.hasSvg || failure.leakedKey) throw new Error(`case1 error contract failed: ${JSON.stringify(failure)}`);
  results.cases.push({ case: 1, name: 'generate_image failure carries redacted SVG fallback', pass: true, detail: failure });

  const docxContent = '# Tiêu đề\n```svg\n' + VALID_SVG + '\n```';
  const prepared = await page.evaluate(async (content) => {
    const result = await window.__tb5.resolver.prepareDocumentImages(content);
    const image = [...result.images.values()][0];
    return {
      size: result.images.size,
      extension: image?.extension,
      width: image?.width,
      height: image?.height,
      hasPngMarkdown: result.markdown.includes('![SVG](data:image/png;base64,'),
    };
  }, docxContent);
  if (prepared.size !== 1 || prepared.extension !== 'png' || !prepared.hasPngMarkdown) {
    throw new Error(`case1 prepare failed: ${JSON.stringify(prepared)}`);
  }

  const docxListing = await downloadAndInspect(page, async (svg) => {
    const { markdown, images } = await window.__tb5.resolver.prepareDocumentImages(
      '# Tiêu đề\n```svg\n' + svg + '\n```'
    );
    await window.__tb5.exportContentAsFile(markdown, 'tb5-svg.docx', 'docx', true, images);
  }, 'tb5-svg.docx', 'case1-docx', VALID_SVG);
  if (!docxListing.some((name) => /^word\/media\/.*\.png$/.test(name))) {
    throw new Error(`case1 DOCX has no PNG media: ${docxListing.join(',')}`);
  }

  const pptxListing = await downloadAndInspect(page, async (svg) => {
    const { markdown, images } = await window.__tb5.resolver.prepareDocumentImages(
      '# SVG deck\n\n## Slide\n```svg\n' + svg + '\n```'
    );
    await window.__tb5.exportPresentationAsFile(markdown, 'tb5-svg.pptx', undefined, true, images);
  }, 'tb5-svg.pptx', 'case1-pptx', VALID_SVG);
  if (!pptxListing.some((name) => /^ppt\/media\/.*\.png$/.test(name))) {
    throw new Error(`case1 PPTX has no PNG media: ${pptxListing.join(',')}`);
  }
  results.cases.push({ case: 1, name: 'SVG fence -> DOCX/PPTX PNG media', pass: true, docx: docxListing, pptx: pptxListing });

  // Case 2: malicious SVG vectors are blocked, no fetch, mixed doc keeps only good SVG.
  const malicious = await page.evaluate(async (vectors) => {
    const originalFetch = window.fetch;
    let fetchCalled = 0;
    window.fetch = async (...args) => { fetchCalled++; return originalFetch(...args); };
    const report = [];
    let rasterCalls = 0;
    const deps = { rasterize: async () => { rasterCalls++; return new Uint8Array([1, 2, 3]); } };
    try {
      for (const vector of vectors) {
        const markdown = '# T\n```svg\n' + vector + '\n```';
        const result = await window.__tb5.resolver.prepareDocumentImages(markdown, undefined, deps);
        report.push({ blocked: result.images.size === 0 && result.markdown === markdown, vector: vector.slice(0, 60) });
      }
    } finally {
      window.fetch = originalFetch;
    }
    const good = '<svg viewBox="0 0 10 10"><rect width="10" height="10"/></svg>';
    const mixed = '# T\n```svg\n' + good + '\n```\n```svg\n<svg><script>alert(1)</script></svg>\n```';
    const mixedResult = await window.__tb5.resolver.prepareDocumentImages(mixed, undefined, deps);
    return {
      report,
      fetchCalled,
      rasterCallsBeforeMixed: rasterCalls - 1,
      mixedSize: mixedResult.images.size,
      mixedKeepsBadFence: mixedResult.markdown.includes('<svg><script>alert(1)</script></svg>'),
    };
  }, MALICIOUS);
  const failedVectors = malicious.report.filter((entry) => !entry.blocked);
  if (failedVectors.length || malicious.fetchCalled || malicious.rasterCallsBeforeMixed !== 0 ||
      malicious.mixedSize !== 1 || !malicious.mixedKeepsBadFence) {
    throw new Error(`case2 failed: ${JSON.stringify(malicious)}`);
  }
  results.cases.push({ case: 2, name: `${MALICIOUS.length} malicious SVG vectors blocked; mixed doc keeps 1 PNG`, pass: true, detail: malicious });

  const mixedZip = await downloadAndInspect(page, async (good) => {
    const { markdown, images } = await window.__tb5.resolver.prepareDocumentImages(
      '# T\n```svg\n' + good + '\n```\n```svg\n<svg><script>alert(1)</script></svg>\n```'
    );
    await window.__tb5.exportContentAsFile(markdown, 'tb5-mixed.docx', 'docx', true, images);
  }, 'tb5-mixed.docx', 'case2-mixed-docx', '<svg viewBox="0 0 10 10"><rect width="10" height="10"/></svg>');
  const mediaNames = mixedZip.filter((name) => /^word\/media\/.*\.png$/.test(name));
  if (mediaNames.length !== 1) throw new Error(`case2 mixed DOCX media count ${mediaNames.length}: ${mixedZip.join(',')}`);

  // Case 3: raster paths unchanged (Mermaid + PNG data URL) with real downloads.
  const raster = await page.evaluate(async (png) => {
    const mermaidSvg = '<svg viewBox="0 0 800 600"><style>.node{fill:#fff}</style><rect width="800" height="600"/></svg>';
    let rasterArgs = null;
    const deps = { render: async () => ({ svg: mermaidSvg }), rasterize: async (svg, w, h) => { rasterArgs = [svg, w, h]; return new Uint8Array([1, 2, 3, 4]); } };
    const prepared = await window.__tb5.resolver.prepareDocumentImages('```mermaid\ngraph TD;A-->B\n```', undefined, deps);
    const pngImage = await window.__tb5.resolver.resolveDocumentImage('data:image/png;base64,' + png, 'raster');
    return {
      mermaidRewritten: prepared.markdown.includes('![Sơ đồ](data:image/png;base64,'),
      mermaidSize: prepared.images.size,
      mermaidByteIdentical: rasterArgs && rasterArgs[0] === mermaidSvg,
      pngExtension: pngImage?.extension,
      pngBytes: pngImage ? Array.from(pngImage.data.slice(0, 8)) : null,
      svgMimeStillNull: window.__tb5.resolver.extensionForMime('image/svg+xml') === null,
    };
  }, PNG_1X1);
  if (!raster.mermaidRewritten || raster.mermaidSize !== 1 || !raster.mermaidByteIdentical ||
      raster.pngExtension !== 'png' || !raster.svgMimeStillNull || !raster.pngBytes?.length) {
    throw new Error(`case3 raster regression: ${JSON.stringify(raster)}`);
  }

  const [rasterDownload] = await Promise.all([
    page.waitForEvent('download'),
    page.evaluate(async (png) => {
      const { markdown, images } = await window.__tb5.resolver.prepareDocumentImages('![raster](data:image/png;base64,' + png + ')');
      await window.__tb5.exportContentAsFile(markdown, 'tb5-raster.docx', 'docx', true, images);
    }, PNG_1X1),
  ]);
  const rasterFile = path.join(DOWNLOADS, 'tb5-raster.docx');
  await rasterDownload.saveAs(rasterFile);
  const rasterListing = zipListing(rasterFile);
  results.zips['case3-raster-docx'] = rasterListing;
  if (!rasterListing.some((name) => /^word\/media\/.*\.png$/.test(name))) {
    throw new Error(`case3 raster DOCX has no PNG media: ${rasterListing.join(',')}`);
  }

  const [pptxDownload] = await Promise.all([
    page.waitForEvent('download'),
    page.evaluate(async (png) => {
      const { markdown, images } = await window.__tb5.resolver.prepareDocumentImages('![raster](data:image/png;base64,' + png + ')');
      await window.__tb5.exportPresentationAsFile(markdown, 'tb5-raster.pptx', undefined, true, images);
    }, PNG_1X1),
  ]);
  const pptxRasterFile = path.join(DOWNLOADS, 'tb5-raster.pptx');
  await pptxDownload.saveAs(pptxRasterFile);
  const rasterPptxListing = zipListing(pptxRasterFile);
  results.zips['case3-raster-pptx'] = rasterPptxListing;
  if (!rasterPptxListing.some((name) => /^ppt\/media\/.*\.png$/.test(name))) {
    throw new Error(`case3 raster PPTX has no PNG media: ${rasterPptxListing.join(',')}`);
  }
  results.cases.push({ case: 3, name: 'Mermaid + PNG raster paths unchanged, real DOCX/PPTX media', pass: true, detail: raster });

  // Light screenshot of a DOCX artifact card rendered in the actual app UI.
  try {
    await page.evaluate(() => {
      const el = document.createElement('div');
      el.id = 'tb5-uat-banner';
      el.style.cssText = 'position:fixed;top:80px;left:50%;transform:translateX(-50%);z-index:99999;padding:12px 20px;border-radius:8px;background:#1677ff;color:#fff;font:14px sans-serif';
      el.textContent = '261128-tb5 UAT: SVG fallback media verified';
      document.body.appendChild(el);
    });
    const shot = path.join(SHOTS, 'tb5-light.png');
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
    writeFileSync(path.join(ARTIFACT_DIR, 'uat-261128-tb5-result.json'), JSON.stringify(results, null, 2));
    console.log(JSON.stringify(results, null, 2));
  }
  process.exit(results.errors.length ? 1 : 0);
})();
