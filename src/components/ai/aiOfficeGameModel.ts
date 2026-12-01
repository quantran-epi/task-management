import type {
  AiEmployee,
  AiLead,
  AiSkill,
  AiTeamAssignment,
  AiTeamBatch,
  AiTeamAssignmentRunStatus,
  AiTeamMember,
} from '../../types/aiOffice';
import type { ChatScopeType } from '../../types/models';
import { findMatchingIds } from '../../utils/bm25';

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

/** R6F: 10 fixed desks — slot 0 is the director desk, slots 1-9 are task benches. */
export const DESK_SLOTS: readonly Position[] = [
  [1.5, -4.3], [-1.5, -4.3], [1.5, -1.1], [-1.5, -1.1], [1.5, 1.6],
  [-1.5, 1.6], [3.9, 3.6], [3.9, -3.4], [1.5, 4.25], [-1.5, 4.25],
];
export const TASK_SEAT_Z = 0.86;
export const DIRECTOR_SEAT_Z = 1.45;
export const MAX_EMPLOYEES = 9;
export const MAX_LEADS = 1;
export const DESK_SEATS: readonly Position[] = DESK_SLOTS.map(([x, z], index) => [
  x, z + (index === 0 ? DIRECTOR_SEAT_Z : TASK_SEAT_Z),
]);
export const MEETING_SPOT: readonly [number, number] = [-5.1, 3.9];

/** Stable seat per agent slot: 10 desks + 1 meeting seat. Roster order never changes a slot. */
export interface Seat {
  pos: Position;
  facing: number;
  deskX: number;
  deskZ: number;
  /** 'director' | 'task' | 'meeting' — used by the pose/geometry audit. */
  kind?: 'director' | 'task' | 'meeting' | undefined;
}
export const MEETING_SEAT: Position = [-3.78, 2.94];
export const MEETING_CENTER: Position = [-5.1, 4.05];
export const SEATS: readonly Seat[] = [
  ...DESK_SEATS.map((pos, index) => ({
    pos,
    facing: Math.PI,
    deskX: DESK_SLOTS[index]![0],
    deskZ: DESK_SLOTS[index]![1],
    kind: index === 0 ? ('director' as const) : ('task' as const),
  })),
  {
    pos: MEETING_SEAT,
    facing: Math.atan2(MEETING_CENTER[0] - MEETING_SEAT[0], MEETING_CENTER[1] - MEETING_SEAT[1]),
    deskX: MEETING_CENTER[0],
    deskZ: MEETING_CENTER[1],
    kind: 'meeting' as const,
  },
];

/** FNV-1a: small stable hash for id → slot; never Math.random(). */
function hashId(id: string): number {
  let hash = 17;
  for (let i = 0; i < id.length; i += 1) hash = Math.imul(hash ^ id.charCodeAt(i), 16777619) >>> 0;
  return hash;
}

export function deskIndexForSeat(pos: Position | undefined): number {
  if (!pos) return 1;
  const index = DESK_SEATS.findIndex((seat) => seat[0] === pos[0] && seat[1] === pos[1]);
  return index >= 0 ? index : 1;
}

/**
 * Lead → slot 0; employees → unique slots 1–9. Slot choice is derived from the stable id
 * (FNV-1a) with sorted linear probing for collisions, so every roster gets 10 distinct seats.
 * `stickySlots` keeps already-assigned ids on their original slot when another id is removed
 * or added; pass the persisted ID→slot map from `db.settings` (view preference only, never a
 * domain field). Roster order never matters.
 */
export function assignSeats(
  ids: readonly string[],
  leadId?: string | undefined,
  stickySlots: Readonly<Record<string, number>> = {}
): Record<string, Seat> {
  const unique = [...new Set(ids)];
  const result: Record<string, Seat> = {};
  const taken = new Set<number>();
  if (leadId && unique.includes(leadId)) {
    result[leadId] = SEATS[0]!;
    taken.add(0);
  }
  // R6F/U4: the director desk is static scenery, never an overflow chair. Without a lead,
  // only nine task seats exist; cap the employee roster so no two agents share a chair.
  const employees = unique.filter((row) => row !== leadId).sort().slice(0, MAX_EMPLOYEES);
  for (const id of employees) {
    const sticky = stickySlots[id];
    let slot = sticky !== undefined && sticky >= 1 && sticky <= MAX_EMPLOYEES && !taken.has(sticky)
      ? sticky
      : 1 + hashId(id) % MAX_EMPLOYEES;
    while (taken.has(slot)) slot = slot === MAX_EMPLOYEES ? 1 : slot + 1;
    taken.add(slot);
    result[id] = SEATS[slot] ?? SEATS[1]!;
  }
  return result;
}

/** U4: keep the first stable owner of each slot; stale persisted duplicates cannot collide. */
export function dedupeStickySlots(
  slots: Readonly<Record<string, number>>
): Record<string, number> {
  const used = new Set<number>();
  const result: Record<string, number> = {};
  for (const id of Object.keys(slots).sort()) {
    const slot = slots[id];
    if (typeof slot !== 'number' || !Number.isInteger(slot) || slot < 0 || slot > MAX_EMPLOYEES || used.has(slot)) continue;
    used.add(slot);
    result[id] = slot;
  }
  return result;
}

/** Base slot from agent id alone (legacy API); the renderer uses `seatMapForAgents`. */
export function deskForAgent(
  agentId: string, allAgentIds: readonly string[] = [agentId], leadId?: string | undefined
): number {
  return deskIndexForSeat(seatForAgent(agentId, allAgentIds, leadId).pos);
}

export function seatForAgent(
  agentId: string, allAgentIds: readonly string[] = [agentId], leadId?: string | undefined
): Seat {
  return seatMapForAgents(allAgentIds, leadId)[agentId] ?? SEATS[0]!;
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
  /** Real agent→USER question message id; NeedInput tray uses this, not a fake status. */
  needInputMessageId?: string | undefined;
  startedAt?: string | undefined;
  tools: string[];
  category: GameCategory;
  /** null = meeting table; otherwise desk slot 0-9. */
  desk: number | null;
}

export interface GameAgentView {
  id: string;
  name: string;
  role: string;
  color: string;
  initials: string;
  /** Đúng 1 leader; extra lead rows vẫn hiển thị nhưng isLead=false. */
  isLead?: boolean | undefined;
  /** capability/skill thật từ AI staff — leader dùng để phân việc, không bịa. */
  capability?: string | undefined;
  skill?: string | undefined;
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
  skills?: readonly Pick<AiSkill, 'id' | 'name'>[] | undefined;
  /** Persisted ID→slot view preference; never a domain or assignment field. */
  stickySlots?: Readonly<Record<string, number>> | undefined;
}

export interface GameView {
  agents: GameAgentView[];
  taskCount: number;
  doneCount: number;
}

type RosterMember = {
  id: string;
  name: string;
  role: string;
  createdAt: string;
  capability: string;
  isLead: boolean;
  skill?: string | undefined;
};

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
  const byId = (a: { createdAt: string; id: string }, b: { createdAt: string; id: string }) =>
    a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  const leads = [...input.roster.leads].sort(byId);
  const soleLeadId = leads[0]?.id;
  const skillNames = new Map(input.skills?.map((skill) => [skill.id, skill.name]) ?? []);
  const members: RosterMember[] = [
    ...leads.map((lead) => ({
      id: lead.id,
      name: lead.name,
      role: lead.role,
      createdAt: lead.createdAt,
      capability: lead.capability,
      isLead: lead.id === soleLeadId,
    })),
    ...input.roster.employees.map((employee) => ({
      id: employee.id,
      name: employee.name,
      role: employee.role,
      createdAt: employee.createdAt,
      capability: employee.capability,
      isLead: false,
      ...(employee.skillId && skillNames.has(employee.skillId)
        ? { skill: skillNames.get(employee.skillId)! }
        : {}),
    })),
  ].sort(byId);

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

  const rosterIds = members.slice(0, 1 + MAX_EMPLOYEES).map((member) => member.id);
  const seats = assignSeats(rosterIds, soleLeadId, input.stickySlots);
  const seatedIds = new Set(Object.keys(seats));
  const agents: GameAgentView[] = members.filter((member) => seatedIds.has(member.id)).map((member) => {
    const row = activeByAgent.get(member.id);
    const teamId = row ? teamByBatch.get(row.batchId) : undefined;
    const base: GameAgentView = {
      id: member.id,
      name: member.name,
      role: member.role,
      color: colorFor(member.id),
      initials: initials(member.name),
      isLead: member.isLead,
      ...(member.capability ? { capability: member.capability } : {}),
      ...(member.skill ? { skill: member.skill } : {}),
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
        ...(row.needInputMessageId ? { needInputMessageId: row.needInputMessageId } : {}),
        ...(row.startedAt ? { startedAt: row.startedAt } : {}),
        tools: extractTools(row.task),
        category,
        desk: deskIndexForSeat(seats[member.id]?.pos),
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

/**
 * Single seat map computed from the roster set once; renderer and debug API share it.
 * Lead = slot 0, employees = slots 1-9. Slot assignment depends only on stable ids,
 * never on roster order; removing one employee never reshuffles the others.
 */
export function seatMapForAgents(agentIds: readonly string[], leadId?: string | undefined): Record<string, Seat> {
  return assignSeats(agentIds, leadId);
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
  from: Position,
  phase: number,
  time: number
): Position {
  const a = phase * 2.4 + time * 0.31;
  const b = phase * 1.7 - time * 0.23;
  const candidate: Position = [
    Math.max(-6.8, Math.min(6.8, Math.cos(a) * 6.4)),
    Math.max(-4.4, Math.min(4.4, Math.sin(b) * 4.1)),
  ];
  if (!pointBlocked(candidate)) return candidate;
  // Keep the current spot when the time-based target sits inside furniture —
  // the renderer routes via findRoute, never cuts through it.
  return pointBlocked(from) ? [0, 3.1] : from;
}

/**
 * One rendered row of the game chat. `id` is the durable `chatMessages.id` — OPTIONAL on purpose:
 * three producers share this shape and only the DB projection (`refreshGameHistory`) has a row id
 * (`attributeBroadcastReply` fabricates turns from one reply; `compactChatHistory` is generic).
 * Required would force a meaningless id at the synthesis site. Consumers that need identity
 * (read cursor) must skip rows without one.
 */
export interface GameChatMessage {
  role: 'user' | 'agent';
  text: string;
  agentId?: string | undefined;
  id?: string | undefined;
  /** Durable `createdAt`; present only on DB-projected rows. Ordering key for the read cursor. */
  createdAt?: string | undefined;
}

/**
 * Group a thread's rows into per-channel chat rows.
 *
 * Per-channel because the modal shows ONE channel at a time: `broadcast` holds every row, a
 * directed channel holds user rows plus that agent's own replies. `id` is carried through so a
 * read cursor (which speaks in message ids) can compare positions without re-reading the DB.
 */
export function projectGameChatHistory(
  rows: readonly {
    id: string;
    role: string;
    content: string;
    agentId?: string | undefined;
    createdAt?: string | undefined;
  }[],
  agentIds: readonly string[]
): Record<string, GameChatMessage[]> {
  const next: Record<string, GameChatMessage[]> = { broadcast: [] };
  for (const row of rows) {
    if (row.role !== 'user' && row.role !== 'assistant') continue;
    const text = row.content;
    if (!text.trim()) continue;
    // `id` on BOTH branches: a cursor that only saw agent rows would jump backwards when the
    // user sends, because their own row would carry no position.
    const turn: GameChatMessage =
      row.role === 'user'
        ? { role: 'user', text, id: row.id, createdAt: row.createdAt }
        : {
            role: 'agent',
            text,
            id: row.id,
            createdAt: row.createdAt,
            ...(row.agentId ? { agentId: row.agentId } : {}),
          };
    next.broadcast!.push(turn);
    if (row.role === 'user') {
      for (const agentId of agentIds) (next[agentId] ??= []).push(turn);
    } else if (row.agentId) {
      (next[row.agentId] ??= []).push(turn);
    }
  }
  return next;
}

/** Background auto-compact: keep a summary plus the last 3 turns when history grows. */
export function compactChatHistory<T extends { role: 'user' | 'agent'; text: string; agentId?: string | undefined }>(
  messages: readonly T[],
  threshold = 12
): readonly T[] {
  if (messages.length <= threshold) return messages;
  const keep = 3;
  const older = messages.slice(0, messages.length - keep);
  const compactMarker = '### Tóm tắt ngữ cảnh trước đó';
  const summary = older
    .filter((message) => !message.text.startsWith(compactMarker))
    .map((message) => `${message.role === 'user' ? 'User' : 'Agent'}: ${message.text}`)
    .join('\n')
    .slice(0, 1200);
  const marker = {
    role: 'agent' as const,
    text: `### Tóm tắt ngữ cảnh trước đó\n${summary}`,
    agentId: undefined,
  } as T;
  return [marker, ...messages.slice(messages.length - keep)];
}

/** Stable row accessors, module-level so a memoised search bar sees a constant identity. */
export const gameChatRowText = (row: GameChatMessage): string => row.text;
export const gameChatRowId = (row: GameChatMessage): string | undefined => row.id;

/**
 * Which rows of the CURRENT channel match `query`, or `null` when there is no search.
 *
 * Only the channel on screen is searched (DESIGN-PHASE3 §3.2 option b): a match on another
 * channel could only be shown by switching channels under the user, which makes what they see
 * disagree with what they searched. The `null` vs empty-set distinction keeps "no search" from
 * tinting anything while still allowing "searched, found nothing".
 */
export function channelChatMatches(
  history: Record<string, GameChatMessage[]>,
  channel: string,
  query: string
): Set<string> | null {
  if (!query.trim()) return null;
  const ids = findMatchingIds(history[channel] ?? [], query, {
    getText: gameChatRowText,
    getId: gameChatRowId,
  });
  return new Set(ids);
}

/** The inline style a search hit puts on a chat row — or `undefined` when it is not a hit. */
export interface ChatRowMatchStyle {
  background?: string;
  boxShadow: string;
}

const MATCH_RING = 'inset 0 0 0 2px var(--accent, #4668d8)';
const MATCH_BAR = 'inset 3px 0 0 var(--accent, #4668d8)';

/**
 * Mark a row that matched the in-channel search.
 *
 * The USER row's fill is its identity — `.ai-office-game__chat-msg.user` owns `--accent-soft`, and
 * that is how "this message is mine" reads. Overwriting it (the old code set `--bg-elev` on every
 * hit) made the user's own rows stop looking like theirs, measured #e4ecff → #f7f8fa. So only an
 * AGENT row may take a background, and it is a tint over the row's own fill, never a slab: a plain
 * `--bg-elev` measured 1.06:1 against the log, i.e. invisible. The user row is marked by the
 * bar/ring alone.
 *
 * 28%/36%, not 10%/14%: at 14% the tint measured 1.30:1 (light) / 1.17:1 (dark) against the log —
 * close enough to the 1.06:1 slab to disappear. 28% gives 1.58:1 / 1.53:1, which the eye reads as
 * a different row while staying a tint; 36% for the active hit gives 1.78:1 / 1.80:1 so it visibly
 * outranks a plain hit. Not text, so AA's 4.5:1 does not apply; the 3px bar carries the signal.
 */
export function chatRowMatchStyle(
  role: GameChatMessage['role'],
  isMatch: boolean,
  isActiveMatch: boolean
): ChatRowMatchStyle | undefined {
  if (!isMatch && !isActiveMatch) return undefined;
  const ring = isActiveMatch ? MATCH_RING : MATCH_BAR;
  if (role !== 'agent') return { boxShadow: ring };
  return {
    boxShadow: ring,
    background: isActiveMatch
      ? 'color-mix(in srgb, var(--accent, #4668d8) 36%, var(--bg-elev, #fff))'
      : 'color-mix(in srgb, var(--accent, #4668d8) 28%, var(--bg-elev, #fff))',
  };
}

/**
 * P3-M1: what Escape should do while the chat modal is open.
 *
 * The search bar's own `stopPropagation` cannot stop this: the game listens on `document` in the
 * CAPTURE phase, which runs before the event ever reaches the input. So the decision has to be
 * made here, at the capture listener, from the focused element alone.
 *
 * - A live query swallows the first Escape so the INPUT's handler can clear it (second Escape
 *   closes: by then the value is empty, so this returns `close`).
 * - The NeedInput field keeps its old behaviour: blur, do not close.
 */
export type ChatEscapeAction = 'blur-need-input' | 'swallow' | 'close';

export function chatEscapeAction(
  active: { id?: string | null; tagName?: string | null; value?: unknown } | null | undefined
): ChatEscapeAction {
  if (!active) return 'close';
  if (typeof active.id === 'string' && active.id.startsWith('need-input-')) return 'blur-need-input';
  if (active.tagName === 'INPUT' && typeof active.value === 'string' && active.value !== '') return 'swallow';
  return 'close';
}

/** Switch chat channel without dropping the unsent draft or any history. */
export function switchChatChannel<T>(
  state: { draft: string; history: T; channel: string },
  channel: string
): { draft: string; history: T; channel: string } {
  return { ...state, channel };
}

/** Clear only the active channel's chat history — tasks/results live in a separate owner. */
export function clearChatHistoryOnly<T, S>(
  state: { history: Record<string, T[]>; session: S },
  channel: string
): { history: Record<string, T[]>; session: S } {
  return { history: { ...state.history, [channel]: [] }, session: state.session };
}

/** Split one engine reply into per-agent turns with real attribution (no extra LLM calls). */
export function attributeBroadcastReply(
  reply: string,
  recipients: readonly { id: string; name: string }[]
): Array<{ role: 'agent'; text: string; agentId: string }> {
  return recipients.map((agent) => ({ role: 'agent', text: `${reply} ${agent.name}.`, agentId: agent.id }));
}

/** Game session persists in a settings row so closing chat/modal never loses progress. */
export interface GameSessionState {
  localRuns: Array<{
    agentId: string; assignmentId: string; task: string; tools: string[];
    category: GameCategory; desk: number | null; teamId?: string | undefined;
  }>;
  followUps: Record<string, Array<{ id: string; task: string; batchId: string; teamId?: string | undefined }>>;
  finished: string[];
  results: Array<{ id: string; agent: string; tool: string; artifact: string }>;
}

export function encodeGameSession(state: GameSessionState): string {
  return JSON.stringify(state);
}

export function decodeGameSession(raw: string | null | undefined): GameSessionState | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as GameSessionState;
    if (!Array.isArray(parsed.localRuns) || !parsed.followUps || !Array.isArray(parsed.finished) || !Array.isArray(parsed.results)) return null;
    return parsed;
  } catch { return null; }
}

/** Sketch 024 A — assignment draft UI state. Never written as domain data. */
export const ASSIGNMENT_DRAFTS_KEY = 'ai-office-game-assignment-drafts-v1';
export const ASSIGNMENT_SOURCE_TYPES = ['cr', 'task', 'system', 'note', 'document', 'free'] as const;
export type AssignmentSourceType = (typeof ASSIGNMENT_SOURCE_TYPES)[number];

export interface AssignmentDraft {
  draftId: string;
  sourceType: AssignmentSourceType;
  sourceId?: string | undefined;
  title: string;
  body?: string | undefined;
}

export function decodeAssignmentDrafts(raw: string | null | undefined): AssignmentDraft[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((row): row is AssignmentDraft => {
      if (!row || typeof row !== 'object') return false;
      const draft = row as Partial<AssignmentDraft>;
      return typeof draft.draftId === 'string' && draft.draftId.length > 0
        && typeof draft.title === 'string' && draft.title.trim().length > 0
        && ASSIGNMENT_SOURCE_TYPES.includes(draft.sourceType as AssignmentSourceType)
        && (draft.sourceId === undefined || typeof draft.sourceId === 'string')
        && (draft.body === undefined || typeof draft.body === 'string');
    }).slice(0, 50).map((draft) => ({
      draftId: draft.draftId!,
      sourceType: draft.sourceType!,
      title: draft.title!.trim(),
      ...(draft.sourceId ? { sourceId: draft.sourceId.trim() } : {}),
      ...(draft.body ? { body: draft.body.trim() } : {}),
    }));
  } catch { return []; }
}

export function encodeAssignmentDrafts(drafts: readonly AssignmentDraft[]): string {
  return JSON.stringify(drafts.slice(0, 50));
}

/**
 * Source busy = an active ledger row anywhere in the team; stale = a non-free
 * sourceId with no live row. Both are checked BEFORE the target's busy badge.
 */
export function assignmentSourceState(
  draft: AssignmentDraft,
  active: ReadonlySet<string>,
  known: ReadonlySet<string>
): 'idle' | 'busy' | 'stale' {
  if (draft.sourceId && active.has(draft.sourceId)) return 'busy';
  if (draft.sourceType !== 'free' && draft.sourceId && !known.has(draft.sourceId)) return 'stale';
  return 'idle';
}

/** CEO/Leader may dispatch; an agent target only sends a mention back. */
export function assignmentTargetKind(
  targetId: string,
  leaderId: string | undefined
): 'leader' | 'agent' | 'external' {
  if (leaderId && targetId === leaderId) return 'leader';
  return 'agent';
}

export function assignmentCommand(
  draft: AssignmentDraft,
  target: { id: string; name: string; kind: 'leader' | 'agent' },
  rationale: string
): string {
  const source = `${draft.sourceType}${draft.sourceId ? ` ${draft.sourceId}` : ''}`;
  const body = draft.body ? ` Mô tả: ${draft.body}` : '';
  const task = `Tạo assignment ${draft.draftId} · nguồn ${source} · ${draft.title}.${body}`;
  const reason = `Rationale: ${rationale.trim()}`;
  if (target.kind === 'leader') {
    return `Ủy quyền cho Leader: hãy xét ${task} ${reason} Nêu rationale và chờ duyệt trước khi delegate_batch.`;
  }
  const mention = `@[${target.name}](agent:${target.id})`;
  return `${mention} ${task} ${reason} Đây là lệnh trực tiếp từ CEO; thực hiện trong phạm vi agent, không dispatch cho người khác.`;
}

/** UX vòng 2 — small pure helpers, event-driven (never called from rAF). */
export const ONBOARD_KEY = 'taskmate-ai-office-onboard-v1';
export type TimelineKind = 'assign' | 'done' | 'queue';
export interface TimelineEvent { id: string; kind: TimelineKind; at: number }
export interface ToastItem { id: string; kind: 'success' | 'queue' | 'error'; text: string; at: number }
export type Phase = 'assign' | 'track' | 'result' | 'all';

export function appendTimelineEvent(events: readonly TimelineEvent[], event: TimelineEvent): TimelineEvent[] {
  return [...events, event].slice(-6);
}

/** Ủy quyền luôn target đúng 1 leader; không random idle, không fallback agent thường. */
export function pickQuickAssignment(
  tasks: readonly { id: string }[],
  agents: readonly GameAgentView[],
  claimed: ReadonlySet<string>
): { taskId: string; agentId: string } | null {
  const task = tasks.find((row) => !claimed.has(row.id));
  const leader = agents.find((row) => row.isLead === true);
  return task && leader ? { taskId: task.id, agentId: leader.id } : null;
}

export function toastBatch(
  toasts: readonly ToastItem[],
  next: ToastItem,
  now: number
): ToastItem[] {
  return [...toasts, next].filter((toast) => now - toast.at < 3200).slice(-3);
}

export function phaseFromKey(code: string): Phase | null {
  if (code === 'Digit1') return 'assign';
  if (code === 'Digit2') return 'track';
  if (code === 'Digit3') return 'result';
  if (code === 'Digit4') return 'all';
  return null;
}

/** Pure navigation surface. Scene uses this so walking/roam/queue never crosses furniture. */
export interface ObstacleRect {
  kind: 'rect';
  minX: number; maxX: number; minZ: number; maxZ: number;
}
export interface ObstacleCircle {
  kind: 'circle';
  center: Position;
  radius: number;
}
export type Obstacle = ObstacleRect | ObstacleCircle;
export interface OccupiedAgent { pos: Position; radius: number }

const NAV_CLEARANCE = 0.32;
export const DESK_CENTERS: readonly Position[] = DESK_SLOTS;
/** R6F: 10 seats; index matches DESK_CENTERS. */
export const DESK_ROLES = [
  'leader', 'ba', 'architect', 'dev', 'qa', 'data', 'design', 'devops', 'research', 'support',
] as const;
export type DeskRole = typeof DESK_ROLES[number];
/**
 * V5 time-of-day phases. `night` wins outside 05:30–19:00, `dusk` at the edges.
 * Pure helper so tests and the scene share the same thresholds.
 */
export type TimePhase = 'day' | 'dusk' | 'night';
export const TIME_STOPS = [9, 18, 21] as const;
export function timePhase(hour: number): TimePhase {
  return hour >= 19 || hour < 5.5 ? 'night' : hour >= 17 || hour < 7 ? 'dusk' : 'day';
}
export function timeLabel(hour: number): string {
  const phase = timePhase(hour);
  return phase === 'night' ? 'Ban đêm' : phase === 'dusk' ? 'Hoàng hôn' : 'Ban ngày';
}
export function clockLabel(hour: number): string {
  const whole = Math.floor(hour);
  const minutes = Math.round((hour - whole) * 60);
  return `${String(whole).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}
/** V5 camera pan bounds, shared by middle-drag, Shift+Arrow, presets and focus. */
export const PAN_BOUNDS = { x: [-7.2, 7.2] as const, z: [-4.8, 4.8] as const };
export function clampPanTarget(x: number, z: number): Position {
  return [
    Math.max(PAN_BOUNDS.x[0], Math.min(PAN_BOUNDS.x[1], x)),
    Math.max(PAN_BOUNDS.z[0], Math.min(PAN_BOUNDS.z[1], z)),
  ];
}
const rect = (cx: number, cz: number, w: number, d: number): ObstacleRect => ({
  kind: 'rect', minX: cx - w / 2, maxX: cx + w / 2, minZ: cz - d / 2, maxZ: cz + d / 2,
});

export const OFFICE_OBSTACLES: readonly Obstacle[] = [
  // Slot 0 is the 3.35×1.45 director desk; slots 1-9 are 1.08×0.78 benches.
  rect(DESK_SLOTS[0]![0], DESK_SLOTS[0]![1], 3.35, 1.45),
  ...DESK_SLOTS.slice(1).map(([x, z]) => rect(x, z, 1.08, 0.78)),
  { kind: 'circle', center: [-5.1, 4.05], radius: 1.05 },
  rect(6.85, 1.15, 1.65, 0.72),
  rect(7.18, -2.35, 1.5, 0.55),
  { kind: 'circle', center: [7.15, -4.2], radius: 0.6 },
  rect(-7.15, 4.35, 0.62, 0.62),
  rect(-6.85, -3.9, 2.1, 0.48),
  // V4 object pass: sát tường/đồ thấp, không chắn lối đi giữa các bàn.
  rect(-3.1, 3.72, 1.2, 0.75), // bàn phụ góc họp (dời khỏi ghế khách)
  rect(-4.4, 4.75, 1.7, 0.8), // tủ thấp + 3 hộp lưu trữ
  rect(-2.2, 4.82, 0.8, 0.66), // vali có tay kéo/bánh xe
  { kind: 'circle', center: [7.35, 3.4], radius: 0.48 }, // chậu cây lớn
  rect(6.9, -1.0, 1.5, 0.62), // bể cá trên kệ: chặn route cắt qua kính
  // V5: thư viện thấp, vách QA, quầy cà phê — cùng cơ chế rim với V4.
  rect(-7.25, -2.75, 0.55, 0.55), // thư viện thấp sát tường, chừa lối đi x≈-6.6
  rect(1.65, 3.05, 1.2, 0.09), // vách ngăn sau bàn QA, chừa lối đi giữa phòng
  rect(-6.85, 1.9, 0.85, 0.5), // quầy cà phê nhỏ, chừa lối đi dọc tường z>=3
];

function blockedByRect(x: number, z: number, box: ObstacleRect, clearance: number): boolean {
  return x > box.minX - clearance && x < box.maxX + clearance
    && z > box.minZ - clearance && z < box.maxZ + clearance;
}

export function pointBlocked(
  point: Position,
  occupied: readonly OccupiedAgent[] = [],
  clearance = NAV_CLEARANCE
): boolean {
  const [x, z] = point;
  if (x < -7.6 || x > 7.6 || z < -5.2 || z > 5.2) return true;
  for (const obstacle of OFFICE_OBSTACLES) {
    if (obstacle.kind === 'rect') {
      if (blockedByRect(x, z, obstacle, clearance)) return true;
    } else if (Math.hypot(x - obstacle.center[0], z - obstacle.center[1]) < obstacle.radius + clearance) {
      return true;
    }
  }
  return occupied.some((agent) =>
    Math.hypot(x - agent.pos[0], z - agent.pos[1]) < agent.radius + clearance);
}

export function segmentBlocked(
  from: Position,
  to: Position,
  occupied: readonly OccupiedAgent[] = [],
  clearance = NAV_CLEARANCE
): boolean {
  const dist = Math.hypot(to[0] - from[0], to[1] - from[1]);
  const steps = Math.max(1, Math.ceil(dist / 0.08));
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    if (pointBlocked([from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t], occupied, clearance)) return true;
  }
  return false;
}

/** Like segmentBlocked but ignores the starting sample — used when `from` is inside clearance. */
function segmentBlockedSkippingStart(
  from: Position, to: Position, occupied: readonly OccupiedAgent[]
): boolean {
  const dist = Math.hypot(to[0] - from[0], to[1] - from[1]);
  const steps = Math.max(1, Math.ceil(dist / 0.08));
  for (let i = 1; i <= steps; i += 1) {
    const t = i / steps;
    if (pointBlocked([from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t], occupied)) return true;
  }
  return false;
}

/**
 * First leg from a point already inside static clearance: leaving the obstacle is
 * unavoidable, but the path must still clear every occupied agent.
 */
function startLegBlocked(
  from: Position, to: Position, occupied: readonly OccupiedAgent[]
): boolean {
  const dist = Math.hypot(to[0] - from[0], to[1] - from[1]);
  const steps = Math.max(1, Math.ceil(dist / 0.08));
  for (let i = 1; i <= steps; i += 1) {
    const t = i / steps;
    const x = from[0] + (to[0] - from[0]) * t;
    const z = from[1] + (to[1] - from[1]) * t;
    if (occupied.some((agent) => Math.hypot(x - agent.pos[0], z - agent.pos[1]) < agent.radius + NAV_CLEARANCE)) return true;
  }
  return false;
}

/** Visibility-graph route around static furniture and occupied agents. */
/** Static navigation graph is built once; only `from`/`to` and occupied agents are dynamic. */
const STATIC_NAV_NODES: readonly Position[] = (() => {
  const nodes: Position[] = [];
  const pushCorners = (x: number, z: number, radius = 0) => {
    const r = radius + NAV_CLEARANCE + 0.06;
    for (const dx of [-r, r]) for (const dz of [-r, r]) nodes.push([x + dx, z + dz]);
    for (let i = 0; i < 4; i += 1) {
      const angle = (i / 4) * Math.PI * 2 + Math.PI / 4;
      nodes.push([x + Math.cos(angle) * r, z + Math.sin(angle) * r]);
    }
  };
  for (const obstacle of OFFICE_OBSTACLES) {
    if (obstacle.kind === 'rect') {
      for (const x of [obstacle.minX, obstacle.maxX]) for (const z of [obstacle.minZ, obstacle.maxZ]) pushCorners(x, z);
    } else pushCorners(obstacle.center[0], obstacle.center[1], obstacle.radius);
  }
  // Coarse lattice (1.5 units) keeps corridors connected without 150-node cost.
  for (let x = -7; x <= 7; x += 1.5) for (let z = -4.5; z <= 4.5; z += 1.5) nodes.push([x, z]);
  const unique = new Map<string, Position>();
  for (const node of nodes) unique.set(`${node[0].toFixed(3)},${node[1].toFixed(3)}`, node);
  return [...unique.values()].filter((node) => !pointBlocked(node));
})();

/** Free point closest to a blocked destination that is still reachable from `from`. */
export function safeDestination(
  from: Position,
  to: Position,
  occupied: readonly OccupiedAgent[] = []
): Position {
  if (!pointBlocked(to, occupied)) return to;
  // Scan backwards from the target: first free point is nearest to the destination.
  for (let step = 1; step >= 0; step -= 0.02) {
    const candidate: Position = [from[0] + (to[0] - from[0]) * step, from[1] + (to[1] - from[1]) * step];
    if (step < 1 && !pointBlocked(candidate, occupied)
      && !segmentBlockedSkippingStart(from, candidate, occupied)) return candidate;
  }
  // Line scan blocked: use the closest free lattice node reachable from `from`.
  const near = STATIC_NAV_NODES
    .filter((node) => !pointBlocked(node, occupied) && (
      pointBlocked(from, occupied) || !segmentBlocked(from, node, occupied)))
    .sort((a, b) => Math.hypot(a[0] - to[0], a[1] - to[1]) - Math.hypot(b[0] - to[0], b[1] - to[1]));
  return near[0] ?? to;
}

function navEdge(a: Position, b: Position, occupied: readonly OccupiedAgent[]): number {
  return segmentBlocked(a, b, occupied) ? Infinity : Math.hypot(b[0] - a[0], b[1] - a[1]);
}

/** Squared distance from an agent centre to a segment — mid-segment occupancy matters. */
function agentTouchesSegment(agent: OccupiedAgent, a: Position, b: Position): boolean {
  const dx = b[0] - a[0], dz = b[1] - a[1];
  const lenSq = dx * dx + dz * dz;
  const t = lenSq > 0 ? Math.max(0, Math.min(1, ((agent.pos[0] - a[0]) * dx + (agent.pos[1] - a[1]) * dz) / lenSq)) : 0;
  const px = a[0] + dx * t - agent.pos[0], pz = a[1] + dz * t - agent.pos[1];
  const reach = agent.radius + NAV_CLEARANCE + 0.08;
  return px * px + pz * pz <= reach * reach;
}

/** Cached static cost unless an occupied agent can affect the segment anywhere. */
function cachedNavEdge(a: Position, b: Position, ai: number, bi: number, occupied: readonly OccupiedAgent[]): number {
  if (occupied.some((agent) => agentTouchesSegment(agent, a, b))) return navEdge(a, b, occupied);
  return STATIC_NAV_EDGES[ai]?.[bi] ?? Infinity;
}

/** Stats for perf guard — static graph stays small and cached. */
export function navGraphStats(): { nodes: number; cachedEdges: number } {
  return { nodes: STATIC_NAV_NODES.length, cachedEdges: STATIC_NAV_EDGES.length * (STATIC_NAV_EDGES[0]?.length ?? 0) };
}

/** Precomputed static-to-static costs; occupancy only invalidates edges touching an agent. */
const STATIC_NAV_EDGES: readonly (readonly number[])[] = STATIC_NAV_NODES.map((a) =>
  STATIC_NAV_NODES.map((b) => navEdge(a, b, [])));

export function findRoute(
  from: Position,
  to: Position,
  occupied: readonly OccupiedAgent[] = []
): Position[] {
  const goal = safeDestination(from, to, occupied);
  if (!segmentBlocked(from, goal, occupied)) return [from, goal];
  // From inside a clearance zone: step out to a free neighbour first, then route normally.
  if (pointBlocked(from) && !pointBlocked(goal, occupied)) {
    for (let i = 0; i < 8; i += 1) {
      const angle = (i / 8) * Math.PI * 2;
      const neighbour: Position = [from[0] + Math.cos(angle) * 1.2, from[1] + Math.sin(angle) * 1.2];
      if (pointBlocked(neighbour, occupied) || startLegBlocked(from, neighbour, occupied)) continue;
      const sub = findRoute(neighbour, goal, occupied);
      if (sub.length > 1 && !segmentBlocked(sub[0]!, sub[1]!, occupied)) return [from, ...sub];
    }
  }
  const intermediates = STATIC_NAV_NODES;
  // Keep from/to even when `from` sits inside a clearance zone.
  const fromInStaticClearance = pointBlocked(from, []);
  const firstLeg = (next: Position) => fromInStaticClearance
    ? startLegBlocked(from, next, occupied)
    : segmentBlockedSkippingStart(from, next, occupied);
  const usable: Position[] = [from, ...intermediates, goal];
  const last = usable.length - 1;
  const adj: number[][] = usable.map((node, index) => usable.map((other, next) => {
    if (index === next) return Infinity;
    if (index === 0) return firstLeg(other)
      ? Infinity : Math.hypot(other[0] - node[0], other[1] - node[1]);
    if (index !== last && next !== last) {
      return cachedNavEdge(node, other, index - 1, next - 1, occupied);
    }
    return navEdge(node, other, occupied);
  }));
  const goalIdx = usable.length - 1;
  const dist = usable.map(() => Infinity);
  const prev = usable.map(() => -1);
  const visited = usable.map(() => false);
  dist[0] = 0;
  for (;;) {
    let best = -1;
    for (let i = 0; i < usable.length; i += 1) {
      if (!visited[i] && (best < 0 || (dist[i] ?? Infinity) < (dist[best] ?? Infinity))) best = i;
    }
    if (best < 0 || !Number.isFinite(dist[best])) break;
    if (best === goalIdx) break;
    visited[best] = true;
    for (let i = 0; i < usable.length; i += 1) {
      const cost = adj[best]?.[i] ?? Infinity;
      if (cost + (dist[best] ?? Infinity) < (dist[i] ?? Infinity)) {
        dist[i] = cost + (dist[best] ?? Infinity);
        prev[i] = best;
      }
    }
  }
  if (!Number.isFinite(dist[goalIdx])) {
    // Last-resort corridor: hop through a free lattice node near the goal.
    const bridge = intermediates.find((node) =>
      !pointBlocked(node, occupied)
      && !segmentBlockedSkippingStart(from, node, occupied)
      && !segmentBlocked(node, goal, occupied));
    return bridge ? [from, bridge, goal] : [from, goal];
  }
  const route: Position[] = [];
  for (let at = goalIdx; at >= 0; at = prev[at] ?? -1) {
    const node = usable[at];
    if (node) route.unshift(node);
  }
  return route;
}

/** Advance exactly one waypoint per tick; returns new position/index. No stalls, no teleport. */
export function advanceAlongPath(
  from: Position,
  path: readonly Position[],
  index: number
): { pos: Position; index: number; done: boolean } {
  if (path.length === 0 || index >= path.length) return { pos: from, index, done: true };
  let at = index;
  while (at < path.length && Math.hypot(path[at]![0] - from[0], path[at]![1] - from[1]) < 0.12) at += 1;
  if (at >= path.length) return { pos: from, index: at, done: true };
  return { pos: walkStep(from, path[at]!), index: at, done: false };
}

/** Idle roam zones with purpose (office landmarks), clamped inside the room. */
/** V4: thêm góc đọc/bàn phụ, tất cả tránh bàn/ghế/máy in/bể cá/object mới. */
export const IDLE_ZONES: readonly Position[] = [
  [-3.4, 2.65], // beside round meeting table, clear of V4 side table
  [-5.3, -3.9], // bookshelf aisle
  [5.9, -3.3], // plant corner
  [-6.0, 2.7], // water cooler aisle
  [5.4, 1.15], // printer aisle
  [-4.6, 2.6], // window
  [-1.3, 2.5], // QA aisle, giữa bàn QA và vách ngăn V5
  [-1.7, 3.35], // reading corner, beside side table
  [5.6, 2.9], // plant/fish corner, clear of chair
];

/** Time-varying purposeful zone target; never returns a blocked spot. */
export function idleZoneTarget(phase: number, time: number): Position {
  const index = Math.floor(time * 0.23 + phase * 2) % IDLE_ZONES.length;
  const zone = IDLE_ZONES[index] ?? IDLE_ZONES[0]!;
  const spot: Position = [zone[0] + Math.sin(phase + time * 0.17) * 0.6, zone[1] + Math.cos(phase + time * 0.13) * 0.5];
  return pointBlocked(spot) ? zone : spot;
}

/** One clamped movement step; never teleports past MAXSTEP. */
export function walkStep(from: Position, to: Position): Position {
  const dx = to[0] - from[0], dz = to[1] - from[1];
  const dist = Math.hypot(dx, dz);
  if (dist <= 0.07) return [to[0], to[1]];
  const step = Math.min(dist, 0.016);
  return [from[0] + dx / dist * step, from[1] + dz / dist * step];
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

export interface GameResult {
  id: string;
  agent: string;
  tool: string;
  artifact: string;
}

/** Result history append used by the finish handler; caps at 20 most recent. */
export function recordFinishedResult(
  results: readonly GameResult[],
  taskId: string,
  agentId: string,
  tool: string
): GameResult[] {
  return [{
    id: taskId,
    agent: agentId,
    tool,
    artifact: `${taskId.toLowerCase().replace(/[^a-z0-9-]/g, '-')}-result.md`,
  }, ...results].slice(0, 20);
}

/** Focused source assertions — finishing a task must never hijack the visible tab. */
export function sourceKeepsPhaseOnFinish(source: string): boolean {
  const finish = source.slice(source.indexOf('finishRef.current ='), source.indexOf('const membershipsRef'));
  return !/setPhase\(/.test(finish)
    && /dispatchAgentNotice\(/.test(finish)
    && /toastRef\.current\('success'/.test(finish)
    && /recordFinishedResult\(/.test(finish);
}

/**
 * P3-LOW-3: `clearTranscript` swaps `gameThreadId` without touching `chatChannel`, so a search
 * reset keyed on the channel alone survived into the new thread and tinted rows that no longer
 * belong to the query. The effect must depend on the thread as well.
 */
export function sourceResetsSearchOnThreadChange(source: string): boolean {
  const start = source.indexOf('setChatSearchMatchId(null)');
  if (start < 0) return false;
  const deps = source.slice(start, source.indexOf('}, [', start));
  const depList = source.slice(source.indexOf('}, [', start), source.indexOf(']', source.indexOf('}, [', start)) + 1);
  return /setChatSearchQuery\(''\)/.test(deps) && /gameThreadId/.test(depList);
}
