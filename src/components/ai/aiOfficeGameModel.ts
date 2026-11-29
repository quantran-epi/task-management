import type {
  AiEmployee,
  AiLead,
  AiTeamAssignment,
  AiTeamBatch,
  AiTeamAssignmentRunStatus,
} from '../../types/aiOffice';

/** Statuses that still occupy an agent slot. Terminal rows must never block a new task. */
export const BUSY_RUN_STATUSES: readonly AiTeamAssignmentRunStatus[] = [
  'queued',
  'running',
  'needs-input',
  'blocked',
];

export const TOOL_FALLBACK = ['file_read', 'file_write', 'generate_file'] as const;

export const AVATAR_COLORS = [
  '#7766e8',
  '#2f9f9c',
  '#3f70bd',
  '#b85c8d',
  '#e07a39',
  '#2f9e63',
] as const;

/** Positions shared with the renderer; desk 0-4 plus the round meeting table. */
export const DESK_SEATS: readonly [number, number][] = [
  [-4.4, -0.48],
  [-1.2, -1.98],
  [2, -1.98],
  [4.6, -0.18],
  [0.4, 0.48],
];
export const MEETING_SPOT: readonly [number, number] = [-5.1, 3.9];

export type GameCategory = 'meeting' | 'review' | 'doc' | 'code';
export type AgentState = 'idle' | 'walking' | 'working';
export type Position = readonly [number, number];

export interface GameAgentActive {
  assignmentId: string;
  batchId: string;
  task: string;
  runStatus: AiTeamAssignmentRunStatus;
  startedAt?: string | undefined;
  tools: string[];
  category: GameCategory;
  /** null = meeting table; otherwise desk index 0-4. */
  desk: number | null;
}

export interface GameAgentView {
  id: string;
  name: string;
  role: string;
  color: string;
  initials: string;
  // D-02: ChatScopeType has no agent variant; team scope carries the real batch.teamId.
  teamId?: string | undefined;
  active?: GameAgentActive | undefined;
}

export interface RosterInput {
  employees: readonly AiEmployee[];
  leads: readonly AiLead[];
}

export interface GameViewInput {
  roster: RosterInput;
  assignments: readonly AiTeamAssignment[];
  batches: readonly AiTeamBatch[];
  now: number;
}

export interface GameView {
  agents: GameAgentView[];
  taskCount: number;
  doneCount: number;
}

type RosterMember = Pick<AiEmployee, 'id' | 'name' | 'role' | 'createdAt'>;

const TOOL_PATTERN =
  /\b(file_read|file_write|ssh_read|generate_file|review_notes|run_tests|git_read|write_doc|read_chat_turn|search_chat_history)\b/g;

function initials(name: string): string {
  return name.replace(/\s/g, '').slice(0, 2).toUpperCase();
}

function colorFor(id: string): string {
  let hash = 0;
  for (let i = 0; i < id.length; i += 1) hash = (hash + id.charCodeAt(i)) % AVATAR_COLORS.length;
  return AVATAR_COLORS[hash] ?? AVATAR_COLORS[0];
}

export function extractTools(task: string): string[] {
  const found = [...new Set(task.match(TOOL_PATTERN) ?? [])];
  return found.length > 0 ? found : [...TOOL_FALLBACK];
}

export function inferCategory(task: string): GameCategory {
  const text = task.toLowerCase();
  if (/\b(meeting|standup|sync)\b|họp/.test(text)) return 'meeting';
  if (/\b(review|cr)\b|đánh giá|review/.test(text)) return 'review';
  if (/\b(doc|document|checklist|write_doc)\b|tài liệu|soạn|báo cáo/.test(text)) return 'doc';
  return 'code';
}

/** Pure derivation: no DB access, no hidden state — state comes from positions. */
export function deriveGameView(input: GameViewInput): GameView {
  const members: RosterMember[] = [
    ...input.roster.leads.map((lead) => ({
      id: lead.id,
      name: lead.name,
      role: lead.role,
      createdAt: lead.createdAt,
    })),
    ...input.roster.employees.map((employee) => ({
      id: employee.id,
      name: employee.name,
      role: employee.role,
      createdAt: employee.createdAt,
    })),
  ].sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0));

  const teamByBatch = new Map(input.batches.map((batch) => [batch.id, batch.teamId]));
  const activeByAgent = new Map<string, AiTeamAssignment>();
  for (const row of input.assignments) {
    if (!BUSY_RUN_STATUSES.includes(row.runStatus)) continue;
    const current = activeByAgent.get(row.agentId);
    if (
      !current ||
      row.queuedAt > current.queuedAt ||
      (row.queuedAt === current.queuedAt && row.attemptNo > current.attemptNo)
    ) {
      activeByAgent.set(row.agentId, row);
    }
  }

  const agents: GameAgentView[] = members.slice(0, 6).map((member, index) => {
    const row = activeByAgent.get(member.id);
    const teamId = row ? teamByBatch.get(row.batchId) : undefined;
    const base: GameAgentView = {
      id: member.id,
      name: member.name,
      role: member.role,
      color: colorFor(member.id),
      initials: initials(member.name),
      ...(teamId ? { teamId } : {}),
    };
    if (!row) return base;
    const category = inferCategory(row.task);
    return {
      ...base,
      active: {
        assignmentId: row.id,
        batchId: row.batchId,
        task: row.task,
        runStatus: row.runStatus,
        ...(row.startedAt ? { startedAt: row.startedAt } : {}),
        tools: extractTools(row.task),
        category,
        desk: category === 'meeting' ? null : index % DESK_SEATS.length,
      },
    };
  });

  return {
    agents,
    taskCount: activeByAgent.size,
    doneCount: input.assignments.filter((row) => row.runStatus === 'done').length,
  };
}

export function destinationFor(category: GameCategory | null, desk: number | null): Position {
  if (category === 'meeting') return MEETING_SPOT;
  return DESK_SEATS[(desk ?? 0) % DESK_SEATS.length] ?? DESK_SEATS[0]!;
}

export function resolveState(
  active: GameAgentActive | undefined,
  agentPosition: Position,
  deskPosition: Position,
  _now?: number
): AgentState {
  if (!active) return 'idle';
  const distance = Math.hypot(
    agentPosition[0] - deskPosition[0],
    agentPosition[1] - deskPosition[1]
  );
  return distance < 0.25 ? 'working' : 'walking';
}

export function canAssign(agent: GameAgentView): boolean {
  return !agent.active;
}
