// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { TaskPlannerDatabase } from '../../../../src/db';
import {
  advanceGameChatCursor,
  clearGameChatCursor,
  gameChatCursorKey,
  markGameChatRead,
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

  it('is removed when the game thread is cleared', async () => {
    const lead = await createLead({ name: 'Minh', role: 'Lead', capability: 'x', persona: 'p', model: 'm' }, db);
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
