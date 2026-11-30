/**
 * Clear + thread-guard behaviour for the game transcript (Task D, DESIGN Rev 9c §5.3).
 *
 * `clearGameChatThread` is the game's Clear button target. Two invariants matter and neither is
 * visible from the UI: it must not touch the TEAM transcript (different store, different purpose),
 * and it must not leave orphan messages behind if the thread row is already gone.
 */
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TaskPlannerDatabase } from '../../../db';
import { clearGameChatThread } from '../aiOfficeGameFlow';
import { saveMessage, ThreadMissingError } from '../../../db/repositories/chatRepo';

const TEAM = '11111111-1111-4111-8111-111111111111';
const OTHER_TEAM = '22222222-2222-4222-8222-222222222222';
const NOW = '2026-12-01T10:00:00.000Z';

describe('clearGameChatThread', () => {
  let db: TaskPlannerDatabase;

  beforeEach(() => {
    db = new TaskPlannerDatabase(`game-clear-${Math.random()}`);
  });

  afterEach(async () => {
    await db.delete();
  });

  async function seedThread(id: string, scopeKey: string, scopeType: string, entityId: string) {
    await db.chatThreads.add({ id, scopeKey, scopeType, entityId, createdAt: NOW, updatedAt: NOW } as never);
    await db.chatMessages.add({ id: `${id}-m`, threadId: id, role: 'user', content: id, createdAt: NOW });
  }

  it('deletes only the game thread of the team and leaves the team thread intact', async () => {
    await seedThread('game-a', `game:${TEAM}`, 'game', TEAM);
    await seedThread('team-a', `team:${TEAM}`, 'team', TEAM);
    await seedThread('game-b', `game:${OTHER_TEAM}`, 'game', OTHER_TEAM);

    expect(await clearGameChatThread(db, TEAM)).toBe(1);

    expect(await db.chatThreads.get('game-a')).toBeUndefined();
    expect(await db.chatMessages.get('game-a-m')).toBeUndefined();
    expect(await db.chatThreads.get('team-a')).toBeDefined();
    expect(await db.chatMessages.get('team-a-m')).toBeDefined();
    expect(await db.chatThreads.get('game-b')).toBeDefined();
  });

  it('is a no-op when the thread row is already gone, and documents why', async () => {
    // Documented ceiling: scoping goes through the thread row. Once it is gone the messages can no
    // longer be attributed to a team (`chatMessages` has no scope column), so a sweep here would
    // mean scanning the whole store. Every other deleter removes row + messages together.
    await seedThread('game-a', `game:${TEAM}`, 'game', TEAM);
    await db.chatThreads.delete('game-a');

    expect(await clearGameChatThread(db, TEAM)).toBe(0);
    expect(await db.chatMessages.get('game-a-m')).toBeDefined();
  });

  it('returns 0 when the team never had a game thread', async () => {
    expect(await clearGameChatThread(db, TEAM)).toBe(0);
  });

  it('a send into a cleared thread fails loudly instead of leaving a row', async () => {
    await seedThread('game-a', `game:${TEAM}`, 'game', TEAM);
    await clearGameChatThread(db, TEAM);
    await expect(
      saveMessage({ threadId: 'game-a', role: 'user', content: 'sau khi xoá' }, db)
    ).rejects.toBeInstanceOf(ThreadMissingError);
    expect(await db.chatMessages.where('threadId').equals('game-a').count()).toBe(0);
  });
});
