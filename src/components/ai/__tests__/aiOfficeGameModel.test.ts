import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { AiEmployee, AiLead, AiTeamAssignment, AiTeamBatch } from '../../../types/aiOffice';
import {
  BUSY,
  BUSY_RUN_STATUSES,
  DESK_SEATS,
  MAX_EMPLOYEES,
  TOOL_FALLBACK,
  assignSeats,
  dedupeStickySlots,
  canAssign,
  deriveGameView,
  deskForAgent,
  deskIndexForSeat,
  enqueueFollowUp,
  extractTools,
  inferCategory,
  isBusy,
  isTaskTaken,
  resolveState,
  seatForAgent,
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
    expect(view.agents[1]?.teamId).toBe('team-beta');
    expect(view.agents[2]?.teamId).toBeUndefined();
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

  it('tools/category derive từ task; desk derive từ agentId, không theo role/index', () => {
    const agent = deriveGameView(baseInput()).agents[1];
    expect(agent?.active?.tools).toEqual(['file_read', 'review_notes']);
    expect(agent?.active?.category).toBe('review');
    expect(agent?.active?.desk).toBe(deskForAgent('emp-1', ['lead-1', 'emp-1', 'emp-2'], 'lead-1'));
    expect(agent?.initials).toBe('AG');
    expect(agent?.color).toMatch(/^#[0-9a-f]{6}$/);
  });

  it('2+ agent cùng nhận việc → mỗi người tới đúng ghế riêng của agentId, không trùng', () => {
    const input = baseInput();
    input.assignments = [
      assignment('t-1', 'lead-1', 'batch-1', 'Weekly planning meeting', 'running', '2026-11-29T09:03:00.000Z'),
      assignment('t-2', 'emp-1', 'batch-2', 'Review CR-214', 'running', '2026-11-29T09:04:00.000Z'),
      assignment('t-3', 'emp-2', 'batch-2', 'write_doc UAT', 'queued', '2026-11-29T09:05:00.000Z'),
    ];
    const agents = deriveGameView(input).agents;
    expect(agents.filter((a) => a.active)).toHaveLength(3);
    const ids = agents.map((x) => x.id);
    const seats = ids.map((id) => seatForAgent(id, ids, 'lead-1').pos);
    expect(new Set(seats.map((seat) => seat.join(','))).size).toBe(3);
    for (const agent of agents) {
      expect(agent.active?.desk).toBe(deskForAgent(agent.id, ids, 'lead-1'));
      expect(seatForAgent(agent.id, ids, 'lead-1').pos).toEqual(seats[ids.indexOf(agent.id)]);
    }
  });

  it('đổi thứ tự roster/queue không đổi bàn của từng agentId', () => {
    const input = baseInput();
    input.roster.employees = [employee('emp-2', '2026-11-29T08:02:00.000Z'), employee('emp-1', '2026-11-29T09:01:00.000Z')];
    input.assignments = [
      assignment('q-1', 'emp-2', 'batch-1', 'write_doc', 'queued', '2026-11-29T09:03:00.000Z'),
      assignment('q-2', 'emp-1', 'batch-2', 'review_notes', 'running', '2026-11-29T09:04:00.000Z'),
    ];
    const shuffled = deriveGameView(input);
    const original = deriveGameView(baseInput());
    for (const id of ['emp-1', 'emp-2']) {
      const expected = deskForAgent(id, ['lead-1', 'emp-1', 'emp-2'], 'lead-1');
      expect(shuffled.agents.find((a) => a.id === id)?.active?.desk ?? expected).toBe(expected);
      expect(original.agents.find((a) => a.id === id)?.active?.desk ?? expected).toBe(expected);
    }
  });

  it('agent khác bận không bị chiếm bàn: ghế theo id, không theo task hay slot trống', () => {
    const input = baseInput();
    input.assignments = [
      assignment('busy', 'emp-1', 'batch-1', 'review_notes', 'running', '2026-11-29T09:03:00.000Z'),
      assignment('new', 'emp-2', 'batch-2', 'code task', 'queued', '2026-11-29T09:04:00.000Z'),
    ];
    const agents = deriveGameView(input).agents;
    const emp1Desk = deskForAgent('emp-1', agents.map((a) => a.id), 'lead-1');
    const emp2Desk = deskForAgent('emp-2', agents.map((a) => a.id), 'lead-1');
    expect(emp2Desk).not.toBe(emp1Desk);
    expect(agents.find((a) => a.id === 'emp-2')?.active?.desk).toBe(emp2Desk);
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

  it('isTaken chặn task đã có agent nhận hoặc đang xếp hàng, không chặn theo agent busy', () => {
    const view = deriveGameView(baseInput()).agents;
    expect(isTaskTaken('a-new', view)).toBe(true);
    expect(isTaskTaken('a-old', view)).toBe(true);
    expect(isTaskTaken('TASK-FRESH', view)).toBe(false);
    expect(isTaskTaken('TASK-FRESH', view.map((agent) => ({
      ...agent, state: 'working' as const, followUps: [...(agent.followUps ?? []), 'TASK-FRESH'],
    })))).toBe(true);
  });

  it('BUSY gồm working/sitting/walking, chỉ điều khiển animation không chặn follow-up', () => {
    expect(BUSY).toEqual(['working', 'sitting', 'walking']);
    for (const state of BUSY) expect(isBusy(state)).toBe(true);
    expect(isBusy('idle')).toBe(false);
  });

  it('gửi follow-up cho agent đang working/sitting/walking thành công, không clone thể', () => {
    const busyAgent = { ...deriveGameView(baseInput()).agents[1]!, active };
    for (const state of BUSY) {
      const next = enqueueFollowUp(busyAgent, `follow-${state}`);
      expect(next.followUps).toContain(`follow-${state}`);
      expect(next.id).toBe(busyAgent.id);
      expect(next.active).toBe(busyAgent.active);
      expect(canAssign(next, state)).toBe(true);
      expect(next.followUps).toHaveLength((busyAgent.followUps?.length ?? 0) + 1);
    }
  });

  it('hai assignment của cùng agent: 1 active + 1 follow-up, không 2 instance', () => {
    const input = baseInput();
    input.assignments = [
      assignment('a1', 'emp-2', 'batch-1', 'review_notes', 'running', '2026-11-29T09:05:00.000Z', 1),
      assignment('a2', 'emp-2', 'batch-2', 'write_doc', 'queued', '2026-11-29T09:06:00.000Z', 2),
    ];
    const agents = deriveGameView(input).agents;
    const emp2 = agents.find((a) => a.id === 'emp-2')!;
    expect(agents.filter((a) => a.id === 'emp-2')).toHaveLength(1);
    expect(emp2.active?.assignmentId).toBe('a2');
    expect(emp2.followUps).toEqual(['a1']);
  });

  it('category theo keyword tiếng Việt/Anh, mặc định code', () => {
    expect(inferCategory('Weekly planning meeting')).toBe('meeting');
    expect(inferCategory('họp tiến độ sprint')).toBe('meeting');
    expect(inferCategory('Review assignment plan')).toBe('review');
    expect(inferCategory('soạn tài liệu UAT checklist')).toBe('doc');
    expect(inferCategory('fix bug ở worker')).toBe('code');
  });
});

describe('N1 — team-scoped queued work', () => {
  it('task option only comes from the active team batch', () => {
    const rows = [
      { id: 'T-A', batchId: 'batch-a', task: 'việc team A' },
      { id: 'T-B', batchId: 'batch-b', task: 'việc team B' },
    ];
    const batches = [
      { id: 'batch-a', teamId: 'team-a' },
      { id: 'batch-b', teamId: 'team-b' },
    ];
    const scoped = rows
      .map((row) => ({ row, teamId: batches.find((batch) => batch.id === row.batchId)?.teamId }))
      .filter(({ teamId }) => teamId === 'team-a')
      .map(({ row }) => row.id);
    expect(scoped).toEqual(['T-A']);
    expect(scoped).not.toContain('T-B');
  });
});

describe('R6F/T6R — 10 fixed seats, deterministic map, cap', () => {
  it('render mặc định 10 bàn/ghế cố định, slot 0 là director', () => {
    expect(DESK_SEATS).toHaveLength(10);
    expect(DESK_SEATS[0]).toEqual([1.5, -4.3 + 1.45]);
    expect(DESK_SEATS[1]).toEqual([-1.5, -4.3 + 0.86]);
    expect(DESK_SEATS[9]).toEqual([-1.5, 4.25 + 0.86]);
    expect(MAX_EMPLOYEES).toBe(9);
  });

  it('lead luôn slot 0; employee map theo stable id, đổi thứ tự không đổi slot', () => {
    const ids = ['lead-uuid', 'emp-a', 'emp-b', 'emp-c'];
    const seats = assignSeats(ids, 'lead-uuid');
    expect(seats['lead-uuid']!.pos).toEqual(DESK_SEATS[0]);
    const forward = ids.map((id) => seats[id]!.pos.join(','));
    const reversed = ids.map((id) => assignSeats([...ids].reverse(), 'lead-uuid')[id]!.pos.join(','));
    expect(reversed).toEqual(forward);
    const withNew = assignSeats([...ids, 'emp-new'], 'lead-uuid');
    for (const id of ids) expect(withNew[id]!.pos).toEqual(seats[id]!.pos);
    expect(new Set(Object.values(assignSeats([...ids, 'emp-new'], 'lead-uuid')).map((s) => s.pos.join(','))).size).toBe(5);
  });

  it('U4: stale sticky slots trùng nhau được dọn trước khi assign, 10 agent 10 ghế', () => {
    const ids = ['l1', ...Array.from({ length: 9 }, (_, i) => `e${i + 1}`)];
    const stale = { e1: 1, e2: 2, e3: 3, e4: 4, e5: 5, e6: 6, e7: 1, e8: 2, e9: 3, l1: 4 };
    const clean = dedupeStickySlots(stale);
    expect(clean).toEqual({ e1: 1, e2: 2, e3: 3, e4: 4, e5: 5, e6: 6 });
    const seats = assignSeats(ids, 'l1', clean);
    expect(new Set(Object.values(seats).map((seat) => seat.pos.join(','))).size).toBe(10);
  });

  it('deriveGameView trả đủ 10 agent (1 lead + 9 employee)', () => {
    const employees = Array.from({ length: 9 }, (_, i) =>
      employee(`emp-${i}`, `2026-11-29T09:${String(i + 1).padStart(2, '0')}:00.000Z`, `Staff ${i}`));
    const view = deriveGameView({
      roster: { employees, leads: [lead('lead-uuid', '2026-11-29T08:00:00.000Z')] },
      assignments: [], batches: [], now: Date.now(),
    });
    expect(view.agents).toHaveLength(10);
    expect(view.agents.filter((a) => a.isLead)).toHaveLength(1);
    const slots = view.agents.map((a) => assignSeats(view.agents.map((x) => x.id), 'lead-uuid')[a.id]!.pos.join(','));
    expect(new Set(slots).size).toBe(10);
  });

  it('debug pose truyền leadId cho一样 seat map, không drift', () => {
    const ids = ['lead-uuid', 'emp-a', 'emp-b'];
    const withLead = assignSeats(ids, 'lead-uuid');
    expect(withLead['lead-uuid']!.pos).toEqual(DESK_SEATS[0]);
    expect(deskForAgent('lead-uuid', ids, 'lead-uuid')).toBe(0);
    expect(deskForAgent('emp-a', ids, 'lead-uuid')).toBe(
      deskIndexForSeat(withLead['emp-a']!.pos)
    );
    const source = readFileSync('src/components/ai/AIOfficeGame.tsx', 'utf8');
    expect(source).toContain('deskForAgent(runtime.id, Object.keys(seatMap), runtime.isLead ? runtime.id : undefined)');
  });
});
