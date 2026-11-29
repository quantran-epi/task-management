import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TaskPlannerDatabase } from '../../../db';
import { clearGameTeamTranscript } from '../aiOfficeGameFlow';

describe('office flow v3 — Clear runtime (fake-indexeddb)', () => {
  let db: TaskPlannerDatabase;
  const teamId = 'team-clear';

  beforeEach(() => {
    db = new TaskPlannerDatabase(`TestDB_v3o_clear_${Math.random()}`);
  });

  afterEach(async () => {
    await db.delete();
  });

  it('xoá sạch chatMessages + teamMessages + cursor theo thread của team', async () => {
    const now = new Date().toISOString();
    await db.chatThreads.add({
      id: 'thread-team', scopeKey: `team:${teamId}`, scopeType: 'team', entityId: teamId,
      createdAt: now, updatedAt: now,
    });
    await db.chatThreads.add({
      id: 'thread-other', scopeKey: 'team:other', scopeType: 'team', entityId: 'other',
      createdAt: now, updatedAt: now,
    });
    await db.chatMessages.add({ id: 'msg-team', threadId: 'thread-team', role: 'user', content: 'team', createdAt: now });
    await db.chatMessages.add({ id: 'msg-other', threadId: 'thread-other', role: 'user', content: 'other', createdAt: now });
    await db.teamMessages.add({
      id: 'route-team', teamId, seq: 1, from: 'user', to: ['lead'], content: 'team', kind: 'chat', createdAt: now,
    });
    await db.teamMessages.add({
      id: 'route-other', teamId: 'other', seq: 1, from: 'user', to: ['lead'], content: 'other', kind: 'chat', createdAt: now,
    });
    await db.teamReadCursors.add({ id: `${teamId}:user`, teamId, participantId: 'user', lastSeq: 1, updatedAt: now });

    await clearGameTeamTranscript(db, teamId);

    expect(await db.chatMessages.get('msg-team')).toBeUndefined();
    expect(await db.teamMessages.get('route-team')).toBeUndefined();
    expect(await db.teamReadCursors.get(`${teamId}:user`)).toBeUndefined();
    // Khác team/thread không bị xoá.
    expect(await db.chatMessages.get('msg-other')).toBeDefined();
    expect(await db.teamMessages.get('route-other')).toBeDefined();
  });
});
