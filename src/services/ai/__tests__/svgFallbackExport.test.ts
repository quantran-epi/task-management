import { describe, it, expect, vi } from 'vitest';
import JSZip from 'jszip';
import { executeAiTool } from '../aiTools';
import { exportContentAsFile } from '../../../utils/fileExport';
import { exportPresentationAsFile } from '../../../utils/pptxExport';
import { deserializeDocumentImages } from '../../../utils/documentImageResolver';

// Deterministic rasterizer injected at the resolver owner; jsdom has no canvas.
// Everything downstream (tool contract, serialization, export, zip) runs real code.
const PNG_B64 = vi.hoisted(
  () => 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
);

vi.mock('../../../utils/documentImageResolver', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../utils/documentImageResolver')>();
  const bytes = Uint8Array.from(Buffer.from(PNG_B64, 'base64'));
  return {
    ...actual,
    prepareDocumentImages: (markdown: string, db?: unknown) =>
      actual.prepareDocumentImages(markdown, db as never, { rasterize: async () => bytes }),
  };
});

const SVG = '<svg viewBox="0 0 10 10"><rect width="10" height="10"/></svg>';
const DOCX_INPUT = `# Tiêu đề\n\`\`\`svg\n${SVG}\n\`\`\``;

async function zipNames(blob: Blob): Promise<string[]> {
  const zip = await JSZip.loadAsync(await blob.arrayBuffer());
  return Object.keys(zip.files);
}

describe('SVG fallback artifact survives tool result -> chat card re-download', () => {
  it('generate_file stores rewritten PNG markdown in the artifact, never raw SVG', async () => {
    const result = JSON.parse(
      await executeAiTool('generate_file', { filename: 'report.docx', format: 'docx', content: DOCX_INPUT }, {} as never)
    );
    expect(result.success).toBe(true);
    // RED: today the artifact carries the original args.content with the raw <svg> fence.
    expect(result.content).not.toContain('<svg');
    expect(result.content).not.toContain('```svg');
    expect(result.content).toContain('![SVG](data:image/png;base64,');
    expect(result.images?.length).toBe(1);
    expect(result.images?.[0]?.extension).toBe('png');
  });

  it('DOCX re-export from stored artifact contains real PNG media and no raw SVG text', async () => {
    const toolResult = JSON.parse(
      await executeAiTool('generate_file', { filename: 'report.docx', format: 'docx', content: DOCX_INPUT }, {} as never)
    );
    const images = deserializeDocumentImages(toolResult.images);
    // This is exactly ChatMessageBubble.handleDownloadGeneratedFile's export path.
    const { blob } = await exportContentAsFile(toolResult.content, 'report.docx', 'docx', false, images);
    const names = await zipNames(blob);
    expect(names.some((name) => /^word\/media\/.*\.png$/.test(name))).toBe(true);
    const zip = await JSZip.loadAsync(await blob.arrayBuffer());
    const documentXml = await zip.file('word/document.xml')!.async('string');
    expect(documentXml).not.toContain('<svg');
  });

  it('generate_pptx stores rewritten PNG markdown in the artifact, never raw SVG', async () => {
    const result = JSON.parse(
      await executeAiTool(
        'generate_pptx',
        { filename: 'deck.pptx', markdownContent: `# Deck\n\n## Slide\n\`\`\`svg\n${SVG}\n\`\`\`` },
        {} as never
      )
    );
    expect(result.success).toBe(true);
    expect(result.content).not.toContain('<svg');
    expect(result.content).not.toContain('```svg');
    expect(result.content).toContain('![SVG](data:image/png;base64,');
    expect(result.images?.[0]?.extension).toBe('png');
  });

  it('PPTX re-export from stored artifact contains real PNG media', async () => {
    const toolResult = JSON.parse(
      await executeAiTool(
        'generate_pptx',
        { filename: 'deck.pptx', markdownContent: `# Deck\n\n## Slide\n\`\`\`svg\n${SVG}\n\`\`\`` },
        {} as never
      )
    );
    const images = deserializeDocumentImages(toolResult.images);
    const { blob } = await exportPresentationAsFile(toolResult.content, 'deck.pptx', undefined, false, images);
    const names = await zipNames(blob);
    expect(names.some((name) => /^ppt\/media\/.*\.png$/.test(name))).toBe(true);
  });
});
