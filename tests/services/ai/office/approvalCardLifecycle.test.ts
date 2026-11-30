// @vitest-environment node
import { describe, it, expect, afterEach } from 'vitest';
import 'fake-indexeddb/auto';
import { TaskPlannerDatabase } from '../../../../src/db';
import { createEmployee, createLead, createSkill } from '../../../../src/db/repositories/aiOfficeRepo';
import { createTeam } from '../../../../src/db/repositories/aiTeamRepo';
import { ensureTeamThread } from '../../../../src/db/repositories/teamTranscriptRepo';
import { createTeamRunCoordinator, type TeamRunCoordinator } from '../../../../src/services/ai/office/teamRunCoordinator';
import type { AiOrchestratorLoopOptions } from '../../../../src/services/ai/aiOrchestratorLoop';
import type { ChatTurnRuntimeDeps } from '../../../../src/components/ai/runtime/chatTurnRuntime';

const LEAD_MODEL = 'approval-lead';
const EMP_MODEL = 'approval-emp';
const SYNTHESIS_MARKER = 'Tổng hợp lại kết quả của lô';
const loopResult = (fullResponse: string) => ({
  fullResponse, cleanResponse: fullResponse, messages: [], tokenUsage: {},
  generatedFiles: [], truncated: false, loopLimitReached: false,
});
const sleep = (ms = 5) => new Promise((resolve) => setTimeout(resolve, ms));
async function waitFor(predicate: () => boolean | Promise<boolean>, timeoutMs = 5000): Promise<void> {
  const started = Date.now();
  while (!(await predicate())) {
    if (Date.now() - started > timeoutMs) throw new Error('waitFor timeout');
    await sleep();
  }
}

interface Harness {
  db: TaskPlannerDatabase;
  coordinator: TeamRunCoordinator;
  employeeId: string;
}

async function createHarness(settlePollDeadlineMs?: number): Promise<Harness> {
  const db = new TaskPlannerDatabase('approval-lifecycle-' + Math.random().toString(36).slice(2));
  await db.open();
  const skill = await createSkill({ name: 's', description: 'd', body: 'b' }, db);
  const lead = await createLead(
    { name: 'Lead', role: 'Lead', capability: 'c', persona: 'p', model: LEAD_MODEL }, db
  );
  const employee = await createEmployee(
    { name: 'Emp', role: 'Dev', capability: 'c', persona: 'p', model: EMP_MODEL, skillId: skill.id }, db
  );
  const team = await createTeam(
    { name: 'Team', budgetTokens: 1000, leadId: lead.id, employeeIds: [employee.id], autoSplitEnabled: true }, db
  );
  const threadId = (await ensureTeamThread(team.id, db)).id;
  const coordinator = createTeamRunCoordinator({
    db, team, lead,
    employees: [employee], skills: [skill], threadId,
    model: LEAD_MODEL, endpoint: 'https://example.invalid/v1', apiKey: 'sk-test',
    ...(settlePollDeadlineMs !== undefined ? { settlePollDeadlineMs } : {}),
    createRuntimeDeps: (agentId: string): Partial<ChatTurnRuntimeDeps> => ({
      runLoop: ((options: AiOrchestratorLoopOptions) => {
        if (agentId !== employee.id) {
          return String(options.messages.at(-1)?.content).includes(SYNTHESIS_MARKER)
            ? Promise.resolve(loopResult('tổng hợp'))
            : options.executeToolFn!(
                'delegate_batch',
                { assignments: [{ agentId: employee.id, task: 'Viết báo cáo' }] },
                db, options.signal
              ).then(() => loopResult('Xong.'));
        }
        return options.onMutationCheck?.('create_note', { title: 'park', body: 'x' })
          .then((checked) => loopResult(checked?.proceed ? 'approved' : 'parked'))
          ?? Promise.resolve(loopResult('parked'));
      }) as ChatTurnRuntimeDeps['runLoop'],
    }),
  });
  return { db, coordinator, employeeId: employee.id };
}

let harness: Harness | null = null;
afterEach(async () => {
  if (harness) {
    await harness.coordinator.dispose();
    await harness.db.delete();
    harness = null;
  }
});

async function parkCard(current: Harness): Promise<void> {
  void current.coordinator.send('Làm báo cáo');
  await waitFor(() => current.coordinator.getState().pendingApprovals.length > 0);
  expect(current.coordinator.getState().phase).toBe('awaiting-mutation-approval');
}

describe('pendingApprovals cleanup on abort (261130-jy3)', () => {
  it('stopAgent clears card, phase, and stops the attempt', async () => {
    harness = await createHarness();
    const current = harness;
    await parkCard(current);
    current.coordinator.stopAgent(current.employeeId);
    await waitFor(() => current.coordinator.getState().pendingApprovals.length === 0);
    await waitFor(async () => (await current.db.aiTeamAssignments.toArray())[0]!.runStatus === 'stopped');
  });


  it('deadline abort clears the parked card', async () => {
    harness = await createHarness(120);
    const current = harness;
    await parkCard(current);
    await waitFor(() => current.coordinator.getState().pendingApprovals.length === 0);
    expect(current.coordinator.getState().phase).not.toBe('awaiting-mutation-approval');
  });

  it('dispose clears a surviving card', async () => {
    harness = await createHarness();
    const current = harness;
    await parkCard(current);
    await current.coordinator.dispose();
    expect(current.coordinator.getState().pendingApprovals).toHaveLength(0);
    expect(current.coordinator.getState().phase).toBe('ready');
  });
});
