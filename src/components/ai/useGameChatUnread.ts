import { useCallback, useEffect, useState, type RefObject } from 'react';
import type { TaskPlannerDatabase } from '../../db';
import {
  countUnreadGameChat,
  markGameChatRead,
  newestGameChatRow,
  readGameChatCursor,
  type GameChatCursor,
} from '../../services/ai/office/gameChatCursor';

/** How close to the bottom still counts as "looking at the newest row". */
const AT_BOTTOM_PX = 8;

type LogElement = { scrollTop: number; scrollHeight: number; clientHeight: number };
type Row = { role: 'user' | 'agent'; id?: string | undefined; createdAt?: string | undefined };

/** `scrollHeight - scrollTop - clientHeight < 8` — the only DOM rule this feature needs. */
export function isLogAtBottom(el: LogElement): boolean {
  return el.scrollHeight - el.scrollTop - el.clientHeight < AT_BOTTOM_PX;
}

/**
 * Badge + read position for the game chat.
 *
 * A hook, not inline in `AIOfficeGame`, because that component cannot render in jsdom
 * (three.js/WebGL): this way what the badge counts and when the cursor is written are pinned by
 * a real DOM test.
 *
 * Counts the `broadcast` channel only — every directed channel is a filtered copy of it, so
 * counting each would multiply one message by the number of agents — and excludes the user's own
 * rows (`countUnreadGameChat` skips `role !== 'agent'`).
 */
export function useGameChatUnread(input: {
  db: TaskPlannerDatabase;
  threadId: string | null;
  chatOpen: boolean;
  /** The `.ai-office-game__chat-log` element; absent while the modal is closed. */
  logRef: RefObject<HTMLElement | null>;
  /** Every projected row of the broadcast channel. */
  rows: readonly Row[];
}): { unread: number; onLogScroll: (event: { currentTarget: LogElement }) => void } {
  const { db, threadId, chatOpen, logRef, rows } = input;
  const [cursor, setCursor] = useState<GameChatCursor | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (threadId ? readGameChatCursor(db, threadId) : Promise.resolve(null))
      .then((value) => {
        if (!cancelled) setCursor(value);
      })
      // The cursor is a convenience: a closed/upgrading DB must not surface as an unhandled
      // rejection. Unread then stays 0 for this mount, which under-reports rather than lies.
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [db, threadId]);

  const commit = useCallback(
    (atBottom: boolean) => {
      if (!threadId) return;
      const newest = newestGameChatRow(rows);
      if (!newest) return;
      void markGameChatRead(db, { threadId, chatOpen, atBottom, newest })
        .then(() => {
          // `advanceGameChatCursor` is monotonic, so the target is the new position whenever the
          // guard let the write through. Re-reading would only add a round-trip.
          if (chatOpen && atBottom) setCursor({ messageId: newest.messageId, at: newest.createdAt ?? '' });
        })
        .catch(() => undefined);
    },
    [db, threadId, chatOpen, rows]
  );

  // Opening measures the real element: a transcript shorter than the viewport is "at the bottom"
  // and no scroll event would ever fire to say so.
  //
  // DEPENDENCIES ARE DELIBERATE. `commit` closes over `rows`, so its identity changes on every
  // render; putting it here would re-run this effect on every render and, because `commit` writes
  // the cursor, drive an endless write/render loop. The trigger that actually matters is "the
  // modal opened, the thread changed, or a NEW message arrived" — that is exactly
  // `chatOpen`/`threadId`/`newestId`. Each run reads `commit` from the closure and gets whatever
  // the latest `rows` are.
  // `react-hooks/exhaustive-deps` is not enabled in eslint.config.mjs (only `rules-of-hooks`), so
  // nothing lints this gap — the comment is the guard. If that rule is ever turned on project-wide,
  // this site needs an explicit disable with this same reasoning, not a silent deps change.
  const newestId = rows[rows.length - 1]?.id;
  useEffect(() => {
    if (!chatOpen) return;
    const el = logRef.current;
    if (el) commit(isLogAtBottom(el));
  }, [chatOpen, threadId, newestId]);

  const onLogScroll = useCallback(
    (event: { currentTarget: LogElement }) => {
      if (isLogAtBottom(event.currentTarget)) commit(true);
    },
    [commit]
  );

  return { unread: countUnreadGameChat(rows, cursor), onLogScroll };
}
