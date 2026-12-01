import { Badge as AntBadge, type BadgeProps as AntBadgeProps } from 'antd';
import type { CSSProperties } from 'react';
import { useThemeMode } from '../../hooks/useThemeMode';
import { getSharedControlTokens, getStatusTokens, type StatusKind } from './tokens.contract';

export interface BadgeProps extends Omit<AntBadgeProps, 'status'> {
  /** D-12 status kind; badge color comes only from the shared theme map. */
  status?: StatusKind;
  /**
   * Fill/ink for a COUNT badge that must carry text at AA.
   *
   * `style` cannot do this: AntD puts it on the wrapper, while the digits live in
   * `.ant-badge-count` (the `indicator` semantic slot) with AntD's own CSS background. Passing
   * the pair here reaches the element that is actually painted.
   */
  countColors?: { background: string; color: string } | undefined;
}

/** Single swap point for AntD Badge with status-token-colored dot/count. */
export function Badge({ status = 'info', color, style, countColors, ...rest }: BadgeProps) {
  const { mode } = useThemeMode();
  const { fontSize } = getSharedControlTokens();
  const statusColor = getStatusTokens(status, mode);
  return (
    <AntBadge
      {...rest}
      // AntD applies `color` to the count element's background AFTER merging `styles`
      // (Badge.js: `scrollNumberStyle.background = color`), so passing both would silently
      // discard `countColors`. One or the other, never both.
      {...(countColors ? {} : { color: color ?? statusColor })}
      {...(countColors
        ? { styles: { indicator: { backgroundColor: countColors.background, color: countColors.color } } }
        : {})}
      style={
        {
          '--ui-control-font-size': `${fontSize}px`,
          '--ui-status-color': statusColor,
          ...style,
        } as CSSProperties
      }
    />
  );
}
