/**
 * Game transcript persistence (DESIGN Rev 9c §5.1–5.3): the DB is the only transcript store, and
 * the write path is DLP-gated end to end. Drives the real `saveMessage`/`getMessagesByThreadId`
 * against fake-indexeddb — a mock would prove nothing about what actually lands on disk.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { TaskPlannerDatabase } from '../../src/db';
import {
  createOrGetThread,
  getMessagesByThreadId,
  saveMessage,
  updateChatMessageGrounding,
  ThreadMissingError,
} from '../../src/db/repositories/chatRepo';
import { clearGameChatThread } from '../../src/components/ai/aiOfficeGameFlow';
import { deleteTeam } from '../../src/db/repositories/aiTeamRepo';

const TEAM_ID = '77777777-7777-4777-8777-777777777777';
const OTHER_TEAM_ID = '88888888-8888-4888-8888-888888888888';
const PAN = '4111111111111111';

let db: TaskPlannerDatabase;

beforeEach(async () => {
  db = new TaskPlannerDatabase(`game-persist-${Date.now()}-${Math.random()}`);
  await db.open();
});

afterEach(() => {
  db.close();
});

describe('game chat persistence', () => {
  it('creates one game thread per team and reuses it', async () => {
    const a = await createOrGetThread({ scopeType: 'game', entityId: TEAM_ID }, db);
    const b = await createOrGetThread({ scopeType: 'game', entityId: TEAM_ID }, db);
    expect(a.scopeType).toBe('game');
    expect(a.scopeKey).toBe(`game:${TEAM_ID}`);
    expect(b.id).toBe(a.id);
  });

  it('masks secrets on the way in and reads back the masked row', async () => {
    const thread = await createOrGetThread({ scopeType: 'game', entityId: TEAM_ID }, db);
    const saved = await saveMessage(
      {
        threadId: thread.id,
        role: 'user',
        content: `kết nối oracle://scott:tiger@db1/XE với thẻ ${PAN}`,
      },
      db
    );
    expect(saved.content).toBe('kết nối oracle://•••:•••@db1/XE với thẻ 411111••••••1111');
    const [row] = await getMessagesByThreadId(thread.id, db);
    expect(row?.content).not.toContain('tiger');
    expect(row?.content).not.toContain(PAN);
  });

  it('refuses to write into a deleted thread instead of leaving an orphan row', async () => {
    const thread = await createOrGetThread({ scopeType: 'game', entityId: TEAM_ID }, db);
    await db.chatThreads.delete(thread.id);
    await expect(
      saveMessage({ threadId: thread.id, role: 'user', content: 'mồ côi' }, db)
    ).rejects.toBeInstanceOf(ThreadMissingError);
    expect(await db.chatMessages.where('threadId').equals(thread.id).count()).toBe(0);
  });

  it('masks grounding written after the fact', async () => {
    const thread = await createOrGetThread({ scopeType: 'game', entityId: TEAM_ID }, db);
    const row = await saveMessage({ threadId: thread.id, role: 'assistant', content: 'ok' }, db);
    await updateChatMessageGrounding(
      row.id,
      {
        schemaVersion: 1,
        authority: 'local',
        outcome: 'READY',
        answer: null,
        citations: [],
        paths: null,
        conflicts: null,
        scope: null,
        modalityDiagnostics: null,
        coverageWarnings: [`cảnh báo số thẻ ${PAN}`],
        fallbackReason: 'SERVER_DISABLED',
        routerVersion: null,
        promptVersion: 'test',
        modelId: null,
        createdAt: new Date().toISOString(),
      },
      db
    );
    const reread = await db.chatMessages.get(row.id);
    expect(JSON.stringify(reread?.grounding)).not.toContain(PAN);
  });
});

describe('clear and cascade — scoped to the game thread only', () => {
  it('clearGameChatThread deletes the game thread and its rows, not the team thread', async () => {
    const gameThread = await createOrGetThread({ scopeType: 'game', entityId: TEAM_ID }, db);
    const teamThread = await createOrGetThread({ scopeType: 'team', entityId: TEAM_ID }, db);
    await saveMessage({ threadId: gameThread.id, role: 'user', content: 'game' }, db);
    await saveMessage({ threadId: teamThread.id, role: 'user', content: 'team' }, db);

    const deleted = await clearGameChatThread(db, TEAM_ID);
    expect(deleted).toBe(1);
    expect(await db.chatThreads.get(gameThread.id)).toBeUndefined();
    expect(await db.chatMessages.where('threadId').equals(gameThread.id).count()).toBe(0);
    // The team transcript is a different store/purpose and must survive.
    expect(await db.chatThreads.get(teamThread.id)).toBeDefined();
    expect(await db.chatMessages.where('threadId').equals(teamThread.id).count()).toBe(1);
  });

  it('deleting a team cascades both its team and game threads', async () => {
    const now = new Date().toISOString();
    await db.aiTeams.add({
      id: TEAM_ID,
      name: 'Team',
      createdAt: now,
      updatedAt: now,
    } as never);
    await db.aiTeams.add({
      id: OTHER_TEAM_ID,
      name: 'Other',
      createdAt: now,
      updatedAt: now,
    } as never);
    const gameThread = await createOrGetThread({ scopeType: 'game', entityId: TEAM_ID }, db);
    const teamThread = await createOrGetThread({ scopeType: 'team', entityId: TEAM_ID }, db);
    const otherGame = await createOrGetThread({ scopeType: 'game', entityId: OTHER_TEAM_ID }, db);
    await saveMessage({ threadId: gameThread.id, role: 'user', content: 'a' }, db);
    await saveMessage({ threadId: teamThread.id, role: 'user', content: 'b' }, db);
    await saveMessage({ threadId: otherGame.id, role: 'user', content: 'c' }, db);

    await deleteTeam(TEAM_ID, db);

    expect(await db.chatThreads.get(gameThread.id)).toBeUndefined();
    expect(await db.chatThreads.get(teamThread.id)).toBeUndefined();
    expect(await db.chatMessages.where('threadId').equals(gameThread.id).count()).toBe(0);
    expect(await db.chatMessages.where('threadId').equals(teamThread.id).count()).toBe(0);
    // Another team's game chat is untouched.
    expect(await db.chatThreads.get(otherGame.id)).toBeDefined();
    expect(await db.chatMessages.where('threadId').equals(otherGame.id).count()).toBe(1);
  });
});
