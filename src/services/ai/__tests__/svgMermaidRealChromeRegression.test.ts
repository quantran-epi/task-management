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

const FAKE_MERMAID_SVG =
  '<svg aria-roledescription="flowchart-v2" viewBox="0 0 200 100" xmlns="http://www.w3.org/2000/svg">\n' +
  '  <rect width="200" height="100"/>\n' +
  '</svg>';

vi.mock('../../../utils/documentImageResolver', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../utils/documentImageResolver')>();
  return {
    ...actual,
    prepareDocumentImages: (markdown: string, db?: never) =>
      actual.prepareDocumentImages(markdown, db as never, {
        render: async () => ({ svg: FAKE_MERMAID_SVG }),
        rasterize: async () => PNG_BYTES,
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
});
