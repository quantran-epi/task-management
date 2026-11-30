/**
 * Game roster wiring (Task D): the roster tool is advertised exactly when there is a roster, and
 * its answer comes from the per-turn snapshot rather than the team ledger.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { TaskPlannerDatabase } from '../../src/db';
import { createOrGetThread } from '../../src/db/repositories/chatRepo';
import { buildTurn } from '../../src/components/ai/runtime/turnAdapter';
import * as nineRouterTokenService from '../../src/services/ai/nineRouterTokenService';
import * as mcpClient from '../../src/services/ai/mcpClient';
import type { GameRosterEntry } from '../../src/components/ai/runtime/gameRoster';
import type { AiToolDefinition } from '../../src/services/ai/aiTools';

const TEAM_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

let db: TaskPlannerDatabase;
let threadId: string;

const ROSTER: GameRosterEntry[] = [
  { id: 'emp-1', name: 'Lan', role: 'dev', state: 'idle', queue: 0, isLead: true },
  { id: 'emp-2', name: 'Minh', role: 'qa', state: 'working', queue: 2 },
];

function gameInput(roster: GameRosterEntry[]) {
  return {
    db,
    threadId,
    scopeKey: `game:${TEAM_ID}`,
    text: 'Chia việc giúp tôi',
    clientTurnId: `client-${Math.random()}`,
    signal: new AbortController().signal,
    hostViewId: 'game-modal',
    hostContext: {
      shell: 'game' as const,
      teamId: TEAM_ID,
      channel: 'broadcast',
      recipients: roster.map((agent) => ({ id: agent.id, name: agent.name, role: agent.role })),
      roster,
      lastUserText: 'Chia việc giúp tôi',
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
  db = new TaskPlannerDatabase(`game-roster-${Date.now()}-${Math.random()}`);
  await db.open();
  threadId = (await createOrGetThread({ scopeType: 'game', entityId: TEAM_ID }, db)).id;
});

afterEach(async () => {
  vi.restoreAllMocks();
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  db.close();
});

describe('game roster tool payload', () => {
  it('advertises office_roster once when a roster exists', async () => {
    const request = await (await buildTurn(gameInput(ROSTER))).prepare({ isCancelled: () => false });
    const names = (request.tools as AiToolDefinition[]).map((tool) => tool.function.name);
    expect(names.filter((name) => name === 'office_roster')).toHaveLength(1);
    expect(new Set(names).size).toBe(names.length);
  });

  it('advertises no roster tool for an empty roster', async () => {
    const request = await (await buildTurn(gameInput([]))).prepare({ isCancelled: () => false });
    expect((request.tools as AiToolDefinition[]).map((tool) => tool.function.name)).not.toContain('office_roster');
  });

  it('tells the model the roster state in the prompt, without the team ledger', async () => {
    const request = await (await buildTurn(gameInput(ROSTER))).prepare({ isCancelled: () => false });
    const prompt = request.systemMessages.map((message) => message.content).join('\n');
    expect(prompt).toContain('"leader":"emp-1"');
    expect(prompt).toContain('"queue":2');
    expect(prompt).not.toContain('ledger:');
  });

  it('carries the deep DB tool set alongside the roster tool', async () => {
    const request = await (await buildTurn(gameInput(ROSTER))).prepare({ isCancelled: () => false });
    const names = (request.tools as AiToolDefinition[]).map((tool) => tool.function.name);
    // Oracle is only advertised when a connector is configured; the DB tools are never gated.
    expect(names).toEqual(expect.arrayContaining(['query_tasks', 'get_item_details']));
    expect(names.length).toBeGreaterThan(30);
  });
});
