// Break the pre-existing tokens.ts -> antdTheme.ts -> tokens.contract.ts -> tokens.ts
// init cycle when this file runs on its own (same guard as tokens.test.ts).
import '../../components/ui/tokens.contract';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import { Button, ThemeAppHolder, useAntdToken } from '../../components/ui';
import { AntdThemeAdapter } from '../AntdThemeAdapter';
import { useThemeMode } from '../../hooks/useThemeMode';
import { getAntdTheme, lightTokens } from '../../styles/tokens';
import { THEME_MODE_EVENT, THEME_PALETTE_EVENT, THEME_PALETTE_STORAGE_KEY } from '../themeBroadcast';
import '../../styles/workbench-tokens.css';

const tauri = vi.hoisted(() => {
  const handlers = new Map<string, (event: { payload: unknown }) => void>();
  const emitTo = vi.fn(async () => {});
  const listen = vi.fn(async (eventName: string, next: (event: { payload: unknown }) => void) => {
    handlers.set(eventName, next);
    return () => { if (handlers.get(eventName) === next) handlers.delete(eventName); };
  });
  return { emitTo, listen, handler: (eventName: string) => handlers.get(eventName) };
});

vi.mock('@tauri-apps/api/event', () => ({ emitTo: tauri.emitTo, listen: tauri.listen }));

function TokenConsumer() {
  const { token } = useAntdToken();
  return (
    <div data-testid="token-consumer">
      <span data-testid="color-primary">{token.colorPrimary}</span>
      <span data-testid="color-bg">{token.colorBgBase}</span>
      <span data-testid="border-radius">{token.borderRadius}</span>
      <span data-testid="font-size">{token.fontSize}</span>
      <span data-testid="control-height">{token.controlHeight}</span>
    </div>
  );
}

describe('AntdThemeAdapter', () => {
  it('mounts the holder context and exposes themed AntD tokens', () => {
    const { container } = render(
      <AntdThemeAdapter>
        <ThemeAppHolder>
          <TokenConsumer />
        </ThemeAppHolder>
      </AntdThemeAdapter>,
    );
    expect(container.querySelector('.ant-app')).not.toBeNull();
    expect(screen.getByTestId('token-consumer')).not.toBeNull();
    expect(screen.getByTestId('color-primary').textContent).toBe('#2f62d8');
  });

  it('keeps the shell adapter free of runtime antd imports', () => {
    const source = readFileSync(
      resolve(__dirname, '../AntdThemeAdapter.tsx'),
      'utf8',
    );
    expect(source).not.toMatch(/from ['"]antd['"]/);
  });

  it('renders children with locked light control tokens', () => {
    render(
      <AntdThemeAdapter>
        <TokenConsumer />
        <Button>Test Button</Button>
      </AntdThemeAdapter>
    );

    expect(screen.getByTestId('color-primary').textContent).toBe('#2f62d8');
    expect(screen.getByTestId('border-radius').textContent).toBe('4');
    // The default algorithm keeps the locked 13px/30px seed tokens intact.
    expect(screen.getByTestId('font-size').textContent).toBe('13');
    expect(screen.getByTestId('control-height').textContent).toBe('30');
    expect(screen.getByText('Test Button')).toBeInTheDocument();
  });

  it('aligns data-theme and Antd surface tokens with the OS dark preference (IN-01)', () => {
    const original = window.matchMedia;
    window.matchMedia = ((query: string) => ({
      matches: query.includes('prefers-color-scheme: dark'),
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    })) as typeof window.matchMedia;
    try {
      const { container, unmount } = render(
        <AntdThemeAdapter>
          <TokenConsumer />
        </AntdThemeAdapter>
      );
      expect(container.querySelector('[data-theme="dark"]')).not.toBeNull();
      // IN-01: dark palette mirrors workbench-tokens.css dark block, not the light values.
      expect(screen.getByTestId('color-bg').textContent).toBe('#11151d');
      // Dark algorithm derives the resolved primary from the dark seed (#6a9bff), so it differs
      // from the light seed. The source-level visualTokens gate guards the literal #2f62d8.
      expect(screen.getByTestId('color-primary').textContent).not.toBe('#2f62d8');
      unmount();
    } finally {
      window.matchMedia = original;
    }
  });

  it('injects the matching accent CSS variable on the theme wrapper', () => {
    const { container, unmount } = render(
      <AntdThemeAdapter><div /></AntdThemeAdapter>
    );
    const wrapper = container.querySelector('.taskmate-workbench-theme') as HTMLElement;
    expect(wrapper.style.getPropertyValue('--accent')).toBe(getAntdTheme('light').token?.colorPrimary);
    unmount();
  });

  it('writes the palette to the document root so portaled content inherits it (CR-02)', () => {
    const { unmount } = render(<AntdThemeAdapter><div /></AntdThemeAdapter>);
    const root = document.documentElement;
    expect(root.style.getPropertyValue('--bg-island')).toBe(lightTokens.css['--bg-island']);
    expect(root.style.getPropertyValue('--border-strong')).toBe(lightTokens.css['--border-strong']);
    expect(root.style.getPropertyValue('--font-ui')).toBe(lightTokens.css['--font-ui']);
    expect(root.style.colorScheme).toBe('light');
    // Simulated portal appended straight to <body>: the variable is available from :root.
    const portal = document.createElement('div');
    document.body.appendChild(portal);
    expect(getComputedStyle(portal).getPropertyValue('--bg-island').trim()).toBe(lightTokens.css['--bg-island']);
    portal.remove();
    unmount();
  });

  it('re-renders a popout AntdThemeAdapter on a received valid mode without reload', async () => {
    Object.defineProperty(window, '__TAURI_INTERNALS__', {
      value: { invoke: async () => undefined, transformCallback: () => 0 },
      configurable: true,
    });
    window.localStorage.clear();
    tauri.emitTo.mockClear();
    tauri.listen.mockClear();
    try {
      const { container, unmount } = render(
        <AntdThemeAdapter><div /></AntdThemeAdapter>
      );
      const wrapper = container.querySelector('.taskmate-workbench-theme') as HTMLElement;
      expect(wrapper.getAttribute('data-theme')).toBe('light');
      expect(wrapper.style.getPropertyValue('--accent')).toBe('#2f62d8');

      await waitFor(() => expect(tauri.listen).toHaveBeenCalledWith(THEME_MODE_EVENT, expect.any(Function)));
      act(() => { tauri.handler(THEME_MODE_EVENT)!({ payload: { mode: 'dark' } }); });

      expect(wrapper.getAttribute('data-theme')).toBe('dark');
      expect(wrapper.style.getPropertyValue('--accent')).toBe('#6a9bff');
      expect(tauri.emitTo).not.toHaveBeenCalled();
      expect(window.localStorage.getItem('taskmate_theme')).toBeNull();
      unmount();
    } finally {
      Reflect.deleteProperty(window, '__TAURI_INTERNALS__');
    }
  });

  function PaletteSwitcher() {
    const { setPalette } = useThemeMode();
    return <button type="button" onClick={() => setPalette('ocean')}>Đổi Biển</button>;
  }

  it('applies a palette change immediately to wrapper, root and AntD token', () => {
    window.localStorage.removeItem(THEME_PALETTE_STORAGE_KEY);
    const { container, unmount } = render(
      <AntdThemeAdapter><TokenConsumer /><PaletteSwitcher /></AntdThemeAdapter>
    );
    const wrapper = container.querySelector('.taskmate-workbench-theme') as HTMLElement;
    const root = document.documentElement;
    expect(wrapper.getAttribute('data-palette')).toBe('classic');
    expect(wrapper.getAttribute('data-theme')).toBe('light');
    const classicAccent = wrapper.style.getPropertyValue('--accent');

    act(() => { screen.getByText('Đổi Biển').click(); });

    const oceanAccent = getAntdTheme('light', 'ocean').token?.colorPrimary;
    expect(wrapper.getAttribute('data-palette')).toBe('ocean');
    expect(wrapper.getAttribute('data-theme')).toBe('light');
    expect(wrapper.style.getPropertyValue('--accent')).toBe(oceanAccent);
    expect(root.style.getPropertyValue('--accent')).toBe(oceanAccent);
    expect(wrapper.style.getPropertyValue('--accent')).not.toBe(classicAccent);
    expect(screen.getByTestId('color-primary').textContent).toBe(oceanAccent);
    expect(window.localStorage.getItem(THEME_PALETTE_STORAGE_KEY)).toBe('ocean');
    unmount();
  });

  it('follows a received Tauri palette without re-broadcasting', async () => {
    Object.defineProperty(window, '__TAURI_INTERNALS__', {
      value: { invoke: async () => undefined, transformCallback: () => 0 },
      configurable: true,
    });
    window.localStorage.removeItem(THEME_PALETTE_STORAGE_KEY);
    tauri.emitTo.mockClear();
    tauri.listen.mockClear();
    try {
      const { container, unmount } = render(
        <AntdThemeAdapter><TokenConsumer /></AntdThemeAdapter>
      );
      const wrapper = container.querySelector('.taskmate-workbench-theme') as HTMLElement;
      await waitFor(() => expect(tauri.listen).toHaveBeenCalledWith(THEME_PALETTE_EVENT, expect.any(Function)));
      act(() => { tauri.handler(THEME_PALETTE_EVENT)!({ payload: { palette: 'violet' } }); });

      const violetAccent = getAntdTheme('light', 'violet').token?.colorPrimary;
      expect(wrapper.getAttribute('data-palette')).toBe('violet');
      expect(container.querySelector('[data-theme="light"]')).not.toBeNull();
      expect(wrapper.style.getPropertyValue('--accent')).toBe(violetAccent);
      expect(document.documentElement.style.getPropertyValue('--accent')).toBe(violetAccent);
      expect(screen.getByTestId('color-primary').textContent).toBe(violetAccent);
      expect(tauri.emitTo).not.toHaveBeenCalled();
      expect(window.localStorage.getItem(THEME_PALETTE_STORAGE_KEY)).toBeNull();
      unmount();
    } finally {
      Reflect.deleteProperty(window, '__TAURI_INTERNALS__');
    }
  });

  it('falls back to classic for a tampered stored palette', () => {
    window.localStorage.setItem(THEME_PALETTE_STORAGE_KEY, 'neon<script>');
    try {
      const { container, unmount } = render(
        <AntdThemeAdapter><TokenConsumer /></AntdThemeAdapter>
      );
      const wrapper = container.querySelector('.taskmate-workbench-theme') as HTMLElement;
      expect(wrapper.getAttribute('data-palette')).toBe('classic');
      expect(wrapper.style.getPropertyValue('--accent')).toBe('#2f62d8');
      expect(document.documentElement.outerHTML).not.toContain('neon<script>');
      unmount();
    } finally {
      window.localStorage.removeItem(THEME_PALETTE_STORAGE_KEY);
    }
  });
});
