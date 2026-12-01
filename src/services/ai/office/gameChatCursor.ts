import type { TaskPlannerDatabase } from '../../../db';

/**
 * Read position of the AI Office game chat, one per conversation thread.
 *
 * Stored in the `settings` KV rather than a table on purpose (DESIGN-PHASE3 §11.1): `settings`
 * already round-trips the backup and is already mirrored to SQLite, so a cursor here costs zero
 * schema work and no Rust allowlist change. The trade-off is that it cannot be queried by team —
 * acceptable while a team has exactly one game thread.
 *
 * Order is `(createdAt, id)`: `chatMessages` has no `seq` column, and comparing ids alone is not
 * chronological. A row with no `createdAt` sorts first, so it can never advance a cursor.
 */

export interface GameChatCursor {
  messageId: string;
  /** `createdAt` of the message the user last saw; '' when the row had none. */
  at: string;
}

/** Shared so cascade delete can build the same key without importing the helpers. */
export const GAME_CHAT_CURSOR_KEY_PREFIX = 'game_chat_last_read:';
const KEY_PREFIX = GAME_CHAT_CURSOR_KEY_PREFIX;

export const gameChatCursorKey = (threadId: string): string => KEY_PREFIX + threadId;

/** Defensive: settings can arrive from a backup import, so the value is untrusted. */
function parseCursor(value: unknown): GameChatCursor | null {
  if (typeof value !== 'object' || value === null) return null;
  const { messageId, at } = value as { messageId?: unknown; at?: unknown };
  if (typeof messageId !== 'string' || messageId === '') return null;
  return { messageId, at: typeof at === 'string' ? at : '' };
}

export async function readGameChatCursor(
  db: TaskPlannerDatabase,
  threadId: string
): Promise<GameChatCursor | null> {
  const row = await db.settings.get(gameChatCursorKey(threadId));
  return row ? parseCursor(row.value) : null;
}

/**
 * `(at, id)` ordering, with one rule that the plain string compare gets wrong: an UNDATED row
 * (older data, `at === ''`) is never "after" a dated one, no matter how its id sorts. Undated vs
 * undated falls back to the id so a same-shape tie still moves forward.
 */
function isAfter(a: GameChatCursor, b: GameChatCursor): boolean {
  if (a.at !== b.at) {
    if (!a.at) return false;
    if (!b.at) return true;
    return a.at > b.at;
  }
  return a.messageId > b.messageId;
}

/**
 * Move the cursor forward. Never backwards, never sideways: a stale write (an older row arriving
 * after a newer one) is a no-op, exactly like `advanceCursor` for team cursors.
 *
 * Read-modify-write runs inside ONE `rw` transaction (the pattern `teamEventLog.appendEvent` uses):
 * outside it, two advances interleave their reads and the later write can be the OLDER position —
 * measured at 40/40 losses under concurrency.
 */
export async function advanceGameChatCursor(
  db: TaskPlannerDatabase,
  threadId: string,
  next: { messageId: string; createdAt?: string | undefined }
): Promise<void> {
  if (!next.messageId) return;
  const candidate: GameChatCursor = { messageId: next.messageId, at: next.createdAt ?? '' };
  await db.transaction('rw', db.settings, async () => {
    const current = await readGameChatCursor(db, threadId);
    if (current && !isAfter(candidate, current)) return;
    await db.settings.put({ key: gameChatCursorKey(threadId), value: candidate });
  });
}

export async function clearGameChatCursor(
  db: TaskPlannerDatabase,
  threadId: string
): Promise<void> {
  await db.settings.delete(gameChatCursorKey(threadId));
}

/**
 * The write the game modal actually performs: only while the chat is OPEN and the log is at the
 * bottom, i.e. the user is genuinely looking at the newest row. Writing while the modal is closed
 * would mark everything read and the badge could never appear.
 */
export async function markGameChatRead(
  db: TaskPlannerDatabase,
  input: {
    threadId: string | null;
    chatOpen: boolean;
    atBottom: boolean;
    newest: { messageId: string; createdAt?: string | undefined } | null;
  }
): Promise<void> {
  if (!input.threadId || !input.chatOpen || !input.atBottom || !input.newest) return;
  await advanceGameChatCursor(db, input.threadId, input.newest);
}

/**
 * How many rows the user has not seen. Counts the `broadcast` channel only: every directed
 * channel is a filtered copy of it, so counting those would multiply the same message by the
 * number of agents. Rows the user wrote are excluded — their own message is not "news".
 */
export function countUnreadGameChat(
  rows: readonly { role: 'user' | 'agent'; createdAt?: string | undefined; id?: string | undefined }[],
  cursor: GameChatCursor | null
): number {
  let count = 0;
  for (const row of rows) {
    if (row.role !== 'agent') continue;
    // A row without an id cannot be positioned against the cursor; treating it as read keeps the
    // badge honest (it can only under-count, never invent an unread message).
    if (!row.id) continue;
    if (cursor && !isAfter({ at: row.createdAt ?? '', messageId: row.id }, cursor)) continue;
    count += 1;
  }
  return count;
}

/** The newest positioned row of a channel, for the "mark read" write. */
export function newestGameChatRow<T extends { createdAt?: string | undefined; id?: string | undefined }>(
  rows: readonly T[]
): { messageId: string; createdAt?: string | undefined } | null {
  let best: T | null = null;
  for (const row of rows) {
    if (!row.id) continue;
    if (!best || isAfter({ at: row.createdAt ?? '', messageId: row.id }, { at: best.createdAt ?? '', messageId: best.id! })) {
      best = row;
    }
  }
  return best ? { messageId: best.id!, createdAt: best.createdAt } : null;
}
