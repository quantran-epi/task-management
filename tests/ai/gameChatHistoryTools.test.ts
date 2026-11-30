/**
 * History tools on a GAME thread (Task E, DESIGN 261201-t2a §6).
 *
 * The game thread and the team thread share an `entityId` (the team), so "scoped by thread" is the
 * property that matters: a miss on it would let the game answer with the team transcript or vice
 * versa. `buildTeamBm25Docs`/`getTeamTurn` are already thread-scoped; these tests pin that fact
 * rather than any new code.
 */
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TaskPlannerDatabase } from '../../src/db';
import { saveMessage } from '../../src/db/repositories/chatRepo';
import { executeChatHistoryTool } from '../../src/services/ai/chatHistoryTools';
import { buildToolPayload } from '../../src/components/ai/runtime/toolPayload';

const TEAM_ID = 'aaaa1111-aaaa-4111-8111-aaaa11111111';
const GAME_THREAD = 'game-thread-e';
const TEAM_THREAD = 'team-thread-e';
const NOW = '2026-12-01T10:00:00.000Z';

let db: TaskPlannerDatabase;

beforeEach(async () => {
  db = new TaskPlannerDatabase(`game-history-${Math.random()}`);
  await db.open();
  for (const [id, scopeKey, scopeType] of [
    [GAME_THREAD, `game:${TEAM_ID}`, 'game'],
    [TEAM_THREAD, `team:${TEAM_ID}`, 'team'],
  ] as const) {
    await db.chatThreads.add({ id, scopeKey, scopeType, entityId: TEAM_ID, createdAt: NOW, updatedAt: NOW } as never);
  }
  await saveMessage({ threadId: GAME_THREAD, role: 'user', content: 'oracle main1 có bảng gì' }, db);
  await saveMessage({ threadId: TEAM_THREAD, role: 'user', content: 'oracle main1 ledger của team' }, db);
});

afterEach(async () => {
  await db.delete();
});

describe('history tools are thread-scoped, not entity-scoped', () => {
  it('search_chat_history on the game thread returns only game rows', async () => {
    const raw = await executeChatHistoryTool(
      'search_chat_history',
      { query: 'oracle main1' },
      GAME_THREAD,
      db
    );
    const hits = JSON.parse(raw) as Array<{ turnId: string; excerpt: string }>;
    expect(hits.length).toBeGreaterThan(0);
    const gameRow = await db.chatMessages.where('threadId').equals(GAME_THREAD).first();
    const teamRow = await db.chatMessages.where('threadId').equals(TEAM_THREAD).first();
    expect(hits.map((hit) => hit.turnId)).toContain(gameRow!.id);
    // The shared entityId is the trap: a team hit here would leak the team transcript.
    expect(hits.map((hit) => hit.turnId)).not.toContain(teamRow!.id);
  });

  it('search_chat_history on the team thread does not return game rows', async () => {
    const hits = JSON.parse(
      await executeChatHistoryTool('search_chat_history', { query: 'oracle main1' }, TEAM_THREAD, db)
    ) as Array<{ turnId: string }>;
    const gameRow = await db.chatMessages.where('threadId').equals(GAME_THREAD).first();
    expect(hits.map((hit) => hit.turnId)).not.toContain(gameRow!.id);
  });

  it('read_chat_turn refuses a turn from another thread', async () => {
    const teamRow = await db.chatMessages.where('threadId').equals(TEAM_THREAD).first();
    const raw = await executeChatHistoryTool('read_chat_turn', { turnId: teamRow!.id }, GAME_THREAD, db);
    expect(raw).toContain('TURN_NOT_IN_THREAD');
    expect(raw).not.toContain('ledger của team');
  });

  it('read_chat_turn returns the full text for a turn in this thread', async () => {
    const gameRow = await db.chatMessages.where('threadId').equals(GAME_THREAD).first();
    const raw = await executeChatHistoryTool('read_chat_turn', { turnId: gameRow!.id }, GAME_THREAD, db);
    expect(raw).toContain('oracle main1 có bảng gì');
    expect(JSON.parse(raw)).toMatchObject({ turnId: gameRow!.id });
  });
});

describe('history tools are advertised once', () => {
  it('buildToolPayload does not append the history tools a second time', () => {
    const base = {
      effectiveAnalysisMode: true,
      dynamicMcpTools: [],
      standaloneCapability: false,
      globalSshConfigReady: false,
      hasRemoteTarget: false,
      oracleConfigReady: false,
    };
    const drawer = buildToolPayload({ ...base, shell: 'drawer' });
    const game = buildToolPayload({ ...base, shell: 'game' });
    for (const payload of [drawer, game]) {
      const names = payload.map((tool) => tool.function.name);
      expect(names).toContain('search_chat_history');
      expect(names).toContain('read_chat_turn');
      expect(new Set(names).size).toBe(names.length);
    }
  });
});
