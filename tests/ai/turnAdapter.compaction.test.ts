/**
 * Task C: compaction is engine-owned (DESIGN Rev 8c §4).
 *
 * Before the adapter, the drawer ran `compactThreadContext` inline in its own prelude. Now P3
 * does it inside the slot for every thread-backed shell, so these cases pin the three things
 * that can silently break: no summarize on a short thread, exactly one boundary when it fires,
 * and the current turn's own row never entering — or being eaten by — the history.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { TaskPlannerDatabase } from '../../src/db';
import {
  createOrGetThread,
  getMessagesByThreadId,
  saveMessage,
} from '../../src/db/repositories/chatRepo';
import { buildTurn, type AdapterInput } from '../../src/components/ai/runtime/turnAdapter';
import { TurnAbortedError } from '../../src/components/ai/runtime/conversationRuntimeRegistry';
import * as nineRouterTokenService from '../../src/services/ai/nineRouterTokenService';
import * as conventionService from '../../src/services/conventionService';
import * as graphitiRules from '../../src/services/ai/graphitiRules';
import * as mcpClient from '../../src/services/ai/mcpClient';
import * as nineRouterClient from '../../src/services/ai/nineRouterClient';
import { COMPACTION_SYSTEM_PROMPT } from '../../src/services/ai/contextCompaction';

/** `completeJson` is shared with intent routing; only compaction carries its own system prompt. */
const isCompactionCall = (call: unknown[]): boolean => {
  const options = call[0] as { messages?: Array<{ role: string; content: string }> } | undefined;
  return options?.messages?.[0]?.content === COMPACTION_SYSTEM_PROMPT;
};
const compactionCalls = (spy: { mock: { calls: unknown[][] } }) =>
  spy.mock.calls.filter(isCompactionCall);

const CR_ID = '22222222-2222-4222-8222-222222222222';
const CURRENT_TEXT = 'Tin hiện tại của lượt này';
let db: TaskPlannerDatabase;
let threadId: string;

function input(overrides: Partial<AdapterInput> = {}): AdapterInput {
  return {
    db,
    threadId,
    scopeKey: `cr:${CR_ID}`,
    text: CURRENT_TEXT,
    clientTurnId: 'client-1',
    signal: new AbortController().signal,
    hostViewId: 'view-1',
    hostContext: {
      shell: 'drawer',
      scope: { type: 'cr', id: CR_ID, title: 'CR' },
      clock: { todayStr: '2026-01-15', weekday: 'thứ năm', time: '09:30' },
      referencedFilesBlock: '',
      resolveSystemInstruction: async () => '',
      resolveConventions: async () => '',
      resolveGraphitiSkillSegment: async () => '',
      resolveMentionedContexts: async () => [],
      isStandaloneChat: false,
      isCrScope: true,
      currentRemoteTarget: null,
      attachedPaths: null,
      tabConfigMcpEnabled: false,
    },
    ui: { resolveModel: () => 'gpt-4o', createDeps: () => ({ db }) as never },
    ...overrides,
  };
}

/**
 * Seed `count` complete user/assistant pairs, oldest first.
 *
 * Written with explicit, strictly increasing `createdAt` values: `saveMessage` stamps the
 * current millisecond, and `getMessagesByThreadId` breaks same-millisecond ties by id, so a
 * fast seed could otherwise place the compaction boundary in the middle of the transcript.
 */
async function seedTurns(count: number): Promise<void> {
  const base = Date.parse('2026-01-10T00:00:00.000Z');
  for (let i = 0; i < count; i++) {
    for (const [offset, role, content] of [
      [0, 'user', `câu hỏi ${i}`],
      [1, 'assistant', `trả lời ${i}`],
    ] as const) {
      const createdAt = new Date(base + (i * 2 + offset) * 1000).toISOString();
      await db.chatMessages.add({
        id: `seed-${i}-${role}`,
        threadId,
        role,
        content,
        createdAt,
      } as never);
    }
  }
}

describe('turnAdapter compaction (Task C)', () => {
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
    db = new TaskPlannerDatabase(`adapter-compaction-${Date.now()}-${Math.random()}`);
    await db.open();
    await db.changeRequests.add({
      id: CR_ID,
      code: 'CR-1',
      name: 'CR',
      status: 'Open',
      type: 'ENHANCEMENT',
      targets: [],
    } as never);
    threadId = (await createOrGetThread({ scopeType: 'cr', entityId: CR_ID }, db)).id;
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    db.close();
  });

  it('does not summarize an empty thread, does not throw, and sends no history', async () => {
    const complete = vi.spyOn(nineRouterClient, 'completeJson');
    const request = await buildTurn(input()).then((turn) =>
      turn.prepare({ isCancelled: () => false })
    );
    // Intent routing shares `completeJson`; only a compaction call is a summarize.
    expect(compactionCalls(complete)).toHaveLength(0);
    expect(request.history).toEqual([]);
    const boundaries = (await db.chatMessages.where('threadId').equals(threadId).toArray()).filter(
      (msg) => msg.isContextBoundary
    );
    expect(boundaries).toHaveLength(0);
  });

  it('writes exactly one boundary on a long thread and hides the summarized turns', async () => {
    await seedTurns(10); // 20 messages: past the 16-message trigger
    vi.spyOn(nineRouterClient, 'completeJson').mockResolvedValue('TÓM-TẮT' as never);

    const request = await buildTurn(input()).then((turn) =>
      turn.prepare({ isCancelled: () => false })
    );

    const rows = await getMessagesByThreadId(threadId, db);
    const boundaries = rows.filter((msg) => msg.isContextBoundary);
    expect(boundaries).toHaveLength(1);
    expect(boundaries[0]!.content).toContain('TÓM-TẮT');
    // The boundary is appended AFTER the summarized turns, so the very next turn sees an empty
    // dialogue segment — that is the point of pruning, not a bug.
    expect(request.history).toEqual([]);
    // One summarize call for this thread, not one per message and not zero.
    expect(compactionCalls(vi.mocked(nineRouterClient.completeJson))).toHaveLength(1);
    expect(boundaries[0]!.id).toBe(rows[rows.length - 1]!.id);

    // A turn that happens after the boundary sees exactly the newer pairs.
    // The boundary this test just created is stamped with "now", so the newer pair must sit
    // strictly after it — a fixed past date would sort BEHIND the boundary and vanish.
    const newBase = Date.now() + 60_000;
    await db.chatMessages.add({
      id: 'new-user',
      threadId,
      role: 'user',
      content: 'câu hỏi mới',
      createdAt: new Date(newBase).toISOString(),
    } as never);
    await db.chatMessages.add({
      id: 'new-assistant',
      threadId,
      role: 'assistant',
      content: 'trả lời mới',
      createdAt: new Date(newBase + 1000).toISOString(),
    } as never);
    const next = await buildTurn(
      input({ clientTurnId: 'client-2', text: 'lượt kế' })
    ).then((turn) => turn.prepare({ isCancelled: () => false }));
    // The configured window survives all the way to the request the loop reads (C-LOW-2).
    expect(next.contextWindowTokens).toBe(64000);
    expect(next.history.map((turn) => turn.content)).toEqual(['câu hỏi mới', 'trả lời mới']);
    // The short segment is below the trigger, so no second boundary appears.
    const after = await getMessagesByThreadId(threadId, db);
    expect(after.filter((msg) => msg.isContextBoundary)).toHaveLength(1);
  });

  it('keeps the current turn row out of history without pruning it', async () => {
    await seedTurns(10);
    vi.spyOn(nineRouterClient, 'completeJson').mockResolvedValue('TÓM-TẮT' as never);
    // The drawer writes the eager user row BEFORE the slot opens; the adapter learns its id
    // through the resolver and must exclude it from history while leaving the row in place.
    const currentRow = await saveMessage(
      { threadId, role: 'user', content: CURRENT_TEXT },
      db
    );

    const request = await buildTurn(
      input({ resolveRetryUserMessageId: async () => currentRow.id })
    ).then((turn) => turn.prepare({ isCancelled: () => false }));

    expect(request.retryUserMessageId).toBe(currentRow.id);
    expect(request.persistUserMessage).toBe(false);
    expect(request.history.some((turn) => turn.content === CURRENT_TEXT)).toBe(false);

    const stillThere = await db.chatMessages.get(currentRow.id);
    expect(stillThere?.content).toBe(CURRENT_TEXT);
  });

  it('surfaces TurnAbortedError when Stop lands during compaction', async () => {
    await seedTurns(10);
    const controller = new AbortController();
    vi.spyOn(nineRouterClient, 'completeJson').mockImplementation((async () => {
      controller.abort();
      return 'TÓM-TẮT';
    }) as never);

    const turn = await buildTurn(input({ signal: controller.signal }));
    await expect(
      turn.prepare({ isCancelled: () => controller.signal.aborted })
    ).rejects.toBeInstanceOf(TurnAbortedError);
  });
});
