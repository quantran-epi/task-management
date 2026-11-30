/**
 * Task D (261201-t2a): the Dexie schema bumps to V33 for the game chat thread.
 *
 * V33 is payload-only — `scopeType: 'game'` is a value, not an index — so this pins the LITERAL
 * version number. Asserting `toBe(LATEST_SCHEMA_VERSION)` would be a tautology that passes even
 * if someone reverted the bump.
 *
 * The two stale schema tests (`schemaV27Migration` pinning 30, `schemaV31Migration` pinning 31)
 * fail at HEAD and are deliberately untouched: they belong to earlier phases and fixing them here
 * would hide a pre-existing problem behind this commit.
 */
import { describe, it, expect } from 'vitest';
import { LATEST_SCHEMA_VERSION } from '../../src/db/schema';
import { TaskPlannerDatabase } from '../../src/db';

describe('schema V33 (game chat thread)', () => {
  it('pins LATEST_SCHEMA_VERSION at the literal 33', () => {
    expect(LATEST_SCHEMA_VERSION).toBe(33);
  });

  it('opens a fresh database at v33', async () => {
    const db = new TaskPlannerDatabase(`schema-v33-${Date.now()}-${Math.random()}`);
    await db.open();
    expect(db.verno).toBe(33);
    db.close();
  });

  it('accepts a game-scoped chat thread at runtime', async () => {
    const db = new TaskPlannerDatabase(`schema-v33-game-${Date.now()}-${Math.random()}`);
    await db.open();
    const now = new Date().toISOString();
    // No cast: if `ChatScopeType` ever loses 'game' this line stops compiling, which is the
    // point — the runtime write would otherwise succeed regardless of the type.
    await db.chatThreads.add({
      id: '11111111-1111-4111-8111-111111111111',
      scopeKey: 'game:team-1',
      scopeType: 'game',
      entityId: 'team-1',
      createdAt: now,
      updatedAt: now,
    });
    const row = await db.chatThreads.where('scopeKey').equals('game:team-1').first();
    expect(row?.scopeType).toBe('game');
    db.close();
  });
});
