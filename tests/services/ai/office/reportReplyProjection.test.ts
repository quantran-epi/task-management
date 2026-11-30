// @vitest-environment node
import { describe, it, expect, afterEach } from 'vitest';
import 'fake-indexeddb/auto';
import { TaskPlannerDatabase } from '../../../../src/db';
import { createEmployee, createLead, createSkill } from '../../../../src/db/repositories/aiOfficeRepo';
import { createTeam } from '../../../../src/db/repositories/aiTeamRepo';
import { ensureTeamThread } from '../../../../src/db/repositories/teamTranscriptRepo';
import { saveMessage as baseSaveMessage } from '../../../../src/db/repositories/chatRepo';
import { createTeamRunCoordinator, type TeamRunCoordinator } from '../../../../src/services/ai/office/teamRunCoordinator';
import type { AiOrchestratorLoopOptions } from '../../../../src/services/ai/aiOrchestratorLoop';
import type { ChatTurnRuntimeDeps } from '../../../../src/components/ai/runtime/chatTurnRuntime';

const LEAD_MODEL = 'report-reply-lead';
const EMP_MODEL = 'report-reply-emp';
const SYNTHESIS_MARKER = 'Tổng hợp lại kết quả của lô';

const loopResult = (fullResponse: string) => ({
  fullResponse,
  cleanResponse: fullResponse,
  messages: [],
  tokenUsage: {},
  generatedFiles: [],
  truncated: false,
  loopLimitReached: false,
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
  saveCalls: Array<Record<string, unknown>>;
}

async function createHarness(employeeScript: string): Promise<Harness> {
  const db = new TaskPlannerDatabase('report-reply-' + Math.random().toString(36).slice(2));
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
  const saveCalls: Array<Record<string, unknown>> = [];

  const coordinator = createTeamRunCoordinator({
    db, team, lead,
    employees: [employee],
    skills: [skill],
    threadId,
    model: LEAD_MODEL,
    endpoint: 'https://example.invalid/v1',
    apiKey: 'sk-test',
    createRuntimeDeps: (agentId: string): Partial<ChatTurnRuntimeDeps> => ({
      runLoop: ((options: AiOrchestratorLoopOptions) =>
        agentId !== employee.id
          ? String(options.messages.at(-1)?.content).includes(SYNTHESIS_MARKER)
            ? Promise.resolve(loopResult('tổng hợp'))
            : options.executeToolFn!(
                'delegate_batch',
                { assignments: [{ agentId: employee.id, task: 'Viết báo cáo' }] },
                db,
                options.signal
              ).then(() => loopResult('Xong.'))
          : Promise.resolve(loopResult(employeeScript))) as ChatTurnRuntimeDeps['runLoop'],
      // The coordinator wraps this seam; if the reply target is stale its pre-check throws
      // BEFORE this delegate writes any chat row. A valid target reaches the real repo.
      saveMessage: (async (input, inputDb) => {
        saveCalls.push(input as unknown as Record<string, unknown>);
        return baseSaveMessage(input, inputDb);
      }) as ChatTurnRuntimeDeps['saveMessage'],
    }),
  });
  return { db, coordinator, employeeId: employee.id, saveCalls };
}

let harness: Harness | null = null;
afterEach(async () => {
  if (harness) {
    await harness.coordinator.dispose();
    await harness.db.delete();
    harness = null;
  }
});

describe('dispatched report reply post-condition (261130-jy3)', () => {
  it('stale reply target is rejected before any report row is saved', async () => {
    harness = await createHarness('báo cáo stale');
    const current = harness;
    const sent = current.coordinator.send('Làm báo cáo');
    // The instruction row is created while the batch is dispatched; delete it before
    // the employee's runtime reaches saveMessage.
    let instructionId = '';
    const deadline = Date.now() + 5000;
    while (instructionId === '' && Date.now() < deadline) {
      const instructions = (await current.db.chatMessages.toArray()).filter(
        (row) => row.messageKind === 'instruction'
      );
      instructionId = instructions[0]?.id ?? '';
      if (!instructionId) await new Promise((resolve) => setTimeout(resolve, 5));
    }
    expect(instructionId).not.toBe('');
    await current.db.chatMessages.delete(instructionId);

    await sent;
    await waitFor(() => current.coordinator.getState().agents.some(
      (row) => row.agentId === current.employeeId && row.status === 'error'
    ));
    expect(current.saveCalls).toHaveLength(0);
    expect((await current.db.chatMessages.toArray()).some((row) => row.content === 'báo cáo stale')).toBe(false);
    // The runtime records a sanitized request_failed; no raw reply address reaches UI.
    expect((await current.db.chatMessages.toArray()).some((row) => row.content.includes('REPLY_TO_NOT_FOUND'))).toBe(false);
    expect((await current.db.teamMessages.toArray()).some((row) => row.content === 'báo cáo stale')).toBe(false);
  });

  it('a live reply target still dual-writes the dispatched report', async () => {
    harness = await createHarness('báo cáo hợp lệ');
    const current = harness;
    await current.coordinator.send('Làm báo cáo');
    await waitFor(() => current.saveCalls.length > 0);

    const instruction = (await current.db.chatMessages.toArray()).find(
      (row) => row.messageKind === 'instruction'
    );
    await waitFor(async () => (await current.db.chatMessages.toArray()).some(
      (row) => row.content === 'báo cáo hợp lệ'
    ));
    expect(current.saveCalls[0]?.replyToId).toBe(instruction!.id);
    expect(current.saveCalls).toHaveLength(1);
  });
});
