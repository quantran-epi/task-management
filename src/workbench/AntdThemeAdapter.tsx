import React, { useEffect, useRef } from 'react';
import { ThemeConfigProvider } from '../components/ui';
import { useThemeMode } from '../hooks/useThemeMode';
import { applyCssVariables, getAntdTheme } from '../styles/tokens';

export interface AntdThemeAdapterProps {
  children: React.ReactNode;
}

export function AntdThemeAdapter({ children }: AntdThemeAdapterProps) {
  const { mode, palette } = useThemeMode();
  const wrapperRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (wrapperRef.current) applyCssVariables(mode, wrapperRef.current, palette);
  }, [mode, palette]);

  return (
    <ThemeConfigProvider theme={getAntdTheme(mode, palette)}>
      <div
        ref={wrapperRef}
        className="taskmate-workbench-theme"
        data-theme={mode}
        data-palette={palette}
        style={{
          height: '100%',
          width: '100%',
          display: 'flex',
          flexDirection: 'column',
          flex: 1,
          minHeight: 0,
        }}
      >
        {children}
      </div>
    </ThemeConfigProvider>
  );
}
