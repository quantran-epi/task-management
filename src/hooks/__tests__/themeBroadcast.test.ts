// Break the pre-existing tokens.ts -> antdTheme.ts -> tokens.contract.ts -> tokens.ts
// init cycle when this file runs on its own (same guard as tokens.test.ts).
import '../../components/ui/tokens.contract';
import { createElement } from 'react';
import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const tauri = vi.hoisted(() => {

  const handlers = new Map<string, (event: { payload: unknown }) => void>();
  const emitTo = vi.fn(async () => {});
  const listen = vi.fn(async (eventName: string, next: (event: { payload: unknown }) => void) => {
    handlers.set(eventName, next);
    return () => { if (handlers.get(eventName) === next) handlers.delete(eventName); };
  });
  return {
    emitTo,
    listen,
    handler: (eventName: string) => handlers.get(eventName),
    reset: () => { handlers.clear(); emitTo.mockClear(); listen.mockClear(); },
  };
});

vi.mock('@tauri-apps/api/event', () => ({ emitTo: tauri.emitTo, listen: tauri.listen }));

import { useThemeMode } from '../useThemeMode';
import {
  broadcastThemePalette,
  isValidPalettePayload,
  isValidThemeModePayload,
  subscribeToThemeBroadcast,
  subscribeToThemePalette,
  THEME_LOCAL_EVENT,
  THEME_MODE_EVENT,
  THEME_PALETTE_EVENT,
  THEME_PALETTE_STORAGE_KEY,
  THEME_STORAGE_KEY,
} from '../../workbench/themeBroadcast';
import {
  AI_POPOUT_LABEL,
} from '../../utils/aiPopout';
import { CODING_ZONE_LABEL } from '../../utils/codingZonePopout';
import { NOTES_POPOUT_LABEL } from '../../utils/notesPopout';
import { TIMER_POPOUT_LABEL } from '../../utils/timerPopout';

function setTauri(isTauri: boolean) {
  if (isTauri) {
    Object.defineProperty(window, '__TAURI_INTERNALS__', {
      value: { invoke: async () => undefined, transformCallback: () => 0 },
      configurable: true,
    });
  } else {
    Reflect.deleteProperty(window, '__TAURI_INTERNALS__');
  }
}

function setOsPreference(isDark: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: (query: string) => ({
      matches: query.includes('prefers-color-scheme: dark') ? isDark : false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }),
  });
}

describe('theme broadcast + useThemeMode', () => {
  beforeEach(() => {
    window.localStorage.clear();
    setTauri(false);
    setOsPreference(false);
    tauri.reset();
  });

  afterEach(() => {
    setTauri(false);
    vi.restoreAllMocks();
  });

  it('validates only the exact { mode: enum } payload shape', () => {
    expect(isValidThemeModePayload({ mode: 'dark' })).toBe(true);
    expect(isValidThemeModePayload({ mode: 'light' })).toBe(true);
    expect(isValidThemeModePayload(null)).toBe(false);
    expect(isValidThemeModePayload('dark')).toBe(false);
    expect(isValidThemeModePayload({ mode: 'neon' })).toBe(false);
    expect(isValidThemeModePayload({ mode: 'dark', extra: 1 })).toBe(false);
  });

  it('accepts a valid Tauri payload and ignores malformed ones', () => {
    setTauri(true);
    const onMode = vi.fn();
    const unsubscribe = subscribeToThemeBroadcast(onMode);

    return waitFor(() => expect(tauri.listen).toHaveBeenCalledWith(THEME_MODE_EVENT, expect.any(Function)))
      .then(() => {
        const handler = tauri.handler(THEME_MODE_EVENT)!;
        act(() => { handler({ payload: { mode: 'dark' } }); });
        expect(onMode).toHaveBeenCalledExactlyOnceWith('dark');

        handler({ payload: null });
        handler({ payload: { mode: 'neon' } });
        handler({ payload: 'dark' });
        expect(onMode).toHaveBeenCalledTimes(1);
        unsubscribe();
      });
  });

  it('propagates via the browser storage fallback and stops after unsubscribe', () => {
    const onMode = vi.fn();
    const unsubscribe = subscribeToThemeBroadcast(onMode);
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: THEME_STORAGE_KEY, newValue: 'dark' }));
    });
    expect(onMode).toHaveBeenCalledExactlyOnceWith('dark');

    unsubscribe();
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: THEME_STORAGE_KEY, newValue: 'light' }));
    });
    expect(onMode).toHaveBeenCalledTimes(1);
  });

  it('emits once per popout label with the validated enum payload in Tauri', async () => {
    setTauri(true);
    const { result } = renderHook(() => useThemeMode());
    act(() => result.current.setMode('dark'));
    expect(result.current.mode).toBe('dark');
    await vi.waitFor(() => expect(tauri.emitTo).toHaveBeenCalledTimes(4));

    for (const label of [TIMER_POPOUT_LABEL, NOTES_POPOUT_LABEL, AI_POPOUT_LABEL, CODING_ZONE_LABEL]) {
      expect(tauri.emitTo).toHaveBeenCalledWith(label, THEME_MODE_EVENT, { mode: 'dark' });
    }
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    expect(result.current.mode).toBe('dark');
  });

  it('uses one Tauri listener for every mounted consumer (renderer lag regression)', async () => {
    setTauri(true);
    const consumers = Array.from({ length: 20 }, () => renderHook(() => useThemeMode()));
    // One shared IPC listener per channel, never one per mounted consumer.
    await waitFor(() => expect(tauri.listen).toHaveBeenCalledTimes(2));

    const handler = tauri.handler(THEME_MODE_EVENT)!;
    act(() => { handler({ payload: { mode: 'dark' } }); });
    for (const { result } of consumers) expect(result.current.mode).toBe('dark');
  });

  it('re-renders a mounted consumer on a received valid mode without re-broadcasting', async () => {
    setTauri(true);
    const { result, unmount } = renderHook(() => useThemeMode());
    expect(result.current.mode).toBe('light');

    await waitFor(() => expect(tauri.handler(THEME_MODE_EVENT)).not.toBeNull());
    const handler = tauri.handler(THEME_MODE_EVENT)!;
    act(() => { handler({ payload: { mode: 'dark' } }); });

    expect(result.current.mode).toBe('dark');
    expect(tauri.emitTo).not.toHaveBeenCalled();
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBeNull();

    unmount();
    act(() => { handler({ payload: { mode: 'light' } }); });
    expect(result.current.mode).toBe('dark');
  });

  it('propagates a toggle to every consumer in the same window (CR-01)', () => {
    function Consumer({ label }: { label: string }) {
      const { mode, toggle } = useThemeMode();
      return createElement('button', { type: 'button', 'data-testid': label, onClick: toggle }, mode);
    }
    render(createElement('div', null,
      createElement(Consumer, { label: 'toggler' }),
      createElement(Consumer, { label: 'observer' }),
    ));
    expect(screen.getByTestId('observer').textContent).toBe('light');
    act(() => { screen.getByTestId('toggler').click(); });
    expect(screen.getByTestId('toggler').textContent).toBe('dark');
    expect(screen.getByTestId('observer').textContent).toBe('dark');
    act(() => { screen.getByTestId('toggler').click(); });
    expect(screen.getByTestId('observer').textContent).toBe('light');
  });

  it('honours localStorage override, OS fallback and ignores tampered values', () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, 'dark');
    setOsPreference(false);
    expect(renderHook(() => useThemeMode()).result.current.mode).toBe('dark');

    window.localStorage.clear();
    setOsPreference(true);
    expect(renderHook(() => useThemeMode()).result.current.mode).toBe('dark');

    setOsPreference(false);
    expect(renderHook(() => useThemeMode()).result.current.mode).toBe('light');

    window.localStorage.setItem(THEME_STORAGE_KEY, 'malicious<script>');
    setOsPreference(true);
    const { result } = renderHook(() => useThemeMode());
    expect(result.current.mode).toBe('dark');
    expect(document.documentElement.outerHTML).not.toContain('malicious<script>');
  });
});

describe('theme palette broadcast', () => {
  beforeEach(() => {
    window.localStorage.clear();
    setTauri(false);
    setOsPreference(false);
    tauri.reset();
  });

  afterEach(() => {
    setTauri(false);
    vi.restoreAllMocks();
  });

  it('validates only the exact { palette: enum } payload shape', () => {
    expect(isValidPalettePayload({ palette: 'ocean' })).toBe(true);
    expect(isValidPalettePayload({ palette: 'classic' })).toBe(true);
    expect(isValidPalettePayload({ palette: 'neon' })).toBe(false);
    expect(isValidPalettePayload({ palette: 'ocean', extra: 1 })).toBe(false);
    expect(isValidPalettePayload(null)).toBe(false);
    expect(isValidPalettePayload('ocean')).toBe(false);
    expect(isValidPalettePayload([])).toBe(false);
    expect(isValidPalettePayload({ palette: 'neon<script>' })).toBe(false);
  });

  it('emits once per popout label, stores and delivers locally', () => {
    setTauri(true);
    const onPalette = vi.fn();
    const unsubscribe = subscribeToThemePalette(onPalette);
    act(() => { broadcastThemePalette('ocean'); });

    expect(window.localStorage.getItem(THEME_PALETTE_STORAGE_KEY)).toBe('ocean');
    expect(onPalette).toHaveBeenCalledExactlyOnceWith('ocean');

    for (const label of [TIMER_POPOUT_LABEL, NOTES_POPOUT_LABEL, AI_POPOUT_LABEL, CODING_ZONE_LABEL]) {
      expect(tauri.emitTo).toHaveBeenCalledWith(label, THEME_PALETTE_EVENT, { palette: 'ocean' });
    }
    unsubscribe();
  });

  it('ignores invalid Tauri payloads, tampered storage and unrelated events', async () => {
    setTauri(true);
    const onPalette = vi.fn();
    const unsubscribe = subscribeToThemePalette(onPalette);
    await waitFor(() => expect(tauri.listen).toHaveBeenCalledWith(THEME_PALETTE_EVENT, expect.any(Function)));

    const handler = tauri.handler(THEME_PALETTE_EVENT)!;
    act(() => { handler({ payload: { palette: 'violet' } }); });
    handler({ payload: { palette: 'neon<script>' } });
    handler({ payload: { palette: 'ocean', extra: 1 } });
    handler({ payload: null });
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: THEME_PALETTE_STORAGE_KEY, newValue: 'neon<script>' }));
      window.dispatchEvent(new StorageEvent('storage', { key: THEME_STORAGE_KEY, newValue: 'dark' }));
      window.dispatchEvent(new CustomEvent(THEME_LOCAL_EVENT, { detail: { mode: 'dark' } }));
    });
    expect(onPalette).toHaveBeenCalledExactlyOnceWith('violet');

    unsubscribe();
    act(() => { handler({ payload: { palette: 'forest' } }); });
    expect(onPalette).toHaveBeenCalledTimes(1);
  });
});
