/**
 * Task A tier of the roster split (Rev 7): the extra-tool ALLOWLIST only. The game-context tier
 * (office_roster reading `gameTurnContexts`, pre-dispatch dispatch) lives in
 * `turnAdapter.rosterGame.test.ts` at Task D, when the game thread and the map exist.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { TaskPlannerDatabase } from '../../src/db';
import { createOrGetThread } from '../../src/db/repositories/chatRepo';
import {
  ADAPTER_EXTRA_TOOL_HANDLERS,
  ExtraToolNotAllowlistedError,
  buildTurn,
  type AdapterInput,
} from '../../src/components/ai/runtime/turnAdapter';
import * as nineRouterTokenService from '../../src/services/ai/nineRouterTokenService';
import * as conventionService from '../../src/services/conventionService';
import * as graphitiRules from '../../src/services/ai/graphitiRules';
import * as mcpClient from '../../src/services/ai/mcpClient';

let db: TaskPlannerDatabase;
let threadId: string;

function input(overrides: Partial<AdapterInput> = {}): AdapterInput {
  return {
    db,
    threadId: (threadId as string | undefined) ?? 'x',
    scopeKey: 'cr:22222222-2222-4222-8222-222222222222',
    text: 'Xin chào',
    clientTurnId: 'client-1',
    signal: new AbortController().signal,
    hostViewId: 'view-1',
    hostContext: {
      shell: 'drawer',
      scope: { type: 'cr', id: '22222222-2222-4222-8222-222222222222', title: 'CR' },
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

describe('turnAdapter roster allowlist (Task A tier)', () => {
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
    db = new TaskPlannerDatabase(`adapter-roster-${Date.now()}-${Math.random()}`);
    await db.open();
    await db.changeRequests.add({
      id: '22222222-2222-4222-8222-222222222222',
      code: 'CR-1',
      name: 'CR',
      status: 'Open',
      type: 'ENHANCEMENT',
      targets: [],
    } as never);
    threadId = (
      await createOrGetThread(
        { scopeType: 'cr', entityId: '22222222-2222-4222-8222-222222222222' },
        db
      )
    ).id;
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    db.close();
  });

  it('declares office_roster as the only extra handler today', () => {
    expect(Object.keys(ADAPTER_EXTRA_TOOL_HANDLERS)).toEqual(['office_roster']);
  });

  it('refuses an unlisted extra tool handler before any DB work', async () => {
    await expect(
      buildTurn(
        input({
          extraToolHandlers: { delete_everything: async () => 'nope' },
        })
      )
    ).rejects.toBeInstanceOf(ExtraToolNotAllowlistedError);
  });

  it('names the offending handler so the failure is diagnosable', async () => {
    await expect(
      buildTurn(input({ extraToolHandlers: { mystery_tool: async () => '' } }))
    ).rejects.toThrow('EXTRA_TOOL_NOT_ALLOWLISTED: mystery_tool');
  });

  it('refuses an allowlisted handler that advertises no matching tool (B-M1)', async () => {
    // A handler with no tool card is unreachable, and the key-set check must not be skipped just
    // because `extraTools` is empty — gating the check on the tool list was the hole.
    await expect(
      buildTurn(input({ extraToolHandlers: { office_roster: async () => '[]' } }))
    ).rejects.toThrow('KEY_SET_MISMATCH');
  });

  it('accepts the allowlisted handler when its tool is advertised too', async () => {
    const turn = await buildTurn(
      input({
        extraTools: [
          {
            type: 'function',
            function: {
              name: 'office_roster',
              description: 'roster',
              parameters: { type: 'object', properties: {} },
            },
          },
        ],
        extraToolHandlers: { office_roster: async () => '[]' },
      })
    );
    await expect(turn.prepare({ isCancelled: () => false })).resolves.toBeTruthy();
  });
});
