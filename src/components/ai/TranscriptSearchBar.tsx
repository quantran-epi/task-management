import React, { useMemo } from 'react';
import { Button, useAntdToken } from '../ui';
import { findMatchingIds } from '../../utils/bm25';

export interface TranscriptSearchBarProps<T> {
  /** The rows already on screen. Never re-read from the DB: the host already loaded them. */
  rows: readonly T[];
  getText: (row: T) => string | undefined;
  getId: (row: T) => string | undefined;
  /** Controlled: the host owns the text, because it also owns the highlight it drives. */
  value: string;
  /** Controlled: the host owns which match is active, for the same reason. */
  activeMatchId: string | null;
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
 * Fully controlled (query AND active match) on purpose: an uncontrolled query would be a second
 * source of truth beside the host's highlight, and the two drift the moment the host resets the
 * search — e.g. when the game switches channel under an empty transcript, where this bar unmounts
 * while the host's state survives.
 *
 * Sits above the list, never inside it: the list root is both the scroll container and the
 * IntersectionObserver root, and growing it would change what counts as visible.
 */
export function TranscriptSearchBar<T>({
  rows,
  getText,
  getId,
  value,
  activeMatchId,
  onQueryChange,
  onActiveMatchChange,
  placeholder = 'Tìm trong hội thoại…',
  ariaLabel = 'Tìm trong hội thoại',
}: TranscriptSearchBarProps<T>): React.ReactElement {
  const { token } = useAntdToken();

  const matches = useMemo(
    () => findMatchingIds(rows, value, { getText, getId }),
    [rows, value, getText, getId]
  );

  // Derived, never stored: the host's id is the only answer to "which match am I on".
  const active = activeMatchId ? matches.indexOf(activeMatchId) : -1;

  const change = (next: string) => {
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
    onActiveMatchChange(matches[next] ?? null);
  };

  const countLabel = value.trim() === ''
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
        gap: 'var(--gap-2)',
        // The bar lives in a 300px sidebar and in the game modal at 375px. Without wrapping,
        // the three buttons eat the row first and the input collapses to ~14px (measured).
        flexWrap: 'wrap',
        rowGap: 'var(--gap-4)',
        padding: '4px 16px 8px',
        fontSize: 'var(--font-size-small)',
      }}
    >
      <input
        // `type="search"` makes Chrome paint its own clear ✕ next to ours: two affordances for one
        // action. `text` + `searchbox` role keeps the semantics without the duplicate control.
        type="text"
        role="searchbox"
        aria-label={ariaLabel}
        placeholder={placeholder}
        value={value}
        onChange={(event) => change(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            step(event.shiftKey ? -1 : 1);
          } else if (event.key === 'Escape') {
            // Xoá từ khoá, KHÔNG để Escape nổi lên host. The game closes the whole chat modal on
            // Escape; without this, clearing a search threw away the conversation behind it.
            event.preventDefault();
            event.stopPropagation();
            change('');
          }
        }}
        style={{
          // A floor, so a narrow host wraps the buttons BELOW the input instead of shrinking the
          // input to unusable width. `minWidth: 0` was the bug: it let flex collapse to 14px.
          // The basis is 120px, not the floor: at 160px the buttons wrapped to a second line even
          // in a 293px drawer, making the bar 72px tall where one row used to do (measured).
          flex: '1 1 84px',
          minWidth: 84,
          padding: '2px 6px',
          fontSize: 'var(--font-size-small)',
          border: `1px solid ${token.colorBorderSecondary}`,
          borderRadius: 'var(--radius-control)',
          background: token.colorBgContainer,
          color: token.colorText,
        }}
      />
      {/* The count and the three buttons wrap as ONE unit. Left loose in the flex row, a narrow
          host gave each of them its own line (measured: the bar grew to 96px tall) and the input
          was still only ~122px — the affordances cost four rows and bought nothing. */}
      <span
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 'var(--gap-4)',
          // `flex: 0 0 auto` + nowrap: the group is ONE flex item. Left shrinkable, a narrow host
          // squeezed it below its content width and it wrapped INTERNALLY (measured at 375px:
          // ↑↓ on one line, Xoá on the next). As a unit it either sits beside the input or drops
          // to the next line whole.
          flex: '0 0 auto',
          flexWrap: 'nowrap',
        }}
      >
        <span
          data-testid="transcript-search-count"
          aria-live="polite"
          style={{ color: token.colorTextSecondary, whiteSpace: 'nowrap' }}
        >
          {countLabel}
        </span>
        <Button size="small" disabled={matches.length === 0} onClick={() => step(-1)} aria-label="Kết quả trước">↑</Button>
        <Button size="small" disabled={matches.length === 0} onClick={() => step(1)} aria-label="Kết quả sau">↓</Button>
        <Button size="small" disabled={value === ''} onClick={() => change('')} aria-label="Xoá tìm kiếm">Xoá tìm</Button>
      </span>
    </div>
  );
}

export default TranscriptSearchBar;
