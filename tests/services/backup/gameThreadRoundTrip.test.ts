// @vitest-environment node
/**
 * v16 backup round-trip with a `game` chat thread (Task D, DESIGN Rev 9c §5.4).
 *
 * The `'game'` value is a NEW enum member, so the two things worth proving are that a game thread
 * survives export→validate→restore intact, and that a thread whose scopeKey does not match its
 * entityId is refused (the same integrity rule teams already obey).
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TaskPlannerDatabase } from '../../../src/db';
import { BACKUP_SCHEMA_VERSION } from '../../../src/validation/backupSchemas';
import { exportBackupPayload } from '../../../src/services/backup/exportBackup';
import { restoreBackupPayload } from '../../../src/services/backup/restoreBackup';
import { validateBackupPayload } from '../../../src/services/backup/validateBackup';

const TEAM_ID = '44444444-4444-4444-8444-444444444444';
const THREAD_ID = '88888888-8888-4888-8888-888888888888';
const MESSAGE_ID = '99999999-9999-4999-8999-999999999999';
const NOW = '2026-12-01T10:00:00.000Z';

let db: TaskPlannerDatabase;

beforeEach(async () => {
  db = new TaskPlannerDatabase(`game-backup-${Date.now()}-${Math.random()}`);
  await db.open();
  await db.aiTeams.add({
    id: TEAM_ID,
    name: 'Team',
    budgetTokens: 100000,
    createdAt: NOW,
    updatedAt: NOW,
  } as never);
  await db.chatThreads.add({
    id: THREAD_ID,
    scopeKey: `game:${TEAM_ID}`,
    scopeType: 'game',
    entityId: TEAM_ID,
    createdAt: NOW,
    updatedAt: NOW,
  });
  await db.chatMessages.add({
    id: MESSAGE_ID,
    threadId: THREAD_ID,
    role: 'user',
    content: 'chào cả phòng',
    createdAt: NOW,
  });
});

afterEach(() => {
  db.close();
});

function envelope() {
  return exportBackupPayload(db);
}

describe('backup v16 — game thread', () => {
  // HISTORICAL: the `'game'` scopeType reached the envelope at v16. If a later bump arrives this
  // still reads correctly, because it says "v16 is where game arrived", not "v16 is current".
  it('reaches the game-enabling backup schema v16', () => {
    expect(BACKUP_SCHEMA_VERSION).toBeGreaterThanOrEqual(16);
  });

  it('round-trips a game thread and its message', async () => {
    const payload = await envelope();
    // The envelope must carry the current version; `v16` above records where the feature landed.
    expect(payload.schemaVersion).toBe(BACKUP_SCHEMA_VERSION);

    const validation = validateBackupPayload(payload);
    expect(validation.valid).toBe(true);
    expect(validation.errors).toEqual([]);

    const target = new TaskPlannerDatabase(`game-backup-target-${Date.now()}-${Math.random()}`);
    await target.open();
    try {
      await restoreBackupPayload(payload, target);
      const thread = await target.chatThreads.get(THREAD_ID);
      expect(thread?.scopeType).toBe('game');
      expect(thread?.scopeKey).toBe(`game:${TEAM_ID}`);
      expect(thread?.entityId).toBe(TEAM_ID);
      const [msg] = await target.chatMessages.where('threadId').equals(THREAD_ID).toArray();
      expect(msg?.content).toBe('chào cả phòng');
    } finally {
      target.close();
    }
  });

  it('refuses a game thread whose scopeKey does not name its own team', async () => {
    const payload = await envelope();
    // Tamper: the enum still parses, but the key/entity pair is inconsistent.
    const tables = payload.tables as unknown as Record<string, Array<Record<string, unknown>>>;
    tables.chatThreads = tables.chatThreads!.map((row) =>
      row.id === THREAD_ID ? { ...row, scopeKey: `game:${'ffffffff-ffff-4fff-8fff-ffffffffffff'}` } : row
    );
    const validation = validateBackupPayload(payload);
    expect(validation.valid).toBe(false);
    expect(
      validation.errors.some((err) => err.field === 'scopeKey' || err.message.includes('game'))
    ).toBe(true);
  });

  it('refuses a game thread pointing at a team absent from the payload', async () => {
    const payload = await envelope();
    const tables = payload.tables as unknown as Record<string, Array<Record<string, unknown>>>;
    tables.aiTeams = [];
    const validation = validateBackupPayload(payload);
    expect(validation.valid).toBe(false);
    expect(validation.errors.some((err) => err.field === 'entityId')).toBe(true);
  });
});
