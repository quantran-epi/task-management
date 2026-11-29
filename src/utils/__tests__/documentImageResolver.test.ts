import { describe, expect, it, vi } from 'vitest';
import {
  DOCUMENT_IMAGE_LIMITS,
  captionUnresolvedDiagramBlocks,
  deserializeDocumentImages,
  extensionForMime,
  prepareDocumentImages,
  renderMermaidToPng,
  renderSvgToPng,
  resolveDocumentImage,
  sanitizeSvgForRaster,
  serializeDocumentImages,
} from '../documentImageResolver';
import { BackupChatMessageRecordSchema } from '../../validation/backupSchemas';

const PNG_1X1 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

describe('documentImageResolver', () => {
  it('accepts data:image/png and decodes bytes', async () => {
    const image = await resolveDocumentImage(`data:image/png;base64,${PNG_1X1}`, 'alt');
    expect(image?.extension).toBe('png');
    expect(image?.data.length).toBeGreaterThan(0);
    expect(image?.alt).toBe('alt');
  });

  it('rejects dangerous schemes and non-image data URLs without fetching', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    for (const src of [
      'file:///etc/passwd',
      'javascript:alert(1)',
      'data:text/html;base64,AAAA',
      'ftp://example.com/a.png',
    ]) {
      expect(await resolveDocumentImage(src, '')).toBeNull();
    }
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it('resolves attachment: token from noteAttachments', async () => {
    const blob = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' });
    const db = { noteAttachments: { get: vi.fn().mockResolvedValue({ data: blob, mimeType: 'image/png' }) } } as any;
    const image = await resolveDocumentImage('attachment:abc123', 'att', db);
    expect(image?.extension).toBe('png');
    expect(db.noteAttachments.get).toHaveBeenCalledWith('abc123');
  });

  it('fetches http(s) image with strict content-type and no credentials', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      url: 'https://example.com/a.png',
      headers: new Headers({ 'content-type': 'image/png' }),
      arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer,
    } as Response);
    const image = await resolveDocumentImage('https://example.com/a.png', 'net');
    expect(image?.extension).toBe('png');
    expect(fetchSpy).toHaveBeenCalledWith(
      'https://example.com/a.png',
      expect.objectContaining({ credentials: 'omit', referrerPolicy: 'no-referrer' })
    );
    fetchSpy.mockRestore();
  });

  it('drops oversized data URLs', async () => {
    const huge = btoa('x'.repeat(DOCUMENT_IMAGE_LIMITS.maxImageBytes + 1));
    expect(await resolveDocumentImage(`data:image/png;base64,${huge}`, '')).toBeNull();
  });

  it('renders mermaid with injected renderer and rewrites markdown', async () => {
    const fakeSvg = '<svg viewBox="0 0 800 600"><rect width="800" height="600"/></svg>';
    const deps = {
      render: vi.fn().mockResolvedValue({ svg: fakeSvg }),
      rasterize: vi.fn().mockResolvedValue(new Uint8Array([1, 2, 3, 4])),
    };
    const result = await renderMermaidToPng('graph TD;A-->B', deps);
    expect(result?.extension).toBe('png');
    expect(result?.width).toBe(800);
    expect(deps.render).toHaveBeenCalled();

    const prepared = await prepareDocumentImages('# Doc\n```mermaid\ngraph TD;A-->B\n```', undefined, deps);
    expect(prepared.markdown).toContain('![Sơ đồ](data:image/png;base64,');
    expect(prepared.images.size).toBe(1);
  });

  it('fetch failure does not throw and image is skipped', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'));
    const prepared = await prepareDocumentImages('![x](https://bad.invalid/a.png)');
    expect(prepared.images.size).toBe(0);
    expect(prepared.markdown).toContain('![x](https://bad.invalid/a.png)');
    fetchSpy.mockRestore();
  });

  it('renders untagged Mermaid fence into PNG and strips raw code', async () => {
    const fakeSvg = '<svg viewBox="0 0 800 600"><rect width="800" height="600"/></svg>';
    const deps = {
      render: vi.fn().mockResolvedValue({ svg: fakeSvg }),
      rasterize: vi.fn().mockResolvedValue(new Uint8Array([1, 2, 3, 4])),
    };
    const code = 'flowchart TD\n  A-->B';
    const prepared = await prepareDocumentImages('# Doc\n```\n' + code + '\n```', undefined, deps);
    expect(prepared.images.size).toBe(1);
    expect(prepared.markdown).toContain('![Sơ đồ](data:image/png;base64,');
    expect(prepared.markdown).not.toContain('```');
    expect(deps.render).toHaveBeenCalledWith(expect.any(String), code);
  });

  it('captions untagged Mermaid fence instead of leaking raw diagram code', () => {
    const captioned = captionUnresolvedDiagramBlocks('# Doc\n```\nflowchart TD\n  A-->B\n```');
    expect(captioned).toContain('[Sơ đồ Mermaid: không thể hiển thị]');
    expect(captioned).not.toContain('flowchart');
  });

  it('renders untagged SVG fence through the SVG path, never the Mermaid renderer', async () => {
    const svg = '<svg viewBox="0 0 120 60"><rect width="120" height="60" fill="#1677ff"/></svg>';
    const deps = {
      render: vi.fn().mockResolvedValue({ svg: '<svg viewBox="0 0 800 600"><rect width="800" height="600"/></svg>' }),
      rasterize: vi.fn().mockResolvedValue(new Uint8Array([1, 2, 3, 4])),
    };
    const prepared = await prepareDocumentImages('# Doc\n```\n' + svg + '\n```', undefined, deps);
    expect(prepared.images.size).toBe(1);
    expect(deps.render).not.toHaveBeenCalled();
    expect(deps.rasterize).toHaveBeenCalledWith(expect.stringContaining('<rect'), 120, 60);
    expect(prepared.markdown).toContain('![SVG](data:image/png;base64,');
    expect(prepared.markdown).not.toContain('```');
    expect(prepared.blocks[0]).toEqual({ kind: 'svg', resolved: true });
  });

  it('captions untagged SVG fence as SVG, not Mermaid', () => {
    const svg = '<svg viewBox="0 0 10 10"><rect width="10" height="10"/></svg>';
    const captioned = captionUnresolvedDiagramBlocks('# Doc\n```\n' + svg + '\n```');
    expect(captioned).toContain('[Sơ đồ SVG: không thể hiển thị]');
    expect(captioned).not.toContain('flowchart');
    expect(captioned).not.toContain('<svg');
  });

  // 261129-h3z: sample code mentioning <svg> is data, not a diagram.
  it('keeps untagged sample code with literal <svg> intact and never captions it', async () => {
    const sampleLine = '  const icon = `<svg viewBox="0 0 10 10"></svg>`; // dùng <svg> làm ví dụ';
    const sample = '# Doc\n```js\n' + sampleLine + '\n```';
    const deps = {
      render: vi.fn().mockResolvedValue({ svg: '<svg viewBox="0 0 800 600"><rect width="800" height="600"/></svg>' }),
      rasterize: vi.fn().mockResolvedValue(new Uint8Array([1, 2, 3])),
    };
    const prepared = await prepareDocumentImages(sample, undefined, deps);
    expect(prepared.images.size).toBe(0);
    expect(prepared.markdown).toContain(sampleLine);
    expect(prepared.markdown).toContain('```');
    expect(prepared.blocks).toEqual([]);
    expect(deps.render).not.toHaveBeenCalled();
    expect(deps.rasterize).not.toHaveBeenCalled();
    expect(captionUnresolvedDiagramBlocks(sample)).toBe(sample);
  });

  it('renders tagged Mermaid with <svg> in a label through the Mermaid renderer', async () => {
    const code = 'flowchart TD\n  A["dùng <svg> trong label"] --> B';
    const fakeSvg = '<svg viewBox="0 0 800 600"><rect width="800" height="600"/></svg>';
    const deps = {
      render: vi.fn().mockResolvedValue({ svg: fakeSvg }),
      rasterize: vi.fn().mockResolvedValue(new Uint8Array([1, 2, 3])),
    };
    const prepared = await prepareDocumentImages('```mermaid\n' + code + '\n```', undefined, deps);
    expect(deps.render).toHaveBeenCalledWith(expect.any(String), code);
    expect(deps.rasterize).toHaveBeenCalledWith(fakeSvg, 800, 600);
    expect([...prepared.images.values()][0]?.extension).toBe('png');
    expect(prepared.markdown).toContain('![Sơ đồ](data:image/png;base64,');
    expect(prepared.markdown).not.toContain('data:image/svg');
  });

  it('accepts BMP but rejects webp/SVG: webp is not rasterized because docx.ImageRun supports only jpg/png/gif/bmp', async () => {
    const bmp = await resolveDocumentImage('data:image/bmp;base64,Qk02AAAAAAAAAAAA', 'bmp');
    expect(bmp?.extension).toBe('bmp');
    expect(extensionForMime('image/bmp')).toBe('bmp');
    expect(extensionForMime('image/webp')).toBeNull();
    expect(extensionForMime('image/svg+xml')).toBeNull();
    expect(await resolveDocumentImage('data:image/webp;base64,AAAA', 'webp')).toBeNull();
  });

  it('round-trips serialized images with bytes, dimensions and alt intact', () => {
    const src = 'data:image/png;base64,' + PNG_1X1;
    const original = new Map([
      [src, { data: new Uint8Array([1, 2, 3, 4]), extension: 'png' as const, width: 1, height: 2, alt: 'x' }],
    ]);
    const entries = serializeDocumentImages(original);
    expect(serializeDocumentImages()).toBeUndefined();
    expect(serializeDocumentImages(new Map())).toBeUndefined();
    expect(entries).toEqual([
      { src, data: 'AQIDBA==', extension: 'png', width: 1, height: 2, alt: 'x' },
    ]);
    const restored = deserializeDocumentImages(entries)!;
    expect(restored.get(src)).toEqual(original.get(src));
    expect(deserializeDocumentImages()).toBeUndefined();
  });

  it('skips malformed backup image entries instead of throwing', () => {
    const restored = deserializeDocumentImages([
      { src: 'bad-ext', data: 'AQIDBA==', extension: 'webp' as any, width: 1, height: 1 },
      { src: 'bad-b64', data: '!!!', extension: 'png', width: 1, height: 1 },
      { src: 'ok', data: 'AQIDBA==', extension: 'bmp', width: 3, height: 4 },
    ]);
    expect(restored?.size).toBe(1);
    expect(restored?.get('ok')?.extension).toBe('bmp');
    expect(restored?.get('ok')?.data).toEqual(new Uint8Array([1, 2, 3, 4]));
  });

  it('keeps generatedFiles[].images through backup schema parse', () => {
    const images = [{ src: 'x', data: 'AQIDBA==', extension: 'png' as const, width: 1, height: 1 }];
    const parsed = BackupChatMessageRecordSchema.parse({
      id: '00000000-0000-4000-8000-000000000001',
      threadId: '00000000-0000-4000-8000-000000000002',
      role: 'assistant',
      content: 'hi',
      createdAt: '2026-11-28T00:00:00.000Z',
      generatedFiles: [{ id: 'tool-1', filename: 'a.docx', format: 'docx', sizeBytes: 1, images }],
    });
    expect(parsed.generatedFiles?.[0]?.images).toEqual(images);
  });

  // 261128-tb5: strict SVG fallback — whitelist validator + canvas raster.
  it('rasterizes a valid ```svg fence into a PNG image and rewrites markdown', async () => {
    const svg = '<svg viewBox="0 0 120 60"><rect width="120" height="60" fill="#1677ff"/></svg>';
    const rasterize = vi.fn().mockResolvedValue(new Uint8Array([1, 2, 3, 4]));
    const prepared = await prepareDocumentImages(
      '# T\n```svg\n' + svg + '\n```',
      undefined,
      { rasterize }
    );
    expect(prepared.images.size).toBe(1);
    const image = [...prepared.images.values()][0]!;
    expect(image.extension).toBe('png');
    expect(image.width).toBe(120);
    expect(image.height).toBe(60);
    expect(rasterize).toHaveBeenCalledWith(expect.stringContaining('<rect'), 120, 60);
    expect(prepared.markdown).not.toContain('```svg');
    expect(prepared.markdown).toContain('![SVG](data:image/png;base64,');
  });

  it('renderSvgToPng sanitizes first, uses viewBox dimensions and honours raster failure/empty', async () => {
    const svg = '<svg viewBox="0 0 100 50"><rect width="100" height="50"/></svg>';
    const rasterize = vi.fn().mockResolvedValue(new Uint8Array([1, 2, 3]));
    const image = await renderSvgToPng(svg, { rasterize });
    expect(image?.extension).toBe('png');
    expect(image?.width).toBe(100);
    expect(image?.height).toBe(50);
    expect(rasterize).toHaveBeenCalledWith(expect.stringContaining('<rect'), 100, 50);

    rasterize.mockResolvedValueOnce(null);
    expect(await renderSvgToPng(svg, { rasterize })).toBeNull();
    rasterize.mockResolvedValueOnce(new Uint8Array());
    expect(await renderSvgToPng(svg, { rasterize })).toBeNull();
    rasterize.mockResolvedValueOnce(new Uint8Array(DOCUMENT_IMAGE_LIMITS.maxImageBytes + 1));
    expect(await renderSvgToPng(svg, { rasterize })).toBeNull();
  });

  it('resolves data:image/svg+xml;base64 as a raster PNG without changing extensionForMime', async () => {
    const svg = '<svg viewBox="0 0 10 10"><rect width="10" height="10"/></svg>';
    const src = `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(svg)))}`;
    const rasterize = vi.fn().mockResolvedValue(new Uint8Array([9, 8, 7]));
    const image = await renderSvgToPng(svg, { rasterize });
    expect(image?.extension).toBe('png');
    expect(extensionForMime('image/svg+xml')).toBeNull();
    // resolveDocumentImage uses the real rasterize (no canvas in jsdom) — assert the branch returns null, not a raw svg entry.
    expect(await resolveDocumentImage(src, 'svg')).toBeNull();
  });

  it('sanitizeSvgForRaster rejects the full malicious vector table', () => {
    const good = '<svg viewBox="0 0 10 10"><rect width="10" height="10"/></svg>';
    for (const src of [
      '<svg><script>alert(1)</script></svg>',
      '<svg><foreignObject><body/></foreignObject></svg>',
      `<svg><a href="http://evil.example"><rect/></a></svg>`,
      `<svg><image href="http://evil.example/x.png"/></svg>`,
      '<svg><rect xlink:href="http://evil.example"/></svg>',
      '<svg><rect onclick="alert(1)"/></svg>',
      `<svg><rect style="background:url(http://evil.example/x)"/></svg>`,
      '<svg><style>@import url(http://evil.example/x.css);</style></svg>',
      '<svg><animate attributeName="x" values="1;2"/></svg>',
      '<svg><animateTransform attributeName="transform"/></svg>',
      '<svg><set attributeName="x" to="1"/></svg>',
      '<svg><iframe src="http://evil.example"/></svg>',
      '<svg><embed src="http://evil.example"/></svg>',
      '<svg><object data="http://evil.example"/></svg>',
      '<svg><link rel="stylesheet" href="http://evil.example"/></svg>',
      '<svg><meta http-equiv="refresh" content="0"/></svg>',
      '<svg><base href="http://evil.example"/></svg>',
      `<svg><rect fill="data:text/html,<script>alert(1)</script>"/></svg>`,
      `<svg><rect fill="javascript:alert(1)"/></svg>`,
      '<svg><rect fill="url(#grad)"/></svg>',
      '<svg viewBox="0 0 10 10"><!-- <script>alert(1)</script> --><rect/></svg>',
      '<!DOCTYPE svg [<!ENTITY x "boom">]><svg><rect/></svg>',
      '<html><body><svg/></body></html>',
      '<svg><rect/></svg>' + 'x'.repeat(200_001),
    ]) {
      expect(sanitizeSvgForRaster(src), src.slice(0, 90)).toBeNull();
    }
    expect(sanitizeSvgForRaster(good)).toContain('<svg');
  });

  it('blocks hazardous fences, keeps markdown intact and never calls fetch; mixed doc keeps only the good SVG', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const rasterize = vi.fn().mockResolvedValue(new Uint8Array([1, 2, 3]));
    for (const bad of [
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
    ]) {
      const markdown = '# T\n```svg\n' + bad + '\n```';
      const prepared = await prepareDocumentImages(markdown, undefined, { rasterize });
      expect(prepared.images.size, bad.slice(0, 80)).toBe(0);
      // Failed blocks must be captioned, never shipped as raw code/doc markup.
      expect(prepared.markdown, bad.slice(0, 80)).not.toContain('<svg');
      expect(prepared.markdown, bad.slice(0, 80)).toContain('không thể hiển thị');
    }
    expect(rasterize).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();

    const good = '<svg viewBox="0 0 10 10"><rect width="10" height="10"/></svg>';
    const mixed = '# T\n```svg\n' + good + '\n```\n```svg\n<svg><script>alert(1)</script></svg>\n```';
    const prepared = await prepareDocumentImages(mixed, undefined, { rasterize });
    expect(prepared.images.size).toBe(1);
    expect(rasterize).toHaveBeenCalledTimes(1);
    expect(prepared.markdown).toContain('![SVG](data:image/png;base64,');
    expect(prepared.markdown).toContain('[Sơ đồ SVG: không thể hiển thị]');
    expect(prepared.markdown).not.toContain('<svg');
    fetchSpy.mockRestore();
  });

  it('accepts an internal url(#id) reference defined in the same SVG but rejects external/undefined refs', () => {
    const withGradient =
      '<svg viewBox="0 0 10 10"><defs><linearGradient id="g"><stop stop-color="#fff"/></linearGradient></defs>' +
      '<rect width="10" height="10" fill="url(#g)"/></svg>';
    expect(sanitizeSvgForRaster(withGradient)).toContain('<svg');
    expect(
      sanitizeSvgForRaster('<svg viewBox="0 0 10 10"><rect width="10" height="10" fill="url(#missing)"/></svg>')
    ).toBeNull();
    expect(
      sanitizeSvgForRaster('<svg viewBox="0 0 10 10"><rect width="10" height="10" fill="url(http://evil/x)"/></svg>')
    ).toBeNull();
  });

  it('rasterizes bare inline <svg> (no fence) so DOCX never stores SVG markup as text', async () => {
    const svg = '<svg viewBox="0 0 10 10"><rect width="10" height="10"/></svg>';
    const rasterize = vi.fn().mockResolvedValue(new Uint8Array([1, 2, 3]));
    const prepared = await prepareDocumentImages(`# T\n${svg}`, undefined, { rasterize });
    expect(prepared.images.size).toBe(1);
    expect(prepared.markdown).not.toContain('<svg');
    expect(prepared.markdown).toContain('![SVG](data:image/png;base64,');
  });

  it('keeps mermaid byte-identical and does not pass its style-bearing SVG through the strict sanitizer', async () => {
    const styled =
      '<svg viewBox="0 0 800 600"><style>.node{fill:#fff}</style><rect width="800" height="600"/></svg>';
    const rasterize = vi.fn().mockResolvedValue(new Uint8Array([1, 2, 3]));
    const prepared = await prepareDocumentImages(
      '```mermaid\ngraph TD;A-->B\n```',
      undefined,
      { render: vi.fn().mockResolvedValue({ svg: styled }), rasterize }
    );
    expect(prepared.images.size).toBe(1);
    expect(rasterize).toHaveBeenCalledWith(styled, 800, 600);
    expect(prepared.markdown).toContain('![Sơ đồ](data:image/png;base64,');
  });

  it('rewrites ANSI-prefixed fences and identical repeated fences independently', async () => {
    const deps = {
      render: vi.fn().mockResolvedValue({ svg: '<svg viewBox="0 0 800 600"><rect width="800" height="600"/></svg>' }),
      rasterize: vi.fn().mockResolvedValue(new Uint8Array([1, 2, 3])),
    };
    const fenced = '```mermaid\nflowchart TD\n  A-->B\n```';
    const markdown = `\x1B[31m${fenced}\x1B[0m\n\n${fenced}`;
    const prepared = await prepareDocumentImages(markdown, undefined, deps);
    expect(prepared.images.size).toBe(1);
    expect(prepared.markdown).not.toContain('```');
    expect(prepared.markdown.match(/!\[Sơ đồ\]\(data:image\/png;base64,/g)?.length).toBe(2);
    expect(deps.rasterize).toHaveBeenCalledTimes(2);
  });

  it('accepts safe presentation markers/dashes and strips comments, but still rejects style/CSS', () => {
    const safe =
      '<svg viewBox="0 0 10 10"><defs><marker id="arrow" markerWidth="4" markerHeight="4" refX="2" refY="2"><path d="M0,0 L4,2"/></marker></defs>' +
      '<line x1="0" y1="0" x2="10" y2="10" stroke-dasharray="2,1" marker-end="url(#arrow)"/></svg>';
    expect(sanitizeSvgForRaster(safe)).toContain('<svg');
    expect(sanitizeSvgForRaster(safe)).not.toContain('<!--');
    expect(sanitizeSvgForRaster('<svg><style>.x{fill:red}</style><rect/></svg>')).toBeNull();
    expect(sanitizeSvgForRaster('<svg><rect style="fill:red"/></svg>')).toBeNull();
    expect(sanitizeSvgForRaster('<svg><rect fill="url(#missing)"/></svg>')).toBeNull();
  });
});