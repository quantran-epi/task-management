import { describe, it, expect, vi } from 'vitest';
import JSZip from 'jszip';
import { executeAiTool } from '../aiTools';
import { exportContentAsFile } from '../../../utils/fileExport';
import { exportPresentationAsFile } from '../../../utils/pptxExport';
import {
  deserializeDocumentImages,
  prepareDocumentImages,
  sanitizeSvgForRaster,
} from '../../../utils/documentImageResolver';

// jsdom has no canvas and no real Mermaid layout; inject deterministic raster output at
// the owner seam only. Everything downstream (rewrite, artifact, serialize, zip) is real.
const PNG_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
const PNG_BYTES = Uint8Array.from(Buffer.from(PNG_B64, 'base64'));

let renderCount = 0;
const FAKE_MERMAID_SVG = () =>
  `<svg aria-roledescription="flowchart-v2" viewBox="0 0 200 100" xmlns="http://www.w3.org/2000/svg">\n` +
  `  <rect width="200" height="100" fill="#0${++renderCount % 10}"/>\n` +
  `</svg>`;

vi.mock('../../../utils/documentImageResolver', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../utils/documentImageResolver')>();
  return {
    ...actual,
    prepareDocumentImages: (markdown: string, db?: never) =>
      actual.prepareDocumentImages(markdown, db as never, {
        render: async () => ({ svg: FAKE_MERMAID_SVG() }),
        rasterize: async () => Uint8Array.from([...PNG_BYTES, renderCount % 7]),
      } as never),
  };
});

async function zipInfo(blob: Blob, mediaPrefix: string) {
  const zip = await JSZip.loadAsync(await blob.arrayBuffer());
  const names = Object.keys(zip.files).filter((n) => n.startsWith(mediaPrefix) && n.endsWith('.png'));
  const xml = (await zip.file('word/document.xml')?.async('string')) ?? '';
  return { names, xml };
}

describe('SVG/Mermaid raw-code DOCX regression (real-Chrome repro patterns)', () => {
  it('RED: sanitizer accepts pretty-printed SVG with whitespace text nodes and <text> content', () => {
    const pretty =
      '<svg viewBox="0 0 200 100" xmlns="http://www.w3.org/2000/svg">\n' +
      '  <rect width="200" height="100" fill="#4F46E5"/>\n' +
      '  <text x="20" y="50" font-size="16">Hello</text>\n' +
      '</svg>';
    expect(String(sanitizeSvgForRaster(pretty))).toContain('<svg');
  });

  it('RED: SVG fence fallback artifact has PNG image and DOCX has media (no raw SVG)', async () => {
    const svg =
      '<svg viewBox="0 0 200 100" xmlns="http://www.w3.org/2000/svg">\n' +
      '  <rect width="200" height="100" fill="#4F46E5"/>\n' +
      '</svg>';
    const result = JSON.parse(
      await executeAiTool(
        'generate_file',
        { filename: 'fallback.docx', format: 'docx', content: `# Sơ đồ\n\n\`\`\`svg\n${svg}\n\`\`\`` },
        {} as never
      )
    );
    expect(result.content).not.toContain('```svg');
    expect(result.content).toContain('![SVG](data:image/png;base64,');
    expect(result.images?.length).toBe(1);
    const { blob } = await exportContentAsFile(
      result.content, 'fallback.docx', 'docx', false, deserializeDocumentImages(result.images)
    );
    const { names, xml } = await zipInfo(blob, 'word/media/');
    expect(names.length).toBeGreaterThan(0);
    expect(xml).not.toContain('<svg');
    expect(xml).not.toContain('```svg');
  });

  it('RED: bare SVG (no fence) also rasterizes from model output', async () => {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100" viewBox="0 0 200 100">\n' +
      '  <rect width="200" height="100" fill="#4F46E5"/>\n' +
      '</svg>';
    const prepared = await prepareDocumentImages(`# T\n${svg}`);
    expect(prepared.markdown).not.toContain('<svg');
    expect(prepared.images.size).toBe(1);
  });

  it('RED: Mermaid fence DOCX has media and no raw mermaid/flowchart text', async () => {
    const result = JSON.parse(
      await executeAiTool(
        'generate_file',
        {
          filename: 'mermaid.docx',
          format: 'docx',
          content: '# Sơ đồ\n\n```mermaid\nflowchart TD\n  A[Start] --> B[End]\n```',
        },
        {} as never
      )
    );
    expect(result.content).not.toContain('```mermaid');
    expect(result.content).toContain('![Sơ đồ](data:image/png;base64,');
    expect(result.images?.length).toBe(1);
    const { blob } = await exportContentAsFile(
      result.content, 'mermaid.docx', 'docx', false, deserializeDocumentImages(result.images)
    );
    const { names, xml } = await zipInfo(blob, 'word/media/');
    expect(names.length).toBeGreaterThan(0);
    expect(xml).not.toContain('```mermaid');
    expect(xml).not.toContain(' flowchart');
  });

  it('RED: Mermaid fence PPTX has media', async () => {
    const result = JSON.parse(
      await executeAiTool(
        'generate_pptx',
        {
          filename: 'mermaid.pptx',
          markdownContent: '# Deck\n\n## Slide\n\n```mermaid\nflowchart TD\n  A-->B\n```',
        },
        {} as never
      )
    );
    expect(result.images?.length).toBe(1);
    const { blob } = await exportPresentationAsFile(
      result.content, 'mermaid.pptx', undefined, false, deserializeDocumentImages(result.images)
    );
    const zip = await JSZip.loadAsync(await blob.arrayBuffer());
    expect(Object.keys(zip.files).some((n) => n.startsWith('ppt/media/') && n.endsWith('.png'))).toBe(true);
  });

  it('mixed diagrams: tagged Mermaid + bare sequenceDiagram + SVG with <style> all rasterize (no raw code in DOCX)', async () => {
    // marker/stroke presentation attrs are allowed; <style> is not (no CSS validator yet).
    const styledSvg =
      '<svg viewBox="0 0 200 100" xmlns="http://www.w3.org/2000/svg">\n' +
      '  <defs><marker id="arrow" markerWidth="4" markerHeight="4" refX="2" refY="2"><path d="M0,0 L4,2"/></marker></defs>\n' +
      '  <line x1="0" y1="0" x2="200" y2="100" stroke-dasharray="4,2" marker-end="url(#arrow)"/>\n' +
      '</svg>';
    const raw = [
      '# Hỗn hợp',
      '```mermaid',
      'flowchart TD',
      '  A[Start] --> B[End]',
      '```',
      '',
      'sequenceDiagram',
      '  Alice->>Bob: Hello',
      '',
      '```svg',
      styledSvg,
      '```',
    ].join('\n');
    const result = JSON.parse(
      await executeAiTool(
        'generate_file',
        { filename: 'mixed.docx', format: 'docx', content: raw },
        {} as never
      )
    );
    expect(result.images?.length).toBeGreaterThanOrEqual(2);
    expect(result.content).not.toContain('```mermaid');
    expect(result.content).not.toContain('sequenceDiagram');
    expect(result.content).not.toContain('<svg');
    const { blob } = await exportContentAsFile(
      result.content, 'mixed.docx', 'docx', false, deserializeDocumentImages(result.images)
    );
    const { names, xml } = await zipInfo(blob, 'word/media/');
    expect(names.length).toBeGreaterThanOrEqual(2);
    expect(xml).not.toContain('sequenceDiagram');
    expect(xml).not.toContain('<svg');
    expect(xml).not.toContain('```');
  });

  it('261129-h3z: sample code mentioning <svg> survives DOCX export beside a real SVG fence', async () => {
    const svg =
      '<svg viewBox="0 0 200 100" xmlns="http://www.w3.org/2000/svg">\n' +
      '  <rect width="200" height="100" fill="#4F46E5"/>\n' +
      '</svg>';
    const sampleLine = 'const icon = `<svg viewBox="0 0 10 10"></svg>`; // ví dụ';
    const content = [
      '# Hỗn hợp',
      '```js',
      sampleLine,
      '```',
      '',
      '```',
      svg,
      '```',
    ].join('\n');
    const result = JSON.parse(
      await executeAiTool('generate_file', { filename: 'sample-plus-svg.docx', format: 'docx', content }, {} as never)
    );
    expect(result.content).toContain(sampleLine);
    expect(result.content).toContain('```js');
    expect(result.images?.length).toBe(1);
    const { blob } = await exportContentAsFile(
      result.content, 'sample-plus-svg.docx', 'docx', false, deserializeDocumentImages(result.images)
    );
    const { names, xml } = await zipInfo(blob, 'word/media/');
    expect(names.length).toBeGreaterThan(0);
    expect(xml).toContain('const icon = ');
    expect(xml).not.toContain('<svg');
  });

  it('exportContentAsFile rasterizes raw fence content directly (choke point)', async () => {
    const { blob } = await exportContentAsFile(
      '# T\n\n```mermaid\nflowchart TD\n  A-->B\n```',
      'raw-choke.docx',
      'docx',
      false
    );
    const { names, xml } = await zipInfo(blob, 'word/media/');
    expect(names.length).toBeGreaterThan(0);
    expect(xml).not.toContain('flowchart');
    expect(xml).not.toContain('```mermaid');
  });
});