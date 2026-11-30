/**
 * R2-B1 prelude serialization: while turn 1's `prepare` is parked, turn 2 must not have run any
 * of its own heavy steps. The serialization is the REGISTRY's (one slot per conversation); this
 * test drives the real registry so it proves the adapter's prelude actually lives inside that
 * slot — if a heavy step ever drifted out of `prepare`, this would catch it.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { TaskPlannerDatabase } from '../../src/db';
import { createOrGetThread } from '../../src/db/repositories/chatRepo';
import { buildTurn, type AdapterInput } from '../../src/components/ai/runtime/turnAdapter';
import { acquireSharedRegistry } from '../../src/components/ai/runtime/conversationRuntimeRegistry';
import * as nineRouterTokenService from '../../src/services/ai/nineRouterTokenService';
import * as conventionService from '../../src/services/conventionService';
import * as graphitiRules from '../../src/services/ai/graphitiRules';
import * as mcpClient from '../../src/services/ai/mcpClient';
import * as contextCompaction from '../../src/services/ai/contextCompaction';
import * as chatRepo from '../../src/db/repositories/chatRepo';

const CR_ID = '22222222-2222-4222-8222-222222222222';
let db: TaskPlannerDatabase;
let threadId: string;

function input(clientTurnId: string): AdapterInput {
  return {
    db,
    threadId,
    scopeKey: `cr:${CR_ID}`,
    text: 'Xin chào',
    clientTurnId,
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
  };
}

describe('turnAdapter prelude serialization (R2-B1)', () => {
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
    db = new TaskPlannerDatabase(`adapter-prelude-${Date.now()}-${Math.random()}`);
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

  it('parks turn 2 at its own P1 until turn 1 finishes compaction', async () => {
    const registry = acquireSharedRegistry(db);
    const key = `conversation:${threadId}`;
    const historySpy = vi.spyOn(chatRepo, 'getMessagesByThreadId');
    const discoverySpy = vi.spyOn(mcpClient, 'discoverGraphitiSqlMcpTools');

    let release!: () => void;
    const parked = new Promise<void>((resolve) => {
      release = resolve;
    });
    let calls = 0;
    vi.spyOn(contextCompaction, 'compactThreadContext').mockImplementation((async () => {
      calls += 1;
      if (calls === 1) await parked;
    }) as never);

    // A run loop that never resolves keeps each turn running so the second one stays queued
    // behind the first instead of settling and freeing the slot.
    const never = new Promise<never>(() => {});
    const deps = { db, runLoop: (() => never) as never } as never;

    const turn1 = await buildTurn(input('client-1'));
    const turn2 = await buildTurn(input('client-2'));

    const first = registry.submit(key, turn1.prepare, { viewId: 'view-1', createDeps: () => deps });
    await new Promise<void>((resolve) => setTimeout(resolve, 20));
    expect(calls).toBe(1);
    const historyAfterPark = historySpy.mock.calls.length;
    const discoveryAfterPark = discoverySpy.mock.calls.length;

    const second = registry.submit(key, turn2.prepare, { viewId: 'view-1', createDeps: () => deps });
    await new Promise<void>((resolve) => setTimeout(resolve, 20));

    // Turn 2 is queued: none of its heavy steps have run while turn 1 holds the slot.
    expect(historySpy.mock.calls.length).toBe(historyAfterPark);
    expect(discoverySpy.mock.calls.length).toBe(discoveryAfterPark);

    release();
    await new Promise<void>((resolve) => setTimeout(resolve, 30));
    // Turn 1's prelude completed and turn 2's began — compactions never overlapped.
    expect(calls).toBe(2);

    // Settle both turns so teardown is clean.
    registry.abort(key, 'user-stop');
    await Promise.allSettled([first, second]);
  });
});
