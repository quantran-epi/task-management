/**
 * Task D (261201-t2a): the Dexie schema bumps to V33 for the game chat thread.
 *
 * V33 is payload-only — `scopeType: 'game'` is a value, not an index — so what this case
 * guards is the HISTORICAL fact that this migration exists at 33, not that 33 is still the
 * latest (three later bumps proved that pin is a trap, not a guard). The literal is kept and
 * labelled as history; `LATEST_SCHEMA_VERSION` is asserted as a relation, never as a number.
 */
import { describe, it, expect } from 'vitest';
import { LATEST_SCHEMA_VERSION } from '../../src/db/schema';
import { TaskPlannerDatabase } from '../../src/db';

describe('schema V33 (game chat thread)', () => {
  it('opens a fresh database at the latest schema version', async () => {
    const db = new TaskPlannerDatabase(`schema-v33-${Date.now()}-${Math.random()}`);
    await db.open();
    expect(db.verno).toBe(LATEST_SCHEMA_VERSION);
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
