import { describe, expect, it } from 'vitest';
import type { AiEmployee, AiLead, AiTeamAssignment, AiTeamBatch } from '../../../types/aiOffice';
import {
  BUSY_RUN_STATUSES,
  TOOL_FALLBACK,
  canAssign,
  deriveGameView,
  extractTools,
  inferCategory,
  resolveState,
} from '../aiOfficeGameModel';

const employee = (id: string, createdAt: string, name = 'Agent Developer'): AiEmployee => ({
  id,
  name,
  role: 'Senior Developer',
  capability: 'code generation',
  persona: '',
  model: 'local',
  createdAt,
  updatedAt: createdAt,
});

const lead = (id: string, createdAt: string, name = 'Luka Modric'): AiLead => ({
  id,
  name,
  role: 'Leader',
  capability: 'planning',
  persona: '',
  model: 'local',
  createdAt,
  updatedAt: createdAt,
});

const assignment = (
  id: string,
  agentId: string,
  batchId: string,
  task: string,
  runStatus: AiTeamAssignment['runStatus'],
  queuedAt: string,
  attemptNo = 1
): AiTeamAssignment => ({
  id,
  batchId,
  agentId,
  agentName: 'stale-name',
  model: 'local',
  task,
  runStatus,
  stopReason: 'none',
  attemptNo,
  incomplete: false,
  queuedAt,
});

const batch = (id: string, teamId: string): AiTeamBatch => ({
  id,
  teamId,
  threadId: `thread-${id}`,
  batchIndex: 1,
  userRequest: '',
  leadId: 'lead-1',
  planSnapshot: { original: [] },
  planDecision: 'approved',
  startedAt: '2026-11-29T09:00:00.000Z',
  abortedBy: 'none',
});

const baseInput = () => ({
  roster: {
    employees: [employee('emp-1', '2026-11-29T09:01:00.000Z'), employee('emp-2', '2026-11-29T09:02:00.000Z')],
    leads: [lead('lead-1', '2026-11-29T09:00:00.000Z')],
  },
  assignments: [
    assignment('a-old', 'emp-1', 'batch-1', 'file_read old attempt', 'queued', '2026-11-29T09:03:00.000Z', 1),
    assignment('a-new', 'emp-1', 'batch-2', 'file_read → review_notes', 'running', '2026-11-29T09:05:00.000Z', 2),
    assignment('a-done', 'emp-1', 'batch-1', 'git_read done task', 'done', '2026-11-29T09:06:00.000Z', 3),
  ],
  batches: [batch('batch-1', 'team-alpha'), batch('batch-2', 'team-beta')],
  now: Date.parse('2026-11-29T09:10:00.000Z'),
});

describe('deriveGameView', () => {
  it('đưa lead trước employee, sort createdAt, không lấy tên từ assignment.agentName', () => {
    const view = deriveGameView(baseInput());
    expect(view.agents.map((a) => a.id)).toEqual(['lead-1', 'emp-1', 'emp-2']);
    expect(view.agents[0]?.name).toBe('Luka Modric');
    expect(view.agents[1]?.name).toBe('Agent Developer');
  });

  it('mỗi agent tối đa 1 active: bỏ done, chọn row mới nhất theo queuedAt rồi attemptNo', () => {
    const view = deriveGameView(baseInput());
    const busy = view.agents.filter((a) => a.active);
    expect(busy).toHaveLength(1);
    expect(busy[0]?.active?.assignmentId).toBe('a-new');
    expect(busy[0]?.active?.runStatus).toBe('running');
    expect(busy[0]?.active?.teamId).toBeUndefined();
    expect(view.agents[1]?.teamId).toBe('team-beta');
  });

  it('chọn attemptNo cao hơn khi cùng queuedAt', () => {
    const input = baseInput();
    input.assignments = [
      assignment('x1', 'emp-2', 'batch-1', 'run_tests', 'queued', '2026-11-29T09:07:00.000Z', 1),
      assignment('x2', 'emp-2', 'batch-1', 'review_notes', 'running', '2026-11-29T09:07:00.000Z', 2),
    ];
    expect(deriveGameView(input).agents[2]?.active?.assignmentId).toBe('x2');
  });

  it('giữ các trạng thái bận theo BUSY_RUN_STATUSES, bỏ các trạng thái kết thúc', () => {
    expect(BUSY_RUN_STATUSES).toEqual(['queued', 'running', 'needs-input', 'blocked']);
    for (const status of ['done', 'stopped', 'error', 'skipped'] as const) {
      const input = baseInput();
      input.assignments = [assignment('z', 'emp-2', 'batch-1', 'file_read', status, '2026-11-29T09:08:00.000Z')];
      expect(deriveGameView(input).agents[2]?.active).toBeUndefined();
    }
  });

  it('tools/category/desk derive từ task, không hard-code theo role', () => {
    const agent = deriveGameView(baseInput()).agents[1];
    expect(agent?.active?.tools).toEqual(['file_read', 'review_notes']);
    expect(agent?.active?.category).toBe('review');
    expect(agent?.active?.desk).toBe(1);
    expect(agent?.initials).toBe('AG');
    expect(agent?.color).toMatch(/^#[0-9a-f]{6}$/);
  });

  it('roster rỗng → [] và task thiếu tool → fallback', () => {
    expect(deriveGameView({ ...baseInput(), roster: { employees: [], leads: [] } }).agents).toEqual([]);
    expect(extractTools('không có tool')).toEqual(TOOL_FALLBACK);
    expect(TOOL_FALLBACK).toEqual(['file_read', 'file_write', 'generate_file']);
  });

  it('giữ unique tool theo thứ tự xuất hiện', () => {
    expect(extractTools('ssh_read → file_write → ssh_read → review_notes')).toEqual([
      'ssh_read',
      'file_write',
      'review_notes',
    ]);
  });
});

describe('resolveState / canAssign / inferCategory', () => {
  const active = {
    assignmentId: 'a1',
    batchId: 'b1',
    task: 'review_notes',
    runStatus: 'running' as const,
    tools: ['review_notes'],
    category: 'review' as const,
    desk: 0,
  };

  it('state là hệ quả của vị trí: idle / walking / working', () => {
    const desk: [number, number] = [2, 3];
    expect(resolveState(undefined, [0, 0], desk)).toBe('idle');
    expect(resolveState(active, [0, 0], desk)).toBe('walking');
    expect(resolveState(active, [2.01, 3], desk)).toBe('working');
  });

  it('canAssign chặn agent đang có active (singleton)', () => {
    const view = deriveGameView(baseInput()).agents;
    expect(canAssign(view[0]!)).toBe(true);
    expect(canAssign(view[1]!)).toBe(false);
  });

  it('category theo keyword tiếng Việt/Anh, mặc định code', () => {
    expect(inferCategory('Weekly planning meeting')).toBe('meeting');
    expect(inferCategory('họp tiến độ sprint')).toBe('meeting');
    expect(inferCategory('Review assignment plan')).toBe('review');
    expect(inferCategory('soạn tài liệu UAT checklist')).toBe('doc');
    expect(inferCategory('fix bug ở worker')).toBe('code');
  });
});
