import React, { useMemo, useState } from 'react';
import { Button, useAntdToken } from '../ui';
import { findMatchingIds } from '../../utils/bm25';

export interface TranscriptSearchBarProps<T> {
  /** The rows already on screen. Never re-read from the DB: the host already loaded them. */
  rows: readonly T[];
  getText: (row: T) => string | undefined;
  getId: (row: T) => string | undefined;
  /** `''` when cleared. The list only highlights — it never filters the rows. */
  onQueryChange: (query: string) => void;
  /** The row to scroll to, or null when nothing is selected. */
  onActiveMatchChange: (messageId: string | null) => void;
  /** Game passes "Tìm trong kênh này…": a cross-channel result would move the wrong view. */
  placeholder?: string | undefined;
  /** Accessible name; the drawer/team default says "hội thoại", the game says "kênh". */
  ariaLabel?: string | undefined;
}

/**
 * Find-in-transcript for the drawer, the team workspace and the game chat (DESIGN-PHASE3 §3.2).
 *
 * Deliberately a highlight, not a filter: the row list stays whole, so scroll pinning and the
 * read cursor keep working. Generic over the row shape because the three surfaces have three
 * different row types (`ChatMessage` vs the game's projected `GameChatMessage`).
 *
 * Sits above the list, never inside it: the list root is both the scroll container and the
 * IntersectionObserver root, and growing it would change what counts as visible.
 */
export function TranscriptSearchBar<T>({
  rows,
  getText,
  getId,
  onQueryChange,
  onActiveMatchChange,
  placeholder = 'Tìm trong hội thoại…',
  ariaLabel = 'Tìm trong hội thoại',
}: TranscriptSearchBarProps<T>): React.ReactElement {
  const { token } = useAntdToken();
  const [query, setQuery] = useState('');
  // Index into `matches`; -1 = nothing selected yet.
  const [active, setActive] = useState(-1);

  const matches = useMemo(
    () => findMatchingIds(rows, query, { getText, getId }),
    [rows, query, getText, getId]
  );

  const change = (next: string) => {
    setQuery(next);
    setActive(-1);
    onQueryChange(next);
    onActiveMatchChange(null);
  };

  const step = (delta: 1 | -1) => {
    if (matches.length === 0) return;
    // First press selects an end of the list; afterwards it wraps.
    const next =
      active < 0
        ? delta === 1 ? 0 : matches.length - 1
        : (active + delta + matches.length) % matches.length;
    setActive(next);
    onActiveMatchChange(matches[next] ?? null);
  };

  const countLabel = query.trim() === ''
    ? ''
    : matches.length === 0
      ? 'Không tìm thấy'
      : active >= 0
        ? `${active + 1}/${matches.length} kết quả`
        : `${matches.length} kết quả`;

  return (
    <div
      data-testid="transcript-search-bar"
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 'var(--gap-4)',
        padding: '4px 16px 8px',
        fontSize: 'var(--font-size-small)',
      }}
    >
      <input
        type="search"
        aria-label={ariaLabel}
        placeholder={placeholder}
        value={query}
        onChange={(event) => change(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            step(event.shiftKey ? -1 : 1);
          } else if (event.key === 'Escape') {
            change('');
          }
        }}
        style={{
          flex: 1,
          minWidth: 0,
          padding: '2px 6px',
          fontSize: 'var(--font-size-small)',
          border: `1px solid ${token.colorBorderSecondary}`,
          borderRadius: 'var(--radius-control)',
          background: token.colorBgContainer,
          color: token.colorText,
        }}
      />
      <span
        data-testid="transcript-search-count"
        aria-live="polite"
        style={{ color: token.colorTextSecondary, whiteSpace: 'nowrap' }}
      >
        {countLabel}
      </span>
      <Button size="small" disabled={matches.length === 0} onClick={() => step(-1)} aria-label="Kết quả trước">↑</Button>
      <Button size="small" disabled={matches.length === 0} onClick={() => step(1)} aria-label="Kết quả sau">↓</Button>
      <Button size="small" disabled={query === ''} onClick={() => change('')} aria-label="Xoá tìm kiếm">Xoá</Button>
    </div>
  );
}

export default TranscriptSearchBar;
