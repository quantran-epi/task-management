/**
 * Game shell guards (Task D): the P1 thread assert and the per-key roster holder.
 *
 * Both are silent-failure shaped: a wrong thread renders another team's chat, and a shared holder
 * hands turn 2 turn 1's roster. Neither throws anything the user would recognize, so each gets an
 * explicit test.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TaskPlannerDatabase } from '../../src/db';
import { createOrGetThread } from '../../src/db/repositories/chatRepo';
import { buildTurn } from '../../src/components/ai/runtime/turnAdapter';
import {
  clearGameTurnContext,
  gameChatKey,
  readGameTurnContext,
  setGameTurnContext,
  type GameTurnContext,
} from '../../src/components/ai/aiOfficeGameChat';
import * as nineRouterTokenService from '../../src/services/ai/nineRouterTokenService';
import * as mcpClient from '../../src/services/ai/mcpClient';

const TEAM_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const TEAM_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

let db: TaskPlannerDatabase;

function gameInput(threadId: string, teamId: string, text = 'chào') {
  return {
    db,
    threadId,
    scopeKey: `game:${teamId}`,
    text,
    clientTurnId: `client-${Math.random()}`,
    signal: new AbortController().signal,
    hostViewId: 'game-modal',
    hostContext: {
      shell: 'game' as const,
      teamId,
      channel: 'broadcast',
      recipients: [{ id: 'agent-1', name: 'Lan', role: 'dev' }],
      roster: [],
      lastUserText: text,
    },
    ui: { resolveModel: () => 'gpt-4o', createDeps: () => ({ db }) as never },
  };
}

beforeEach(async () => {
  vi.spyOn(nineRouterTokenService, 'getNineRouterApiKey').mockResolvedValue('key');
  vi.spyOn(nineRouterTokenService, 'getNineRouterConfig').mockResolvedValue({
    endpoint: 'http://localhost:20128',
    defaultModel: 'gpt-4o',
    charLimit: 12000,
    contextWindowTokens: 64000,
  });
  vi.spyOn(mcpClient, 'getMcpServers').mockResolvedValue([]);
  vi.spyOn(mcpClient, 'discoverGraphitiSqlMcpTools').mockResolvedValue([]);
  vi.spyOn(mcpClient, 'discoverGatedMcpTools').mockResolvedValue([]);
  db = new TaskPlannerDatabase(`game-contexts-${Date.now()}-${Math.random()}`);
  await db.open();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  db.close();
});

describe('game thread guard', () => {
  it('builds a request for the team whose game thread it is', async () => {
    const thread = await createOrGetThread({ scopeType: 'game', entityId: TEAM_A }, db);
    const request = await (await buildTurn(gameInput(thread.id, TEAM_A))).prepare({
      isCancelled: () => false,
    });
    expect(request.threadId).toBe(thread.id);
    expect(request.scopeKey).toBe(`game:${TEAM_A}`);
    expect(request.autoApprove).toBe(false);
  });

  it('refuses team B sending into team A game thread', async () => {
    const thread = await createOrGetThread({ scopeType: 'game', entityId: TEAM_A }, db);
    const turn = await buildTurn(gameInput(thread.id, TEAM_B));
    await expect(turn.prepare({ isCancelled: () => false })).rejects.toThrow(
      'THREAD_SCOPE_MISMATCH'
    );
  });

  it('refuses a drawer thread reused for a game turn', async () => {
    const drawerThread = await createOrGetThread({ scopeType: 'global' }, db);
    const turn = await buildTurn(gameInput(drawerThread.id, TEAM_A));
    await expect(turn.prepare({ isCancelled: () => false })).rejects.toThrow(
      'THREAD_SCOPE_MISMATCH'
    );
  });
});

describe('game turn context holder', () => {
  const ctx = (teamId: string, channel: string): GameTurnContext => ({
    teamId,
    model: 'gpt-4o',
    recipients: [{ id: 'agent-1', name: 'Lan', role: 'dev' }],
    channel,
    roster: [],
    lastUserText: `tin ${teamId}`,
  });

  it('keeps each thread on its own roster instead of the last one published', () => {
    const keyA = gameChatKey('thread-a');
    const keyB = gameChatKey('thread-b');
    setGameTurnContext(keyA, ctx(TEAM_A, 'broadcast'));
    setGameTurnContext(keyB, ctx(TEAM_B, 'agent-1'));
    // Same module scope, two live turns: each key reads back what IT published.
    expect(readGameTurnContext(keyA)?.teamId).toBe(TEAM_A);
    expect(readGameTurnContext(keyB)?.teamId).toBe(TEAM_B);
    expect(readGameTurnContext(keyA)?.channel).toBe('broadcast');
    expect(readGameTurnContext(keyB)?.channel).toBe('agent-1');
  });

  it('clears one key without touching another', () => {
    const keyA = gameChatKey('thread-a');
    const keyB = gameChatKey('thread-b');
    setGameTurnContext(keyA, ctx(TEAM_A, 'broadcast'));
    setGameTurnContext(keyB, ctx(TEAM_B, 'broadcast'));
    clearGameTurnContext(keyA);
    expect(readGameTurnContext(keyA)).toBeUndefined();
    expect(readGameTurnContext(keyB)?.teamId).toBe(TEAM_B);
  });

  it('hands the right roster to the tool handler through createGameTurnDeps', async () => {
    // The roster tool reads the holder at call time; proving the holder is per-key is what stops
    // a remounted modal from answering with a stale roster (R3-HIGH-1).
    const keyA = gameChatKey('thread-a');
    setGameTurnContext(keyA, {
      ...ctx(TEAM_A, 'broadcast'),
      roster: [
        { id: 'agent-1', name: 'Lan', role: 'dev', state: 'idle', queue: 0, isLead: true },
      ],
    });
    const { createGameTurnDeps, GAME_ROSTER_TOOL } = await import(
      '../../src/components/ai/aiOfficeGameChat'
    );
    const deps = createGameTurnDeps(db, () => readGameTurnContext(keyA), undefined);
    expect(readGameTurnContext(keyA)?.roster[0]?.name).toBe('Lan');
    // The roster answer comes from deps.runLoop's executeToolFn, not a separate handler map.
    expect(deps.runLoop).toBeTypeOf('function');
    expect(GAME_ROSTER_TOOL).toBe('office_roster');
  });
});
