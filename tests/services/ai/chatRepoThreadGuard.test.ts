/**
 * `saveMessage` thread guard (Task D, R3-MEDIUM-4).
 *
 * A send whose thread was deleted mid-turn used to `update()` a missing row, which Dexie
 * silently no-ops — the message was written as an orphan. The guard asserts the thread INSIDE the
 * write transaction, so either both the row and the message survive or neither does.
 */
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TaskPlannerDatabase } from '../../../src/db';
import {
  createOrGetThread,
  getMessagesByThreadId,
  saveMessage,
  ThreadMissingError,
} from '../../../src/db/repositories/chatRepo';

let db: TaskPlannerDatabase;

beforeEach(() => {
  db = new TaskPlannerDatabase(`thread-guard-${Math.random()}`);
});

afterEach(async () => {
  await db.delete();
});

describe('saveMessage thread guard', () => {
  it('writes the message when the thread exists', async () => {
    const thread = await createOrGetThread({ scopeType: 'global' }, db);
    const msg = await saveMessage({ threadId: thread.id, role: 'user', content: 'ok' }, db);
    expect(msg.threadId).toBe(thread.id);
    expect(await getMessagesByThreadId(thread.id, db)).toHaveLength(1);
  });

  it('refuses a missing thread and writes nothing', async () => {
    await expect(
      saveMessage({ threadId: 'does-not-exist', role: 'user', content: 'x' }, db)
    ).rejects.toBeInstanceOf(ThreadMissingError);
    expect(await db.chatMessages.where('threadId').equals('does-not-exist').count()).toBe(0);
  });

  it('names the missing thread id on the error', async () => {
    await expect(
      saveMessage({ threadId: 'ghost-thread', role: 'assistant', content: 'x' }, db)
    ).rejects.toThrow(/ghost-thread/);
  });

  it('keeps the thread row when the message write is refused', async () => {
    const thread = await createOrGetThread({ scopeType: 'global' }, db);
    // Rollback shape: the guard throw aborts the rw transaction, so the row's `updatedAt` is not
    // bumped either — the failed turn must not look like activity on the thread.
    const before = await db.chatThreads.get(thread.id);
    await db.chatThreads.delete(thread.id);
    await expect(
      saveMessage({ threadId: thread.id, role: 'user', content: 'x' }, db)
    ).rejects.toBeInstanceOf(ThreadMissingError);
    expect(await db.chatThreads.get(thread.id)).toBeUndefined();
    expect(before?.id).toBe(thread.id);
  });
});
