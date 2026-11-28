import type { TaskPlannerDatabase } from '../db';
import { stripAnsiSequences } from '../services/diagramSaveBridge';
import type { ChatGeneratedFileImage } from '../types/models';

// ponytail: DOCX/PPTX export ceiling — SVG is rasterized to PNG here, never embedded raw into docx.ImageRun.
// webp/SVG stay rejected by extensionForMime: docx.ImageRun accepts only jpg|png|gif|bmp; no new dependency.
// url(#id) references are allowed only when the id is defined inside the same sanitized SVG.
export const DOCUMENT_IMAGE_LIMITS = {
  maxImageBytes: 10 * 1024 * 1024,
  maxTotalBytes: 20 * 1024 * 1024,
  maxImages: 20,
  fetchTimeoutMs: 10000,
} as const;

const MAX_SVG_SOURCE_CHARS = 200_000;
const SVG_FENCE_RE = /```svg\s*\r?\n([\s\S]*?)```/gi;
const BARE_SVG_RE = /<svg\b[^>]*>[\s\S]*?<\/svg\s*>/gi;

export type DocumentImageExtension = 'png' | 'jpeg' | 'gif' | 'bmp';

export interface ResolvedDocumentImage {
  data: Uint8Array;
  extension: DocumentImageExtension;
  alt?: string;
  width: number;
  height: number;
}

export interface PreparedDocumentImages {
  markdown: string;
  images: Map<string, ResolvedDocumentImage>;
}

export interface MermaidRenderer {
  render: (id: string, code: string) => Promise<{ svg: string }>;
}

export interface DocumentImageRasterizer {
  rasterize?: (svg: string, w: number, h: number) => Promise<Uint8Array | null>;
}

export type DocumentImageDeps = Partial<MermaidRenderer> & DocumentImageRasterizer;

const DATA_IMAGE_RE = /^data:image\/(png|jpeg|jpg|gif|bmp);base64,([A-Za-z0-9+/=\s]+)$/i;
const SVG_DATA_IMAGE_RE = /^data:image\/svg\+xml(?:;charset=[^;,]+)?;base64,([A-Za-z0-9+/=\s]+)$/i;

const SVG_ALLOWED_ELEMENTS = new Set([
  'svg', 'g', 'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'text', 'tspan',
  'defs', 'title', 'desc', 'lineargradient', 'radialgradient', 'stop', 'clippath', 'mask', 'pattern',
]);
const SVG_ALLOWED_ATTRIBUTES = new Set([
  'xmlns', 'width', 'height', 'viewBox', 'preserveAspectRatio', 'd', 'fill', 'stroke', 'stroke-width',
  'stroke-linecap', 'stroke-linejoin', 'opacity', 'fill-opacity', 'stroke-opacity', 'x', 'y', 'x1', 'y1',
  'x2', 'y2', 'cx', 'cy', 'r', 'rx', 'ry', 'points', 'transform', 'offset', 'stop-color', 'stop-opacity',
  'gradientUnits', 'gradientTransform', 'clipPathUnits', 'maskUnits', 'patternUnits', 'patternContentUnits',
  'clip-path', 'mask', 'id', 'font-size', 'font-family', 'text-anchor', 'dominant-baseline', 'dx', 'dy',
  'display',
]);
const SVG_FORBIDDEN_VALUE_RE = /@import|javascript:|data:|vbscript:|file:|expression\(|\\/i;
const SVG_URL_RE = /url\(\s*(['"]?)([^'")]*)\1\s*\)/gi;
const SVG_INTERNAL_ID_RE = /^[A-Za-z_][\w.:-]*$/;
// Pretty-printed model SVG carries whitespace text nodes; <text>/<tspan>/<title>/<desc>
// carry visible labels. Text content is inert in SVG (no script/CSS engine), so allow it
// only inside these elements. Everything else stays element-only.
const SVG_TEXT_BEARING_ELEMENTS = new Set(['text', 'tspan', 'title', 'desc']);

export function sanitizeSvgForRaster(svg: string): string | null {
  if (!svg || svg.length > MAX_SVG_SOURCE_CHARS || /<!doctype|<!entity/i.test(svg)) return null;
  if (typeof DOMParser === 'undefined') return null;
  let doc: Document;
  try {
    doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
  } catch {
    return null;
  }
  if (doc.querySelector('parsererror')) return null;
  const walker = doc.createTreeWalker(doc, NodeFilter.SHOW_ALL);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.nodeType === Node.ELEMENT_NODE || node.nodeType === Node.DOCUMENT_NODE) continue;
    if (node.nodeType === Node.TEXT_NODE) {
      // Whitespace between elements, plus labels inside text-bearing elements, are safe.
      const parent = node.parentElement;
      const hasText = (node.textContent || '').trim() !== '';
      if (!parent || (hasText && !SVG_TEXT_BEARING_ELEMENTS.has(parent.localName.toLowerCase()))) return null;
      continue;
    }
    return null;
  }
  const root = doc.documentElement;
  if (!root || root.localName !== 'svg' || (root.namespaceURI && root.namespaceURI !== 'http://www.w3.org/2000/svg')) return null;

  const allNodes = Array.from(root.getElementsByTagName('*')).concat(root);
  const definedIds = new Set<string>();
  for (const node of allNodes) {
    const id = node.getAttribute('id');
    if (id) definedIds.add(id);
  }
  for (const node of allNodes) {
    if (!SVG_ALLOWED_ELEMENTS.has(node.localName.toLowerCase())) return null;
    for (const attr of Array.from(node.attributes)) {
      if (!SVG_ALLOWED_ATTRIBUTES.has(attr.name)) return null;
      const value = attr.value.toLowerCase();
      if (SVG_FORBIDDEN_VALUE_RE.test(value)) return null;
      // url(...) is safe only when every reference is an internal #id defined in this SVG.
      for (const ref of value.matchAll(SVG_URL_RE)) {
        const target = (ref[2] || '').trim();
        if (!target.startsWith('#') || !SVG_INTERNAL_ID_RE.test(target.slice(1)) || !definedIds.has(target.slice(1))) {
          return null;
        }
      }
    }
  }
  // Image decoder requires the SVG namespace; DOMParser leaves it null when omitted.
  if (!root.hasAttribute('xmlns')) root.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  // XMLSerializer owns escaping; re-parse would be redundant.
  return new XMLSerializer().serializeToString(root);
}

export async function renderSvgToPng(
  svg: string,
  deps?: DocumentImageRasterizer
): Promise<ResolvedDocumentImage | null> {
  try {
    const clean = sanitizeSvgForRaster(svg);
    if (!clean) return null;
    const { width, height } = dimensionsFromSvg(clean);
    const data = await (deps?.rasterize ?? rasterizeSvg)(clean, width, height);
    if (!data || !data.length || data.length > DOCUMENT_IMAGE_LIMITS.maxImageBytes) return null;
    return { data, extension: 'png', width, height };
  } catch (err) {
    console.warn('[documentImageResolver] SVG raster failed:', err);
    return null;
  }
}
const SERIALIZED_EXTENSIONS = new Set(['png', 'jpeg', 'gif', 'bmp']);
const IMAGE_MARKDOWN_RE = /!\[([^\]]*)\]\(([^)\s]+)\)/g;
const MERMAID_FENCE_RE = /```mermaid\s*\r?\n([\s\S]*?)```/gi;

function bytesFromBase64(base64: string): Uint8Array {
  const clean = base64.replace(/\s+/g, '');
  const binary = atob(clean);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

function base64FromBytes(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 8192) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  return btoa(binary);
}

export function extensionForMime(mime: string): DocumentImageExtension | null {
  const normalized = mime.trim().toLowerCase().split(';')[0];
  if (normalized === 'image/png') return 'png';
  if (normalized === 'image/jpeg' || normalized === 'image/jpg') return 'jpeg';
  if (normalized === 'image/gif') return 'gif';
  if (normalized === 'image/bmp') return 'bmp';
  return null;
}

/** 261128-ral: keep resolved media on ChatGeneratedFile so chat-card downloads survive reload. */
export function serializeDocumentImages(
  images?: Map<string, ResolvedDocumentImage>
): ChatGeneratedFileImage[] | undefined {
  if (!images || images.size === 0) return undefined;
  const entries: ChatGeneratedFileImage[] = [];
  for (const [src, image] of images) {
    const entry: ChatGeneratedFileImage = {
      src,
      data: base64FromBytes(image.data),
      extension: image.extension,
      width: image.width,
      height: image.height,
    };
    if (image.alt) entry.alt = image.alt;
    entries.push(entry);
  }
  return entries;
}

export function deserializeDocumentImages(
  entries?: ChatGeneratedFileImage[]
): Map<string, ResolvedDocumentImage> | undefined {
  if (!entries || entries.length === 0) return undefined;
  const images = new Map<string, ResolvedDocumentImage>();
  for (const entry of entries) {
    if (!entry || !SERIALIZED_EXTENSIONS.has(entry.extension)) continue;
    let data: Uint8Array;
    try {
      data = bytesFromBase64(entry.data);
    } catch {
      continue;
    }
    if (!data.length) continue;
    const image: ResolvedDocumentImage = {
      data,
      extension: entry.extension as DocumentImageExtension,
      width: Number.isFinite(entry.width) ? entry.width : 0,
      height: Number.isFinite(entry.height) ? entry.height : 0,
    };
    if (entry.alt) image.alt = entry.alt;
    images.set(entry.src, image);
  }
  return images.size > 0 ? images : undefined;
}

export function extractImageSources(markdown: string): { src: string; alt: string }[] {
  const found: { src: string; alt: string }[] = [];
  for (const match of markdown.matchAll(IMAGE_MARKDOWN_RE)) {
    const src = (match[2] || '').trim();
    if (src) found.push({ src, alt: match[1] || '' });
  }
  return found;
}

async function defaultMermaidRenderer(): Promise<MermaidRenderer> {
  const mermaid = (await import('mermaid')).default;
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: 'strict',
    suppressErrorRendering: true,
    theme: 'default',
  });
  return {
    render: async (id, code) => {
      const result = await mermaid.render(id, code);
      return { svg: result.svg };
    },
  };
}

function dimensionsFromSvg(svg: string): { width: number; height: number } {
  const viewBox = svg.match(/viewBox\s*=\s*["']([^"']+)["']/i)?.[1];
  const parts = viewBox?.trim().split(/[\s,]+/).map(Number);
  if (parts && parts.length === 4 && parts[2]! > 0 && parts[3]! > 0) {
    return { width: Math.ceil(parts[2]!), height: Math.ceil(parts[3]!) };
  }
  const width = Number(svg.match(/\bwidth\s*=\s*["']([\d.]+)/i)?.[1]);
  const height = Number(svg.match(/\bheight\s*=\s*["']([\d.]+)/i)?.[1]);
  return {
    width: Number.isFinite(width) && width > 0 ? Math.ceil(width) : 800,
    height: Number.isFinite(height) && height > 0 ? Math.ceil(height) : 600,
  };
}

function rasterizeSvg(svg: string, width: number, height: number): Promise<Uint8Array | null> {
  if (typeof document === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const scale = 2;
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, width * scale);
      canvas.height = Math.max(1, height * scale);
      const ctx = canvas.getContext('2d');
      if (!ctx) return resolve(null);
      ctx.scale(scale, scale);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, height);
      const dataUri = `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(svg)))}`;
      const img = new Image();
      img.onload = () => {
        try {
          ctx.drawImage(img, 0, 0, width, height);
          const base64 = canvas.toDataURL('image/png').split(',')[1];
          resolve(base64 ? bytesFromBase64(base64) : null);
        } catch {
          resolve(null);
        }
      };
      img.onerror = () => resolve(null);
      img.src = dataUri;
    } catch {
      resolve(null);
    }
  });
}

export async function renderMermaidToPng(
  code: string,
  deps?: Partial<MermaidRenderer> & { rasterize?: (svg: string, w: number, h: number) => Promise<Uint8Array | null> }
): Promise<ResolvedDocumentImage | null> {
  try {
    const renderer = deps?.render ? (deps as MermaidRenderer) : await defaultMermaidRenderer();
    const id = `doc-diagram-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const { svg } = await renderer.render(id, code);
    if (!svg || !/<svg[\s>]/i.test(svg)) return null;
    const { width, height } = dimensionsFromSvg(svg);
    const rasterize = deps?.rasterize ?? rasterizeSvg;
    const data = await rasterize(svg, width, height);
    if (!data || data.length > DOCUMENT_IMAGE_LIMITS.maxImageBytes) return null;
    return { data, extension: 'png', width, height };
  } catch (err) {
    console.warn('[documentImageResolver] Mermaid render failed:', err);
    return null;
  }
}

async function resolveInlineImage(
  src: string,
  alt: string,
  db?: TaskPlannerDatabase
): Promise<ResolvedDocumentImage | null> {
  const svgMatch = src.match(SVG_DATA_IMAGE_RE);
  if (svgMatch) {
    const svgBytes = bytesFromBase64(svgMatch[1]!);
    if (!svgBytes.length || svgBytes.length > DOCUMENT_IMAGE_LIMITS.maxImageBytes) return null;
    const svg = new TextDecoder('utf-8').decode(svgBytes);
    const image = await renderSvgToPng(svg);
    if (image && alt) image.alt = alt;
    return image;
  }

  const dataMatch = src.match(DATA_IMAGE_RE);
  if (dataMatch) {
    const extension = extensionForMime(`image/${dataMatch[1]}`)!;
    const data = bytesFromBase64(dataMatch[2]!);
    if (!data.length || data.length > DOCUMENT_IMAGE_LIMITS.maxImageBytes) return null;
    return { data, extension, alt, width: 0, height: 0 };
  }

  const attachmentMatch = src.match(/^(?:attachment|a):([A-Za-z0-9-]+)$/i);
  if (attachmentMatch) {
    const attachment = await db?.noteAttachments?.get(attachmentMatch[1]!);
    if (!attachment || !(attachment.data instanceof Blob)) return null;
    const extension = extensionForMime(attachment.mimeType || '');
    if (!extension) return null;
    const buffer = await attachment.data.arrayBuffer();
    const data = new Uint8Array(buffer);
    if (!data.length || data.length > DOCUMENT_IMAGE_LIMITS.maxImageBytes) return null;
    return { data, extension, alt, width: 0, height: 0 };
  }

  if (/^https?:\/\//i.test(src)) {
    try {
      const response = await fetch(src, {
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        signal: AbortSignal.timeout(DOCUMENT_IMAGE_LIMITS.fetchTimeoutMs),
      });
      if (!response.ok) return null;
      const finalProtocol = new URL(response.url || src).protocol;
      if (finalProtocol !== 'http:' && finalProtocol !== 'https:') return null;
      const contentType = response.headers.get('content-type') || '';
      const extension = extensionForMime(contentType);
      if (!extension) return null;
      const data = new Uint8Array(await response.arrayBuffer());
      if (!data.length || data.length > DOCUMENT_IMAGE_LIMITS.maxImageBytes) return null;
      return { data, extension, alt, width: 0, height: 0 };
    } catch (err) {
      console.warn('[documentImageResolver] image fetch failed:', err);
      return null;
    }
  }

  return null;
}

export async function resolveDocumentImage(
  src: string,
  alt: string,
  db?: TaskPlannerDatabase
): Promise<ResolvedDocumentImage | null> {
  try {
    return await resolveInlineImage(src.trim(), alt, db);
  } catch (err) {
    console.warn('[documentImageResolver] image resolve failed:', err);
    return null;
  }
}

export async function prepareDocumentImages(
  markdown: string,
  db?: TaskPlannerDatabase,
  deps?: DocumentImageDeps
): Promise<PreparedDocumentImages> {
  const images = new Map<string, ResolvedDocumentImage>();
  let totalBytes = 0;

  const addImage = (src: string, image: ResolvedDocumentImage | null) => {
    if (!image || images.size >= DOCUMENT_IMAGE_LIMITS.maxImages) return false;
    if (totalBytes + image.data.length > DOCUMENT_IMAGE_LIMITS.maxTotalBytes) return false;
    images.set(src, image);
    totalBytes += image.data.length;
    return true;
  };

  const sourceList = extractImageSources(markdown);
  for (const { src, alt } of sourceList) {
    if (images.has(src)) continue;
    const image = await resolveDocumentImage(src, alt, db);
    addImage(src, image);
  }

  let prepared = markdown;
  const clean = stripAnsiSequences(markdown);
  const fenced: { block: string; code: string }[] = [];
  for (const match of clean.matchAll(MERMAID_FENCE_RE)) {
    const code = (match[1] || '').trim();
    if (!code) continue;
    fenced.push({ block: match[0], code });
  }
  for (const { block, code } of fenced) {
    const image = await renderMermaidToPng(code, deps);
    if (!image) continue;
    const dataUrl = `data:image/png;base64,${base64FromBytes(image.data)}`;
    // Key must match the rewritten markdown src — DOCX/PPTX exporters look images up by src.
    if (!addImage(dataUrl, image)) continue;
    prepared = prepared.replace(block, `![Sơ đồ](${dataUrl})`);
  }

  const svgFences: { block: string; code: string }[] = [];
  for (const match of stripAnsiSequences(prepared).matchAll(SVG_FENCE_RE)) {
    const code = (match[1] || '').trim();
    if (code) svgFences.push({ block: match[0], code });
  }
  for (const { block, code } of svgFences) {
    const image = await renderSvgToPng(code, deps);
    if (!image) continue;
    const dataUrl = `data:image/png;base64,${base64FromBytes(image.data)}`;
    if (!addImage(dataUrl, image)) continue;
    prepared = prepared.replace(block, `![SVG](${dataUrl})`);
  }

  // Models often emit bare <svg>...</svg> instead of a ```svg fence. Rasterize those too,
  // otherwise the DOCX parser writes the markup as plain text (the original bug).
  const bareBlocks: string[] = [];
  const preparedClean = stripAnsiSequences(prepared);
  for (const match of preparedClean.matchAll(BARE_SVG_RE)) {
    // Include any DOCTYPE/ENTITY immediately before the root so the sanitizer rejects it.
    const prefix = preparedClean.slice(Math.max(0, match.index! - 200), match.index!);
    const doctypeAt = prefix.toLowerCase().lastIndexOf('<!doctype');
    const block = doctypeAt >= 0 ? prefix.slice(doctypeAt) + match[0] : match[0];
    if (!bareBlocks.includes(block)) bareBlocks.push(block);
  }
  for (const block of bareBlocks) {
    const image = await renderSvgToPng(block, deps);
    if (!image) continue;
    const dataUrl = `data:image/png;base64,${base64FromBytes(image.data)}`;
    if (!addImage(dataUrl, image)) continue;
    prepared = prepared.replace(block, `![SVG](${dataUrl})`);
  }

  return { markdown: prepared, images };
}
