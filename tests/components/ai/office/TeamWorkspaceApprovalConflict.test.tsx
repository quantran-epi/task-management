// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { TaskPlannerDatabase } from '../../../../src/db';
import { createLead } from '../../../../src/db/repositories/aiOfficeRepo';
import { createTeam } from '../../../../src/db/repositories/aiTeamRepo';
import type { AiTeam, TeamRunPhase } from '../../../../src/types/aiOffice';
import { makeTeamRunSnapshot } from '../../../helpers/teamRunSnapshot';
import type { TeamRunSnapshot } from '../../../../src/services/ai/office/teamRunCoordinator';

interface StubCoordinator {
  send: ReturnType<typeof vi.fn>;
  stopAgent: ReturnType<typeof vi.fn>;
  abortAll: ReturnType<typeof vi.fn>;
  resolvePlan: ReturnType<typeof vi.fn>;
  resolveApproval: ReturnType<typeof vi.fn>;
  topUp: ReturnType<typeof vi.fn>;
  dispose: ReturnType<typeof vi.fn>;
  setTeamSettings: ReturnType<typeof vi.fn>;
  setTeamBudget: ReturnType<typeof vi.fn>;
  setTeamThresholdPct: ReturnType<typeof vi.fn>;
  setGlobalThresholdPct: ReturnType<typeof vi.fn>;
  getRunningCount: () => number;
  finalizeAttempt: ReturnType<typeof vi.fn>;
  runBatch: ReturnType<typeof vi.fn>;
  retryAssignment: ReturnType<typeof vi.fn>;
  drainSteerInbox: ReturnType<typeof vi.fn>;
  subscribe: (fn: () => void) => () => void;
  getState: () => TeamRunSnapshot;
  setPhase: (phase: TeamRunPhase) => void;
}

let snapshot: TeamRunSnapshot;

function createStub(): StubCoordinator {
  const listeners = new Set<() => void>();
  return {
    send: vi.fn(async () => 'started'),
    stopAgent: vi.fn(),
    abortAll: vi.fn(),
    resolvePlan: vi.fn(),
    resolveApproval: vi.fn(),
    topUp: vi.fn(async () => undefined),
    dispose: vi.fn(async () => undefined),
    setTeamSettings: vi.fn(),
    setTeamBudget: vi.fn(),
    setTeamThresholdPct: vi.fn(),
    setGlobalThresholdPct: vi.fn(),
    getRunningCount: () => 0,
    finalizeAttempt: vi.fn(async () => null),
    runBatch: vi.fn(async () => ''),
    retryAssignment: vi.fn(async () => undefined),
    drainSteerInbox: vi.fn(async () => []),
    subscribe: (fn: () => void) => {
      listeners.add(fn);
      return () => { listeners.delete(fn); };
    },
    getState: () => snapshot,
    setPhase: (phase: TeamRunPhase) => { snapshot = { ...snapshot, phase }; for (const l of listeners) l(); },
  };
}

let currentStub: StubCoordinator;

vi.mock('../../../../src/services/ai/office/teamRunCoordinator', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../../src/services/ai/office/teamRunCoordinator')>();
  return { ...actual, createTeamRunCoordinator: vi.fn(() => currentStub) };
});

import { TeamWorkspace, APPROVAL_CONFLICT_COPY, hasApprovalConflict } from '../../../../src/components/ai/office/TeamWorkspace';

const CONFLICT_RESULT = JSON.stringify({
  cancelled: true,
  code: 'APPROVAL_ALREADY_PENDING',
  message: 'model-supplied raw detail: agent 6c1f tool 9d2e',
});

function conflictSnapshot(agentId: string): TeamRunSnapshot {
  return makeTeamRunSnapshot({
    phase: 'awaiting-mutation-approval',
    pendingApprovals: [{
      key: 'conv-1::call-1',
      agentId,
      info: { toolName: 'create_note', summary: 'Tạo ghi chú' },
    }],
    agents: [{
      agentId,
      status: 'running',
      streamingText: '',
      steps: [{
        id: 'step-1',
        label: 'create_note',
        at: '2026-11-30T00:00:00.000Z',
        phase: 'result',
        status: 'cancelled',
        resultPreview: CONFLICT_RESULT,
      }],
    }],
  });
}

function benignResultSnapshot(agentId: string): TeamRunSnapshot {
  return makeTeamRunSnapshot({
    phase: 'awaiting-mutation-approval',
    pendingApprovals: [{
      key: 'conv-1::call-1',
      agentId,
      info: { toolName: 'create_note', summary: 'Tạo ghi chú' },
    }],
    agents: [{
      agentId,
      status: 'running',
      streamingText: '',
      steps: [{
        id: 'step-1',
        label: 'create_note',
        at: '2026-11-30T00:00:00.000Z',
        phase: 'result',
        resultPreview: JSON.stringify({ ok: true }),
      }],
    }],
  });
}

describe('TeamWorkspace approval conflict reason (UI-REVIEW-V2-APPROVAL-REFUSAL)', () => {
  let db: TaskPlannerDatabase;
  let team: AiTeam;

  beforeEach(async () => {
    db = new TaskPlannerDatabase('test-approval-conflict-' + Math.random().toString(36).slice(2));
    await db.open();
    await db.settings.put({ key: 'ninerouter_api_key', value: 'sk-test' });
    await db.settings.put({ key: 'ninerouter_endpoint', value: 'https://example.invalid/v1' });
    const lead = await createLead(
      { name: 'Bình Lead', role: 'Lead', capability: 'Điều phối.', persona: 'Bạn là lead.', model: 'lead-model' },
      db
    );
    team = await createTeam(
      { name: 'Nhóm thử', budgetTokens: 1000, leadId: lead.id, employeeIds: [] },
      db
    );
    snapshot = makeTeamRunSnapshot();
    currentStub = createStub();
  });

  afterEach(async () => {
    await db.delete();
    vi.clearAllMocks();
  });

  it('shows fixed conflict copy, one approval card, no raw tool message', async () => {
    const agentId = team.leadId!;
    snapshot = conflictSnapshot(agentId);
    currentStub = createStub();

    render(<TeamWorkspace team={team} lead={undefined} members={[]} employees={[]} skills={[]} db={db} />);

    const conflict = await screen.findByTestId('team-approval-conflict', {}, { timeout: 5000 });
    expect(conflict.textContent).toContain(APPROVAL_CONFLICT_COPY);
    // The control plane owns exactly one card; TeamWorkspace must not fabricate another.
    expect(currentStub.getState().pendingApprovals).toHaveLength(1);
    expect(screen.queryAllByTestId('ai-mutation-approval')).toHaveLength(0);
    expect(conflict.textContent).not.toContain('model-supplied raw detail');
    expect(currentStub.resolveApproval).not.toHaveBeenCalled();
  });

  it('hides stale conflict after the last approval is resolved or stopped', async () => {
    const agentId = team.leadId!;
    const stale = conflictSnapshot(agentId);
    snapshot = { ...stale, pendingApprovals: [], phase: 'idle' };
    currentStub = createStub();

    render(<TeamWorkspace team={team} lead={undefined} members={[]} employees={[]} skills={[]} db={db} />);
    await screen.findByTestId('team-workspace-header');
    await screen.findByTestId('ai-chat-widget');

    expect(screen.queryByTestId('team-approval-conflict')).toBeNull();
    expect(hasApprovalConflict(snapshot)).toBe(true);
  });

  it('hides the banner when a pending card has no conflict result', async () => {
    const agentId = team.leadId!;
    snapshot = benignResultSnapshot(agentId);
    currentStub = createStub();

    render(<TeamWorkspace team={team} lead={undefined} members={[]} employees={[]} skills={[]} db={db} />);
    await screen.findByTestId('team-workspace-header');
    await screen.findByTestId('ai-chat-widget');

    expect(snapshot.pendingApprovals).toHaveLength(1);
    expect(screen.queryByTestId('team-approval-conflict')).toBeNull();
  });

  it('detects only cancelled + APPROVAL_ALREADY_PENDING, never raw message', () => {
    const mk = (resultPreview: string): TeamRunSnapshot => makeTeamRunSnapshot({
      agents: [{ agentId: 'a', status: 'running', streamingText: '', steps: [{
        id: 's', label: 'create_note', at: '2026-11-30T00:00:00.000Z', resultPreview,
      }] }],
    });
    expect(hasApprovalConflict(conflictSnapshot('a'))).toBe(true);
    expect(hasApprovalConflict(mk(JSON.stringify({ cancelled: true })))).toBe(false);
    expect(hasApprovalConflict(mk(JSON.stringify({ code: 'APPROVAL_ALREADY_PENDING' })))).toBe(false);
    expect(hasApprovalConflict(mk(JSON.stringify({ cancelled: true, code: 'OTHER' })))).toBe(false);
    expect(hasApprovalConflict(mk('{not json'))).toBe(false);
    expect(hasApprovalConflict(makeTeamRunSnapshot())).toBe(false);
  });
});
