import { useCallback, useEffect, useState } from 'react';
import { isValidPaletteId, type PaletteId, type ThemeMode } from '../styles/tokens';
import {
  broadcastThemeMode,
  broadcastThemePalette,
  isValidThemeMode,
  subscribeToThemeBroadcast,
  subscribeToThemePalette,
  THEME_PALETTE_STORAGE_KEY,
  THEME_STORAGE_KEY,
} from '../workbench/themeBroadcast';

export interface ThemeModeState {
  mode: ThemeMode;
  setMode: (mode: ThemeMode) => void;
  toggle: () => void;
  palette: PaletteId;
  setPalette: (palette: PaletteId) => void;
}

function readStoredMode(): ThemeMode | null {
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
    return isValidThemeMode(raw) ? raw : null;
  } catch {
    return null;
  }
}

function readStoredPalette(): PaletteId {
  try {
    const raw = window.localStorage.getItem(THEME_PALETTE_STORAGE_KEY);
    return isValidPaletteId(raw) ? raw : 'classic';
  } catch {
    return 'classic';
  }
}

function systemMode(): ThemeMode {
  if (typeof window === 'undefined' || !('matchMedia' in window)) return 'light';
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function initialMode(): ThemeMode {
  if (typeof window === 'undefined') return 'light';
  return readStoredMode() ?? systemMode();
}

/**
 * One shared broadcast/OS subscription for every consumer. Before this, each
 * wrapper called `subscribeToThemeBroadcast()` itself — in Tauri that meant a
 * separate IPC `listen` per mounted control, which stalled the renderer.
 */
type ModeListener = (mode: ThemeMode) => void;
const modeListeners = new Set<ModeListener>();
let sharedSubscription: (() => void) | undefined;
let mediaListener: ((event: MediaQueryListEvent) => void) | undefined;
let mediaQuery: MediaQueryList | undefined;

function ensureSharedSubscription(): void {
  if (typeof window === 'undefined' || sharedSubscription) return;
  sharedSubscription = subscribeToThemeBroadcast((mode) => {
    for (const listener of modeListeners) listener(mode);
  });
  if ('matchMedia' in window) {
    mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    mediaListener = (event) => {
      if (readStoredMode()) return;
      const mode: ThemeMode = event.matches ? 'dark' : 'light';
      for (const listener of modeListeners) listener(mode);
    };
    mediaQuery.addEventListener('change', mediaListener);
  }
}

function releaseSharedSubscription(): void {
  if (modeListeners.size > 0 || typeof window === 'undefined') return;
  sharedSubscription?.();
  sharedSubscription = undefined;
  if (mediaQuery && mediaListener) mediaQuery.removeEventListener('change', mediaListener);
  mediaQuery = undefined;
  mediaListener = undefined;
}

/** One palette listener for every consumer; no OS matchMedia — palette is user-only. */
type PaletteListener = (palette: PaletteId) => void;
const paletteListeners = new Set<PaletteListener>();
let sharedPaletteSubscription: (() => void) | undefined;

function ensurePaletteSubscription(): void {
  if (typeof window === 'undefined' || sharedPaletteSubscription) return;
  sharedPaletteSubscription = subscribeToThemePalette((palette) => {
    for (const listener of paletteListeners) listener(palette);
  });
}

function releasePaletteSubscription(): void {
  if (paletteListeners.size > 0 || typeof window === 'undefined') return;
  sharedPaletteSubscription?.();
  sharedPaletteSubscription = undefined;
}

/** Per-consumer state; only the transport is shared. */
export function useThemeMode(): ThemeModeState {
  const [mode, setModeState] = useState<ThemeMode>(initialMode);
  const [palette, setPaletteState] = useState<PaletteId>(readStoredPalette);

  useEffect(() => {
    ensureSharedSubscription();
    ensurePaletteSubscription();
    const listener: ModeListener = (next) => setModeState(next);
    const paletteListener: PaletteListener = (next) => setPaletteState(next);
    modeListeners.add(listener);
    paletteListeners.add(paletteListener);
    return () => {
      modeListeners.delete(listener);
      paletteListeners.delete(paletteListener);
      releaseSharedSubscription();
      releasePaletteSubscription();
    };
  }, []);

  const setMode = useCallback((next: ThemeMode) => {
    if (!isValidThemeMode(next)) return;
    setModeState(next);
    broadcastThemeMode(next);
  }, []);

  const toggle = useCallback(() => {
    setMode(mode === 'dark' ? 'light' : 'dark');
  }, [mode, setMode]);

  const setPalette = useCallback((next: PaletteId) => {
    if (!isValidPaletteId(next)) return;
    setPaletteState(next);
    broadcastThemePalette(next);
  }, []);

  return { mode, setMode, toggle, palette, setPalette };
}
