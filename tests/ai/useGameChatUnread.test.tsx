// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { render, screen, act, fireEvent, waitFor } from '@testing-library/react';
import { useRef } from 'react';
import { TaskPlannerDatabase } from '../../src/db';
import { isLogAtBottom, useGameChatUnread } from '../../src/components/ai/useGameChatUnread';
import {
  gameChatCursorKey,
  readGameChatCursor,
} from '../../src/services/ai/office/gameChatCursor';

/**
 * Phase 3 §4.4: the badge and the moment the cursor moves.
 *
 * Pinned here rather than in `AIOfficeGame` because that component mounts three.js (no jsdom), so
 * a bug in either half would only be visible by hand. The rows come from the real projection, so
 * the `role`/`id`/`createdAt` shapes are the production ones.
 */

const THREAD = 'thread-game-badge';

const row = (over: Partial<{ id: string; role: 'user' | 'agent'; createdAt: string }> = {}) => ({
  role: 'user' as const,
  id: 'u1',
  createdAt: '2026-12-01T09:00:00Z',
  ...over,
});

const ROWS = [
  row({ id: 'u1', role: 'user', createdAt: '2026-12-01T09:00:00Z' }),
  row({ id: 'a1', role: 'agent', createdAt: '2026-12-01T09:01:00Z' }),
  row({ id: 'u2', role: 'user', createdAt: '2026-12-01T09:02:00Z' }),
  row({ id: 'a2', role: 'agent', createdAt: '2026-12-01T09:03:00Z' }),
];

function Harness({
  db,
  chatOpen,
  rows,
}: {
  db: TaskPlannerDatabase;
  chatOpen: boolean;
  rows: typeof ROWS;
}) {
  const logRef = useRef<HTMLDivElement>(null);
  const { unread, onLogScroll } = useGameChatUnread({ db, threadId: THREAD, chatOpen, logRef, rows });
  return (
    <>
      <span data-testid="unread">{unread}</span>
      <div
        data-testid="log"
        ref={logRef}
        onScroll={onLogScroll}
        // jsdom has no layout engine: the numbers the rule reads are stubbed per element.
        style={{ overflowY: 'auto' }}
      />
    </>
  );
}

const setMetrics = (el: HTMLElement, metrics: { scrollTop: number; scrollHeight: number; clientHeight: number }) => {
  for (const [key, value] of Object.entries(metrics)) {
    Object.defineProperty(el, key, { configurable: true, value });
  }
};

describe('isLogAtBottom', () => {
  it('is the 8px rule and nothing else', () => {
    expect(isLogAtBottom({ scrollTop: 200, scrollHeight: 500, clientHeight: 300 })).toBe(true); // exactly at the bottom
    expect(isLogAtBottom({ scrollTop: 193, scrollHeight: 500, clientHeight: 300 })).toBe(true); // 7px short
    expect(isLogAtBottom({ scrollTop: 192, scrollHeight: 500, clientHeight: 300 })).toBe(false); // 8px short
    expect(isLogAtBottom({ scrollTop: 0, scrollHeight: 500, clientHeight: 300 })).toBe(false);
  });
});

describe('game chat unread badge', () => {
  let db: TaskPlannerDatabase;

  beforeEach(async () => {
    db = new TaskPlannerDatabase('test-game-badge-' + Math.random().toString(36).slice(2));
    await db.open();
  });

  afterEach(async () => {
    await db.delete();
  });

  it('counts agent rows only — the user’s own messages never make the badge', async () => {
    render(<Harness db={db} chatOpen={false} rows={ROWS} />);
    // 2 agent rows, 2 user rows. If the user-row filter were dropped this would read 4.
    await waitFor(() => expect(screen.getByTestId('unread').textContent).toBe('2'));
  });

  it('marks read on open when the transcript is shorter than the viewport', async () => {
    render(<Harness db={db} chatOpen={true} rows={ROWS} />);
    // No scroll event will ever fire for a short log: the open path must measure and commit.
    await waitFor(async () => expect(await readGameChatCursor(db, THREAD)).toEqual({
      messageId: 'a2',
      at: '2026-12-01T09:03:00Z',
    }));
    await waitFor(() => expect(screen.getByTestId('unread').textContent).toBe('0'));
  });

  it('does not mark read while the modal is closed', async () => {
    render(<Harness db={db} chatOpen={false} rows={ROWS} />);
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
    expect(await readGameChatCursor(db, THREAD)).toBeNull();
  });

  it('survives a closed DB instead of leaking an unhandled rejection', async () => {
    // Unmount closes the database mid-flight; the cursor read/write then rejects. The badge is a
    // convenience, so the hook must swallow that — a rejection here surfaces as an
    // `unhandledrejection`, which in Tauri can take the window down.
    const rejections: unknown[] = [];
    const onRejection = (reason: unknown) => rejections.push(reason);
    process.on('unhandledRejection', onRejection);
    try {
      const { unmount } = render(<Harness db={db} chatOpen={true} rows={ROWS} />);
      unmount();
      await db.delete();
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });
      expect(rejections).toEqual([]);
    } finally {
      process.off('unhandledRejection', onRejection);
    }
  });

  it('writes on scroll only at the bottom, never mid-transcript', async () => {    render(<Harness db={db} chatOpen={true} rows={ROWS} />);
    const log = screen.getByTestId('log');

    setMetrics(log, { scrollTop: 100, scrollHeight: 900, clientHeight: 300 });
    fireEvent.scroll(log);
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
    // The open path already marked a2 read; clear it so the scroll is the only writer.
    await db.settings.delete(gameChatCursorKey(THREAD));

    fireEvent.scroll(log);
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
    expect(await readGameChatCursor(db, THREAD), 'giữa danh sách ⇒ không ghi').toBeNull();

    setMetrics(log, { scrollTop: 595, scrollHeight: 900, clientHeight: 300 });
    fireEvent.scroll(log);
    await waitFor(async () => expect((await readGameChatCursor(db, THREAD))?.messageId).toBe('a2'));
  });
});
