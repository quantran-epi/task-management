import React, { useMemo, useState } from 'react';
import { Button, useAntdToken } from '../ui';
import type { ChatMessage } from '../../types/models';
import { normalizeVietnamese } from '../../utils/bm25';

export interface TranscriptSearchBarProps {
  /** The rows already on screen. Never re-read from the DB: the host already loaded them. */
  messages: readonly ChatMessage[];
  /** `''` when cleared. The list only highlights — it never filters `messages`. */
  onQueryChange: (query: string) => void;
  /** The row to scroll to, or null when nothing is selected. */
  onActiveMatchChange: (messageId: string | null) => void;
}

/**
 * Find-in-transcript for the drawer and the team workspace (DESIGN-PHASE3 §3.2 Q1a).
 *
 * Deliberately a highlight, not a filter: `messages` stays whole, so virtualization, scroll
 * position and the read cursor all keep working. Matching reuses `normalizeVietnamese`, so
 * "hoa don" finds "hoá đơn".
 *
 * Sits above the list, never inside it: the list root is both the scroll container and the
 * IntersectionObserver root, and growing it would change what counts as visible.
 */
export const TranscriptSearchBar: React.FC<TranscriptSearchBarProps> = ({
  messages,
  onQueryChange,
  onActiveMatchChange,
}) => {
  const { token } = useAntdToken();
  const [query, setQuery] = useState('');
  // Index into `matches`; -1 = nothing selected yet.
  const [active, setActive] = useState(-1);

  const needle = normalizeVietnamese(query);
  const matches = useMemo(
    () =>
      needle
        ? messages.filter((msg) => msg.content && normalizeVietnamese(msg.content).includes(needle)).map((msg) => msg.id)
        : [],
    [messages, needle]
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

  const countLabel = needle === ''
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
        aria-label="Tìm trong hội thoại"
        placeholder="Tìm trong hội thoại…"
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
};

export default TranscriptSearchBar;
