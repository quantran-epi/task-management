// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { TaskPlannerDatabase } from '../../../../src/db';
import {
  advanceGameChatCursor,
  clearGameChatCursor,
  countUnreadGameChat,
  gameChatCursorKey,
  markGameChatRead,
  newestGameChatRow,
  readGameChatCursor,
} from '../../../../src/services/ai/office/gameChatCursor';
import { createTeam, deleteTeam } from '../../../../src/db/repositories/aiTeamRepo';
import { ensureTeamThread } from '../../../../src/db/repositories/teamTranscriptRepo';
import { clearGameChatThread } from '../../../../src/components/ai/aiOfficeGameFlow';
import { createLead } from '../../../../src/db/repositories/aiOfficeRepo';
import { createOrGetThread, saveMessage } from '../../../../src/db/repositories/chatRepo';

/**
 * Phase 3 §4.3/§11.1: the game chat's read position.
 *
 * `settings` KV, not a table: it already round-trips the backup and is already mirrored to
 * SQLite, so this costs no schema version and no Rust allowlist entry. The price is that nothing
 * cascades it for free — hence the two explicit deletes pinned below.
 */

const THREAD = 'thread-game-1';

describe('game chat read cursor', () => {
  let db: TaskPlannerDatabase;

  beforeEach(async () => {
    db = new TaskPlannerDatabase('test-game-cursor-' + Math.random().toString(36).slice(2));
    await db.open();
  });

  afterEach(async () => {
    await db.delete();
  });

  it('advances forward only — a stale write is a no-op', async () => {
    await advanceGameChatCursor(db, THREAD, { messageId: 'm2', createdAt: '2026-12-01T10:00:00Z' });
    expect(await readGameChatCursor(db, THREAD)).toEqual({
      messageId: 'm2',
      at: '2026-12-01T10:00:00Z',
    });

    // An older row arriving late must not move the position backwards.
    await advanceGameChatCursor(db, THREAD, { messageId: 'm1', createdAt: '2026-12-01T09:00:00Z' });
    expect((await readGameChatCursor(db, THREAD))?.messageId).toBe('m2');

    await advanceGameChatCursor(db, THREAD, { messageId: 'm3', createdAt: '2026-12-01T11:00:00Z' });
    expect((await readGameChatCursor(db, THREAD))?.messageId).toBe('m3');
  });

  it('orders by createdAt before id, so an older row can never win on id alone', async () => {
    // Ids sort the other way round from time: 'aaa' is EARLIER than 'zzz' alphabetically but the
    // message it names is newer. Comparing ids alone would call the newer row "already read".
    await advanceGameChatCursor(db, THREAD, { messageId: 'zzz', createdAt: '2026-12-01T09:00:00Z' });
    await advanceGameChatCursor(db, THREAD, { messageId: 'aaa', createdAt: '2026-12-01T10:00:00Z' });
    expect((await readGameChatCursor(db, THREAD))?.messageId).toBe('aaa');
  });

  it('tolerates rows with no createdAt (older data) and never lets them advance past a dated row', async () => {
    await advanceGameChatCursor(db, THREAD, { messageId: 'dated', createdAt: '2026-12-01T09:00:00Z' });
    await advanceGameChatCursor(db, THREAD, { messageId: 'undated' });
    expect((await readGameChatCursor(db, THREAD))?.messageId).toBe('dated');
  });

  it('ignores a malformed stored value instead of crashing (settings come from backups too)', async () => {
    await db.settings.put({ key: gameChatCursorKey(THREAD), value: { nope: 1 } });
    expect(await readGameChatCursor(db, THREAD)).toBeNull();
    // A corrupt cursor must not block a real advance.
    await advanceGameChatCursor(db, THREAD, { messageId: 'm1', createdAt: '2026-12-01T09:00:00Z' });
    expect((await readGameChatCursor(db, THREAD))?.messageId).toBe('m1');
  });

  it('marks read only while the chat is open AND the log is at the bottom', async () => {
    const newest = { messageId: 'm1', createdAt: '2026-12-01T09:00:00Z' };

    await markGameChatRead(db, { threadId: THREAD, chatOpen: false, atBottom: true, newest });
    expect(await readGameChatCursor(db, THREAD), 'modal đóng ⇒ không được ghi').toBeNull();

    await markGameChatRead(db, { threadId: THREAD, chatOpen: true, atBottom: false, newest });
    expect(await readGameChatCursor(db, THREAD), 'đang cuộn lên ⇒ không được ghi').toBeNull();

    await markGameChatRead(db, { threadId: THREAD, chatOpen: true, atBottom: true, newest });
    expect((await readGameChatCursor(db, THREAD))?.messageId).toBe('m1');
  });

  it('never moves backwards when several advances interleave (MEDIUM-1: one rw transaction)', async () => {
    // Outside a transaction the read-modify-write of two advances interleaves: both read the
    // same "current", and the one that writes LAST wins even if it carries the OLDER message.
    // Measured on fake-indexeddb: 20/20 rounds lose the newest position without the transaction.
    //
    // The order is NEWEST FIRST on purpose. With ascending order the final write happens to be
    // the newest one, so a broken implementation still passes — that is the false green this
    // case exists to avoid.
    const advances = [
      advanceGameChatCursor(db, THREAD, { messageId: 'n4', createdAt: '2026-12-01T12:00:00Z' }),
      advanceGameChatCursor(db, THREAD, { messageId: 'n3', createdAt: '2026-12-01T11:00:00Z' }),
      advanceGameChatCursor(db, THREAD, { messageId: 'n2', createdAt: '2026-12-01T10:00:00Z' }),
      advanceGameChatCursor(db, THREAD, { messageId: 'n1', createdAt: '2026-12-01T09:00:00Z' }),
    ];
    await Promise.all(advances);

    expect((await readGameChatCursor(db, THREAD))?.messageId, 'phải là tin mới nhất, không lùi').toBe('n4');
  });

  it('is removed when the game thread is cleared', async () => {    const lead = await createLead({ name: 'Minh', role: 'Lead', capability: 'x', persona: 'p', model: 'm' }, db);
    const team = await createTeam({ name: 'N', leadId: lead.id, employeeIds: [] }, db);
    const thread = await createOrGetThread(
      { scopeType: 'game', entityId: team.id, title: 'game' },
      db
    );
    await saveMessage({ threadId: thread.id, role: 'user', content: 'xin chào' }, db);
    await advanceGameChatCursor(db, thread.id, { messageId: 'm1', createdAt: '2026-12-01T09:00:00Z' });

    await clearGameChatThread(db, team.id);

    expect(await readGameChatCursor(db, thread.id)).toBeNull();
    expect(await db.settings.get(gameChatCursorKey(thread.id))).toBeUndefined();
  });

  it('is removed when the team is deleted, so a re-created id starts unread', async () => {
    const lead = await createLead({ name: 'Minh', role: 'Lead', capability: 'x', persona: 'p', model: 'm' }, db);
    const team = await createTeam({ name: 'N', leadId: lead.id, employeeIds: [] }, db);
    const thread = await ensureTeamThread(team.id, db);
    await advanceGameChatCursor(db, thread.id, { messageId: 'm1', createdAt: '2026-12-01T09:00:00Z' });

    await deleteTeam(team.id, db);

    expect(await readGameChatCursor(db, thread.id)).toBeNull();
    // And the explicit helper is the same key the cascade used.
    await clearGameChatCursor(db, thread.id);
    expect(await readGameChatCursor(db, thread.id)).toBeNull();
  });
});

describe('unread count and newest row', () => {
  let db: TaskPlannerDatabase;

  beforeEach(async () => {
    db = new TaskPlannerDatabase('test-game-unread-' + Math.random().toString(36).slice(2));
    await db.open();
  });

  afterEach(async () => {
    await db.delete();
  });

  const rows = [
    { role: 'user' as const, id: 'u1', createdAt: '2026-12-01T09:00:00Z' },
    { role: 'agent' as const, id: 'a1', createdAt: '2026-12-01T09:01:00Z' },
    { role: 'user' as const, id: 'u2', createdAt: '2026-12-01T09:02:00Z' },
    { role: 'agent' as const, id: 'a2', createdAt: '2026-12-01T09:03:00Z' },
  ];

  it('counts agent rows only — the user’s own message is not news', () => {
    expect(countUnreadGameChat(rows, null)).toBe(2);
  });

  it('counts only rows after the cursor', () => {
    expect(countUnreadGameChat(rows, { messageId: 'a1', at: '2026-12-01T09:01:00Z' })).toBe(1);
    expect(countUnreadGameChat(rows, { messageId: 'a2', at: '2026-12-01T09:03:00Z' })).toBe(0);
  });

  it('uses createdAt when it disagrees with id order', () => {
    // 'zzz' sorts AFTER 'aaa' but its message is OLDER, so it is already read.
    const tricky = [
      { role: 'agent' as const, id: 'zzz', createdAt: '2026-12-01T09:00:00Z' },
      { role: 'agent' as const, id: 'aaa', createdAt: '2026-12-01T10:00:00Z' },
    ];
    expect(countUnreadGameChat(tricky, { messageId: 'zzz', at: '2026-12-01T09:00:00Z' })).toBe(1);
  });

  it('skips rows with no id rather than guessing a position', () => {
    const partial = [
      { role: 'agent' as const, id: undefined, createdAt: '2026-12-01T09:00:00Z' },
      { role: 'agent' as const, id: 'a1', createdAt: '2026-12-01T09:01:00Z' },
    ];
    expect(countUnreadGameChat(partial, null)).toBe(1);
  });

  it('finds the newest positioned row by (createdAt, id), ignoring undated and id-less rows', () => {
    expect(newestGameChatRow(rows)).toEqual({ messageId: 'a2', createdAt: '2026-12-01T09:03:00Z' });
    expect(
      newestGameChatRow([
        { role: 'agent' as const, id: 'dated', createdAt: '2026-12-01T09:00:00Z' },
        { role: 'agent' as const, id: 'undated', createdAt: undefined },
        { role: 'agent' as const, id: undefined, createdAt: '2026-12-01T23:00:00Z' },
      ])
    ).toEqual({ messageId: 'dated', createdAt: '2026-12-01T09:00:00Z' });
  });
});
