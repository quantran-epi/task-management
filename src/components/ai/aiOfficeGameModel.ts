import type {
  AiEmployee,
  AiLead,
  AiTeamAssignment,
  AiTeamBatch,
  AiTeamAssignmentRunStatus,
  AiTeamMember,
} from '../../types/aiOffice';
import type { ChatScopeType } from '../../types/models';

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

/** Stable seat per agent slot: 5 desks + 1 meeting seat. Roster order never changes a slot. */
export interface Seat {
  pos: Position;
  facing: number;
  deskX: number;
  deskZ: number;
}
export const MEETING_SEAT: Position = [-3.78, 2.94];
export const MEETING_CENTER: Position = [-5.1, 4.05];
const DESK_FACING = [Math.PI, Math.PI, Math.PI, Math.PI, 0] as const;
const SEATS: readonly Seat[] = [
  ...DESK_SEATS.map((pos, index) => {
    const deskZ = pos[1] + (DESK_FACING[index] === 0 ? 0.92 : -0.92);
    return { pos, facing: DESK_FACING[index] ?? Math.PI, deskX: pos[0], deskZ };
  }),
  {
    pos: MEETING_SEAT,
    facing: Math.atan2(MEETING_CENTER[0] - MEETING_SEAT[0], MEETING_CENTER[1] - MEETING_SEAT[1]),
    deskX: MEETING_CENTER[0],
    deskZ: MEETING_CENTER[1],
  },
];

/** Base slot from agent id alone. Collision-resolved form lives in `seatForAgent`. */
export function deskForAgent(agentId: string, allAgentIds: readonly string[] = [agentId]): number {
  let hash = 0;
  for (let i = 0; i < agentId.length; i += 1) hash = (hash * 31 + agentId.charCodeAt(i)) >>> 0;
  const base = hash % SEATS.length;
  if (allAgentIds.length < 2) return base;
  const taken = new Set<number>();
  for (const id of [...new Set(allAgentIds)].sort()) {
    let hashForId = 0;
    for (let i = 0; i < id.length; i += 1) hashForId = (hashForId * 31 + id.charCodeAt(i)) >>> 0;
    let slot = hashForId % SEATS.length;
    while (taken.has(slot)) slot = (slot + 1) % SEATS.length;
    taken.add(slot);
    if (id === agentId) return slot;
  }
  return base;
}

export function seatForAgent(agentId: string, allAgentIds: readonly string[] = [agentId]): Seat {
  return SEATS[deskForAgent(agentId, allAgentIds)] ?? SEATS[0]!;
}

export type GameCategory = 'meeting' | 'review' | 'doc' | 'code';
export type AgentState = 'idle' | 'walking' | 'sitting' | 'working';

/** States where one agent instance is occupied on stage. BUSY never blocks follow-up chat. */
export const BUSY: readonly AgentState[] = ['working', 'sitting', 'walking'];
export const isBusy = (state: AgentState): boolean => BUSY.includes(state);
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
  /** Follow-up requests queued to the same agent instance, read next round. */
  followUps?: string[] | undefined;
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
  const followUpsByAgent = new Map<string, string[]>();
  for (const row of input.assignments) {
    if (!BUSY_RUN_STATUSES.includes(row.runStatus)) continue;
    const current = activeByAgent.get(row.agentId);
    if (
      !current ||
      row.queuedAt > current.queuedAt ||
      (row.queuedAt === current.queuedAt && row.attemptNo > current.attemptNo)
    ) {
      if (current) {
        const queue = followUpsByAgent.get(row.agentId) ?? [];
        queue.push(current.id);
        followUpsByAgent.set(row.agentId, queue);
      }
      activeByAgent.set(row.agentId, row);
    } else {
      const queue = followUpsByAgent.get(row.agentId) ?? [];
      queue.push(row.id);
      followUpsByAgent.set(row.agentId, queue);
    }
  }

  const rosterIds = members.slice(0, 6).map((member) => member.id);
  const agents: GameAgentView[] = members.slice(0, 6).map((member) => {
    const row = activeByAgent.get(member.id);
    const teamId = row ? teamByBatch.get(row.batchId) : undefined;
    const base: GameAgentView = {
      id: member.id,
      name: member.name,
      role: member.role,
      color: colorFor(member.id),
      initials: initials(member.name),
      ...(teamId ? { teamId } : {}),
      ...(() => {
        const queue = followUpsByAgent.get(member.id);
        return queue?.length ? { followUps: queue } : {};
      })(),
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
        desk: deskForAgent(member.id, rosterIds),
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

/** Follow-up never clones or replaces the active task; it queues on the same instance. */
export function enqueueFollowUp(agent: GameAgentView, request: string): GameAgentView {
  return { ...agent, followUps: [...(agent.followUps ?? []), request] };
}

/** Only block a task already claimed by any agent instance — never block on agent BUSY. */
export function isTaskTaken(taskId: string, agents: readonly GameAgentView[]): boolean {
  return agents.some((agent) =>
    agent.active?.assignmentId === taskId || (agent.followUps ?? []).includes(taskId));
}

/** One agent = one instance. BUSY controls animation only, never blocks follow-up. */
export function canAssign(_agent: GameAgentView, _state?: AgentState): boolean {
  return true;
}

/** Single seat map computed from the roster set once; renderer and debug API share it. */
export function seatMapForAgents(agentIds: readonly string[]): Record<string, Seat> {
  const ids = [...new Set(agentIds)];
  return Object.fromEntries(ids.map((id) => [id, seatForAgent(id, ids)]));
}

/** Finished task is not active on stage, but must also not be claimed by isTaken. */
export function effectiveActive(
  agent: Pick<GameAgentView, 'active'>,
  finished: ReadonlySet<string>
): GameAgentActive | undefined {
  const active = agent.active;
  return active && !finished.has(active.assignmentId) ? active : undefined;
}

/** Real team membership only — never fabricate `team:<employeeId>`. */
export function chatScopeForAgent(
  agentId: string,
  memberships: readonly AiTeamMember[]
): { type: ChatScopeType; id?: string; title?: string } {
  const teamId = memberships.find((row) => row.agentId === agentId)?.teamId;
  return teamId ? { type: 'team', id: teamId } : { type: 'global' };
}

/** Idle roam must vary with time, not only with a fixed phase constant. */
export function idleRoamTarget(
  _from: Position,
  phase: number,
  time: number
): Position {
  const a = phase * 2.4 + time * 0.31;
  const b = phase * 1.7 - time * 0.23;
  return [
    Math.max(-6.8, Math.min(6.8, Math.cos(a) * 6.4)),
    Math.max(-4.4, Math.min(4.4, Math.sin(b) * 4.1)),
  ];
}

/** Focused source assertions — no React mount needed for these two static fixes. */
export function sourceHasPlainResultCardClass(source: string): boolean {
  return /className=\{`ai-office-game__result-card pop`\}/.test(source)
    && !/result-card' pop'/.test(source);
}

export function sourceHasMotionListenerCleanup(source: string): boolean {
  return /motionQuery\.addEventListener\('change',\s*onMotionChange\)/.test(source)
    && /motionQuery\.removeEventListener\('change',\s*onMotionChange\)/.test(source);
}
