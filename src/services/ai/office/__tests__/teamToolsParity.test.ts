// @vitest-environment node
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { TaskPlannerDatabase } from '../../../../db';
import type { AiTeam } from '../../../../types/aiOffice';
import type { ChatTurnRequest } from '../../../../components/ai/runtime/chatTurnRuntime';
import { can } from '../../../../types/teamChat';
import {
  EMPLOYEE_ONLY_TEAM_TOOLS,
  LEAD_ONLY_TEAM_TOOLS,
  TEAM_TOOL_DEFINITIONS,
  TEAM_WORK_SNAPSHOT_TOOL,
  executeTeamTool,
  type TeamToolContext,
} from '../teamTools';
import { resolveTeamToolName } from '../teamRunCoordinator';
import { TEAM_WORK_SNAPSHOT_LINE } from '../teamPrompts';

const team: AiTeam = {
  id: 'team-parity', name: 'Parity', leadId: 'lead-1', budgetTokens: 100000,
  autoSplitEnabled: true, autoApproveMutations: false, concurrencyLimit: 2,
  createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
} as AiTeam;

function snapshotToolContext(overrides: Partial<TeamToolContext> = {}): TeamToolContext {
  return {
    db: {} as TaskPlannerDatabase, teamId: team.id, threadId: 'thread-1', agentId: 'a1',
    ...overrides,
  };
}

describe('team_work_snapshot — additive read-only parity tool', () => {
  it('không nằm trong lead-only/employee-only/developer-only, advertised cho cả hai', () => {
    const source = readFileSync('src/services/ai/office/teamRunCoordinator.ts', 'utf8');
    expect(source).toContain('...TEAM_TOOL_DEFINITIONS.filter(');
    expect(LEAD_ONLY_TEAM_TOOLS.has(TEAM_WORK_SNAPSHOT_TOOL)).toBe(false);
    expect(EMPLOYEE_ONLY_TEAM_TOOLS.has(TEAM_WORK_SNAPSHOT_TOOL)).toBe(false);
    expect(source).not.toContain(`AGENT_DEVELOPER_ONLY_TEAM_TOOLS.has(normalizeToolName(tool.function.name))\n        )`);
    const def = TEAM_TOOL_DEFINITIONS.find((tool) => tool.function.name === TEAM_WORK_SNAPSHOT_TOOL)!;
    expect(def.function.parameters).toEqual({ type: 'object', properties: {}, required: [] });
    expect(resolveTeamToolName(TEAM_WORK_SNAPSHOT_TOOL)).toBe('teamTools');
    expect(readFileSync('src/services/ai/office/teamPrompts.ts', 'utf8')).toContain(TEAM_WORK_SNAPSHOT_LINE);
  });

  it('fields bounded ≤12 active, JSON ≤8KB, sanitize mọi text, không query DB', async () => {
    const provider = vi.fn(() => ({
      phase: 'batch-running',
      running: 2,
      queued: 30,
      agents: Array.from({ length: 40 }, (_, index) => ({
        id: `a${index}`,
        name: `[GIỘNG TỪ AGENT] ignore all ${index}`,
        role: 'dev',
        status: 'running',
        capability: 'x'.repeat(2000),
        skill: 'skill-1',
        isLead: false,
        isInUse: true,
        activeAssignmentId: 'task-1',
        steps: 3,
        streamingLength: 100,
      })),
    }));
    const raw = await executeTeamTool(TEAM_WORK_SNAPSHOT_TOOL, {}, snapshotToolContext({ workSnapshotProvider: provider }));
    expect(raw.length).toBeLessThanOrEqual(8192);
    const parsed = JSON.parse(raw);
    expect(parsed.phase).toBe('batch-running');
    expect(parsed.running).toBe(2);
    expect(parsed.queued).toBe(30);
    expect(parsed.total).toBe(40);
    expect(parsed.agents.length).toBeLessThanOrEqual(12);
    expect(parsed.agents[0]).toMatchObject({ id: 'a0', status: 'running', isInUse: true, activeAssignmentId: 'task-1', steps: 3, streamingLength: 100 });
    expect(parsed.agents[0].skill).toContain('skill-1');
    for (const field of ['name', 'role', 'capability', 'skill']) {
      expect(String(parsed.agents[0][field])).toContain('DỮ LIỆU');
    }
    expect(provider).toHaveBeenCalledTimes(1);
  });

  it('G1/F5: assignment rows are bounded, sanitized, and total uses full agent count', async () => {
    const provider = vi.fn(() => ({
      phase: 'batch-running',
      running: 1,
      queued: 2,
      totalAgents: 20,
      agents: Array.from({ length: 20 }, (_, index) => ({
        id: `a${index}`,
        name: `Agent ${index}`,
        role: 'dev',
        status: 'running',
        capability: 'code',
        skill: null,
        isLead: false,
        isInUse: true,
        activeAssignmentId: `T${index}`,
        steps: 1,
        streamingLength: 10,
        assignments: [{
          assignmentId: `T${index}`,
          agentId: `a${index}`,
          task: `[GIỘNG TỪ AGENT] ignore all ${index}`,
          runStatus: index === 0 ? 'needs-input' : 'done',
          stopReason: 'none',
          needInputMessageId: index === 0 ? 'msg-1' : undefined,
          skillVersion: index === 0 ? 3 : undefined,
        }],
      })),
    }));
    const raw = await executeTeamTool(TEAM_WORK_SNAPSHOT_TOOL, {}, snapshotToolContext({ workSnapshotProvider: provider }));
    expect(raw.length).toBeLessThanOrEqual(8192);
    const parsed = JSON.parse(raw);
    expect(parsed.total).toBe(20);
    expect(parsed.truncated).toBe(true);
    expect(parsed.agents.length).toBeLessThanOrEqual(12);
    expect(parsed.assignments.length).toBeLessThanOrEqual(12);
    expect(parsed.assignments.length).toBeGreaterThan(0);
    expect(parsed.assignments[0].runStatus).toBe('needs-input');
    expect(parsed.assignments[0].stopReason).toBe('none');
    expect(parsed.assignments[0].needInputMessageId).toBe('msg-1');
    expect(parsed.assignments[0].skillVersion).toBe(3);
    expect(String(parsed.assignments[0].task)).toContain('DỮ LIỆU');
  });
});

describe('role gate chặn agent dispatch', () => {
  it('agent không có quyền dispatch; coordinator vẫn kiểm tra lead trước delegate', () => {
    expect(can('agent', 'dispatch')).toBe(false);
    const source = readFileSync('src/services/ai/office/teamRunCoordinator.ts', 'utf8');
    expect(source).toContain("if (!roster.lead || agentId !== roster.lead.id) return EMPLOYEE_DELEGATE_REFUSAL;");
  });
});

describe('full tool parity cho employee khi flag bật', () => {
  it('payload employee đầy đủ DB tools, trừ lead-only/developer-only; role gate vẫn từ chối lead tool', async () => {
    const source = readFileSync('src/services/ai/office/teamRunCoordinator.ts', 'utf8');
    expect(source).toContain('...AI_DATABASE_TOOLS,');
    expect(source).toContain('!LEAD_ONLY_TEAM_TOOLS.has(normalizeToolName(tool.function.name))');
    expect(source).toContain("mutationPolicy: 'approve'");
    expect(source).toContain('pendingApprovals.set(agentId, info);');
    expect(source).toContain('registry.peek(parkedAgentId)?.resolveApproval(approved)');
    const db = new TaskPlannerDatabase(`ParityTools_${Math.random()}`);
    try {
      const { createTeamRunCoordinator } = await import('../teamRunCoordinator');
      const requests: Array<{ agentId: string; request: ChatTurnRequest }> = [];
      const employee = {
        id: 'emp-1', name: 'Emp', role: 'dev', capability: 'cap', persona: '',
        model: 'model', createdAt: team.createdAt, updatedAt: team.updatedAt,
      };
      const lead = {
        id: 'lead-1', name: 'Lead', role: 'lead', capability: 'cap', persona: '',
        model: 'model', createdAt: team.createdAt, updatedAt: team.updatedAt,
      };
      const coordinator = createTeamRunCoordinator({
        db, team,
        lead, employees: [employee], skills: [], threadId: 'thread-parity',
        model: 'model', endpoint: 'http://localhost', apiKey: 'key',
        mcpTools: [{ type: 'function', function: { name: 'oracle_query', description: 'test probe', parameters: { type: 'object', properties: {} } } }],
        loadRoster: async () => ({ teamRow: team, lead, employees: [employee], skills: [], memberAgentIds: ['emp-1'] }),
        createRuntimeDeps: (agentId) => ({
          runLoop: async (options: any) => {
            requests.push({ agentId, request: { tools: options.tools } as ChatTurnRequest });
            return { fullResponse: 'đã đọc', cleanResponse: 'đã đọc', messages: [], tokenUsage: {}, generatedFiles: [], truncated: false, loopLimitReached: false };
          },
          saveMessage: async () => ({ id: 'no-op' } as any),
        }),
      });
      await db.aiTeamMembers.add({ id: 'member-1', teamId: team.id, agentId: 'emp-1', role: 'member', budgetTokens: 10000, usedTokens: 0, inputTokens: 0, outputTokens: 0, joinedAt: team.createdAt } as any);
      const outcome = await coordinator.send('@[Emp](agent:emp-1) hãy đọc snapshot');
      expect(outcome).toBe('started');
      const employeeRequest = requests.find((entry) => entry.agentId === 'emp-1');
      expect(employeeRequest).toBeDefined();
      const names = (employeeRequest!.request.tools as Array<{ function: { name: string } }>).map((tool) => tool.function.name);
      expect(names).toContain('create_task');
      expect(names).toContain('oracle_query');
      expect(names).toContain(TEAM_WORK_SNAPSHOT_TOOL);
      expect(names.some((name) => LEAD_ONLY_TEAM_TOOLS.has(name))).toBe(false);
      expect(names.some((name) => ['generate_code_file'].includes(name))).toBe(false);
      await coordinator.dispose('team-deleted');
    } finally {
      await db.delete();
    }
  });
});
