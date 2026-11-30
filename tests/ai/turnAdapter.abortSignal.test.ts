/**
 * Only P3 (compaction) receives the host abort signal. This file pins that: aborting the signal
 * mid-compaction must surface `aborted === true` to the compaction call, and Stop during P6 tool
 * discovery must NOT be asserted as "discovery cancelled" — that is the documented ceiling
 * (mcpClient discovery has no signal); the turn bails at the next checkpoint instead.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { TaskPlannerDatabase } from '../../src/db';
import { createOrGetThread } from '../../src/db/repositories/chatRepo';
import { buildTurn, type AdapterInput } from '../../src/components/ai/runtime/turnAdapter';
import { TurnAbortedError } from '../../src/components/ai/runtime/conversationRuntimeRegistry';
import * as nineRouterTokenService from '../../src/services/ai/nineRouterTokenService';
import * as conventionService from '../../src/services/conventionService';
import * as graphitiRules from '../../src/services/ai/graphitiRules';
import * as mcpClient from '../../src/services/ai/mcpClient';
import * as contextCompaction from '../../src/services/ai/contextCompaction';

const CR_ID = '22222222-2222-4222-8222-222222222222';
let db: TaskPlannerDatabase;
let threadId: string;

function input(signal: AbortSignal): AdapterInput {
  return {
    db,
    threadId,
    scopeKey: `cr:${CR_ID}`,
    text: 'Xin chào',
    clientTurnId: 'client-1',
    signal,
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

describe('turnAdapter abort signal scope (P3 only)', () => {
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
    db = new TaskPlannerDatabase(`adapter-abort-${Date.now()}-${Math.random()}`);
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

  it('passes the host signal to compaction and lets the abort reach completeJson', async () => {
    const controller = new AbortController();
    let seenSignal: AbortSignal | undefined;
    vi.spyOn(contextCompaction, 'compactThreadContext').mockImplementation((async (opts: {
      signal?: AbortSignal;
    }) => {
      seenSignal = opts.signal;
      controller.abort();
    }) as never);

    const turn = await buildTurn(input(controller.signal));
    // The registry's slot flag is what aborts the prelude; Stop also aborts the host signal, so
    // the test ties the slot to the signal exactly as the drawer does.
    await expect(
      turn.prepare({ isCancelled: () => controller.signal.aborted })
    ).rejects.toBeInstanceOf(TurnAbortedError);
    expect(seenSignal).toBe(controller.signal);
    expect(seenSignal?.aborted).toBe(true);
  });

  it('does not hand the signal to tool discovery (documented ceiling)', async () => {
    const controller = new AbortController();
    const discovery = vi.mocked(mcpClient.discoverGraphitiSqlMcpTools);
    discovery.mockImplementation((async () => {
      // Stop lands mid-discovery; discovery must still settle on its own (no signal param).
      controller.abort();
      return [];
    }) as never);
    vi.spyOn(contextCompaction, 'compactThreadContext').mockResolvedValue(undefined as never);

    const turn = await buildTurn(input(controller.signal));
    await expect(
      turn.prepare({ isCancelled: () => controller.signal.aborted })
    ).rejects.toBeInstanceOf(TurnAbortedError);
    // Discovery ran to completion; the turn stopped at the P6 checkpoint, not inside discovery.
    expect(discovery).toHaveBeenCalledTimes(1);
    expect(discovery.mock.calls[0]).toHaveLength(1);
  });
});
