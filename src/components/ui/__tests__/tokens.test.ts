import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
// Break the pre-existing tokens.ts -> antdTheme.ts -> tokens.contract.ts -> tokens.ts
// init cycle by loading tokens.contract first when this file runs on its own.
import '../tokens.contract';
import {
  applyCssVariables,
  darkTokens,
  getAntdTheme,
  getPaletteTokens,
  isValidPaletteId,
  lightTokens,
  PALETTE_IDS,
  statusColorMap,
  type PaletteId,
  type ThemeMode,
} from '../../../styles/tokens';

const ROOT = resolve(__dirname, '../../../..');
const read = (rel: string) => readFileSync(resolve(ROOT, rel), 'utf8');

const paletteFields = [
  'colorPrimary', 'colorPrimaryHover', 'colorBgBase', 'colorBgContainer', 'colorBgElevated',
  'colorBorder', 'colorBorderSecondary', 'colorText', 'colorTextSecondary',
  'colorTextTertiary', 'colorInfo',
] as const;

describe('tokens — single source parity', () => {
  it.each<ThemeMode>(['light', 'dark'])('%s ConfigProvider palette matches the token object', (mode) => {
    const tokens = mode === 'light' ? lightTokens : darkTokens;
    const built = getAntdTheme(mode);
    for (const field of paletteFields) {
      expect(built.token?.[field]).toBe(tokens.antd[field]);
    }
    expect(built.token?.borderRadius).toBe(4);
    expect(built.token?.controlHeight).toBe(30);
    expect(built.token?.fontSize).toBe(13);
  });

  it('changes only colors between modes — metrics stay identical', () => {
    const light = getAntdTheme('light');
    const dark = getAntdTheme('dark');
    expect(light.token?.colorPrimary).toBe('#2f62d8');
    expect(dark.token?.colorPrimary).toBe('#6a9bff');
    expect(light.token?.colorPrimaryHover).toBe('#1e4bb8');
    expect(dark.token?.colorPrimaryHover).toBe('#8db2ff');
    expect(light.token?.colorPrimary).not.toBe(dark.token?.colorPrimary);
    for (const field of ['borderRadius', 'controlHeight', 'fontFamily', 'fontSize'] as const) {
      expect(light.token?.[field]).toEqual(dark.token?.[field]);
    }
    expect(light.components).toEqual(dark.components);
    // Locked metrics from 49-UI-SPEC — explicit values, not read back from the object under test.
    expect(lightTokens.borderRadius).toBe(4);
    expect(lightTokens.controlHeight).toBe(30);
    expect(lightTokens.fontSize).toBe(13);
    expect(lightTokens.buttonPaddingInline).toBe(12);
    expect(lightTokens.tablePadding).toBe(8);
    expect(lightTokens.tableFontSize).toBe(13);
  });

  it('exposes the exact D-12 status map for both modes', () => {
    expect(statusColorMap.light).toEqual({
      success: '#338555', warning: '#a56906', danger: '#d1484f', info: '#22d3ee', accent: '#2f62d8',
    });
    expect(statusColorMap.dark).toEqual({
      success: '#4ade80', warning: '#e8a13a', danger: '#ff8289', info: '#22d3ee', accent: '#6a9bff',
    });
  });

  it('detects palette drift in the adapter and duplicate palette literals in CSS', () => {
    const adapter = read('src/workbench/AntdThemeAdapter.tsx');
    expect(adapter.match(/#[0-9a-fA-F]{3,8}\b/g) ?? []).toHaveLength(0);

    const css = read('src/styles/workbench-tokens.css');
    const code = css.split('\n')
      .filter((line) => !line.trimStart().startsWith('/*') && !line.trimStart().startsWith('*'))
      .join('\n');
    for (const hex of ['#2f62d8', '#6a9bff', '#338555', '#4ade80', '#d1484f', '#ff8289']) {
      expect(code.includes(hex)).toBe(false);
    }
    // Single app-wide gradient on the theme wrapper; no per-chrome gradient or opaque frame.
    expect(code).not.toMatch(/--chrome-gradient\s*:/);
    expect(code).not.toMatch(/\.workbench-titlebar/);
    expect(code).not.toMatch(/\.workbench-stripe/);
    expect(code).toMatch(/--app-gradient\s*:[^;]*var\(--accent\)/);
    expect(code).toMatch(/--app-gradient\s*:[^;]*var\(--bg-frame\)/);

    const wrapperBlock = code.match(/\.taskmate-workbench-theme\s*\{[^}]*\}/)?.[0] ?? '';
    expect(wrapperBlock).toMatch(/background:\s*var\(--app-gradient\)/);
    expect(wrapperBlock).toMatch(/background-attachment:\s*local/);
    expect(wrapperBlock).toMatch(/background-size:\s*100%\s+100%/);
    expect(wrapperBlock).not.toMatch(/background-attachment:\s*fixed/);

    // Nested theme wrappers must not repaint the gradient; only the outermost one does.
    const nestedBlock = code.match(/\.taskmate-workbench-theme\s+\.taskmate-workbench-theme\s*\{[^}]*\}/)?.[0] ?? '';
    expect(nestedBlock).toMatch(/background:\s*transparent/);
    expect(nestedBlock).not.toMatch(/var\(--app-gradient\)/);

    const frameBlock = code.match(/\.workbench-islands-frame\s*\{[^}]*\}/)?.[0] ?? '';
    expect(frameBlock).not.toMatch(/background\s*:/);

    const titleBar = read('src/workbench/TitleBar.tsx');
    expect(titleBar).not.toMatch(/className="workbench-titlebar"/);
    const dragStyle = titleBar.match(/const dragStyle: CSSProperties = \{([\s\S]*?)\n  \};/);
    expect(dragStyle).not.toBeNull();
    expect(dragStyle?.[1]).not.toMatch(/background\s*:/);

    const stripe = read('src/workbench/toolwindows/Stripe.tsx');
    expect(stripe).not.toMatch(/className="workbench-stripe"/);
    const asideStyle = stripe.match(/<aside\b[\s\S]*?style=\{([\s\S]*?)\n      \}\}/);
    expect(asideStyle).not.toBeNull();
    expect(asideStyle?.[1]).not.toMatch(/background\s*:/);
  });

  it.each<ThemeMode>(['light', 'dark'])('applyCssVariables writes exact %s token values', (mode) => {
    const tokens = mode === 'light' ? lightTokens : darkTokens;
    const element = document.createElement('div');
    applyCssVariables(mode, element);
    const names = [
      '--accent', '--bg-app', '--fg', '--success', '--danger', '--radius-control',
      '--diff-add-bg', '--diff-add-fg', '--diff-del-bg', '--diff-del-fg', '--info-fg',
    ];
    for (const name of names) {
      expect(element.style.getPropertyValue(name)).toBe(tokens.css[name as keyof typeof tokens.css]);
    }
    expect(element.style.getPropertyValue('--accent')).toBe(
      mode === 'light' ? '#2f62d8' : '#6a9bff'
    );
    expect(element.style.getPropertyValue('--diff-add-bg')).toBe(
      mode === 'light' ? '#e6ffed' : 'rgba(74, 222, 128, 0.16)'
    );
    expect(element.style.getPropertyValue('--diff-add-fg')).toBe(
      mode === 'light' ? '#1a6b34' : '#4ade80'
    );
    expect(element.style.getPropertyValue('--diff-del-bg')).toBe(
      mode === 'light' ? '#ffeef0' : 'rgba(255, 130, 137, 0.16)'
    );
    expect(element.style.getPropertyValue('--diff-del-fg')).toBe(
      mode === 'light' ? '#a3272e' : '#ff8289'
    );
    expect(element.style.getPropertyValue('--info-fg')).toBe(
      mode === 'light' ? '#0e7490' : '#22d3ee'
    );
    expect(element.style.getPropertyValue('--accent-hover')).toBe(
      mode === 'light' ? '#1e4bb8' : '#8db2ff'
    );
  });
});

function srgbToLinear(channel: number): number {
  const value = channel / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

function hexLuminance(hex: string): number {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return 0.2126 * srgbToLinear(r) + 0.7152 * srgbToLinear(g) + 0.0722 * srgbToLinear(b);
}

function contrastRatio(a: string, b: string): number {
  const la = hexLuminance(a);
  const lb = hexLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

const PALETTE_IDS_UNDER_TEST: PaletteId[] = ['classic', 'ocean', 'forest', 'violet'];

function cleanupRoot(): void {
  for (const name of ['--accent', '--fg', '--success', '--link', '--accent-soft']) {
    document.documentElement.style.removeProperty(name);
  }
}

describe('tokens — derived palettes', () => {
  afterEach(cleanupRoot);

  it('accepts only the four palette ids', () => {
    expect(PALETTE_IDS).toEqual(['classic', 'ocean', 'forest', 'violet']);
    for (const id of PALETTE_IDS_UNDER_TEST) expect(isValidPaletteId(id)).toBe(true);
    for (const bad of [null, 1, 'neon', '<script>', [], {}, 'classic ']) {
      expect(isValidPaletteId(bad)).toBe(false);
    }
  });

  it.each<ThemeMode>(['light', 'dark'])('classic returns the exact locked %s tokens', (mode) => {
    const base = mode === 'light' ? lightTokens : darkTokens;
    expect(getPaletteTokens(mode, 'classic')).toBe(base);
    expect(getPaletteTokens(mode)).toBe(base);
    expect(getAntdTheme(mode).token?.colorPrimary).toBe(base.antd.colorPrimary);
  });

  it.each<ThemeMode>(['light', 'dark'])('%s variants keep luminance and leave locked keys untouched', (mode) => {
    const base = mode === 'light' ? lightTokens : darkTokens;
    for (const id of PALETTE_IDS_UNDER_TEST.filter((candidate) => candidate !== 'classic')) {
      const derived = getPaletteTokens(mode, id);
      for (const key of ['colorPrimary', 'colorPrimaryHover'] as const) {
        expect(Math.abs(hexLuminance(derived.antd[key]) - hexLuminance(base.antd[key]))).toBeLessThan(0.005);
      }
      for (const key of ['--accent', '--accent-hover', '--link', '--link-hover'] as const) {
        expect(Math.abs(hexLuminance(derived.css[key]) - hexLuminance(base.css[key]))).toBeLessThan(0.005);
        expect(derived.css[key]).not.toBe(base.css[key]);
      }
      expect(derived.css['--accent-soft']).not.toBe(base.css['--accent-soft']);
      expect(derived.css['--accent-fg']).toBe(base.css['--accent-fg']);
      expect(derived.status).toBe(base.status);
      expect(derived.fileStatus).toBe(base.fileStatus);
      expect(derived.antd.colorInfo).toBe(base.antd.colorInfo);
      expect(derived.antd.colorBgBase).toBe(base.antd.colorBgBase);
      expect(derived.css['--info-fg']).toBe(base.css['--info-fg']);
      expect(derived.css['--success']).toBe(base.css['--success']);
      expect(derived.css['--warning']).toBe(base.css['--warning']);
      expect(derived.css['--danger']).toBe(base.css['--danger']);
      expect(derived.css['--status-modified']).toBe(base.css['--status-modified']);
      expect(derived.borderRadius).toBe(base.borderRadius);
      expect(derived.controlHeight).toBe(base.controlHeight);
      expect(derived.fontSize).toBe(base.fontSize);
      expect(getAntdTheme(mode, id).token?.colorPrimary).toBe(derived.antd.colorPrimary);
    }
  });

  it.each<ThemeMode>(['light', 'dark'])('%s palettes pass WCAG AA contrast pairs', (mode) => {
    for (const id of PALETTE_IDS_UNDER_TEST) {
      const t = getPaletteTokens(mode, id);
      const bg = t.css['--bg-app'];
      expect(contrastRatio(t.css['--accent-fg'], t.css['--accent'])).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(t.css['--fg'], bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(t.css['--link'], bg)).toBeGreaterThanOrEqual(4.5);
      // Accent text on --accent-soft is 9–11px in the workbench: AA needs 4.5, not 3.
      expect(contrastRatio(t.css['--accent'], t.css['--accent-soft'])).toBeGreaterThanOrEqual(4.5);
      // Count badges render 10px digits: small text, so AA needs 4.5, not 3. The D-12 status
      // fills do NOT satisfy this (white on --info = 1.81:1) — that is why a separate pair exists.
      expect(
        contrastRatio(t.css['--badge-count-fg'], t.css['--badge-count-bg'])
      ).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('applyCssVariables writes derived accent to wrapper and document root', () => {
    const element = document.createElement('div');
    const derived = getPaletteTokens('light', 'ocean');
    applyCssVariables('light', element, 'ocean');
    expect(element.style.getPropertyValue('--accent')).toBe(derived.css['--accent']);
    expect(document.documentElement.style.getPropertyValue('--accent')).toBe(derived.css['--accent']);
    expect(element.style.getPropertyValue('--success')).toBe(lightTokens.css['--success']);
    expect(element.style.getPropertyValue('--fg')).toBe(lightTokens.css['--fg']);
    expect(document.documentElement.style.colorScheme).toBe('light');
  });
});
