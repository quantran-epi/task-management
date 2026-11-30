/**
 * Adapter contract tests (Task A): identity fields, the shell boundary, and the one-deps rule.
 * Prompt bytes belong to `turnAdapter.golden.test.ts`; guards to `turnAdapter.guard.test.ts`.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { TaskPlannerDatabase } from '../../src/db';
import { createOrGetThread } from '../../src/db/repositories/chatRepo';
import { buildTurn, type AdapterInput } from '../../src/components/ai/runtime/turnAdapter';
import * as nineRouterTokenService from '../../src/services/ai/nineRouterTokenService';
import * as conventionService from '../../src/services/conventionService';
import * as graphitiRules from '../../src/services/ai/graphitiRules';
import * as mcpClient from '../../src/services/ai/mcpClient';
import { gamePrompt } from '../../src/components/ai/runtime/gamePrompt';
import {
  GAME_CAPABILITY_GOLDEN,
  GAME_PROMPT_GOLDEN,
  assertGamePromptGolden,
} from './__fixtures__/gamePrompt.golden';

let db: TaskPlannerDatabase;

function input(overrides: Partial<AdapterInput> = {}): AdapterInput {
  return {
    db,
    threadId: 'thread-1',
    scopeKey: 'global',
    text: 'Xin chào',
    clientTurnId: 'client-1',
    signal: new AbortController().signal,
    hostViewId: 'view-1',
    hostContext: {
      shell: 'drawer',
      scope: { type: 'global' },
      clock: { todayStr: '2026-01-15', weekday: 'thứ năm', time: '09:30' },
      referencedFilesBlock: '',
      resolveSystemInstruction: async () => '',
      resolveConventions: async () => '',
      resolveGraphitiSkillSegment: async () => '',
      resolveMentionedContexts: async () => [],
      isStandaloneChat: true,
      isCrScope: false,
      currentRemoteTarget: null,
      attachedPaths: null,
      tabConfigMcpEnabled: false,
    },
    ui: { resolveModel: () => 'gpt-4o', createDeps: () => ({ db }) as never },
    ...overrides,
  };
}

describe('turnAdapter contract', () => {
  beforeEach(async () => {
    vi.spyOn(conventionService, 'getGlobalConventions').mockResolvedValue('');
    vi.spyOn(conventionService, 'loadMultiRepoConventions').mockResolvedValue([]);
    vi.spyOn(graphitiRules, 'getGraphitiSkillSegment').mockResolvedValue('');
    vi.spyOn(mcpClient, 'getMcpServers').mockResolvedValue([]);
    vi.spyOn(mcpClient, 'discoverGraphitiSqlMcpTools').mockResolvedValue([]);
    vi.spyOn(mcpClient, 'discoverGatedMcpTools').mockResolvedValue([]);
    vi.spyOn(nineRouterTokenService, 'getNineRouterApiKey').mockResolvedValue('key');
    vi.spyOn(nineRouterTokenService, 'getNineRouterConfig').mockResolvedValue({
      endpoint: 'http://localhost:20128',
      defaultModel: 'gpt-4o',
      charLimit: 12000,
      contextWindowTokens: 64000,
    });
    db = new TaskPlannerDatabase(`adapter-contract-${Date.now()}-${Math.random()}`);
    await db.open();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    db.close();
  });

  it('carries text, threadId, clientTurnId and scopeKey onto the request verbatim', async () => {
    const thread = await createOrGetThread({ scopeType: 'global' }, db);
    const turn = await buildTurn(input({ threadId: thread.id, text: 'Tóm tắt giúp tôi' }));
    const request = await turn.prepare({ isCancelled: () => false });

    expect(request.threadId).toBe(thread.id);
    expect(request.text).toBe('Tóm tắt giúp tôi');
    expect(request.clientTurnId).toBe('client-1');
    expect(request.scopeKey).toBe('global');
    expect(request.autoApprove).toBe(false);
  });

  it('forwards config.contextWindowTokens so the loop keeps its compaction budget', async () => {
    const thread = await createOrGetThread({ scopeType: 'global' }, db);
    const turn = await buildTurn(input({ threadId: thread.id }));
    expect((await turn.prepare({ isCancelled: () => false })).contextWindowTokens).toBe(64000);
  });

  it('marks retried turns persistUserMessage:false so the engine reuses the row', async () => {
    const thread = await createOrGetThread({ scopeType: 'global' }, db);
    const turn = await buildTurn(
      input({ threadId: thread.id, retryUserMessageId: 'user-row-1' })
    );
    const request = await turn.prepare({ isCancelled: () => false });
    expect(request.retryUserMessageId).toBe('user-row-1');
    expect(request.persistUserMessage).toBe(false);
  });

  it('resolves the eager drawer row through resolveRetryUserMessageId when none is passed', async () => {
    const thread = await createOrGetThread({ scopeType: 'global' }, db);
    const turn = await buildTurn(
      input({ threadId: thread.id, resolveRetryUserMessageId: async () => 'eager-row-1' })
    );
    expect((await turn.prepare({ isCancelled: () => false })).retryUserMessageId).toBe(
      'eager-row-1'
    );
  });

  it('accepts a game shell and dispatches to the game prelude (Task D)', async () => {
    // Task A rejected this shell; Task D routes it. The game needs its own thread because P1's
    // guard requires `scopeType:'game'` + `scopeKey:'game:<teamId>'`.
    const teamId = '33333333-3333-4333-8333-333333333333';
    const now = new Date().toISOString();
    await db.chatThreads.add({
      id: 'game-thread-1',
      scopeKey: `game:${teamId}`,
      scopeType: 'game',
      entityId: teamId,
      createdAt: now,
      updatedAt: now,
    });
    const turn = await buildTurn(
      input({
        threadId: 'game-thread-1',
        scopeKey: `game:${teamId}`,
        text: 'Chào cả phòng',
        hostContext: {
          shell: 'game',
          teamId,
          channel: 'broadcast',
          recipients: [{ id: 'a1', name: 'Lan', role: 'dev' }],
          roster: [],
          lastUserText: 'Chào cả phòng',
        },
      })
    );
    const request = await turn.prepare({ isCancelled: () => false });
    expect(request.threadId).toBe('game-thread-1');
    expect(request.text).toBe('Chào cả phòng');
    // Game turns always park mutations on the host approval card.
    expect(request.mutationPolicy).toBe('approve');
    expect(request.autoApprove).toBe(false);
    // Its own prompt shape, not the drawer's.
    expect(request.systemMessages.length).toBeGreaterThan(1);
    expect(request.systemMessages[0]?.content).toContain('Văn phòng AI');
  });

  it('keeps the game prompt byte-identical to 4e0d5558 for broadcast and directed', () => {
    // Both combos, compared to the captured fixture.
    assertGamePromptGolden();
    expect(GAME_PROMPT_GOLDEN.sourceCommit).toBe('4e0d5558');
    // And the pure composer is what the adapter publishes: no extra block, no reordering.
    const broadcast = gamePrompt({
      capability: GAME_CAPABILITY_GOLDEN,
      channel: 'broadcast',
      recipients: GAME_PROMPT_GOLDEN.roster.map((agent) => ({
        id: agent.id,
        name: agent.name,
        role: agent.role,
      })),
      roster: GAME_PROMPT_GOLDEN.roster,
    });
    expect(broadcast).toEqual(GAME_PROMPT_GOLDEN.broadcast);
  });

  it('rejects a missing thread id and a missing client turn id synchronously', async () => {
    await expect(buildTurn(input({ threadId: '' }))).rejects.toThrow(
      'ADAPTER_INPUT_MISSING_THREAD_ID'
    );
    await expect(buildTurn(input({ clientTurnId: '' }))).rejects.toThrow(
      'ADAPTER_INPUT_MISSING_CLIENT_TURN_ID'
    );
  });
});
