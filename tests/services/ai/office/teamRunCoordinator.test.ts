// @vitest-environment node
import { readFileSync } from 'node:fs';
import Dexie from 'dexie';
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { TaskPlannerDatabase } from '../../../../src/db/index';
import {
  abortAllAssignmentControllers,
  createTeamRunCoordinator,
  DEFAULT_SETTLE_POLL_DEADLINE_MS,
  EMPLOYEE_AMEND_REFUSAL,
  resolveTeamToolName,
  STOPPED_REPORT_COPY,
  type TeamRunCoordinator,
  type TurnRoster,
} from '../../../../src/services/ai/office/teamRunCoordinator';
import { AGENT_DEVELOPER_ONLY_TEAM_TOOLS, EMPLOYEE_ONLY_TEAM_TOOLS, TEAM_TOOL_DEFINITIONS } from '../../../../src/services/ai/office/teamTools';
import { makeTeamRunSnapshot } from '../../../helpers/teamRunSnapshot';
import {
  createEmployee,
  createLead,
  createSkill,
  deleteEmployee,
} from '../../../../src/db/repositories/aiOfficeRepo';
import {
  isAgentInUse,
  isSkillInUse,
  reset,
} from '../../../../src/services/ai/office/liveUseRegistry';
import { addTeamMember, createTeam, getTeam, updateTeam } from '../../../../src/db/repositories/aiTeamRepo';
import { getCursor } from '../../../../src/services/ai/office/teamEventLog';
import { USER_PARTICIPANT_ID } from '../../../../src/types/teamChat';
import {
  ensureTeamThread,
  listInterruptedAssignments,
  saveTeamMessage,
} from '../../../../src/db/repositories/teamTranscriptRepo';
import { getMessagesByThreadId } from '../../../../src/db/repositories/chatRepo';
import {
  createAssignment,
  openBatch,
} from '../../../../src/db/repositories/aiTeamRunRepo';
import {
  createSkillVersion,
  decideSkillVersion,
} from '../../../../src/db/repositories/aiSkillVersionRepo';
import { aiTurnManager } from '../../../../src/services/ai/aiTurnManager';
import { EMPLOYEE_READ_ONLY_ALLOWLIST } from '../../../../src/services/ai/chatTurnTools';
import { payloadHasMutationTool } from '../../../../src/services/ai/chatTurnTools';
import { isMutationTool, normalizeToolName } from '../../../../src/services/ai/aiTools';
import type { AiEmployee, AiLead, AiSkill, AiTeam } from '../../../../src/types/aiOffice';
import type { AiOrchestratorLoopOptions } from '../../../../src/services/ai/aiOrchestratorLoop';
import type { AiToolDefinition } from '../../../../src/services/ai/aiTools';
import type { ChatTurnRuntimeDeps } from '../../../../src/components/ai/runtime/chatTurnRuntime';
import { SANITIZED_TURN_ERROR } from '../../../../src/components/ai/runtime/chatTurnRuntime';
import {
  resetTokenEstimatorForTests,
  setEncoderLoaderForTests,
} from '../../../../src/services/ai/office/tokenEstimate';
import {
  dispatchBudgetWarning,
  resetAllBudgetWarnings,
} from '../../../../src/services/ai/office/budgetWarning';
import { saveOracleConnectionProfiles } from '../../../../src/services/ai/oracleSqlclService';

/**
 * Phase 38 D-06/T-38-20: the OS notification channel is the only observable for a warning.
 * The payloads are captured so a test can count per level and assert the body carries
 * numbers and names only.
 */
const notificationPayloads: Array<{ title: string; body?: string; tag?: string }> = [];
const sendDesktopNotification = vi.fn(
  async (payload: { title: string; body?: string; tag?: string }) => {
    notificationPayloads.push(payload);
    return true;
  }
);

/**
 * Phase 41 D-05/D-06: the tool context is built inside the coordinator and handed straight to
 * `executeTeamTool`, so the only way to observe it is at that seam. The wrapper delegates, so
 * every behaviour is unchanged — it just records which ctx each call received.
 */
const teamToolContexts = vi.hoisted(
  () =>
    [] as Array<{
      agentId: string;
      role?: 'lead' | 'employee' | undefined;
      folderId?: string | undefined;
      repoHints?: string[] | undefined;
    }>
);

vi.mock('../../../../src/services/ai/office/teamTools', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('../../../../src/services/ai/office/teamTools')>();
  return {
    ...actual,
    executeTeamTool: async (
      name: Parameters<typeof actual.executeTeamTool>[0],
      args: Parameters<typeof actual.executeTeamTool>[1],
      ctx: Parameters<typeof actual.executeTeamTool>[2]
    ) => {
      teamToolContexts.push({
        agentId: ctx.agentId,
        role: ctx.role,
        folderId: ctx.folderId,
        repoHints: ctx.repoHints,
      });
      return actual.executeTeamTool(name, args, ctx);
    },
  };
});
/**
 * Quick 261117-ss8: observation-only capture of the additive telemetry seam. The real module is
 * preserved (so parse/build remain exercised); only `emitToolTelemetry` is wrapped to record
 * calls. Every existing abort/timeout/retry path is untouched by the wrapper.
 */
const telemetryEmits = vi.hoisted(
  () => [] as Array<Record<string, unknown>>
);
vi.mock('../../../../src/services/ai/office/teamRunTelemetry', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('../../../../src/services/ai/office/teamRunTelemetry')>();
  return {
    ...actual,
    emitToolTelemetry: (event: Record<string, unknown>) => {
      telemetryEmits.push(event);
      return actual.emitToolTelemetry(
        event as unknown as Parameters<typeof actual.emitToolTelemetry>[0]
      );
    },
  };
});

vi.mock('../../../../src/utils/desktopNotification', () => ({
  sendDesktopNotification: (payload: { title: string; body?: string; tag?: string }) =>
    sendDesktopNotification(payload),
  isNotificationPermissionGranted: async () => true,
  requestNotificationPermission: async () => true,
  isTauriEnvironment: () => false,
}));

/**
 * UAT-41 test 14: the user's row must already be on disk when MCP discovery starts. The probe
 * is armed by one test and stays false everywhere else, so the wrapper is a pure pass-through
 * for every other test in this file.
 */
const mcpProbe = vi.hoisted(() => ({
  active: false,
  threadId: '',
  userRowsSeen: [] as string[],
  /** UAT-41 follow-up: make discovery hang so the turn's bound is what ends the wait. */
  hang: false,
}));

// 261125-hn9: the dedicated segment service fetches verified rules; keep the existing harness
// offline by returning no segment unless a test explicitly opts in.
vi.mock('../../../../src/services/ai/graphitiRules', () => ({
  getGraphitiSkillSegment: async () => '',
}));

vi.mock('../../../../src/services/ai/mcpClient', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../../src/services/ai/mcpClient')>();
  return {
    ...actual,
    discoverGraphitiSqlMcpTools: async (
      db: Parameters<typeof actual.discoverGraphitiSqlMcpTools>[0]
    ) => {
      if (mcpProbe.active && db) {
        const rows = await db.chatMessages.where('threadId').equals(mcpProbe.threadId).toArray();
        for (const row of rows) {
          if (row.role === 'user') mcpProbe.userRowsSeen.push(String(row.content));
        }
      }
      if (mcpProbe.hang) return new Promise<never>(() => {});
      return actual.discoverGraphitiSqlMcpTools(db);
    },
    discoverAllMcpTools: async (db: Parameters<typeof actual.discoverAllMcpTools>[0]) => {
      if (mcpProbe.active && db) {
        const rows = await db.chatMessages.where('threadId').equals(mcpProbe.threadId).toArray();
        for (const row of rows) {
          if (row.role === 'user') mcpProbe.userRowsSeen.push(String(row.content));
        }
      }
      // A never-settling discovery: the turn must still answer within its own bound.
      if (mcpProbe.hang) return new Promise<never>(() => {});
      return actual.discoverAllMcpTools(db);
    },
  };
});

/** UAT-41 test 7: `docsProbe.fail` forces the backfill to reject so the degrade is reachable. */
const docsProbe = vi.hoisted(() => ({ fail: false }));

vi.mock('../../../../src/db/repositories/teamDocsRepo', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('../../../../src/db/repositories/teamDocsRepo')>();
  return {
    ...actual,
    ensureTeamDocsReady: async (
      teamId: Parameters<typeof actual.ensureTeamDocsReady>[0],
      db: Parameters<typeof actual.ensureTeamDocsReady>[1]
    ) => {
      if (docsProbe.fail) throw new Error('boom');
      return actual.ensureTeamDocsReady(teamId, db);
    },
  };
});

type LoopScript = (options: AiOrchestratorLoopOptions) => Promise<unknown>;

const loopResult = (fullResponse: string) => ({
  fullResponse,
  cleanResponse: fullResponse,
  messages: [],
  tokenUsage: {},
  generatedFiles: [],
  truncated: false,
  loopLimitReached: false,
});

const LEAD_MODEL = 'lead-model';
const EMP_A_MODEL = 'emp-a-model';
const EMP_B_MODEL = 'emp-b-model';
const EMP_C_MODEL = 'emp-c-model';
const EMP_D_MODEL = 'emp-d-model';
const EMP_E_MODEL = 'emp-e-model';

const sleep = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));

/** TS narrows a `let` assigned inside a callback to its initial value; a holder avoids that. */
function deferred(): { promise: Promise<void>; release: () => void } {
  const box: { release: () => void } = { release: () => {} };
  const promise = new Promise<void>((resolve) => {
    box.release = resolve;
  });
  return { promise, release: () => box.release() };
}

async function waitFor(predicate: () => boolean, timeoutMs = 20000): Promise<void> {
  const startedAt = Date.now();
  while (!predicate()) {
    if (Date.now() - startedAt > timeoutMs) throw new Error('waitFor timeout');
    await sleep(5);
  }
}

/**
 * D-24: the lead runs TWICE per batch — the dispatch turn, then a synthesis turn opened by
 * `onBatchSettled`. A script that delegates must answer on the synthesis turn instead of
 * opening a second batch, or it would re-dispatch the whole roster.
 */
const SYNTHESIS_MARKER = 'Tổng hợp lại kết quả của lô';

const isSynthesisTurn = (options: AiOrchestratorLoopOptions): boolean =>
  String(options.messages.at(-1)?.content).includes(SYNTHESIS_MARKER);

/** The whole batch is over — synthesis included — once the phase is back to `ready`. */
const waitForReady = (coordinator: TeamRunCoordinator, timeoutMs = 20000): Promise<void> =>
  waitFor(() => coordinator.getState().phase === 'ready', timeoutMs);

interface HarnessOptions {
  scripts: Record<string, LoopScript>;
  teamPatch?: Partial<
    Pick<
      AiTeam,
      | 'autoSplitEnabled'
      | 'autoApproveMutations'
      | 'budgetTokens'
      | 'concurrencyLimit'
      | 'sshFsToolsEnabled'
      | 'oracleToolsEnabled'
    >
  >;
  /** D-03 seam: when true, the coordinator reads its roster from `harness.roster` per turn. */
  useSeam?: boolean;
  /** Extra roster members beyond A/B/C (each gets a distinct model `emp-<d|e>-model`). */
  extraEmployees?: number;
  /**
   * D-24: the lead runs twice per batch. This script runs on the SYNTHESIS turn instead of
   * `scripts[LEAD_MODEL]`, so a delegating lead script cannot open a second batch. Tests that
   * assert synthesis-prompt content pass their own.
   */
  synthesisScript?: LoopScript;
  /** Add a stable Agent Developer to the roster for capability/payload tests. */
  developer?: boolean;
  /** WR-05 test seam: shorten the bounded settle poll so a stuck row is reachable. */
  settlePollDeadlineMs?: number;
  /** UAT-41 follow-up seam: shorten the MCP discovery bound so a hang is reachable fast. */
  mcpDiscoveryTimeoutMs?: number;
  /** Phase 43 D-04: the provider window the coordinator forwards into every turn request. */
  contextWindowTokens?: number;
}

interface Harness {
  db: TaskPlannerDatabase;
  team: AiTeam;
  lead: AiLead;
  employees: AiEmployee[];
  skill: AiSkill;
  threadId: string;
  coordinator: TeamRunCoordinator;
  /** Mutable per-turn roster when `useSeam` is on; a test edits it between sends. */
  roster: TurnRoster;
}

async function createHarness(options: HarnessOptions): Promise<Harness> {
  const db = new TaskPlannerDatabase('TestTeamRunCoordinator_' + Math.random().toString(36).slice(2));
  await db.open();

  const skill = await createSkill(
    { name: 'Phân tích thanh toán', description: 'Quy trình đối soát', body: '# Quy trình\nBước 1.' },
    db
  );
  const lead = await createLead(
    { name: 'Minh', role: 'Trưởng nhóm', capability: 'Điều phối', persona: 'Bạn là Minh.', model: LEAD_MODEL },
    db
  );
  const employeeA = await createEmployee(
    {
      name: 'An',
      role: 'Chuyên viên',
      capability: 'Phân tích',
      persona: 'Bạn là An.',
      model: EMP_A_MODEL,
      skillId: skill.id,
    },
    db
  );
  const employeeB = await createEmployee(
    { name: 'Bình', role: 'Chuyên viên', capability: 'Kiểm thử', persona: 'Bạn là Bình.', model: EMP_B_MODEL },
    db
  );
  const employeeC = await createEmployee(
    { name: 'Chi', role: 'Chuyên viên', capability: 'Tài liệu', persona: 'Bạn là Chi.', model: EMP_C_MODEL },
    db
  );
  const employees = [employeeA, employeeB, employeeC];
  if (options.developer === true) {
    employees.push(
      await createEmployee(
        {
          name: 'Agent Developer',
          role: 'Chuyên viên',
          capability: 'Code',
          persona: 'Bạn là Agent Developer.',
          model: EMP_D_MODEL,
        },
        db
      )
    );
  }
  // Task 1 of 37-04 needs a batch larger than the limit; the extra members keep the three
  // canonical employees untouched so no existing test changes shape.
  const extraNames = ['Dũng', 'Em'];
  const extraModels = [EMP_D_MODEL, EMP_E_MODEL];
  for (let index = 0; index < (options.extraEmployees ?? 0); index += 1) {
    employees.push(
      await createEmployee(
        {
          name: extraNames[index] ?? `Phụ ${index}`,
          role: 'Chuyên viên',
          capability: 'Hỗ trợ',
          persona: `Bạn là ${extraNames[index] ?? `Phụ ${index}`}.`,
          model: extraModels[index] ?? `emp-extra-${index}-model`,
        },
        db
      )
    );
  }

  const team = await createTeam(
    {
      name: 'Nhóm Thanh Toán',
      leadId: lead.id,
      budgetTokens: options.teamPatch?.budgetTokens ?? 3000,
      ...(options.teamPatch?.autoSplitEnabled !== undefined
        ? { autoSplitEnabled: options.teamPatch.autoSplitEnabled }
        : {}),
      ...(options.teamPatch?.autoApproveMutations !== undefined
        ? { autoApproveMutations: options.teamPatch.autoApproveMutations }
        : {}),
      ...(options.teamPatch?.concurrencyLimit !== undefined
        ? { concurrencyLimit: options.teamPatch.concurrencyLimit }
        : {}),
      ...(options.teamPatch?.sshFsToolsEnabled !== undefined
        ? { sshFsToolsEnabled: options.teamPatch.sshFsToolsEnabled }
        : {}),
      ...(options.teamPatch?.oracleToolsEnabled !== undefined
        ? { oracleToolsEnabled: options.teamPatch.oracleToolsEnabled }
        : {}),
      employeeIds: employees.map((row) => row.id),
    },
    db
  );
  const threadId = (await ensureTeamThread(team.id, db)).id;


  const createRuntimeDeps = (agentId: string): Partial<ChatTurnRuntimeDeps> => ({
    runLoop: ((loopOptions: AiOrchestratorLoopOptions) => {
      // D-24: the synthesis turn is a separate lead turn. Default it to a canned answer so a
      // delegating lead script cannot dispatch a second batch; tests that assert the
      // synthesis prompt pass `synthesisScript`.
      const script = isSynthesisTurn(loopOptions)
        ? options.synthesisScript ?? (async () => loopResult('Đã tổng hợp.'))
        : options.scripts[loopOptions.model];
      if (!script) throw new Error(`No script for model ${loopOptions.model} (agent ${agentId})`);
      return script(loopOptions);
    }) as unknown as ChatTurnRuntimeDeps['runLoop'],
  });

  const roster: TurnRoster = {
    teamRow: team,
    lead,
    employees,
    skills: [skill],
    memberAgentIds: employees.map((row) => row.id),
  };

  const coordinator = createTeamRunCoordinator({
    db,
    team,
    lead,
    employees,
    skills: [skill],
    threadId,
    model: LEAD_MODEL,
    endpoint: 'https://example.invalid/v1',
    apiKey: 'sk-test',
    createRuntimeDeps,
    ...(options.settlePollDeadlineMs !== undefined
      ? { settlePollDeadlineMs: options.settlePollDeadlineMs }
      : {}),
    ...(options.mcpDiscoveryTimeoutMs !== undefined
      ? { mcpDiscoveryTimeoutMs: options.mcpDiscoveryTimeoutMs }
      : {}),
    ...(options.contextWindowTokens !== undefined
      ? { contextWindowTokens: options.contextWindowTokens }
      : {}),
    // A fresh snapshot object per turn, so a later mutation of `roster` cannot reach a turn.
    ...(options.useSeam
      ? {
          loadRoster: async (): Promise<TurnRoster> => ({
            ...roster,
            employees: [...roster.employees],
            skills: [...roster.skills],
            memberAgentIds: [...roster.memberAgentIds],
          }),
        }
      : {}),
  });

  return { db, team, lead, employees, skill, threadId, coordinator, roster };
}

describe('teamRunCoordinator (AIO-TEAM-01..04, D-01..D-08, D-12..D-14, D-22)', () => {
  let harness: Harness | null = null;

  afterEach(async () => {
    aiTurnManager.abortAll();
    for (const turn of aiTurnManager.getAllTurns()) aiTurnManager.finishTurn(turn.id);
    resetTokenEstimatorForTests();
    resetAllBudgetWarnings();
    notificationPayloads.length = 0;
    teamToolContexts.length = 0;
    sendDesktopNotification.mockClear();
    if (harness) await harness.db.delete();
    harness = null;
  });

  describe('Task 1 — state machine, routing, payloads, turn registration', () => {
    it('routes a bare message to the lead and moves the phase to lead-thinking', async () => {
      const leadTurn = deferred();
      harness = await createHarness({
        scripts: {
          [LEAD_MODEL]: async () => {
            await leadTurn.promise;
            return loopResult('Xong.');
          },
        },
      });
      const { coordinator, lead } = harness;

      void coordinator.send('Xin chào');
      await waitFor(() => coordinator.getState().phase === 'lead-thinking');

      const state = coordinator.getState();
      expect(state.agents.find((row) => row.agentId === lead.id)?.status).toBe('running');
      leadTurn.release();
      await waitFor(() => coordinator.getState().agents.every((row) => row.status === 'done'));
    });

    it('routes a mention to that employee and does not start the lead', async () => {
      const started: string[] = [];
      harness = await createHarness({
        scripts: {
          [LEAD_MODEL]: async () => {
            started.push('lead');
            return loopResult('lead');
          },
          [EMP_A_MODEL]: async () => {
            started.push('emp-a');
            return loopResult('báo cáo');
          },
        },
      });
      const { coordinator, employees } = harness;

      await coordinator.send('@[An](agent:' + employees[0]!.id + ') kiểm tra giúp');

      expect(started).toEqual(['emp-a']);
      const state = coordinator.getState();
      expect(state.agents.find((row) => row.agentId === employees[0]!.id)?.status).toBe('done');
      expect(state.agents.find((row) => row.agentId === harness!.lead.id)).toBeUndefined();
    });

    it('falls back to the lead when the mention names an id outside the roster', async () => {
      const started: string[] = [];
      harness = await createHarness({
        scripts: {
          [LEAD_MODEL]: async () => {
            started.push('lead');
            return loopResult('lead');
          },
        },
      });

      await harness.coordinator.send('@[Ghost](agent:00000000-0000-4000-8000-000000000000) chào');

      expect(started).toEqual(['lead']);
    });

    it('exposes the snapshot shape and notifies subscribers until unsubscribed', async () => {
      harness = await createHarness({
        scripts: { [LEAD_MODEL]: async () => loopResult('Xong.') },
      });
      const { coordinator } = harness;

      const initial = coordinator.getState();
      // 37.1 rework: `phase` is derived, and "not busy" is `ready` — `idle` was only ever
      // "never used yet", which no caller needs.
      expect(initial).toEqual(makeTeamRunSnapshot({ phase: 'ready' }));

      let calls = 0;
      const unsubscribe = coordinator.subscribe(() => {
        calls += 1;
      });
      await coordinator.send('Xin chào');
      expect(calls).toBeGreaterThan(0);

      const before = calls;
      unsubscribe();
      await coordinator.send('Lần nữa');
      expect(calls).toBe(before);
    });

    it('registers namespaced team and per-agent turn ids', async () => {
      const leadTurn = deferred();
      harness = await createHarness({
        scripts: {
          [LEAD_MODEL]: async () => {
            await leadTurn.promise;
            return loopResult('Xong.');
          },
        },
      });
      const { coordinator, team, lead } = harness;

      void coordinator.send('Xin chào');
      await waitFor(() => coordinator.getState().phase === 'lead-thinking');

      expect(aiTurnManager.getTurn(`team:${team.id}`)).toBeDefined();
      expect(aiTurnManager.getTurn(`team:${team.id}:agent:${lead.id}`)).toBeDefined();
      expect(`team:${team.id}`).not.toBe(team.id);
      leadTurn.release();
      await waitFor(() => coordinator.getState().agents.every((row) => row.status === 'done'));
    });

    it('composes the lead payload from LEAD_TOOL_ALLOWLIST plus every non-employee-only team tool', async () => {
      let captured: any[] = [];
      harness = await createHarness({
        scripts: {
          [LEAD_MODEL]: async (options) => {
            captured = options.tools ?? [];
            return loopResult('Xong.');
          },
        },
      });

      await harness.coordinator.send('Xin chào');

      const names = captured.map((tool) => normalizeToolName(tool.function.name));
      // Phase 41 D-06/T-41-33: `write_doc` is employee-only; phase 48-01: `code_edit` is
      // developer-only. Neither may appear in the lead payload. This loop pins both filters.
      for (const definition of TEAM_TOOL_DEFINITIONS.filter(
        (t) =>
          !EMPLOYEE_ONLY_TEAM_TOOLS.has(normalizeToolName(t.function.name)) &&
          !AGENT_DEVELOPER_ONLY_TEAM_TOOLS.has(normalizeToolName(t.function.name))
      )) {
        expect(names).toContain(normalizeToolName(definition.function.name));
      }
      expect(names).toContain('delegate_batch');
      expect(captured.length).toBeGreaterThan(0);
    });

    it('composes the employee payload with full DB tools under approve policy and no delegate_batch', async () => {
      let captured: any[] = [];
      harness = await createHarness({
        scripts: {
          [EMP_A_MODEL]: async (options) => {
            captured = options.tools ?? [];
            return loopResult('báo cáo');
          },
        },
      });
      const { coordinator, employees } = harness;

      await coordinator.send('@[An](agent:' + employees[0]!.id + ') kiểm tra giúp');

      const names = captured.map((tool) => normalizeToolName(tool.function.name));
      // T6S/T6U: employees get the full DB payload; the mutation gate is the control plane,
      // not tool withholding. Lead-only tools stay filtered by handler and payload.
      expect(names).not.toContain('delegate_batch');
      expect(payloadHasMutationTool(captured)).toBe(true);
      expect(names).toContain('create_note');
      expect(names).toContain('search_team_history');
    });

    it('starts each agent with its own model (AIO-EMP-01)', async () => {
      const models: string[] = [];
      harness = await createHarness({
        scripts: {
          [LEAD_MODEL]: async (options) => {
            models.push(options.model);
            return loopResult('Xong.');
          },
          [EMP_B_MODEL]: async (options) => {
            models.push(options.model);
            return loopResult('báo cáo');
          },
        },
      });
      const { coordinator, employees } = harness;

      await coordinator.send('Xin chào');
      await coordinator.send('@[Bình](agent:' + employees[1]!.id + ') kiểm tra');

      expect(models).toEqual([LEAD_MODEL, EMP_B_MODEL]);
    });

    it('wires catalog repoHints from the original request into team tool contexts (W1 follow-up)', async () => {
      harness = await createHarness({
        scripts: {
          [LEAD_MODEL]: async (options) => {
            // No repo arg: the resolver must use only the ctx hint matched from the user text.
            await options.executeToolFn!(
              'git_read',
              { action: 'status' },
              harness!.db,
              options.signal
            );
            return loopResult('Xong.');
          },
        },
      });
      const now = new Date().toISOString();
      await harness.db.systems.add({
        id: 'sys-catalog-core',
        name: 'Hệ thống lõi',
        code: 'CORE',
        parentId: null,
        type: 'SERVICE',
        createdAt: now,
        updatedAt: now,
      });
      await harness.coordinator.send('Kiểm tra git của CORE giúp tôi');
      await waitForReady(harness.coordinator);

      const gitCtx = teamToolContexts.filter((entry) => entry.agentId === harness!.lead.id);
      expect(gitCtx.length).toBeGreaterThan(0);
      expect(gitCtx.at(-1)!.repoHints).toEqual(expect.arrayContaining(['CORE']));
    });

    it('keeps each concurrent turn\'s repoHints isolated per agent', async () => {
      // Regression for the review warning on 9fe20adf: `repoHints` used to be one shared
      // variable overwritten by whichever turn computed hints last. Two overlapping employee
      // turns (A mentions CORE, B mentions PAY) must each keep their OWN hint in every team-tool
      // context, even though B computes and runs its hints while A is parked.
      const now = new Date().toISOString();
      const aBlocked = deferred();
      let aReleased = false;
      let aStarted = false;
      harness = await createHarness({
        scripts: {
          [LEAD_MODEL]: async () => loopResult('lead'),
          [EMP_A_MODEL]: async (options) => {
            // Park A BEFORE its tool call: with the old shared `repoHints`, B's later computation
            // overwrote the variable, so A's git_read (issued after this gate) saw PAY, not CORE.
            aStarted = true;
            if (!aReleased) await aBlocked.promise;
            await options.executeToolFn!(
              'git_read',
              { action: 'status' },
              harness!.db,
              options.signal
            );
            return loopResult('A xong');
          },
          [EMP_B_MODEL]: async (options) => {
            await options.executeToolFn!(
              'git_read',
              { action: 'status' },
              harness!.db,
              options.signal
            );
            return loopResult('B xong');
          },
        },
      });
      await harness.db.systems.bulkAdd([
        {
          id: 'sys-catalog-core',
          name: 'Hệ thống lõi',
          code: 'CORE',
          parentId: null,
          type: 'SERVICE',
          createdAt: now,
          updatedAt: now,
        },
        {
          id: 'sys-catalog-pay',
          name: 'Thanh toán',
          code: 'PAY',
          parentId: null,
          type: 'SERVICE',
          createdAt: now,
          updatedAt: now,
        },
      ]);
      const { coordinator, employees } = harness;
      const aId = employees[0]!.id;
      const bId = employees[1]!.id;

      // Start A (parked inside git_read). Then run B to completion while A is still parked.
      const aSend = coordinator.send('@[An](agent:' + aId + ') kiểm tra CORE giúp');
      await waitFor(() => aStarted);
      await coordinator.send('@[Bình](agent:' + bId + ') kiểm tra PAY giúp');
      await waitFor(() =>
        teamToolContexts.some((entry) => entry.agentId === bId && entry.repoHints?.includes('PAY'))
      );

      // Release A only after B's turn has stored and read its own hint.
      aReleased = true;
      aBlocked.release();
      await aSend;
      await waitForReady(coordinator);

      const aCtx = teamToolContexts.filter((entry) => entry.agentId === aId);
      const bCtx = teamToolContexts.filter((entry) => entry.agentId === bId);
      expect(aCtx.length).toBeGreaterThan(0);
      expect(bCtx.length).toBeGreaterThan(0);
      // Each turn's contexts keep that turn's OWN hint. With the old shared `repoHints`, B's
      // later computation overwrote A's value and A's parked tool callback saw PAY instead of
      // CORE. A may also legitimately see PAY and B may see CORE via `recentTurns` (conversation
      // history is a valid hint source) — the regression is the MISSING own-hint, checked here.
      for (const entry of aCtx) {
        expect(entry.repoHints).toEqual(expect.arrayContaining(['CORE']));
      }
      for (const entry of bCtx) {
        expect(entry.repoHints).toEqual(expect.arrayContaining(['PAY']));
      }
      // Crucially, the two agents' snapshots differ: A was computed first and stayed isolated
      // across B's turn, so A's set is not equal to B's later overwritten value.
      expect(aCtx.at(-1)!.repoHints).not.toEqual(bCtx.at(-1)!.repoHints);
    });

    it('has no React import', () => {
      const source = readFileSync(
        new URL('../../../../src/services/ai/office/teamRunCoordinator.ts', import.meta.url),
        'utf8'
      );
      expect(source).not.toMatch(/from ['"]react['"]/);
    });

    it('threads the model call id through every team-tool dispatch path', () => {
      const source = readFileSync(
        new URL('../../../../src/services/ai/office/teamRunCoordinator.ts', import.meta.url),
        'utf8'
      );
      // 6th arg of executeToolFn is tc.id from the orchestrator loop; the wrapper must accept
      // it and pass it to BOTH toolContext (team tools) and dispatchAiToolCall (local tools).
      // toolContext also takes the per-turn repoHints slice before signal/loopCallId.
      expect(source).toMatch(/loopCallId\?: string\n    \): Promise<string>/);
      expect(source).toMatch(/toolContext\(agentId, repoHints, signal, loopCallId\)/);
      expect(source).toMatch(/\.\.\.\(loopCallId \? \{ callId: loopCallId \} : \{\}\)/);
    });
  });

  describe('Task 2 — delegate_batch interception, plan park, concurrent batch', () => {
    const assignmentsFor = (employees: AiEmployee[]) =>
      employees.map((row, index) => ({ agentId: row.id, task: `Việc ${index + 1}` }));

    it('parks on the plan card and only runs the batch after approval', async () => {
      let toolResult: string | null = null;
      let harnessRef: Harness | null = null;
      const scripts: Record<string, LoopScript> = {
        [LEAD_MODEL]: async (options) => {
          if (isSynthesisTurn(options)) return loopResult('Đã tổng hợp.');
          toolResult = await options.executeToolFn!(
            'delegate_batch',
            { assignments: assignmentsFor(harnessRef!.employees) },
            harnessRef!.db,
            options.signal
          );
          return loopResult('Đã giao việc.');
        },
        [EMP_A_MODEL]: async () => loopResult('A xong'),
        [EMP_B_MODEL]: async () => loopResult('B xong'),
        [EMP_C_MODEL]: async () => loopResult('C xong'),
      };
      harness = await createHarness({ scripts });
      harnessRef = harness;
      const { coordinator } = harness;

      const sent = coordinator.send('Làm báo cáo');
      await waitFor(() => coordinator.getState().phase === 'awaiting-plan');

      const pending = coordinator.getState().pendingPlan;
      expect(pending?.assignments).toHaveLength(3);
      expect(pending?.assignments[0]?.agentName).toBe('An');
      expect(toolResult).toBeNull();

      coordinator.resolvePlan(true);
      await sent;
      await waitForReady(coordinator);

      expect(coordinator.getState().pendingPlan).toBeNull();
      // D-24: the tool result is an ACK, not settled results.
      const ack = JSON.parse(toolResult as unknown as string);
      expect(ack).toMatchObject({ dispatched: 3, status: 'dispatched' });
      expect(ack.agents).toHaveLength(3);

      await waitForReady(coordinator);
      const rows = await harness.db.aiTeamAssignments.toArray();
      expect(rows.map((row) => row.runStatus)).toEqual(['done', 'done', 'done']);
    });

    it('starts nothing when the plan is rejected', async () => {
      let toolResult: string | null = null;
      let harnessRef: Harness | null = null;
      const employeeStarts: string[] = [];
      const scripts: Record<string, LoopScript> = {
        [LEAD_MODEL]: async (options) => {
          toolResult = await options.executeToolFn!(
            'delegate_batch',
            { assignments: assignmentsFor(harnessRef!.employees) },
            harnessRef!.db,
            options.signal
          );
          return loopResult('Đã huỷ.');
        },
        [EMP_A_MODEL]: async () => {
          employeeStarts.push('a');
          return loopResult('A');
        },
      };
      harness = await createHarness({ scripts });
      harnessRef = harness;
      const { coordinator } = harness;

      const sent = coordinator.send('Làm báo cáo');
      await waitFor(() => coordinator.getState().phase === 'awaiting-plan');
      coordinator.resolvePlan(false);
      await sent;
      await waitForReady(coordinator);

      expect(employeeStarts).toEqual([]);
      expect(JSON.parse(toolResult as unknown as string).cancelled).toBe(true);
      expect(coordinator.getState().phase).toBe('ready');
    });

    it('skips the plan and starts the batch when the bypass toggle is on', async () => {
      let toolResult: string | null = null;
      let harnessRef: Harness | null = null;
      const scripts: Record<string, LoopScript> = {
        [LEAD_MODEL]: async (options) => {
          toolResult = await options.executeToolFn!(
            'delegate_batch',
            { assignments: assignmentsFor(harnessRef!.employees) },
            harnessRef!.db,
            options.signal
          );
          return loopResult('Xong.');
        },
        [EMP_A_MODEL]: async () => loopResult('A'),
        [EMP_B_MODEL]: async () => loopResult('B'),
        [EMP_C_MODEL]: async () => loopResult('C'),
      };
      harness = await createHarness({ scripts, teamPatch: { autoSplitEnabled: true } });
      harnessRef = harness;

      await harness.coordinator.send('Làm báo cáo');
      await waitForReady(harness.coordinator);

      const ack = JSON.parse(toolResult as unknown as string);
      expect(ack).toMatchObject({ dispatched: 3, status: 'dispatched' });
      expect(ack.agents).toHaveLength(3);
      expect(harness.coordinator.getState().pendingPlan).toBeNull();
    });

    it('runs three employee turns concurrently and settles all of them', async () => {
      let toolResult: string | null = null;
      let harnessRef: Harness | null = null;
      let startedCount = 0;
      const barrier = deferred();
      const employeeScript: LoopScript = async () => {
        startedCount += 1;
        if (startedCount === 3) barrier.release();
        await barrier.promise;
        return loopResult('báo cáo');
      };
      const scripts: Record<string, LoopScript> = {
        [LEAD_MODEL]: async (options) => {
          toolResult = await options.executeToolFn!(
            'delegate_batch',
            { assignments: assignmentsFor(harnessRef!.employees) },
            harnessRef!.db,
            options.signal
          );
          return loopResult('Xong.');
        },
        [EMP_A_MODEL]: employeeScript,
        [EMP_B_MODEL]: employeeScript,
        [EMP_C_MODEL]: employeeScript,
      };
      harness = await createHarness({ scripts, teamPatch: { autoSplitEnabled: true } });
      harnessRef = harness;

      await harness.coordinator.send('Làm báo cáo');
      await waitForReady(harness.coordinator);
      await waitForReady(harness.coordinator);

      expect(startedCount).toBe(3);
      expect(JSON.parse(toolResult as unknown as string)).toMatchObject({ dispatched: 3 });
      const rows = await harness.db.aiTeamAssignments.toArray();
      expect(rows).toHaveLength(3);
      expect(rows.every((row) => row.runStatus === 'done')).toBe(true);
    });

    it('(AIO-BUDGET-01, D-01) keeps running a batch whose budget is already exhausted', async () => {
      let harnessRef: Harness | null = null;
      const phases: string[] = [];
      const scripts: Record<string, LoopScript> = {
        [LEAD_MODEL]: async (options) => {
          await options.executeToolFn!(
            'delegate_batch',
            { assignments: assignmentsFor(harnessRef!.employees) },
            harnessRef!.db,
            options.signal
          );
          return loopResult('Xong.');
        },
        [EMP_A_MODEL]: async (options) => {
          // Far past both the member share (750) and the group total (3 000).
          options.onUsage?.({ totalTokens: 5000 });
          await options.beforeToolRound?.(1, options.signal);
          return loopResult('A xong');
        },
        [EMP_B_MODEL]: async () => loopResult('B xong'),
        [EMP_C_MODEL]: async () => loopResult('C xong'),
      };
      harness = await createHarness({ scripts, teamPatch: { autoSplitEnabled: true } });
      harnessRef = harness;
      const { coordinator } = harness;
      // Poll the snapshot across the whole turn: the parked phase must never appear.
      const unsubscribe = coordinator.subscribe(() => {
        phases.push(coordinator.getState().phase);
      });

      await coordinator.send('Làm báo cáo');
      await waitForReady(coordinator);
      unsubscribe();

      expect(phases).not.toContain('awaiting-budget');
      const rows = await harness.db.aiTeamAssignments.toArray();
      expect(rows).toHaveLength(3);
      expect(rows.every((row) => row.runStatus === 'done')).toBe(true);
      expect(coordinator.getState().budgetWarnings).toEqual({ member: true, team: true });
      expect(coordinator.getState().agents.every((row) => row.status !== 'paused')).toBe(true);
    });

    it('marks a stopped agent incomplete and leaves siblings running', async () => {
      let harnessRef: Harness | null = null;
      const others = deferred();
      const scripts: Record<string, LoopScript> = {
        [LEAD_MODEL]: async (options) => {
          await options.executeToolFn!(
            'delegate_batch',
            { assignments: assignmentsFor(harnessRef!.employees) },
            harnessRef!.db,
            options.signal
          );
          return loopResult('Xong.');
        },
        [EMP_A_MODEL]: async () => {
          await others.promise;
          return loopResult('A xong');
        },
        [EMP_B_MODEL]: async () => {
          await others.promise;
          return loopResult('B xong');
        },
        [EMP_C_MODEL]: async () => {
          await others.promise;
          return loopResult('C xong');
        },
      };
      harness = await createHarness({ scripts, teamPatch: { autoSplitEnabled: true } });
      harnessRef = harness;
      const { coordinator, employees } = harness;

      void coordinator.send('Làm báo cáo');
      await waitFor(
        () =>
          employees.every((row) =>
            coordinator.getState().agents.some((state) => state.agentId === row.id)
          )
      );
      coordinator.stopAgent(employees[0]!.id);
      others.release();
      await waitForReady(coordinator);

      const rows = await harness.db.aiTeamAssignments.toArray();
      const stopped = rows.find((row) => row.agentId === employees[0]!.id)!;
      expect(stopped).toMatchObject({ runStatus: 'stopped', incomplete: true });
      expect(rows.filter((row) => row.runStatus === 'done')).toHaveLength(2);
    });

    it('reports an errored agent with sanitized text only', async () => {
      let harnessRef: Harness | null = null;
      const scripts: Record<string, LoopScript> = {
        [LEAD_MODEL]: async (options) => {
          await options.executeToolFn!(
            'delegate_batch',
            { assignments: assignmentsFor(harnessRef!.employees) },
            harnessRef!.db,
            options.signal
          );
          return loopResult('Xong.');
        },
        [EMP_A_MODEL]: async () => {
          throw new Error('raw provider secret detail');
        },
        [EMP_B_MODEL]: async () => loopResult('B xong'),
        [EMP_C_MODEL]: async () => loopResult('C xong'),
      };
      harness = await createHarness({ scripts, teamPatch: { autoSplitEnabled: true } });
      harnessRef = harness;

      await harness.coordinator.send('Làm báo cáo');
      await waitForReady(harness.coordinator);
      await waitForReady(harness.coordinator);

      const rows = await harness.db.aiTeamAssignments.toArray();
      const errored = rows.find((row) => row.runStatus === 'error');
      expect(errored).toBeDefined();
      const report = await harness.db.chatMessages.get(errored!.reportMessageId!);
      expect(report!.content).not.toContain('raw provider secret detail');
    });

    it('lists every dispatched agent in the ack and names no unfinished work (D-14)', async () => {
      let toolResult: string | null = null;
      const synthesisPrompts: string[] = [];
      harness = await createHarness({
        teamPatch: { autoSplitEnabled: true },
        synthesisScript: async (options) => {
          synthesisPrompts.push(JSON.stringify(options.messages));
          return loopResult('Đã tổng hợp.');
        },
        scripts: {
          [LEAD_MODEL]: async (options) => {
            toolResult = await options.executeToolFn!(
              'delegate_batch',
              { assignments: assignmentsFor(harness!.employees) },
              harness!.db,
              options.signal
            );
            return loopResult('Xong.');
          },
          [EMP_A_MODEL]: async () => loopResult('A xong'),
          [EMP_B_MODEL]: async () => loopResult('B xong'),
          [EMP_C_MODEL]: async () => loopResult('C xong'),
        },
      });

      await harness.coordinator.send('Làm báo cáo');
      await waitForReady(harness.coordinator);
      await waitForReady(harness.coordinator);

      const ack = JSON.parse(toolResult as unknown as string);
      expect(ack.dispatched).toBe(3);
      expect(ack.agents.map((entry: any) => entry.agentId).sort()).toEqual(
        harness.employees.map((row) => row.id).sort()
      );
      // D-14: an all-done batch carries no unfinished marker into the synthesis prompt.
      expect(synthesisPrompts).toHaveLength(1);
      expect(synthesisPrompts[0]).not.toContain('Chưa hoàn tất');
    });

    // The transcript window is 10 rows, so the leader forgets a finished batch almost
    // immediately. The structured history is what keeps it from re-delegating done work.
    it('carries finished batches into the next lead turn, and never the running one', async () => {
      const leadPrompts: string[] = [];
      harness = await createHarness({
        teamPatch: { autoSplitEnabled: true },
        synthesisScript: async (options) => {
          leadPrompts.push(JSON.stringify(options.messages));
          return loopResult('Đã tổng hợp.');
        },
        scripts: {
          [LEAD_MODEL]: async (options) => {
            leadPrompts.push(JSON.stringify(options.messages));
            await options.executeToolFn!(
              'delegate_batch',
              { assignments: [{ agentId: harness!.employees[0]!.id, task: 'VIỆC-LÔ-MỘT' }] },
              harness!.db,
              options.signal
            );
            return loopResult('Xong.');
          },
          [EMP_A_MODEL]: async () => loopResult('A xong'),
        },
      });

      await harness.coordinator.send('Làm việc lô một');
      await waitForReady(harness.coordinator);
      await waitForReady(harness.coordinator);

      // The dispatch turn ran before any batch ended, so it has no history to report.
      expect(leadPrompts[0]).not.toContain('[LỊCH SỬ LÔ GẦN ĐÂY]');

      // A second user turn sees the finished batch.
      leadPrompts.length = 0;
      await harness.coordinator.send('Còn gì nữa không');
      await waitForReady(harness.coordinator);

      const second = leadPrompts.join('\n');
      expect(second).toContain('[LỊCH SỬ LÔ GẦN ĐÂY]');
      expect(second).toContain('VIỆC-LÔ-MỘT');
      expect(second).toContain('Làm việc lô một');
      // `autoSplitEnabled: true` in this harness, so the plan was auto-approved.
      expect(second).toContain('duyệt: auto');
    });

    it('returns a refused batch to the lead and starts no agent', async () => {
      let toolResult: string | null = null;
      const scripts: Record<string, LoopScript> = {
        [LEAD_MODEL]: async (options) => {
          toolResult = await options.executeToolFn!(
            'delegate_batch',
            { assignments: [{ agentId: 'not-in-roster', task: 'x' }] },
            harness!.db,
            options.signal
          );
          return loopResult('Xong.');
        },
      };
      harness = await createHarness({ scripts });
      const { coordinator, lead } = harness;

      await coordinator.send('Làm báo cáo');

      expect(JSON.parse(toolResult as unknown as string).refused).toBe(true);
      expect(coordinator.getState().agents.map((row) => row.agentId)).toEqual([lead.id]);
    });

    it('routes search_team_history through teamTools and never the MCP fall-through', async () => {
      let toolResult: string | null = null;
      harness = await createHarness({
        scripts: {
          [LEAD_MODEL]: async (options) => {
            toolResult = await options.executeToolFn!(
              'search_team_history',
              { query: 'thanh toán' },
              harness!.db,
              options.signal
            );
            return loopResult('Xong.');
          },
        },
      });
      await saveTeamMessage(
        {
          threadId: harness.threadId,
          role: 'assistant',
          content: 'Báo cáo luồng thanh toán đã xong.',
          agentId: harness.employees[0]!.id,
          agentName: 'An',
          agentKind: 'employee',
          messageKind: 'report',
        },
        harness.db
      );

      await harness.coordinator.send('Tìm lịch sử');

      expect(toolResult).not.toBeNull();
      expect(toolResult).not.toContain('Không rõ máy chủ MCP');
      const hits = JSON.parse(toolResult as unknown as string);
      expect(Array.isArray(hits)).toBe(true);
      expect(hits.length).toBeGreaterThan(0);
    });

    it('routes read_skill, list_linked_items and get_linked_context to teamTools', async () => {
      const captured = new Map<string, string>();
      harness = await createHarness({
        scripts: {
          [EMP_A_MODEL]: async (options) => {
            for (const [name, args] of [
              ['read_skill', {}],
              ['list_linked_items', {}],
              ['get_linked_context', { itemId: 'missing-item' }],
            ] as const) {
              captured.set(
                name,
                await options.executeToolFn!(name, args, harness!.db, options.signal)
              );
            }
            return loopResult('báo cáo');
          },
        },
      });
      const { coordinator, employees } = harness;

      await coordinator.send('@[An](agent:' + employees[0]!.id + ') kiểm tra');

      expect(JSON.parse(captured.get('read_skill') as string).body).toContain('Quy trình');
      expect(Array.isArray(JSON.parse(captured.get('list_linked_items') as string))).toBe(true);
      expect(JSON.parse(captured.get('get_linked_context') as string).code).toBe('ITEM_NOT_LINKED');
      for (const value of captured.values()) {
        expect(value).not.toContain('Không rõ máy chủ MCP');
      }
    });
  });

  describe('Task 3 — budget warnings, usage accounting, tool resolution guard', () => {
    it.each([599, 600, 601])(
      '(AIO-BUDGET-06, D-03) warns at the member level from %i tokens and never parks the next chat',
      async (usedTokens) => {
        let turns = 0;
        harness = await createHarness({
          useSeam: true,
          scripts: {
            [LEAD_MODEL]: async (options) => {
              turns += 1;
              await options.beforeToolRound?.(1, options.signal);
              if (turns === 1) options.onUsage?.({ totalTokens: usedTokens });
              return loopResult('Xong.');
            },
          },
        });
        const { coordinator, db, team, lead } = harness;
        // Production loadRoster includes leader's membership, not only employees.
        harness.roster.memberAgentIds.push(lead.id);
        await coordinator.send('Lượt đầu');
        expect(coordinator.getState().phase).toBe('ready');
        // The lead's share is 750 of the 3 000 team budget, so 80% is 600.
        expect(coordinator.getState().budgetWarnings.member).toBe(usedTokens >= 600);

        const firstCursor = await getCursor(team.id, lead.id, db);
        await coordinator.send('Tin nhắn tiếp theo');
        await waitForReady(coordinator);
        expect(coordinator.getState().phase).toBe('ready');
        expect(coordinator.getState().agents.find((row) => row.agentId === lead.id)?.status).toBe(
          'done'
        );
        const lastUser = await db.teamMessages
          .where('teamId')
          .equals(team.id)
          .filter((row) => row.content === 'Tin nhắn tiếp theo')
          .first();
        expect(lastUser).toBeDefined();
        expect((await getCursor(team.id, lead.id, db)).lastSeq).toBeGreaterThanOrEqual(
          lastUser!.seq
        );
        expect(firstCursor.lastSeq).toBeLessThan(lastUser!.seq);
        expect(turns).toBe(2);
      }
    );

    it('(AIO-BUDGET-06, D-03) warns at the member level only while the group still has room', async () => {
      harness = await createHarness({
        scripts: {
          [EMP_A_MODEL]: async (options) => {
            // 700 of the member's 750 share is past 80%; the group is at 700 of 3 000.
            options.onUsage?.({ totalTokens: 700 });
            return loopResult('A xong');
          },
        },
      });
      const { coordinator, employees } = harness;

      await coordinator.send('@[An](agent:' + employees[0]!.id + ') việc A');

      expect(coordinator.getState().budgetWarnings).toEqual({ member: true, team: false });
    });

    it('(AIO-BUDGET-06, D-02) warns at the team level and lets the run finish', async () => {
      harness = await createHarness({
        scripts: {
          [LEAD_MODEL]: async (options) => {
            options.onUsage?.({ totalTokens: 2500 });
            await options.beforeToolRound?.(1, options.signal);
            return loopResult('Xong.');
          },
        },
      });
      const { coordinator, lead } = harness;

      await coordinator.send('Xin chào');
      await waitForReady(coordinator);

      expect(coordinator.getState().budgetWarnings.team).toBe(true);
      expect(coordinator.getState().phase).toBe('ready');
      expect(coordinator.getState().agents.find((row) => row.agentId === lead.id)?.status).toBe(
        'done'
      );
    });

    it('(D-04) a live global threshold change re-resolves the effective value', async () => {
      harness = await createHarness({ scripts: {} });
      const { coordinator, team } = harness;

      // Default is 80; a team with no override inherits it.
      expect(coordinator.getState().budgetWarnThresholdPct).toBe(80);
      expect(coordinator.getState().budgetWarnThresholdPctOverride).toBeUndefined();

      coordinator.setGlobalThresholdPct(50);
      expect(coordinator.getState().budgetWarnThresholdPct).toBe(50);
      expect(coordinator.getState().budgetWarnThresholdPctOverride).toBeUndefined();

      // A per-team override still wins over the global default.
      coordinator.setTeamThresholdPct(65);
      coordinator.setGlobalThresholdPct(30);
      expect(coordinator.getState().budgetWarnThresholdPct).toBe(65);

      // Clearing the override falls back to the CURRENT global, not the construction-time one.
      coordinator.setTeamThresholdPct(undefined);
      expect(coordinator.getState().budgetWarnThresholdPct).toBe(30);
      expect(team.budgetWarnThresholdPct).toBeUndefined();
    });

    it('(D-06, B6) sends one notification per level however many members and rounds cross', async () => {
      let harnessRef: Harness | null = null;
      const scripts: Record<string, LoopScript> = {
        [LEAD_MODEL]: async (options) => {
          if (isSynthesisTurn(options)) return loopResult('Đã tổng hợp.');
          await options.executeToolFn!(
            'delegate_batch',
            {
              assignments: harnessRef!.employees.map((row, index) => ({
                agentId: row.id,
                task: `Việc ${index + 1}`,
              })),
            },
            harnessRef!.db,
            options.signal
          );
          return loopResult('Đã giao việc.');
        },
        [EMP_A_MODEL]: async (options) => {
          // Five successive rounds past both thresholds.
          for (let round = 1; round <= 5; round += 1) {
            options.onUsage?.({ totalTokens: 200 * round });
          }
          return loopResult('A xong');
        },
        [EMP_B_MODEL]: async (options) => {
          options.onUsage?.({ totalTokens: 800 });
          return loopResult('B xong');
        },
        [EMP_C_MODEL]: async (options) => {
          options.onUsage?.({ totalTokens: 800 });
          return loopResult('C xong');
        },
      };
      harness = await createHarness({ scripts, teamPatch: { autoSplitEnabled: true } });
      harnessRef = harness;

      await harness.coordinator.send('Làm báo cáo');
      await waitForReady(harness.coordinator);

      const tags = notificationPayloads.map((payload) => payload.tag);
      expect(tags.filter((tag) => tag?.endsWith(':member'))).toHaveLength(1);
      expect(tags.filter((tag) => tag?.endsWith(':team'))).toHaveLength(1);
    });

    it('(D-07) warns at dispatch from the outgoing prompt alone, before any report', async () => {
      // A holder: TS narrows a `let` assigned inside a callback to its initial value.
      const captured: {
        member: boolean | null;
        row: { inputTokens?: number | undefined; outputTokens?: number | undefined } | null;
      } = { member: null, row: null };
      let harnessRef: Harness | null = null;
      harness = await createHarness({
        // A tiny budget so the measured prompt alone is past the member's share.
        teamPatch: { budgetTokens: 40 },
        scripts: {
          [EMP_A_MODEL]: async () => {
            const current = harnessRef!;
            captured.member = current.coordinator.getState().budgetWarnings.member;
            captured.row =
              (await current.db.aiTeamMembers.where('teamId').equals(current.team.id).toArray()).find(
                (row) => row.agentId === current.employees[0]!.id
              ) ?? null;
            return loopResult('A xong');
          },
        },
      });
      harnessRef = harness;
      const { coordinator, employees } = harness;

      await coordinator.send('@[An](agent:' + employees[0]!.id + ') việc A');

      expect(captured.member).toBe(true);
      // D-07: the provisional number feeds the warning only — it is never charged.
      expect(captured.row?.inputTokens ?? 0).toBe(0);
      expect(captured.row?.outputTokens ?? 0).toBe(0);
    });

    it('(B6, D-06) scopes a top-up reset to the owning team', async () => {
      const first = await createHarness({ scripts: {} });
      const second = await createHarness({ scripts: {} });
      try {
        expect(
          await dispatchBudgetWarning({
            level: 'member',
            teamId: first.team.id,
            teamName: first.team.name,
            usedPct: 90,
            agentName: 'An',
          })
        ).toBe(true);
        expect(
          await dispatchBudgetWarning({
            level: 'member',
            teamId: second.team.id,
            teamName: second.team.name,
            usedPct: 90,
            agentName: 'An',
          })
        ).toBe(true);

        await first.coordinator.topUp({ kind: 'team' }, 1000);

        // Team B's marker survives a top-up on team A.
        expect(
          await dispatchBudgetWarning({
            level: 'member',
            teamId: second.team.id,
            teamName: second.team.name,
            usedPct: 95,
            agentName: 'An',
          })
        ).toBe(false);
        // Team A's marker was cleared, so its next crossing notifies again.
        expect(
          await dispatchBudgetWarning({
            level: 'member',
            teamId: first.team.id,
            teamName: first.team.name,
            usedPct: 95,
            agentName: 'An',
          })
        ).toBe(true);
      } finally {
        await first.db.delete();
        await second.db.delete();
      }
    });

    it('(B6, D-06) dispose clears only the disposing team’s markers', async () => {
      const first = await createHarness({ scripts: {} });
      const second = await createHarness({ scripts: {} });
      try {
        for (const current of [first, second]) {
          await dispatchBudgetWarning({
            level: 'team',
            teamId: current.team.id,
            teamName: current.team.name,
            usedPct: 90,
          });
        }

        await first.coordinator.dispose();

        expect(
          await dispatchBudgetWarning({
            level: 'team',
            teamId: second.team.id,
            teamName: second.team.name,
            usedPct: 95,
          })
        ).toBe(false);
        expect(
          await dispatchBudgetWarning({
            level: 'team',
            teamId: first.team.id,
            teamName: first.team.name,
            usedPct: 95,
          })
        ).toBe(true);
      } finally {
        await first.db.delete();
        await second.db.delete();
      }
    });

    it('(T-38-20) the notification body carries numbers and names only', async () => {
      const PROMPT_SECRET = 'BÍ-MẬT-PROMPT-9f3';
      const OUTPUT_SECRET = 'BÍ-MẬT-OUTPUT-7a1';
      harness = await createHarness({
        teamPatch: { budgetTokens: 400 },
        scripts: {
          [EMP_A_MODEL]: async (options) => {
            options.onUsage?.({ totalTokens: 900 });
            return loopResult(OUTPUT_SECRET);
          },
        },
      });
      const { coordinator, employees } = harness;

      await coordinator.send('@[An](agent:' + employees[0]!.id + ') ' + PROMPT_SECRET);

      expect(notificationPayloads.length).toBeGreaterThan(0);
      for (const payload of notificationPayloads) {
        expect(payload.body).toMatch(/\d+%/);
        expect(payload.body).not.toContain(PROMPT_SECRET);
        expect(payload.body).not.toContain(OUTPUT_SECRET);
        expect(payload.title).not.toContain(PROMPT_SECRET);
        expect(payload.title).not.toContain(OUTPUT_SECRET);
      }
    });

    it('(AIO-BUDGET-09, D-02) an over-budget turn still reaches a terminal state and charges', async () => {
      harness = await createHarness({
        scripts: {
          [EMP_A_MODEL]: async (options) => {
            options.onUsage?.({ totalTokens: 700 });
            await options.beforeToolRound?.(1, options.signal);
            return loopResult('A xong');
          },
        },
      });
      const { coordinator, employees } = harness;

      await coordinator.send('@[An](agent:' + employees[0]!.id + ') việc A');
      await waitForReady(coordinator);
      await waitFor(
        () =>
          coordinator.getState().agents.find((row) => row.agentId === employees[0]!.id)?.status ===
          'done'
      );

      const stored = await harness.db.aiTeamMembers
        .where('teamId')
        .equals(harness.team.id)
        .toArray();
      const memberRow = stored.find((row) => row.agentId === employees[0]!.id);
      expect(memberRow?.usedTokens).toBeGreaterThan(0);
    });

    it('(D-02) settles a user Stop during an over-budget turn as stopped', async () => {
      const hold = deferred();
      let harnessRef: Harness | null = null;
      harness = await createHarness({
        scripts: {
          [EMP_A_MODEL]: async (options) => {
            options.onUsage?.({ totalTokens: 700 });
            await options.beforeToolRound?.(1, options.signal);
            await hold.promise;
            return loopResult('A xong');
          },
        },
      });
      harnessRef = harness;
      const { coordinator, employees } = harness;

      const sent = coordinator.send('@[An](agent:' + employees[0]!.id + ') việc A');
      await waitFor(
        () =>
          harnessRef!.coordinator.getState().agents.find((row) => row.agentId === employees[0]!.id)
            ?.status === 'running'
      );
      coordinator.stopAgent(employees[0]!.id);
      hold.release();
      await sent;

      const state = coordinator.getState().agents.find((row) => row.agentId === employees[0]!.id);
      expect(state?.status).toBe('stopped');
      expect(state?.incomplete).toBe(true);
    });

    it('(D-01, no-gate) stays running and never pauses an agent across three over-budget rounds', async () => {
      const boundaries: Array<{ phase: string; statuses: string[] }> = [];
      let harnessRef: Harness | null = null;
      harness = await createHarness({
        scripts: {
          [EMP_A_MODEL]: async (options) => {
            // Far past 100% of the member share AND the group total, three rounds running.
            options.onUsage?.({ totalTokens: 9000 });
            for (let round = 1; round <= 3; round += 1) {
              await options.beforeToolRound?.(round, options.signal);
              const state = harnessRef!.coordinator.getState();
              boundaries.push({
                phase: state.phase,
                statuses: state.agents.map((row) => row.status),
              });
            }
            return loopResult('A xong');
          },
        },
      });
      harnessRef = harness;
      const { coordinator, employees } = harness;

      await coordinator.send('@[An](agent:' + employees[0]!.id + ') việc A');
      await waitForReady(coordinator);

      expect(boundaries).toHaveLength(3);
      for (const boundary of boundaries) {
        expect(boundary.phase).not.toBe('awaiting-budget');
        expect(['batch-running', 'lead-thinking', 'lead-synthesizing', 'ready']).toContain(
          boundary.phase
        );
        expect(boundary.statuses).not.toContain('paused');
      }
      expect(coordinator.getState().budgetWarnings).toEqual({ member: true, team: true });
    });

    it('resolves every advertised team tool name to a handler', () => {
      for (const definition of TEAM_TOOL_DEFINITIONS) {
        expect(resolveTeamToolName(definition.function.name)).not.toBe('unknown');
      }
      expect(resolveTeamToolName('delegate_batch')).toBe('coordinator');
      expect(resolveTeamToolName('search_team_history')).toBe('teamTools');
      expect(resolveTeamToolName('not_a_team_tool')).toBe('unknown');
    });

    it('accumulates a team top-up onto an edited total, not the construction snapshot', async () => {
      harness = await createHarness({ scripts: {} });
      const { coordinator, db, team } = harness;

      // Production order: the settings drawer persists the new total, then tells the
      // coordinator to adopt it.
      await updateTeam(team.id, { budgetTokens: 10000 }, db);
      coordinator.setTeamBudget(10000);
      await coordinator.topUp({ kind: 'team' }, 2000);

      const stored = await db.aiTeams.get(team.id);
      expect(stored?.budgetTokens).toBe(12000);
    });

    it('raises the member row and the team row together on an agent top-up (AIO-BUDGET-07)', async () => {
      harness = await createHarness({ scripts: {} });
      const { coordinator, db, team, employees } = harness;
      const target = employees[0]!;
      const beforeTeam = (await getTeam(team.id, db))!;
      const beforeRows = await db.aiTeamMembers.where('teamId').equals(team.id).toArray();
      const beforeMember = beforeRows.find((row) => row.agentId === target.id)!;
      const phaseBefore = coordinator.getState().phase;

      await coordinator.topUp({ kind: 'agent', agentId: target.id }, 500);

      const afterMember = (await db.aiTeamMembers.get(beforeMember.id))!;
      expect(afterMember.budgetTokens).toBe(beforeMember.budgetTokens + 500);
      expect((await getTeam(team.id, db))?.budgetTokens).toBe(beforeTeam.budgetTokens + 500);
      // A top-up on an idle coordinator must not invent a parked phase.
      expect(coordinator.getState().phase).toBe(phaseBefore);
    });

    it('reaches a member added after the turn snapshot started (WR-13, D-18)', async () => {
      harness = await createHarness({
        useSeam: true,
        scripts: {
          [LEAD_MODEL]: async (options) => {
            options.onUsage?.({ totalTokens: 10 });
            await options.beforeToolRound?.(1, options.signal);
            return loopResult('Xong.');
          },
        },
      });
      const current = harness;
      const extra = await createEmployee(
        {
          name: 'Dũng',
          role: 'Chuyên viên',
          capability: 'Hỗ trợ',
          persona: 'Bạn là Dũng.',
          model: EMP_D_MODEL,
        },
        current.db
      );
      current.roster.memberAgentIds.push(current.lead.id);

      const sent = current.coordinator.send('Xin chào');
      // Mid-turn: the roster snapshot is already taken, so `ensureMembers()` would early-return.
      await addTeamMember(
        { teamId: current.team.id, agentId: extra.id, role: 'employee', budgetTokens: 0 },
        current.db
      );
      await sent;
      await waitForReady(current.coordinator);

      const beforeRows = await current.db.aiTeamMembers
        .where('teamId')
        .equals(current.team.id)
        .toArray();
      const lateRow = beforeRows.find((row) => row.agentId === extra.id)!;
      expect(lateRow.budgetTokens).toBe(0);

      await current.coordinator.topUp({ kind: 'team' }, 300);

      const afterRows = await current.db.aiTeamMembers
        .where('teamId')
        .equals(current.team.id)
        .toArray();
      expect(afterRows).toHaveLength(beforeRows.length);
      expect(afterRows.find((row) => row.agentId === extra.id)?.budgetTokens).toBeGreaterThan(0);
      const deltas = afterRows.map(
        (row) => row.budgetTokens - beforeRows.find((prev) => prev.id === row.id)!.budgetTokens
      );
      expect(deltas.reduce((sum, delta) => sum + delta, 0)).toBe(300);
    });

    it('surfaces a refused top-up and writes nothing (AIO-BUDGET-07, D-19)', async () => {
      harness = await createHarness({ scripts: {} });
      const { coordinator, db, team } = harness;
      const beforeTeam = (await getTeam(team.id, db))!;
      const beforeRows = await db.aiTeamMembers.where('teamId').equals(team.id).toArray();

      await expect(
        coordinator.topUp({ kind: 'agent', agentId: 'not-a-member' }, 500)
      ).rejects.toThrow('Không tìm thấy thành viên trong nhóm');

      expect((await getTeam(team.id, db))?.budgetTokens).toBe(beforeTeam.budgetTokens);
      expect(await db.aiTeamMembers.where('teamId').equals(team.id).toArray()).toEqual(beforeRows);
    });

    it('keeps the decided plan in the snapshot so the status line is observable', async () => {
      let harnessRef: Harness | null = null;
      harness = await createHarness({
        scripts: {
          [LEAD_MODEL]: async (options) => {
            await options.executeToolFn!(
              'delegate_batch',
              {
                assignments: harnessRef!.employees.map((row) => ({
                  agentId: row.id,
                  task: 'Việc',
                })),
              },
              harnessRef!.db,
              options.signal
            );
            return loopResult('Xong.');
          },
          [EMP_A_MODEL]: async () => loopResult('A xong'),
          [EMP_B_MODEL]: async () => loopResult('B xong'),
          [EMP_C_MODEL]: async () => loopResult('C xong'),
        },
      });
      harnessRef = harness;
      const { coordinator } = harness;

      const sent = coordinator.send('Làm báo cáo');
      await waitFor(() => coordinator.getState().phase === 'awaiting-plan');
      coordinator.resolvePlan(true);
      await sent;
      await waitForReady(coordinator);

      // The pending plan clears, but the decided one stays visible with its verdict.
      const state = coordinator.getState();
      expect(state.pendingPlan).toBeNull();
      expect(state.lastPlan?.assignments).toHaveLength(3);
      expect(state.lastPlanDecision).toBe('approved');
    });

    it('keeps delegate_batch out of the employee allowlist', () => {
      expect(EMPLOYEE_READ_ONLY_ALLOWLIST).not.toContain('delegate_batch');
      expect(EMPLOYEE_READ_ONLY_ALLOWLIST.some((name) => isMutationTool(name))).toBe(false);
    });

    it('counts usage on a second turn instead of treating it as already reported (CR-01)', async () => {
      harness = await createHarness({
        // A budget that does not park at 700, so both turns can run back to back instead of
        // the second submit being routed as a steer.
        teamPatch: { budgetTokens: 12000 },
        scripts: {
          [EMP_A_MODEL]: async (options) => {
            options.onUsage?.({ totalTokens: 700 });
            return loopResult('A xong');
          },
        },
      });
      const { coordinator, employees, db, team } = harness;

      await coordinator.send('@[An](agent:' + employees[0]!.id + ') việc 1');
      await coordinator.send('@[An](agent:' + employees[0]!.id + ') việc 2');

      const row = (await db.aiTeamMembers.where('teamId').equals(team.id).toArray()).find(
        (member) => member.agentId === employees[0]!.id
      );
      // Both turns report 700; a stale baseline would leave this at 700.
      expect(row?.usedTokens).toBe(1400);
    });

    it('releases the plan park on a global Stop so the lead turn does not hang (CR-03)', async () => {
      let harnessRef: Harness | null = null;
      harness = await createHarness({
        scripts: {
          [LEAD_MODEL]: async (options) => {
            await options.executeToolFn!(
              'delegate_batch',
              {
                assignments: harnessRef!.employees.map((row) => ({
                  agentId: row.id,
                  task: 'Việc',
                })),
              },
              harnessRef!.db,
              options.signal
            );
            return loopResult('Xong.');
          },
        },
      });
      harnessRef = harness;
      const { coordinator } = harness;

      const sent = coordinator.send('Làm báo cáo');
      await waitFor(() => coordinator.getState().phase === 'awaiting-plan');

      coordinator.abortAll();
      // The park must resolve; without the fix this await never settles.
      await sent;
      await waitForReady(coordinator);
      expect(coordinator.getState().phase).toBe('ready');
      expect(coordinator.getState().pendingPlan).toBeNull();
    });

    it('advertises mutation tools to the lead but never to an employee (CR-04)', async () => {
      let leadTools: readonly AiToolDefinition[] = [];
      let employeeTools: readonly AiToolDefinition[] = [];
      harness = await createHarness({
        scripts: {
          [LEAD_MODEL]: async (options) => {
            leadTools = options.tools ?? [];
            return loopResult('Xong.');
          },
          [EMP_A_MODEL]: async (options) => {
            employeeTools = options.tools ?? [];
            return loopResult('A xong');
          },
        },
      });
      const { coordinator, employees } = harness;

      await coordinator.send('Xin chào');
      await coordinator.send('@[An](agent:' + employees[0]!.id + ') việc A');

      // CR-04 under T6S/T6U: both payloads advertise mutations. Employees take the
      // SAME approval path as the lead; an actual mutation call parks in the control plane
      // until resolveApproval, instead of being structurally refused.
      expect(payloadHasMutationTool(leadTools)).toBe(true);
      expect(payloadHasMutationTool(employeeTools)).toBe(true);

      let checked: { proceed: boolean } | undefined;
      let dispatched: string | undefined;
      harness = await createHarness({
        scripts: {
          [EMP_A_MODEL]: async (options) => {
            // Drive the real loop's mutation gate, then dispatch only after the control
            // plane resolves. A read-only policy would refuse here; approval parks.
            const pending = options.onMutationCheck?.('create_note', { title: 'p', body: 'q' });
            const control = harness!;
            await waitFor(() =>
              control.coordinator.getState().pendingApprovals.some(
                (card) => card.agentId === control.employees[0]!.id
              )
            );
            control.coordinator.resolveApproval(true, control.employees[0]!.id);
            checked = await pending;
            dispatched = await options.executeToolFn!(
              'create_note',
              { title: 'p', body: 'q' },
              control.db,
              options.signal
            );
            return loopResult('báo cáo');
          },
        },
      });
      const agentId = harness.employees[0]!.id;
      const notesBefore = await harness.db.notes.count();
      await harness.coordinator.send('@[An](agent:' + agentId + ') việc A');
      await waitForReady(harness.coordinator);
      expect(checked?.proceed).toBe(true);
      expect(dispatched).toContain('noteId');
      expect(await harness.db.notes.count()).toBe(notesBefore + 1);
      expect(harness.coordinator.getState().pendingApprovals).toHaveLength(0);
      await waitForReady(harness.coordinator);

      // Reject path: the same tool parks again, is refused, and never reaches dispatch.
      let rejected: { proceed: boolean; cancellationResult?: string } | undefined;
      harness = await createHarness({
        scripts: {
          [EMP_A_MODEL]: async (options) => {
            const pending = options.onMutationCheck?.('create_note', { title: 'reject', body: 'q' });
            const control = harness!;
            await waitFor(() =>
              control.coordinator.getState().pendingApprovals.some(
                (card) => card.agentId === control.employees[0]!.id
              )
            );
            control.coordinator.resolveApproval(false, control.employees[0]!.id);
            rejected = await pending;
            return loopResult('báo cáo đã từ chối');
          },
        },
      });
      const rejectAgent = harness.employees[0]!.id;
      const notesBeforeReject = await harness.db.notes.count();
      await harness.coordinator.send('@[An](agent:' + rejectAgent + ') việc B');
      await waitForReady(harness.coordinator);
      expect(rejected?.proceed).toBe(false);
      expect(rejected?.cancellationResult).toContain('từ chối');
      expect(await harness.db.notes.count()).toBe(notesBeforeReject);
      expect(harness.coordinator.getState().pendingApprovals).toHaveLength(0);
      await waitForReady(harness.coordinator);
    });

    // Oracle read reaches both team agents, but only while the AI Tool is on — a disabled
    // Oracle in the payload is the "model calls unrelated tools" problem.
    it('advertises the Oracle read pair to both agents only when the Oracle tool is enabled', async () => {
      const leadNames: string[][] = [];
      const employeeNames: string[][] = [];
      harness = await createHarness({
        // Quick cz2: the team flag is on, but the shared connection config is not yet set.
        teamPatch: { oracleToolsEnabled: true },
        scripts: {
          [LEAD_MODEL]: async (options) => {
            leadNames.push((options.tools ?? []).map((t) => normalizeToolName(t.function.name)));
            return loopResult('Xong.');
          },
          [EMP_A_MODEL]: async (options) => {
            employeeNames.push(
              (options.tools ?? []).map((t) => normalizeToolName(t.function.name))
            );
            return loopResult('A xong');
          },
        },
      });
      const { coordinator, employees, db } = harness;

      await coordinator.send('Xin chào');
      await coordinator.send('@[An](agent:' + employees[0]!.id + ') việc A');

      for (const names of [leadNames.at(-1)!, employeeNames.at(-1)!]) {
        expect(names).not.toContain('oracle_query');
        expect(names).not.toContain('oracle_describe');
      }

      // T45 named-profile API is the authority: legacy `oracle_ai_tool_config` is migrated
      // into an active profile on first read, so writing it here would falsely gate the tools.
      await saveOracleConnectionProfiles(
        [
          {
            id: 'oracle-profile-1',
            name: 'Oracle test',
            environment: 'TEST',
            isActive: true,
            sshConfigId: 'ssh-1',
            connectionString: 'user/pass@host:1521/srv',
            sqlclPath: 'sql',
            envVars: '',
            maxRows: 100,
          },
        ],
        db
      );
      await coordinator.send('Xin chào lần nữa');
      await coordinator.send('@[An](agent:' + employees[0]!.id + ') việc A lần nữa');

      for (const names of [leadNames.at(-1)!, employeeNames.at(-1)!]) {
        expect(names).toContain('oracle_query');
        expect(names).toContain('oracle_describe');
      }
    });

    it('hydrates the team total from persisted usage so a reactivated team is not reset (CR-05)', async () => {
      harness = await createHarness({
        scripts: {
          [LEAD_MODEL]: async (options) => {
            await options.beforeToolRound?.(2, options.signal);
            return loopResult('Xong.');
          },
        },
      });
      const { db, team, lead } = harness;
      // Pre-spend the team to 80% before the coordinator loads members.
      const members = await db.aiTeamMembers.where('teamId').equals(team.id).toArray();
      for (const member of members) {
        await db.aiTeamMembers.update(member.id, { usedTokens: 800 });
      }

      const { coordinator } = harness;
      await coordinator.send('Xin chào');
      await waitForReady(coordinator);
      // Hydrated at 800/3000 (>80%), the team level warns — without hydration the run would
      // have started from a fresh full budget and stayed under the threshold.
      expect(coordinator.getState().budgetWarnings.team).toBe(true);
      expect(coordinator.getState().agents.find((row) => row.agentId === lead.id)?.status).toBe(
        'done'
      );
    });

    it('(D-01) exposes no parked agent in the snapshot, only the warning flags', async () => {
      harness = await createHarness({
        scripts: {
          [EMP_A_MODEL]: async (options) => {
            options.onUsage?.({ totalTokens: 700 });
            await options.beforeToolRound?.(1, options.signal);
            return loopResult('A xong');
          },
        },
      });
      const { coordinator, employees } = harness;

      await coordinator.send('@[An](agent:' + employees[0]!.id + ') việc A');

      expect(coordinator.getState().budgetWarnings.member).toBe(true);
      // D-01: nothing parks, so the legacy park fields stay null and the phase stays running.
      expect(coordinator.getState().pausedAgentId).toBeNull();
      expect(coordinator.getState().pausedAgentName).toBeNull();
      expect(coordinator.getState().phase).not.toBe('awaiting-budget');
    });

    it('applies a toggle change to the live run without reconstructing the coordinator', async () => {
      let planParked = false;
      let harnessRef: Harness | null = null;
      harness = await createHarness({
        scripts: {
          [LEAD_MODEL]: async (options) => {
            await options.executeToolFn!(
              'delegate_batch',
              {
                assignments: harnessRef!.employees.map((row) => ({
                  agentId: row.id,
                  task: 'Việc',
                })),
              },
              harnessRef!.db,
              options.signal
            );
            return loopResult('Xong.');
          },
          [EMP_A_MODEL]: async () => loopResult('A xong'),
          [EMP_B_MODEL]: async () => loopResult('B xong'),
          [EMP_C_MODEL]: async () => loopResult('C xong'),
        },
      });
      harnessRef = harness;
      const { coordinator } = harness;

      // Auto-split off at construction: the batch parks on the plan card.
      const sent = coordinator.send('Làm báo cáo');
      await waitFor(() => coordinator.getState().phase === 'awaiting-plan');
      planParked = true;
      expect(planParked).toBe(true);

      // The sidebar switch flips auto-split on mid-run; the live run must see it.
      coordinator.setTeamSettings({ autoSplitEnabled: true });
      coordinator.resolvePlan(true);
      await sent;
      await waitForReady(coordinator);

      expect(coordinator.getState().phase).not.toBe('awaiting-plan');
    });

    it('feeds a settled batch report into the next batch prompt', async () => {
      const employeePrompts: string[] = [];
      let harnessRef: Harness | null = null;
      harness = await createHarness({
        scripts: {
          [LEAD_MODEL]: async (options) => {
            await options.executeToolFn!(
              'delegate_batch',
              {
                assignments: harnessRef!.employees.map((row) => ({
                  agentId: row.id,
                  task: 'Việc',
                })),
              },
              harnessRef!.db,
              options.signal
            );
            return loopResult('Xong.');
          },
          [EMP_A_MODEL]: async (options) => {
            employeePrompts.push(JSON.stringify(options.messages));
            return loopResult('BÁO-CÁO-A');
          },
          [EMP_B_MODEL]: async (options) => {
            employeePrompts.push(JSON.stringify(options.messages));
            return loopResult('BÁO-CÁO-B');
          },
          [EMP_C_MODEL]: async (options) => {
            employeePrompts.push(JSON.stringify(options.messages));
            return loopResult('BÁO-CÁO-C');
          },
        },
      });
      harnessRef = harness;
      const { coordinator, employees } = harness;

      // First batch settles, then a direct @mention starts a later turn for the same agent.
      const first = coordinator.send('Làm báo cáo');
      await waitFor(() => coordinator.getState().phase === 'awaiting-plan');
      coordinator.resolvePlan(true);
      await first;
      await waitFor(() => coordinator.getState().phase === 'ready');

      const beforeLater = employeePrompts.length;
      await coordinator.send('@[An](agent:' + employees[0]!.id + ') làm tiếp');
      await waitFor(() => coordinator.getState().phase === 'ready');

      // The later turn's prompt carries the earlier batch's peer reports as untrusted data.
      const laterPrompt = employeePrompts.slice(beforeLater).join('\n');
      expect(laterPrompt).toContain('BÁO-CÁO-B');
    });

    it('ignores an @mention of an employee outside the team roster', async () => {
      harness = await createHarness({
        scripts: {
          [LEAD_MODEL]: async () => loopResult('Lead xử lý.'),
        },
      });
      const { coordinator, employees, db, team, lead, skill, threadId } = harness;
      const outsider = employees[0]!;
      // Drop the member row so the employee is no longer on this team.
      await db.aiTeamMembers.where('agentId').equals(outsider.id).delete();

      // A fresh coordinator loads the trimmed roster.
      const rebuilt = createTeamRunCoordinator({
        db,
        team,
        lead,
        employees,
        skills: [skill],
        threadId,
        model: LEAD_MODEL,
        endpoint: 'https://example.invalid/v1',
        apiKey: 'sk-test',
      });
      await rebuilt.send('@[An](agent:' + outsider.id + ') việc riêng');

      // No employee turn starts; the message falls through to the lead instead.
      expect(
        rebuilt.getState().agents.some((row) => row.agentId === outsider.id)
      ).toBe(false);
      expect(coordinator).not.toBe(rebuilt);
    });
  });


  describe('Task 3 — per-turn roster snapshot (D-03, D-07, D-08, D-13)', () => {
    const systemText = (options: AiOrchestratorLoopOptions): string =>
      (options.messages ?? [])
        .filter((message) => message.role === 'system')
        .map((message) => String(message.content))
        .join('\n');

    /** A loop script that records the request and returns a fixed answer. */
    const recordingLoop =
      (record: (options: AiOrchestratorLoopOptions) => void, response = 'Xong.') =>
      (options: AiOrchestratorLoopOptions) => {
        record(options);
        return Promise.resolve(loopResult(response));
      };

    afterEach(() => {
      reset();
    });

    it('runs the second turn with a persona edited between sends', async () => {
      const prompts: string[] = [];
      harness = await createHarness({
        useSeam: true,
        scripts: {
          [LEAD_MODEL]: async (options) => {
            prompts.push(systemText(options));
            return loopResult('Xong.');
          },
        },
      });
      const { coordinator, roster, lead } = harness;

      await coordinator.send('Lượt một');
      roster.lead = { ...lead, persona: 'Bạn là Minh phiên bản mới.' };
      await coordinator.send('Lượt hai');

      expect(prompts[0]).toContain('Bạn là Minh.');
      expect(prompts[0]).not.toContain('phiên bản mới');
      expect(prompts[1]).toContain('Bạn là Minh phiên bản mới.');
    });

    it('uses the seam lead and model, never the construction-time option', async () => {
      const seen: Array<{ model: string; system: string }> = [];
      harness = await createHarness({ useSeam: true, scripts: {} });
      // MAX_LEADS = 1 is a product cap: the seam lead is a roster object, never a second
      // persisted row. Construction-time options below must not win over this override.
      const otherLead: AiLead = {
        ...harness.lead,
        name: 'Hà',
        role: 'Trưởng nhóm khác',
        capability: 'Điều phối',
        persona: 'Bạn là Hà.',
        model: 'seam-lead-model',
      };
      harness.roster.lead = otherLead;

      const coordinator = createTeamRunCoordinator({
        db: harness.db,
        team: harness.team,
        lead: harness.lead,
        employees: harness.employees,
        skills: [harness.skill],
        threadId: harness.threadId,
        model: LEAD_MODEL,
        endpoint: 'https://example.invalid/v1',
        apiKey: 'sk-test',
        createRuntimeDeps: () => ({
          runLoop: recordingLoop((options) => {
            seen.push({ model: options.model, system: systemText(options) });
          }) as unknown as ChatTurnRuntimeDeps['runLoop'],
        }),
        loadRoster: async () => harness!.roster,
      });

      await coordinator.send('Xin chào');

      expect(seen).toHaveLength(1);
      expect(seen[0]!.model).toBe('seam-lead-model');
      expect(seen[0]!.system).toContain('Bạn là Hà.');
      expect(seen[0]!.system).not.toContain('Bạn là Minh.');
    });

    it('freezes the roster for a turn parked on the plan card', async () => {
      const started: string[] = [];
      let harnessRef: Harness | null = null;
      harness = await createHarness({
        useSeam: true,
        scripts: {
          [LEAD_MODEL]: async (options) => {
            await options.executeToolFn!(
              'delegate_batch',
              {
                assignments: harnessRef!.employees.map((row) => ({
                  agentId: row.id,
                  task: 'Việc',
                })),
              },
              harnessRef!.db,
              options.signal
            );
            return loopResult('Xong.');
          },
          [EMP_A_MODEL]: async () => {
            started.push('a');
            return loopResult('A');
          },
          [EMP_B_MODEL]: async () => {
            started.push('b');
            return loopResult('B');
          },
          [EMP_C_MODEL]: async () => {
            started.push('c');
            return loopResult('C');
          },
        },
      });
      harnessRef = harness;
      const { coordinator, roster } = harness;

      const sent = coordinator.send('Làm báo cáo');
      await waitFor(() => coordinator.getState().phase === 'awaiting-plan');

      // The roster shrinks while the turn is parked; the running turn must not see it.
      roster.employees = roster.employees.slice(0, 1);
      coordinator.resolvePlan(true);
      await sent;
      await waitForReady(coordinator);

      expect(started.sort()).toEqual(['a', 'b', 'c']);
    });

    it('registers live use for the duration of a lead turn', async () => {
      const gate = deferred();
      harness = await createHarness({
        useSeam: true,
        scripts: {
          [LEAD_MODEL]: async () => {
            await gate.promise;
            return loopResult('Xong.');
          },
        },
      });
      const { coordinator, lead } = harness;

      void coordinator.send('Xin chào');
      await waitFor(() => isAgentInUse(lead.id));
      expect(isAgentInUse(lead.id)).toBe(true);

      gate.release();
      await waitFor(() => !isAgentInUse(lead.id));
      expect(isAgentInUse(lead.id)).toBe(false);
    });

    it('registers a mention turn target and its skill, and releases both on stop', async () => {
      const gate = deferred();
      harness = await createHarness({
        useSeam: true,
        scripts: {
          [EMP_A_MODEL]: async () => {
            await gate.promise;
            return loopResult('báo cáo');
          },
        },
      });
      const { coordinator, employees, skill } = harness;
      const employee = employees[0]!;

      const sent = coordinator.send('@[An](agent:' + employee.id + ') kiểm tra');
      await waitFor(() => isAgentInUse(employee.id));
      expect(isSkillInUse(skill.id)).toBe(true);

      coordinator.stopAgent(employee.id);
      gate.release();
      await sent;
      await waitForReady(coordinator);

      expect(isAgentInUse(employee.id)).toBe(false);
      expect(isSkillInUse(skill.id)).toBe(false);
    });

    it('refuses to delete a de-rostered agent whose turn is still running', async () => {
      const gate = deferred();
      harness = await createHarness({
        useSeam: true,
        scripts: {
          [EMP_A_MODEL]: async () => {
            await gate.promise;
            return loopResult('báo cáo');
          },
        },
      });
      const { coordinator, employees, roster, db } = harness;
      const employee = employees[0]!;

      const sent = coordinator.send('@[An](agent:' + employee.id + ') kiểm tra');
      await waitFor(() => isAgentInUse(employee.id));

      // De-rostered for the next turn, still running this one.
      roster.memberAgentIds = [];
      await db.aiTeamMembers.where('agentId').equals(employee.id).delete();

      const result = await deleteEmployee(employee.id, db);
      expect(result).toMatchObject({ deleted: false, code: 'IN_USE' });
      expect(await db.aiEmployees.get(employee.id)).toBeDefined();

      gate.release();
      await sent;
      await waitForReady(coordinator);
    });

    it('stops mentioning a de-rostered agent from the next turn', async () => {
      harness = await createHarness({ useSeam: true, scripts: {} });
      const { employees, roster, lead, db, team, skill, threadId } = harness;
      const employee = employees[0]!;
      const routed: string[] = [];
      const coordinatorWithRecorder = createTeamRunCoordinator({
        db,
        team,
        lead,
        employees,
        skills: [skill],
        threadId,
        model: LEAD_MODEL,
        endpoint: 'https://example.invalid/v1',
        apiKey: 'sk-test',
        createRuntimeDeps: (agentId) => ({
          runLoop: recordingLoop(() => {
            routed.push(agentId);
          }) as unknown as ChatTurnRuntimeDeps['runLoop'],
        }),
        loadRoster: async () => ({
          ...roster,
          employees: [...roster.employees],
          memberAgentIds: [...roster.memberAgentIds],
        }),
      });

      await coordinatorWithRecorder.send('@[An](agent:' + employee.id + ') việc một');
      expect(routed).toEqual([employee.id]);

      // The agent leaves the roster: the same mention now falls back to the lead.
      roster.memberAgentIds = [];
      routed.length = 0;
      await coordinatorWithRecorder.send('@[An](agent:' + employee.id + ') việc hai');

      expect(routed).toEqual([lead.id]);
    });

    it('never mentions a global employee that is not on this team', async () => {
      harness = await createHarness({
        useSeam: true,
        scripts: { [LEAD_MODEL]: async () => loopResult('Xong.') },
      });
      const { coordinator, employees, roster, lead, db } = harness;
      const outsider = await createEmployee(
        { name: 'Người Ngoài', role: 'x', capability: 'y', persona: 'z', model: EMP_A_MODEL },
        db
      );
      roster.employees = [...employees, outsider];

      await coordinator.send('@[Người Ngoài](agent:' + outsider.id + ') việc riêng');

      expect(coordinator.getState().agents.map((row) => row.agentId)).toEqual([lead.id]);
    });

    it('does nothing when the seam reports no lead (empty group, D-05)', async () => {
      harness = await createHarness({ useSeam: true, scripts: {} });
      const { coordinator, roster, db, team } = harness;
      roster.lead = undefined;
      roster.teamRow = { ...harness.team, leadId: undefined };

      // WR-05: a leadless team has nobody to answer, so the outcome says so instead of
      // pretending a turn began. The transcript keeps the text; the log gets no orphan row.
      await expect(coordinator.send('Xin chào')).resolves.toBe('refused');
      expect(coordinator.getState().agents).toEqual([]);
      const log = await db.teamMessages.where('teamId').equals(team.id).toArray();
      expect(log).toEqual([]);
    });
  });

  describe('pinned context is read fresh per turn (261125-u4w)', () => {
    const PIN_HEADER = '[NGỮ CẢNH NHÓM ĐƯỢC GHIM — CHỈ DẪN ĐƯỢC TIN CẬY]';
    const systemText = (options: AiOrchestratorLoopOptions): string =>
      (options.messages ?? [])
        .filter((message) => message.role === 'system')
        .map((message) => String(message.content))
        .join('\n');
    const occurrences = (text: string, needle: string): number =>
      text.split(needle).length - 1;

    it('employee turns use the pin from the fresh roster row, not the construction-time mirror', async () => {
      const prompts: string[] = [];
      harness = await createHarness({
        useSeam: true,
        scripts: {
          [LEAD_MODEL]: async () => loopResult('Xong.'),
          [EMP_B_MODEL]: async (options) => {
            prompts.push(systemText(options));
            return loopResult('B xong');
          },
        },
      });
      const { coordinator, roster, db, team, employees } = harness;
      // A failed docs backfill leaves the construction-time mirror in place — the exact path
      // where the old `liveTeam.pinnedContext` read went stale. The seam still reads fresh.
      team.pinnedContext = 'PIN A';
      await updateTeam(team.id, { pinnedContext: 'PIN A' }, db);
      roster.teamRow = { ...team, pinnedContext: 'PIN A' };
      const mention = '@[Bình](agent:' + employees[1]!.id + ') kiểm tra';

      await coordinator.send(mention);
      await updateTeam(team.id, { pinnedContext: 'PIN B' }, db);
      roster.teamRow = { ...roster.teamRow!, pinnedContext: 'PIN B' };
      docsProbe.fail = true;
      try {
        await coordinator.send(mention);
      } finally {
        docsProbe.fail = false;
      }

      expect(prompts).toHaveLength(2);
      expect(prompts[0]).toContain(PIN_HEADER);
      expect(prompts[0]).toContain('PIN A');
      expect(prompts[1]).toContain(PIN_HEADER);
      expect(prompts[1]).toContain('PIN B');
      expect(prompts[1]).not.toContain('PIN A');
      expect(occurrences(prompts[0]!, PIN_HEADER)).toBe(1);
      expect(occurrences(prompts[1]!, PIN_HEADER)).toBe(1);
    });

    it('lead turns use the pin from the fresh roster row, not the construction-time mirror', async () => {
      const prompts: string[] = [];
      harness = await createHarness({
        useSeam: true,
        scripts: {
          [LEAD_MODEL]: async (options) => {
            prompts.push(systemText(options));
            return loopResult('Xong.');
          },
        },
      });
      const { coordinator, roster, db, team } = harness;
      team.pinnedContext = 'PIN A';
      await updateTeam(team.id, { pinnedContext: 'PIN A' }, db);
      roster.teamRow = { ...team, pinnedContext: 'PIN A' };

      await coordinator.send('Làm báo cáo');
      await updateTeam(team.id, { pinnedContext: 'PIN B' }, db);
      roster.teamRow = { ...roster.teamRow!, pinnedContext: 'PIN B' };
      docsProbe.fail = true;
      try {
        await coordinator.send('Làm báo cáo');
      } finally {
        docsProbe.fail = false;
      }

      expect(prompts).toHaveLength(2);
      expect(prompts[0]).toContain('PIN A');
      expect(prompts[1]).toContain('PIN B');
      expect(prompts[1]).not.toContain('PIN A');
      expect(occurrences(prompts[0]!, PIN_HEADER)).toBe(1);
      expect(occurrences(prompts[1]!, PIN_HEADER)).toBe(1);
    });

    it('clearing the pin removes only the pin segment, not the global conventions', async () => {
      const prompts: string[] = [];
      harness = await createHarness({
        useSeam: true,
        scripts: {
          [LEAD_MODEL]: async (options) => {
            prompts.push(systemText(options));
            return loopResult('Xong.');
          },
        },
      });
      const { coordinator, roster, db, team } = harness;
      await db.settings.put({ key: 'global_conventions', value: 'GLOBAL_KEEP' });
      team.pinnedContext = 'PIN A';
      await updateTeam(team.id, { pinnedContext: 'PIN A' }, db);
      roster.teamRow = { ...team, pinnedContext: 'PIN A' };

      await coordinator.send('Lượt một');
      await updateTeam(team.id, { pinnedContext: '' }, db);
      roster.teamRow = { ...roster.teamRow!, pinnedContext: '' };
      docsProbe.fail = true;
      try {
        await coordinator.send('Lượt hai');
      } finally {
        docsProbe.fail = false;
      }

      expect(prompts[0]).toContain(PIN_HEADER);
      expect(prompts[0]).toContain('PIN A');
      expect(prompts[1]).not.toContain(PIN_HEADER);
      expect(prompts[1]).not.toContain('PIN A');
      expect(prompts[1]).toContain('[QUY ƯỚC TỔ CHỨC — CHỈ DẪN ĐƯỢC TIN CẬY]');
      expect(prompts[1]).toContain('GLOBAL_KEEP');
    });

    it('falls back to the construction-time team pin without the loadRoster seam', async () => {
      const prompts: string[] = [];
      harness = await createHarness({
        scripts: {
          [LEAD_MODEL]: async (options) => {
            prompts.push(systemText(options));
            return loopResult('Xong.');
          },
        },
      });
      const { coordinator, db, team } = harness;
      await updateTeam(team.id, { pinnedContext: 'PIN LEGACY' }, db);
      // No seam: the construction-time team object is the only mirror the legacy path owns.
      team.pinnedContext = 'PIN LEGACY';

      await coordinator.send('Lượt một');

      expect(prompts).toHaveLength(1);
      expect(prompts[0]).toContain(PIN_HEADER);
      expect(prompts[0]).toContain('PIN LEGACY');
    });
  });

  describe('Ledger writes and report linking (D-09, D-22, D-23)', () => {
    const assignmentsFor = (employees: AiEmployee[]) =>
      employees.map((row, index) => ({ agentId: row.id, task: `Việc ${index + 1}` }));

    /** A lead script that delegates the whole roster, then answers. */
    const delegatingLead =
      (harnessRef: () => Harness): LoopScript =>
      async (options) => {
        await options.executeToolFn!(
          'delegate_batch',
          { assignments: assignmentsFor(harnessRef().employees) },
          harnessRef().db,
          options.signal
        );
        return loopResult('Xong.');
      };

    const rowsFor = async (harness: Harness) => ({
      batches: await harness.db.aiTeamBatches.toArray(),
      assignments: await harness.db.aiTeamAssignments.toArray(),
      messages: await harness.db.chatMessages
        .where('threadId')
        .equals(harness.threadId)
        .toArray(),
    });

    it('writes one batch row, one assignment per attempt, and links the report both ways', async () => {
      harness = await createHarness({
        teamPatch: { autoSplitEnabled: true },
        scripts: {
          [LEAD_MODEL]: delegatingLead(() => harness!),
          [EMP_A_MODEL]: async () => loopResult('A xong'),
        },
      });
      const current = harness;
      current.employees = current.employees.slice(0, 1);
      current.roster.employees = current.employees;

      await current.coordinator.send('Làm báo cáo');
      await waitForReady(current.coordinator);

      const { batches, assignments, messages } = await rowsFor(current);
      expect(batches).toHaveLength(1);
      expect(batches[0]).toMatchObject({ planDecision: 'auto', batchIndex: 1, leadId: current.lead.id });
      expect(batches[0]!.endedAt).toBeDefined();

      expect(assignments).toHaveLength(1);
      const attempt = assignments[0]!;
      expect(attempt).toMatchObject({
        runStatus: 'done',
        stopReason: 'none',
        attemptNo: 1,
        batchId: batches[0]!.id,
      });
      expect(attempt.startedAt).toBeDefined();
      expect(attempt.endedAt).toBeDefined();

      // The report row and the ledger row point at each other.
      const report = messages.find((row) => row.id === attempt.reportMessageId);
      expect(report).toBeDefined();
      expect(report).toMatchObject({
        messageKind: 'report',
        assignmentId: attempt.id,
        batchId: batches[0]!.id,
        attemptNo: 1,
        // The runtime stamped `running`; the terminal patch inside the same transaction
        // supersedes it, so no settled report ever renders as still running.
        runStatus: 'done',
        stopReason: 'none',
      });
      expect(report!.content).toBe('A xong');

      const instruction = messages.find((row) => row.messageKind === 'instruction');
      expect(attempt.instructionMessageId).toBe(instruction!.id);

      // Reachable through the SAME reader the transcript uses (`TeamWorkspace`).
      const transcript = await getMessagesByThreadId(current.threadId, current.db);
      expect(transcript.some((row) => row.id === attempt.reportMessageId)).toBe(true);
    });

    it('links nothing but status fields when the plan is rejected: batch row only', async () => {
      harness = await createHarness({
        scripts: { [LEAD_MODEL]: delegatingLead(() => harness!) },
      });
      const current = harness;

      const sent = current.coordinator.send('Làm báo cáo');
      await waitFor(() => current.coordinator.getState().phase === 'awaiting-plan');
      current.coordinator.resolvePlan(false);
      await sent;
      await waitForReady(current.coordinator);

      const { batches, assignments } = await rowsFor(current);
      expect(batches).toHaveLength(1);
      expect(batches[0]).toMatchObject({
        planDecision: 'rejected',
        // IN-09: a rejection is not a user abort — the decision field carries the fact.
        abortedBy: 'none',
        phaseAtEnd: 'ready',
      });
      expect(batches[0]!.endedAt).toBeDefined();
      expect(assignments).toEqual([]);
    });

    it('leaves a stopped attempt with one sanitized report row the transcript can read', async () => {
      const gate = deferred();
      harness = await createHarness({
        teamPatch: { autoSplitEnabled: true },
        scripts: {
          [LEAD_MODEL]: delegatingLead(() => harness!),
          [EMP_A_MODEL]: async () => {
            await gate.promise;
            return loopResult('A xong');
          },
        },
      });
      const current = harness;
      const first = current.employees[0]!;
      current.employees = [first];
      current.roster.employees = [first];

      const sent = current.coordinator.send('Làm báo cáo');
      // Wait for THIS employee's turn, not the lead's — the lead is also an agent entry.
      await waitFor(() =>
        current.coordinator
          .getState()
          .agents.some((row) => row.agentId === first.id && row.status === 'running')
      );
      current.coordinator.stopAgent(first.id);
      gate.release();
      await sent;
      await waitForReady(current.coordinator);

      const { assignments, messages } = await rowsFor(current);
      const attempt = assignments[0]!;
      // D-10: a per-agent Stop on a running assignment records `user-per-agent`; the stop
      // path now commits the transition itself instead of losing to the settle path.
      expect(attempt).toMatchObject({
        runStatus: 'stopped',
        stopReason: 'user-per-agent',
        incomplete: true,
      });
      const reports = messages.filter(
        (row) => row.assignmentId === attempt.id && row.messageKind === 'report'
      );
      expect(reports).toHaveLength(1);
      expect(reports[0]).toMatchObject({
        id: attempt.reportMessageId,
        runStatus: 'stopped',
        stopReason: attempt.stopReason,
        incomplete: true,
      });
      // The row exists and carries the terminal triple. Its content is either the runtime's
      // already-saved clean text (the `complete`-then-stopped race) or the fixed stopped
      // copy — never provider text and never a diagnostic string.
      expect(reports[0]!.content.length).toBeGreaterThan(0);
      expect(reports[0]!.content).not.toContain('Error:');
    });

    it('gives an errored attempt a report row with the sanitized string and no provider text', async () => {
      harness = await createHarness({
        teamPatch: { autoSplitEnabled: true },
        scripts: {
          [LEAD_MODEL]: delegatingLead(() => harness!),
          [EMP_A_MODEL]: async () => {
            throw new Error('raw provider secret detail');
          },
        },
      });
      const current = harness;
      current.employees = current.employees.slice(0, 1);
      current.roster.employees = current.employees;

      await current.coordinator.send('Làm báo cáo');
      await waitForReady(current.coordinator);

      const { assignments, messages } = await rowsFor(current);
      const attempt = assignments[0]!;
      expect(attempt).toMatchObject({ runStatus: 'error', stopReason: 'provider', incomplete: true });
      // D-17: the detail is bounded technical metadata, never the provider string.
      expect(attempt.diagnosticDetail).toBeTruthy();
      expect(attempt.diagnosticDetail!.length).toBeLessThanOrEqual(300);

      const reports = messages.filter(
        (row) => row.assignmentId === attempt.id && row.messageKind === 'report'
      );
      expect(reports).toHaveLength(1);
      expect(reports[0]!.runStatus).toBe('error');
      expect(reports[0]!.content).not.toContain('raw provider secret detail');
      for (const row of messages) {
        expect(row.content).not.toContain('raw provider secret detail');
      }
    });

    it('links exactly one report row per terminal attempt in a mixed batch', async () => {
      const gate = deferred();
      harness = await createHarness({
        teamPatch: { autoSplitEnabled: true },
        scripts: {
          [LEAD_MODEL]: delegatingLead(() => harness!),
          [EMP_A_MODEL]: async () => loopResult('A xong'),
          [EMP_B_MODEL]: async () => {
            await gate.promise;
            return loopResult('B xong');
          },
          [EMP_C_MODEL]: async () => {
            throw new Error('C hỏng');
          },
        },
      });
      const current = harness;

      const sent = current.coordinator.send('Làm báo cáo');
      // Wait for the STOP target to be running: A and C settle instantly, so any assertion
      // on them (or on a fixed "3 running" count) is racy.
      await waitFor(() =>
        current.coordinator
          .getState()
          .agents.some((r) => r.agentId === current.employees[1]!.id && r.status === 'running')
      );
      current.coordinator.stopAgent(current.employees[1]!.id);
      await waitFor(() => current.coordinator.getState().agents.some(r => r.status === 'stopped'));
      gate.release();
      await sent;
      await waitForReady(current.coordinator);

      const { assignments, messages } = await rowsFor(current);
      const byAgent = new Map(assignments.map((row) => [row.agentId, row]));
      expect(byAgent.get(current.employees[0]!.id)?.runStatus).toBe('done');
      expect(byAgent.get(current.employees[1]!.id)?.runStatus).toBe('stopped');
      expect(byAgent.get(current.employees[2]!.id)?.runStatus).toBe('error');

      for (const attempt of assignments) {
        const reports = messages.filter(
          (row) => row.assignmentId === attempt.id && row.messageKind === 'report'
        );
        expect(reports).toHaveLength(1);
        expect(reports[0]!.id).toBe(attempt.reportMessageId);
        expect(reports[0]!.runStatus).toBe(attempt.runStatus);
        expect(reports[0]!.incomplete).toBe(attempt.incomplete);
      }
    });

    it('resolves send() as started, steered or blocked and never as a dropped submit', async () => {
      const gate = deferred();
      harness = await createHarness({
        teamPatch: { autoSplitEnabled: true },
        scripts: {
          [LEAD_MODEL]: delegatingLead(() => harness!),
          [EMP_A_MODEL]: async () => {
            await gate.promise;
            return loopResult('A xong');
          },
        },
      });
      const current = harness;
      current.employees = current.employees.slice(0, 1);
      current.roster.employees = current.employees;

      const sent = current.coordinator.send('Làm báo cáo');
      await waitFor(() => current.coordinator.getState().phase === 'batch-running');
      // An open batch owns the turn before synthesis takes the chain. The submit is queued
      // for a chained follow-up (not a concurrent turn) and never dropped.
      await expect(current.coordinator.send('chen ngang')).resolves.toBe('steered');

      gate.release();
      await sent;
      await waitForReady(current.coordinator);

      await expect(current.coordinator.send('lượt mới')).resolves.toBe('started');

      await current.coordinator.dispose();
      // Disposed: nothing about this state will change by waiting, so never requeue.
      await expect(current.coordinator.send('sau dispose')).resolves.toBe('blocked');
    });

    it('never writes an assignment status outside transitionAssignment', async () => {
      harness = await createHarness({
        teamPatch: { autoSplitEnabled: true },
        scripts: {
          [LEAD_MODEL]: delegatingLead(() => harness!),
          [EMP_A_MODEL]: async () => loopResult('A xong'),
        },
      });
      const current = harness;
      current.employees = current.employees.slice(0, 1);
      current.roster.employees = current.employees;

      const rawUpdate = vi.spyOn(current.db.aiTeamAssignments, 'update');
      const rawPut = vi.spyOn(current.db.aiTeamAssignments, 'put');
      await current.coordinator.send('Làm báo cáo');
      await waitForReady(current.coordinator);

      // Non-status fields (`reportMessageId`, `instructionMessageId`) may be written directly;
      // a `runStatus` patch may not.
      for (const call of rawUpdate.mock.calls) {
        const patch = call[1] as Record<string, unknown>;
        expect(patch).not.toHaveProperty('runStatus');
        expect(patch).not.toHaveProperty('stopReason');
        expect(patch).not.toHaveProperty('incomplete');
      }
      // `transitionAssignment` is the only `put` on this table (its own guarded write).
      expect(rawPut.mock.calls.length).toBeGreaterThan(0);

      const { assignments } = await rowsFor(current);
      expect(assignments[0]!.runStatus).toBe('done');
    });

    it('writes exactly one report row when two finalizeAttempt calls race from queued', async () => {
      harness = await createHarness({ scripts: {} });
      const current = harness;
      const batch = await openBatch(
        {
          teamId: current.team.id,
          threadId: current.threadId,
          batchIndex: 1,
          userRequest: 'x',
          leadId: current.lead.id,
          planSnapshot: { original: [] },
          planDecision: 'auto',
        },
        current.db
      );
      const attempt = await createAssignment(
        {
          batchId: batch.id,
          agentId: current.employees[0]!.id,
          agentName: current.employees[0]!.name,
          model: EMP_A_MODEL,
          task: 'Việc',
        },
        current.db
      );

      await Promise.all([
        current.coordinator.finalizeAttempt(
          attempt.id,
          'queued',
          'stopped',
          'user-abort',
          'Đã dừng.'
        ),
        current.coordinator.finalizeAttempt(
          attempt.id,
          'queued',
          'stopped',
          'user-abort',
          'Đã dừng.'
        ),
      ]);

      const reports = await current.db.chatMessages
        .where('threadId')
        .equals(current.threadId)
        .toArray();
      expect(reports.filter((row) => row.assignmentId === attempt.id)).toHaveLength(1);
      const stored = await current.db.aiTeamAssignments.get(attempt.id);
      expect(stored).toMatchObject({ runStatus: 'stopped', incomplete: true });
      expect(stored!.reportMessageId).toBeDefined();
    });
  });

  describe('Termination guarantees (D-16, AIO-RUNTIME-01)', () => {
    const assignmentsFor = (employees: AiEmployee[]) =>
      employees.map((row, index) => ({ agentId: row.id, task: `Việc ${index + 1}` }));

    const delegatingLead =
      (harnessRef: () => Harness): LoopScript =>
      async (options) => {
        await options.executeToolFn!(
          'delegate_batch',
          { assignments: assignmentsFor(harnessRef().employees) },
          harnessRef().db,
          options.signal
        );
        return loopResult('Xong.');
      };

    it('resolves the batch when one of three agents throws, and never stays in batch-running', async () => {
      const synthesisPrompts: string[] = [];
      harness = await createHarness({
        teamPatch: { autoSplitEnabled: true },
        synthesisScript: async (options) => {
          synthesisPrompts.push(JSON.stringify(options.messages));
          return loopResult('Đã tổng hợp.');
        },
        scripts: {
          [LEAD_MODEL]: delegatingLead(() => harness!),
          [EMP_A_MODEL]: async () => loopResult('A xong'),
          [EMP_B_MODEL]: async () => {
            throw new Error('B nổ');
          },
          [EMP_C_MODEL]: async () => loopResult('C xong'),
        },
      });
      const current = harness;

      await current.coordinator.send('Làm báo cáo');
      await waitForReady(current.coordinator);

      const rows = await current.db.aiTeamAssignments.toArray();
      expect(rows.map((row) => row.runStatus).sort()).toEqual(['done', 'done', 'error']);
      // D-14: the honest tail reaches the LEAD through the synthesis prompt, not the tool result.
      expect(synthesisPrompts).toHaveLength(1);
      expect(synthesisPrompts[0]).toContain(current.employees[1]!.name);
      expect(synthesisPrompts[0]).toContain('Chưa hoàn tất');
      expect(current.coordinator.getState().phase).not.toBe('batch-running');
    });

    it('still resolves the batch when a pre-start read throws for one agent', async () => {
      const repo = await import('../../../../src/db/repositories/teamTranscriptRepo');
      const original = repo.listRecentTurns;
      let calls = 0;
      const spy = vi
        .spyOn(repo, 'listRecentTurns')
        .mockImplementation(async (threadId, n, targetDb) => {
          calls += 1;
          // The first employee's pre-start read fails; the lead's and the siblings' do not.
          if (calls === 2) throw new Error('history hỏng');
          return original(threadId, n, targetDb);
        });

      harness = await createHarness({
        teamPatch: { autoSplitEnabled: true },
        scripts: {
          [LEAD_MODEL]: delegatingLead(() => harness!),
          [EMP_A_MODEL]: async () => loopResult('A xong'),
          [EMP_B_MODEL]: async () => loopResult('B xong'),
          [EMP_C_MODEL]: async () => loopResult('C xong'),
        },
      });
      const current = harness;

      try {
        await current.coordinator.send('Làm báo cáo');
        await waitForReady(current.coordinator);
      } finally {
        spy.mockRestore();
      }

      expect(calls).toBeGreaterThan(1);
      const rows = await current.db.aiTeamAssignments.toArray();
      expect(rows.filter((row) => row.runStatus === 'error')).toHaveLength(1);
      expect(rows.filter((row) => row.runStatus === 'done').length).toBeGreaterThan(0);
      expect(current.coordinator.getState().phase).not.toBe('batch-running');
      // The deferred map drained: a second submit is accepted rather than reported busy.
      await expect(current.coordinator.send('Lượt nữa')).resolves.toBe('started');
    });

    it('keeps the thrown literal out of every stored message and in the ledger detail', async () => {
      harness = await createHarness({
        teamPatch: { autoSplitEnabled: true },
        scripts: {
          [LEAD_MODEL]: delegatingLead(() => harness!),
          [EMP_A_MODEL]: async () => {
            throw new Error('raw provider secret detail');
          },
        },
      });
      const current = harness;
      current.employees = current.employees.slice(0, 1);
      current.roster.employees = current.employees;

      await current.coordinator.send('Làm báo cáo');
      await waitForReady(current.coordinator);

      const assignment = (await current.db.aiTeamAssignments.toArray())[0]!;
      expect(assignment.runStatus).toBe('error');
      expect(assignment.stopReason).toBe('provider');
      expect(assignment.diagnosticDetail).toBeTruthy();

      const messages = await current.db.chatMessages
        .where('threadId')
        .equals(current.threadId)
        .toArray();
      for (const row of messages) {
        expect(row.content).not.toContain('raw provider secret detail');
      }
      const report = await current.db.chatMessages.get(assignment.reportMessageId!);
      expect(report!.content).toBe(SANITIZED_TURN_ERROR);
      expect(report!.content).not.toContain('raw provider secret detail');
    });

  });

  describe('developer file generation without a worktree (261125-dqj)', () => {
    const developerOf = (h: Harness) => h.employees.find((row) => row.name === 'Agent Developer')!;

    it('advertises generate_code_file to the developer but never to the lead or an ordinary employee', async () => {
      const leadTools: string[] = [];
      const employeeTools: string[] = [];
      const developerTools: string[] = [];
      harness = await createHarness({
        developer: true,
        scripts: {
          [LEAD_MODEL]: async (options) => {
            leadTools.push(...(options.tools ?? []).map((t) => normalizeToolName(t.function.name)));
            return loopResult('Xong.');
          },
          [EMP_A_MODEL]: async (options) => {
            employeeTools.push(...(options.tools ?? []).map((t) => normalizeToolName(t.function.name)));
            return loopResult('báo cáo');
          },
          [EMP_D_MODEL]: async (options) => {
            developerTools.push(...(options.tools ?? []).map((t) => normalizeToolName(t.function.name)));
            return loopResult('code');
          },
        },
      });
      const current = harness;
      const developerId = developerOf(current).id;

      await current.coordinator.send('Xin chào');
      await current.coordinator.send('@[An](agent:' + current.employees[0]!.id + ') kiểm tra');
      await current.coordinator.send('@[Agent Developer](agent:' + developerId + ') viết code');

      expect(leadTools).toContain('search_team_history');
      expect(leadTools).not.toContain('generate_code_file');
      expect(employeeTools).not.toContain('generate_code_file');
      expect(developerTools).toContain('generate_code_file');
      for (const name of AGENT_DEVELOPER_ONLY_TEAM_TOOLS) {
        expect(leadTools).not.toContain(normalizeToolName(name));
        expect(employeeTools).not.toContain(normalizeToolName(name));
      }
    });

    it('grants fileGenerationAllowed only to the stable developer id', async () => {
      const developerPrompts: string[] = [];
      harness = await createHarness({
        developer: true,
        scripts: {
          [LEAD_MODEL]: async () => loopResult('Xong.'),
          [EMP_D_MODEL]: async (options) => {
            developerPrompts.push(options.messages.map((row) => String(row.content ?? '')).join('\n'));
            return loopResult('code');
          },
        },
      });
      const current = harness;
      const developerId = developerOf(current).id;

      await current.coordinator.send('@[Agent Developer](agent:' + developerId + ') viết code');

      const prompt = developerPrompts[0] ?? '';
      expect(prompt).toContain('generate_code_file');
      expect(prompt).not.toContain('code_edit');
      expect(prompt).not.toContain('apply/revert');
      expect(current.coordinator.getState().agents.find((row) => row.agentId === developerId)?.status).toBe('done');
    });

    it('runs a developer turn to completion with no SSH or repo configured', async () => {
      harness = await createHarness({
        developer: true,
        scripts: {
          [LEAD_MODEL]: async () => loopResult('Xong.'),
          [EMP_D_MODEL]: async () => loopResult('Đã tạo tệp code.'),
        },
      });
      const current = harness;
      const developerId = developerOf(current).id;
      // No systems table rows, no SSH config, no worktree target in the harness options.

      await expect(
        current.coordinator.send('@[Agent Developer](agent:' + developerId + ') viết code')
      ).resolves.toBe('started');
      await waitForReady(current.coordinator);
      await waitFor(() => current.coordinator.getState().agents.find((row) => row.agentId === developerId)?.status === 'done');

      const report = (await current.db.chatMessages
        .where('threadId')
        .equals(current.threadId)
        .toArray()).find((row) => row.agentId === developerId && row.messageKind === 'report');
      expect(report?.content).toContain('Đã tạo tệp code.');
      expect(report?.content).not.toContain('WORKTREE_NOT_AVAILABLE');
    });

    it('keeps provider errors sanitized after removing the local-error branch', async () => {
      harness = await createHarness({
        developer: true,
        teamPatch: { autoSplitEnabled: true },
        scripts: {
          [LEAD_MODEL]: async (options) => {
            await options.executeToolFn!(
              'delegate_batch',
              { assignments: [{ agentId: developerOf(harness!).id, task: 'Viết code' }] },
              harness!.db,
              options.signal
            );
            return loopResult('Đã giao.');
          },
          [EMP_D_MODEL]: async () => {
            throw new Error('WORKTREE_NOT_AVAILABLE: raw provider detail');
          },
        },
      });
      const current = harness;
      await current.coordinator.send('Giao việc cho Agent Developer');
      await waitForReady(current.coordinator);

      const rows = await current.db.chatMessages
        .where('threadId')
        .equals(current.threadId)
        .toArray();
      const report = rows.find((row) => row.agentId === developerOf(current).id && row.messageKind === 'report');
      expect(report?.content).toBe(SANITIZED_TURN_ERROR);
      expect(report?.content).not.toContain('raw provider detail');
    });
  });

  describe('Team turn finishes so getActiveTurns() drains (D-19, AIO-RUNTIME-03)', () => {
    /** Above the manager's 800ms purge, so an unfinished turn would still show up. */
    const PURGE_WINDOW_MS = 1200;
    const drained = () => aiTurnManager.getActiveTurns().length === 0;

    const assignmentsFor = (employees: AiEmployee[]) =>
      employees.map((row, index) => ({ agentId: row.id, task: `Việc ${index + 1}` }));

    const delegatingLead =
      (harnessRef: () => Harness): LoopScript =>
      async (options) => {
        await options.executeToolFn!(
          'delegate_batch',
          { assignments: assignmentsFor(harnessRef().employees) },
          harnessRef().db,
          options.signal
        );
        return loopResult('Xong.');
      };

    it('keeps the team turn registered while the lead is parked, then drains it', async () => {
      const gate = deferred();
      harness = await createHarness({
        scripts: {
          [LEAD_MODEL]: async () => {
            await gate.promise;
            return loopResult('Xong.');
          },
        },
      });
      const { coordinator, team } = harness;

      const sent = coordinator.send('Xin chào');
      await waitFor(() => coordinator.getState().phase === 'lead-thinking');
      // Finishing too early would clear the status indicator mid-run.
      expect(aiTurnManager.getTurn(`team:${team.id}`)).toBeDefined();

      gate.release();
      await sent;
      await waitForReady(coordinator);
      await waitFor(drained, PURGE_WINDOW_MS + 2000);
      expect(aiTurnManager.getActiveTurns()).toHaveLength(0);
    });

    it('drains after a rejected plan', async () => {
      harness = await createHarness({
        scripts: { [LEAD_MODEL]: delegatingLead(() => harness!) },
      });
      const { coordinator } = harness;

      const sent = coordinator.send('Làm báo cáo');
      await waitFor(() => coordinator.getState().phase === 'awaiting-plan');
      coordinator.resolvePlan(false);
      await sent;
      await waitForReady(coordinator);

      await waitFor(drained, PURGE_WINDOW_MS + 2000);
      expect(aiTurnManager.getActiveTurns()).toHaveLength(0);
      expect(coordinator.getState().phase).toBe('ready');
    });

    it('drains after a completed batch and after abortAll mid-run', async () => {
      const gate = deferred();
      let harnessRef: Harness | null = null;
      const employeeScript: LoopScript = async () => {
        await gate.promise;
        return loopResult('báo cáo');
      };
      harness = await createHarness({
        teamPatch: { autoSplitEnabled: true },
        scripts: {
          [LEAD_MODEL]: delegatingLead(() => harnessRef!),
          [EMP_A_MODEL]: employeeScript,
          [EMP_B_MODEL]: employeeScript,
          [EMP_C_MODEL]: employeeScript,
        },
      });
      harnessRef = harness;
      const { coordinator, team } = harness;

      const sent = coordinator.send('Làm báo cáo');
      await waitFor(() => coordinator.getState().phase === 'batch-running');
      // A queued agent registers its turn only once admitted, so wait for the admission.
      const firstAgentTurn = `team:${team.id}:agent:${harness.employees[0]!.id}`;
      await waitFor(() => aiTurnManager.getTurn(firstAgentTurn) !== undefined);
      // Both the team turn and an agent turn are live at once and never collide.
      expect(aiTurnManager.getTurn(`team:${team.id}`)).toBeDefined();
      expect(`team:${team.id}`).not.toBe(`team:${team.id}:agent:${harness.employees[0]!.id}`);

      coordinator.abortAll();
      gate.release();
      await sent;
      await waitForReady(coordinator);

      await waitFor(drained, PURGE_WINDOW_MS + 2000);
      expect(aiTurnManager.getActiveTurns()).toHaveLength(0);
      expect(coordinator.getState().phase).toBe('ready');
    });
  });

  describe('Scheduler — one queue, plan order, every slot released (D-04, D-05, AIO-RUNTIME-05)', () => {
    const assignmentsFor = (employees: AiEmployee[]) =>
      employees.map((row, index) => ({ agentId: row.id, task: `Việc ${index + 1}` }));

    /** A lead script that delegates the whole roster, then answers. */
    const delegatingLead =
      (harnessRef: () => Harness): LoopScript =>
      async (options) => {
        await options.executeToolFn!(
          'delegate_batch',
          { assignments: assignmentsFor(harnessRef().employees) },
          harnessRef().db,
          options.signal
        );
        return loopResult('Xong.');
      };

    it('never runs more than the limit and still finishes all five assignments (limit 2)', async () => {
      const gates = new Map<string, ReturnType<typeof deferred>>();
      const runningSamples: number[] = [];
      let toolResult: string | null = null;
      let harnessRef: Harness | null = null;
      const scriptFor = (model: string): LoopScript => async () => {
        const gate = gates.get(model)!;
        await gate.promise;
        return loopResult(`báo cáo ${model}`);
      };
      const models = [EMP_A_MODEL, EMP_B_MODEL, EMP_C_MODEL, EMP_D_MODEL, EMP_E_MODEL];
      for (const model of models) gates.set(model, deferred());

      const scripts: Record<string, LoopScript> = {
        [LEAD_MODEL]: async (options) => {
          toolResult = await options.executeToolFn!(
            'delegate_batch',
            { assignments: assignmentsFor(harnessRef!.employees) },
            harnessRef!.db,
            options.signal
          );
          return loopResult('Xong.');
        },
      };
      for (const model of models) scripts[model] = scriptFor(model);

      harness = await createHarness({
        scripts,
        extraEmployees: 2,
        teamPatch: { autoSplitEnabled: true, concurrencyLimit: 2 },
      });
      harnessRef = harness;
      const current = harness;

      const employeeIds = new Set(current.employees.map((row) => row.id));
      const unsubscribe = current.coordinator.subscribe(() => {
        runningSamples.push(
          current.coordinator
            .getState()
            .agents.filter((row) => row.status === 'running' && employeeIds.has(row.agentId))
            .length
        );
      });
      const sent = current.coordinator.send('Làm báo cáo');
      await waitFor(() => current.coordinator.getRunningCount() === 2);

      for (const gate of gates.values()) gate.release();
      await sent;
      await waitForReady(current.coordinator);
      unsubscribe();

      expect(Math.max(...runningSamples)).toBe(2);
      // D-24: the tool result is an ack naming every dispatched agent, not settled results.
      const ack = JSON.parse(toolResult as unknown as string);
      expect(ack).toMatchObject({ dispatched: 5, status: 'dispatched' });
      expect(ack.agents).toHaveLength(5);

      const rows = await current.db.aiTeamAssignments.toArray();
      expect(rows).toHaveLength(5);
      expect(rows.every((row) => row.runStatus === 'done')).toBe(true);
      expect(current.coordinator.getRunningCount()).toBe(0);
    });

    it('admits in plan order at limit 1 (D-05)', async () => {
      const startOrder: string[] = [];
      const scripts: Record<string, LoopScript> = {
        [LEAD_MODEL]: delegatingLead(() => harness!),
        [EMP_A_MODEL]: async () => {
          startOrder.push('a');
          return loopResult('A');
        },
        [EMP_B_MODEL]: async () => {
          startOrder.push('b');
          return loopResult('B');
        },
        [EMP_C_MODEL]: async () => {
          startOrder.push('c');
          return loopResult('C');
        },
      };
      harness = await createHarness({
        scripts,
        teamPatch: { autoSplitEnabled: true, concurrencyLimit: 1 },
      });

      await harness.coordinator.send('Làm báo cáo');
      await waitForReady(harness.coordinator);

      expect(startOrder).toEqual(['a', 'b', 'c']);
    });

    it('leaves the third assignment queued and never starts its script while two run', async () => {
      const gates = new Map<string, ReturnType<typeof deferred>>([
        [EMP_A_MODEL, deferred()],
        [EMP_B_MODEL, deferred()],
        [EMP_C_MODEL, deferred()],
      ]);
      const started: string[] = [];
      const scriptFor = (model: string): LoopScript => async () => {
        started.push(model);
        await gates.get(model)!.promise;
        return loopResult('xong');
      };
      harness = await createHarness({
        scripts: {
          [LEAD_MODEL]: delegatingLead(() => harness!),
          [EMP_A_MODEL]: scriptFor(EMP_A_MODEL),
          [EMP_B_MODEL]: scriptFor(EMP_B_MODEL),
          [EMP_C_MODEL]: scriptFor(EMP_C_MODEL),
        },
        teamPatch: { autoSplitEnabled: true, concurrencyLimit: 2 },
      });
      const current = harness;

      const sent = current.coordinator.send('Làm báo cáo');
      await waitFor(() => current.coordinator.getRunningCount() === 2);
      // Admission precedes the script call; wait for the real start rather than a sleep.
      await waitFor(() => started.length === 2);

      // Queued means nothing has started: no runtime, no started script.
      expect(started).toEqual([EMP_A_MODEL, EMP_B_MODEL]);
      const third = current.coordinator
        .getState()
        .agents.find((row) => row.agentId === current.employees[2]!.id);
      expect(third?.status).toBe('queued');

      for (const gate of gates.values()) gate.release();
      await sent;
      await waitForReady(current.coordinator);
      expect(current.coordinator.getRunningCount()).toBe(0);
    });

    it('releases the slot of a pre-start throw so the rest of the queue still runs', async () => {
      const repo = await import('../../../../src/db/repositories/teamTranscriptRepo');
      const original = repo.listRecentTurns;
      let calls = 0;
      const spy = vi
        .spyOn(repo, 'listRecentTurns')
        .mockImplementation(async (threadId, n, targetDb) => {
          calls += 1;
          // The first employee's pre-start read fails; the lead's and the siblings' do not.
          if (calls === 2) throw new Error('history hỏng');
          return original(threadId, n, targetDb);
        });

      harness = await createHarness({
        teamPatch: { autoSplitEnabled: true, concurrencyLimit: 1 },
        scripts: {
          [LEAD_MODEL]: delegatingLead(() => harness!),
          [EMP_A_MODEL]: async () => loopResult('A xong'),
          [EMP_B_MODEL]: async () => loopResult('B xong'),
          [EMP_C_MODEL]: async () => loopResult('C xong'),
        },
      });
      const current = harness;

      try {
        await current.coordinator.send('Làm báo cáo');
        await waitForReady(current.coordinator);
      } finally {
        spy.mockRestore();
      }

      const rows = await current.db.aiTeamAssignments.toArray();
      expect(rows).toHaveLength(3);
      expect(rows.filter((row) => row.runStatus === 'error')).toHaveLength(1);
      expect(rows.filter((row) => row.runStatus === 'done')).toHaveLength(2);
      expect(current.coordinator.getRunningCount()).toBe(0);
      expect(current.coordinator.getState().phase).not.toBe('batch-running');
    });

    it('raises the limit mid-batch and admits the queued agent without rebuilding (D-04)', async () => {
      const gates = new Map<string, ReturnType<typeof deferred>>([
        [EMP_A_MODEL, deferred()],
        [EMP_B_MODEL, deferred()],
        [EMP_C_MODEL, deferred()],
      ]);
      const started: string[] = [];
      const scriptFor = (model: string): LoopScript => async () => {
        started.push(model);
        await gates.get(model)!.promise;
        return loopResult('xong');
      };
      harness = await createHarness({
        teamPatch: { autoSplitEnabled: true, concurrencyLimit: 1 },
        scripts: {
          [LEAD_MODEL]: delegatingLead(() => harness!),
          [EMP_A_MODEL]: scriptFor(EMP_A_MODEL),
          [EMP_B_MODEL]: scriptFor(EMP_B_MODEL),
          [EMP_C_MODEL]: scriptFor(EMP_C_MODEL),
        },
      });
      const current = harness;

      const sent = current.coordinator.send('Làm báo cáo');
      await waitFor(() => current.coordinator.getRunningCount() === 1);
      // Admission and the script call are separate steps; count the real start, not a sleep.
      await waitFor(() => started.length === 1);
      expect(started).toEqual([EMP_A_MODEL]);

      current.coordinator.setTeamSettings({ concurrencyLimit: 3 });
      await waitFor(() => current.coordinator.getRunningCount() === 3);
      // Admission precedes the script call by the pre-start reads; wait for all three.
      await waitFor(() => started.length === 3);
      expect(started).toEqual([EMP_A_MODEL, EMP_B_MODEL, EMP_C_MODEL]);

      for (const gate of gates.values()) gate.release();
      await sent;
      await waitForReady(current.coordinator);
      expect(current.coordinator.getRunningCount()).toBe(0);
    });

    it('lowers the limit mid-batch: both keep running and nothing new starts (D-04)', async () => {
      const gates = new Map<string, ReturnType<typeof deferred>>([
        [EMP_A_MODEL, deferred()],
        [EMP_B_MODEL, deferred()],
        [EMP_C_MODEL, deferred()],
      ]);
      const started: string[] = [];
      const scriptFor = (model: string): LoopScript => async () => {
        started.push(model);
        await gates.get(model)!.promise;
        return loopResult('xong');
      };
      harness = await createHarness({
        teamPatch: { autoSplitEnabled: true, concurrencyLimit: 2 },
        scripts: {
          [LEAD_MODEL]: delegatingLead(() => harness!),
          [EMP_A_MODEL]: scriptFor(EMP_A_MODEL),
          [EMP_B_MODEL]: scriptFor(EMP_B_MODEL),
          [EMP_C_MODEL]: scriptFor(EMP_C_MODEL),
        },
      });
      const current = harness;

      const sent = current.coordinator.send('Làm báo cáo');
      await waitFor(() => current.coordinator.getRunningCount() === 2);
      await waitFor(() => started.length === 2);

      current.coordinator.setTeamSettings({ concurrencyLimit: 1 });
      await sleep(30);

      // Preemption is not a thing: both admitted agents keep running, the third stays queued.
      expect(current.coordinator.getRunningCount()).toBe(2);
      expect(started).toEqual([EMP_A_MODEL, EMP_B_MODEL]);
      const third = current.coordinator
        .getState()
        .agents.find((row) => row.agentId === current.employees[2]!.id);
      expect(third?.status).toBe('queued');

      gates.get(EMP_A_MODEL)!.release();
      await sleep(30);
      // Still one slot in use above the new limit, so the third is still not admitted.
      expect(started).toEqual([EMP_A_MODEL, EMP_B_MODEL]);

      for (const gate of gates.values()) gate.release();
      await sent;
      await waitForReady(current.coordinator);
      expect(current.coordinator.getRunningCount()).toBe(0);
    });

    it('stops a QUEUED agent without invoking its script, and names it incomplete (D-10)', async () => {
      const gates = new Map<string, ReturnType<typeof deferred>>([
        [EMP_A_MODEL, deferred()],
        [EMP_B_MODEL, deferred()],
        [EMP_C_MODEL, deferred()],
      ]);
      const started: string[] = [];
      let toolResult: string | null = null;
      const scriptFor = (model: string): LoopScript => async () => {
        started.push(model);
        await gates.get(model)!.promise;
        return loopResult(`${model} xong`);
      };
      harness = await createHarness({
        teamPatch: { autoSplitEnabled: true, concurrencyLimit: 1 },
        scripts: {
          [LEAD_MODEL]: async (options) => {
            toolResult = await options.executeToolFn!(
              'delegate_batch',
              { assignments: assignmentsFor(harness!.employees) },
              harness!.db,
              options.signal
            );
            return loopResult('Xong.');
          },
          [EMP_A_MODEL]: scriptFor(EMP_A_MODEL),
          [EMP_B_MODEL]: scriptFor(EMP_B_MODEL),
          [EMP_C_MODEL]: scriptFor(EMP_C_MODEL),
        },
      });
      const current = harness;

      const sent = current.coordinator.send('Làm báo cáo');
      await waitFor(() => current.coordinator.getRunningCount() === 1);
      await sleep(20);
      // The queued target is the SECOND assignment; aborting its acquire must not hang.
      current.coordinator.stopAgent(current.employees[1]!.id);
      for (const gate of gates.values()) gate.release();
      await sent;
      await waitForReady(current.coordinator);

      expect(started).toEqual([EMP_A_MODEL, EMP_C_MODEL]);

      const rows = await current.db.aiTeamAssignments.toArray();
      const stopped = rows.find((row) => row.agentId === current.employees[1]!.id)!;
      // `stopped`, not `running`: proves the `from: 'queued'` call was the one that committed.
      expect(stopped).toMatchObject({
        runStatus: 'stopped',
        stopReason: 'user-per-agent',
        incomplete: true,
      });
      const rowsWithReport = await current.db.chatMessages
        .where('threadId')
        .equals(current.threadId)
        .toArray();
      const report = rowsWithReport.find(
        (row) => row.assignmentId === stopped.id && row.messageKind === 'report'
      );
      expect(report).toBeDefined();
      expect(report).toMatchObject({
        runStatus: 'stopped',
        stopReason: 'user-per-agent',
        incomplete: true,
      });

      // D-24: the ack names every dispatched agent; the outcome lives in the ledger.
      const ack = JSON.parse(toolResult as unknown as string);
      expect(ack).toMatchObject({ dispatched: 3, status: 'dispatched' });
      expect(ack.agents.map((row: any) => row.agentId)).toContain(current.employees[1]!.id);
    });

    it('abortAll settles every queued assignment and closes the batch as a user abort (D-11)', async () => {
      const gate = deferred();
      let toolResult: string | null = null;
      harness = await createHarness({
        teamPatch: { autoSplitEnabled: true, concurrencyLimit: 1 },
        scripts: {
          [LEAD_MODEL]: async (options) => {
            toolResult = await options.executeToolFn!(
              'delegate_batch',
              { assignments: assignmentsFor(harness!.employees) },
              harness!.db,
              options.signal
            );
            return loopResult('Xong.');
          },
          [EMP_A_MODEL]: async () => {
            await gate.promise;
            return loopResult('A xong');
          },
          [EMP_B_MODEL]: async () => loopResult('B xong'),
          [EMP_C_MODEL]: async () => loopResult('C xong'),
        },
      });
      const current = harness;

      const sent = current.coordinator.send('Làm báo cáo');
      await waitFor(() => current.coordinator.getRunningCount() === 1);

      current.coordinator.abortAll();
      gate.release();
      await sent;
      // D-24: the abort settles the ledger asynchronously, after the dispatch turn returned.
      await waitFor(() => current.coordinator.getRunningCount() === 0);
      await sleep(50);

      const rows = await current.db.aiTeamAssignments.toArray();
      expect(rows).toHaveLength(3);
      expect(
        rows.every((row) => row.runStatus === 'stopped' && row.incomplete === true)
      ).toBe(true);
      expect(rows.every((row) => row.stopReason === 'user-abort')).toBe(true);
      expect(current.coordinator.getRunningCount()).toBe(0);

      const batches = await current.db.aiTeamBatches.toArray();
      expect(batches).toHaveLength(1);
      expect(batches[0]!.abortedBy).toBe('user');
      expect(batches[0]!.endedAt).toBeDefined();
      expect(current.coordinator.getState().phase).toBe('ready');

      // D-24: the ack is not a result set; the ledger is the authority on what happened.
      const ack = JSON.parse(toolResult as unknown as string);
      expect(ack).toMatchObject({ dispatched: 3, status: 'dispatched' });
    });

    // 37.1 UAT gap 9: `onBatchSettled` used to claim `lead-synthesizing` before the
    // synthesis turn could start. Because that is a BUSY phase, every later submit routed
    // into `steer()` and the leader could never be reached again.
    it('never leaves a busy phase behind after the batch settles', async () => {
      harness = await createHarness({
        teamPatch: { autoSplitEnabled: true },
        scripts: {
          [LEAD_MODEL]: async (options) => {
            if (isSynthesisTurn(options)) return loopResult('Tổng hợp xong.');
            await options.executeToolFn!(
              'delegate_batch',
              { assignments: assignmentsFor(harness!.employees) },
              harness!.db,
              options.signal
            );
            return loopResult('Đã giao.');
          },
          [EMP_A_MODEL]: async () => loopResult('A xong'),
          [EMP_B_MODEL]: async () => loopResult('B xong'),
          [EMP_C_MODEL]: async () => loopResult('C xong'),
        },
      });
      const current = harness;

      await current.coordinator.send('Làm báo cáo');
      await waitForReady(current.coordinator);

      // The leader is reachable again: a new submit starts a turn instead of steering.
      const outcome = await current.coordinator.send('Việc tiếp theo');
      expect(outcome).toBe('started');
    });

    it('dispose mid-batch rejects the parked acquire and settles the queued assignment (limit 1)', async () => {
      const gate = deferred();
      let toolResult: string | null = null;
      harness = await createHarness({
        teamPatch: { autoSplitEnabled: true, concurrencyLimit: 1 },
        scripts: {
          [LEAD_MODEL]: async (options) => {
            toolResult = await options.executeToolFn!(
              'delegate_batch',
              { assignments: assignmentsFor(harness!.employees) },
              harness!.db,
              options.signal
            );
            return loopResult('Xong.');
          },
          [EMP_A_MODEL]: async () => {
            await gate.promise;
            return loopResult('A xong');
          },
          [EMP_B_MODEL]: async () => loopResult('B xong'),
          [EMP_C_MODEL]: async () => loopResult('C xong'),
        },
      });
      const current = harness;

      const sent = current.coordinator.send('Làm báo cáo');
      await waitFor(() => current.coordinator.getRunningCount() === 1);

      await current.coordinator.dispose();
      gate.release();
      // Must resolve: a parked acquire that outlives the dispose would hang here.
      await sent;
      await waitFor(() => current.coordinator.getRunningCount() === 0);
      await sleep(50);

      const rows = await current.db.aiTeamAssignments.toArray();
      expect(rows).toHaveLength(3);
      const queued = rows.filter((row) => row.agentId !== current.employees[0]!.id);
      expect(queued).toHaveLength(2);
      expect(
        queued.every((row) => row.runStatus === 'stopped' && row.incomplete === true)
      ).toBe(true);
      // D-24: the ack is not a result set; the ledger above is the authority.
      const ack = JSON.parse(toolResult as unknown as string);
      expect(ack).toMatchObject({ dispatched: 3, status: 'dispatched' });
      expect(current.coordinator.getRunningCount()).toBe(0);
      expect(current.coordinator.getState().phase).toBe('ready');
    });
  });

  describe('Retry — one assignment re-runs, its report is superseded, the batch re-synthesizes (D-12, D-13, D-23)', () => {
    const assignmentsFor = (employees: AiEmployee[]) =>
      employees.map((row, index) => ({ agentId: row.id, task: `Việc ${index + 1}` }));

    it('re-runs only the failed agent, appends attempt 2, and re-synthesizes the full batch', async () => {
      const invocations = new Map<string, number>();
      const synthesisPrompts: string[] = [];
      let bAttempts = 0;
      harness = await createHarness({
        teamPatch: { autoSplitEnabled: true, concurrencyLimit: 1 },
        synthesisScript: async (options) => {
          synthesisPrompts.push(
            options.messages
              .filter((message) => message.role === 'system')
              .map((message) => String(message.content))
              .join('\n')
          );
          return loopResult('Tổng hợp lần hai.');
        },
        scripts: {
          [LEAD_MODEL]: async (options) => {
            const result = await options.executeToolFn!(
              'delegate_batch',
              { assignments: assignmentsFor(harness!.employees) },
              harness!.db,
              options.signal
            );
            return loopResult(`Đã giao việc: ${result}`);
          },
          [EMP_A_MODEL]: async () => {
            invocations.set('a', (invocations.get('a') ?? 0) + 1);
            return loopResult('A xong lần một.');
          },
          [EMP_B_MODEL]: async () => {
            invocations.set('b', (invocations.get('b') ?? 0) + 1);
            bAttempts += 1;
            if (bAttempts === 1) throw new Error('B hỏng lần một');
            return loopResult('B xong lần hai.');
          },
          [EMP_C_MODEL]: async () => {
            invocations.set('c', (invocations.get('c') ?? 0) + 1);
            return loopResult('C xong lần một.');
          },
        },
      });
      const current = harness;

      await current.coordinator.send('Làm báo cáo');
      await waitForReady(current.coordinator);

      // D-24: the batch itself ends with one synthesis turn; A, C ran once each; B once (failed).
      expect(synthesisPrompts).toHaveLength(1);
      const batchRows = await current.db.aiTeamAssignments.toArray();
      const bFirst = batchRows.find(
        (row) => row.agentId === current.employees[1]!.id && row.attemptNo === 1
      )!;
      expect(bFirst.runStatus).toBe('error');
      // 37-03's insert path ran: an errored attempt owns a real report row.
      expect(bFirst.reportMessageId).toBeDefined();
      const firstReport = await current.db.chatMessages.get(bFirst.reportMessageId!);
      expect(firstReport).toBeDefined();

      await current.coordinator.retryAssignment(bFirst.id);

      const retryRows = (await current.db.aiTeamAssignments.toArray()).filter(
        (row) => row.agentId === current.employees[1]!.id
      );
      expect(retryRows.map((row) => row.attemptNo).sort()).toEqual([1, 2]);
      const bSecond = retryRows.find((row) => row.attemptNo === 2)!;
      expect(bSecond.retryOfAssignmentId).toBe(bFirst.id);
      expect(bSecond.runStatus).toBe('done');
      expect(bSecond.task).toBe(bFirst.task);

      // The prior row is never mutated (D-23).
      const bFirstAfter = await current.db.aiTeamAssignments.get(bFirst.id);
      expect(bFirstAfter).toMatchObject({ runStatus: 'error', attemptNo: 1 });
      expect(bFirstAfter!.retryOfAssignmentId).toBeUndefined();

      // Siblings were not re-run (T-37-23).
      expect(invocations.get('a')).toBe(1);
      expect(invocations.get('c')).toBe(1);
      expect(invocations.get('b')).toBe(2);

      // The old report points at the new one; both fields are written.
      const superseded = await current.db.chatMessages.get(bFirst.reportMessageId!);
      expect(superseded!.supersededByMessageId).toBe(bSecond.reportMessageId);
      expect(superseded!.supersededAt).toBeDefined();

      // D-12: the retry's synthesis turn carried the WHOLE batch, resolved from report rows.
      expect(synthesisPrompts).toHaveLength(2);
      expect(synthesisPrompts[1]).toContain('A xong lần một.');
      expect(synthesisPrompts[1]).toContain('C xong lần một.');
      expect(synthesisPrompts[1]).toContain('B xong lần hai.');
      expect(synthesisPrompts[1]).not.toContain('Không có báo cáo cho lần chạy này.');
      expect(current.coordinator.getRunningCount()).toBe(0);
    });

    it('holds exactly one scheduler slot during the retry and refuses a done assignment', async () => {
      const gate = deferred();
      let bAttempts = 0;
      const runningSamples: number[] = [];
      harness = await createHarness({
        teamPatch: { autoSplitEnabled: true },
        scripts: {
          [LEAD_MODEL]: async (options) => {
            // The re-synthesis turn must not delegate again (it is a synthesis-only pass).
            if (String(options.messages.at(-1)?.content).includes('Tổng hợp lại kết quả của lô')) {
              return loopResult('Tổng hợp lần hai.');
            }
            await options.executeToolFn!(
              'delegate_batch',
              { assignments: assignmentsFor(harness!.employees) },
              harness!.db,
              options.signal
            );
            return loopResult('Xong.');
          },
          [EMP_A_MODEL]: async () => loopResult('A xong'),
          [EMP_B_MODEL]: async () => {
            bAttempts += 1;
            if (bAttempts === 1) throw new Error('B hỏng');
            await gate.promise;
            return loopResult('B xong lần hai');
          },
          [EMP_C_MODEL]: async () => loopResult('C xong'),
        },
      });
      const current = harness;

      await current.coordinator.send('Làm báo cáo');
      await waitForReady(current.coordinator);
      const rows = await current.db.aiTeamAssignments.toArray();
      const bFirst = rows.find(
        (row) => row.agentId === current.employees[1]!.id && row.attemptNo === 1
      )!;
      const aFirst = rows.find(
        (row) => row.agentId === current.employees[0]!.id && row.attemptNo === 1
      )!;

      const retried = current.coordinator.retryAssignment(bFirst.id);
      await waitFor(() => current.coordinator.getRunningCount() === 1);
      runningSamples.push(current.coordinator.getRunningCount());
      // A second click on the SAME assignment while its retry runs is ignored.
      await current.coordinator.retryAssignment(bFirst.id);
      gate.release();
      await retried;

      // A retry of a `done` assignment is refused on a free phase and appends no row.
      await expect(current.coordinator.retryAssignment(aFirst.id)).rejects.toThrow();

      expect(runningSamples).toEqual([1]);
      expect(current.coordinator.getRunningCount()).toBe(0);
      const bRows = (await current.db.aiTeamAssignments.toArray()).filter(
        (row) => row.agentId === current.employees[1]!.id
      );
      expect(bRows).toHaveLength(2);
      const aRows = (await current.db.aiTeamAssignments.toArray()).filter(
        (row) => row.agentId === current.employees[0]!.id
      );
      expect(aRows).toHaveLength(1);
    });

    it('refuses a retry while the phase is busy', async () => {
      const gate = deferred();
      harness = await createHarness({
        teamPatch: { autoSplitEnabled: true },
        scripts: {
          [LEAD_MODEL]: async (options) => {
            await options.executeToolFn!(
              'delegate_batch',
              { assignments: assignmentsFor(harness!.employees) },
              harness!.db,
              options.signal
            );
            return loopResult('Xong.');
          },
          [EMP_A_MODEL]: async () => {
            await gate.promise;
            return loopResult('A xong');
          },
          [EMP_B_MODEL]: async () => loopResult('B xong'),
          [EMP_C_MODEL]: async () => loopResult('C xong'),
        },
      });
      const current = harness;
      const batch = await openBatch(
        {
          teamId: current.team.id,
          threadId: current.threadId,
          batchIndex: 9,
          userRequest: 'x',
          leadId: current.lead.id,
          planSnapshot: { original: [] },
          planDecision: 'auto',
        },
        current.db
      );
      const stopped = await createAssignment(
        {
          batchId: batch.id,
          agentId: current.employees[0]!.id,
          agentName: current.employees[0]!.name,
          model: EMP_A_MODEL,
          task: 'Việc cũ',
        },
        current.db
      );
      await current.db.aiTeamAssignments.update(stopped.id, {
        runStatus: 'stopped',
        stopReason: 'user-per-agent',
        incomplete: true,
        reportMessageId: 'missing-row',
      });

      const sent = current.coordinator.send('Làm báo cáo');
      await waitFor(() => current.coordinator.getState().phase === 'batch-running');

      await expect(current.coordinator.retryAssignment(stopped.id)).rejects.toThrow();
      gate.release();
      await sent;
      await waitForReady(current.coordinator);
    });

    it('leaves exactly one report row when the retry is stopped before it settles', async () => {
      const gate = deferred();
      let bAttempts = 0;
      harness = await createHarness({
        teamPatch: { autoSplitEnabled: true, concurrencyLimit: 1 },
        scripts: {
          [LEAD_MODEL]: async (options) => {
            if (String(options.messages.at(-1)?.content).includes('Tổng hợp lại kết quả của lô')) {
              return loopResult('Tổng hợp lần hai.');
            }
            await options.executeToolFn!(
              'delegate_batch',
              { assignments: assignmentsFor(harness!.employees) },
              harness!.db,
              options.signal
            );
            return loopResult('Xong.');
          },
          [EMP_A_MODEL]: async () => loopResult('A xong'),
          [EMP_B_MODEL]: async () => {
            bAttempts += 1;
            if (bAttempts === 1) throw new Error('B hỏng');
            await gate.promise;
            return loopResult('B xong lần hai');
          },
          [EMP_C_MODEL]: async () => loopResult('C xong'),
        },
      });
      const current = harness;
      await current.coordinator.send('Làm báo cáo');
      await waitForReady(current.coordinator);

      const bFirst = (await current.db.aiTeamAssignments.toArray()).find(
        (row) => row.agentId === current.employees[1]!.id && row.attemptNo === 1
      )!;

      const retried = current.coordinator.retryAssignment(bFirst.id);
      await waitFor(() => current.coordinator.getRunningCount() === 1);
      current.coordinator.stopAgent(current.employees[1]!.id);
      gate.release();
      await retried;

      const bRows = (await current.db.aiTeamAssignments.toArray()).filter(
        (row) => row.agentId === current.employees[1]!.id
      );
      const attempt2 = bRows.find((row) => row.attemptNo === 2)!;
      expect(attempt2.runStatus).toBe('stopped');
      expect(attempt2.incomplete).toBe(true);
      const reports = await current.db.chatMessages
        .where('threadId')
        .equals(current.threadId)
        .toArray();
      const attempt2Reports = reports.filter(
        (row) => row.assignmentId === attempt2.id && row.messageKind === 'report'
      );
      expect(attempt2Reports).toHaveLength(1);
      expect(attempt2Reports[0]!.runStatus).toBe('stopped');
      expect(attempt2Reports[0]!.incomplete).toBe(true);
      expect(current.coordinator.getRunningCount()).toBe(0);
    });

    it('refuses a retry whose agent has left the roster, and writes no attempt row', async () => {
      let bAttempts = 0;
      harness = await createHarness({
        teamPatch: { autoSplitEnabled: true },
        scripts: {
          [LEAD_MODEL]: async (options) => {
            await options.executeToolFn!(
              'delegate_batch',
              { assignments: assignmentsFor(harness!.employees) },
              harness!.db,
              options.signal
            );
            return loopResult('Xong.');
          },
          [EMP_A_MODEL]: async () => loopResult('A xong'),
          [EMP_B_MODEL]: async () => {
            bAttempts += 1;
            throw new Error('B hỏng');
          },
          [EMP_C_MODEL]: async () => loopResult('C xong'),
        },
      });
      const current = harness;
      await current.coordinator.send('Làm báo cáo');
      await waitForReady(current.coordinator);

      const bFirst = (await current.db.aiTeamAssignments.toArray()).find(
        (row) => row.agentId === current.employees[1]!.id && row.attemptNo === 1
      )!;
      expect(bFirst.runStatus).toBe('error');
      expect(bAttempts).toBe(1);

      const before = await current.db.aiTeamAssignments.count();
      // The coordinator's `roster.employees` is this SAME array (no `loadRoster` seam), so
      // removing the member here removes him from the roster the retry reads.
      current.employees.splice(1, 1);

      await expect(current.coordinator.retryAssignment(bFirst.id)).rejects.toThrow(
        'Nhân viên không còn trong nhóm'
      );

      expect(await current.db.aiTeamAssignments.count()).toBe(before);
      // WR-03: the refusal throws AFTER the phase claim, so the `finally` must still hold.
      expect(current.coordinator.getState().phase).toBe('ready');
      expect(current.coordinator.getRunningCount()).toBe(0);
      expect(bAttempts).toBe(1);
    });

    // WR-03: everything after the phase claim must be covered by one `finally`. Before this,
    // a throwing transcription write left `phase === 'batch-running'` — a BUSY phase — so
    // every later submit queued and the release effect never fired.
    it('restores ready when the retry throws after claiming the phase', async () => {
      let bAttempts = 0;
      harness = await createHarness({
        teamPatch: { autoSplitEnabled: true, concurrencyLimit: 1 },
        scripts: {
          [LEAD_MODEL]: async (options) => {
            if (String(options.messages.at(-1)?.content).includes('Tổng hợp lại kết quả của lô')) {
              return loopResult('Tổng hợp lần hai.');
            }
            await options.executeToolFn!(
              'delegate_batch',
              { assignments: assignmentsFor(harness!.employees) },
              harness!.db,
              options.signal
            );
            return loopResult('Xong.');
          },
          [EMP_A_MODEL]: async () => loopResult('A xong'),
          [EMP_B_MODEL]: async () => {
            bAttempts += 1;
            if (bAttempts === 1) throw new Error('B hỏng');
            return loopResult('B xong lần hai');
          },
          [EMP_C_MODEL]: async () => loopResult('C xong'),
        },
      });
      const current = harness;
      await current.coordinator.send('Làm báo cáo');
      await waitForReady(current.coordinator);

      const bFirst = (await current.db.aiTeamAssignments.toArray()).find(
        (row) => row.agentId === current.employees[1]!.id && row.attemptNo === 1
      )!;

      const repo = await import('../../../../src/db/repositories/teamTranscriptRepo');
      const spy = vi
        .spyOn(repo, 'supersedeTeamMessage')
        .mockRejectedValueOnce(new Error('transcript hỏng'));
      try {
        await expect(current.coordinator.retryAssignment(bFirst.id)).rejects.toThrow(
          'transcript hỏng'
        );
      } finally {
        spy.mockRestore();
      }

      expect(current.coordinator.getState().phase).toBe('ready');
      // The next submit starts a real turn instead of being queued behind a wedged phase.
      await expect(current.coordinator.send('Lượt nữa')).resolves.toBe('started');
    });

    // WR-04: the busy guard and the phase claim must be in the SAME tick. With awaits
    // between them two clicks passed the guard, both created attempts, and both ran a
    // synthesis — which then raced on the previous synthesis id.
    it('claims the phase synchronously so two same-tick retries cannot both run', async () => {
      let bAttempts = 0;
      let cAttempts = 0;
      let synthesisRuns = 0;
      harness = await createHarness({
        teamPatch: { autoSplitEnabled: true, concurrencyLimit: 2 },
        synthesisScript: async () => {
          synthesisRuns += 1;
          return loopResult('Tổng hợp lần hai.');
        },
        scripts: {
          [LEAD_MODEL]: async (options) => {
            await options.executeToolFn!(
              'delegate_batch',
              { assignments: assignmentsFor(harness!.employees) },
              harness!.db,
              options.signal
            );
            return loopResult('Xong.');
          },
          [EMP_A_MODEL]: async () => loopResult('A xong'),
          [EMP_B_MODEL]: async () => {
            bAttempts += 1;
            if (bAttempts === 1) throw new Error('B hỏng');
            return loopResult('B xong lần hai');
          },
          [EMP_C_MODEL]: async () => {
            cAttempts += 1;
            if (cAttempts === 1) throw new Error('C hỏng');
            return loopResult('C xong lần hai');
          },
        },
      });
      const current = harness;
      await current.coordinator.send('Làm báo cáo');
      await waitForReady(current.coordinator);

      const rows = await current.db.aiTeamAssignments.toArray();
      const bFirst = rows.find(
        (row) => row.agentId === current.employees[1]!.id && row.attemptNo === 1
      )!;
      const cFirst = rows.find(
        (row) => row.agentId === current.employees[2]!.id && row.attemptNo === 1
      )!;

      const results = await Promise.allSettled([
        current.coordinator.retryAssignment(bFirst.id),
        current.coordinator.retryAssignment(cFirst.id),
      ]);

      expect(results.filter((row) => row.status === 'fulfilled')).toHaveLength(1);
      const refused = results.find((row) => row.status === 'rejected') as PromiseRejectedResult;
      expect(String(refused.reason)).toContain('Nhóm đang chạy');
      // Exactly one retry ran: one extra attempt row, one extra synthesis (the batch's own
      // synthesis turn already ran, so the count is 2).
      expect(synthesisRuns).toBe(2);
      const after = await current.db.aiTeamAssignments.toArray();
      expect(after.filter((row) => row.attemptNo === 2)).toHaveLength(1);
    });

    // WR-05: `lastSynthesisMessageId` is coordinator memory and `getOrCreateRun` builds a
    // fresh coordinator on every mount. Retrying after a remount therefore superseded
    // nothing, leaving two "current" syntheses — the D-12 violation.
    it('supersedes the previous synthesis after a remount (fresh coordinator)', async () => {
      let bAttempts = 0;
      const scripts: Record<string, LoopScript> = {
        [LEAD_MODEL]: async (options) => {
          if (String(options.messages.at(-1)?.content).includes('Tổng hợp lại kết quả của lô')) {
            return loopResult('Tổng hợp lần hai.');
          }
          await options.executeToolFn!(
            'delegate_batch',
            { assignments: assignmentsFor(harness!.employees) },
            harness!.db,
            options.signal
          );
          return loopResult('Xong lần một.');
        },
        [EMP_A_MODEL]: async () => loopResult('A xong'),
        [EMP_B_MODEL]: async () => {
          bAttempts += 1;
          if (bAttempts === 1) throw new Error('B hỏng');
          return loopResult('B xong lần hai.');
        },
        [EMP_C_MODEL]: async () => loopResult('C xong'),
      };
      harness = await createHarness({ teamPatch: { autoSplitEnabled: true }, scripts });
      const current = harness;

      await current.coordinator.send('Làm báo cáo');
      await waitForReady(current.coordinator);

      // D-24: the dispatch turn's answer and the batch's synthesis are both synthesis rows,
      // and the dispatch one is superseded — exactly one synthesis stays current.
      const batchSyntheses = (await current.db.chatMessages
        .where('threadId')
        .equals(current.threadId)
        .toArray()).filter((row) => row.messageKind === 'synthesis');
      expect(batchSyntheses).toHaveLength(2);
      const firstSynthesis = batchSyntheses.find(
        (row) => row.supersededByMessageId === undefined
      )!;
      expect(
        batchSyntheses.filter((row) => row.supersededByMessageId === undefined)
      ).toHaveLength(1);

      const bFirst = (await current.db.aiTeamAssignments.toArray()).find(
        (row) => row.agentId === current.employees[1]!.id && row.attemptNo === 1
      )!;

      // Remount: a NEW coordinator for the same team/thread, no memory of the first run.
      const remounted = createTeamRunCoordinator({
        db: current.db,
        team: current.team,
        lead: current.lead,
        employees: current.employees,
        skills: [current.skill],
        threadId: current.threadId,
        model: LEAD_MODEL,
        endpoint: 'https://example.invalid/v1',
        apiKey: 'sk-test',
        createRuntimeDeps: (agentId: string) => ({
          runLoop: ((loopOptions: AiOrchestratorLoopOptions) => {
            const script = scripts[loopOptions.model];
            if (!script) throw new Error(`No script for ${loopOptions.model} (${agentId})`);
            return script(loopOptions);
          }) as unknown as ChatTurnRuntimeDeps['runLoop'],
        }),
      });

      await remounted.retryAssignment(bFirst.id);

      const syntheses = (await current.db.chatMessages
        .where('threadId')
        .equals(current.threadId)
        .toArray()).filter((row) => row.messageKind === 'synthesis');
      // D-24: the batch ends with its own synthesis turn, so the retry's synthesis is the
      // third row — and exactly one synthesis stays current afterwards.
      const currentSyntheses = syntheses.filter(
        (row) => row.supersededByMessageId === undefined
      );
      expect(currentSyntheses).toHaveLength(1);
      const latest = currentSyntheses[0]!;
      expect(latest.id).not.toBe(firstSynthesis.id);
      const firstAfter = await current.db.chatMessages.get(firstSynthesis.id);
      expect(firstAfter!.supersededByMessageId).toBe(latest.id);
      expect(remounted.getState().phase).toBe('ready');
    });

    // WR-06: a throw inside the create/dispatch loop escaped `runBatch` as a tool error.
    // `startLeadTurn` only resets `ready` from the lead phases, so the coordinator stayed
    // in `batch-running`: every later submit queued forever and the batch row never ended.
    it('closes the batch and restores ready when createAssignment throws mid-loop', async () => {
      const repo = await import('../../../../src/db/repositories/aiTeamRunRepo');
      const original = repo.createAssignment;
      let calls = 0;
      const spy = vi.spyOn(repo, 'createAssignment').mockImplementation(async (input, targetDb) => {
        calls += 1;
        // The second assignment's insert fails after the first was created.
        if (calls === 2) throw new Error('ledger hỏng');
        return original(input, targetDb);
      });

      const started: string[] = [];
      let toolResult: string | null = null;
      harness = await createHarness({
        teamPatch: { autoSplitEnabled: true },
        scripts: {
          [LEAD_MODEL]: async (options) => {
            toolResult = await options.executeToolFn!(
              'delegate_batch',
              { assignments: assignmentsFor(harness!.employees) },
              harness!.db,
              options.signal
            );
            return loopResult('Xong.');
          },
          [EMP_A_MODEL]: async () => {
            started.push('a');
            return loopResult('A xong');
          },
          [EMP_B_MODEL]: async () => {
            started.push('b');
            return loopResult('B xong');
          },
          [EMP_C_MODEL]: async () => {
            started.push('c');
            return loopResult('C xong');
          },
        },
      });
      const current = harness;

      try {
        await current.coordinator.send('Làm báo cáo');
        await waitForReady(current.coordinator);
      } finally {
        spy.mockRestore();
      }

      // The lead got a refusal, not a thrown tool error.
      expect(JSON.parse(toolResult as unknown as string)).toMatchObject({ cancelled: true });
      expect(current.coordinator.getState().phase).toBe('ready');

      const batches = await current.db.aiTeamBatches.toArray();
      expect(batches).toHaveLength(1);
      expect(batches[0]!.endedAt).toBeDefined();
      expect(batches[0]!.abortedBy).toBe('none');
      // Whatever was dispatched before the throw still settled itself.
      expect(started).toEqual(['a']);
      // Its dispatch task is not awaited by this call, so it releases its slot on its own.
      await waitFor(() => current.coordinator.getRunningCount() === 0);
      // The next submit starts a real turn instead of queueing behind a wedged phase.
      await expect(current.coordinator.send('Lượt nữa')).resolves.toBe('started');
    });

    // WR-07: `stopAgent` writes its ledger entry from a detached async block, so attempt 1's
    // finalize can resolve AFTER attempt 2 registered. The unlink must not remove attempt 2's
    // entry — doing so saved attempt 2's report with no link fields and then read its `done`
    // as the missing-report error.
    it('keeps a newer attempt linked when an older attempt finalizes late', async () => {
      const gate = deferred();
      let bAttempts = 0;
      harness = await createHarness({
        teamPatch: { autoSplitEnabled: true, concurrencyLimit: 1 },
        scripts: {
          [LEAD_MODEL]: async (options) => {
            if (String(options.messages.at(-1)?.content).includes('Tổng hợp lại kết quả của lô')) {
              return loopResult('Tổng hợp lần hai.');
            }
            await options.executeToolFn!(
              'delegate_batch',
              { assignments: assignmentsFor(harness!.employees) },
              harness!.db,
              options.signal
            );
            return loopResult('Xong.');
          },
          [EMP_A_MODEL]: async () => loopResult('A xong'),
          [EMP_B_MODEL]: async () => {
            bAttempts += 1;
            if (bAttempts === 1) throw new Error('B hỏng');
            await gate.promise;
            return loopResult('B xong lần hai');
          },
          [EMP_C_MODEL]: async () => loopResult('C xong'),
        },
      });
      const current = harness;
      await current.coordinator.send('Làm báo cáo');
      await waitForReady(current.coordinator);

      const bFirst = (await current.db.aiTeamAssignments.toArray()).find(
        (row) => row.agentId === current.employees[1]!.id && row.attemptNo === 1
      )!;

      const retried = current.coordinator.retryAssignment(bFirst.id);
      // Attempt 2 is now RUNNING and registered as the active attempt for B.
      await waitFor(() => current.coordinator.getRunningCount() === 1);
      await waitFor(
        () =>
          current.coordinator.getState().agents.find(
            (row) => row.agentId === current.employees[1]!.id
          )?.status === 'running'
      );

      // The late finalize of attempt 1 loses the `from` guard but still returns its row.
      const late = await current.coordinator.finalizeAttempt(
        bFirst.id,
        'running',
        'stopped',
        'user-abort',
        STOPPED_REPORT_COPY
      );
      expect(late).not.toBeNull();

      gate.release();
      await retried;

      const attempt2 = (await current.db.aiTeamAssignments.toArray()).find(
        (row) => row.agentId === current.employees[1]!.id && row.attemptNo === 2
      )!;
      expect(attempt2.runStatus).toBe('done');
      expect(attempt2.reportMessageId).toBeDefined();
      const report = await current.db.chatMessages.get(attempt2.reportMessageId!);
      expect(report).toMatchObject({ content: 'B xong lần hai', runStatus: 'done' });
    });
  });

  describe('Dispose — a live run ends in bounded time (D-11, D-18)', () => {
    const assignmentsFor = (employees: AiEmployee[]) =>
      employees.map((row, index) => ({ agentId: row.id, task: `Việc ${index + 1}` }));

    it('resolves a send() parked on the plan card and leaves the phase ready', async () => {
      let harnessRef: Harness | null = null;
      harness = await createHarness({
        scripts: {
          [LEAD_MODEL]: async (options) => {
            await options.executeToolFn!(
              'delegate_batch',
              { assignments: assignmentsFor(harnessRef!.employees) },
              harnessRef!.db,
              options.signal
            );
            return loopResult('Xong.');
          },
        },
      });
      harnessRef = harness;
      const { coordinator } = harness;

      const sent = coordinator.send('Làm báo cáo');
      await waitFor(() => coordinator.getState().phase === 'awaiting-plan');

      await coordinator.dispose();
      await sent;
      await waitForReady(coordinator);

      const state = coordinator.getState();
      expect(state.phase).toBe('ready');
      expect(state.agents.every((row) => row.status !== 'running')).toBe(true);
      expect(state.pendingPlan).toBeNull();
    });

    it('leaves the phase ready when disposed mid-runBatch', async () => {
      let harnessRef: Harness | null = null;
      const gate = deferred();
      const employeeScript: LoopScript = async () => {
        await gate.promise;
        return loopResult('báo cáo');
      };
      harness = await createHarness({
        scripts: {
          [LEAD_MODEL]: async (options) => {
            await options.executeToolFn!(
              'delegate_batch',
              { assignments: assignmentsFor(harnessRef!.employees) },
              harnessRef!.db,
              options.signal
            );
            return loopResult('Xong.');
          },
          [EMP_A_MODEL]: employeeScript,
          [EMP_B_MODEL]: employeeScript,
          [EMP_C_MODEL]: employeeScript,
        },
        teamPatch: { autoSplitEnabled: true },
      });
      harnessRef = harness;
      const { coordinator, employees } = harness;

      const sent = coordinator.send('Làm báo cáo');
      await waitFor(
        () =>
          employees.filter((row) =>
            coordinator.getState().agents.some(
              (state) => state.agentId === row.id && state.status === 'running'
            )
          ).length === 3
      );

      await coordinator.dispose();
      gate.release();
      await sent;
      await waitForReady(coordinator);

      // The `lead-synthesizing` tail runs after `Promise.all(deferreds)`; a disposed
      // coordinator must never write it.
      expect(coordinator.getState().phase).toBe('ready');
    });

    it('starts no script when send() is called after dispose', async () => {
      const started: string[] = [];
      harness = await createHarness({
        scripts: {
          [LEAD_MODEL]: async () => {
            started.push('lead');
            return loopResult('Xong.');
          },
          [EMP_A_MODEL]: async () => {
            started.push('emp-a');
            return loopResult('báo cáo');
          },
        },
      });
      const { coordinator, employees } = harness;

      await coordinator.dispose();
      await coordinator.send('Xin chào');
      await coordinator.send('@[An](agent:' + employees[0]!.id + ') kiểm tra');

      expect(started).toEqual([]);
      expect(coordinator.getState().agents).toEqual([]);
    });

    it('is idempotent: a second dispose resolves and changes nothing', async () => {
      harness = await createHarness({
        scripts: { [LEAD_MODEL]: async () => loopResult('Xong.') },
      });
      const { coordinator, db, threadId } = harness;

      await coordinator.dispose();
      const afterFirst = await db.chatMessages.where('threadId').equals(threadId).count();
      await expect(coordinator.dispose()).resolves.toBeUndefined();

      expect(coordinator.getState().phase).toBe('ready');
      expect(await db.chatMessages.where('threadId').equals(threadId).count()).toBe(afterFirst);
    });

    it('refuses a batch run after dispose and starts no employee turn', async () => {
      const started: string[] = [];
      harness = await createHarness({
        scripts: {
          [EMP_A_MODEL]: async () => {
            started.push('emp-a');
            return loopResult('báo cáo');
          },
        },
      });
      const { coordinator } = harness;

      await coordinator.dispose();
      const result = await coordinator.runBatch([
        { agentId: harness.employees[0]!.id, task: 'Việc' },
      ]);

      expect(JSON.parse(result)).toMatchObject({ cancelled: true });
      expect(started).toEqual([]);
    });

    it('refuses a batch when dispose lands inside the delegate_batch validation (CR-02)', async () => {
      const gate = deferred();
      const teamTools = await import('../../../../src/services/ai/office/teamTools');
      const original = teamTools.executeTeamTool;
      const spy = vi.spyOn(teamTools, 'executeTeamTool').mockImplementation(async (name, args, ctx) => {
        if (normalizeToolName(name) === 'delegate_batch') await gate.promise;
        return original(name, args, ctx);
      });

      let toolResult: string | null = null;
      harness = await createHarness({
        teamPatch: { autoSplitEnabled: true },
        scripts: {
          [LEAD_MODEL]: async (options) => {
            toolResult = await options.executeToolFn!(
              'delegate_batch',
              { assignments: assignmentsFor(harness!.employees) },
              harness!.db,
              options.signal
            );
            return loopResult('Xong.');
          },
          [EMP_A_MODEL]: async () => loopResult('A xong'),
        },
      });
      const current = harness;

      try {
        const sent = current.coordinator.send('Làm báo cáo');
        await waitFor(() => toolResult === null && current.coordinator.getState().phase === 'lead-thinking');

        // The delete lands while the lead is still inside `delegate_batch`.
        await current.coordinator.dispose();
        gate.release();
        await sent;
        await waitForReady(current.coordinator);

        // No batch row, no attempt row, no runtime — and the lead got a refusal, not a hang.
        expect(await current.db.aiTeamBatches.count()).toBe(0);
        expect(await current.db.aiTeamAssignments.count()).toBe(0);
        expect(current.coordinator.getRunningCount()).toBe(0);
        // Only the lead (settled by dispose) — no employee ever registered a runtime.
        expect(
          current.coordinator.getState().agents.filter((row) => row.agentId !== current.lead.id)
        ).toEqual([]);
        expect(current.coordinator.getState().phase).toBe('ready');
        expect(JSON.parse(toolResult as unknown as string)).toMatchObject({ cancelled: true });
      } finally {
        spy.mockRestore();
      }
    });

    // IN-07: the dispatch catch used `userStopped.get(agentId) ?? 'user-abort'`, so a row
    // settled by a team delete recorded `user-abort` while the batch recorded
    // `team-deleted`. The ledger and the batch must agree.
    it('records team-deleted on the attempt rows when dispose tears the run down', async () => {
      const gate = deferred();
      harness = await createHarness({
        teamPatch: { autoSplitEnabled: true, concurrencyLimit: 1 },
        scripts: {
          [LEAD_MODEL]: async (options) => {
            await options.executeToolFn!(
              'delegate_batch',
              { assignments: assignmentsFor(harness!.employees) },
              harness!.db,
              options.signal
            );
            return loopResult('Xong.');
          },
          [EMP_A_MODEL]: async () => {
            await gate.promise;
            return loopResult('A xong');
          },
          [EMP_B_MODEL]: async () => loopResult('B xong'),
          [EMP_C_MODEL]: async () => loopResult('C xong'),
        },
      });
      const current = harness;

      const sent = current.coordinator.send('Làm báo cáo');
      await waitFor(() => current.coordinator.getRunningCount() === 1);

      await current.coordinator.dispose('team-deleted');
      gate.release();
      await sent;
      await waitForReady(current.coordinator);

      const rows = await current.db.aiTeamAssignments.toArray();
      expect(rows).toHaveLength(3);
      const queued = rows.filter((row) => row.agentId !== current.employees[0]!.id);
      expect(queued.every((row) => row.stopReason === 'team-deleted')).toBe(true);
      const batch = (await current.db.aiTeamBatches.toArray())[0]!;
      expect(batch.abortedBy).toBe('team-deleted');
      expect(batch.endedAt).toBeDefined();
    });

    it('records app-exit on the attempt rows when the app tears the run down', async () => {
      const gate = deferred();
      harness = await createHarness({
        teamPatch: { autoSplitEnabled: true, concurrencyLimit: 1 },
        scripts: {
          [LEAD_MODEL]: async (options) => {
            await options.executeToolFn!(
              'delegate_batch',
              { assignments: assignmentsFor(harness!.employees) },
              harness!.db,
              options.signal
            );
            return loopResult('Xong.');
          },
          [EMP_A_MODEL]: async () => {
            await gate.promise;
            return loopResult('A xong');
          },
          [EMP_B_MODEL]: async () => loopResult('B xong'),
          [EMP_C_MODEL]: async () => loopResult('C xong'),
        },
      });
      const current = harness;

      const sent = current.coordinator.send('Làm báo cáo');
      await waitFor(() => current.coordinator.getRunningCount() === 1);

      await current.coordinator.dispose('app-exit');
      gate.release();
      await sent;
      await waitForReady(current.coordinator);

      const batch = (await current.db.aiTeamBatches.toArray())[0]!;
      // `app-exit` has no assignment-level stop reason (D-22 union), so the exit fact lives
      // on the batch row and the attempts stay terminal as `user-abort`.
      expect(batch.abortedBy).toBe('app-exit');
      expect(batch.endedAt).toBeDefined();
      const queued = (await current.db.aiTeamAssignments.toArray()).filter(
        (row) => row.agentId !== current.employees[0]!.id
      );
      expect(queued.every((row) => row.runStatus === 'stopped')).toBe(true);
    });

    it('aborts every assignment controller and empties the map', () => {
      // 37-02 establishes the map and the abort-all loop; 37-04 wires the producers, so
      // here the loop is proven directly against a populated map.
      const first = new AbortController();
      const second = new AbortController();
      const controllers = new Map<string, AbortController>([
        ['assignment-1', first],
        ['assignment-2', second],
      ]);

      abortAllAssignmentControllers(controllers);

      expect(first.signal.aborted).toBe(true);
      expect(second.signal.aborted).toBe(true);
      expect(controllers.size).toBe(0);
    });
  });

  describe('D-24 event-driven batch', () => {
    const assignmentsFor = (employees: AiEmployee[]) =>
      employees.map((row, index) => ({ agentId: row.id, task: `Việc ${index + 1}` }));

    it('the leader turn ends while agents are still running', async () => {
      const employeeGate = deferred();
      let leadTurnFinished = false;
      harness = await createHarness({
        teamPatch: { autoSplitEnabled: true },
        scripts: {
          [LEAD_MODEL]: async (options) => {
            await options.executeToolFn!(
              'delegate_batch',
              { assignments: assignmentsFor(harness!.employees) },
              harness!.db,
              options.signal
            );
            leadTurnFinished = true;
            return loopResult('Đã giao việc.');
          },
          [EMP_A_MODEL]: async () => {
            await employeeGate.promise;
            return loopResult('A xong');
          },
          [EMP_B_MODEL]: async () => loopResult('B xong'),
          [EMP_C_MODEL]: async () => loopResult('C xong'),
        },
      });
      const current = harness;

      await current.coordinator.send('Làm báo cáo');

      // The dispatch turn returned, but the batch is still open and A has not settled.
      expect(leadTurnFinished).toBe(true);
      expect(current.coordinator.getState().phase).toBe('batch-running');
      expect(
        current.coordinator.getState().agents.find(
          (row) => row.agentId === current.employees[0]!.id
        )?.status
      ).toBe('running');

      employeeGate.release();
      await waitForReady(current.coordinator);
    });

    it('aborting the leader tool-call signal does not abort the batch', async () => {
      const employeeGate = deferred();
      const toolCallController = new AbortController();
      harness = await createHarness({
        teamPatch: { autoSplitEnabled: true },
        scripts: {
          [LEAD_MODEL]: async (options) => {
            await options.executeToolFn!(
              'delegate_batch',
              { assignments: assignmentsFor(harness!.employees) },
              harness!.db,
              toolCallController.signal
            );
            // The lead's turn is over: its own signal aborts. Under D-24 that must not
            // reach any agent.
            toolCallController.abort();
            return loopResult('Đã giao việc.');
          },
          [EMP_A_MODEL]: async () => {
            await employeeGate.promise;
            return loopResult('A xong');
          },
          [EMP_B_MODEL]: async () => {
            await employeeGate.promise;
            return loopResult('B xong');
          },
          [EMP_C_MODEL]: async () => {
            await employeeGate.promise;
            return loopResult('C xong');
          },
        },
      });
      const current = harness;

      await current.coordinator.send('Làm báo cáo');
      employeeGate.release();
      await waitForReady(current.coordinator);

      const rows = await current.db.aiTeamAssignments.toArray();
      expect(rows).toHaveLength(3);
      expect(rows.every((row) => row.runStatus === 'done')).toBe(true);
      expect(rows.some((row) => row.stopReason === 'user-abort')).toBe(false);
    });

    it('refuses a second batch while one is open', async () => {
      const employeeGate = deferred();
      const results: string[] = [];
      harness = await createHarness({
        teamPatch: { autoSplitEnabled: true },
        scripts: {
          [LEAD_MODEL]: async (options) => {
            results.push(
              await options.executeToolFn!(
                'delegate_batch',
                { assignments: assignmentsFor(harness!.employees) },
                harness!.db,
                options.signal
              )
            );
            results.push(
              await options.executeToolFn!(
                'delegate_batch',
                { assignments: assignmentsFor(harness!.employees) },
                harness!.db,
                options.signal
              )
            );
            return loopResult('Xong.');
          },
          [EMP_A_MODEL]: async () => {
            await employeeGate.promise;
            return loopResult('A xong');
          },
          [EMP_B_MODEL]: async () => {
            await employeeGate.promise;
            return loopResult('B xong');
          },
          [EMP_C_MODEL]: async () => {
            await employeeGate.promise;
            return loopResult('C xong');
          },
        },
      });
      const current = harness;

      await current.coordinator.send('Làm báo cáo');

      expect(results).toHaveLength(2);
      expect(JSON.parse(results[0]!).status).toBe('dispatched');
      expect(JSON.parse(results[1]!).cancelled).toBe(true);
      expect(await current.db.aiTeamBatches.count()).toBe(1);

      employeeGate.release();
      await waitForReady(current.coordinator);
    });

    it('keeps the team turn registered through batch-running and finishes it once', async () => {
      const employeeGate = deferred();
      harness = await createHarness({
        teamPatch: { autoSplitEnabled: true },
        scripts: {
          [LEAD_MODEL]: async (options) => {
            await options.executeToolFn!(
              'delegate_batch',
              { assignments: assignmentsFor(harness!.employees) },
              harness!.db,
              options.signal
            );
            return loopResult('Đã giao việc.');
          },
          [EMP_A_MODEL]: async () => {
            await employeeGate.promise;
            return loopResult('A xong');
          },
          [EMP_B_MODEL]: async () => loopResult('B xong'),
          [EMP_C_MODEL]: async () => loopResult('C xong'),
        },
      });
      const current = harness;
      const teamTurnId = `team:${current.team.id}`;

      await current.coordinator.send('Làm báo cáo');
      await waitFor(() => current.coordinator.getState().phase === 'batch-running');
      // The dispatch turn ended, yet the team turn must still be live.
      expect(aiTurnManager.getTurn(teamTurnId)).toBeDefined();
      expect(aiTurnManager.getActiveTurns().some((turn) => turn.id === teamTurnId)).toBe(true);

      employeeGate.release();
      await waitForReady(current.coordinator);
      await waitFor(
        () => !aiTurnManager.getActiveTurns().some((turn) => turn.id === teamTurnId),
        1200 + 2000
      );
    });

    it('counts tokens from both lead turns', async () => {
      harness = await createHarness({
        teamPatch: { autoSplitEnabled: true, budgetTokens: 100000 },
        synthesisScript: async (options) => {
          options.onUsage?.({ totalTokens: 400 });
          return loopResult('Đã tổng hợp.');
        },
        scripts: {
          [LEAD_MODEL]: async (options) => {
            options.onUsage?.({ totalTokens: 300 });
            await options.executeToolFn!(
              'delegate_batch',
              { assignments: assignmentsFor(harness!.employees) },
              harness!.db,
              options.signal
            );
            return loopResult('Đã giao việc.');
          },
          [EMP_A_MODEL]: async () => loopResult('A xong'),
          [EMP_B_MODEL]: async () => loopResult('B xong'),
          [EMP_C_MODEL]: async () => loopResult('C xong'),
        },
      });
      const current = harness;

      await current.coordinator.send('Làm báo cáo');
      await waitForReady(current.coordinator);

      const leadMember = (
        await current.db.aiTeamMembers.where('teamId').equals(current.team.id).toArray()
      ).find((row) => row.agentId === current.lead.id)!;
      // Both lead turns report; a per-agent baseline would lose the dispatch turn's 300.
      expect(leadMember.usedTokens).toBe(700);
    });
  });

  // 37.1 §1.1/§4.2: one primitive. A message is appended, the log routes it, and the
  // recipient's cursor is the read receipt. No steer, no delivery tool, no leader gate.
  describe('one message primitive (37.1 §1.1)', () => {
    const assignmentsFor = (employees: AiEmployee[]) =>
      employees.map((row, index) => ({ agentId: row.id, task: `Việc ${index + 1}` }));

    const lastTextOf = (options: AiOrchestratorLoopOptions): string =>
      String(options.messages.at(-1)?.content ?? '');

    /** The follow-up's cursor write lands in the turn's `finally`, after its phase clears. */
    const waitForLeadCursor = async (
      current: Harness,
      minSeq: number,
      timeoutMs = 5000
    ): Promise<void> => {
      const startedAt = Date.now();
      for (;;) {
        const cursor = await getCursor(current.team.id, current.lead.id, current.db);
        if (cursor.lastSeq >= minSeq) return;
        if (Date.now() - startedAt > timeoutMs) throw new Error('waitForLeadCursor timeout');
        await sleep(5);
      }
    };

    const teamLog = async (current: Harness) =>
      current.db.teamMessages.where('teamId').equals(current.team.id).sortBy('seq');

    // 37.1 R1: the log must hold EVERY message a participant can see, not just the user's.
    // Each of the four writers is checked by id, because the id is the join key between
    // `chatMessages` (what the UI renders) and `teamMessages` (what routes and receipts).
    it('logs every message: user, instruction, report, synthesis', async () => {
      harness = await createHarness({
        teamPatch: { autoSplitEnabled: true, concurrencyLimit: 1 },
        scripts: {
          [LEAD_MODEL]: async (options) => {
            if (lastTextOf(options) === 'Làm báo cáo') {
              await options.executeToolFn!(
                'delegate_batch',
                { assignments: [{ agentId: harness!.employees[0]!.id, task: 'Việc 1' }] },
                harness!.db,
                options.signal
              );
              return loopResult('Đã giao việc.');
            }
            return loopResult('Tổng hợp xong.');
          },
          [EMP_A_MODEL]: async () => loopResult('A xong'),
        },
      });
      const current = harness;

      await current.coordinator.send('Làm báo cáo');
      await waitForReady(current.coordinator);

      const chatRows = await current.db.chatMessages
        .where('threadId')
        .equals(current.threadId)
        .toArray();
      const log = await teamLog(current);
      const loggedIds = new Set(log.map((row) => row.id));

      // Every rendered message has a routing row with the same id.
      for (const row of chatRows) {
        expect(loggedIds.has(row.id)).toBe(true);
      }

      // And each writer is present, not just the user's.
      const kinds = new Set(log.map((row) => row.kind));
      expect(kinds.has('chat')).toBe(true);        // the user's request
      expect(kinds.has('instruction')).toBe(true); // lead → agent
      expect(kinds.has('report')).toBe(true);      // agent → lead
      expect(kinds.has('synthesis')).toBe(true);   // lead → team

      // Addressing is real: the instruction names the agent, the report names the lead.
      const instruction = log.find((row) => row.kind === 'instruction')!;
      expect(instruction.from).toBe(current.lead.id);
      expect(instruction.to).toEqual([current.employees[0]!.id]);

      const report = log.find((row) => row.kind === 'report')!;
      expect(report.from).toBe(current.employees[0]!.id);
      expect(report.to).toEqual([current.lead.id]);
    });

    it('appends a mid-batch message addressed to the leader and the leader reads it', async () => {
      const gate = deferred();
      const leadTexts: string[] = [];
      harness = await createHarness({
        teamPatch: { autoSplitEnabled: true },
        scripts: {
          [LEAD_MODEL]: async (options) => {
            leadTexts.push(lastTextOf(options));
            if (leadTexts.length === 1) {
              await options.executeToolFn!(
                'delegate_batch',
                { assignments: assignmentsFor(harness!.employees) },
                harness!.db,
                options.signal
              );
              return loopResult('Đã giao việc.');
            }
            return loopResult('Đã đọc chỉ đạo.');
          },
          [EMP_A_MODEL]: async () => {
            await gate.promise;
            return loopResult('A xong');
          },
          [EMP_B_MODEL]: async () => loopResult('B xong'),
          [EMP_C_MODEL]: async () => loopResult('C xong'),
        },
      });
      const current = harness;

      const sent = current.coordinator.send('Làm báo cáo');
      await waitFor(() => current.coordinator.getState().phase === 'batch-running');

      // Mid-batch the message is queued for its own chained lead turn; the busy turn must
      // not consume or drop it (finding #3: openBatchId !== null is busy).
      await expect(current.coordinator.send('đổi hướng sang kiểm thử')).resolves.toBe('steered');

      // The message is in the log, addressed to the leader, as an ordinary user row.
      const log = await teamLog(current);
      const midBatch = log.find((row) => row.content === 'đổi hướng sang kiểm thử');
      expect(midBatch).toBeDefined();
      expect(midBatch!.from).toBe(USER_PARTICIPANT_ID);
      expect(midBatch!.to).toEqual([current.lead.id]);

      const userRows = (
        await current.db.chatMessages.where('threadId').equals(current.threadId).toArray()
      ).filter((row) => row.content === 'đổi hướng sang kiểm thử');
      expect(userRows).toHaveLength(1);
      expect(userRows[0]!.agentId).toBeUndefined();
      expect(userRows[0]!.messageKind).toBeUndefined();

      await waitFor(() => leadTexts.length === 2);
      expect(leadTexts[1]).toBe('đổi hướng sang kiểm thử');

      gate.release();
      await sent;
      await waitForReady(current.coordinator);
    });

    // AIO-STEER-03: a message to a RUNNING agent reaches it at its next tool round.
    it('injects a message to a running agent at its next tool round', async () => {
      const gate = deferred();
      const injected: string[] = [];
      harness = await createHarness({
        teamPatch: { autoSplitEnabled: true },
        scripts: {
          [LEAD_MODEL]: async (options) => {
            await options.executeToolFn!(
              'delegate_batch',
              { assignments: assignmentsFor(harness!.employees) },
              harness!.db,
              options.signal
            );
            return loopResult('Đã giao việc.');
          },
          [EMP_A_MODEL]: async (options) => {
            await gate.promise;
            const messages = await options.beforeToolRound?.(2, options.signal);
            if (messages && messages.length > 0) injected.push(JSON.stringify(messages));
            return loopResult('A xong');
          },
          [EMP_B_MODEL]: async () => loopResult('B xong'),
          [EMP_C_MODEL]: async () => loopResult('C xong'),
        },
      });
      const current = harness;
      const target = current.employees[0]!;

      const sent = current.coordinator.send('Làm báo cáo');
      await waitFor(() => current.coordinator.getState().phase === 'batch-running');

      await expect(
        current.coordinator.send(`@[${target.name}](agent:${target.id}) đổi hướng`)
      ).resolves.toBe('steered');

      gate.release();
      await sent;
      await waitForReady(current.coordinator);

      expect(injected).toHaveLength(1);
      expect(injected[0]).toContain('đổi hướng');
    });

    // §1.1: the leader sees the message too, so it can intervene or be asked to check.
    it('keeps a message to an agent visible to the leader in the log', async () => {
      const gate = deferred();
      harness = await createHarness({
        teamPatch: { autoSplitEnabled: true },
        scripts: {
          [LEAD_MODEL]: async (options) => {
            await options.executeToolFn!(
              'delegate_batch',
              { assignments: assignmentsFor(harness!.employees) },
              harness!.db,
              options.signal
            );
            return loopResult('Đã giao việc.');
          },
          [EMP_A_MODEL]: async () => {
            await gate.promise;
            return loopResult('A xong');
          },
          [EMP_B_MODEL]: async () => loopResult('B xong'),
          [EMP_C_MODEL]: async () => loopResult('C xong'),
        },
      });
      const current = harness;
      const target = current.employees[0]!;

      const sent = current.coordinator.send('Làm báo cáo');
      await waitFor(() => current.coordinator.getState().phase === 'batch-running');
      await current.coordinator.send(`@[${target.name}](agent:${target.id}) đổi hướng`);

      const log = await teamLog(current);
      const toAgent = log.find((row) => row.content.includes('đổi hướng'));
      expect(toAgent).toBeDefined();
      // Addressed to the agent — that is who must respond — but readable by the whole team.
      expect(toAgent!.to).toEqual([target.id]);
      expect(toAgent!.to).not.toContain(current.lead.id);

      gate.release();
      await sent;
      await waitForReady(current.coordinator);
    });

    // AIO-STEER-04: an agent that already settled cannot act, so the outcome says so.
    it('refuses a message to an agent that already settled', async () => {
      const gate = deferred();
      harness = await createHarness({
        teamPatch: { autoSplitEnabled: true },
        scripts: {
          [LEAD_MODEL]: async (options) => {
            if (lastTextOf(options) === 'Làm báo cáo') {
              await options.executeToolFn!(
                'delegate_batch',
                { assignments: assignmentsFor(harness!.employees) },
                harness!.db,
                options.signal
              );
              return loopResult('Đã giao việc.');
            }
            return loopResult('Nhân viên đã xong việc.');
          },
          [EMP_A_MODEL]: async () => loopResult('A xong'),
          [EMP_B_MODEL]: async () => {
            await gate.promise;
            return loopResult('B xong');
          },
          [EMP_C_MODEL]: async () => loopResult('C xong'),
        },
      });
      const current = harness;
      const settled = current.employees[0]!;

      const sent = current.coordinator.send('Làm báo cáo');
      await waitFor(() => current.coordinator.getState().phase === 'batch-running');
      await waitFor(
        () =>
          current.coordinator
            .getState()
            .agents.some((row) => row.agentId === settled.id && row.status === 'done')
      );

      await expect(
        current.coordinator.send(`@[${settled.name}](agent:${settled.id}) đổi hướng`)
      ).resolves.toBe('refused');

      // The refusal is honest, and the message is still in the log for the user to see.
      const log = await teamLog(current);
      expect(log.some((row) => row.content.includes('đổi hướng'))).toBe(true);

      gate.release();
      await sent;
      await waitForReady(current.coordinator);
    });

    it('refuses a message to an agent outside the roster', async () => {
      harness = await createHarness({
        teamPatch: { autoSplitEnabled: true },
        scripts: {
          [LEAD_MODEL]: async () => loopResult('Chào bạn.'),
        },
      });
      const current = harness;

      await expect(
        current.coordinator.send('@[Người Ngoài](agent:outsider-id) việc riêng')
      ).resolves.toBe('started');

      // An unknown mention is not a recipient: the message goes to the leader, who answers.
      const log = await teamLog(current);
      const row = log.find((entry) => entry.content.includes('việc riêng'));
      expect(row!.to).toEqual([current.lead.id]);
    });

    // §4.2: the drain is the ONE way a running turn receives a message, and the cursor is
    // the read receipt — so a second drain returns nothing.
    it('drains each message once, advancing the cursor', async () => {
      harness = await createHarness({
        teamPatch: { autoSplitEnabled: true },
        scripts: { [LEAD_MODEL]: async () => loopResult('Chào bạn.') },
      });
      const current = harness;
      const target = current.employees[0]!;

      await current.coordinator.send(`@[${target.name}](agent:${target.id}) đổi hướng`);

      const first = await current.coordinator.drainInbox(target.id);
      expect(first).toHaveLength(1);
      expect(first[0]!.content).toContain('đổi hướng');

      const second = await current.coordinator.drainInbox(target.id);
      expect(second).toEqual([]);

      const cursor = await getCursor(current.team.id, target.id, current.db);
      expect(cursor.lastSeq).toBeGreaterThan(0);
    });

    // §1.1: the drain advances over the whole log but returns only what names the reader.
    it('advances past messages it was not addressed in, returning none of them', async () => {
      harness = await createHarness({
        teamPatch: { autoSplitEnabled: true },
        scripts: { [LEAD_MODEL]: async () => loopResult('Chào bạn.') },
      });
      const current = harness;
      const target = current.employees[0]!;

      await current.coordinator.send('Xin chào');

      const drained = await current.coordinator.drainInbox(target.id);
      expect(drained).toEqual([]);
      // The cursor covers the WHOLE log (so "seen" is real), including the leader's own
      // reply — the agent simply owes nothing to any of it.
      const log = await current.db.teamMessages
        .where('teamId')
        .equals(current.team.id)
        .toArray();
      const cursor = await getCursor(current.team.id, target.id, current.db);
      expect(cursor.lastSeq).toBe(Math.max(...log.map((row) => row.seq)));
    });

    // team-chat-leader-stall: a message sent while the lead is turning used to be advanced
    // past by the active turn's drain (→ "seen") and then dropped when that turn ended.
    it('starts a follow-up lead turn for plain messages that arrive while the lead is turning', async () => {
      const firstTurnStarted = deferred();
      const firstTurnGate = deferred();
      const leadPrompts: string[] = [];
      const questions = ['Câu hỏi số 1', 'Câu hỏi số 2', 'Câu hỏi số 3'];

      harness = await createHarness({
        scripts: {
          [LEAD_MODEL]: async (options) => {
            const text = lastTextOf(options);
            leadPrompts.push(text);
            await options.beforeToolRound!(1, options.signal);
            if (text === 'Việc đầu tiên') {
              firstTurnStarted.release();
              await firstTurnGate.promise;
            }
            return loopResult('Xong.');
          },
        },
      });
      const current = harness;

      const sent = current.coordinator.send('Việc đầu tiên');
      await firstTurnStarted.promise;

      // Sent while the lead's runtime is live and `leadTurnKind === 'thinking'`.
      // Each must be queued as its own answer, not silently acknowledged and dropped.
      for (const question of questions) await current.coordinator.send(question);

      firstTurnGate.release();
      await sent;
      // Follow-ups are chained on the lead runtime after the active turn.
      await waitFor(() => questions.every((q) => leadPrompts.includes(q)), 5000);
      await waitForReady(current.coordinator);

      for (const question of questions) expect(leadPrompts).toContain(question);

      // The queued rows must be marked "đã xem" by their OWN follow-up turns, even though
      // the busy turn's drain deliberately skipped them while claimed.
      const rows = await current.db.teamMessages
        .where('teamId')
        .equals(current.team.id)
        .filter((row) => questions.includes(row.content))
        .toArray();
      expect(rows).toHaveLength(questions.length);
      await waitForLeadCursor(current, Math.max(...rows.map((row) => row.seq)));
    });

    it('marks a queued follow-up as seen even when its turn has no tool round', async () => {
      const firstTurnStarted = deferred();
      const firstTurnGate = deferred();
      const beforeToolRoundCalls: string[] = [];
      harness = await createHarness({
        scripts: {
          [LEAD_MODEL]: async (options) => {
            const text = lastTextOf(options);
            if (text === 'Việc đầu tiên') {
              await options.beforeToolRound!(1, options.signal);
              firstTurnStarted.release();
              await firstTurnGate.promise;
            } else {
              // Deliberately no tool round: the turn ends straight with loopResult.
              beforeToolRoundCalls.push(text);
            }
            return loopResult('Xong.');
          },
        },
      });
      const current = harness;

      const sent = current.coordinator.send('Việc đầu tiên');
      await firstTurnStarted.promise;
      await expect(current.coordinator.send('Câu hỏi không tool round')).resolves.toBe('steered');

      firstTurnGate.release();
      await sent;
      await waitFor(() => beforeToolRoundCalls.includes('Câu hỏi không tool round'), 5000);
      await waitForReady(current.coordinator);

      expect(beforeToolRoundCalls).toContain('Câu hỏi không tool round');
      const row = await current.db.teamMessages
        .where('teamId')
        .equals(current.team.id)
        .filter((entry) => entry.content === 'Câu hỏi không tool round')
        .first();
      expect(row).toBeDefined();
      await waitForLeadCursor(current, row!.seq);
    });

    it('claims a plain message before any await so a busy drain cannot answer it twice', async () => {
      const firstTurnStarted = deferred();
      const firstTurnGate = deferred();
      const drains: string[][] = [];
      const leadPrompts: string[] = [];
      harness = await createHarness({
        scripts: {
          [LEAD_MODEL]: async (options) => {
            const text = lastTextOf(options);
            leadPrompts.push(text);
            const injected = (await options.beforeToolRound!(1, options.signal)) ?? [];
            drains.push(injected.map((row) => String(row.content)));
            if (text === 'Việc đầu tiên') {
              firstTurnStarted.release();
              await firstTurnGate.promise;
            }
            return loopResult('Xong.');
          },
        },
      });
      const current = harness;
      const sent = current.coordinator.send('Việc đầu tiên');
      await firstTurnStarted.promise;

      await expect(current.coordinator.send('Câu hỏi riêng')).resolves.toBe('steered');
      // The busy turn's drain runs a second round before it ends; the claimed row must NOT
      // be injected there (its own chained turn is the sole answer).
      const busyDrain = (await current.coordinator.drainInbox(current.lead.id));
      expect(busyDrain.some((row) => String(row.content).includes('Câu hỏi riêng'))).toBe(false);

      firstTurnGate.release();
      await sent;
      await waitFor(() => leadPrompts.includes('Câu hỏi riêng'), 5000);
      await waitForReady(current.coordinator);

      const allInjected = drains.flat().join('\n');
      expect(allInjected).not.toContain('Câu hỏi riêng');
      expect(leadPrompts.filter((row) => row === 'Câu hỏi riêng')).toHaveLength(1);
    });

    it('keeps attachment identity on a queued lead reply after a newer send overwrites turn state', async () => {
      const firstTurnStarted = deferred();
      const firstTurnGate = deferred();
      const attachedByPrompt = new Map<string, string[] | undefined>();
      harness = await createHarness({
        scripts: {
          [LEAD_MODEL]: async (options) => {
            const text = lastTextOf(options);
            attachedByPrompt.set(text, options.attachedPaths as string[] | undefined);
            if (text === 'Việc đầu tiên') {
              firstTurnStarted.release();
              await firstTurnGate.promise;
            }
            return loopResult('Xong.');
          },
        },
      });
      const current = harness;
      const sent = current.coordinator.send('Việc đầu tiên');
      await firstTurnStarted.promise;
      await expect(
        current.coordinator.send('Câu có file', ['/repo/queued.pdf'])
      ).resolves.toBe('steered');
      // A newer send mutates the shared per-recipient map; the queued turn must keep its own snapshot.
      await expect(current.coordinator.send('Câu mới không file')).resolves.toBe('steered');
      firstTurnGate.release();
      await sent;
      await waitFor(() => attachedByPrompt.has('Câu có file'), 5000);
      await waitForReady(current.coordinator);
      expect(attachedByPrompt.get('Câu có file')).toEqual(['/repo/queued.pdf']);
      expect(attachedByPrompt.get('Câu mới không file')).toBeUndefined();
    });

    it('a later Stop cancels a follow-up already shifted off the lead reply queue', async () => {
      const firstTurnStarted = deferred();
      const firstTurnGate = deferred();
      const leadPrompts: string[] = [];
      harness = await createHarness({
        scripts: {
          [LEAD_MODEL]: async (options) => {
            const text = lastTextOf(options);
            leadPrompts.push(text);
            await options.beforeToolRound!(1, options.signal);
            if (text === 'Việc đầu tiên') {
              firstTurnStarted.release();
              await firstTurnGate.promise;
            }
            return loopResult('Xong.');
          },
        },
      });
      const current = harness;
      const sent = current.coordinator.send('Việc đầu tiên');
      await firstTurnStarted.promise;

      await expect(current.coordinator.send('Câu hỏi bị hủy')).resolves.toBe('steered');
      current.coordinator.stopAgent(current.lead.id);

      firstTurnGate.release();
      await sent;
      await sleep(80);
      expect(leadPrompts).not.toContain('Câu hỏi bị hủy');
    });
  });

  // 37.1 R6/R9/R12/R14: everyone may speak to everyone, one message may name several
  // recipients, and every answer says what it answers.
  describe('real chat: send_message, multi-recipient, reply linkage (R6, R9, R12, R14)', () => {
    const teamLog = async (current: Harness) =>
      current.db.teamMessages.where('teamId').equals(current.team.id).sortBy('seq');

    it('R6: the leader sends a message to an idle agent and the agent runs a turn', async () => {
      const seenByAgent: string[] = [];
      harness = await createHarness({
        teamPatch: { autoSplitEnabled: true },
        scripts: {
          [LEAD_MODEL]: async (options) => {
            await options.executeToolFn!(
              'send_message',
              { to: [harness!.employees[0]!.id], content: 'Kiểm tra giúp mình luồng đối soát' },
              harness!.db,
              options.signal
            );
            return loopResult('Đã hỏi An.');
          },
          [EMP_A_MODEL]: async (options) => {
            seenByAgent.push(String(options.messages.at(-1)?.content ?? ''));
            return loopResult('Đã kiểm tra xong.');
          },
        },
      });
      const current = harness;

      await current.coordinator.send('Kiểm tra luồng đối soát');
      await waitForReady(current.coordinator);

      const log = await teamLog(current);
      const sent = log.find((row) => row.from === current.lead.id && row.kind === 'chat');
      expect(sent).toBeDefined();
      expect(sent!.to).toEqual([current.employees[0]!.id]);
      // The row must ALSO be in the transcript, or the user never sees what the leader said
      // and the agent's answer renders above the question it answers.
      const rendered = await current.db.chatMessages.get(sent!.id);
      expect(rendered?.content).toBe('Kiểm tra giúp mình luồng đối soát');
      expect(rendered?.agentId).toBe(current.lead.id);
      expect(seenByAgent).toHaveLength(1);
      expect(seenByAgent[0]).toContain('Kiểm tra giúp mình luồng đối soát');
    });

    // Phase 3 T1: employee → lead through `send_message`, NOT the report path. Report is the
    // terminal of an assignment (`teamRunCoordinator.ts:1435-1460`, covered by
    // `reportReplyProjection.test.ts`); `send_message` is a chat the employee opens between
    // turns. Both reach the lead, so the assertion that tells them apart is `kind: 'chat'`.
    it('T1: an employee sends a message to the lead and the lead runs exactly one turn', async () => {
      const leadPrompts: string[] = [];
      harness = await createHarness({
        teamPatch: { autoSplitEnabled: true },
        scripts: {
          [LEAD_MODEL]: async (options) => {
            leadPrompts.push(String(options.messages.at(-1)?.content ?? ''));
            return loopResult('Đã nắm.');
          },
          [EMP_A_MODEL]: async (options) => {
            await options.executeToolFn!(
              'send_message',
              { to: [harness!.lead.id], content: 'Cần thêm dữ liệu đối soát tháng 9' },
              harness!.db,
              options.signal
            );
            return loopResult('Đã hỏi trưởng nhóm.');
          },
        },
      });
      const current = harness;
      const sender = current.employees[0]!;

      // A mention starts the employee's own turn; nothing else opens one for it.
      await current.coordinator.send(`@[${sender.name}](agent:${sender.id}) làm báo cáo`);
      await waitForReady(current.coordinator);

      const log = await teamLog(current);
      const fromEmployee = log.find((row) => row.from === sender.id && row.kind === 'chat');
      expect(fromEmployee, 'không có row chat employee→lead (đang chứng minh nhầm đường report?)').toBeDefined();
      expect(fromEmployee!.to).toEqual([current.lead.id]);
      expect(fromEmployee!.kind).toBe('chat');

      // One message, two projections: the chat row must carry the SAME id.
      const rendered = await current.db.chatMessages.get(fromEmployee!.id);
      expect(rendered?.content).toBe('Cần thêm dữ liệu đối soát tháng 9');

      // The lead's own turn read it. The lead runs the mention/none here, so exactly one
      // further lead turn is the wake-up this test is about.
      const leadTurnsThatSawIt = leadPrompts.filter((text) =>
        text.includes('Cần thêm dữ liệu đối soát tháng 9')
      );
      expect(leadTurnsThatSawIt).toHaveLength(1);
    });

    // Phase 3 T2: agent ↔ agent. The peer runs, and the lead is NOT woken — waking it would
    // make every peer chat a lead turn and defeat the point of a peer channel.
    it('T2: an employee messages an idle peer and the lead is not woken', async () => {
      const leadPrompts: string[] = [];
      const peerSaw: string[] = [];
      harness = await createHarness({
        teamPatch: { autoSplitEnabled: true },
        scripts: {
          [LEAD_MODEL]: async (options) => {
            leadPrompts.push(String(options.messages.at(-1)?.content ?? ''));
            return loopResult('Đã nắm.');
          },
          [EMP_A_MODEL]: async (options) => {
            await options.executeToolFn!(
              'send_message',
              { to: [harness!.employees[1]!.id], content: 'Chuẩn bị test plan nhé' },
              harness!.db,
              options.signal
            );
            return loopResult('Đã nhờ Bình.');
          },
          [EMP_B_MODEL]: async (options) => {
            peerSaw.push(String(options.messages.at(-1)?.content ?? ''));
            return loopResult('Đã chuẩn bị.');
          },
        },
      });
      const current = harness;
      const sender = current.employees[0]!;
      const peer = current.employees[1]!;

      await current.coordinator.send(`@[${sender.name}](agent:${sender.id}) lo phần đối soát`);
      await waitForReady(current.coordinator);

      const log = await teamLog(current);
      const fromEmployee = log.find((row) => row.from === sender.id && row.kind === 'chat');
      expect(fromEmployee).toBeDefined();
      expect(fromEmployee!.to).toEqual([peer.id]);
      const rendered = await current.db.chatMessages.get(fromEmployee!.id);
      expect(rendered?.content).toBe('Chuẩn bị test plan nhé');

      expect(peerSaw).toHaveLength(1);
      expect(peerSaw[0]).toContain('Chuẩn bị test plan nhé');
      // The lead answered only the user's mention turn; the peer chat added no lead turn.
      expect(leadPrompts.filter((text) => text.includes('Chuẩn bị test plan nhé'))).toEqual([]);
    });

    it('R6: a lead parked on a delegatee reports waiting, never lead-thinking', async () => {      const employeeGate = deferred();
      const leadGate = deferred();
      harness = await createHarness({
        scripts: {
          [LEAD_MODEL]: async (options) => {
            await options.executeToolFn!(
              'send_message',
              { to: [harness!.employees[0]!.id], content: 'Kiểm tra giúp mình' },
              harness!.db,
              options.signal
            );
            await leadGate.promise;
            return loopResult('Đã có câu trả lời.');
          },
          [EMP_A_MODEL]: async () => {
            await employeeGate.promise;
            return loopResult('Đã kiểm tra xong.');
          },
        },
      });
      const current = harness;
      const leadRow = () =>
        current.coordinator.getState().agents.find((row) => row.agentId === current.lead.id);

      const sent = current.coordinator.send('Kiểm tra luồng đối soát');
      // The lead's runtime is open, but it is parked inside `send_message`; the delegated
      // agent is what is actually working.
      await waitFor(() => leadRow()?.status === 'waiting');
      expect(current.coordinator.getState().phase).toBe('batch-running');
      expect(aiTurnManager.getTurn(`team:${current.team.id}`)?.streamingStatusLabel).toBe(
        'Đang chờ báo cáo'
      );
      expect(
        current.coordinator.getState().agents.find(
          (row) => row.agentId === current.employees[0]!.id
        )?.status
      ).toBe('running');
      // The concurrent-lead guard still holds while it waits: a plain message steers.
      await expect(current.coordinator.send('Chen ngang')).resolves.toBe('steered');
      expect(leadRow()?.status).toBe('waiting');

      // The agent's report ends the wait; the lead is genuinely processing again.
      employeeGate.release();
      await waitFor(() => leadRow()?.status === 'running');
      expect(aiTurnManager.getTurn(`team:${current.team.id}`)?.streamingStatusLabel).toBeNull();
      leadGate.release();
      await sent;
      await waitForReady(current.coordinator);
    });

    it('R6: a stopped lead is never resurrected to running when its wait ends', async () => {
      const employeeGate = deferred();
      harness = await createHarness({
        scripts: {
          [LEAD_MODEL]: async (options) => {
            await options.executeToolFn!(
              'send_message',
              { to: [harness!.employees[0]!.id], content: 'Kiểm tra giúp mình' },
              harness!.db,
              options.signal
            );
            return loopResult('Đã có câu trả lời.');
          },
          [EMP_A_MODEL]: async () => {
            await employeeGate.promise;
            return loopResult('Đã kiểm tra xong.');
          },
        },
      });
      const current = harness;
      const leadRow = () =>
        current.coordinator.getState().agents.find((row) => row.agentId === current.lead.id);

      const sent = current.coordinator.send('Kiểm tra luồng đối soát');
      await waitFor(() => leadRow()?.status === 'waiting');

      current.coordinator.stopAgent(current.lead.id);
      expect(leadRow()?.status).toBe('stopped');

      employeeGate.release();
      await sent;
      expect(leadRow()?.status).toBe('stopped');
      await waitForReady(current.coordinator);
    });

    it('R9: an agent sends a message to the leader and the leader answers', async () => {
      const leadSaw: string[] = [];
      harness = await createHarness({
        teamPatch: { autoSplitEnabled: true },
        scripts: {
          [LEAD_MODEL]: async (options) => {
            leadSaw.push(String(options.messages.at(-1)?.content ?? ''));
            return loopResult('Đã nắm.');
          },
          [EMP_A_MODEL]: async (options) => {
            await options.executeToolFn!(
              'send_message',
              { to: [harness!.lead.id], content: 'Cần thêm dữ liệu đối soát tháng 9' },
              harness!.db,
              options.signal
            );
            return loopResult('Đã hỏi trưởng nhóm.');
          },
        },
      });
      const current = harness;
      const target = current.employees[0]!;

      await current.coordinator.send(`@[${target.name}](agent:${target.id}) làm báo cáo`);
      await waitForReady(current.coordinator);

      const log = await teamLog(current);
      const fromAgent = log.find((row) => row.from === target.id && row.kind === 'chat');
      expect(fromAgent).toBeDefined();
      expect(fromAgent!.to).toEqual([current.lead.id]);
      // The leader's own turn is what ran the script, so it read the message in the same turn.
      expect(leadSaw.join('\n')).toContain('Cần thêm dữ liệu đối soát tháng 9');
    });

    it('one routing per lead turn: delegate_batch then send_message is refused', async () => {
      let secondResult = '';
      harness = await createHarness({
        teamPatch: { autoSplitEnabled: true, concurrencyLimit: 1 },
        scripts: {
          [LEAD_MODEL]: async (options) => {
            await options.executeToolFn!(
              'delegate_batch',
              { assignments: [{ agentId: harness!.employees[0]!.id, task: 'Việc 1' }] },
              harness!.db,
              options.signal
            );
            secondResult = await options.executeToolFn!(
              'send_message',
              { to: [harness!.employees[0]!.id], content: 'Việc 1' },
              harness!.db,
              options.signal
            );
            return loopResult('Đã giao việc.');
          },
          [EMP_A_MODEL]: async () => loopResult('A xong'),
        },
      });
      const current = harness;

      await current.coordinator.send('Làm báo cáo');
      await waitForReady(current.coordinator);

      expect(JSON.parse(secondResult).code).toBe('ROUTE_ALREADY_CHOSEN');
      // The agent got ONE delivery, not two.
      const log = await teamLog(current);
      const toAgent = log.filter((row) => row.to.includes(current.employees[0]!.id));
      expect(toAgent).toHaveLength(1);
    });

    it('one routing per lead turn: send_message then delegate_batch is refused', async () => {
      let secondResult = '';
      harness = await createHarness({
        scripts: {
          [LEAD_MODEL]: async (options) => {
            await options.executeToolFn!(
              'send_message',
              { to: [harness!.employees[0]!.id], content: 'Java có kiểu Integer không?' },
              harness!.db,
              options.signal
            );
            secondResult = await options.executeToolFn!(
              'delegate_batch',
              { assignments: [{ agentId: harness!.employees[0]!.id, task: 'Trả lời câu hỏi' }] },
              harness!.db,
              options.signal
            );
            return loopResult('Đã hỏi.');
          },
          [EMP_A_MODEL]: async () => loopResult('Có, Integer là kiểu wrapper.'),
        },
      });
      const current = harness;

      await current.coordinator.send('hỏi An giúp tôi java có kiểu Integer không');
      await waitForReady(current.coordinator);

      expect(JSON.parse(secondResult).code).toBe('ROUTE_ALREADY_CHOSEN');
      // No batch was opened, so no plan card was ever shown for a one-line question.
      expect(current.coordinator.getState().lastPlan).toBeNull();
    });

    // The duplicate the rule exists to prevent is ONE PERSON receiving the same request
    // twice. Answering the user and asking a different agent in the same turn is one reply
    // plus one question — refusing it made the leader unable to say "đang chờ xác nhận".
    it('allows send_message to the user plus delegate_batch to a different agent', async () => {
      let delegateResult = '';
      harness = await createHarness({
        teamPatch: { autoSplitEnabled: true, concurrencyLimit: 1 },
        scripts: {
          [LEAD_MODEL]: async (options) => {
            await options.executeToolFn!(
              'send_message',
              { to: [USER_PARTICIPANT_ID], content: 'Đang chờ Evra xác nhận nghiệp vụ.' },
              harness!.db,
              options.signal
            );
            delegateResult = await options.executeToolFn!(
              'delegate_batch',
              { assignments: [{ agentId: harness!.employees[0]!.id, task: 'Viết REQ-01' }] },
              harness!.db,
              options.signal
            );
            return loopResult('Đã giao việc.');
          },
          [EMP_A_MODEL]: async () => loopResult('REQ-01 xong'),
        },
      });
      const current = harness;

      await current.coordinator.send('Làm REQ-01 đi');
      await waitForReady(current.coordinator);

      expect(JSON.parse(delegateResult).refused).toBeUndefined();
      const log = await teamLog(current);
      expect(log.some((row) => row.to.includes(USER_PARTICIPANT_ID))).toBe(true);
      expect(
        log.some(
          (row) =>
            row.kind === 'instruction' && row.to.includes(current.employees[0]!.id)
        )
      ).toBe(true);
    });

    it('allows delegate_batch to one agent plus send_message to another', async () => {
      let messageResult = '';
      harness = await createHarness({
        teamPatch: { autoSplitEnabled: true, concurrencyLimit: 1 },
        scripts: {
          [LEAD_MODEL]: async (options) => {
            await options.executeToolFn!(
              'delegate_batch',
              { assignments: [{ agentId: harness!.employees[0]!.id, task: 'Viết REQ-01' }] },
              harness!.db,
              options.signal
            );
            messageResult = await options.executeToolFn!(
              'send_message',
              { to: [harness!.employees[1]!.id], content: 'Chuẩn bị test plan nhé' },
              harness!.db,
              options.signal
            );
            return loopResult('Đã giao.');
          },
          [EMP_A_MODEL]: async () => loopResult('REQ-01 xong'),
          [EMP_B_MODEL]: async () => loopResult('Đã chuẩn bị.'),
        },
      });
      const current = harness;

      await current.coordinator.send('Chuẩn bị test plan');
      await waitForReady(current.coordinator);

      expect(JSON.parse(messageResult).refused).toBeUndefined();
      const log = await teamLog(current);
      expect(
        log.some((row) => row.kind === 'chat' && row.to.includes(current.employees[1]!.id))
      ).toBe(true);
    });

    it('a mention-started agent answer is logged, so it has a read receipt', async () => {
      harness = await createHarness({
        scripts: {
          [LEAD_MODEL]: async () => loopResult('Chào.'),
          [EMP_A_MODEL]: async () => loopResult('Có, Integer là kiểu wrapper.'),
        },
      });
      const current = harness;
      const target = current.employees[0]!;

      await current.coordinator.send(
        `@[${target.name}](agent:${target.id}) java có kiểu Integer không`
      );
      await waitForReady(current.coordinator);

      const log = await teamLog(current);
      const answer = log.find(
        (row) => row.from === target.id && row.content.includes('Integer')
      );
      // No assignment exists on this path, so the report branch never ran. Without this row
      // no cursor can cover the answer and the user sees no receipt on it. The USER asked,
      // so the user is the addressee — logging it as a report to the leader made the
      // transcript say the agent answered someone else.
      expect(answer).toBeDefined();
      expect(answer!.to).toEqual([USER_PARTICIPANT_ID]);
      expect(answer!.kind).toBe('chat');
    });

    it('R9: an agent still cannot call delegate_batch', async () => {
      let refusal = '';
      harness = await createHarness({
        teamPatch: { autoSplitEnabled: true },
        scripts: {
          [LEAD_MODEL]: async () => loopResult('Chào.'),
          [EMP_A_MODEL]: async (options) => {
            refusal = await options.executeToolFn!(
              'delegate_batch',
              { assignments: [{ agentId: harness!.employees[1]!.id, task: 'Việc' }] },
              harness!.db,
              options.signal
            );
            return loopResult('Xong.');
          },
        },
      });
      const current = harness;
      const target = current.employees[0]!;

      await current.coordinator.send(`@[${target.name}](agent:${target.id}) tự làm đi`);
      await waitForReady(current.coordinator);

      expect(JSON.parse(refusal).refused).toBe(true);
    });

    it('R12: tagging two agents sends ONE message addressed to both, and both run', async () => {
      const ran: string[] = [];
      harness = await createHarness({
        scripts: {
          [LEAD_MODEL]: async () => loopResult('Chào.'),
          [EMP_A_MODEL]: async () => {
            ran.push('A');
            return loopResult('A xong');
          },
          [EMP_B_MODEL]: async () => {
            ran.push('B');
            return loopResult('B xong');
          },
        },
      });
      const current = harness;
      const [a, b] = current.employees;

      await current.coordinator.send(
        `@[${a!.name}](agent:${a!.id}) @[${b!.name}](agent:${b!.id}) cùng xem việc này`
      );
      await waitForReady(current.coordinator);

      const log = await teamLog(current);
      const userRows = log.filter((row) => row.from === USER_PARTICIPANT_ID);
      expect(userRows).toHaveLength(1);
      expect(userRows[0]!.to).toEqual([a!.id, b!.id]);
      expect(ran.sort()).toEqual(['A', 'B']);
    });

    it('R14: an agent report answers its instruction row', async () => {
      harness = await createHarness({
        teamPatch: { autoSplitEnabled: true, concurrencyLimit: 1 },
        scripts: {
          [LEAD_MODEL]: async (options) => {
            await options.executeToolFn!(
              'delegate_batch',
              { assignments: [{ agentId: harness!.employees[0]!.id, task: 'Việc 1' }] },
              harness!.db,
              options.signal
            );
            return loopResult('Đã giao việc.');
          },
          [EMP_A_MODEL]: async () => loopResult('A xong'),
        },
      });
      const current = harness;

      await current.coordinator.send('Làm báo cáo');
      await waitForReady(current.coordinator);

      const log = await teamLog(current);
      const instruction = log.find((row) => row.kind === 'instruction')!;
      const report = log.find((row) => row.kind === 'report')!;
      expect(report.replyToId).toBe(instruction.id);

      // The rendered row carries the same link, so the UI can quote it.
      const chatReport = await current.db.chatMessages.get(report.id);
      expect(chatReport?.replyToId).toBe(instruction.id);
    });

    it('R14: the leader synthesis answers the user message that started the run', async () => {
      harness = await createHarness({
        teamPatch: { autoSplitEnabled: true, concurrencyLimit: 1 },
        scripts: {
          [LEAD_MODEL]: async (options) => {
            await options.executeToolFn!(
              'delegate_batch',
              { assignments: [{ agentId: harness!.employees[0]!.id, task: 'Việc 1' }] },
              harness!.db,
              options.signal
            );
            return loopResult('Đã giao việc.');
          },
          [EMP_A_MODEL]: async () => loopResult('A xong'),
        },
      });
      const current = harness;

      await current.coordinator.send('Làm báo cáo');
      await waitForReady(current.coordinator);

      const log = await teamLog(current);
      const userRow = log.find((row) => row.from === USER_PARTICIPANT_ID)!;
      const synthesis = log.find((row) => row.kind === 'synthesis')!;
      expect(synthesis.replyToId).toBe(userRow.id);
    });

    it('R7: the prompt carries only the newest 10 turns, never the whole log', async () => {
      const promptSizes: number[] = [];
      harness = await createHarness({
        scripts: {
          [LEAD_MODEL]: async (options) => {
            promptSizes.push(options.messages.length);
            return loopResult('Chào.');
          },
        },
      });
      const current = harness;
      for (let index = 0; index < 15; index += 1) {
        await saveTeamMessage(
          {
            threadId: current.threadId,
            role: index % 2 === 0 ? 'user' : 'assistant',
            content: `Tin cũ số ${index}`,
          },
          current.db
        );
      }

      await current.coordinator.send('Xin chào');
      await waitForReady(current.coordinator);

      const last = await current.db.chatMessages
        .where('threadId')
        .equals(current.threadId)
        .toArray();
      expect(last.length).toBeGreaterThan(10);
      // The transcript row count is unbounded; the prompt is not.
      expect(promptSizes[0]).toBeLessThanOrEqual(10 + 2);
    });
  });

  // WR-04: a parked dispatch can take a free slot between pre-validation and the apply
  // loop. The abort must land BEFORE `createAssignment`, or two turns start for one agent
  // and the replacement hits TURN_IN_PROGRESS after the leader was told it applied.
  describe('amend race (WR-04)', () => {
    const assignmentsFor = (employees: AiEmployee[]) =>
      employees.map((row, index) => ({ agentId: row.id, task: `Việc ${index + 1}` }));

    it('refuses the whole list when a row went live after pre-validation', async () => {
      const gate = deferred();
      let response = '';
      let cancelStatus = '';
      harness = await createHarness({
        teamPatch: { autoSplitEnabled: true, concurrencyLimit: 1 },
        scripts: {
          [LEAD_MODEL]: async (options) => {
            await options.executeToolFn!(
              'delegate_batch',
              { assignments: assignmentsFor(harness!.employees) },
              harness!.db,
              options.signal
            );
            const rows = await harness!.db.aiTeamAssignments.toArray();
            const cancel = rows.find(
              (row) => row.agentId === harness!.employees[2]!.id && row.runStatus === 'queued'
            )!;
            const rewrite = rows.find(
              (row) => row.agentId === harness!.employees[1]!.id && row.runStatus === 'queued'
            )!;
            // The rewrite target starts behind the amend's back — the race WR-04 closes.
            await harness!.db.aiTeamAssignments.update(rewrite.id, {
              runStatus: 'running',
              startedAt: new Date().toISOString(),
            });
            response = await options.executeToolFn!(
              'amend_assignments',
              {
                operations: [
                  { op: 'cancel', assignmentId: cancel.id },
                  { op: 'rewrite_task', assignmentId: rewrite.id, task: 'Việc mới' },
                ],
              },
              harness!.db,
              options.signal
            );
            cancelStatus = (await harness!.db.aiTeamAssignments.get(cancel.id))!.runStatus;
            // The fixture row is not dispatched, so settle it or the poll would wait on it.
            await harness!.db.aiTeamAssignments.update(rewrite.id, {
              runStatus: 'stopped',
              stopReason: 'leader-amend',
            });
            return loopResult('Không sửa được.');
          },
          [EMP_A_MODEL]: async () => {
            await gate.promise;
            return loopResult('A xong');
          },
          [EMP_B_MODEL]: async () => loopResult('B xong'),
          [EMP_C_MODEL]: async () => loopResult('C xong'),
        },
      });
      const current = harness;

      const sent = current.coordinator.send('Làm báo cáo');
      await waitFor(() => current.coordinator.getRunningCount() === 1);
      await sleep(30);
      gate.release();
      await sent;
      await waitForReady(current.coordinator);

      expect(JSON.parse(response)).toMatchObject({ refused: true, code: 'NOT_QUEUED' });
      // All-or-nothing: the cancel in the SAME list was not applied either.
      expect(cancelStatus).toBe('queued');
      const attempts = (await current.db.aiTeamAssignments.toArray())
        .filter((row) => row.agentId === current.employees[1]!.id)
        .map((row) => row.attemptNo);
      expect(attempts).toEqual([1]);
    });

    // WR-03: a dispatch already past the retired check can still reach the transition. The
    // transition's `null` is the authoritative "this row is not mine" signal — ignoring it
    // ran a turn whose report the settled guard then dropped.
    it('aborts the turn when the queued→running transition loses the row', async () => {
      const started: string[] = [];
      harness = await createHarness({
        teamPatch: { autoSplitEnabled: true, concurrencyLimit: 1 },
        scripts: {
          [LEAD_MODEL]: async (options) => {
            await options.executeToolFn!(
              'delegate_batch',
              { assignments: [{ agentId: harness!.employees[0]!.id, task: 'Việc 1' }] },
              harness!.db,
              options.signal
            );
            return loopResult('Đã giao việc.');
          },
          [EMP_A_MODEL]: async () => {
            started.push('emp-a');
            return loopResult('A xong');
          },
        },
      });
      const current = harness;
      const target = current.employees[0]!;
      const table = current.db.aiTeamAssignments;
      const realGet = table.get.bind(table);
      let faked = false;
      // One shot: the FIRST in-transaction read of this row is `transitionAssignment`'s, and
      // it reports the row as already taken — the exact interleaving WR-03 describes.
      const spy = vi.spyOn(table, 'get').mockImplementation((async (id: string) => {
        const row = await realGet(id);
        if (faked || row === undefined || Dexie.currentTransaction === null) return row;
        if (row.agentId !== target.id) return row;
        faked = true;
        return { ...row, runStatus: 'running' };
      }) as never);

      try {
        await current.coordinator.send('Làm báo cáo');
        await waitForReady(current.coordinator);
      } finally {
        spy.mockRestore();
      }

      // The runtime never started for the lost row.
      expect(started).toEqual([]);
      // The row is terminal, not left `queued` for the settle poll to hang on.
      const row = (await current.db.aiTeamAssignments.toArray()).find(
        (candidate) => candidate.agentId === target.id
      )!;
      expect(['done', 'stopped', 'error', 'skipped']).toContain(row.runStatus);
    });

    // WR-03: the finalize is the authoritative claim. If it loses the row, dispatching the
    // replacement would start a SECOND turn for one agent while the leader is told it applied.
    it('refuses the rewrite when the finalize loses the row', async () => {
      const gate = deferred();
      let response = '';
      harness = await createHarness({
        teamPatch: { autoSplitEnabled: true, concurrencyLimit: 1 },
        scripts: {
          [LEAD_MODEL]: async (options) => {
            await options.executeToolFn!(
              'delegate_batch',
              { assignments: assignmentsFor(harness!.employees) },
              harness!.db,
              options.signal
            );
            const rewrite = (await harness!.db.aiTeamAssignments.toArray()).find(
              (row) => row.agentId === harness!.employees[1]!.id && row.runStatus === 'queued'
            )!;
            const table = harness!.db.aiTeamAssignments;
            const realGet = table.get.bind(table);
            let faked = false;
            // One shot: the first in-transaction read of the rewrite row is the finalize's.
            const spy = vi.spyOn(table, 'get').mockImplementation((async (id: string) => {
              const row = await realGet(id);
              if (faked || row === undefined || Dexie.currentTransaction === null) return row;
              if (id !== rewrite.id) return row;
              faked = true;
              return { ...row, runStatus: 'running' };
            }) as never);
            try {
              response = await options.executeToolFn!(
                'amend_assignments',
                { operations: [{ op: 'rewrite_task', assignmentId: rewrite.id, task: 'Việc mới' }] },
                harness!.db,
                options.signal
              );
            } finally {
              spy.mockRestore();
            }
            // The fake only changed what the transaction SAW; the row is still `queued` and
            // has no dispatch task, so settle it or the settle poll would wait on it.
            await harness!.db.aiTeamAssignments.update(rewrite.id, {
              runStatus: 'stopped',
              stopReason: 'leader-amend',
            });
            return loopResult('Không sửa được.');
          },
          [EMP_A_MODEL]: async () => {
            await gate.promise;
            return loopResult('A xong');
          },
          [EMP_B_MODEL]: async () => loopResult('B xong'),
          [EMP_C_MODEL]: async () => loopResult('C xong'),
        },
      });
      const current = harness;

      const sent = current.coordinator.send('Làm báo cáo');
      await waitFor(() => current.coordinator.getRunningCount() === 1);
      await sleep(30);
      gate.release();
      await sent;
      await waitForReady(current.coordinator);

      expect(JSON.parse(response)).toMatchObject({ refused: true, code: 'NOT_QUEUED' });
      // No replacement attempt was created for the row that left `queued`.
      const attempts = (await current.db.aiTeamAssignments.toArray())
        .filter((row) => row.agentId === current.employees[1]!.id)
        .map((row) => row.attemptNo);
      expect(attempts).toEqual([1]);
    });
  });

  // WR-05: the bounded settle poll used to `break` straight into the synthesis path, closing
  // the batch while rows were still live. A later `send()` then opened a SECOND batch and
  // overwrote `assignmentIdsByAgent`, leaving a phantom `running` entry behind.
  describe('settle poll deadline (WR-05)', () => {
    it('defaults the settle poll deadline to 30 minutes', () => {
      expect(DEFAULT_SETTLE_POLL_DEADLINE_MS).toBe(1_800_000);
      const source = readFileSync(
        new URL('../../../../src/services/ai/office/teamRunCoordinator.ts', import.meta.url),
        'utf8'
      );
      // Wiring check: the constant is the default AND the old inline literal is gone.
      expect(source).toContain('?? DEFAULT_SETTLE_POLL_DEADLINE_MS');
      expect(source).not.toContain('?? 120_000');
    });

    it('finalizes a stuck row instead of closing the batch around it', async () => {
      const synthesisPrompts: string[] = [];
      harness = await createHarness({
        teamPatch: { autoSplitEnabled: true, concurrencyLimit: 1 },
        settlePollDeadlineMs: 50,
        synthesisScript: async (options) => {
          synthesisPrompts.push(
            options.messages
              .filter((message) => message.role === 'system')
              .map((message) => String(message.content))
              .join('\n')
          );
          return loopResult('Đã tổng hợp.');
        },
        scripts: {
          [LEAD_MODEL]: async (options) => {
            await options.executeToolFn!(
              'delegate_batch',
              { assignments: [{ agentId: harness!.employees[0]!.id, task: 'Việc 1' }] },
              harness!.db,
              options.signal
            );
            // A queued row nobody dispatches — the poll can never see it settle.
            const batch = (await harness!.db.aiTeamBatches.toArray())[0]!;
            await createAssignment(
              {
                batchId: batch.id,
                agentId: harness!.employees[1]!.id,
                agentName: harness!.employees[1]!.name,
                model: EMP_B_MODEL,
                task: 'Việc mồ côi',
              },
              harness!.db
            );
            return loopResult('Đã giao việc.');
          },
          [EMP_A_MODEL]: async () => loopResult('A xong'),
          [EMP_B_MODEL]: async () => loopResult('B xong'),
        },
      });
      const current = harness;

      await current.coordinator.send('Làm báo cáo');
      await waitForReady(current.coordinator);

      // The stuck row got a terminal triple rather than being reported as still running.
      const stuck = (await current.db.aiTeamAssignments.toArray()).find(
        (row) => row.task === 'Việc mồ côi'
      )!;
      expect(stuck).toMatchObject({ runStatus: 'stopped', stopReason: 'tool-limit' });
      // No phantom live agent survives the deadline.
      expect(
        current.coordinator.getState().agents.some((row) => row.status === 'running')
      ).toBe(false);
      // The batch really closed, so the next send starts a new turn rather than steering.
      expect(synthesisPrompts).toHaveLength(1);
    });

  });

  describe('amend_assignments (37.1 D-06/D-07/D-08/D-27)', () => {
    const assignmentsFor = (employees: AiEmployee[]) =>
      employees.map((row, index) => ({ agentId: row.id, task: `Việc ${index + 1}` }));

    const reportsFor = async (current: Harness, assignmentId: string) =>
      (
        await current.db.chatMessages.where('threadId').equals(current.threadId).toArray()
      ).filter((row) => row.assignmentId === assignmentId && row.messageKind === 'report');

    it('cancels queued assignments so their agents never start', async () => {
      const gate = deferred();
      const started: string[] = [];
      harness = await createHarness({
        teamPatch: { autoSplitEnabled: true, concurrencyLimit: 1 },
        scripts: {
          [LEAD_MODEL]: async (options) => {
            await options.executeToolFn!(
              'delegate_batch',
              { assignments: assignmentsFor(harness!.employees) },
              harness!.db,
              options.signal
            );
            const queued = (await harness!.db.aiTeamAssignments.toArray()).filter(
              (row) => row.runStatus === 'queued'
            );
            await options.executeToolFn!(
              'amend_assignments',
              {
                operations: queued.map((row) => ({
                  op: 'cancel',
                  assignmentId: row.id,
                  reason: 'không cần nữa',
                })),
              },
              harness!.db,
              options.signal
            );
            return loopResult('Đã huỷ hai việc.');
          },
          [EMP_A_MODEL]: async () => {
            started.push(EMP_A_MODEL);
            await gate.promise;
            return loopResult('A xong');
          },
          [EMP_B_MODEL]: async () => {
            started.push(EMP_B_MODEL);
            return loopResult('B xong');
          },
          [EMP_C_MODEL]: async () => {
            started.push(EMP_C_MODEL);
            return loopResult('C xong');
          },
        },
      });
      const current = harness;

      const sent = current.coordinator.send('Làm báo cáo');
      await waitFor(() => current.coordinator.getRunningCount() === 1);
      await sleep(30);
      gate.release();
      await sent;
      await waitForReady(current.coordinator);

      // The queued agents never started — only the one that already held the slot.
      expect(started).toEqual([EMP_A_MODEL]);
      expect(current.coordinator.getRunningCount()).toBe(0);

      for (const employee of current.employees.slice(1)) {
        const row = (await current.db.aiTeamAssignments.toArray()).find(
          (candidate) => candidate.agentId === employee.id
        )!;
        expect(row).toMatchObject({
          runStatus: 'stopped',
          stopReason: 'leader-amend',
          incomplete: true,
        });
        // T-37.1-22: the terminal writer inserted the report row, so no banner appears.
        expect(await reportsFor(current, row.id)).toHaveLength(1);
      }
      expect(await listInterruptedAssignments(current.threadId, current.db)).toEqual([]);
    });

    it('rewrites a queued assignment into a new attempt that actually runs', async () => {
      const gate = deferred();
      const instructions: string[] = [];
      const synthesisPrompts: string[] = [];
      harness = await createHarness({
        teamPatch: { autoSplitEnabled: true, concurrencyLimit: 1 },
        synthesisScript: async (options) => {
          synthesisPrompts.push(
            options.messages
              .filter((message) => message.role === 'system')
              .map((message) => String(message.content))
              .join('\n')
          );
          return loopResult('Đã tổng hợp.');
        },
        scripts: {
          [LEAD_MODEL]: async (options) => {
            await options.executeToolFn!(
              'delegate_batch',
              { assignments: assignmentsFor(harness!.employees) },
              harness!.db,
              options.signal
            );
            const rows = await harness!.db.aiTeamAssignments.toArray();
            const rewrite = rows.find(
              (row) => row.agentId === harness!.employees[1]!.id && row.runStatus === 'queued'
            )!;
            const cancel = rows.find(
              (row) => row.agentId === harness!.employees[2]!.id && row.runStatus === 'queued'
            )!;
            await options.executeToolFn!(
              'amend_assignments',
              {
                operations: [
                  { op: 'rewrite_task', assignmentId: rewrite.id, task: 'Việc mới cho B' },
                  { op: 'cancel', assignmentId: cancel.id },
                ],
              },
              harness!.db,
              options.signal
            );
            return loopResult('Đã sửa việc.');
          },
          [EMP_A_MODEL]: async () => {
            await gate.promise;
            return loopResult('A xong');
          },
          [EMP_B_MODEL]: async (options) => {
            instructions.push(String(options.messages.at(-1)?.content ?? ''));
            return loopResult('B xong việc mới');
          },
          [EMP_C_MODEL]: async () => loopResult('C xong'),
        },
      });
      const current = harness;
      const target = current.employees[1]!;

      const sent = current.coordinator.send('Làm báo cáo');
      await waitFor(() => current.coordinator.getRunningCount() === 1);
      await sleep(30);
      gate.release();
      await sent;
      await waitForReady(current.coordinator);

      const rows = (await current.db.aiTeamAssignments.toArray()).filter(
        (row) => row.agentId === target.id
      );
      expect(rows.map((row) => row.attemptNo).sort()).toEqual([1, 2]);
      const first = rows.find((row) => row.attemptNo === 1)!;
      const second = rows.find((row) => row.attemptNo === 2)!;
      expect(first).toMatchObject({ runStatus: 'skipped', stopReason: 'leader-amend' });
      expect(second).toMatchObject({ runStatus: 'done', task: 'Việc mới cho B' });
      expect(second.retryOfAssignmentId).toBe(first.id);
      // The replacement really ran, with the new task.
      expect(instructions).toEqual(['Việc mới cho B']);
      expect(synthesisPrompts[0]).toContain('B xong việc mới');
    });

    it('refuses a running assignment with no ledger write', async () => {
      const gate = deferred();
      let refusal = '';
      harness = await createHarness({
        teamPatch: { autoSplitEnabled: true, concurrencyLimit: 1 },
        scripts: {
          [LEAD_MODEL]: async (options) => {
            await options.executeToolFn!(
              'delegate_batch',
              { assignments: assignmentsFor(harness!.employees) },
              harness!.db,
              options.signal
            );
            const running = (await harness!.db.aiTeamAssignments.toArray()).find(
              (row) => row.runStatus === 'running'
            )!;
            refusal = await options.executeToolFn!(
              'amend_assignments',
              { operations: [{ op: 'cancel', assignmentId: running.id }] },
              harness!.db,
              options.signal
            );
            return loopResult('Không huỷ được.');
          },
          [EMP_A_MODEL]: async () => {
            await gate.promise;
            return loopResult('A xong');
          },
          [EMP_B_MODEL]: async () => loopResult('B xong'),
          [EMP_C_MODEL]: async () => loopResult('C xong'),
        },
      });
      const current = harness;

      const sent = current.coordinator.send('Làm báo cáo');
      await waitFor(() => current.coordinator.getRunningCount() === 1);
      await sleep(30);
      gate.release();
      await sent;
      await waitForReady(current.coordinator);

      expect(JSON.parse(refusal)).toMatchObject({ refused: true, code: 'NOT_QUEUED' });
      const running = (await current.db.aiTeamAssignments.toArray()).find(
        (row) => row.agentId === current.employees[0]!.id
      )!;
      expect(running).toMatchObject({ runStatus: 'done', stopReason: 'none' });
    });

    it('refuses an assignment id from another batch', async () => {
      const gate = deferred();
      let refusal = '';
      harness = await createHarness({
        teamPatch: { autoSplitEnabled: true, concurrencyLimit: 1 },
        scripts: {
          [LEAD_MODEL]: async (options) => {
            await options.executeToolFn!(
              'delegate_batch',
              { assignments: assignmentsFor(harness!.employees) },
              harness!.db,
              options.signal
            );
            // A row in a DIFFERENT batch must never be addressable from this one.
            const otherBatch = await openBatch(
              {
                teamId: harness!.team.id,
                threadId: harness!.threadId,
                batchIndex: 99,
                userRequest: 'lô khác',
                leadId: harness!.lead.id,
                planSnapshot: { original: [] },
                planDecision: 'auto',
              },
              harness!.db
            );
            const foreign = await createAssignment(
              {
                batchId: otherBatch.id,
                agentId: harness!.employees[1]!.id,
                agentName: 'Bình',
                model: EMP_B_MODEL,
                task: 'Việc của lô khác',
              },
              harness!.db
            );
            refusal = await options.executeToolFn!(
              'amend_assignments',
              { operations: [{ op: 'cancel', assignmentId: foreign.id }] },
              harness!.db,
              options.signal
            );
            return loopResult('Không thuộc lô này.');
          },
          [EMP_A_MODEL]: async () => {
            await gate.promise;
            return loopResult('A xong');
          },
          [EMP_B_MODEL]: async () => loopResult('B xong'),
          [EMP_C_MODEL]: async () => loopResult('C xong'),
        },
      });
      const current = harness;

      const sent = current.coordinator.send('Làm báo cáo');
      await waitFor(() => current.coordinator.getRunningCount() === 1);
      await sleep(30);
      gate.release();
      await sent;
      await waitForReady(current.coordinator);

      expect(JSON.parse(refusal)).toMatchObject({
        refused: true,
        code: 'ASSIGNMENT_NOT_IN_BATCH',
      });
      const foreign = (await current.db.aiTeamAssignments.toArray()).find(
        (row) => row.task === 'Việc của lô khác'
      )!;
      expect(foreign.runStatus).toBe('queued');
    });

    it('refuses an employee caller at tier-1 dispatch', async () => {
      let refusal = '';
      harness = await createHarness({
        scripts: {
          [EMP_A_MODEL]: async (options) => {
            refusal = await options.executeToolFn!(
              'amend_assignments',
              { operations: [{ op: 'cancel', assignmentId: 'anything' }] },
              harness!.db,
              options.signal
            );
            return loopResult('A xong');
          },
        },
      });
      const current = harness;

      await current.coordinator.send(
        `@[${current.employees[0]!.name}](agent:${current.employees[0]!.id}) kiểm tra`
      );

      expect(refusal).toBe(EMPLOYEE_AMEND_REFUSAL);
      expect(await current.db.aiTeamAssignments.count()).toBe(0);
    });

    // CR-02: the roster check used to live in the apply loop, so [cancel A, rewrite B] with a
    // de-rostered B cancelled A and THEN reported a total refusal.
    it('refuses the whole list before mutating when a rewrite target left the roster', async () => {
      const gate = deferred();
      let refusal = '';
      let cancelStatusAfterRefusal = '';
      harness = await createHarness({
        teamPatch: { autoSplitEnabled: true, concurrencyLimit: 1 },
        scripts: {
          [LEAD_MODEL]: async (options) => {
            await options.executeToolFn!(
              'delegate_batch',
              { assignments: assignmentsFor(harness!.employees) },
              harness!.db,
              options.signal
            );
            const rows = await harness!.db.aiTeamAssignments.toArray();
            const cancel = rows.find(
              (row) => row.agentId === harness!.employees[2]!.id && row.runStatus === 'queued'
            )!;
            // A queued row whose agent is no longer in the roster — the ledger state a
            // mid-batch de-roster leaves behind.
            const orphan = await createAssignment(
              {
                batchId: cancel.batchId,
                agentId: '00000000-0000-4000-8000-00000000dead',
                agentName: 'Đã rời nhóm',
                model: EMP_B_MODEL,
                task: 'Việc cũ',
              },
              harness!.db
            );
            refusal = await options.executeToolFn!(
              'amend_assignments',
              {
                operations: [
                  { op: 'cancel', assignmentId: cancel.id },
                  { op: 'rewrite_task', assignmentId: orphan.id, task: 'Việc mới' },
                ],
              },
              harness!.db,
              options.signal
            );
            // The fixture row is not dispatched, so settle it or the batch's ledger poll
            // would wait on a `queued` row nobody owns.
            await harness!.db.aiTeamAssignments.update(orphan.id, {
              runStatus: 'stopped',
              stopReason: 'leader-amend',
            });
            // Snapshot NOW: the batch keeps running after the refusal, so a later read would
            // show the cancel target's eventual terminal status instead of "not cancelled".
            cancelStatusAfterRefusal = (await harness!.db.aiTeamAssignments.get(cancel.id))!
              .runStatus;
            return loopResult('Không sửa được.');
          },
          [EMP_A_MODEL]: async () => {
            await gate.promise;
            return loopResult('A xong');
          },
          [EMP_B_MODEL]: async () => loopResult('B xong'),
          [EMP_C_MODEL]: async () => loopResult('C xong'),
        },
      });
      const current = harness;

      const sent = current.coordinator.send('Làm báo cáo');
      await waitFor(() => current.coordinator.getRunningCount() === 1);
      await sleep(30);
      gate.release();
      await sent;
      await waitForReady(current.coordinator);

      expect(JSON.parse(refusal)).toMatchObject({ refused: true, code: 'AGENT_NOT_IN_ROSTER' });
      // The cancel in the SAME list must not have been applied at refusal time.
      expect(cancelStatusAfterRefusal).toBe('queued');
    });

  });

  describe('Phase 38 plan 07 — real usage reaches the ledger split (AIO-BUDGET-02, AIO-BUDGET-03)', () => {
    const memberRowFor = async (current: Harness, agentId: string) =>
      (await current.db.aiTeamMembers.where('teamId').equals(current.team.id).toArray()).find(
        (row) => row.agentId === agentId
      )!;

    it('lands a provider report as two numbers, cache charged as input (AIO-BUDGET-02, D-09)', async () => {
      harness = await createHarness({
        teamPatch: { budgetTokens: 100000 },
        scripts: {
          [EMP_A_MODEL]: async (options) => {
            options.onUsage?.({
              promptTokens: 900,
              completionTokens: 100,
              totalTokens: 1000,
              cacheReadTokens: 50,
            });
            return loopResult('A xong');
          },
        },
      });
      const current = harness;
      const employee = current.employees[0]!;

      await current.coordinator.send('@[An](agent:' + employee.id + ') việc A');

      const row = await memberRowFor(current, employee.id);
      expect(row.inputTokens).toBe(950);
      expect(row.outputTokens).toBe(100);
      expect(row.usedTokens).toBe(1050);
      expect(row.usageEstimated).toBeUndefined();
    });

    it('diffs a cumulative report per side instead of double counting (AIO-BUDGET-02)', async () => {
      harness = await createHarness({
        teamPatch: { budgetTokens: 100000 },
        scripts: {
          [EMP_A_MODEL]: async (options) => {
            // The runtime forwards CUMULATIVE totals: round 1 = 300/100 (400), round 2 adds
            // 600 input so the cumulative report is 900/100 (1000).
            options.onUsage?.({ promptTokens: 300, completionTokens: 100 });
            options.onUsage?.({ promptTokens: 600, completionTokens: 0 });
            return loopResult('A xong');
          },
        },
      });
      const current = harness;
      const employee = current.employees[0]!;

      await current.coordinator.send('@[An](agent:' + employee.id + ') việc A');

      const row = await memberRowFor(current, employee.id);
      expect(row.inputTokens! + row.outputTokens!).toBe(1000);
    });

    it('writes nothing to Dexie while the turn is still running (D-22)', async () => {
      const gate = deferred();
      let midTurnRow: { inputTokens?: number | undefined; outputTokens?: number | undefined } | null =
        null;
      let harnessRef: Harness | null = null;
      harness = await createHarness({
        teamPatch: { budgetTokens: 100000 },
        scripts: {
          [EMP_A_MODEL]: async (options) => {
            options.onUsage?.({ promptTokens: 900, completionTokens: 100 });
            const rows = await harnessRef!.db.aiTeamMembers
              .where('teamId')
              .equals(harnessRef!.team.id)
              .toArray();
            midTurnRow = rows.find((row) => row.agentId === harnessRef!.employees[0]!.id)!;
            await gate.promise;
            return loopResult('A xong');
          },
        },
      });
      harnessRef = harness;
      const current = harness;
      const employee = current.employees[0]!;

      const sent = current.coordinator.send('@[An](agent:' + employee.id + ') việc A');
      await waitFor(() => midTurnRow !== null);
      // D-22: the live snapshot already shows the report; the ledger has not been touched.
      expect(midTurnRow!.inputTokens ?? 0).toBe(0);
      expect(midTurnRow!.outputTokens ?? 0).toBe(0);
      expect(
        current.coordinator.getState().memberUsage.find((row) => row.agentId === employee.id)
          ?.inputTokens
      ).toBe(900);

      gate.release();
      await sent;
      expect((await memberRowFor(current, employee.id)).inputTokens).toBe(900);
    });

    it('charges a callback-less turn as an estimate, marked estimated (AIO-BUDGET-02, D-10)', async () => {
      harness = await createHarness({
        teamPatch: { budgetTokens: 100000 },
        scripts: { [EMP_A_MODEL]: async () => loopResult('A xong') },
      });
      const current = harness;
      const employee = current.employees[0]!;

      await current.coordinator.send('@[An](agent:' + employee.id + ') việc A');

      const row = await memberRowFor(current, employee.id);
      expect(row.usageEstimated).toBe(true);
      expect(row.inputTokens).toBeGreaterThan(0);
    });

    it('keeps the reported number when a later round reports nothing (D-08)', async () => {
      harness = await createHarness({
        teamPatch: { budgetTokens: 100000 },
        scripts: {
          [EMP_A_MODEL]: async (options) => {
            options.onUsage?.({ promptTokens: 200, completionTokens: 50 });
            return loopResult('A xong');
          },
        },
      });
      const current = harness;
      const employee = current.employees[0]!;

      await current.coordinator.send('@[An](agent:' + employee.id + ') việc A');

      const row = await memberRowFor(current, employee.id);
      expect(row.usageEstimated).toBeUndefined();
      expect(row.inputTokens).toBe(200);
      expect(row.outputTokens).toBe(50);
    });

    it('charges an aborted stream for the text it received (D-12)', async () => {
      harness = await createHarness({
        teamPatch: { budgetTokens: 100000 },
        scripts: {
          [EMP_A_MODEL]: async (options) => {
            options.onTextChunk?.('partial answer');
            throw new DOMException('Aborted', 'AbortError');
          },
        },
      });
      const current = harness;
      const employee = current.employees[0]!;

      await current.coordinator.send('@[An](agent:' + employee.id + ') việc A');

      const row = await memberRowFor(current, employee.id);
      expect(row.usageEstimated).toBe(true);
      expect(row.outputTokens).toBeGreaterThan(0);
    });

    it('ignores a stale report for a superseded accounting key (D-11, source selection)', async () => {
      let staleReport: (() => void) | null = null;
      harness = await createHarness({
        teamPatch: { budgetTokens: 100000 },
        scripts: {
          [EMP_A_MODEL]: async (options) => {
            staleReport = () => options.onUsage?.({ promptTokens: 5000, completionTokens: 5000 });
            options.onUsage?.({ promptTokens: 100, completionTokens: 10 });
            return loopResult('A xong');
          },
        },
      });
      const current = harness;
      const employee = current.employees[0]!;

      await current.coordinator.send('@[An](agent:' + employee.id + ') việc A');
      staleReport!();
      await sleep(20);

      const row = await memberRowFor(current, employee.id);
      expect(row.inputTokens).toBe(100);
      expect(row.outputTokens).toBe(10);
    });

    it('stamps the attempt row with the estimate settled before the patch (R2-B3)', async () => {
      let harnessRef: Harness | null = null;
      harness = await createHarness({
        teamPatch: { autoSplitEnabled: true, budgetTokens: 100000 },
        scripts: {
          [LEAD_MODEL]: async (options) => {
            await options.executeToolFn!(
              'delegate_batch',
              { assignments: [{ agentId: harnessRef!.employees[0]!.id, task: 'Việc 1' }] },
              harnessRef!.db,
              options.signal
            );
            return loopResult('Đã giao.');
          },
          [EMP_A_MODEL]: async () => loopResult('A xong'),
        },
      });
      harnessRef = harness;
      const current = harness;

      await current.coordinator.send('Làm báo cáo');
      await waitForReady(current.coordinator);

      const rows = await current.db.aiTeamAssignments.toArray();
      expect(rows).toHaveLength(1);
      expect(rows[0]!.runStatus).toBe('done');
      expect(rows[0]!.inputTokens).toBeGreaterThan(0);
      expect(rows[0]!.usageEstimated).toBe(true);
    });

    it('measures the payload before dispatch and never charges it (D-07)', async () => {
      let seen: { provisional: number; persisted: number } | null = null;
      let harnessRef: Harness | null = null;
      harness = await createHarness({
        teamPatch: { budgetTokens: 100000 },
        scripts: {
          [EMP_A_MODEL]: async () => {
            const usage = harnessRef!.coordinator
              .getState()
              .memberUsage.find((row) => row.agentId === harnessRef!.employees[0]!.id);
            const rows = await harnessRef!.db.aiTeamMembers
              .where('teamId')
              .equals(harnessRef!.team.id)
              .toArray();
            seen = {
              provisional: usage?.provisionalInputTokens ?? 0,
              persisted:
                rows.find((row) => row.agentId === harnessRef!.employees[0]!.id)?.usedTokens ?? 0,
            };
            return loopResult('A xong');
          },
        },
      });
      harnessRef = harness;
      const current = harness;
      const employee = current.employees[0]!;

      await current.coordinator.send('@[An](agent:' + employee.id + ') việc A');

      // D-07: measured before the model call, and NOT in the ledger while the turn runs.
      expect(seen!.provisional).toBeGreaterThan(0);
      expect(seen!.persisted).toBe(0);
    });

    it('lets a reported number replace the provisional guess instead of stacking (D-07)', async () => {
      harness = await createHarness({
        teamPatch: { budgetTokens: 100000 },
        scripts: {
          [EMP_A_MODEL]: async (options) => {
            options.onUsage?.({ promptTokens: 900, completionTokens: 100 });
            return loopResult('A xong');
          },
        },
      });
      const current = harness;
      const employee = current.employees[0]!;

      await current.coordinator.send('@[An](agent:' + employee.id + ') việc A');

      const row = await memberRowFor(current, employee.id);
      expect(row.inputTokens).toBe(900);
      expect(
        current.coordinator.getState().memberUsage.find((entry) => entry.agentId === employee.id)
          ?.provisionalInputTokens
      ).toBe(0);
    });

    it('dispatches the turn even when the encoder throws (D-07, never blocks)', async () => {
      setEncoderLoaderForTests(async () => {
        throw new Error('no tokenizer');
      });
      let ran = false;
      harness = await createHarness({
        teamPatch: { budgetTokens: 100000 },
        scripts: {
          [EMP_A_MODEL]: async () => {
            ran = true;
            return loopResult('A xong');
          },
        },
      });
      const current = harness;
      const employee = current.employees[0]!;

      await current.coordinator.send('@[An](agent:' + employee.id + ') việc A');

      expect(ran).toBe(true);
      expect(
        current.coordinator.getState().agents.find((row) => row.agentId === employee.id)?.status
      ).toBe('done');
      expect(
        current.coordinator.getState().memberUsage.find((entry) => entry.agentId === employee.id)
          ?.provisionalInputTokens
      ).toBe(0);
    });

    it('gives each attempt of a retry its own usage row and charges each once (AIO-BUDGET-03, D-11)', async () => {
      let bAttempts = 0;
      let harnessRef: Harness | null = null;
      harness = await createHarness({
        teamPatch: { autoSplitEnabled: true, budgetTokens: 100000 },
        scripts: {
          [LEAD_MODEL]: async (options) => {
            await options.executeToolFn!(
              'delegate_batch',
              { assignments: [{ agentId: harnessRef!.employees[1]!.id, task: 'Việc B' }] },
              harnessRef!.db,
              options.signal
            );
            return loopResult('Đã giao.');
          },
          [EMP_B_MODEL]: async (options) => {
            bAttempts += 1;
            if (bAttempts === 1) {
              options.onUsage?.({ promptTokens: 300, completionTokens: 50 });
              throw new Error('B hỏng lần một');
            }
            options.onUsage?.({ promptTokens: 200, completionTokens: 20 });
            return loopResult('B xong lần hai.');
          },
        },
      });
      harnessRef = harness;
      const current = harness;
      const agentId = current.employees[1]!.id;

      await current.coordinator.send('Làm báo cáo');
      await waitForReady(current.coordinator);

      const first = (await current.db.aiTeamAssignments.toArray()).find(
        (row) => row.agentId === agentId
      )!;
      expect(first.runStatus).toBe('error');
      expect(first.inputTokens).toBe(300);
      expect(first.outputTokens).toBe(50);

      await current.coordinator.retryAssignment(first.id);

      const rows = (await current.db.aiTeamAssignments.toArray()).filter(
        (row) => row.agentId === agentId
      );
      expect(rows).toHaveLength(2);
      const second = rows.find((row) => row.attemptNo === 2)!;
      // D-11: attempt 2 records its OWN numbers; attempt 1 is untouched.
      expect(second.inputTokens).toBe(200);
      expect(second.outputTokens).toBe(20);
      expect((await current.db.aiTeamAssignments.get(first.id))!.inputTokens).toBe(300);

      const member = await memberRowFor(current, agentId);
      expect(member.inputTokens).toBe(500);
      expect(member.outputTokens).toBe(70);
    });

    it('reconciles live counters to the ledger once an employee turn settles (D-22)', async () => {
      harness = await createHarness({
        teamPatch: { budgetTokens: 100000 },
        scripts: {
          [EMP_A_MODEL]: async (options) => {
            options.onUsage?.({ promptTokens: 400, completionTokens: 60 });
            return loopResult('A xong');
          },
        },
      });
      const current = harness;
      const employee = current.employees[0]!;
      const snapshots: Array<{ input: number; output: number }> = [];
      current.coordinator.subscribe(() => {
        const usage = current.coordinator
          .getState()
          .memberUsage.find((row) => row.agentId === employee.id);
        if (usage) snapshots.push({ input: usage.inputTokens, output: usage.outputTokens });
      });

      await current.coordinator.send('@[An](agent:' + employee.id + ') việc A');
      await sleep(20);

      const member = await memberRowFor(current, employee.id);
      expect(member.inputTokens).toBe(400);
      expect(member.outputTokens).toBe(60);
      // D-22: the last snapshot a subscriber saw carries the persisted numbers.
      expect(snapshots.at(-1)).toEqual({ input: 400, output: 60 });
    });

    it('reconciles a leader-only turn and writes no attempt row (D-22)', async () => {
      harness = await createHarness({
        teamPatch: { budgetTokens: 100000 },
        scripts: {
          [LEAD_MODEL]: async (options) => {
            options.onUsage?.({ promptTokens: 120, completionTokens: 30 });
            return loopResult('Xong.');
          },
        },
      });
      const current = harness;
      current.roster.memberAgentIds.push(current.lead.id);

      await current.coordinator.send('Xin chào');
      await sleep(20);

      const member = await memberRowFor(current, current.lead.id);
      expect(member.inputTokens).toBe(120);
      expect(member.outputTokens).toBe(30);
      const usage = current.coordinator
        .getState()
        .memberUsage.find((row) => row.agentId === current.lead.id);
      expect(usage?.inputTokens).toBe(120);
      expect(await current.db.aiTeamAssignments.count()).toBe(0);
    });

    // UAT 38: a member that already used 150k must not read as this turn's 15k report —
    // the sidebar rendered the per-request split as the member total, so a team past its
    // threshold snapped back to 23% the moment the leader finished.
    it('exposes the cumulative used split, not one request report (UAT 38)', async () => {
      harness = await createHarness({
        teamPatch: { budgetTokens: 100000 },
        scripts: {
          [LEAD_MODEL]: async (options) => {
            options.onUsage?.({ promptTokens: 15_000, completionTokens: 0 });
            return loopResult('Xong.');
          },
        },
      });
      const current = harness;
      current.roster.memberAgentIds.push(current.lead.id);
      const leadRow = await memberRowFor(current, current.lead.id);
      await current.db.aiTeamMembers.update(leadRow.id, {
        usedTokens: 137_076,
        inputTokens: 137_076,
        outputTokens: 0,
      });

      await current.coordinator.send('Xin chào');
      await sleep(20);

      const usage = current.coordinator
        .getState()
        .memberUsage.find((row) => row.agentId === current.lead.id);
      // One request's report …
      expect(usage?.inputTokens).toBe(15_000);
      // … the member's cumulative total the sidebar must render.
      expect(usage?.usedInputTokens).toBe(152_076);
      expect(usage?.usedOutputTokens).toBe(0);
    });

    it('charges a request once even when the terminal seam runs twice (duplicate guard)', async () => {
      let harnessRef: Harness | null = null;
      harness = await createHarness({
        teamPatch: { autoSplitEnabled: true, budgetTokens: 100000 },
        scripts: {
          [LEAD_MODEL]: async (options) => {
            await options.executeToolFn!(
              'delegate_batch',
              { assignments: [{ agentId: harnessRef!.employees[0]!.id, task: 'Việc A' }] },
              harnessRef!.db,
              options.signal
            );
            return loopResult('Đã giao.');
          },
          [EMP_A_MODEL]: async (options) => {
            options.onUsage?.({ promptTokens: 250, completionTokens: 25 });
            return loopResult('A xong');
          },
        },
      });
      harnessRef = harness;
      const current = harness;

      await current.coordinator.send('Làm báo cáo');
      await waitForReady(current.coordinator);

      const row = (await current.db.aiTeamAssignments.toArray())[0]!;
      const before = await memberRowFor(current, row.agentId);
      // A second terminal call for an already-settled attempt: the flushed-key guard makes
      // the flush a no-op, so the ledger must not move.
      await current.coordinator.finalizeAttempt(row.id, 'done', 'done', 'none');
      const after = await memberRowFor(current, row.agentId);

      expect(before.inputTokens).toBe(250);
      expect(after.inputTokens).toBe(250);
      expect(after.outputTokens).toBe(25);
    });

    it('leaves numeric usage on every settled attempt row, reported or estimated (AIO-BUDGET-03)', async () => {
      let harnessRef: Harness | null = null;
      harness = await createHarness({
        teamPatch: { autoSplitEnabled: true, budgetTokens: 100000 },
        scripts: {
          [LEAD_MODEL]: async (options) => {
            await options.executeToolFn!(
              'delegate_batch',
              {
                assignments: [
                  { agentId: harnessRef!.employees[0]!.id, task: 'Việc A' },
                  { agentId: harnessRef!.employees[1]!.id, task: 'Việc B' },
                ],
              },
              harnessRef!.db,
              options.signal
            );
            return loopResult('Đã giao.');
          },
          [EMP_A_MODEL]: async (options) => {
            options.onUsage?.({ promptTokens: 300, completionTokens: 40 });
            return loopResult('A xong');
          },
          // B never reports: its row must still carry numbers, flagged estimated.
          [EMP_B_MODEL]: async () => loopResult('B xong'),
        },
      });
      harnessRef = harness;
      const current = harness;

      await current.coordinator.send('Làm báo cáo');
      await waitForReady(current.coordinator);

      const rows = await current.db.aiTeamAssignments.toArray();
      expect(rows).toHaveLength(2);
      for (const row of rows) {
        expect(typeof row.inputTokens).toBe('number');
        expect(typeof row.outputTokens).toBe('number');
      }
      const reported = rows.find((row) => row.agentId === current.employees[0]!.id)!;
      const estimated = rows.find((row) => row.agentId === current.employees[1]!.id)!;
      expect(reported).toMatchObject({ inputTokens: 300, outputTokens: 40 });
      expect(reported.usageEstimated).toBeUndefined();
      expect(estimated.usageEstimated).toBe(true);
      expect(estimated.inputTokens).toBeGreaterThan(0);
    });

    // WR-05: the live budget/usage maps were merged, never rebuilt, so a member removed
    // since the last hydrate kept a stale pair and warned forever.
    it('drops a removed member from the live budget maps (WR-05)', async () => {
      // 1000 split over 4 members = a 250 share, so 1000 charged is well past 80%.
      harness = await createHarness({
        useSeam: true,
        teamPatch: { budgetTokens: 1000 },
        scripts: {
          [EMP_A_MODEL]: async (options) => {
            options.onUsage?.({ promptTokens: 900, completionTokens: 100 });
            return loopResult('A xong');
          },
        },
      });
      const current = harness;
      const employee = current.employees[0]!;

      await current.coordinator.send('@[An](agent:' + employee.id + ') việc A');
      await waitForReady(current.coordinator);
      expect(current.coordinator.getState().budgetWarnings.member).toBe(true);

      // The member leaves the roster and the DB between turns.
      current.roster.memberAgentIds = current.roster.memberAgentIds.filter(
        (id) => id !== employee.id
      );
      current.roster.employees = current.roster.employees.filter((row) => row.id !== employee.id);
      await current.db.aiTeamMembers.where('teamId').equals(current.team.id).delete();
      await current.db.aiTeamMembers.bulkAdd(
        current.employees
          .filter((row) => row.id !== employee.id)
          .map((row) => ({
            id: crypto.randomUUID(),
            teamId: current.team.id,
            agentId: row.id,
            role: 'employee' as const,
            budgetTokens: 1000,
            usedTokens: 0,
            inputTokens: 0,
            outputTokens: 0,
          }))
      );

      await current.coordinator.send('Lượt sau');
      await waitForReady(current.coordinator);

      expect(current.coordinator.getState().budgetWarnings.member).toBe(false);
    });

    // WR-06: with no roster row the flush charged nothing but still stamped the attempt row.
    it('stamps zeros on an attempt whose agent has no member row (WR-06)', async () => {
      harness = await createHarness({
        useSeam: true,
        teamPatch: { autoSplitEnabled: true, budgetTokens: 100000 },
        scripts: {
          [LEAD_MODEL]: async (options) => {
            await options.executeToolFn!(
              'delegate_batch',
              { assignments: [{ agentId: harness!.employees[0]!.id, task: 'Việc A' }] },
              harness!.db,
              options.signal
            );
            return loopResult('Đã giao.');
          },
          [EMP_A_MODEL]: async (options) => {
            options.onUsage?.({ promptTokens: 500, completionTokens: 50 });
            return loopResult('A xong');
          },
        },
      });
      const current = harness;
      // The agent runs, but the turn's roster snapshot does not name it as a member — so
      // `memberIds` has no row to charge.
      current.roster.memberAgentIds = current.employees.slice(1).map((row) => row.id);

      await current.coordinator.send('Làm báo cáo');
      await waitForReady(current.coordinator);

      const rows = await current.db.aiTeamAssignments.toArray();
      expect(rows).toHaveLength(1);
      expect(rows[0]!.inputTokens ?? 0).toBe(0);
      expect(rows[0]!.outputTokens ?? 0).toBe(0);
    });

    // WR-07: reconcile overwrote an in-flight agent's live counters from the ledger, so its
    // numbers dropped until its next report.
    it('never lowers an in-flight agent when a sibling reconciles (WR-07)', async () => {
      const gate = deferred();
      harness = await createHarness({
        teamPatch: { autoSplitEnabled: true, budgetTokens: 100000 },
        scripts: {
          [LEAD_MODEL]: async (options) => {
            await options.executeToolFn!(
              'delegate_batch',
              {
                assignments: current.employees.map((row, index) => ({
                  agentId: row.id,
                  task: `Việc ${index + 1}`,
                })),
              },
              current.db,
              options.signal
            );
            return loopResult('Đã giao.');
          },
          [EMP_A_MODEL]: async (options) => {
            options.onUsage?.({ promptTokens: 100, completionTokens: 10 });
            return loopResult('A xong');
          },
          [EMP_B_MODEL]: async (options) => {
            options.onUsage?.({ promptTokens: 200, completionTokens: 20 });
            await gate.promise;
            return loopResult('B xong');
          },
          [EMP_C_MODEL]: async () => loopResult('C xong'),
        },
      });
      const current = harness;
      const bId = current.employees[1]!.id;

      const sent = current.coordinator.send('Làm báo cáo');
      await waitFor(
        () =>
          current.coordinator.getState().memberUsage.find((row) => row.agentId === bId)
            ?.inputTokens === 200
      );
      // A has settled and reconciled by now; B is still in flight.
      await sleep(30);
      const bUsage = current.coordinator
        .getState()
        .memberUsage.find((row) => row.agentId === bId);
      expect(bUsage?.inputTokens).toBe(200);
      expect(bUsage?.outputTokens).toBe(20);

      gate.release();
      await sent;
      await waitForReady(current.coordinator);
    });

    // WR-08: a terminal seam for one attempt must not flush another attempt's record.
    it('does not flush a later attempt from an earlier attempt’s terminal seam (WR-08)', async () => {
      const gate = deferred();
      let bAttempts = 0;
      harness = await createHarness({
        teamPatch: { autoSplitEnabled: true, budgetTokens: 100000 },
        scripts: {
          [LEAD_MODEL]: async (options) => {
            if (isSynthesisTurn(options)) return loopResult('Đã tổng hợp.');
            await options.executeToolFn!(
              'delegate_batch',
              { assignments: [{ agentId: harness!.employees[1]!.id, task: 'Việc B' }] },
              harness!.db,
              options.signal
            );
            return loopResult('Đã giao.');
          },
          [EMP_B_MODEL]: async (options) => {
            bAttempts += 1;
            if (bAttempts === 1) {
              options.onUsage?.({ promptTokens: 300, completionTokens: 50 });
              throw new Error('B hỏng lần một');
            }
            options.onUsage?.({ promptTokens: 200, completionTokens: 20 });
            await gate.promise;
            return loopResult('B xong lần hai.');
          },
        },
      });
      const current = harness;
      const agentId = current.employees[1]!.id;

      await current.coordinator.send('Làm báo cáo');
      await waitForReady(current.coordinator);
      const first = (await current.db.aiTeamAssignments.toArray()).find(
        (row) => row.agentId === agentId
      )!;

      const retried = current.coordinator.retryAssignment(first.id);
      await waitFor(
        () =>
          current.coordinator.getState().memberUsage.find((row) => row.agentId === agentId)
            ?.inputTokens === 200
      );

      // The earlier attempt's seam runs while the retry's record is live.
      await current.coordinator.finalizeAttempt(first.id, 'queued', 'stopped', 'user-per-agent');

      gate.release();
      await retried;

      const rows = (await current.db.aiTeamAssignments.toArray()).filter(
        (row) => row.agentId === agentId
      );
      const second = rows.find((row) => row.attemptNo === 2)!;
      // The retry's own numbers survived; its seam was not pre-empted.
      expect(second.inputTokens).toBe(200);
      expect(second.outputTokens).toBe(20);
      const member = await memberRowFor(current, agentId);
      expect(member.inputTokens).toBe(500);
      expect(member.outputTokens).toBe(70);
    });
  });

  describe('skill version pin (AIO-SKILL-05, D-17, D-18, D-19)', () => {
    /** Only employee A has a skill, so the batch is one attempt and the assertions stay tight. */
    const delegatingLead =
      (harnessRef: () => Harness): LoopScript =>
      async (options) => {
        await options.executeToolFn!(
          'delegate_batch',
          { assignments: [{ agentId: harnessRef().employees[0]!.id, task: 'Việc 1' }] },
          harnessRef().db,
          options.signal
        );
        return loopResult('Đã giao việc.');
      };

    /** Proposes then approves a version, which also overwrites `aiSkills` (D-07). */
    const approveVersion = async (current: Harness, body: string) => {
      const pending = await createSkillVersion(
        {
          skillId: current.skill.id,
          name: current.skill.name,
          description: current.skill.description,
          body,
        },
        current.db
      );
      return decideSkillVersion(pending.id, 'approved', current.db);
    };

    /**
     * Seeds approved v1 whose body is `# Bản 1`, dispatches one batch, and parks the employee
     * BEFORE it reads its skill — so the test controls exactly when the read happens.
     */
    async function startParkedBatch(state: { calls: number }) {
      const parked = deferred();
      const reads: string[] = [];
      harness = await createHarness({
        teamPatch: { autoSplitEnabled: true },
        scripts: {
          [LEAD_MODEL]: delegatingLead(() => harness!),
          [EMP_A_MODEL]: async (options) => {
            state.calls += 1;
            if (state.calls === 1) await parked.promise;
            reads.push(
              await options.executeToolFn!('read_skill', {}, harness!.db, options.signal)
            );
            return loopResult('A xong');
          },
        },
      });
      const current = harness;
      await approveVersion(current, '# Bản 1');
      // IN-06: no redundant `aiSkills` write here — `decideSkillVersion` already wrote the body
      // (D-07), and a manual put would hide whether that path actually fired.

      void current.coordinator.send('Làm báo cáo');
      await waitFor(() =>
        current.coordinator
          .getState()
          .agents.some(
            (row) => row.agentId === current.employees[0]!.id && row.status === 'running'
          )
      );
      return { current, reads, parked };
    }

    it('pins the newest approved version on the dispatched attempt (D-17)', async () => {
      harness = await createHarness({
        teamPatch: { autoSplitEnabled: true },
        scripts: {
          [LEAD_MODEL]: delegatingLead(() => harness!),
          [EMP_A_MODEL]: async () => loopResult('A xong'),
        },
      });
      const withVersion = harness;
      await approveVersion(withVersion, '# Bản 1');
      await withVersion.coordinator.send('Làm báo cáo');
      await waitForReady(withVersion.coordinator);

      const batchId = (await withVersion.db.aiTeamBatches.toArray())[0]!.id;
      const pinnedAttempt = (
        await withVersion.db.aiTeamAssignments.where('batchId').equals(batchId).toArray()
      )[0]!;
      expect(pinnedAttempt.skillVersion).toBe(2);

      // Baseline: no approved row means NO key at all — a literal 0 is unrestorable
      // (`BackupAiTeamAssignmentRecordSchema.skillVersion` is `.positive()`).
      await withVersion.db.delete();
      harness = await createHarness({
        teamPatch: { autoSplitEnabled: true },
        scripts: {
          [LEAD_MODEL]: delegatingLead(() => harness!),
          [EMP_A_MODEL]: async () => loopResult('A xong'),
        },
      });
      const baseline = harness;
      await baseline.coordinator.send('Làm báo cáo');
      await waitForReady(baseline.coordinator);

      const baselineBatchId = (await baseline.db.aiTeamBatches.toArray())[0]!.id;
      const attemptRow = (
        await baseline.db.aiTeamAssignments.where('batchId').equals(baselineBatchId).toArray()
      )[0]!;
      expect('skillVersion' in attemptRow).toBe(false);
    });

    it("mid-batch approval does not change a running agent's read_skill (D-18, D-19)", async () => {
      const { current, reads, parked } = await startParkedBatch({ calls: 0 });

      // Approving v2 rewrites `aiSkills` too — the running attempt must ignore both.
      await approveVersion(current, '# Bản 2');
      parked.release();
      await waitForReady(current.coordinator);

      expect(reads).toHaveLength(1);
      const body = JSON.parse(reads[0]!).body as string;
      expect(body).toContain('# Bản 1');
      expect(body).not.toContain('# Bản 2');
    });

    it('a new attempt after the approval reads the new version (D-19)', async () => {
      const state = { calls: 0 };
      const { current, reads, parked } = await startParkedBatch(state);

      await approveVersion(current, '# Bản 2');
      parked.release();
      await waitForReady(current.coordinator);

      // Same coordinator, same group — no relaunch, no new team.
      await current.coordinator.send('Làm lại');
      await waitForReady(current.coordinator);

      expect(reads).toHaveLength(2);
      expect(JSON.parse(reads[0]!).body).toContain('# Bản 1');
      const second = JSON.parse(reads[1]!).body as string;
      expect(second).toContain('# Bản 2');
      expect(second).not.toContain('# Bản 1');
    });
  });

  describe('teamRunCoordinator — team docs zones (AIO-DOCS-02..06, D-01..D-16)', () => {
    let docsHarness: Harness | null = null;

    afterEach(async () => {
      aiTurnManager.abortAll();
      for (const turn of aiTurnManager.getAllTurns()) aiTurnManager.finishTurn(turn.id);
      resetTokenEstimatorForTests();
      resetAllBudgetWarnings();
      notificationPayloads.length = 0;
      teamToolContexts.length = 0;
      sendDesktopNotification.mockClear();
      if (docsHarness) await docsHarness.db.delete();
      docsHarness = null;
    });

    const liveFolders = async (db: TaskPlannerDatabase) =>
      db.notes.filter((note) => note.type === 'folder' && !note.deletedAt).toArray();

    const memberRows = async (db: TaskPlannerDatabase, teamId: string) =>
      db.aiTeamMembers.where('teamId').equals(teamId).toArray();

    const stripDocsFolderIds = async (h: Harness): Promise<void> => {
      const teamRow = (await h.db.aiTeams.get(h.team.id))!;
      const { docsFolderId: _teamFolder, ...teamRest } = teamRow;
      await h.db.aiTeams.put(teamRest);
      for (const row of await memberRows(h.db, h.team.id)) {
        const { docsFolderId: _memberFolder, ...rest } = row;
        await h.db.aiTeamMembers.put(rest);
      }
    };

    it('creates one tree for the harness team: a root, a team folder and a folder per member', async () => {
      docsHarness = await createHarness({ scripts: {} });
      const { db, team } = docsHarness;

      const storedTeam = (await db.aiTeams.get(team.id))!;
      expect(storedTeam.docsFolderId).toBeTruthy();
      const rows = await memberRows(db, team.id);
      expect(rows).toHaveLength(4);
      for (const row of rows) expect(row.docsFolderId).toBeTruthy();

      // 1 shared root + 1 team folder + 4 member folders (the lead is a member row too).
      expect(await liveFolders(db)).toHaveLength(6);
      const teamFolder = (await db.notes.get(storedTeam.docsFolderId!))!;
      expect(teamFolder.type).toBe('folder');
      expect(teamFolder.title).toBe(team.name);
    });

    it('backfills a pre-41 team on the first send and creates no second tree on the next', async () => {
      docsHarness = await createHarness({
        scripts: { [LEAD_MODEL]: async () => loopResult('Xong.') },
      });
      const { db, team, coordinator } = docsHarness;

      await db.notes.clear();
      await stripDocsFolderIds(docsHarness);
      expect((await db.aiTeams.get(team.id))?.docsFolderId).toBeUndefined();

      await coordinator.send('Xin chào');
      await waitForReady(coordinator);

      const afterFirst = (await db.aiTeams.get(team.id))!;
      expect(afterFirst.docsFolderId).toBeTruthy();
      const firstCount = (await liveFolders(db)).length;
      expect(firstCount).toBe(6);
      for (const row of await memberRows(db, team.id)) expect(row.docsFolderId).toBeTruthy();

      // CONTEXT test 7 at the coordinator level: the second turn finds a live tree and adds none.
      await coordinator.send('Xin chào lần nữa');
      await waitForReady(coordinator);

      expect((await db.aiTeams.get(team.id))?.docsFolderId).toBe(afterFirst.docsFolderId);
      expect(await liveFolders(db)).toHaveLength(firstCount);
    });

    it('recreates a dead docsFolderId on the next turn', async () => {
      docsHarness = await createHarness({
        scripts: { [LEAD_MODEL]: async () => loopResult('Xong.') },
      });
      const { db, team, coordinator } = docsHarness;

      const before = (await db.aiTeams.get(team.id))!.docsFolderId!;
      // The owner deleted the team folder by hand; the id still points at it.
      await db.notes.delete(before);

      await coordinator.send('Xin chào');
      await waitForReady(coordinator);

      const after = (await db.aiTeams.get(team.id))!.docsFolderId!;
      expect(after).not.toBe(before);
      const freshTeamFolder = await db.notes.get(after);
      expect(freshTeamFolder?.type).toBe('folder');
      // Every member row points at a live folder under the new team folder.
      for (const row of await memberRows(db, team.id)) {
        const folder = row.docsFolderId === undefined ? undefined : await db.notes.get(row.docsFolderId);
        expect(folder?.type).toBe('folder');
        expect(folder?.parentId).toBe(after);
      }
    });

    it('does not block the turn when the docs tree cannot be built', async () => {
      docsHarness = await createHarness({
        scripts: { [LEAD_MODEL]: async () => loopResult('Xong.') },
      });
      const { db, team, coordinator } = docsHarness;

      await db.notes.clear();
      await stripDocsFolderIds(docsHarness);
      const addSpy = vi.spyOn(db.notes, 'add').mockRejectedValueOnce(new Error('boom'));
      try {
        // The turn still starts: a docs failure degrades to an absent folder id, and
        // `write_doc` then refuses TEAM_DOCS_NOT_READY — the truthful outcome (T-41-27).
        await expect(coordinator.send('Xin chào')).resolves.toBe('started');
      } finally {
        addSpy.mockRestore();
      }
      await waitForReady(coordinator);
      expect((await db.aiTeams.get(team.id))?.docsFolderId).toBeUndefined();
    });

    it('advertises write_doc to the employee payload and no mutation tool (D-01)', async () => {
      let captured: any[] = [];
      docsHarness = await createHarness({
        scripts: {
          [EMP_A_MODEL]: async (options) => {
            captured = options.tools ?? [];
            return loopResult('báo cáo');
          },
        },
      });
      const { coordinator, employees } = docsHarness;

      await coordinator.send('@[An](agent:' + employees[0]!.id + ') viết tài liệu');
      await waitForReady(coordinator);

      const names = captured.map((tool) => normalizeToolName(tool.function.name));
      // D-01 under T6S/T6U: write_doc stays employee-only and DB mutations are also
      // advertised; their execution parks on the shared approval card.
      expect(names).toContain('write_doc');
      expect(payloadHasMutationTool(captured)).toBe(true);
    });

    it('withholds write_doc from the lead payload and keeps create_note (D-06, T-41-33)', async () => {
      let leadToolsCaptured: any[] = [];
      let employeeToolsCaptured: any[] = [];
      docsHarness = await createHarness({
        scripts: {
          [LEAD_MODEL]: async (options) => {
            leadToolsCaptured = options.tools ?? [];
            return loopResult('Xong.');
          },
          [EMP_A_MODEL]: async (options) => {
            employeeToolsCaptured = options.tools ?? [];
            return loopResult('báo cáo');
          },
        },
      });
      const { coordinator, employees } = docsHarness;

      await coordinator.send('Xin chào');
      await waitForReady(coordinator);
      await coordinator.send('@[An](agent:' + employees[0]!.id + ') viết tài liệu');
      await waitForReady(coordinator);

      const leadNames = leadToolsCaptured.map((tool) => normalizeToolName(tool.function.name));
      const employeeNames = employeeToolsCaptured.map((tool) => normalizeToolName(tool.function.name));
      // The asymmetry pinned in one place: a future edit that filters both payloads fails here.
      expect(leadNames).not.toContain('write_doc');
      expect(leadNames).toContain('create_note');
      expect(employeeNames).toContain('write_doc');
    });

    it('does not mutation-classify write_doc, so the read-only gate lets it through (D-01, D-03)', async () => {
      // `chatTurnRuntime.ts:415` calls `isMutationTool` before `onMutationCheck`; a name absent
      // from MUTATION_TOOLS never reaches the read-only refusal at `chatTurnRuntime.ts:397`.
      expect(isMutationTool('write_doc')).toBe(false);
      expect(isMutationTool('create_note')).toBe(true);
    });

    it('parks an employee create_note in pendingApprovals and settles after control-plane resolve', async () => {
      let mutationCheck:
        | ((name: string, args: Record<string, any>) => Promise<{ proceed: boolean; cancellationResult?: string }>)
        | undefined;
      let approvalSeen: { promoted: boolean; agentId: string; info: { toolName: string; summary: string } } | undefined;
      docsHarness = await createHarness({
        scripts: {
          [EMP_A_MODEL]: async (options) => {
            mutationCheck = options.onMutationCheck as typeof mutationCheck;
            // Drive the real loop gate inside the script: the park must reach the
            // coordinator's control plane, not just the runtime callback.
            const checked = await options.onMutationCheck?.('create_note', { title: 'x', body: 'y' });
            expect(checked?.proceed).toBe(false);
            return loopResult('báo cáo');
          },
        },
      });
      const { coordinator, employees } = docsHarness;

      const sent = coordinator.send('@[An](agent:' + employees[0]!.id + ') viết tài liệu');
      await waitFor(() => {
        const card = coordinator.getState().pendingApprovals[0];
        if (!card || card.info.toolName !== 'create_note') return false;
        approvalSeen = {
          promoted: coordinator.getState().phase === 'awaiting-mutation-approval',
          agentId: card.agentId,
          info: { toolName: card.info.toolName, summary: card.info.summary },
        };
        return true;
      });
      expect(mutationCheck).toBeDefined();
      expect(approvalSeen?.promoted).toBe(true);
      expect(approvalSeen?.agentId).toBe(employees[0]!.id);
      expect(approvalSeen?.info.summary).toContain('x');
      expect(isMutationTool('write_doc')).toBe(false);

      // First decision rejects the parked card and the turn settles with a report.
      coordinator.resolveApproval(false, employees[0]!.id);
      await sent;
      await waitForReady(coordinator);

      // A second turn proves the approve branch too: the same tool parks again and a
      // control-plane approve settles it, without bypassing the card.
      let secondCheck: Promise<{ proceed: boolean; cancellationResult?: string }> | undefined;
      docsHarness = await createHarness({
        scripts: {
          [EMP_A_MODEL]: async (options) => {
            secondCheck = options.onMutationCheck?.('create_note', { title: 'z', body: 'y' });
            return loopResult('báo cáo đã duyệt');
          },
        },
      });
      const secondHarness = docsHarness;
      const secondAgentId = secondHarness.employees[0]!.id;
      const second = secondHarness.coordinator;
      const secondSent = second.send('@[An](agent:' + secondAgentId + ') viết tài liệu đã duyệt');
      await waitFor(() =>
        second.getState().pendingApprovals.some(
          (card) => card.info.toolName === 'create_note' && card.agentId === secondAgentId
        )
      );
      expect(second.getState().phase).toBe('awaiting-mutation-approval');
      second.resolveApproval(true, secondAgentId);
      await secondSent;
      await waitForReady(second);
      expect((await secondCheck)?.proceed).toBe(true);
      expect(second.getState().pendingApprovals).toHaveLength(0);
    });

    it('routes write_doc to teamTools, not the MCP fall-through', () => {
      expect(resolveTeamToolName('write_doc')).toBe('teamTools');
    });

    it('gives the employee prompt its own folder id and the write_doc exception (D-16)', async () => {
      let employeePrompt = '';
      docsHarness = await createHarness({
        scripts: {
          [EMP_A_MODEL]: async (options) => {
            employeePrompt = JSON.stringify(options.messages);
            return loopResult('báo cáo');
          },
        },
      });
      const { db, team, coordinator, employees } = docsHarness;

      await coordinator.send('@[An](agent:' + employees[0]!.id + ') viết tài liệu');
      await waitForReady(coordinator);

      const row = (await memberRows(db, team.id)).find((m) => m.agentId === employees[0]!.id)!;
      expect(row.docsFolderId).toBeTruthy();
      expect(employeePrompt).toContain(row.docsFolderId!);
      expect(employeePrompt).toContain('write_doc');
    });

    it('gives the lead prompt the team folder and every member folder (D-07)', async () => {
      let leadPrompt = '';
      docsHarness = await createHarness({
        scripts: {
          [LEAD_MODEL]: async (options) => {
            leadPrompt = JSON.stringify(options.messages);
            return loopResult('Xong.');
          },
        },
      });
      const { db, team, coordinator, employees } = docsHarness;

      await coordinator.send('Xin chào');
      await waitForReady(coordinator);

      const teamFolderId = (await db.aiTeams.get(team.id))!.docsFolderId!;
      expect(leadPrompt).toContain(teamFolderId);
      const rows = await memberRows(db, team.id);
      for (const employee of employees) {
        const row = rows.find((m) => m.agentId === employee.id)!;
        expect(row.docsFolderId).toBeTruthy();
        expect(leadPrompt).toContain(row.docsFolderId!);
      }
    });

    it("gives the lead's tool context its role and no folder id, though its member row has one", async () => {
      docsHarness = await createHarness({
        scripts: { [LEAD_MODEL]: async () => loopResult('Xong.') },
      });
      const { db, team, lead, coordinator } = docsHarness;

      await coordinator.send('Xin chào');
      await waitForReady(coordinator);

      // The lead DOES own a live folder — plan 41-04 gives the leader a member row like any
      // other — so the map contains its id. T-41-26: the coordinator still withholds it.
      const leadRow = (await memberRows(db, team.id)).find((m) => m.agentId === lead.id)!;
      expect(leadRow.docsFolderId).toBeTruthy();
      expect((await db.notes.get(leadRow.docsFolderId!))?.type).toBe('folder');

      const leadCtx = teamToolContexts.filter((ctx) => ctx.agentId === lead.id);
      expect(leadCtx.length).toBeGreaterThan(0);
      for (const ctx of leadCtx) {
        expect(ctx.role).toBe('lead');
        expect(ctx.folderId).toBeUndefined();
      }
    });

    // UAT-41 test 14: a stalled MCP endpoint must never hide the user's own message, so the
    // row lands before discovery starts.
    it('persists the user row before MCP discovery can hang', async () => {
      docsHarness = await createHarness({
        scripts: { [LEAD_MODEL]: async () => loopResult('Xong.') },
      });
      const { db, coordinator, team, threadId } = docsHarness;

      mcpProbe.active = true;
      mcpProbe.threadId = threadId;
      mcpProbe.userRowsSeen = [];
      try {
        // The flag must be on the ROW, not only in memory: `ensureDocsReady` adopts the row it
        // re-reads, so a memory-only patch is wiped before `refreshMcpTools` looks at it.
        await updateTeam(team.id, { mcpEnabled: true }, db);
        coordinator.setTeamSettings({ mcpEnabled: true });
        await coordinator.send('Xin chào');
        await waitForReady(coordinator);
        expect(mcpProbe.userRowsSeen).toContain('Xin chào');
      } finally {
        mcpProbe.active = false;
        mcpProbe.threadId = '';
      }
    });

    // UAT-41 test 7: the degrade still lets the turn finish, and the cause is now diagnosable.
    it('logs the team id when the docs backfill fails and still finishes the turn', async () => {
      docsHarness = await createHarness({
        scripts: { [LEAD_MODEL]: async () => loopResult('Xong.') },
      });
      const { team, coordinator } = docsHarness;

      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      docsProbe.fail = true;
      try {
        await coordinator.send('Xin chào');
        await waitForReady(coordinator);
        const hit = warnSpy.mock.calls.find(
          (call) => typeof call[0] === 'string' && call[0].includes(team.id)
        );
        expect(hit).toBeDefined();
        expect(hit![1]).toBeInstanceOf(Error);
      } finally {
        docsProbe.fail = false;
        warnSpy.mockRestore();
      }
    });

    // UAT-41 follow-up: an unreachable MCP endpoint must not hold the turn. The bound is what
    // ends the wait, and the turn still answers.
    it('bounds MCP discovery so a dead endpoint cannot hold the turn', async () => {
      docsHarness = await createHarness({
        scripts: { [LEAD_MODEL]: async () => loopResult('Xong.') },
        mcpDiscoveryTimeoutMs: 50,
      });
      const { db, coordinator, team } = docsHarness;

      mcpProbe.hang = true;
      try {
        await updateTeam(team.id, { mcpEnabled: true }, db);
        coordinator.setTeamSettings({ mcpEnabled: true });
        const started = Date.now();
        await coordinator.send('Xin chào');
        await waitForReady(coordinator);
        // The bound, not the (never-settling) discovery, is what let this return: without the
        // 50ms bound, `send()` would hang forever and this test would hit the suite timeout.
        // A generous wall-clock ceiling tolerates CPU contention from parallel workers while
        // still proving the discovery promise was abandoned rather than awaited.
        expect(Date.now() - started).toBeLessThan(10_000);
      } finally {
        mcpProbe.hang = false;
      }
    });
  });

  // Phase 43 D-04: `runAiOrchestratorLoop` computes `tokenBudget = 0` without the window, and
  // the in-loop compactor only runs when `tokenBudget > 0`. A team turn that never set the field
  // therefore overflowed the provider context and lost every tool result it had collected.
  describe('context window reaches the loop (Phase 43 D-04)', () => {
    const recordLoop = (seen: AiOrchestratorLoopOptions[]) =>
      ((options: AiOrchestratorLoopOptions) => {
        seen.push(options);
        return Promise.resolve(loopResult('Xong.'));
      }) as unknown as ChatTurnRuntimeDeps['runLoop'];

    it('forwards the configured window into both the employee and the lead turn', async () => {
      const seen: AiOrchestratorLoopOptions[] = [];
      harness = await createHarness({ contextWindowTokens: 128000, scripts: {} });
      const { db, team, lead, employees, skill, threadId } = harness;
      const coordinator = createTeamRunCoordinator({
        db,
        team,
        lead,
        employees,
        skills: [skill],
        threadId,
        model: LEAD_MODEL,
        endpoint: 'https://example.invalid/v1',
        apiKey: 'sk-test',
        contextWindowTokens: 128000,
        createRuntimeDeps: () => ({ runLoop: recordLoop(seen) }),
      });

      await coordinator.send('@[An](agent:' + employees[0]!.id + ') kiểm tra');
      await coordinator.send('Xin chào');

      const employeeLoop = seen.find((options) => options.model === EMP_A_MODEL);
      const leadLoop = seen.find((options) => options.model === LEAD_MODEL);
      expect(employeeLoop?.contextWindowTokens).toBe(128000);
      expect(leadLoop?.contextWindowTokens).toBe(128000);
    });

    it('omits the field entirely when no window is configured', async () => {
      const seen: AiOrchestratorLoopOptions[] = [];
      harness = await createHarness({ scripts: {} });
      const { db, team, lead, employees, skill, threadId } = harness;
      const coordinator = createTeamRunCoordinator({
        db,
        team,
        lead,
        employees,
        skills: [skill],
        threadId,
        model: LEAD_MODEL,
        endpoint: 'https://example.invalid/v1',
        apiKey: 'sk-test',
        createRuntimeDeps: () => ({ runLoop: recordLoop(seen) }),
      });

      await coordinator.send('@[An](agent:' + employees[0]!.id + ') kiểm tra');
      await coordinator.send('Xin chào');

      expect(seen.length).toBeGreaterThanOrEqual(2);
      for (const options of seen) {
        expect('contextWindowTokens' in options).toBe(false);
      }
    });
  });

  /**
   * Phase 44 (PANEL-01): drive real tool events through the only production seam — a scripted
   * loop calls `options.onToolCall`/`onToolResult`, which `chatTurnRuntime` forwards to the
   * coordinator's `onToolEvent`. No second data path is invented.
   */
  describe('tool event upsert', () => {
    /** A lead turn that emits call+result for each event, then answers. */
    const emitToolEvents =
      (events: Array<{ id: string; name: string; args?: string; result?: string; durationMs?: number }>): LoopScript =>
      async (options) => {
        for (const event of events) {
          let parsed: Record<string, any> = {};
          if (event.args !== undefined) {
            try {
              parsed = JSON.parse(event.args);
            } catch {
              parsed = {};
            }
          }
          options.onToolCall?.({ id: event.id, name: event.name, args: parsed });
          options.onToolResult?.(
            event.id,
            event.result ?? JSON.stringify({ outcome: 'success' }),
            event.durationMs ?? 12
          );
        }
        return loopResult('Xong.');
      };

    /** Run one lead turn emitting the given events, then read the lead row's steps. */
    const stepsAfterEvents = async (
      events: Array<{ id: string; name: string; args?: string; result?: string; durationMs?: number }>
    ) => {
      harness = await createHarness({ scripts: { [LEAD_MODEL]: emitToolEvents(events) } });
      const { coordinator, lead } = harness;
      await coordinator.send('Chạy tool');
      await waitForReady(coordinator);
      return coordinator.getState().agents.find((row) => row.agentId === lead.id)?.steps ?? [];
    };

    it('pairs a call and its result into ONE id-keyed row with timing and preview', async () => {
      const steps = await stepsAfterEvents([
        {
          id: 'call-1',
          name: 'explore_repo',
          args: JSON.stringify({ question: 'x' }),
          result: JSON.stringify({ outcome: 'success', report: 'done' }),
          durationMs: 42,
        },
      ]);

      const rows = steps.filter((row) => row.id === 'call-1');
      expect(rows).toHaveLength(1);
      const row = rows[0]!;
      expect(row.phase).toBe('result');
      expect(row.toolName).toBe('explore_repo');
      expect(row.status).toBe('done');
      expect(typeof row.startedAt).toBe('string');
      expect(typeof row.endedAt).toBe('string');
      expect(row.durationMs).toBe(42);
      expect(row.resultPreview).toContain('done');
    });

    it('derives error status from refused, error and outcome-error payloads', async () => {
      const steps = await stepsAfterEvents([
        {
          id: 'refused',
          name: 'write_doc',
          result: JSON.stringify({ refused: true, code: 'INVALID_ARGUMENT' }),
        },
        { id: 'errored', name: 'git_read', result: JSON.stringify({ error: 'boom' }) },
        {
          id: 'outcome-error',
          name: 'explore_repo',
          result: JSON.stringify({ outcome: 'error', detail: 'timeout' }),
        },
        { id: 'plain', name: 'read_skill', result: 'plain text success' },
      ]);

      const byId = new Map(steps.map((row) => [row.id, row]));
      expect(byId.get('refused')?.status).toBe('error');
      expect(byId.get('errored')?.status).toBe('error');
      expect(byId.get('outcome-error')?.status).toBe('error');
      // A non-JSON result is plain-text success, never a throw (Pitfall 1).
      expect(byId.get('plain')?.status).toBe('done');
    });

    it('leaves a call-only row running and handles a result with no prior call', async () => {
      // `emitToolEvents` always emits a result, so use a raw script for the call-only case.
      harness = await createHarness({
        scripts: {
          [LEAD_MODEL]: async (options) => {
            options.onToolCall?.({ id: 'only-call', name: 'git_read', args: {} });
            return loopResult('Xong.');
          },
        },
      });
      const { coordinator, lead } = harness;
      await coordinator.send('Chạy tool');
      await waitForReady(coordinator);
      const callOnly = coordinator
        .getState()
        .agents.find((row) => row.agentId === lead.id)
        ?.steps?.find((row) => row.id === 'only-call');
      expect(callOnly?.phase).toBe('call');
      expect(callOnly?.status).toBe('running');

      // A result with no prior row must produce a non-blank row, not throw or spread undefined.
      harness = await createHarness({
        scripts: {
          [LEAD_MODEL]: async (options) => {
            options.onToolResult?.('orphan', JSON.stringify({ outcome: 'success' }), 5);
            return loopResult('Xong.');
          },
        },
      });
      await harness.coordinator.send('Chạy tool');
      await waitForReady(harness.coordinator);
      const orphan = harness.coordinator
        .getState()
        .agents.find((row) => row.agentId === harness!.lead.id)
        ?.steps?.find((row) => row.id === 'orphan');
      expect(orphan?.phase).toBe('result');
      expect(orphan?.toolName).toBeTruthy();
      expect(orphan?.label).toBeTruthy();
    });

    it('caps args and result previews at 8000 chars before storing', async () => {
      const steps = await stepsAfterEvents([
        {
          id: 'capped',
          name: 'git_read',
          args: JSON.stringify({ blob: 'a'.repeat(9000) }),
          result: JSON.stringify({ report: 'b'.repeat(9000) }),
        },
      ]);
      const row = steps.find((entry) => entry.id === 'capped')!;
      expect(row.detail).toHaveLength(8000);
      expect(row.resultPreview).toHaveLength(8000);
    });

    it('caps the timeline at MAX_LIVE_STEPS (200) rows', async () => {
      const events = Array.from({ length: 210 }, (_, index) => ({
        id: `bulk-${index}`,
        name: 'git_read',
        result: JSON.stringify({ outcome: 'success' }),
      }));
      const steps = await stepsAfterEvents(events);
      expect(steps.length).toBeLessThanOrEqual(200);
    });

    it('keeps the lead delegate_batch row across the synthesis turn (UAT live-inspection)', async () => {
      // One team turn = dispatch lead turn (records delegate_batch) -> employee turns
      // (record their own tools) -> synthesis lead turn. The synthesis turn MUST NOT wipe
      // the lead's tool-call row from the dispatch turn that preceded it.
      let harnessRef: Harness | null = null;
      const scripts: Record<string, LoopScript> = {
        [LEAD_MODEL]: async (options) => {
          if (isSynthesisTurn(options)) return loopResult('Đã tổng hợp.');
          options.onToolCall?.({
            id: 'delegate-call',
            name: 'delegate_batch',
            args: { assignments: [{ agentId: harnessRef!.employees[0]!.id, task: 'Việc A' }] },
          });
          await options.executeToolFn!(
            'delegate_batch',
            { assignments: [{ agentId: harnessRef!.employees[0]!.id, task: 'Việc A' }] },
            harnessRef!.db,
            options.signal
          );
          options.onToolResult?.('delegate-call', JSON.stringify({ dispatched: 1 }), 12);
          return loopResult('Đã giao việc.');
        },
        [EMP_A_MODEL]: async (options) => {
          options.onToolCall?.({ id: 'explore-call', name: 'explore_repo', args: { question: 'q' } });
          options.onToolResult?.('explore-call', JSON.stringify({ outcome: 'success' }), 12);
          return loopResult('A xong');
        },
      };
      harness = await createHarness({ scripts, teamPatch: { autoSplitEnabled: true } });
      harnessRef = harness;
      const { coordinator, lead, employees } = harness;

      await coordinator.send('Làm việc');
      await waitForReady(coordinator);
      await waitForReady(coordinator);

      const state = coordinator.getState();
      const leadSteps = state.agents.find((row) => row.agentId === lead.id)?.steps ?? [];
      const employeeSteps = state.agents.find((row) => row.agentId === employees[0]!.id)?.steps ?? [];
      expect(leadSteps.some((row) => row.id === 'delegate-call')).toBe(true);
      expect(employeeSteps.some((row) => row.id === 'explore-call')).toBe(true);
    });

    it('keeps cumulative tool-call history across a later lead-thinking turn (UAT live-inspection)', async () => {
      // Regression for the residual BUG2: the first lead turn records `delegate_batch`;
      // a later lead turn in the SAME run (e.g. the leader calling search_team_history /
      // read_team_turn and then answering again) must not erase the earlier id-keyed row.
      // The timeline is cumulative for the whole coordinator session (UI-SPEC "Timeline
      // event rows"), bounded only by MAX_LIVE_STEPS — NOT reset per lead turn.
      let leadToolCallCount = 0;
      harness = await createHarness({
        scripts: {
          [LEAD_MODEL]: async (options) => {
            if (isSynthesisTurn(options)) return loopResult('Đã tổng hợp.');
            // Two distinct lead-thinking turns, each emitting one tool call.
            const callId = leadToolCallCount++ === 0 ? 'delegate-call' : 'history-call';
            const toolName = callId === 'delegate-call' ? 'delegate_batch' : 'search_team_history';
            options.onToolCall?.({ id: callId, name: toolName, args: {} });
            options.onToolResult?.(callId, JSON.stringify({ outcome: 'success' }), 12);
            return loopResult('Xong.');
          },
        },
      });
      const { coordinator, lead } = harness;

      // Turn 1: records delegate_batch (no delegation executed — the row comes from the
      // tool-event upsert path, which is what the Timeline reads).
      await coordinator.send('Việc thứ nhất');
      await waitForReady(coordinator);
      const afterFirst = coordinator.getState().agents.find((r) => r.agentId === lead.id)?.steps ?? [];
      expect(afterFirst.some((row) => row.id === 'delegate-call')).toBe(true);

      // Turn 2: a later lead-thinking tool turn in the same run.
      await coordinator.send('Việc thứ hai');
      await waitForReady(coordinator);
      const afterSecond = coordinator.getState().agents.find((r) => r.agentId === lead.id)?.steps ?? [];
      expect(afterSecond.some((row) => row.id === 'delegate-call')).toBe(true);
      expect(afterSecond.some((row) => row.id === 'history-call')).toBe(true);
    });

    it('starts a genuinely new session with an empty timeline (UAT live-inspection boundary)', async () => {
      // The timeline is cumulative per coordinator session, NOT forever. A new thread /
      // team switch / teardown disposes the coordinator (getOrCreateRun) and a fresh one has
      // empty agent state — so the reset boundary is the coordinator lifetime, not a flag we
      // forgot to set on a lead turn. This guards against someone later persisting steps to
      // Dexie and accidentally carrying them across sessions.
      harness = await createHarness({
        scripts: { [LEAD_MODEL]: async () => loopResult('Xong.') },
      });
      const before = harness.coordinator.getState().agents.find((r) => r.agentId === harness!.lead.id)
        ?.steps;
      expect(before ?? []).toHaveLength(0);

      await harness.coordinator.send('Chạy tool');
      await waitForReady(harness.coordinator);
      const after = harness.coordinator.getState().agents.find((r) => r.agentId === harness!.lead.id)
        ?.steps;
      // A plain turn may emit a label-only compact-popover step, but no TOOL-CALL rows
      // (AgentActivityPanel.toTimelineRow hides rows with no toolName/phase).
      const toolRows = (after ?? []).filter((row) => row.toolName !== undefined || row.phase !== undefined);
      expect(toolRows).toHaveLength(0);
    });

    it('keeps label, ISO at and capped detail for the compact popover after call+result', async () => {
      // The compact TeamActivityIndicator stays byte-unchanged: it reads these same legacy
      // fields off each upserted row. Dropping any of them must break this test (Pitfall 3).
      const steps = await stepsAfterEvents([
        {
          id: 'compat',
          name: 'explore_repo',
          args: JSON.stringify({ question: 'q' }),
          result: JSON.stringify({ outcome: 'success' }),
        },
      ]);
      const row = steps.find((entry) => entry.id === 'compat')!;
      expect(row.label).toBe('đang gọi tool explore_repo');
      expect(row.at).toMatch(/^\d{4}-\d{2}-\d{2}T/);
      expect(row.detail).toBe(JSON.stringify({ question: 'q' }));
    });
  });

  /**
   * Quick 261117-ss8: additive telemetry observations. These tests pin that every call/result
   * pair emits ONE structured telemetry line, every intentional abort stamps its source, and
   * NOTHING about abort/timeout/retry/result/ledger behavior changes relative to the baseline.
   */
  describe('additive tool-call telemetry (quick 261117-ss8)', () => {
    const assignmentsFor = (employees: AiEmployee[]) =>
      employees.map((row, index) => ({ agentId: row.id, task: `Việc ${index + 1}` }));

    beforeEach(() => {
      telemetryEmits.length = 0;
    });

    it('emits one call + one result per tool event with name, kind and duration for lead and employee turns', async () => {
      const scripts: Record<string, LoopScript> = {
        [LEAD_MODEL]: async (options) => {
          if (isSynthesisTurn(options)) return loopResult('Đã tổng hợp.');
          options.onToolCall?.({ id: 'lead-call', name: 'delegate_batch', args: {} });
          await options.executeToolFn!(
            'delegate_batch',
            { assignments: [{ agentId: harnessRef!.employees[0]!.id, task: 'Việc A' }] },
            harnessRef!.db,
            options.signal
          );
          options.onToolResult?.('lead-call', JSON.stringify({ dispatched: 1 }), 12);
          return loopResult('Đã giao.');
        },
        [EMP_A_MODEL]: async (options) => {
          options.onToolCall?.({ id: 'emp-call', name: 'explore_repo', args: { q: 'x' } });
          options.onToolResult?.(
            'emp-call',
            JSON.stringify({ outcome: 'error', detail: 'aborted' }),
            30
          );
          return loopResult('A xong');
        },
      };
      let harnessRef: Harness;
      harness = await createHarness({ scripts, teamPatch: { autoSplitEnabled: true } });
      harnessRef = harness;
      const { coordinator, lead, employees } = harness;

      await coordinator.send('Làm việc');
      await waitForReady(coordinator);
      await waitForReady(coordinator);

      const leadCalls = telemetryEmits.filter(
        (row) => row.agentKind === 'lead' && row.toolCallId === 'lead-call'
      );
      const empCalls = telemetryEmits.filter(
        (row) => row.agentKind === 'employee' && row.toolCallId === 'emp-call'
      );
      expect(leadCalls.map((row) => row.phase)).toEqual(['call', 'result']);
      expect(empCalls.map((row) => row.phase)).toEqual(['call', 'result']);
      expect(leadCalls[0]).toMatchObject({
        teamId: harness.team.id,
        agentId: lead.id,
        toolName: 'delegate_batch',
        outcome: 'running',
      });
      expect(typeof leadCalls[0]!.ts).toBe('string');
      expect(empCalls[0]).toMatchObject({
        agentId: employees[0]!.id,
        toolName: 'explore_repo',
        outcome: 'running',
      });
      expect(empCalls[1]).toMatchObject({ outcome: 'error', errorDetail: 'aborted' });
      expect(typeof (empCalls[1]!.durationMs as number)).toBe('number');

      // Baseline behavior is unchanged: the tool step statuses are identical to before.
      const state = coordinator.getState();
      const leadSteps = state.agents.find((row) => row.agentId === lead.id)?.steps ?? [];
      const empSteps = state.agents.find((row) => row.agentId === employees[0]!.id)?.steps ?? [];
      expect(leadSteps.find((row) => row.id === 'lead-call')?.status).toBe('done');
      expect(empSteps.find((row) => row.id === 'emp-call')?.status).toBe('error');
    });

    it('stamps user-per-agent on a mid-tool stop and keeps the same report/stopReason', async () => {
      const gate = deferred();
      harness = await createHarness({
        teamPatch: { autoSplitEnabled: true, concurrencyLimit: 1 },
        scripts: {
          [LEAD_MODEL]: async (options) => {
            await options.executeToolFn!(
              'delegate_batch',
              { assignments: assignmentsFor(harness!.employees) },
              harness!.db,
              options.signal
            );
            return loopResult('Xong.');
          },
          [EMP_A_MODEL]: async (options) => {
            options.onToolCall?.({ id: 'stopped-call', name: 'explore_repo', args: {} });
            await gate.promise;
            return loopResult('A xong');
          },
          [EMP_B_MODEL]: async () => loopResult('B xong'),
          [EMP_C_MODEL]: async () => loopResult('C xong'),
        },
      });
      const current = harness;
      const sent = current.coordinator.send('Làm báo cáo');
      await waitFor(() => current.coordinator.getRunningCount() === 1);
      await waitFor(() =>
        telemetryEmits.some((row) => row.toolCallId === 'stopped-call' && row.phase === 'call')
      );

      current.coordinator.stopAgent(current.employees[0]!.id);
      gate.release();
      await sent;
      await waitForReady(current.coordinator);

      const stamp = telemetryEmits.find(
        (row) => row.phase === 'abort' && row.toolCallId === 'stopped-call'
      );
      expect(stamp).toMatchObject({
        outcome: 'aborted',
        abortSource: 'user-per-agent',
        agentId: current.employees[0]!.id,
        toolName: 'explore_repo',
      });
      expect(typeof stamp!.ts).toBe('string');

      // Report content and ledger stopReason are identical to the un-instrumented baseline.
      const stopped = (await current.db.aiTeamAssignments.toArray()).find(
        (row) => row.agentId === current.employees[0]!.id
      )!;
      expect(stopped).toMatchObject({ runStatus: 'stopped', stopReason: 'user-per-agent' });
      const report = (await current.db.chatMessages.toArray()).find(
        (row) => row.assignmentId === stopped.id && row.messageKind === 'report'
      );
      expect(report?.content).toBe(STOPPED_REPORT_COPY);
    });

    it('stamps user-abort on abortAll and app-exit on dispose without changing stop reasons', async () => {
      const gate = deferred();
      harness = await createHarness({
        teamPatch: { autoSplitEnabled: true, concurrencyLimit: 1 },
        scripts: {
          [LEAD_MODEL]: async (options) => {
            await options.executeToolFn!(
              'delegate_batch',
              { assignments: assignmentsFor(harness!.employees) },
              harness!.db,
              options.signal
            );
            return loopResult('Xong.');
          },
          [EMP_A_MODEL]: async (options) => {
            options.onToolCall?.({ id: 'abort-all-call', name: 'git_read', args: {} });
            await gate.promise;
            return loopResult('A xong');
          },
          [EMP_B_MODEL]: async () => loopResult('B xong'),
          [EMP_C_MODEL]: async () => loopResult('C xong'),
        },
      });
      const current = harness;
      const sent = current.coordinator.send('Làm báo cáo');
      await waitFor(() => current.coordinator.getRunningCount() === 1);
      await waitFor(() =>
        telemetryEmits.some((row) => row.toolCallId === 'abort-all-call' && row.phase === 'call')
      );

      current.coordinator.abortAll();
      gate.release();
      await sent;
      await waitFor(() => current.coordinator.getRunningCount() === 0);
      expect(
        telemetryEmits.some(
          (row) => row.phase === 'abort' && row.abortSource === 'user-abort'
        )
      ).toBe(true);
      const rows = await current.db.aiTeamAssignments.toArray();
      expect(rows.every((row) => row.stopReason === 'user-abort')).toBe(true);
      const batches = await current.db.aiTeamBatches.toArray();
      expect(batches[0]!.abortedBy).toBe('user');

      // A separate harness: dispose('app-exit') stamps app-exit but keeps user-abort attempts.
      telemetryEmits.length = 0;
      const gate2 = deferred();
      const harness2 = await createHarness({
        teamPatch: { autoSplitEnabled: true, concurrencyLimit: 1 },
        scripts: {
          [LEAD_MODEL]: async (options) => {
            await options.executeToolFn!(
              'delegate_batch',
              { assignments: assignmentsFor(harness2Ref!.employees) },
              harness2Ref!.db,
              options.signal
            );
            return loopResult('Xong.');
          },
          [EMP_A_MODEL]: async (options) => {
            options.onToolCall?.({ id: 'exit-call', name: 'explore_repo', args: {} });
            await gate2.promise;
            return loopResult('A xong');
          },
          [EMP_B_MODEL]: async () => loopResult('B xong'),
          [EMP_C_MODEL]: async () => loopResult('C xong'),
        },
      });
      let harness2Ref = harness2;
      const sent2 = harness2.coordinator.send('Làm báo cáo');
      await waitFor(() => harness2.coordinator.getRunningCount() === 1);
      await waitFor(() =>
        telemetryEmits.some((row) => row.toolCallId === 'exit-call' && row.phase === 'call')
      );
      await harness2.coordinator.dispose('app-exit');
      gate2.release();
      await sent2;
      // The running attempt finalizes asynchronously after dispose; the ledger must reach
      // its terminal state before asserting the batch-level app-exit invariant.
      for (let attempt = 0; attempt < 100; attempt += 1) {
        const rows = await harness2.db.aiTeamAssignments.toArray();
        if (rows.every((row) => row.runStatus === 'stopped')) break;
        await sleep(5);
      }
      expect(
        telemetryEmits.some((row) => row.phase === 'abort' && row.abortSource === 'app-exit')
      ).toBe(true);
      const exitRows = await harness2.db.aiTeamAssignments.toArray();
      // Baseline invariant (existing app-exit test): every attempt is terminal `stopped`;
      // the exit fact lives on the batch row, never as an assignment stop reason.
      expect(exitRows.every((row) => row.runStatus === 'stopped')).toBe(true);
      const exitBatches = await harness2.db.aiTeamBatches.toArray();
      expect(exitBatches[0]!.abortedBy).toBe('app-exit');
      await harness2.db.delete();
    });

    it('stamps tool-limit and turn-end sources with no behavioral delta', async () => {
      const synthesisPrompts: string[] = [];
      harness = await createHarness({
        teamPatch: { autoSplitEnabled: true, concurrencyLimit: 1 },
        settlePollDeadlineMs: 50,
        synthesisScript: async (options) => {
          synthesisPrompts.push(String(options.messages.at(-1)?.content ?? ''));
          return loopResult('Đã tổng hợp.');
        },
        scripts: {
          [LEAD_MODEL]: async (options) => {
            if (isSynthesisTurn(options)) return loopResult('Đã tổng hợp.');
            await options.executeToolFn!(
              'delegate_batch',
              { assignments: [{ agentId: harness!.employees[0]!.id, task: 'Việc 1' }] },
              harness!.db,
              options.signal
            );
            // An orphan queued row nobody dispatches — the deadline must finalize it.
            const batch = (await harness!.db.aiTeamBatches.toArray())[0]!;
            await createAssignment(
              {
                batchId: batch.id,
                agentId: harness!.employees[1]!.id,
                agentName: harness!.employees[1]!.name,
                model: EMP_B_MODEL,
                task: 'Việc mồ côi',
              },
              harness!.db
            );
            return loopResult('Đã giao việc.');
          },
          [EMP_A_MODEL]: async () => loopResult('A xong'),
          [EMP_B_MODEL]: async () => loopResult('B xong'),
        },
      });
      const current = harness;
      await current.coordinator.send('Làm báo cáo');
      await waitForReady(current.coordinator);

      const stuck = (await current.db.aiTeamAssignments.toArray()).find(
        (row) => row.task === 'Việc mồ côi'
      )!;
      expect(stuck).toMatchObject({ runStatus: 'stopped', stopReason: 'tool-limit' });
      expect(synthesisPrompts).toHaveLength(1);
      // No in-flight call on the orphan row, so tool-limit correctly emits nothing for it.
      expect(
        telemetryEmits.some((row) => row.abortSource === 'tool-limit')
      ).toBe(false);

      // A call-only turn ends without a result: onCompleted stamps turn-end observably.
      telemetryEmits.length = 0;
      harness = await createHarness({
        scripts: {
          [LEAD_MODEL]: async (options) => {
            options.onToolCall?.({ id: 'call-only', name: 'git_read', args: {} });
            return loopResult('Xong.');
          },
        },
      });
      await harness.coordinator.send('Chạy tool');
      await waitForReady(harness.coordinator);
      expect(
        telemetryEmits.find(
          (row) => row.phase === 'abort' && row.toolCallId === 'call-only'
        )
      ).toMatchObject({
        abortSource: 'turn-end',
        outcome: 'aborted',
        agentId: harness.lead.id,
      });
      // The tool step is still call/running — the turn-end stamp is observation only.
      const step = harness.coordinator
        .getState()
        .agents.find((row) => row.agentId === harness!.lead.id)
        ?.steps?.find((row) => row.id === 'call-only');
      expect(step).toMatchObject({ phase: 'call', status: 'running' });
    });
  });
});
