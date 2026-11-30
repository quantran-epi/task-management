/**
 * Guard tests (Task A): P1 thread/scope assertions, the missing-key refusal, and the cancel
 * checkpoint after EVERY heavy step. The cancel-matrix case is the R2-B1 invariant — a Stop
 * landing between steps must abort the prelude, never proceed to the next DB read or LLM call.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { TaskPlannerDatabase } from '../../src/db';
import { createOrGetThread, createChatTabThread } from '../../src/db/repositories/chatRepo';
import {
  buildTurn,
  MissingApiKeyError,
  type AdapterInput,
  type DrawerHostContext,
} from '../../src/components/ai/runtime/turnAdapter';
import { TurnAbortedError } from '../../src/components/ai/runtime/conversationRuntimeRegistry';
import * as nineRouterTokenService from '../../src/services/ai/nineRouterTokenService';
import * as conventionService from '../../src/services/conventionService';
import * as graphitiRules from '../../src/services/ai/graphitiRules';
import * as mcpClient from '../../src/services/ai/mcpClient';
import * as contextCompaction from '../../src/services/ai/contextCompaction';

const TASK_ID = '11111111-1111-4111-8111-111111111111';
const CR_ID = '22222222-2222-4222-8222-222222222222';

let db: TaskPlannerDatabase;

function input(overrides: Partial<AdapterInput> = {}): AdapterInput {
  return {
    db,
    threadId: 'thread-1',
    scopeKey: 'cr:22222222-2222-4222-8222-222222222222',
    text: 'Xin chào',
    clientTurnId: 'client-1',
    signal: new AbortController().signal,
    hostViewId: 'view-1',
    hostContext: {
      shell: 'drawer',
      scope: { type: 'cr', id: CR_ID, title: 'Golden CR' } as DrawerHostContext['scope'],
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

describe('turnAdapter guards', () => {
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
    });
    vi.spyOn(contextCompaction, 'compactThreadContext').mockResolvedValue(undefined as never);

    db = new TaskPlannerDatabase(`adapter-guard-${Date.now()}-${Math.random()}`);
    await db.open();
    await db.tasks.add({ id: TASK_ID, name: 'T', status: 'In Progress', progress: 0 } as never);
    await db.changeRequests.add({
      id: CR_ID,
      code: 'CR-1',
      name: 'CR',
      status: 'Open',
      type: 'ENHANCEMENT',
      targets: [],
    } as never);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    db.close();
  });

  it('throws THREAD_MISSING when the thread row does not exist', async () => {
    const turn = await buildTurn(input({ threadId: 'missing-thread' }));
    await expect(turn.prepare({ isCancelled: () => false })).rejects.toThrow(
      'THREAD_MISSING: missing-thread'
    );
  });

  it('accepts the real per-tab CR thread key (cr:<id>:chat:<uuid>)', async () => {
    const thread = await createChatTabThread(CR_ID, 'Tab', db);
    const turn = await buildTurn(input({ threadId: thread.id }));
    await expect(turn.prepare({ isCancelled: () => false })).resolves.toBeTruthy();
  });

  it('rejects a thread from another scope', async () => {
    const other = await createOrGetThread({ scopeType: 'task', entityId: TASK_ID }, db);
    const turn = await buildTurn(input({ threadId: other.id }));
    await expect(turn.prepare({ isCancelled: () => false })).rejects.toThrow(
      /^THREAD_SCOPE_MISMATCH:/
    );
  });

  it('does not confuse cr:ab with cr:abc', async () => {
    await db.chatThreads.add({
      id: 'thread-abc',
      scopeKey: 'cr:abc',
      scopeType: 'cr',
      entityId: 'abc',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    } as never);
    const turn = await buildTurn(
      input({
        threadId: 'thread-abc',
        scopeKey: 'cr:ab',
        hostContext: { ...(input().hostContext as DrawerHostContext), scope: { type: 'cr', id: 'ab' } } as DrawerHostContext,
      })
    );
    await expect(turn.prepare({ isCancelled: () => false })).rejects.toThrow(
      /^THREAD_SCOPE_MISMATCH:/
    );
  });

  it('refuses the turn with MISSING_API_KEY when no key is stored', async () => {
    vi.mocked(nineRouterTokenService.getNineRouterApiKey).mockResolvedValue('');
    const thread = await createOrGetThread({ scopeType: 'cr', entityId: CR_ID }, db);
    const turn = await buildTurn(input({ threadId: thread.id }));
    await expect(turn.prepare({ isCancelled: () => false })).rejects.toBeInstanceOf(
      MissingApiKeyError
    );
  });

  it('aborts at the first checkpoint after P1 when the slot is cancelled mid-thread-read', async () => {
    const thread = await createOrGetThread({ scopeType: 'cr', entityId: CR_ID }, db);
    let cancelled = false;
    const turn = await buildTurn(input({ threadId: thread.id }));
    // Cancel as soon as P1's DB read settles: the next checkpoint must throw, before P2's
    // config read is allowed to run.
    const preparePromise = turn.prepare({
      isCancelled: () => cancelled,
    });
    cancelled = true;
    await expect(preparePromise).rejects.toBeInstanceOf(TurnAbortedError);
  });

  it("aborts when the slot is cancelled during a P2' resolver", async () => {
    const thread = await createOrGetThread({ scopeType: 'cr', entityId: CR_ID }, db);
    let cancelled = false;
    const turn = await buildTurn(
      input({
        threadId: thread.id,
        hostContext: {
          ...(input().hostContext as DrawerHostContext),
          // Stop lands while the resolver is awaiting. The resolver itself still RESOLVES ''
          // (the shell swallows failures); the abort must come from the adapter's next checkpoint,
          // proving the checkpoint is not inside — and therefore not swallowed by — the resolver.
          resolveConventions: async () => {
            cancelled = true;
            return '';
          },
        } as DrawerHostContext,
      })
    );
    await expect(turn.prepare({ isCancelled: () => cancelled })).rejects.toBeInstanceOf(
      TurnAbortedError
    );
  });

  it('aborts before the LLM compaction call when Stop lands after config', async () => {
    const thread = await createOrGetThread({ scopeType: 'cr', entityId: CR_ID }, db);
    const turn = await buildTurn(input({ threadId: thread.id }));
    let checks = 0;
    await expect(
      turn.prepare({
        // P1 → checkpoint 1, P2 → checkpoint 2: cancel on the second check, i.e. before P2'
        // and before compaction is ever reached.
        isCancelled: () => {
          checks += 1;
          return checks > 1;
        },
      })
    ).rejects.toBeInstanceOf(TurnAbortedError);
    expect(contextCompaction.compactThreadContext).not.toHaveBeenCalled();
  });
});
