import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { db as defaultDb, type TaskPlannerDatabase } from '../../db';
import { listEmployees, listLeads } from '../../db/repositories/aiOfficeRepo';
import { useThemeMode } from '../../hooks/useThemeMode';
import type { AiTeamAssignment, AiTeamBatch, AiTeamMember } from '../../types/aiOffice';
import { MarkdownContentRenderer } from './ChatMessageBubble';
import {
  clearGameTurnContext,
  gameChatKey,
  parseGameOutcome,
  prepareGameChatTurn,
  type GameTurnContext,
} from './aiOfficeGameChat';
import { createOrGetThread, getMessagesByThreadId, getThreadByScope } from '../../db/repositories/chatRepo';
import { getNineRouterConfig } from '../../services/ai/nineRouterTokenService';
import {
  EMPTY_UI_SIGNAL,
  acquireSharedRegistry,
  isTurnAbortedError,
  type ConversationUiSignal,
} from './runtime/conversationRuntimeRegistry';
import { APPROVAL_CONFLICT_COPY, isApprovalAlreadyPending } from './runtime/approvalConflict';
import { GAME_MODAL_VIEW_ID, useGameModalViewAlias } from './runtime/gameModalViewAlias';
import type { TeamRunSnapshot } from '../../services/ai/office/teamRunCoordinator';
import { Alert, Badge, Button, Tooltip } from '../ui';
import { useGameChatUnread } from './useGameChatUnread';
import { TranscriptSearchBar } from './TranscriptSearchBar';
import { channelChatMatches, chatEscapeAction, chatRowMatchStyle, gameChatRowId, gameChatRowText } from './aiOfficeGameModel';
import {
  DEFAULT_NOTIFICATION_SETTINGS,
  NOTIFICATION_SETTINGS_KEY,
  type NotificationSettings,
} from '../../types/notifications';
import { dispatchAgentNotice, needsInputTransitions, type AgentNoticeSettings } from './aiOfficeGameNotifications';
import {
  clearGameChatThread,
  gameFlowContext,
  gameLeaderSkills,
  sendCeoCommand,
} from './aiOfficeGameFlow';
import { can } from '../../types/teamChat';
import { clearNeedInputQuestion } from '../../db/repositories/aiTeamRunRepo';
import { peekRun } from '../../services/ai/office/teamRunManager';
import { useLayoutStore } from '../../workbench/store/layoutStore';
import {
  ASSIGNMENT_DRAFTS_KEY,
  ASSIGNMENT_SOURCE_TYPES,
  advanceAlongPath,
  appendTimelineEvent,
  assignmentCommand,
  assignmentSourceState,
  decodeAssignmentDrafts,
  decodeGameSession,
  deriveGameView,
  dedupeStickySlots,
  deskForAgent,
  encodeAssignmentDrafts,
  encodeGameSession,
  effectiveActive,
  extractTools,
  findRoute,
  idleZoneTarget,
  inferCategory,
  isBusy,
  assignSeats,
  clampPanTarget,
  DESK_ROLES,
  DESK_SLOTS,
  deskIndexForSeat,
  DIRECTOR_SEAT_Z,
  MAX_EMPLOYEES,
  phaseFromKey,
  pointBlocked,
  recordFinishedResult,
  resolveState,
  TASK_SEAT_Z,
  toastBatch,
  walkStep,
  switchChatChannel,
  clockLabel,
  projectGameChatHistory,
  timeLabel,
  timePhase,
  TIME_STOPS,
  type AgentState,
  type AssignmentDraft,
  type AssignmentSourceType,
  type TimelineEvent,
  type ToastItem,
  type GameAgentActive,
  type GameAgentView,
  type GameChatMessage,
  type GameView,
  type Position,
  type Seat,
} from './aiOfficeGameModel';
import './aiOfficeGame.css';

const DETAIL_BLOCK_BY_KEY = ['running', 'results', 'all', 'history'] as const;
const CEO_PALETTE_COMMANDS = [
  { id: 'delegate', label: 'Giao việc cho Leader', hint: 'Ủy quyền · rationale + duyệt' },
  { id: 'brainstorm', label: 'Brainstorm', hint: 'Leader mời agent thảo luận' },
  { id: 'ask-leader', label: 'Hỏi Leader', hint: 'Xin status/tiến độ' },
  { id: 'reply-agent', label: 'Trả lời agent', hint: 'NeedInput / follow-up' },
] as const;

const IDLE_LINES = [
  'uống cà phê ☕', 'giãn cơ', 'đi loanh quanh', 'đọc tài liệu',
  'tán gẫu decor', 'nghe nhạc 🎧', 'xếp sticky note', 'tưới cây 🌱',
];
const CATEGORY_ACTION = {
  code: ['typing', 'write', 'typing'],
  review: ['review', 'read', 'review'],
  doc: ['write', 'typing', 'read'],
  meeting: ['talk', 'read', 'wave'],
} as const;
const GAME_SESSION_KEY = 'ai-office-game-session-v1';
/** View preference only: persisted ID→slot map, never a domain/assignment field. */
const GAME_SEAT_SLOTS_KEY = 'ai-office-game-seat-slots-v1';
const DEFAULT_AGENT_NOTICE_SETTINGS: AgentNoticeSettings = {
  enabled: false,
  agentEventsEnabled: DEFAULT_NOTIFICATION_SETTINGS.enabledCategories.agentEvents ?? true,
  requireInteraction: DEFAULT_NOTIFICATION_SETTINGS.requireInteractionEnabled,
};
const SIT_DURATION = 0.7;
const STAND_DURATION = 1.4;
// Half-height of CapsuleGeometry(0.3, 0.5) used for every agent torso.
const TORSO_HALF = 0.55;
const MAXSTEP = 0.016;
const ACTION_LINE: Record<string, string> = {
  typing: 'gõ máy tính', review: 'đọc tài liệu review', write: 'viết tài liệu',
  walk: 'đi tới bàn task', carry: 'mang tài liệu tới bàn', wave: 'vẫy tay chào',
  talk: 'đang họp', read: 'đọc tài liệu', rest: 'uống cà phê ☕',
  stretch: 'đứng dậy giãn cơ', roam: 'đi loanh quanh', chat: 'tán gẫu decor',
  sit: 'ngồi vào ghế', stand: 'đứng dậy khỏi ghế', window: 'ngó cửa sổ',
};
const IDLE_SPOTS: readonly Position[] = [
  [-4.6, 2.6], [-3.1, 3.2], [5.4, 2.6], [3.1, 3.3], [0.4, 3.1], [-1.8, 2.8],
];
const CAMERA_PRESETS = {
  reset: { pos: [10, 8, 13] as const, target: [0, 1, 0] as const },
  left: { pos: [-11, 7, 12] as const, target: [0, 1, 0] as const },
  right: { pos: [11, 7, 7] as const, target: [0, 1, 0] as const },
  zoom: { pos: [6, 5.3, 8.5] as const, target: [0.8, 1, 0] as const },
  // R6F: board-focused KPI view and top-down overview, both absolute (outside pan bounds).
  kpi: { pos: [-5.6, 3.8, 0.1] as const, target: [-5.6, 2.7, -4.42] as const },
  top: { pos: [0, 15.5, 0.01] as const, target: [0, 0, 0] as const },
} as const;
const ABSOLUTE_CAMERA_MODES = new Set<CameraMode>(['kpi', 'top']);
type CameraMode = keyof typeof CAMERA_PRESETS;

interface LocalRun {
  agentId: string;
  assignmentId: string;
  task: string;
  tools: string[];
  category: GameAgentActive['category'];
  desk: number | null;
  teamId?: string | undefined;
}

interface TaskOption {
  id: string;
  task: string;
  batchId: string;
  teamId?: string | undefined;
}

interface AgentRuntime {
  id: string;
  name: string;
  role: string;
  color: string;
  initials: string;
  isLead: boolean;
  teamId?: string | undefined;
  root: THREE.Group;
  torso: THREE.Mesh;
  head: THREE.Mesh;
  armL: THREE.Group;
  armR: THREE.Group;
  legL: THREE.Group;
  legR: THREE.Group;
  papers: THREE.Group;
  keyboard: THREE.Mesh;
  mug: THREE.Mesh;
  eyes: THREE.Mesh[];
  brows: THREE.Mesh[];
  mouth: THREE.Mesh;
  mouthOpen: THREE.Mesh;
  blinkUntil: number;
  badge: HTMLDivElement;
  badgeInitial: HTMLElement;
  badgeLabel: HTMLElement;
  bubble: HTMLDivElement;
  active?: GameAgentActive | undefined;
  followUps: string[];
  state: AgentState;
  progress: number;
  target: Position;
  path?: Position[] | undefined;
  pathIndex: number;
  sitPhase: number;
  sitUntil: number;
  sitFrom?: Position | undefined;
  standFrom?: Position | undefined;
  standTo?: Position | undefined;
  standPath?: Position[] | undefined;
  standUntil: number;
  act: string;
  actUntil: number;
  phase: number;
  idleLine: string;
  roamTarget?: Position | undefined;
  roamPath?: Position[] | undefined;
  roamIndex: number;
  tagKey: string;
  fx: HTMLDivElement;
  fxUntil: number;
  lastFxState: AgentState | null;
}

interface AgentPose {
  id: string;
  state: AgentState;
  act: string;
  pos: number[];
  seat: number[];
  deskIndex: number;
  facing: number;
  fwd: number[];
  toDesk: number[];
  sitPhase: number;
  torsoY: number;
  /** Box3(torso).min.y measured from the real mesh, not from the pose formula. */
  torsoBottomY: number;
  seatTopY: number;
  headY: number;
  armX: number[];
  legX: number[];
  keyboard: boolean;
  papers: boolean;
  tool: string | null;
}

type SeatMap = Record<string, Seat>;

interface SceneApi {
  syncAgents: (agents: GameAgentView[], runs: LocalRun[], finished: Set<string>, seats: SeatMap) => void;
  setDark: (dark: boolean) => void;
  setCamera: (mode: CameraMode) => void;
  setHour: (hour: number) => void;
  focusAgent: (id: string) => void;
  metrics: () => { fps: number; frames: number; cameraSteps: number; agents: number; states: string[]; tasks: Array<{ id: string; agent: string; state: AgentState; progress: number }> };
  cameraState: () => number[];
  positions: () => Array<{ id: string; x: number; z: number; state: AgentState }>;
  agentPose: (id: string) => AgentPose | null;
  emitFx: (agentId: string, glyph: string, duration?: number) => void;
  dispose: () => void;
}

interface DataSnapshot {
  employees: Awaited<ReturnType<typeof listEmployees>>;
  leads: Awaited<ReturnType<typeof listLeads>>;
  assignments: AiTeamAssignment[];
  batches: AiTeamBatch[];
  memberships: AiTeamMember[];
  changeRequests: Array<{ id: string; code: string; name: string }>;
  tasks: Array<{ id: string; title: string }>;
  systems: Array<{ id: string; code: string; name: string }>;
  notes: Array<{ id: string; title?: string | undefined }>;
  documents: Array<{ documentId: string }>;
  stickySlots: Readonly<Record<string, number>>;
}

const EMPTY_DATA: DataSnapshot = {
  employees: [], leads: [], assignments: [], batches: [], memberships: [],
  changeRequests: [], tasks: [], systems: [], notes: [], documents: [], stickySlots: {},
};
const EMPTY_VIEW: GameView = { agents: [], taskCount: 0, doneCount: 0 };

type IdleWindow = Window & {
  requestIdleCallback?: (callback: () => void) => number;
  cancelIdleCallback?: (handle: number) => void;
};

function typingInForm(el: EventTarget | null): boolean {
  const node = el as HTMLElement | null;
  return !!node && (node.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(node.tagName ?? ''));
}

function damp(current: number, target: number, k: number): number {
  return current + (target - current) * k;
}

/** Additive yaw damping with ±π wrap — no long-way spin at the seam. */
function dampAngle(current: number, target: number, k: number): number {
  let delta = target - current;
  while (delta > Math.PI) delta -= Math.PI * 2;
  while (delta < -Math.PI) delta += Math.PI * 2;
  return current + delta * k;
}

function easeInOut(p: number): number {
  const n = Math.max(0, Math.min(1, p));
  return n * n * (3 - 2 * n);
}

export interface AIOfficeGameProps {
  db?: TaskPlannerDatabase | undefined;
}

export function AIOfficeGame({ db = defaultDb }: AIOfficeGameProps) {
  const { mode } = useThemeMode();
  const [detailAgentId, setDetailAgentId] = useState<string | null>(null);
  const rowRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const detailHeadingRef = useRef<HTMLHeadingElement>(null);
  const detailBlockRefs = useRef<Record<string, HTMLElement | null>>({});
  const pendingRowFocusRef = useRef<string | null>(null);
  const closeDetail = useCallback(() => {
    pendingRowFocusRef.current = detailAgentId;
    setDetailAgentId(null);
  }, [detailAgentId]);
  const [view, setView] = useState<GameView>(EMPTY_VIEW);
  const detailAgent = detailAgentId === null ? null : view.agents.find((agent) => agent.id === detailAgentId) ?? null;
  const detailAgentPresent = detailAgent !== null;
  useEffect(() => {
    if (!detailAgentId) {
      const id = pendingRowFocusRef.current;
      pendingRowFocusRef.current = null;
      if (id) rowRefs.current[id]?.focus();
      return;
    }
    if (!detailAgentPresent) { setDetailAgentId(null); return; }
    detailHeadingRef.current?.focus();
  }, [detailAgentId, detailAgentPresent]);
  const [localRuns, setLocalRuns] = useState<LocalRun[]>([]);
  const [followUps, setFollowUps] = useState<Record<string, TaskOption[]>>({});
  const followUpsRef = useRef(followUps);
  followUpsRef.current = followUps;
  const [finished, setFinished] = useState<Set<string>>(() => new Set());
  const [results, setResults] = useState<Array<{ id: string; agent: string; tool: string; artifact: string }>>([]);
  const [status, setStatus] = useState<{ text: string; blocked: boolean }>({ text: '', blocked: false });
  const [ceoPaletteOpen, setCeoPaletteOpen] = useState(false);
  const [kpiCameraActive, setKpiCameraActive] = useState(false);
  const [hoverAgentId, setHoverAgentId] = useState<string | null>(null);
  const [timeline, setTimeline] = useState<TimelineEvent[]>([]);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [chatOpen, setChatOpen] = useState(false);
  const chatModalRef = useRef<HTMLDivElement>(null);
  const chatComposerRef = useRef<HTMLTextAreaElement>(null);
  const chatOpenerRef = useRef<HTMLElement | null>(null);
  const closeChatModalRef = useRef<() => void>(() => undefined);
  const [chatChannel, setChatChannel] = useState<string>('broadcast');
  const [chatHistory, setChatHistory] = useState<Record<string, GameChatMessage[]>>({});
  const chatLogRef = useRef<HTMLDivElement>(null);
  // Q1b: search inside the channel being shown. Never crosses channels — a result that moved the
  // viewport to another channel would desynchronise what the user sees from what they searched.
  const [chatSearchQuery, setChatSearchQuery] = useState('');
  const [chatSearchMatchId, setChatSearchMatchId] = useState<string | null>(null);
  // Only the current channel is searched; `null` means "no search", so no row is tinted.
  const chatSearchMatches = useMemo(
    () => channelChatMatches(chatHistory, chatChannel, chatSearchQuery),
    [chatHistory, chatChannel, chatSearchQuery]
  );
  const [chatDraft, setChatDraft] = useState('');
  const [chatError, setChatError] = useState('');
  const [conflictNotice, setConflictNotice] = useState(false);
  // Durable game thread for the active team. The conversation key is derived from it, so a
  // clear (which deletes the thread) yields a fresh key on the next open.
  const [gameThreadId, setGameThreadId] = useState<string | null>(null);
  // One shared registry per db; the game only attaches a view alias to its conversation.
  const registry = useMemo(() => acquireSharedRegistry(db), [db]);
  // Badge đếm tin agent trên kênh `broadcast` (các kênh directed là bản sao lọc) và ghi vị trí
  // đã đọc khi modal mở + log ở đáy. Xem `useGameChatUnread`.
  const { unread: chatUnread, onLogScroll: onChatLogScroll } = useGameChatUnread({
    db,
    threadId: gameThreadId,
    chatOpen,
    logRef: chatLogRef,
    rows: chatHistory.broadcast ?? [],
  });

  // A match belongs to the channel that produced it; switching channels must not leave a stale
  // target behind (its row may not even exist there). The query clears too: the bar unmounts on
  // an empty channel, so leaving the query set would tint rows with no box on screen showing it.
  // `gameThreadId` is in here for `clearTranscript`: it swaps the thread WITHOUT changing the
  // channel, so a channel-only dep left the old query tinting rows of the new thread.
  useEffect(() => {
    setChatSearchMatchId(null);
    setChatSearchQuery('');
  }, [chatChannel, gameThreadId]);

  // A search jump is a one-shot viewport action: it does not touch `followingRef`-style state,
  // because the game log has none — it simply moves the log to the active match.
  useEffect(() => {
    if (!chatSearchMatchId) return;
    const row = chatLogRef.current?.querySelector<HTMLElement>(
      `[data-chat-message-id="${CSS.escape(chatSearchMatchId)}"]`
    );
    row?.scrollIntoView({ block: 'center', behavior: 'auto' });
  }, [chatSearchMatchId, chatChannel]);
  // Per-submit host controller (L3): the adapter's P3 compaction receives this signal, so Stop
  // can abort a compaction LLM call instead of waiting out its 10s bound.
  const gameAbortRef = useRef<AbortController | null>(null);
  const hostSignal = (): AbortSignal => {
    if (!gameAbortRef.current || gameAbortRef.current.signal.aborted) {
      gameAbortRef.current = new AbortController();
    }
    return gameAbortRef.current.signal;
  };
  // The adapter resolves the model through this callback, so the game uses the SAME value the
  // engine writes on the request (`config.defaultModel`).
  const gameModelRef = useRef('');
  const resolveGameModel = () => gameModelRef.current;
  const loadGameModel = useCallback(async () => {
    const config = await getNineRouterConfig(db).catch(() => null);
    if (config?.defaultModel) gameModelRef.current = config.defaultModel;
  }, [db]);
  // R2-M1: the modal is ~2800 lines plus a Three.js scene, so it subscribes to the layout
  // signal (status/phase/queue/tool steps), never to per-token streaming text.
  const gameKey = gameThreadId ? gameChatKey(gameThreadId) : null;
  // M2: no thread yet ⇒ never subscribe to a key that does not exist. The fallbacks keep
  // `useSyncExternalStore` stable while the thread is being created.
  const viewState: ConversationUiSignal = useSyncExternalStore(
    useCallback(
      (cb) => (gameKey ? registry.subscribeUiSignal(gameKey, GAME_MODAL_VIEW_ID, cb) : () => {}),
      [registry, gameKey]
    ),
    () => (gameKey ? registry.getUiSignal(gameKey) : undefined) ?? EMPTY_UI_SIGNAL,
    () => EMPTY_UI_SIGNAL
  );
  // Subscribing ADDS the alias and its teardown never removes it; release on close/unmount.
  useGameModalViewAlias(registry, gameKey, chatOpen);

  // H2: the modal must show what the turn is doing (drawer parity). Status/tool come from the
  // shared view state, so closing and reopening the modal paints the same live line.
  const liveToolName =
    viewState.status === 'tool' ? viewState.toolEvents.at(-1)?.name ?? 'tool' : null;
  const chatLiveLabel =
    viewState.status === 'idle' || viewState.pendingApproval
      ? null
      : [
          liveToolName ? `Đang gọi tool: ${liveToolName}` : null,
          viewState.status === 'streaming' ? 'Đang trả lời…' : null,
          viewState.status === 'preparing' ? 'Đang chuẩn bị lượt…' : null,
          viewState.status === 'synthesizing' ? 'Đang tổng hợp…' : null,
          viewState.status === 'error' ? 'Lượt lỗi — xem thông báo bên dưới.' : null,
          viewState.queuedCount > 0 ? `${viewState.queuedCount} lượt đang chờ` : null,
        ]
          .filter((part): part is string => part !== null)
          .join(' · ') || null;
  const [, setUiTick] = useState(0);
  const [envHour, setEnvHour] = useState(() => new Date().getHours());
  const [manualHour, setManualHour] = useState<number | null>(null);
  const [positions, setPositions] = useState<ReturnType<NonNullable<Window['__aiOfficeGame']>['positions']>>([]);
  const [flowContext, setFlowContext] = useState<{ teamId: string; leaderId: string | undefined; hasCoordinator: boolean }>({ teamId: '', leaderId: undefined, hasCoordinator: false });
  const [leaderSkills, setLeaderSkills] = useState<Record<string, string>>({});
  const [delegating, setDelegating] = useState(false);
  const [needInputReply, setNeedInputReply] = useState<Record<string, string>>({});
  const [needInputSending, setNeedInputSending] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [assignmentDrafts, setAssignmentDrafts] = useState<AssignmentDraft[]>([]);
  const [assignmentFormOpen, setAssignmentFormOpen] = useState(false);
  const [assignmentSourceType, setAssignmentSourceType] = useState<AssignmentSourceType>('cr');
  const [assignmentSourceId, setAssignmentSourceId] = useState('');
  const [assignmentTitle, setAssignmentTitle] = useState('');
  const [assignmentBody, setAssignmentBody] = useState('');
  const [selectedDraftId, setSelectedDraftId] = useState<string | null>(null);
  const [assignmentTargetId, setAssignmentTargetId] = useState<string | null>(null);
  const [assignmentConfirmOpen, setAssignmentConfirmOpen] = useState(false);
  const [assignmentRationale, setAssignmentRationale] = useState('');
  const [assignmentSending, setAssignmentSending] = useState(false);
  const assignmentSendingRef = useRef(false);
  const needInputSendingRef = useRef(false);
  const assignmentDraftsHydratedRef = useRef(false);
  const assignmentRationaleRef = useRef<HTMLTextAreaElement>(null);

  // Async, read-only boundary. useLiveQuery never runs on the render path.
  const data = useLiveQuery<DataSnapshot>(
    async () => {
      const [employees, leads, assignments, batches, memberships, changeRequests, tasks, systems, notes, documents, seatSlotRow] = await Promise.all([
        listEmployees(db),
        listLeads(db),
        db.aiTeamAssignments.toArray(),
        db.aiTeamBatches.toArray(),
        db.aiTeamMembers.toArray(),
        db.changeRequests.toArray(),
        db.tasks.toArray(),
        db.systems.toArray(),
        db.notes.toArray(),
        db.publishedDocuments.toArray(),
        db.settings.get(GAME_SEAT_SLOTS_KEY),
      ]);
      const rawSlots = seatSlotRow?.value;
      const stickySlots: Record<string, number> = {};
      if (rawSlots && typeof rawSlots === 'object' && !Array.isArray(rawSlots)) {
        for (const [id, slot] of Object.entries(rawSlots as Record<string, unknown>)) {
          if (typeof slot === 'number' && Number.isInteger(slot) && slot >= 0 && slot <= MAX_EMPLOYEES) {
            stickySlots[id] = slot;
          }
        }
      }
      return {
        employees, leads, assignments, batches, memberships,
        changeRequests: changeRequests.map((row) => ({ id: row.id, code: row.code, name: row.name })),
        tasks: tasks.map((row) => ({ id: row.id, title: row.name })),
        systems: systems.map((row) => ({ id: row.id, code: row.code, name: row.name })),
        notes: notes.map((row) => ({ id: row.id, title: row.title })),
        documents: documents.map((row) => ({ documentId: row.documentId })),
        stickySlots,
      };
    },
    [db]
  ) ?? EMPTY_DATA;

  // Tool regex + roster sort + ledger scan happen off the frame loop, in an
  // idle callback (async fallback). The WebGL tick stays animation-only.
  useEffect(() => {
    let cancelled = false;
    const compute = () => {
      if (cancelled) return;
      setView(deriveGameView({
        roster: { employees: data.employees, leads: data.leads },
        assignments: data.assignments,
        batches: data.batches,
        now: Date.now(),
        stickySlots: data.stickySlots,
      }));
    };
    const idleWindow = window as IdleWindow;
    if (idleWindow.requestIdleCallback) {
      const handle = idleWindow.requestIdleCallback(compute);
      return () => { cancelled = true; idleWindow.cancelIdleCallback?.(handle); };
    }
    const timer = window.setTimeout(compute, 0);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [data]);

  // Real team/leader context for CEO commands — read-only, off the frame loop.
  useEffect(() => {
    let cancelled = false;
    void Promise.all([gameFlowContext(db), gameLeaderSkills(db)]).then(([context, skills]) => {
      if (cancelled) return;
      setFlowContext(context);
      setLeaderSkills(skills);
    }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [db, data]);

  // Game tab owns ⌘K by ACTIVE TAB state (focus may still sit on the opener button).
  // Capture on document BEFORE the workbench window listener claims Search Everywhere.
  const isGameTabActive = useLayoutStore((state) =>
    state.openTabs.some((tab) => tab.id === state.activeTabId && tab.viewType === 'ai_office_game')
  );
  useEffect(() => {
    if (!isGameTabActive) return;
    const onCapture = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (ceoPaletteOpen) setCeoPaletteOpen(false);
        else if (chatOpen) {
          // The modal's listener runs in CAPTURE, so the search input's `stopPropagation` is too
          // late to matter. Decide here: a live query swallows this Escape (the input clears
          // itself), the next one closes.
          const action = chatEscapeAction(document.activeElement);
          if (action === 'blur-need-input') (document.activeElement as HTMLElement | null)?.blur();
          else if (action === 'close') closeChatModalRef.current();
        }
        else if (detailAgentId && !typingInForm(document.activeElement)) closeDetail();
        else if (detailAgentId) (document.activeElement as HTMLElement | null)?.blur();
        return;
      }
      if (!(event.metaKey || event.ctrlKey) || (event.key !== 'k' && event.key !== 'K')) return;
      if (typingInForm(event.target) || typingInForm(document.activeElement)) return;
      event.preventDefault();
      event.stopPropagation();
      setCeoPaletteOpen((open) => !open);
    };
    document.addEventListener('keydown', onCapture, true);
    return () => document.removeEventListener('keydown', onCapture, true);
  }, [isGameTabActive, chatOpen, ceoPaletteOpen, detailAgentId, closeDetail]);

  // Restore durable game session once (chat modal close/reopen must not lose progress).
  const hydratedRef = useRef(false);
  useEffect(() => {
    let cancelled = false;
    void db.settings.get(GAME_SESSION_KEY).then((row) => {
      if (cancelled) return;
      const session = decodeGameSession(row?.value as string | undefined);
      if (!session) { hydratedRef.current = true; return; }
      setLocalRuns(session.localRuns);
      setFollowUps(session.followUps);
      setFinished(new Set(session.finished));
      setResults(session.results);
      hydratedRef.current = true;
    }).catch(() => { if (!cancelled) hydratedRef.current = true; });
    return () => { cancelled = true; };
  }, [db]);

  // Sketch 024 A: drafts persist under their OWN settings key, never GAME_SESSION_KEY/seat map.
  useEffect(() => {
    let cancelled = false;
    void db.settings.get(ASSIGNMENT_DRAFTS_KEY).then((row) => {
      if (cancelled) return;
      setAssignmentDrafts(decodeAssignmentDrafts(row?.value as string | undefined));
      assignmentDraftsHydratedRef.current = true;
    }).catch(() => { if (!cancelled) assignmentDraftsHydratedRef.current = true; });
    return () => { cancelled = true; };
  }, [db]);

  useEffect(() => {
    if (!assignmentDraftsHydratedRef.current) return;
    const value = encodeAssignmentDrafts(assignmentDrafts);
    const timer = window.setTimeout(() => {
      void db.settings.put({ key: ASSIGNMENT_DRAFTS_KEY, value }).catch(() => undefined);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [db, assignmentDrafts]);

  // Save on state change, off the render path.
  useEffect(() => {
    if (!hydratedRef.current) return;
    const value = encodeGameSession({
      localRuns,
      followUps,
      finished: [...finished],
      results,
    });
    const timer = window.setTimeout(() => {
      void db.settings.put({ key: GAME_SESSION_KEY, value }).catch(() => undefined);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [db, localRuns, followUps, finished, results]);

  // 500 ms UI refresh for progress labels; never touches the render loop.
  useEffect(() => {
    const timer = window.setInterval(() => {
      setUiTick((tick) => tick + 1);
      setPositions(window.__aiOfficeGame?.positions() ?? []);
    }, 500);
    return () => window.clearInterval(timer);
  }, []);

  const stageRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const apiRef = useRef<SceneApi | null>(null);
  const openAgentChatRef = useRef<(agent: GameAgentView, task?: string) => void>(() => undefined);
  const hoverRef = useRef<string | null>(null);
  const selectedRef = useRef<string | null>(null);
  hoverRef.current = hoverAgentId;
  const broadcastRef = useRef(false);
  broadcastRef.current = chatOpen && chatChannel === 'broadcast';
  const pushToast = useCallback((kind: ToastItem['kind'], text: string) => {
    const at = Date.now();
    setToasts((old) => toastBatch(old, { id: `${kind}-${at}-${Math.random().toString(36).slice(2, 6)}`, kind, text, at }, at));
  }, []);
  const pushEvent = useCallback((kind: TimelineEvent['kind'], id: string) => {
    setTimeline((old) => appendTimelineEvent(old, { id, kind, at: Date.now() }));
  }, []);
  const toastRef = useRef(pushToast);
  toastRef.current = pushToast;
  const agentNoticeSettings = useLiveQuery<AgentNoticeSettings>(async () => {
    const [record, legacy] = await Promise.all([
      db.settings.get(NOTIFICATION_SETTINGS_KEY),
      db.settings.get('browserNotificationsEnabled'),
    ]);
    const raw = record?.value && typeof record.value === 'object'
      ? (record.value as Partial<NotificationSettings>)
      : undefined;
    return {
      enabled: raw?.browserNotificationsEnabled ?? legacy?.value === true,
      // Old settings records lack agentEvents — honour timer as the legacy fallback.
      agentEventsEnabled: raw?.enabledCategories?.agentEvents ?? raw?.enabledCategories?.timer ?? DEFAULT_AGENT_NOTICE_SETTINGS.agentEventsEnabled,
      requireInteraction: raw?.requireInteractionEnabled ?? DEFAULT_AGENT_NOTICE_SETTINGS.requireInteraction,
    };
  }, [db]) ?? DEFAULT_AGENT_NOTICE_SETTINGS;
  const noticeSettingsRef = useRef(agentNoticeSettings);
  noticeSettingsRef.current = agentNoticeSettings;
  const seenNoticesRef = useRef<Set<string>>(new Set());
  // Real `needs-input` status comes from the ledger, not from the (always-true) canAssign guard.
  const needsInputSeenRef = useRef<Set<string> | null>(null);
  useEffect(() => {
    const current = new Set(
      view.agents
        .filter((agent) => agent.active?.runStatus === 'needs-input')
        .map((agent) => `${agent.id}:${agent.active?.assignmentId ?? ''}`)
    );
    const previous = needsInputSeenRef.current;
    needsInputSeenRef.current = current;
    if (document.visibilityState === 'visible' && document.hasFocus()) return;
    const transitions = needsInputTransitions(previous, view.agents.map((agent) => ({
      agentId: agent.id,
      taskId: agent.active?.assignmentId ?? '',
      agentName: agent.name,
      needsInput: agent.active?.runStatus === 'needs-input',
    })));
    for (const notice of transitions) {
      void dispatchAgentNotice(
        { seen: seenNoticesRef.current, settings: noticeSettingsRef.current },
        notice
      );
    }
  }, [view.agents]);

  const setHour = useCallback((hour: number) => {
    apiRef.current?.setHour(hour);
  }, []);
  const cycleTime = useCallback(() => {
    const next = (TIME_STOPS as readonly number[]).find((hour) => hour > envHour) ?? TIME_STOPS[0] ?? 9;
    setHour(next);
  }, [envHour, setHour]);
  const eventRef = useRef(pushEvent);
  eventRef.current = pushEvent;
  const finishRef = useRef<(run: LocalRun, tool: string) => void>(() => undefined);
  finishRef.current = (run, tool) => {
    setResults((old) => recordFinishedResult(old, run.assignmentId, run.agentId, tool));
    setFinished((old) => new Set(old).add(run.assignmentId));
    const queued = followUpsRef.current[run.agentId] ?? [];
    const next = queued[0];
    setLocalRuns((old) => old.filter((item) => item.assignmentId !== run.assignmentId));
    if (next) {
      const category = inferCategory(next.task);
      setFollowUps((current) => ({ ...current, [run.agentId]: (current[run.agentId] ?? []).slice(1) }));
      setLocalRuns((old) => [...old, {
        agentId: run.agentId,
        assignmentId: next.id,
        task: next.task,
        tools: extractTools(next.task),
        category,
        desk: deskForAgent(run.agentId, view.agents.map((agent) => agent.id), view.agents.find((agent) => agent.isLead)?.id),
        ...(next.teamId ? { teamId: next.teamId } : {}),
      }]);
    }
    window.__aiOfficeGame?.emitFx(run.agentId, '🎉', 1200);
    eventRef.current('done', run.assignmentId);
    toastRef.current('success', `Xong ${run.assignmentId} · ${run.agentId}`);
    // Finishing never hijacks the current tab. Notify softly when the user is away.
    if (document.visibilityState !== 'visible' || !document.hasFocus()) {
      const agentName = view.agents.find((agent) => agent.id === run.agentId)?.name ?? run.agentId;
      void dispatchAgentNotice(
        { seen: seenNoticesRef.current, settings: noticeSettingsRef.current },
        { kind: 'done', taskId: run.assignmentId, agentId: run.agentId, agentName }
      );
    }
  };

  const membershipsRef = useRef<AiTeamMember[]>(data.memberships);
  membershipsRef.current = data.memberships;
  // T6U F7: IME composition Enter must select a candidate, never send the draft.
  const onComposerKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void sendGameChat();
    }
  };

  const closeChatModal = useCallback(() => {
    // Closing the modal releases the view only. The conversation turn keeps running until
    // an explicit Stop or app exit; reopening reads the live registry state.
    setConfirmClear(false);
    setConflictNotice(false);
    setChatOpen(false);
    chatOpenerRef.current?.focus();
    chatOpenerRef.current = null;
  }, []);
  closeChatModalRef.current = closeChatModal;

  const openAgentChat = useCallback((agent: GameAgentView, task?: string) => {
    // Game-owned chat modal only. Never touch AIChatContext/right stripe drawer.
    void task;
    void membershipsRef;
    chatOpenerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setChatChannel(agent.id);
    setChatOpen(true);
  }, []);
  openAgentChatRef.current = openAgentChat;

  useEffect(() => {
    if (!chatOpen) return;
    chatComposerRef.current?.focus();
  }, [chatOpen]);

  const chatHistoryRef = useRef(chatHistory);
  chatHistoryRef.current = chatHistory;

  // P0: UI rows read only the lightweight state projection shared with the minimap.
  // `agentPose()` stays a full debug/audit payload and must never be called per row.
  const stateFor = useCallback((agent: GameAgentView): AgentState => {
    return positions.find((pos) => pos.id === agent.id)?.state
      ?? (agent.active ? 'walking' : 'idle');
  }, [positions]);

  const runtimeCoordinator = flowContext.teamId ? peekRun(db, flowContext.teamId) : undefined;
  selectedRef.current = assignmentTargetId;
  const runtimeCoordinatorRef = useRef<ReturnType<typeof peekRun> | undefined>(undefined);
  runtimeCoordinatorRef.current = runtimeCoordinator;

  /** CEO → Leader or direct agent mention through the ONE coordinator.send write path. */
  const sendAssignmentCommand = useCallback(async (command: string) => {
    if (assignmentSendingRef.current) return 'blocked';
    if (!can('user', 'dispatch')) {
      setStatus({ text: 'Role gate: chỉ CEO/Leader được giao assignment.', blocked: true });
      return 'blocked';
    }
    assignmentSendingRef.current = true;
    setAssignmentSending(true);
    try {
      return await sendCeoCommand(db, command);
    } finally {
      assignmentSendingRef.current = false;
      setAssignmentSending(false);
    }
  }, []);

  /** CEO → Leader only. Message goes through coordinator.send; never dispatch directly. */
  const delegateToLeader = useCallback(async (command: string) => {
    if (delegating) return;
    if (!flowContext.leaderId || !can('user', 'dispatch')) {
      setStatus({ text: 'Không có leader để ủy quyền. Không giao cho agent rảnh thay thế.', blocked: true });
      return;
    }
    setDelegating(true);
    try {
      const outcome = await sendCeoCommand(db, command);
      if (outcome === 'blocked' || outcome === 'refused') {
        setStatus({ text: 'Leader chưa sẵn sàng nhận ủy quyền; giữ nguyên việc, không dispatch.', blocked: true });
        pushToast('error', 'Không gửi được cho leader');
      } else {
        setStatus({ text: 'Đã gửi leader · chưa dispatch', blocked: false });
        pushToast('success', 'Đã gửi leader · chưa dispatch');
      }
    } catch {
      setStatus({ text: 'Không gửi được cho leader; không fallback agent rảnh.', blocked: true });
      pushToast('error', 'Ủy quyền thất bại');
    } finally {
      setDelegating(false);
    }
  }, [db, delegating, flowContext.leaderId, pushToast]);

  const runCeoPaletteCommand = useCallback((command: (typeof CEO_PALETTE_COMMANDS)[number]['id']) => {
    setCeoPaletteOpen(false);
    if (command === 'reply-agent') {
      const need = view.agents.find((agent) => Boolean(agent.active?.needInputMessageId));
      if (!need?.active?.needInputMessageId) {
        setStatus({ text: 'Không có NeedInput đang chờ; không gửi phản hồi chung.', blocked: true });
        pushToast('error', 'Không có NeedInput đang chờ');
        return;
      }
      setDetailAgentId(need.id);
      setChatOpen(true);
      window.setTimeout(() => document.getElementById(`need-input-${need.id}`)?.focus(), 0);
      return;
    }
    if (command !== 'brainstorm') {
      setDetailAgentId((current) => current ?? view.agents.find((agent) => agent.isLead)?.id ?? view.agents[0]?.id ?? null);
      window.setTimeout(() => detailBlockRefs.current['all']?.scrollIntoView({ block: 'start' }), 0);
    }
    const text = command === 'brainstorm'
      ? 'CEO → Leader: hãy mời các agent phù hợp brainstorm, ghi rõ người tham gia và mục tiêu; bạn điều phối.'
      : 'CEO → Leader: hãy báo cáo trạng thái công việc và đề xuất bước tiếp theo.';
    // Cùng gate leader/permission + cùng refusal handling với nút Ủy quyền.
    void delegateToLeader(text);
  }, [delegateToLeader, data.assignments, data.batches, flowContext.teamId, localRuns, view.agents, needInputReply, pushToast, detailAgentId]);

  // Source whitelist comes from live local tables. A stale non-free sourceId is blocked before target busy.
  const assignmentSources = useMemo(() => ({
    cr: data.changeRequests,
    task: data.tasks,
    system: data.systems,
    note: data.notes,
    document: data.documents,
  }), [data]);

  const knownSourceIds = useMemo(() => {
    const ids = new Set<string>();
    for (const cr of assignmentSources.cr) ids.add(cr.id);
    for (const task of assignmentSources.task) ids.add(task.id);
    for (const system of assignmentSources.system) ids.add(system.id);
    for (const note of assignmentSources.note) ids.add(note.id);
    for (const document of assignmentSources.document) ids.add(document.documentId);
    return ids;
  }, [assignmentSources]);

  const activeSourceIds = useMemo(() => new Set(
    data.assignments
      .filter((row) => row.runStatus === 'queued' || row.runStatus === 'running'
        || row.runStatus === 'needs-input' || row.runStatus === 'blocked')
      .map((row) => row.id)
  ), [data.assignments]);

  const assignmentTargets = useMemo(() => {
    const leaderId = flowContext.leaderId;
    const roster = data.employees.map((employee) => ({
      id: employee.id,
      name: employee.name,
      role: employee.role,
      kind: 'agent' as const,
      offseat: !view.agents.some((agent) => agent.id === employee.id),
    }));
    const rows: Array<{ id: string; name: string; role: string; kind: 'leader' | 'agent'; busy: boolean; offseat: boolean }> = [];
    const lead = data.leads.find((row) => row.id === leaderId);
    if (lead) rows.push({
      id: lead.id, name: lead.name, role: `${lead.role} · điều phối`, kind: 'leader',
      busy: false, offseat: false,
    });
    for (const employee of roster) {
      const seated = view.agents.find((agent) => agent.id === employee.id);
      rows.push({
        ...employee,
        busy: Boolean(seated?.active) || (seated ? isBusy(stateFor(seated)) : false),
      });
    }
    return rows.slice(0, 1 + MAX_EMPLOYEES);
  }, [data.employees, data.leads, flowContext.leaderId, view.agents, stateFor]);

  const selectedDraft = assignmentDrafts.find((draft) => draft.draftId === selectedDraftId) ?? null;
  const selectedAssignmentTarget = assignmentTargets.find((row) => row.id === assignmentTargetId) ?? null;

  const addAssignmentDraft = () => {
    const title = assignmentTitle.trim();
    if (!ASSIGNMENT_SOURCE_TYPES.includes(assignmentSourceType)) {
      setStatus({ text: 'Chặn: sourceType không hợp lệ.', blocked: true });
      return;
    }
    if (!title) {
      setStatus({ text: 'Nhập tiêu đề assignment.', blocked: true });
      return;
    }
    const sourceId = assignmentSourceId.trim();
    if (assignmentSourceType === 'free' && sourceId) {
      setStatus({ text: 'free không có sourceId; bỏ sourceId.', blocked: true });
      return;
    }
    const draft: AssignmentDraft = {
      draftId: crypto.randomUUID(),
      sourceType: assignmentSourceType,
      title,
      ...(assignmentSourceType !== 'free' && sourceId ? { sourceId } : {}),
      ...(assignmentBody.trim() ? { body: assignmentBody.trim() } : {}),
    };
    setAssignmentDrafts((old) => [draft, ...old].slice(0, 50));
    setAssignmentSourceId('');
    setAssignmentTitle('');
    setAssignmentBody('');
    setAssignmentFormOpen(false);
    setStatus({ text: 'Đã tạo assignment · draft UI, chưa ghi ledger.', blocked: false });
  };

  const openAssignmentConfirm = (targetId: string, draftId?: string) => {
    const draft = draftId ? assignmentDrafts.find((row) => row.draftId === draftId) ?? null : selectedDraft;
    if (!draft) {
      setStatus({ text: 'Chọn assignment trước khi giao.', blocked: true });
      return;
    }
    const sourceState = assignmentSourceState(draft, activeSourceIds, knownSourceIds);
    if (sourceState === 'busy') {
      setStatus({ text: 'Chặn: nguồn đã có assignment / xếp hàng.', blocked: true });
      return;
    }
    if (sourceState === 'stale') {
      setStatus({ text: 'Chặn: sourceId không còn hợp lệ; bỏ hoặc cập nhật nguồn.', blocked: true });
      return;
    }
    const target = assignmentTargets.find((row) => row.id === targetId);
    if (!target) {
      setStatus({ text: 'Chọn đích trong aside.', blocked: true });
      return;
    }
    if (target.busy) {
      setStatus({ text: 'Chặn: agent đang bận / có việc xếp hàng.', blocked: true });
      return;
    }
    setSelectedDraftId(draft.draftId);
    setAssignmentTargetId(targetId);
    setAssignmentRationale('');
    setAssignmentConfirmOpen(true);
    window.setTimeout(() => assignmentRationaleRef.current?.focus(), 0);
  };

  const sendAssignment = async () => {
    if (assignmentSendingRef.current) return;
    const rationale = assignmentRationale.trim();
    if (!rationale) {
      setStatus({ text: 'Nhập rationale trước khi giao.', blocked: true });
      assignmentRationaleRef.current?.focus();
      return;
    }
    if (!selectedDraft || !selectedAssignmentTarget) return;
    const isLeader = selectedAssignmentTarget.kind === 'leader';
    if (!isLeader && !flowContext.leaderId) {
      setStatus({ text: 'Không có leader để giao assignment; không tự dispatch agent rảnh.', blocked: true });
      return;
    }
    const command = assignmentCommand(selectedDraft, selectedAssignmentTarget, rationale);
    setAssignmentConfirmOpen(false);
    const outcome = await sendAssignmentCommand(command);
    if (outcome === 'blocked' || outcome === 'refused') {
      setStatus({ text: 'Không gửi được assignment; draft vẫn giữ lại để sửa và gửi lại.', blocked: true });
      return;
    }
    setAssignmentDrafts((old) => old.filter((draft) => draft.draftId !== selectedDraft.draftId));
    setSelectedDraftId(null);
    setAssignmentTargetId(null);
    setStatus({ text: `Đã gửi assignment qua coordinator.send · ${isLeader ? 'chờ leader rationale + approve' : `mention ${selectedAssignmentTarget.name}`} · draftId xoá.`, blocked: false });
    pushToast('success', `Đã giao assignment cho ${selectedAssignmentTarget.name}`);
  };

  /** NeedInput = correlated follow-up turn by assignmentId; never resumes a committed step/tool. */
  const replyNeedInput = useCallback(async (agentId: string, assignmentId: string, text: string) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    const row = data.assignments.find((assignment) => assignment.id === assignmentId);
    const replyToId = row?.needInputMessageId;
    const agent = view.agents.find((candidate) => candidate.id === agentId);
    const member = data.memberships.find((row) => row.agentId === agentId && row.teamId === flowContext.teamId);
    if (!agent || !member) {
      setStatus({ text: 'Không thể phản hồi: agent hỏi không còn trong nhóm.', blocked: true });
      return;
    }
    // T6U F2: real mention routes the reply to the asking agent; ledger ids are correlation only.
    const mention = `@[${agent.name}](agent:${agentId})`;
    const outcome = await sendCeoCommand(
      db,
      `${mention} Trả lời yêu cầu input của ${agent.name} (${assignmentId}): ${trimmed}`,
      { ...(replyToId ? { replyToId } : {}), assignmentId }
    );
    if (outcome === 'blocked' || outcome === 'refused') {
      setStatus({ text: 'Không gửi được phản hồi NeedInput.', blocked: true });
      return;
    }
    await clearNeedInputQuestion(assignmentId, db);
    setNeedInputReply((old) => ({ ...old, [`${agentId}:${assignmentId}`]: '' }));
    setStatus({ text: `Đã gửi phản hồi NeedInput · assignmentId ${assignmentId}${replyToId ? ` · replyToId ${replyToId}` : ''} · follow-up, không resume step.`, blocked: false });
    pushToast('success', `Phản hồi ${assignmentId} đã gửi`);
  }, [db, data.assignments, data.memberships, flowContext.teamId, pushToast, view.agents]);

  // A new turn clears the previous banners; registry phase is the single trigger (D-L1).
  useEffect(() => {
    if (viewState.phase !== 'preparing') return;
    setConflictNotice(false);
    setChatError('');
  }, [viewState.phase]);

  /**
   * Rebuild the transcript from the DATABASE. One source of truth: DLP masks rows on write, so a
   * content-based dedupe against optimistic state would silently fail and double a message whose
   * secret got masked. Re-reading instead means the UI always shows exactly what was persisted.
   *
   * Scope of each projection:
   *  - `broadcast` (default view): every row.
   *  - a directed tab (`channel === agentId`): the user's rows (they have no channel) plus the
   *    assistant rows attributed to that agent.
   */
  // Roster objects are rebuilt every frame while agents walk/work; the transcript projection only
  // cares WHICH agent ids exist. Keying the callback on the id list stops a full
  // `getMessagesByThreadId` scan + `setChatHistory` on every pose tick.
  const gameAgentIdsKey = view.agents.map((agent) => agent.id).join(',');
  const gameAgentIds = useMemo(
    () => gameAgentIdsKey.split(',').filter((id) => Boolean(id) && id !== 'broadcast'),
    [gameAgentIdsKey]
  );

  const refreshGameHistory = useCallback(async (threadId: string) => {
    const rows = await getMessagesByThreadId(threadId, db);
    setChatHistory(projectGameChatHistory(rows, gameAgentIds));
  }, [db, gameAgentIds]);

  // Restore the transcript from the DB whenever the team or thread changes (mount, team switch,
  // after a clear). Without this a remount shows an empty chat even though the rows exist.
  useEffect(() => {
    if (!gameThreadId) {
      setChatHistory({});
      return;
    }
    void refreshGameHistory(gameThreadId);
  }, [gameThreadId, refreshGameHistory]);

  // Re-read on the phase transitions that change what is persisted: `running` lands the user
  // row (bubble appears immediately instead of waiting for the turn), `idle` lands the assistant
  // row. Re-reading, never appending, keeps the UI a projection of the DB.
  useEffect(() => {
    if (!gameThreadId) return;
    if (viewState.phase !== 'running' && viewState.phase !== 'idle') return;
    void refreshGameHistory(gameThreadId);
  }, [gameThreadId, viewState.phase, refreshGameHistory]);

  // A team with an existing game thread gets its id resolved before the first send, so a reload
  // restores the transcript without waiting for the user to type.
  useEffect(() => {
    if (!flowContext.teamId) return;
    let cancelled = false;
    void (async () => {
      const existing = await getThreadByScope(`game:${flowContext.teamId}`, db);
      if (cancelled) return;
      // Switch to a team that has no thread yet: drop the previous team's id and transcript,
      // otherwise team A's chat stays on screen (and the adapter would then reject team B's
      // send with THREAD_SCOPE_MISMATCH).
      setGameThreadId(existing?.id ?? null);
      if (!existing) setChatHistory({});
    })();
    return () => {
      cancelled = true;
    };
  }, [flowContext.teamId, db]);

  const clearTranscript = useCallback(async () => {
    if (!flowContext.teamId) return;
    try {
      // M4: stop the running turn first — its pending save would otherwise race the delete and
      // fail with THREAD_MISSING (a confusing error for a user who just clicked Clear).
      if (gameKey) {
        registry.abort(gameKey, 'user-stop');
        await registry.peek(gameKey)?.drainPersistence();
        clearGameTurnContext(gameKey);
      }
      setChatHistory({});
      await clearGameChatThread(db, flowContext.teamId);
      setGameThreadId(null);
      pushToast('success', 'Đã xoá hội thoại văn phòng');
    } catch {
      pushToast('error', 'Không xoá được hội thoại văn phòng');
    }
  }, [db, flowContext.teamId, gameKey, registry, pushToast]);

  const sendGameChat = useCallback(async () => {
    const text = chatDraft.trim();
    if (!text) return;
    const channel = chatChannel;
    const roster = view.agents;
    const recipients = channel === 'broadcast' ? roster : roster.filter((agent) => agent.id === channel);
    const rosterSnapshot = roster.map((agent) => ({
      id: agent.id,
      name: agent.name,
      role: agent.role,
      state: (window.__aiOfficeGame?.agentPose(agent.id)?.state ?? (agent.active ? 'walking' : 'idle')) as 'idle' | 'walking' | 'sitting' | 'working',
      queue: (followUpsRef.current[agent.id]?.length ?? agent.followUps?.length ?? 0) + (agent.active ? 1 : 0),
      ...(agent.capability ? { capability: agent.capability } : {}),
      ...(leaderSkills[agent.id] ?? agent.skill ? { skill: leaderSkills[agent.id] ?? agent.skill } : {}),
      ...(agent.isLead ? { isLead: true } : {}),
    }));
    setChatDraft('');

    if (!flowContext.teamId) return;
    await loadGameModel();
    const clientTurnId = crypto.randomUUID();
    try {
      // Thread FIRST: the adapter's P1 guard requires a real `game:<teamId>` row, and the
      // conversation key is derived from it.
      const thread =
        (gameThreadId ? await db.chatThreads.get(gameThreadId) : undefined) ??
        (await createOrGetThread({ scopeType: 'game', entityId: flowContext.teamId }));
      if (thread.id !== gameThreadId) setGameThreadId(thread.id);
      const key = gameChatKey(thread.id);
      // Same engine/tools/capability as the drawer; the shared registry serializes game turns so
      // a send while busy queues behind the active one.
      const context: GameTurnContext = {
        teamId: flowContext.teamId,
        model: resolveGameModel(),
        recipients,
        channel,
        roster: rosterSnapshot,
        lastUserText: text,
      };
      const prepared = await prepareGameChatTurn(
        db,
        thread.id,
        context,
        clientTurnId,
        hostSignal(),
        {
          onToolEvent: (event) => {
            if (isApprovalAlreadyPending(event.result)) setConflictNotice(true);
          },
        }
      );
      // Game threads are `scopeType: 'game'`, which `turnOwner.ts` maps to the conversation
      // registry — this submit is the correct owner, not a violation of the team rule.
      const outcome = await registry.submit(key, prepared.prepare, {
        createDeps: () => prepared.deps,
        viewId: 'game-modal',
        clientTurnId,
      });
      // The turn is stored by now (engine writes the assistant row); the phase effect below
      // re-reads the thread, so there is no optimistic copy to reconcile. `error` throws into the
      // catch; the other non-complete phases have no assistant row, so surface their notice here.
      const notice = parseGameOutcome(outcome);
      if (outcome.phase !== 'complete') setChatError(notice);
    } catch (error) {
      if (isTurnAbortedError(error)) return;
      setChatError(error instanceof Error ? error.message : String(error));
    }
  }, [chatDraft, chatChannel, view.agents, db, leaderSkills, registry, flowContext.teamId, gameThreadId, loadGameModel]);

  // --- three.js scene, mounted once. Static furniture merged by material. ---
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const canvas = document.createElement('canvas');
    canvas.className = 'ai-office-game__canvas';
    canvas.tabIndex = 0;
    const overlay = document.createElement('div');
    overlay.className = 'ai-office-game__overlay';
    stage.appendChild(canvas);
    stage.appendChild(overlay);

    const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    let reducedMotion = motionQuery.matches;
    const onMotionChange = (event: MediaQueryListEvent) => { reducedMotion = event.matches; };
    motionQuery.addEventListener('change', onMotionChange);
    const releaseMotionListener = () => motionQuery.removeEventListener('change', onMotionChange);
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(1);
    renderer.shadowMap.enabled = !reducedMotion;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    const scene = new THREE.Scene();
    const bgColor = 0xe8f0f5;
    scene.background = new THREE.Color(bgColor);
    const sceneFog = new THREE.Fog(bgColor, 22, 40);
    scene.fog = sceneFog;
    const camera = new THREE.PerspectiveCamera(46, 1, 0.1, 100);
    camera.position.set(10, 8, 13);
    const controls = new OrbitControls(camera, canvas);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    // R6F presets KPI 4.65m / Top 15.5m must survive controls.update(); the authored camera
    // coordinates are the source of truth. Ordinary zoom still has a sane floor.
    controls.minDistance = 0;
    controls.maxDistance = 28;
    controls.maxPolarAngle = Math.PI / 2.05;
    controls.target.set(0, 1, 0);
    controls.mouseButtons.MIDDLE = THREE.MOUSE.PAN;
    controls.screenSpacePanning = false;
    controls.zoomSpeed = 0.85;
    controls.rotateSpeed = 0.7;
    const clampPan = () => {
      const t = controls.target;
      const [x, z] = clampPanTarget(t.x, t.z);
      if (x === t.x && z === t.z) return;
      const dx = x - t.x, dz = z - t.z;
      t.x = x; t.z = z;
      camera.position.x += dx; camera.position.z += dz;
    };
    controls.addEventListener('change', clampPan);
    controls.update();
    const hemi = new THREE.HemisphereLight(0xffffff, 0xbda989, 1.5);
    scene.add(hemi);
    const sun = new THREE.DirectionalLight(0xfff3dc, 1.9);
    sun.position.set(7, 12, 8);
    sun.castShadow = !reducedMotion;
    sun.shadow.mapSize.set(768, 768);
    sun.shadow.camera.left = -10;
    sun.shadow.camera.right = 10;
    sun.shadow.camera.top = 10;
    sun.shadow.camera.bottom = -10;
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = 30;
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.025;
    scene.add(sun);

    // V5: day/dusk/night light + fog. Manual hours are never recomputed by the
    // wall-clock tick; the caller owns override state.
    const SKY = {
      day: { bg: 0xe8f0f5, sun: 0xfff3dc, hemi: 0xffffff, ground: 0xbda989 },
      dusk: { bg: 0xf6dcc4, sun: 0xffd4a2, hemi: 0xffe6cc, ground: 0x9c7b6a },
      night: { bg: 0x101a2e, sun: 0x4f6bb5, hemi: 0x7187bb, ground: 0x19223d },
    } as const;
    // Night readability comes from a few warm local lamps, not a flat daylight tint.
    const warmLamps = [
      new THREE.PointLight(0xffcf8a, 0, 5.5, 2),
      new THREE.PointLight(0xffd9a2, 0, 5, 2),
      new THREE.PointLight(0xffc27a, 0, 4.5, 2),
    ];
    warmLamps[0]?.position.set(1.2, 3.4, 0.4);
    warmLamps[1]?.position.set(0.4, 2.3, 2.1);
    warmLamps[2]?.position.set(-3.1, 1.8, 3.6);
    warmLamps.forEach((lamp) => scene.add(lamp));
    let currentHour = new Date().getHours();
    let darkTheme = false;
    const applyHour = (hour: number) => {
      currentHour = hour;
      const phase = timePhase(hour);
      const palette = SKY[phase];
      const sunlight = 0.55 + 0.45 * Math.max(0, Math.sin((hour - 6) / 12 * Math.PI));
      const bg = new THREE.Color(palette.bg);
      if (darkTheme) bg.multiplyScalar(0.86);
      scene.background = bg;
      sceneFog.color.copy(bg);
      sceneFog.near = phase === 'night' ? 13 : 22;
      sceneFog.far = phase === 'night' ? 31 : 40;
      hemi.color.setHex(palette.hemi);
      hemi.groundColor.setHex(palette.ground);
      hemi.intensity = phase === 'night' ? 0.52 : phase === 'dusk' ? 1.25 : 1.5;
      sun.color.setHex(palette.sun);
      sun.intensity = phase === 'night' ? 0.16 + sunlight * 0.06 : phase === 'dusk' ? 1.2 + sunlight * 0.95 : 1.15 + sunlight * 0.95;
      sun.position.set(7 + Math.cos(hour / 24 * Math.PI * 2) * 3, phase === 'night' ? 9 : 12, 8);
      warmLamps.forEach((lamp, index) => {
        lamp.intensity = phase === 'night' ? [2.6, 2.1, 1.7][index] ?? 1.8 : 0;
      });
    };
    applyHour(currentHour);

    const disposables = new Set<THREE.BufferGeometry | THREE.Material>();
    const geoCache = new Map<string, THREE.BufferGeometry>();
    const matCache = new Map<string, THREE.MeshStandardMaterial>();
    const staticBuckets = new Map<string, { geo: THREE.BufferGeometry[]; mat: THREE.MeshStandardMaterial }>();
    const UNIT = new THREE.Vector3(1, 1, 1);
    const remember = <T extends THREE.BufferGeometry | THREE.Material>(item: T): T => {
      disposables.add(item);
      return item;
    };
    const material = (hex: number, rough = 0.78, opts: THREE.MeshStandardMaterialParameters = {}) => {
      const key = JSON.stringify([hex, rough, opts]);
      let mat = matCache.get(key);
      if (!mat) {
        mat = remember(new THREE.MeshStandardMaterial({ color: hex, roughness: rough, metalness: 0.02, ...opts }));
        matCache.set(key, mat);
      }
      return mat;
    };
    const cached = (key: string, build: () => THREE.BufferGeometry) => {
      let geo = geoCache.get(key);
      if (!geo) { geo = remember(build()); geoCache.set(key, geo); }
      return geo;
    };
    const roundedGeo = (w: number, h: number, d: number, r = 0.06) =>
      cached(`r|${w}|${h}|${d}|${r}`, () => new RoundedBoxGeometry(w, h, d, 2, r));
    const cylGeo = (rt: number, rb: number, h: number, seg = 12) =>
      cached(`c|${rt}|${rb}|${h}|${seg}`, () => new THREE.CylinderGeometry(rt, rb, h, seg));
    const sphereGeo = (r: number, w = 14, h = 10, phi = Math.PI * 2, theta = Math.PI) =>
      cached(`s|${r}|${w}|${h}|${phi}|${theta}`, () => new THREE.SphereGeometry(r, w, h, 0, phi, 0, theta));
    const icoGeo = (r: number, detail = 1) =>
      cached(`i|${r}|${detail}`, () => new THREE.IcosahedronGeometry(r, detail));
    const torusGeo = (r: number, tube: number) =>
      cached(`t|${r}|${tube}`, () => new THREE.TorusGeometry(r, tube, 6, 12));
    const staticAdd = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) => {
      let g = geo.clone();
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz));
      g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q, UNIT));
      if (g.index) { const flat = g.toNonIndexed(); g.dispose(); g = flat; }
      remember(g);
      let bucket = staticBuckets.get(mat.uuid);
      if (!bucket) { bucket = { geo: [], mat: mat as THREE.MeshStandardMaterial }; staticBuckets.set(mat.uuid, bucket); }
      bucket.geo.push(g);
    };
    const sBox = (w: number, h: number, d: number, x: number, y: number, z: number, hex: number, r = 0.06, ry = 0, rough = 0.78) =>
      staticAdd(roundedGeo(w, h, d, r), material(hex, rough), x, y, z, 0, ry, 0);

    // Office shell + window.
    sBox(16, 0.24, 11, 0, -0.14, 0, 0xe9d9bd);
    sBox(8.4, 0.025, 5.4, 0, 0.012, 0.35, 0xcfe2da, 0.16);
    sBox(16, 5, 0.2, 0, 2.5, -5.5, 0xfff7e9);
    sBox(0.2, 5, 11, -8, 2.5, 0, 0xf5e8d4);
    sBox(16, 0.18, 0.26, 0, 5, -5.5, 0xd6ab77, 0.05);
    sBox(0.26, 0.18, 11, -8, 5, 0, 0xd6ab77, 0.05);
    sBox(16, 0.16, 0.18, 0, 0.12, -5.38, 0xd9b68c, 0.04);
    sBox(0.18, 0.16, 11, -7.88, 0.12, 0, 0xd9b68c, 0.04);
    sBox(3.7, 2.5, 0.1, -4.6, 3.05, -5.35, 0xffffff, 0.1);
    sBox(3.42, 2.22, 0.06, -4.6, 3.05, -5.29, 0xbfe5f2, 0.06, 0, 0.78);
    sBox(0.09, 2.22, 0.1, -4.6, 3.05, -5.24, 0xffffff, 0.03);
    sBox(3.42, 0.09, 0.1, -4.6, 3.05, -5.24, 0xffffff, 0.03);
    staticAdd(sphereGeo(0.2, 10, 8), material(0xffffff, 0.9), -5.35, 3.65, -5.19);
    staticAdd(sphereGeo(0.15, 10, 8), material(0xffffff, 0.9), -5.13, 3.7, -5.19);
    staticAdd(icoGeo(0.18, 0), material(0xffd980, 0.6, { emissive: 0xffcb64, emissiveIntensity: 0.35 }), -3.9, 3.68, -5.18);
    // Sprint board, poster, bookshelf, plant.
    sBox(4.25, 2.6, 0.12, 2.7, 3.02, -5.34, 0xb98a55, 0.11);
    sBox(3.94, 2.3, 0.07, 2.7, 3.02, -5.25, 0xfdf7e9, 0.07);
    const noteColors = [0xbfe3f5, 0xffd9c9, 0xd8efc9, 0xffe9a8, 0xdcd2f7];
    for (let i = 0; i < 5; i += 1) {
      const nx = 1.45 + (i % 3) * 1.18;
      const ny = 3.72 - Math.floor(i / 3) * 0.72;
      staticAdd(roundedGeo(0.86, 0.55, 0.035, 0.05), material(noteColors[i] ?? 0xffffff, 0.9), nx, ny, -5.18, 0, 0, (i - 2) * 0.035);
      staticAdd(roundedGeo(0.64, 0.045, 0.02, 0.01), material(0xfbf7ef, 0.86), nx, ny + 0.16, -5.15);
      staticAdd(roundedGeo(0.48, 0.045, 0.02, 0.01), material(0xfbf7ef, 0.86), nx, ny + 0.02, -5.15);
    }
    sBox(1.5, 2, 0.1, 6.3, 3.05, -5.34, 0xf7b57f, 0.12);
    staticAdd(sphereGeo(0.19, 10, 8), material(0xfff7e9, 0.9), 6.05, 3.45, -5.25);
    staticAdd(sphereGeo(0.13, 10, 8), material(0xfff7e9, 0.9), 6.52, 3.62, -5.25);
    for (const y of [1.5, 2.35]) {
      sBox(2.1, 0.09, 0.48, -6.85, y, -3.9, 0xb88455, 0.04);
      for (let i = 0; i < 5; i += 1) {
        const h = 0.38 + (i % 3) * 0.09;
        sBox(0.17, h, 0.34, -7.55 + i * 0.34, y + h / 2 + 0.05, -3.9, noteColors[(i + 1) % 5] ?? 0xffffff, 0.03);
      }
    }
    // Ghế xoay liền mạch: đệm 2 lớp, tựa lưng bo 2 đoạn + thành đỡ, tay vịn,
    // trụ/cần nâng, đế 5 cánh + bánh xe, vệt tiếp xúc mờ. Ghế khách = 4 chân.
    const officeChair = (
      place: (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, rx?: number, ry?: number, rz?: number) => void,
      cx: number, cz: number, face = 0, color = 0x7f9ec0, kind: 'task' | 'guest' = 'task'
    ) => {
      const c = Math.cos(face), s = Math.sin(face);
      const P = (geo: THREE.BufferGeometry, mat: THREE.Material, lx: number, ly: number, lz: number, rx = 0, ry = 0, rz = 0) =>
        place(geo, mat, cx + lx * c + lz * s, ly, cz - lx * s + lz * c, rx, face + ry, rz);
      const fabric = material(color, 0.88), frame = material(0x64758a, 0.55), wheel = material(0x445266, 0.72);
      P(roundedGeo(0.86, 0.006, 0.8, 0.02), material(0x71849a, 0.95, { transparent: true, opacity: 0.15, depthWrite: false }), 0, 0.016, 0);
      if (kind === 'guest') {
        for (const [lx, lz] of [[-0.26, -0.22], [0.26, -0.22], [-0.26, 0.22], [0.26, 0.22]]) {
          P(cylGeo(0.028, 0.036, 0.44, 7), frame, lx ?? 0, 0.23, lz ?? 0, 0, 0, (lx ?? 0) * 0.12);
        }
        P(roundedGeo(0.6, 0.095, 0.56, 0.08), fabric, 0, 0.49, 0);
        P(roundedGeo(0.56, 0.5, 0.1, 0.09), fabric, 0, 0.79, 0.27, -0.1);
        P(roundedGeo(0.44, 0.07, 0.035, 0.02), frame, 0, 0.62, 0.23, -0.1);
        return;
      }
      P(cylGeo(0.12, 0.15, 0.1, 10), frame, 0, 0.14, 0);
      for (let i = 0; i < 5; i += 1) {
        const a = i * Math.PI * 2 / 5;
        P(roundedGeo(0.07, 0.05, 0.48, 0.025), frame, Math.sin(a) * 0.22, 0.13, Math.cos(a) * 0.22, 0, a);
        P(cylGeo(0.055, 0.055, 0.05, 8), wheel, Math.sin(a) * 0.45, 0.07, Math.cos(a) * 0.45);
      }
      P(cylGeo(0.055, 0.075, 0.34, 10), material(0xa8b9c8, 0.45), 0, 0.34, 0);
      P(cylGeo(0.045, 0.045, 0.18, 8), frame, 0, 0.55, 0);
      P(roundedGeo(0.045, 0.03, 0.16, 0.015), frame, 0.09, 0.44, -0.04, 0, 0.5);
      P(roundedGeo(0.66, 0.09, 0.62, 0.1), material(0x5d7897, 0.9), 0, 0.5, 0);
      // Cushion top y=.62 — Box3(torso) bottom must touch this exact plane when seated.
      P(roundedGeo(0.62, 0.11, 0.58, 0.1), fabric, 0, 0.565, 0);
      P(roundedGeo(0.6, 0.5, 0.11, 0.1), fabric, 0, 0.94, 0.28, -0.11);
      P(roundedGeo(0.52, 0.32, 0.1, 0.09), fabric, 0, 1.2, 0.33, -0.13);
      for (const lx of [-0.27, 0.27]) {
        P(roundedGeo(0.06, 0.46, 0.07, 0.03), frame, lx, 0.77, 0.22, -0.14);
        P(roundedGeo(0.08, 0.055, 0.38, 0.04), frame, lx, 0.75, 0.02);
        P(roundedGeo(0.1, 0.045, 0.3, 0.04), fabric, lx, 0.79, 0);
      }
    };

    // Cây lá thật: chậu bo, đất, thân, 5 nhánh × 3 chùm lá 3 tông.
    const leafyTree = (x: number, z: number, scale = 1) => {
      staticAdd(cylGeo(0.4 * scale, 0.48 * scale, 0.62 * scale, 14), material(0xc47a54, 0.86), x, 0.31 * scale, z);
      staticAdd(cylGeo(0.36 * scale, 0.36 * scale, 0.04, 14), material(0x6a533c, 0.96), x, 0.63 * scale, z);
      staticAdd(cylGeo(0.055 * scale, 0.075 * scale, 1.05 * scale, 8), material(0x8a6b4b, 0.9), x, 1.1 * scale, z);
      for (let b = 0; b < 5; b += 1) {
        const ang = b * 1.26, len = (0.42 + (b % 2) * 0.12) * scale;
        staticAdd(cylGeo(0.026 * scale, 0.032 * scale, len, 7), material(0x8a6b4b, 0.9),
          x + Math.cos(ang) * len / 2, 1.35 * scale + Math.sin(b) * 0.1, z + Math.sin(ang) * len / 2, 0, 0, Math.PI / 2 - ang * 0.3);
        const lx = x + Math.cos(ang) * len, lz = z + Math.sin(ang) * len;
        for (let k = 0; k < 3; k += 1) {
          const dark = k === 0 ? 0x3f8f62 : k === 1 ? 0x63b47a : 0x88c98f;
          staticAdd(icoGeo((0.34 - k * 0.06) * scale, 1), material(dark, 0.88),
            lx + Math.cos(ang + k) * 0.08, 1.55 * scale + k * 0.14, lz + Math.sin(ang + k) * 0.08, 0.25, ang, 0.16);
        }
      }
      staticAdd(icoGeo(0.5 * scale, 1), material(0x63b47a, 0.88), x, 1.72 * scale, z, 0.2, 0, 0.14);
      staticAdd(icoGeo(0.34 * scale, 1), material(0x88c98f, 0.88), x + 0.16 * scale, 1.9 * scale, z + 0.1 * scale, 0.3, 0.4, 0.2);
    };
    leafyTree(7.35, 3.4, 1);
    leafyTree(7.15, -4.2, 0.72);
    staticAdd(cylGeo(0.24, 0.2, 0.3, 10), material(0xd9a974, 0.85), -7.4, 2.15, -2.0);
    staticAdd(cylGeo(0.2, 0.2, 0.03, 10), material(0x6a533c, 0.96), -7.4, 2.31, -2.0);
    for (let k = 0; k < 4; k += 1) staticAdd(icoGeo(0.19 - k * 0.02, 1), material(k % 2 ? 0x63b47a : 0x88bc8d, 0.88), -7.4 + (k - 1.5) * 0.12, 2.5 + k * 0.09, -2.0, 0.3, k * 0.5, 0.2);

    const DESK_ROLE_COLORS = [0x8d7fc0, ...DESK_ROLES.slice(1).map(() => 0x7f9ec0)];
    const desk = (
      x: number, z: number, rot: number, topColor: number, role: number, director = false
    ) => {
      const c = Math.cos(rot), s = Math.sin(rot);
      const P = (lx: number, ly: number, lz: number): [number, number, number] =>
        [x + lx * c + lz * s, ly, z - lx * s + lz * c];
      const S = (geo: THREE.BufferGeometry, mat: THREE.Material, lx: number, ly: number, lz: number, rx = 0, ry = 0, rz = 0) =>
        staticAdd(geo, mat, ...P(lx, ly, lz), rx, rot + ry, rz);
      const wood = material(0x936a47, 0.86), metal = material(0x64758a, 0.5), light = material(0xfaf6ec, 0.85);
      const blue = material(0x4668d8, 0.62), teal = material(0x2aa5a0, 0.62);
      const paper = material(0xfdf7e9, 0.9), ink = material(0x40506b, 0.7);
      if (!director) {
        // R6F benchDesk: 1.08×0.78 top offset to local z -0.18.
        S(roundedGeo(1.08, 0.13, 0.78, 0.06), material(topColor, 0.72), 0, 0.76, -0.18);
        for (const lx of [-0.44, 0.44]) for (const lz of [-0.48, 0.12]) {
          S(roundedGeo(0.09, 0.68, 0.09, 0.03), wood, lx, 0.37, lz);
        }
        S(roundedGeo(0.56, 0.025, 0.36, 0.02), metal, 0, 0.85, 0);
        S(roundedGeo(0.52, 0.34, 0.025, 0.02), material(0x415068, 0.45), 0, 1.02, -0.16, -0.14);
        S(cylGeo(0.075, 0.08, 0.13, 10), material(0xf2f5f7, 0.6), 0.4, 0.885, 0.22);
        const chair = P(0, 0, TASK_SEAT_Z);
        officeChair(staticAdd, chair[0], chair[2], rot, DESK_ROLE_COLORS[role], 'task');
        return;
      }
      S(roundedGeo(3.35, 0.16, 1.45, 0.11), material(topColor, 0.72), 0, 0.76, 0);
      for (const [lx, lz] of [[-1.55, -0.6], [1.55, -0.6], [-1.55, 0.6], [1.55, 0.6]]) {
        S(roundedGeo(0.12, 0.68, 0.12, 0.04), wood, lx ?? 0, 0.37, lz ?? 0);
      }
      S(roundedGeo(0.92, 0.46, 0.66, 0.08), material(0xe8c79c, 0.8), -0.72, 0.46, -0.1);
      for (let i = 0; i < 2; i += 1) S(roundedGeo(0.72, 0.025, 0.025, 0.01), metal, -0.72, 0.55 - i * 0.18, 0.24);
      S(roundedGeo(0.86, 0.52, 0.07, 0.06), material(0x415068, 0.45), 0.05, 1.1, -0.3);
      S(roundedGeo(0.79, 0.45, 0.02, 0.04), material(0x9ed7d2, 0.35, { emissive: 0x2c6663, emissiveIntensity: 0.22 }), 0.05, 1.1, -0.25);
      for (let i = 0; i < 4; i += 1) {
        const lineColor = i === 0 ? 0x4668d8 : i === 3 ? 0x2aa5a0 : 0xe9f7f2;
        S(roundedGeo(0.5 - (i % 2) * 0.14, 0.022, 0.008, 0.004), material(lineColor, 0.6, { emissive: lineColor, emissiveIntensity: 0.25 }), -0.18, 1.24 - i * 0.09, -0.23);
      }
      S(roundedGeo(0.18, 0.1, 0.008, 0.01), material(0xffdca8, 0.55, { emissive: 0xffd08a, emissiveIntensity: 0.2 }), 0.32, 1.16, -0.23);
      S(cylGeo(0.045, 0.045, 0.24, 10), metal, 0.05, 0.93, -0.3);
      S(cylGeo(0.18, 0.2, 0.05, 12), metal, 0.05, 0.84, -0.3);
      S(roundedGeo(0.72, 0.045, 0.25, 0.03), light, 0.05, 0.86, 0.28);
      // R6F: director desk lip trimmed so Box3(desk).maxZ leaves a 0.16–0.22m chair gap.
      if (director) {
        S(roundedGeo(0.72, 0.14, 0.04, 0.02), material(0xc9a76a, 0.45, { metalness: 0.35 }), 0, 0.91, 0.73);
        S(roundedGeo(0.6, 0.04, 0.01, 0.004), material(0xfff2d1, 0.7, { emissive: 0xffe0a0, emissiveIntensity: 0.2 }), 0, 0.91, 0.755);
        S(roundedGeo(0.36, 0.018, 0.01, 0.004), material(0x5b432f, 0.8), -0.1, 0.88, 0.757);
        S(roundedGeo(1.5, 0.02, 0.22, 0.01), material(0x7d5b42, 0.86), 0, 0.87, 0.72);
      }
      // Dây chạy ra sau monitor, không cắt bàn phím.
      S(roundedGeo(0.012, 0.012, 0.34, 0.004), material(0x35435a, 0.85), 0.05, 0.96, -0.06);
      S(roundedGeo(0.012, 0.012, 0.16, 0.004), material(0x35435a, 0.85), 0.28, 0.82, -0.29, 0, 0.5);
      S(roundedGeo(0.022, 0.014, 0.012, 0.004), material(0x8fd8c6, 0.5, { emissive: 0x2aa5a0, emissiveIntensity: 0.25 }), 0.4, 1.06, -0.255);
      // Cốc: đáy chạm mặt bàn y=.84, quai nhỏ hơn thân.
      S(cylGeo(0.075, 0.085, 0.16, 12), material(0xf2f5f7, 0.55), 0.92, 0.94, 0.22);
      S(roundedGeo(0.13, 0.012, 0.13, 0.01), material(0xe9e3d4, 0.8), 0.92, 0.842, 0.22);
      S(torusGeo(0.06, 0.016), material(0xf2f5f7, 0.55), 1.03, 0.94, 0.22, 0, Math.PI / 2);
      // Đồ theo role (leader / ba / architect / dev / qa).
      if (role === 0) {
        S(roundedGeo(0.52, 0.035, 0.38, 0.04), teal, -0.92, 0.87, -0.18, 0, 0.08);
        S(roundedGeo(0.46, 0.025, 0.3, 0.03), paper, -0.92, 0.9, -0.18, 0, 0.08);
        S(cylGeo(0.035, 0.035, 0.34, 8), blue, 1.08, 0.96, -0.18, 0, 0, Math.PI / 2);
        S(roundedGeo(0.34, 0.06, 0.22, 0.03), material(0xe9d9bd, 0.88), 1.05, 0.87, 0.36);
      } else if (role === 1) {
        for (let i = 0; i < 3; i += 1) {
          S(roundedGeo(0.2, 0.016, 0.2, 0.02), material(noteColors[i] ?? 0xffffff, 0.9), -0.98 + i * 0.22, 0.88 + i * 0.002, -0.32, 0, 0, (i - 1) * 0.05);
        }
        S(roundedGeo(0.52, 0.34, 0.025, 0.04), material(0x415068, 0.5), 0.72, 1.03, -0.32, 0.12);
        S(roundedGeo(0.44, 0.26, 0.012, 0.02), teal, 0.72, 1.03, -0.3, 0.12);
        S(roundedGeo(0.58, 0.035, 0.4, 0.03), paper, -0.72, 0.85, 0.42, 0, -0.14);
      } else if (role === 2) {
        S(cylGeo(0.055, 0.055, 0.62, 10), material(0xdfc08a, 0.85), -1.0, 0.9, -0.24, 0, 0, Math.PI / 2);
        S(roundedGeo(0.56, 0.02, 0.38, 0.02), material(0xbfe3f5, 0.8), -0.66, 0.86, -0.24, 0, 0.12);
        for (let i = 0; i < 2; i += 1) S(roundedGeo(0.3, 0.022, 0.018, 0.01), blue, -0.66, 0.88, -0.32 + i * 0.16, 0, 0.12);
        S(roundedGeo(0.38, 0.05, 0.26, 0.03), material(0xdcd2f7, 0.8), 1.0, 0.87, 0.34);
      } else if (role === 3) {
        S(roundedGeo(0.72, 0.42, 0.05, 0.05), material(0x35445b, 0.6), 0.72, 1.18, -0.38, -0.1);
        S(roundedGeo(0.64, 0.34, 0.012, 0.03), material(0xa7e0da, 0.35, { emissive: 0x2c6663, emissiveIntensity: 0.3 }), 0.72, 1.18, -0.35, -0.1);
        S(cylGeo(0.055, 0.055, 0.03, 10), ink, 1.18, 0.96, 0.28);
        S(roundedGeo(0.24, 0.035, 0.16, 0.03), paper, -0.98, 0.87, 0.34, 0, 0.2);
      } else {
        S(roundedGeo(0.62, 0.04, 0.44, 0.03), paper, -0.96, 0.87, 0.32, 0, -0.12);
        for (let i = 0; i < 3; i += 1) S(roundedGeo(0.42, 0.012, 0.026, 0.01), ink, -0.96, 0.9, 0.22 + i * 0.1, 0, -0.12);
        S(torusGeo(0.16, 0.035), material(0xf2f5f7, 0.75), 1.1, 1.02, 0.28, Math.PI / 2);
        S(roundedGeo(0.22, 0.05, 0.16, 0.03), teal, 1.1, 0.87, 0.28);
      }
      // Đèn bàn + vệt sáng + lịch để bàn.
      S(cylGeo(0.13, 0.15, 0.035, 12), metal, -1.12, 0.87, 0.12);
      S(cylGeo(0.025, 0.035, 0.3, 8), material(0x64758a, 0.45), -1.12, 1.03, 0.12);
      S(cylGeo(0.05, 0.16, 0.13, 12), material(0xe7c9a2, 0.7), -1.12, 1.23, 0.12);
      S(cylGeo(0.14, 0.14, 0.012, 12), material(0xffdca8, 0.55, { emissive: 0xffd08a, emissiveIntensity: 0.55 }), -1.12, 1.17, 0.12);
      S(roundedGeo(0.32, 0.006, 0.26, 0.01), material(0xffe9b0, 0.95, { transparent: true, opacity: 0.24, emissive: 0xffd08a, emissiveIntensity: 0.3 }), -1.12, 0.855, 0.3);
      S(roundedGeo(0.26, 0.02, 0.18, 0.02), material(0xe9e3d4, 0.9), -0.1, 0.86, 0.42, 0, 0.1);
      S(roundedGeo(0.2, 0.012, 0.12, 0.01), material(noteColors[role % noteColors.length] ?? 0xffffff, 0.9), -0.1, 0.875, 0.42, 0, 0.1);
      for (let i = 0; i < 3; i += 1) S(roundedGeo(0.4, 0.006, 0.012, 0.005), ink, -0.72, 0.872, 0.4 + i * 0.07, 0, -0.14);
      // Khe hở + 2 bút + contact highlight mềm trên mặt bàn.
      S(roundedGeo(1.9, 0.04, 0.07, 0.02), material(0x7b5940, 0.9), 0, 0.66, -0.56);
      S(cylGeo(0.014, 0.014, 0.26, 7), ink, -0.5, 0.865, -0.34, 0, 0, Math.PI / 2);
      S(cylGeo(0.014, 0.014, 0.26, 7), blue, -0.44, 0.865, -0.34, 0, 0, Math.PI / 2);
      S(roundedGeo(2.5, 0.006, 1.1, 0.02), material(0xffffff, 0.95, { transparent: true, opacity: 0.08, depthWrite: false }), 0, 0.847, 0);
      const chairPos = P(0, 0, DIRECTOR_SEAT_Z);
      officeChair(staticAdd, chairPos[0], chairPos[2], rot, DESK_ROLE_COLORS[role], 'task');
    };
    DESK_SLOTS.forEach(([x, z], index) => {
      desk(x, z, 0, index === 0 ? 0x8f6448 : 0xd9ac78, index, index === 0);
    });
    // Meeting corner, printer, files, water, cork board, clock.
    staticAdd(cylGeo(1.05, 1.05, 0.05, 20), material(0xd5e7dc, 0.92), -5.1, 0.045, 4.05);
    staticAdd(cylGeo(0.08, 0.08, 0.52, 10), material(0xa97e56, 0.8), -5.1, 0.31, 4.05);
    staticAdd(cylGeo(0.7, 0.76, 0.1, 18), material(0xe7c07f, 0.76), -5.1, 0.64, 4.05);
    for (const ang of [-0.7, 0.9, 3.5]) {
      const cx = -5.1 + Math.cos(ang) * 1.45, cz = 4.05 + Math.sin(ang) * 1.45;
      officeChair(staticAdd, cx, cz, -ang, 0x7f9ec0, 'guest');
    }
    // Printer: dây nguồn → ổ cắm, 3 nút, khe giấy + giấy nhô.
    sBox(1.65, 0.82, 0.72, 6.85, 0.42, 1.15, 0xa8b9c8, 0.08);
    sBox(1.45, 0.1, 0.62, 6.85, 0.93, 1.15, 0xf2f5f7, 0.04);
    sBox(1.05, 0.48, 0.52, 6.85, 1.22, 1.14, 0xe8edf2, 0.07);
    sBox(0.9, 0.02, 0.06, 6.85, 1.48, 1.14, 0x64758a, 0.01);
    sBox(0.86, 0.018, 0.3, 6.85, 1.49, 1.02, 0xfdf7e9, 0.01);
    for (let i = 0; i < 3; i += 1) staticAdd(cylGeo(0.026, 0.026, 0.012, 8), material(noteColors[i] ?? 0xffffff, 0.6), 6.55 + i * 0.16, 1.24, 0.86);
    sBox(0.012, 0.012, 0.5, 7.5, 0.12, 0.92, 0x35435a, 0.004);
    sBox(0.22, 0.16, 0.05, 7.62, 0.09, 0.68, 0xfaf6ec, 0.02);
    sBox(1.5, 2.15, 0.55, 7.18, 1.08, -2.35, 0xc69b6d, 0.07);
    for (const y of [0.4, 0.95, 1.5]) {
      sBox(1.24, 0.06, 0.5, 7.18, y, -2.02, 0xe0bd8e, 0.02);
      for (let i = 0; i < 4; i += 1) sBox(0.16, 0.32, 0.32, 6.72 + i * 0.3, y + 0.2, -2.02, noteColors[i] ?? 0xffffff, 0.02);
    }
    sBox(0.62, 0.96, 0.62, -7.15, 0.49, 4.35, 0xf1f4f7, 0.08);
    staticAdd(cylGeo(0.28, 0.32, 0.56, 14), material(0x9ed7d2, 0.38, { transparent: true, opacity: 0.82 }), -7.15, 1.27, 4.35);
    sBox(2.3, 1.5, 0.08, -7.86, 3.15, -1.1, 0xd9a974, 0.06, Math.PI / 2);
    staticAdd(cylGeo(0.4, 0.4, 0.07, 20), material(0xfffaf0, 0.7), -0.45, 3.85, -5.24, Math.PI / 2);
    // Ảnh treo tường phải, rèm cửa, thảm 2 lớp + thảm nhỏ, dây cáp/ổ cắm.
    sBox(1.3, 0.95, 0.05, 4.9, 3.1, -5.32, 0xb8895e, 0.06);
    sBox(1.12, 0.78, 0.02, 4.9, 3.1, -5.28, 0xddeed9, 0.03);
    staticAdd(icoGeo(0.2, 0), material(0x63b47a, 0.85), 4.7, 3.08, -5.26);
    sBox(0.18, 2.4, 0.05, -6.5, 3.0, -5.22, 0xe8c79c, 0.03);
    sBox(0.18, 2.4, 0.05, -2.8, 3.0, -5.22, 0xe8c79c, 0.03);
    staticAdd(cylGeo(1.35, 1.35, 0.012, 24), material(0xb9d3c4, 0.92), 1.4, 0.018, 2.4);
    staticAdd(cylGeo(1.05, 1.05, 0.014, 24), material(0xe4d3b0, 0.92), 1.4, 0.026, 2.4);
    sBox(0.9, 0.012, 0.6, -6.2, 0.02, 0.8, 0xcbb69c, 0.02);
    for (let i = 0; i < 3; i += 1) staticAdd(cylGeo(0.012, 0.012, 0.3, 6), material(0x35435a, 0.85), 7.45 + i * 0.1, 0.015, -1.2, 0, 0, Math.PI / 2);
    sBox(0.22, 0.16, 0.05, 7.68, 0.09, -1.2, 0xfaf6ec, 0.02);
    // Đèn trần + chùm + vệt sáng.
    staticAdd(cylGeo(0.018, 0.018, 0.9, 8), material(0x64758a, 0.5), 1.2, 4.55, 0.4);
    staticAdd(cylGeo(0.05, 0.42, 0.3, 14), material(0xe7c9a2, 0.72), 1.2, 3.95, 0.4);
    staticAdd(cylGeo(0.36, 0.36, 0.014, 14), material(0xffe9b0, 0.55, { emissive: 0xffd08a, emissiveIntensity: 0.45 }), 1.2, 3.8, 0.4);
    staticAdd(cylGeo(1.5, 1.5, 0.01, 24), material(0xffe9b0, 0.95, { transparent: true, opacity: 0.09, depthWrite: false }), 1.2, 0.035, 0.4);
    // Bàn phụ góc họp (sổ + cốc), tủ thấp + 3 hộp, vali có tay kéo/bánh xe.
    sBox(1.2, 0.06, 0.75, -3.1, 0.72, 3.72, 0xd9ac78, 0.05);
    for (const lx of [-0.48, 0.48]) for (const lz of [-0.26, 0.26]) sBox(0.07, 0.68, 0.07, -3.1 + lx, 0.35, 3.72 + lz, 0x936a47, 0.02);
    sBox(0.42, 0.03, 0.3, -3.3, 0.765, 3.7, 0xfdf7e9, 0.02);
    staticAdd(cylGeo(0.06, 0.07, 0.13, 10), material(0xf2f5f7, 0.55), -2.85, 0.82, 3.72);
    sBox(1.7, 0.9, 0.8, -4.4, 0.45, 4.75, 0xc69b6d, 0.06);
    for (let i = 0; i < 3; i += 1) sBox(0.46, 0.26, 0.6, -4.95 + i * 0.55, 1.03, 4.75, noteColors[i] ?? 0xffffff, 0.03);
    staticAdd(cylGeo(0.18, 0.2, 0.3, 8), material(0xc47a54, 0.85), -5.05, 1.13, 4.75);
    staticAdd(icoGeo(0.26, 1), material(0x63b47a, 0.88), -5.05, 1.4, 4.75, 0.2, 0, 0.14);
    sBox(0.8, 0.42, 0.66, -2.2, 0.24, 4.82, 0x64758a, 0.06);
    for (const lx of [-0.25, 0.25]) staticAdd(cylGeo(0.07, 0.07, 0.06, 8), material(0x445266, 0.72), -2.2 + lx, 0.05, 4.82);
    sBox(0.05, 0.62, 0.05, -2.2, 0.62, 4.82, 0xa8b9c8, 0.02);
    sBox(0.2, 0.05, 0.05, -2.2, 0.94, 4.82, 0xa8b9c8, 0.02);
    // Bể cá nước: chân đỡ, khung, nước trong + phản chiếu, sỏi, cây nước, phụ kiện.
    const TANK = { x: 6.9, y: 1.62, z: -1.0, w: 1.5, h: 0.72, d: 0.62 };
    sBox(1.62, 0.08, 0.72, TANK.x, 1.2, TANK.z, 0x8fa5b8, 0.04);
    for (const sx of [-0.68, 0.68]) for (const sz of [-0.26, 0.26]) sBox(0.08, 1.2, 0.08, TANK.x + sx, 0.6, TANK.z + sz, 0x64758a, 0.02);
    sBox(TANK.w, 0.06, TANK.d, TANK.x, TANK.y - TANK.h / 2, TANK.z, 0x6f8aa3, 0.04);
    sBox(TANK.w, 0.06, TANK.d, TANK.x, TANK.y + TANK.h / 2, TANK.z, 0x9fc6c8, 0.03);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) sBox(0.055, TANK.h, 0.055, TANK.x + sx * TANK.w / 2, TANK.y, TANK.z + sz * TANK.d / 2, 0x7f9ec0, 0.02);
    sBox(TANK.w - 0.1, TANK.h - 0.1, TANK.d - 0.06, TANK.x, TANK.y, TANK.z + 0.01, 0x74d3d8, 0.05, 0, 0.16);
    staticAdd(roundedGeo(TANK.w - 0.16, 0.018, TANK.d - 0.1, 0.01), material(0xd8fbf7, 0.1, { transparent: true, opacity: 0.62, emissive: 0x9ed7d2, emissiveIntensity: 0.4 }), TANK.x, TANK.y + TANK.h / 2 - 0.04, TANK.z + 0.02);
    for (let i = 0; i < 3; i += 1) staticAdd(roundedGeo(TANK.w - 0.2 - i * 0.06, 0.01, 0.035, 0.005), material(0xffffff, 0.1, { transparent: true, opacity: 0.16, emissive: 0xffffff, emissiveIntensity: 0.15 }), TANK.x, TANK.y + 0.12 + i * 0.13, TANK.z + TANK.d / 2 - 0.02);
    for (let i = 0; i < 11; i += 1) staticAdd(sphereGeo(0.055 + (i % 3) * 0.012, 7, 5), material(i % 2 ? 0xe9d9bd : 0xb9c9ae, 0.95), TANK.x - 0.58 + (i % 6) * 0.22, TANK.y - 0.29, TANK.z - 0.12 + (i % 3) * 0.1);
    for (const px of [6.42, 7.32]) {
      staticAdd(cylGeo(0.018, 0.025, 0.3, 7), material(0x3f9c76, 0.85), px, TANK.y - 0.12, TANK.z - 0.06);
      for (let k = 0; k < 3; k += 1) staticAdd(icoGeo(0.075 - k * 0.012, 0), material(0x63b47a, 0.82), px + (k - 1) * 0.05, TANK.y + 0.02 + k * 0.05, TANK.z - 0.06, 0.4, 0, 0.3);
    }
    sBox(0.2, 0.26, 0.18, 7.55, 1.65, -0.66, 0x64758a, 0.04);
    staticAdd(cylGeo(0.03, 0.03, 0.3, 6), material(0x8fa5b8, 0.6), 7.55, 1.86, -0.66);
    staticAdd(cylGeo(0.012, 0.012, 0.26, 6), material(0x8fd8c6, 0.6), 7.42, 1.78, -0.7, 0, 0, -0.3);
    sBox(0.14, 0.1, 0.14, 6.32, 1.68, -0.66, 0xffd9c9, 0.03);
    staticAdd(cylGeo(0.04, 0.04, 0.06, 8), material(0xe7c9a2, 0.7), 6.32, 1.76, -0.66);
    staticAdd(cylGeo(0.07, 0.09, 0.04, 10), material(0x9ed7d2, 0.4, { emissive: 0x9ed7d2, emissiveIntensity: 0.4 }), 6.95, 2.03, -1.0);
    staticAdd(roundedGeo(1.1, 0.012, 0.34, 0.01), material(0xd8fbf7, 0.1, { transparent: true, opacity: 0.28, emissive: 0x9ed7d2, emissiveIntensity: 0.35 }), TANK.x, 0.26, TANK.z - 0.45);
    // V5: thư viện thấp sát tường, bảng KPI 4 ô, vách QA, quầy cà phê, cây QA.
    sBox(0.55, 0.1, 0.55, -7.25, 0.55, -2.75, 0xb88455, 0.03);
    for (const lx of [-0.22, 0.22]) for (const lz of [-0.2, 0.2]) sBox(0.06, 0.5, 0.06, -7.25 + lx, 0.28, -2.75 + lz, 0x936a47, 0.02);
    for (let i = 0; i < 4; i += 1) sBox(0.13, 0.32, 0.11, -7.25, 0.76, -2.94 + i * 0.12, noteColors[(i + 2) % 5] ?? 0xffffff, 0.02);
    sBox(1.55, 1.05, 0.1, -1.8, 3.35, -5.3, 0xb88455, 0.05);
    sBox(1.38, 0.88, 0.03, -1.8, 3.35, -5.23, 0xfdf7e9, 0.03);
    for (const [x, c] of [[-2.26, 0x63b47a], [-1.87, 0x4668d8], [-1.48, 0xe08a2b], [-1.1, 0x2aa5a0]] as const) {
      sBox(0.22, 0.3, 0.012, x, 3.5, -5.19, c, 0.02);
      sBox(0.16, 0.03, 0.01, x, 3.22, -5.19, 0xb9c9ae, 0.01);
    }
    sBox(1.15, 0.035, 0.012, -1.8, 3.68, -5.19, 0x4668d8, 0.01);
    sBox(1.2, 1.05, 0.09, 1.65, 0.62, 3.05, 0xeadfc9, 0.04);
    sBox(1.2, 0.06, 0.14, 1.65, 1.17, 3.05, 0xb88455, 0.03);
    for (const lx of [-0.5, 0.5]) sBox(0.08, 0.55, 0.12, 1.65 + lx, 0.32, 3.05, 0x936a47, 0.02);
    sBox(0.42, 0.3, 0.02, 1.55, 0.78, 3.0, 0xbfe3f5, 0.02);
    sBox(0.85, 0.78, 0.5, -6.85, 0.39, 1.9, 0xb88455, 0.05);
    sBox(0.92, 0.06, 0.56, -6.85, 0.81, 1.9, 0xe7c07f, 0.03);
    staticAdd(cylGeo(0.13, 0.15, 0.38, 12), material(0x35435a, 0.6), -7.05, 1.03, 1.9);
    staticAdd(cylGeo(0.06, 0.06, 0.08, 10), material(0x2aa5a0, 0.5, { emissive: 0x2aa5a0, emissiveIntensity: 0.3 }), -7.05, 1.26, 1.9);
    for (const [x, z] of [[-6.6, 1.78], [-6.6, 2.02]] as const) staticAdd(cylGeo(0.055, 0.05, 0.1, 10), material(0xfdf7e9, 0.75), x, 0.89, z);
    sBox(0.24, 0.16, 0.18, -6.6, 0.92, 1.9, 0xfdf7e9, 0.02);
    staticAdd(cylGeo(0.08, 0.07, 0.12, 9), material(0xc47a54, 0.85), -0.3, 0.89, 2.25);
    for (let k = 0; k < 3; k += 1) staticAdd(icoGeo(0.09 - k * 0.012, 1), material(k % 2 ? 0x63b47a : 0x88c98f, 0.88), -0.3 + (k - 1) * 0.04, 0.99 + k * 0.04, 2.25, 0.3, k * 0.4, 0.2);

    for (const bucket of staticBuckets.values()) {
      const merged = mergeGeometries(bucket.geo, false);
      if (!merged) continue;
      remember(merged);
      const mesh = new THREE.Mesh(merged, bucket.mat);
      mesh.receiveShadow = !reducedMotion;
      scene.add(mesh);
      bucket.geo.forEach((g) => g.dispose());
    }
    staticBuckets.clear();

    // 4 cá + 4 bọt: animate trong rAF, ẩn khi camera xa > 22 (active culling).
    const fishGroup = new THREE.Group();
    scene.add(fishGroup);
    const fish: Array<{ group: THREE.Group; tail: THREE.Mesh; phase: number; speed: number; baseY: number; z: number }> = [];
    const fishPalettes = [[0xffb26b, 0xff8f5c], [0x6fb7e8, 0x2f7fb0], [0xff8f9c, 0xc75e74], [0xffd980, 0xd2a63f]];
    for (let i = 0; i < 4; i += 1) {
      const palette = fishPalettes[i] ?? fishPalettes[0]!;
      const bodyMat = material(palette[0] ?? 0xffb26b, 0.42, { emissive: palette[1] ?? 0xff8f5c, emissiveIntensity: 0.3 });
      const bellyMat = material(0xfff3d8, 0.5, { emissive: 0xffdca8, emissiveIntensity: 0.18 });
      const g = new THREE.Group();
      const body = new THREE.Mesh(sphereGeo(0.12, 12, 8), bodyMat);
      body.scale.set(1.6, 0.9, 0.75);
      const belly = new THREE.Mesh(sphereGeo(0.085, 10, 7), bellyMat);
      belly.scale.set(1.35, 0.55, 0.5); belly.position.set(0.01, -0.04, 0.045);
      const tail = new THREE.Mesh(icoGeo(0.1, 0), bodyMat);
      tail.position.x = -0.2; tail.scale.set(1.5, 0.95, 0.18);
      const fin = new THREE.Mesh(icoGeo(0.055, 0), bodyMat);
      fin.position.set(-0.02, 0.085, 0); fin.scale.set(0.9, 0.7, 0.22);
      const eye = new THREE.Mesh(sphereGeo(0.024, 7, 6), material(0x1c2734, 0.35));
      eye.position.set(0.14, 0.04, 0.085);
      g.add(body, belly, tail, fin, eye);
      fishGroup.add(g);
      fish.push({ group: g, tail, phase: i * 1.7, speed: 0.28 + i * 0.07, baseY: TANK.y - 0.08 + (i % 3) * 0.09, z: TANK.z - 0.06 + (i % 2) * 0.1 });
    }
    const bubbles: Array<{ mesh: THREE.Mesh; seed: number; x: number; z: number }> = [];
    const bubbleMat = remember(new THREE.MeshBasicMaterial({ color: 0xe6ffff, transparent: true, opacity: 0.55, depthWrite: false }));
    for (let i = 0; i < 4; i += 1) {
      const mesh = new THREE.Mesh(sphereGeo(0.022 + i * 0.004, 6, 5), bubbleMat);
      fishGroup.add(mesh);
      bubbles.push({ mesh, seed: i * 0.37, x: TANK.x - 0.45 + i * 0.28, z: TANK.z - 0.02 });
    }
    const tankCenter = new THREE.Vector3(TANK.x, TANK.y, TANK.z);
    const animateTank = (time: number) => {
      fishGroup.visible = camera.position.distanceTo(tankCenter) <= 22;
      if (!fishGroup.visible) return;
      for (const f of fish) {
        const phase = time * f.speed + f.phase;
        f.group.position.set(TANK.x + Math.sin(phase) * 0.52, f.baseY + Math.sin(time * 1.3 + f.phase) * 0.045, f.z);
        f.group.rotation.y = Math.cos(phase) >= 0 ? 0 : Math.PI;
        f.tail.rotation.y = Math.sin(time * 7 + f.phase) * 0.55;
      }
      for (const b of bubbles) {
        const t = (time * 0.35 + b.seed) % 1;
        b.mesh.position.set(b.x + Math.sin(time * 2 + b.seed) * 0.02, TANK.y - 0.28 + t * 0.55, b.z);
      }
    };

    // V5 ambience: 4 leaves + 8 dust motes, culled by camera distance; no shaders.
    const leaves = new THREE.Group();
    const dust = new THREE.Group();
    scene.add(leaves, dust);
    const leafMat = material(0x63b47a, 0.88);
    const leafGeo = icoGeo(0.3, 1);
    const leafSeeds: Array<{ mesh: THREE.Mesh; baseY: number; seed: number }> = [];
    for (const [x, y, z, scale] of [[7.35, 1.72, 3.4, 1], [6.9, 1.85, 3.5, 0.8], [7.15, 1.95, 3.4, 0.7], [-7.25, 2.5, -2.0, 0.8]] as const) {
      const mesh = new THREE.Mesh(leafGeo, leafMat);
      mesh.position.set(x, y, z);
      mesh.scale.setScalar(scale);
      leaves.add(mesh);
      leafSeeds.push({ mesh, baseY: y, seed: x + z });
    }
    const dustMat = material(0xfff3d0, 0.75, { transparent: true, opacity: 0.45, emissive: 0xffdca8, emissiveIntensity: 0.2, depthWrite: false });
    const dustGeo = sphereGeo(0.018, 5, 4);
    const dustSeeds: Array<{ mesh: THREE.Mesh; x: number; y: number; seed: number }> = [];
    for (let i = 0; i < 8; i += 1) {
      const mesh = new THREE.Mesh(dustGeo, dustMat);
      const x = -4.5 + (i % 4) * 0.7, y = 1.4 + (i % 3) * 0.6, seed = i * 0.8;
      mesh.position.set(x, y, -4.3);
      dust.add(mesh);
      dustSeeds.push({ mesh, x, y, seed });
    }
    const leafAnchor = new THREE.Vector3(7.1, 1.8, 3.4);
    const dustAnchor = new THREE.Vector3(-3.6, 1.8, -4.3);
    const animateAmbience = (time: number, hour: number) => {
      leaves.visible = camera.position.distanceTo(leafAnchor) <= 24;
      dust.visible = hour < 17 && camera.position.distanceTo(dustAnchor) <= 18;
      if (leaves.visible) for (const leaf of leafSeeds) {
        leaf.mesh.rotation.z = Math.sin(time * 0.9 + leaf.seed) * 0.16;
        leaf.mesh.position.y = leaf.baseY + Math.sin(time * 1.2 + leaf.seed) * 0.04;
      }
      if (dust.visible) for (const mote of dustSeeds) {
        mote.mesh.position.set(mote.x + Math.sin(time * 0.4 + mote.seed) * 0.3, mote.y + Math.sin(time * 0.3 + mote.seed) * 0.2, -4.3);
      }
    };

    const skinMat = material(0xf4c9a6, 0.82);
    const hairMat = material(0x3d3546, 0.88);
    const darkMat = material(0x40506b, 0.82);
    const whiteMat = material(0xfbf7ef, 0.86);
    const cheekMat = material(0xef9b96, 0.9);
    const shoeMat = material(0x303a4c, 0.82);
    const torsoGeo = cached('capsule-torso', () => new THREE.CapsuleGeometry(0.3, 0.5, 4, 8));
    const headGeo = sphereGeo(0.32, 14, 10);
    const hairGeo = sphereGeo(0.335, 14, 8, Math.PI * 2, Math.PI / 2);
    const eyeGeo = sphereGeo(0.035, 8, 6);
    const browGeo = roundedGeo(0.075, 0.014, 0.014, 0.006);
    const cheekGeo = sphereGeo(0.042, 8, 6);
    const limbGeo = cached('capsule-limb', () => new THREE.CapsuleGeometry(0.085, 0.4, 3, 6));
    const legGeo = cached('capsule-leg', () => new THREE.CapsuleGeometry(0.1, 0.44, 3, 6));
    const paperGeo = roundedGeo(0.34, 0.025, 0.26, 0.02);
    const mugGeo = cylGeo(0.075, 0.075, 0.16, 10);
    const shadowGeo = cached('contact-shadow', () => new THREE.CircleGeometry(0.42, 16));
    const shadowMat = remember(new THREE.MeshBasicMaterial({ color: 0x4c3a28, transparent: true, opacity: 0.14, depthWrite: false }));
    const runtimes = new Map<string, AgentRuntime>();
    let seatMap: SeatMap = {};
    const projectVec = new THREE.Vector3();
    const bubbleVec = new THREE.Vector3();
    interface BadgeItem {
      runtime: AgentRuntime;
      x: number;
      desiredTop: number;
      boxW: number;
      boxH: number;
      bubbleX: number;
      bubbleY: number;
    }
    const badgeItems: BadgeItem[] = [];
    const xOverlap = (a: BadgeItem, b: BadgeItem): boolean =>
      a.x - a.boxW / 2 - 4 < b.x + b.boxW / 2 && a.x + a.boxW / 2 + 4 > b.x - b.boxW / 2;
    /** R6F: collective layout — sort by projected top/x/id, then pick the nearest free slot. */
    const layoutBadges = (h: number) => {
      const placed: Array<BadgeItem & { top: number }> = [];
      const items = badgeItems.slice().sort((a, b) =>
        a.desiredTop - b.desiredTop || a.x - b.x || a.runtime.id.localeCompare(b.runtime.id));
      for (const item of items) {
        const lo = 6;
        const hi = Math.max(lo, h - item.boxH - 6);
        const desired = Math.max(lo, Math.min(hi, item.desiredTop));
        const fits = (y: number) => y >= lo - 0.5 && y <= hi + 0.5 && !placed.some((other) =>
          xOverlap(item, other) && y < other.top + other.boxH + 4 && y + item.boxH + 4 > other.top);
        const candidates = [desired];
        for (const other of placed) if (xOverlap(item, other)) {
          candidates.push(other.top - item.boxH - 7, other.top + item.boxH + 7);
        }
        candidates.sort((p, q) => Math.abs(p - desired) - Math.abs(q - desired));
        let top = candidates.map((c) => Math.max(lo, Math.min(hi, c))).find(fits);
        if (top === undefined) {
          top = Math.min(hi, placed.reduce((max, other) =>
            xOverlap(item, other) ? Math.max(max, other.top + other.boxH + 7) : max, lo));
          while (!fits(top) && top < hi) top += 1;
        }
        const badgeBottom = top + item.boxH;
        placed.push({ ...item, top });
        item.runtime.badge.style.transform = `translate(-50%,-100%) translate(${item.x}px,${badgeBottom}px)`;
        const by = Math.min(Math.max(item.bubbleY, badgeBottom + 38), h - 6);
        item.runtime.bubble.style.transform = `translate(-50%,-100%) translate(${item.bubbleX}px,${by}px)`;
      }
      badgeItems.length = 0;
    };

    const createRuntime = (agent: GameAgentView, index: number): AgentRuntime => {
      const root = new THREE.Group();
      const spot = IDLE_SPOTS[index % IDLE_SPOTS.length] ?? IDLE_SPOTS[0]!;
      root.position.set(spot[0], 0, spot[1]);
      scene.add(root);
      const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = root) => {
        const mesh = new THREE.Mesh(geo, mat);
        mesh.position.set(x, y, z);
        mesh.castShadow = !reducedMotion;
        parent.add(mesh);
        return mesh;
      };
      const shirtMat = material(new THREE.Color(agent.color).getHex(), 0.76);
      const torso = add(torsoGeo, shirtMat, 0, 1.02, 0);
      const head = add(headGeo, skinMat, 0, 1.66, 0);
      add(hairGeo, hairMat, 0, 1.7, -0.015);
      const eyes = [add(eyeGeo, darkMat, -0.115, 1.68, 0.29), add(eyeGeo, darkMat, 0.115, 1.68, 0.29)];
      add(cheekGeo, cheekMat, -0.2, 1.58, 0.25);
      add(cheekGeo, cheekMat, 0.2, 1.58, 0.25);
      const brows = [add(browGeo, darkMat, -0.115, 1.76, 0.29), add(browGeo, darkMat, 0.115, 1.76, 0.29)];
      const mouth = add(sphereGeo(0.055, 8, 6), material(0xb86660, 0.85), 0, 1.55, 0.3);
      mouth.scale.set(1, 0.45, 0.35);
      const mouthOpen = add(sphereGeo(0.05, 8, 6), material(0x8f4c55, 0.9), 0, 1.56, 0.3);
      mouthOpen.scale.set(0.8, 0.9, 0.3);
      mouthOpen.visible = false;
      const armL = new THREE.Group();
      const armR = new THREE.Group();
      armL.position.set(-0.35, 1.3, 0);
      armR.position.set(0.35, 1.3, 0);
      root.add(armL, armR);
      add(limbGeo, skinMat, 0, -0.22, 0, armL);
      add(limbGeo, skinMat, 0, -0.22, 0, armR);
      const legL = new THREE.Group();
      const legR = new THREE.Group();
      legL.position.set(-0.15, 0.66, 0);
      legR.position.set(0.15, 0.66, 0);
      root.add(legL, legR);
      add(legGeo, darkMat, 0, -0.28, 0, legL);
      add(legGeo, darkMat, 0, -0.28, 0, legR);
      add(roundedGeo(0.2, 0.1, 0.26, 0.04), shoeMat, 0, -0.55, 0.06, legL);
      add(roundedGeo(0.2, 0.1, 0.26, 0.04), shoeMat, 0, -0.55, 0.06, legR);
      const papers = new THREE.Group();
      papers.position.set(0, 1.06, 0.34);
      add(paperGeo, whiteMat, 0, 0, 0, papers);
      add(paperGeo, material(0xffe3a8, 0.9), 0.02, 0.03, -0.01, papers);
      papers.visible = false;
      root.add(papers);
      const keyboard = add(roundedGeo(0.5, 0.03, 0.18, 0.02), material(0x35435a, 0.7), 0, 0.86, 0.52);
      keyboard.visible = false;
      const mug = add(mugGeo, material(0xf6f1e7, 0.6), 0.3, 1.06, 0.33);
      mug.visible = false;
      const contact = new THREE.Mesh(shadowGeo, shadowMat);
      contact.rotation.x = -Math.PI / 2;
      contact.position.y = 0.018;
      root.add(contact);
      const badge = document.createElement('div');
      badge.className = 'ai-office-game__tag';
      badge.title = `Mở hội thoại team của ${agent.name}`;
      const badgeInitial = document.createElement('b');
      badgeInitial.style.background = agent.color;
      badgeInitial.textContent = agent.initials;
      const badgeLabel = document.createElement('span');
      badge.append(badgeInitial, badgeLabel);
      overlay.appendChild(badge);
      const bubble = document.createElement('div');
      bubble.className = 'ai-office-game__bubble';
      // State owner: Every visible agent starts with a real bubble; setAction only updates it.
      bubble.textContent = `💬 ${IDLE_LINES[index % IDLE_LINES.length] ?? IDLE_LINES[0]!}`;
      overlay.appendChild(bubble);
      const fx = document.createElement('div');
      fx.className = 'ai-office-game__fx';
      overlay.appendChild(fx);
      const runtime: AgentRuntime = {
        id: agent.id, name: agent.name, role: agent.role, color: agent.color, initials: agent.initials,
        isLead: agent.isLead === true,
        ...(agent.teamId ? { teamId: agent.teamId } : {}),
        root, torso, head, armL, armR, legL, legR, papers, keyboard, mug,
        eyes, brows, mouth, mouthOpen, blinkUntil: 0,
        badge, badgeInitial, badgeLabel, bubble,
        followUps: [], state: 'idle', progress: 0, target: spot, pathIndex: 1,
        sitPhase: 0, sitUntil: 0, standUntil: 0, roamIndex: 1,
        act: 'rest', actUntil: 5 + index, phase: index * 1.13,
        idleLine: IDLE_LINES[index % IDLE_LINES.length] ?? IDLE_LINES[0]!,
        tagKey: '',
        fx, fxUntil: 0, lastFxState: null,
      };
      badge.addEventListener('click', () => {
        const current = runtimes.get(agent.id) ?? runtime;
        openAgentChatRef.current(current, current.active?.task);
      });
      badge.addEventListener('mouseenter', () => setHoverAgentId(agent.id));
      badge.addEventListener('mouseleave', () => setHoverAgentId(null));
      return runtime;
    };

    const currentTool = (runtime: AgentRuntime): string => {
      const tools = runtime.active?.tools.length ? runtime.active.tools : ['file_read', 'file_write', 'generate_file'];
      return tools[Math.floor(runtime.progress / 34) % tools.length] ?? tools[0]!;
    };
    const actionsFor = (runtime: AgentRuntime): readonly string[] => {
      if (runtime.state === 'working') return CATEGORY_ACTION[runtime.active?.category ?? 'code'];
      if (runtime.state === 'sitting') return ['sit'];
      if (runtime.state === 'walking') return ['walk', 'carry', 'wave'];
      return ['rest', 'stretch', 'roam', 'read', 'chat', 'window'];
    };
    const bubbleText = (runtime: AgentRuntime): string => {
      if (runtime.state === 'working') return `🛠 ${currentTool(runtime)}`;
      if (runtime.state === 'sitting') return `🪑 ${ACTION_LINE[runtime.act] ?? 'ngồi vào ghế'}`;
      if (runtime.state === 'walking') return `🚶 ${ACTION_LINE[runtime.act] ?? 'đi tới bàn'}`;
      if (runtime.act === 'stand') return `🧍 ${ACTION_LINE[runtime.act]}`;
      return `💬 ${runtime.idleLine}`;
    };
    const setAction = (runtime: AgentRuntime, act: string, now: number) => {
      runtime.act = act;
      runtime.actUntil = now + 5 + (runtime.phase % 3) * 0.7;
      runtime.bubble.textContent = bubbleText(runtime);
    };

    const pose = (runtime: AgentRuntime, time: number, k: number, frozen: boolean) => {
      const t = frozen ? 1.2 : time;
      const phase = t * 7 + runtime.phase;
      let armL = 0, armR = 0, armZ = 0, legL = 0, legR = 0;
      let torsoY = 1.02, headY = 1.66, headX = 0, legZ = 0;
      let papers = false, mug = false, keyboard = false;
      const seated = runtime.state === 'sitting' || runtime.state === 'working';
      if (frozen && runtime.state === 'sitting') runtime.sitPhase = 1;
      if (seated) {
        const seat = seatMap[runtime.id]!;
        const seatTopY = seat.kind === 'meeting' ? 0.5375 : 0.62;
        // CapsuleGeometry(0.3,0.5): half-height .55. Lift only the upper body so the real
        // Box3(torso) bottom lands exactly on the cushion; legs stay grounded (root.y=0).
        const lift = seatTopY - (1.02 - TORSO_HALF);
        runtime.root.position.y = 0;
        runtime.root.rotation.y = dampAngle(runtime.root.rotation.y, seat.facing, k);
        const s = runtime.state === 'sitting' ? Math.max(0, Math.min(1, runtime.sitPhase)) : 1;
        torsoY = 1.02 + lift * s;
        headY = 1.66 + (lift - 0.37) * s;
        legL = -0.42 * s; legR = -0.42 * s;
        legZ = 0.06 * s;
        headX = -0.04 * s + Math.sin(time * 2 + runtime.phase) * 0.015 * s;
        if (runtime.state === 'sitting') {
          armL = -0.52 * s; armR = -0.52 * s;
        } else {
          const tap = Math.sin(phase * 2.1);
          armL = -1.02 + tap * 0.11; armR = -1.02 - tap * 0.11;
          if (runtime.act === 'review' || runtime.act === 'read') { armL = -0.86; armR = -0.86; papers = true; headX = -0.13 + Math.sin(time * 1.7) * 0.05; }
          else if (runtime.act === 'write') { armL = -0.7; armR = -1.14 + Math.sin(phase * 2.4) * 0.1; papers = true; }
          else if (runtime.act === 'talk') { armL = -0.58 + Math.sin(phase) * 0.12; armR = -0.58 - Math.sin(phase) * 0.12; }
          keyboard = runtime.act === 'typing' || runtime.act === 'write';
        }
      } else if (runtime.state === 'walking' || (runtime.state === 'idle' && runtime.act === 'roam')) {
        const swing = Math.sin(phase) * 0.62;
        armL = swing; armR = -swing;
        legL = -swing * 0.72; legR = swing * 0.72;
        torsoY = 1.02 + Math.abs(Math.sin(phase)) * 0.035;
        if (runtime.act === 'carry') { armL = -0.72 + swing * 0.2; armR = -0.72 - swing * 0.2; papers = true; }
        if (runtime.act === 'wave') { armR = -0.4; armZ = -2.25 + Math.sin(phase * 0.8) * 0.28; }
        const p = runtime.state === 'walking'
          ? runtime.path?.[runtime.pathIndex] ?? runtime.target
          : runtime.roamTarget ?? [runtime.root.position.x, runtime.root.position.z];
        runtime.root.rotation.y = dampAngle(runtime.root.rotation.y, Math.atan2(p[0] - runtime.root.position.x, p[1] - runtime.root.position.z), k);
      } else {
        runtime.root.rotation.y = dampAngle(runtime.root.rotation.y, 0.18, k);
        torsoY = 1.02 + Math.sin(t * 1.5 + runtime.phase) * 0.018;
        if (runtime.act === 'rest') { mug = true; armR = -0.95 + Math.sin(t * 1.2) * 0.06; headX = -0.06; }
        if (runtime.act === 'stand') { torsoY += Math.sin(time * 4 + runtime.phase) * 0.025; armL = -0.28; armR = -0.28; }
        if (runtime.act === 'stretch') { armL = -2.35; armR = -2.35; torsoY += Math.sin(phase * 0.5) * 0.03; }
        if (runtime.act === 'chat') { armL = -0.25; armR = -1.05 + Math.sin(phase) * 0.2; headX = Math.sin(phase * 0.8) * 0.06; }
        if (runtime.act === 'window') { armL = -0.35; armR = -0.55; headX = -0.14 + Math.sin(time * 0.8) * 0.05; }
        if (runtime.act === 'wave') { armR = -0.3; armZ = -2.3 + Math.sin(phase * 0.75) * 0.3; }
      }
      const armY = 1.3 - (seated ? 0.26 : 0);
      const armZPos = seated ? 0.14 : 0;
      runtime.armL.position.y = damp(runtime.armL.position.y, armY, k);
      runtime.armR.position.y = damp(runtime.armR.position.y, armY, k);
      runtime.armL.position.z = damp(runtime.armL.position.z, armZPos, k);
      runtime.armR.position.z = damp(runtime.armR.position.z, armZPos, k);
      runtime.armL.rotation.x = damp(runtime.armL.rotation.x, armL, k);
      runtime.armR.rotation.x = damp(runtime.armR.rotation.x, armR, k);
      runtime.armR.rotation.z = damp(runtime.armR.rotation.z, armZ, k);
      runtime.legL.rotation.x = damp(runtime.legL.rotation.x, legL, k);
      runtime.legR.rotation.x = damp(runtime.legR.rotation.x, legR, k);
      runtime.legL.rotation.z = damp(runtime.legL.rotation.z, -legZ, k);
      runtime.legR.rotation.z = damp(runtime.legR.rotation.z, legZ, k);
      runtime.torso.position.y = damp(runtime.torso.position.y, torsoY, k);
      runtime.head.position.y = damp(runtime.head.position.y, headY, k);
      runtime.head.rotation.x = damp(runtime.head.rotation.x, headX, k);
      // V5 expressions: cheap scale/position cues, no morph targets or assets.
      const surprised = !frozen && runtime.act === 'talk';
      const happy = runtime.state === 'working';
      runtime.mouthOpen.visible = surprised;
      runtime.mouth.scale.y = damp(runtime.mouth.scale.y, surprised ? 1.5 : happy ? 0.75 : 0.45, k);
      runtime.mouth.position.y = damp(runtime.mouth.position.y, surprised ? 1.53 : 1.55, k);
      const browY = surprised ? 1.8 : runtime.state === 'working' ? 1.78 : 1.76;
      for (const brow of runtime.brows) brow.position.y = damp(brow.position.y, browY, k);
      if (!frozen && t > runtime.blinkUntil && Math.sin(t * 1.7 + runtime.phase * 3) > 0.985) runtime.blinkUntil = t + 0.16;
      const eyeScale = frozen ? 1 : t < runtime.blinkUntil ? 0.12 : 1;
      for (const eye of runtime.eyes) {
        eye.scale.y = damp(eye.scale.y, eyeScale, Math.min(1, k * 2));
      }
      runtime.papers.visible = papers;
      runtime.keyboard.visible = keyboard;
      runtime.mug.visible = mug;
    };

    const project = (runtime: AgentRuntime, timeMs: number) => {
      const w = Math.max(stage.clientWidth, 1), h = Math.max(stage.clientHeight, 1);
      projectVec.set(runtime.root.position.x, 2.28, runtime.root.position.z).project(camera);
      const visible = projectVec.z < 1 && projectVec.x > -1.15 && projectVec.x < 1.15 && projectVec.y > -1.15 && projectVec.y < 1.15;
      if (!visible) {
        runtime.badge.style.display = 'none';
        runtime.bubble.style.display = 'none';
        runtime.fx.style.display = 'none';
        return;
      }
      // Badge luôn giữ identity (tên thật); action chỉ sống trong bubble/phụ, không thay tên.
      // Hover chỉ highlight (CSS outline); không đổi compact/full — tránh flicker layout/label.
      const full = runtime.isLead || selectedRef.current === runtime.id
        || runtime.active?.runStatus === 'needs-input' || broadcastRef.current;
      const hovered = hoverRef.current === runtime.id;
      const key = `${runtime.name}|${full}|${hovered}`;
      if (key !== runtime.tagKey) {
        runtime.badgeLabel.textContent = runtime.name;
        runtime.badge.classList.toggle('compact', !full);
        runtime.badge.classList.toggle('hovered', hovered);
        runtime.tagKey = key;
      }
      // Set display after the class toggle so compact badges never flash as block for a frame.
      runtime.badge.style.display = runtime.badge.classList.contains('compact') ? 'flex' : 'block';
      runtime.bubble.style.display = 'block';
      const x = Math.max(54, Math.min(w - 54, (projectVec.x * 0.5 + 0.5) * w));
      const bottom = (-projectVec.y * 0.5 + 0.5) * h;
      bubbleVec.set(runtime.root.position.x, 1.32, runtime.root.position.z).project(camera);
      const bx = Math.max(54, Math.min(w - 54, (bubbleVec.x * 0.5 + 0.5) * w));
      const by = (-bubbleVec.y * 0.5 + 0.5) * h;
      badgeItems.push({
        runtime, x, desiredTop: bottom - runtime.badge.offsetHeight,
        boxW: runtime.badge.offsetWidth, boxH: runtime.badge.offsetHeight,
        bubbleX: bx, bubbleY: by,
      });
      const fxVisible = !reducedMotion && runtime.fxUntil > timeMs;
      runtime.fx.style.display = fxVisible ? 'block' : 'none';
      if (fxVisible) runtime.fx.style.transform = `translate(-50%,-100%) translate(${bx}px,${by - 16}px)`;
    };

    const seatPosition = (runtime: AgentRuntime): Position => seatMap[runtime.id]!.pos;

    const arriveAtApproach = (runtime: AgentRuntime, time: number) => {
      // Route may end at an approach point offset from the seat; walk that last leg before
      // sitting. `advanceAlongPath` reports done inside 0.12m, so 0.2m here strands the agent.
      const distToSeat = Math.hypot(
        runtime.target[0] - runtime.root.position.x,
        runtime.target[1] - runtime.root.position.z
      );
      if (distToSeat >= 0.12) {
        runtime.path = [[runtime.root.position.x, runtime.root.position.z], runtime.target];
        runtime.pathIndex = 0;
        return;
      }
      runtime.state = 'sitting';
      runtime.sitPhase = 0;
      runtime.sitFrom = [runtime.root.position.x, runtime.root.position.z];
      runtime.sitUntil = time + SIT_DURATION;
      setAction(runtime, 'sit', time);
      window.__aiOfficeGame?.emitFx(runtime.id, '🪑', 600);
    };

    const finishSit = (runtime: AgentRuntime, time: number) => {
      const seat = seatPosition(runtime);
      // Never snap across the room when a route/seat map changed mid-transition.
      if (Math.hypot(seat[0] - runtime.root.position.x, seat[1] - runtime.root.position.z) > 0.12) {
        runtime.sitFrom = [runtime.root.position.x, runtime.root.position.z];
        runtime.sitUntil = time + SIT_DURATION;
        return;
      }
      runtime.root.position.x = seat[0];
      runtime.root.position.z = seat[1];
      runtime.sitPhase = 1;
      runtime.sitUntil = 0;
      runtime.sitFrom = undefined;
      runtime.state = 'working';
      runtime.progress = Math.max(runtime.progress, 1);
      setAction(runtime, actionsFor(runtime)[0] ?? 'typing', time);
      window.__aiOfficeGame?.emitFx(runtime.id, '⌨', 550);
    };

    const releaseSeat = (runtime: AgentRuntime, time: number) => {
      runtime.standFrom = [runtime.root.position.x, runtime.root.position.z];
      runtime.standTo = [
        runtime.root.position.x - Math.sin(runtime.root.rotation.y) * 0.55,
        runtime.root.position.z - Math.cos(runtime.root.rotation.y) * 0.55,
      ];
      runtime.standPath = pointBlocked(runtime.standTo)
        ? findRoute(runtime.standFrom, runtime.standTo)
        : undefined;
      runtime.standUntil = time + STAND_DURATION;
      runtime.state = 'idle';
      runtime.sitPhase = 0;
      runtime.idleLine = IDLE_LINES[(Math.random() * IDLE_LINES.length) | 0] ?? IDLE_LINES[0]!;
      runtime.roamTarget = undefined;
      setAction(runtime, 'stand', time);
      window.__aiOfficeGame?.emitFx(runtime.id, '🎉', 1200);
    };

    const metrics = { fps: 0, frames: 0, cameraSteps: 0 };
    let fpsFrames = 0;
    let fpsLast = performance.now();
    let lastMs = fpsLast;
    let frameId = 0;
    // Camera intent is accumulated by key events, then eased inside rAF with
    // a clamped dt. No direct angle writes on keydown — rotation stays smooth.
    const keyState = new Set<string>();
    const CAM_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'KeyA', 'KeyD']);
    let yawGoal = 0;
    let yawCurrent = 0;
    const Y_AXIS = new THREE.Vector3(0, 1, 0);
    const camOffset = new THREE.Vector3();
    const syncCameraGoals = () => {
      camOffset.subVectors(camera.position, controls.target);
      yawGoal = yawCurrent = Math.atan2(camOffset.x, camOffset.z);
    };
    syncCameraGoals();
    const updateCameraKeys = (dt: number) => {
      if (keyState.has('ShiftLeft') || keyState.has('ShiftRight')) {
        let px = 0, pz = 0;
        if (keyState.has('ArrowLeft')) px -= 1;
        if (keyState.has('ArrowRight')) px += 1;
        if (keyState.has('ArrowUp')) pz -= 1;
        if (keyState.has('ArrowDown')) pz += 1;
        if (px || pz) {
          const [tx, tz] = clampPanTarget(controls.target.x + px * 4 * dt, controls.target.z + pz * 4 * dt);
          const dx = tx - controls.target.x, dz = tz - controls.target.z;
          controls.target.x = tx; controls.target.z = tz;
          camera.position.x += dx; camera.position.z += dz;
          metrics.cameraSteps += 1;
        }
        return;
      }
      const left = keyState.has('ArrowLeft') || keyState.has('KeyA');
      const right = keyState.has('ArrowRight') || keyState.has('KeyD');
      if (!left && !right) return;
      yawGoal += (left ? 1 : -1) * 1.0 * dt;
      const k = reducedMotion ? 1 : 1 - Math.exp(-dt * 8);
      yawCurrent += (yawGoal - yawCurrent) * k;
      camOffset.subVectors(camera.position, controls.target);
      const currentYaw = Math.atan2(camOffset.x, camOffset.z);
      let delta = yawCurrent - currentYaw;
      while (delta > Math.PI) delta -= Math.PI * 2;
      while (delta < -Math.PI) delta += Math.PI * 2;
      camOffset.applyAxisAngle(Y_AXIS, delta);
      camera.position.copy(controls.target).add(camOffset);
      yawCurrent = currentYaw + delta;
      metrics.cameraSteps += 1;
    };
    let cameraGoal: { pos: THREE.Vector3; target: THREE.Vector3 } | null = null;
    const tick = (ms: number) => {
      frameId = window.requestAnimationFrame(tick);
      if (document.hidden) { lastMs = ms; fpsLast = ms; fpsFrames = 0; return; }
      const dt = Math.min((ms - lastMs) / 1000, 0.05);
      lastMs = ms;
      const time = ms / 1000;
      const k = reducedMotion ? 1 : 1 - Math.exp(-dt * 11);
      if (cameraGoal) {
        const ease = reducedMotion ? 1 : 1 - Math.exp(-dt * 9);
        camera.position.lerp(cameraGoal.pos, ease);
        controls.target.lerp(cameraGoal.target, ease);
        if (camera.position.distanceToSquared(cameraGoal.pos) < 0.0001) {
          camera.position.copy(cameraGoal.pos);
          controls.target.copy(cameraGoal.target);
          cameraGoal = null;
          syncCameraGoals();
        }
      } else updateCameraKeys(dt);
      // Projection must read the camera matrix from THIS frame, after camera easing/drag.
      camera.updateMatrixWorld();
      for (const runtime of runtimes.values()) {
        if (!reducedMotion && runtime.state === 'walking' && runtime.act !== 'wave') {
          const here: Position = [runtime.root.position.x, runtime.root.position.z];
          const advanced = advanceAlongPath(here, runtime.path ?? [runtime.target], runtime.pathIndex);
          runtime.root.position.x = advanced.pos[0];
          runtime.root.position.z = advanced.pos[1];
          runtime.pathIndex = advanced.index;
          if (advanced.done) arriveAtApproach(runtime, time);
        }
        if (!reducedMotion && runtime.state === 'sitting') {
          runtime.sitPhase = runtime.sitUntil > 0 ? Math.max(0, Math.min(1, 1 - (runtime.sitUntil - time) / SIT_DURATION)) : 1;
          if (runtime.sitPhase >= 1 && runtime.sitFrom) {
            const seat = seatPosition(runtime);
            const dist = Math.hypot(seat[0] - runtime.sitFrom[0], seat[1] - runtime.sitFrom[1]);
            const dur = Math.max(0.25, Math.min(1.6, dist / 0.5));
            const p = Math.max(0, Math.min(1, (time - runtime.sitUntil) / dur));
            const e = easeInOut(p);
            const targetX = runtime.sitFrom[0] + (seat[0] - runtime.sitFrom[0]) * e;
            const targetZ = runtime.sitFrom[1] + (seat[1] - runtime.sitFrom[1]) * e;
            const sx = targetX - runtime.root.position.x, sz = targetZ - runtime.root.position.z;
            const slide = Math.hypot(sx, sz);
            if (slide > 0) {
              const step = Math.min(slide, MAXSTEP);
              runtime.root.position.x += sx / slide * step;
              runtime.root.position.z += sz / slide * step;
            }
            if (p >= 1) finishSit(runtime, time);
          }
        }
        if (!reducedMotion && runtime.state === 'idle' && runtime.act === 'stand' && runtime.standFrom && runtime.standTo && time < runtime.standUntil) {
          const p = Math.max(0, Math.min(1, 1 - (runtime.standUntil - time) / STAND_DURATION));
          const e = easeInOut(p);
          const path = runtime.standPath;
          if (path && path.length > 2) {
            const leg = Math.min(path.length - 2, Math.floor(e * (path.length - 1)));
            const a = path[leg]!, b = path[leg + 1]!;
            const local = Math.max(0, Math.min(1, e * (path.length - 1) - leg));
            const [nx, nz] = walkStep(
              [runtime.root.position.x, runtime.root.position.z],
              [a[0] + (b[0] - a[0]) * local, a[1] + (b[1] - a[1]) * local]
            );
            runtime.root.position.x = nx;
            runtime.root.position.z = nz;
          } else if (!pointBlocked(runtime.standTo)) {
            runtime.root.position.x = runtime.standFrom[0] + (runtime.standTo[0] - runtime.standFrom[0]) * e;
            runtime.root.position.z = runtime.standFrom[1] + (runtime.standTo[1] - runtime.standFrom[1]) * e;
          }
        }
        if (!reducedMotion && runtime.state === 'idle' && runtime.act === 'roam') {
          const here: Position = [runtime.root.position.x, runtime.root.position.z];
          if (!runtime.roamTarget || Math.hypot(runtime.roamTarget[0] - here[0], runtime.roamTarget[1] - here[1]) < 0.25) {
            runtime.roamTarget = idleZoneTarget(runtime.phase, time);
            const route = findRoute(here, runtime.roamTarget);
            runtime.roamPath = route;
            runtime.roamIndex = 1;
          }
          const advanced = advanceAlongPath(here, runtime.roamPath ?? [runtime.roamTarget], runtime.roamIndex);
          runtime.root.position.x = advanced.pos[0];
          runtime.root.position.z = advanced.pos[1];
          runtime.roamIndex = advanced.index;
          if (advanced.done) runtime.roamTarget = undefined;
        }
        if (!reducedMotion && time >= runtime.actUntil && runtime.act !== 'stand') {
          const list = actionsFor(runtime);
          const next = list[(list.indexOf(runtime.act) + 1) % list.length] ?? list[0]!;
          if (runtime.state === 'idle') runtime.idleLine = IDLE_LINES[(Math.random() * IDLE_LINES.length) | 0] ?? IDLE_LINES[0]!;
          setAction(runtime, next, time);
        }
        if (!reducedMotion && runtime.state !== runtime.lastFxState) {
          runtime.lastFxState = runtime.state;
          runtime.fxUntil = ms + 900;
          runtime.fx.textContent = runtime.state === 'working' ? '✦' : runtime.state === 'walking' ? '·' : runtime.state === 'sitting' ? '🪑' : '♥';
        }
        if (runtime.state === 'working') {
          runtime.progress = Math.min(100, runtime.progress + dt * 2.2);
          if (runtime.progress >= 100) {
            const active = runtime.active;
            const run = active && localRunByAssignment.get(active.assignmentId);
            if (run) finishRef.current(run, currentTool(runtime));
            localRunByAssignment.delete(active?.assignmentId ?? '');
            runtime.active = undefined;
            runtime.progress = 0;
            releaseSeat(runtime, time);
          }
        }
        pose(runtime, time, k, reducedMotion || (runtime.state === 'idle' && runtime.act !== 'roam'));
        project(runtime, ms);
      }
      layoutBadges(stage.clientHeight);
      controls.update();
      if (!reducedMotion) {
        animateTank(time);
        animateAmbience(time, currentHour);
      }
      renderer.render(scene, camera);
      fpsFrames += 1;
      metrics.frames += 1;
      if (ms - fpsLast >= 1000) {
        metrics.fps = +(fpsFrames * 1000 / (ms - fpsLast)).toFixed(1);
        fpsFrames = 0;
        fpsLast = ms;
      }
    };
    frameId = window.requestAnimationFrame(tick);

    const localRunByAssignment = new Map<string, LocalRun>();
    const resize = () => {
      const w = Math.max(stage.clientWidth, 1), h = Math.max(stage.clientHeight, 1);
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(stage);
    resize();

    // Manual OrbitControls drag takes precedence over any in-flight key easing.
    const onControlStart = () => { cameraGoal = null; keyState.clear(); syncCameraGoals(); setKpiCameraActive(false); };
    controls.addEventListener('start', onControlStart);

    const setCamera = (mode: CameraMode) => {
      const preset = CAMERA_PRESETS[mode];
      setKpiCameraActive(mode === 'kpi');
      if (ABSOLUTE_CAMERA_MODES.has(mode)) {
        // Presets are authored coordinates; OrbitControls' distance/polar clamps would mutate
        // them on the next update. Temporarily lift the clamps for the apply, then restore
        // them so ordinary user zoom/rotate stays bounded.
        const savedMin = controls.minDistance;
        const savedMax = controls.maxDistance;
        const savedMaxPolar = controls.maxPolarAngle;
        controls.minDistance = 0;
        controls.maxDistance = Infinity;
        controls.maxPolarAngle = Math.PI;
        controls.target.set(preset.target[0], preset.target[1], preset.target[2]);
        camera.position.set(preset.pos[0], preset.pos[1], preset.pos[2]);
        cameraGoal = null;
        keyState.clear();
        controls.update();
        controls.minDistance = savedMin;
        controls.maxDistance = savedMax;
        controls.maxPolarAngle = savedMaxPolar;
        return;
      }
      const [tx, tz] = clampPanTarget(preset.target[0], preset.target[2]);
      const shiftX = tx - preset.target[0], shiftZ = tz - preset.target[2];
      const target = new THREE.Vector3(tx, preset.target[1], tz);
      controls.target.copy(target);
      cameraGoal = {
        pos: new THREE.Vector3(preset.pos[0] + shiftX, preset.pos[1], preset.pos[2] + shiftZ),
        target,
      };
    };
    const focusAgent = (id: string) => {
      const runtime = runtimes.get(id);
      if (!runtime) return;
      const [tx, tz] = clampPanTarget(runtime.root.position.x, runtime.root.position.z);
      const target = new THREE.Vector3(tx, 1.2, tz);
      camOffset.subVectors(camera.position, controls.target);
      const distance = Math.max(7, Math.min(12, camOffset.length()));
      camOffset.setLength(distance);
      cameraGoal = { pos: target.clone().add(camOffset), target };
      yawGoal = yawCurrent = Math.atan2(camOffset.x, camOffset.z);
      keyState.clear();
    };
    const releaseCameraKeys = () => { keyState.clear(); };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code === 'ShiftLeft' || event.code === 'ShiftRight') {
        if (!typingInForm(event.target)) keyState.add(event.code);
        return;
      }
      if (!CAM_KEYS.has(event.code) || typingInForm(event.target) || event.metaKey || event.ctrlKey || event.altKey) return;
      if (document.activeElement && typingInForm(document.activeElement)) return;
      event.preventDefault();
      if (!keyState.size) syncCameraGoals();
      keyState.add(event.code);
    };
    const onKeyUp = (event: KeyboardEvent) => {
      keyState.delete(event.code);
      if (!keyState.size) yawGoal = yawCurrent;
    };
    const onBlur = releaseCameraKeys;
    document.addEventListener('focusin', releaseCameraKeys);
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);

    const api: SceneApi = {
      syncAgents(agents, runs, finishedSet, nextSeats) {
        seatMap = nextSeats;
        localRunByAssignment.clear();
        runs.forEach((run) => localRunByAssignment.set(run.assignmentId, run));
        const ids = new Set(agents.map((agent) => agent.id));
        for (const [id, runtime] of runtimes) {
          if (ids.has(id)) continue;
          scene.remove(runtime.root);
          runtime.badge.remove();
          runtime.bubble.remove();
          runtime.fx.remove();
          runtimes.delete(id);
        }
        agents.forEach((agent, index) => {
          let runtime = runtimes.get(agent.id);
          if (!runtime) { runtime = createRuntime(agent, index); runtimes.set(agent.id, runtime); }
          runtime.name = agent.name;
          runtime.role = agent.role;
          runtime.color = agent.color;
          runtime.initials = agent.initials;
          runtime.badgeInitial.textContent = agent.initials;
          runtime.badgeInitial.style.background = agent.color;
          runtime.isLead = agent.isLead === true;
          if (agent.teamId) runtime.teamId = agent.teamId;
          const local = runs.find((run) => run.agentId === agent.id);
          const derived = effectiveActive(agent, finishedSet);
          const active: GameAgentActive | undefined = local
            ? {
                assignmentId: local.assignmentId,
                batchId: '',
                task: local.task,
                runStatus: 'queued',
                tools: local.tools,
                category: local.category,
                desk: local.desk,
              }
            : derived;
          runtime.followUps = agent.followUps ?? (active ? runtime.followUps : []);
          if ((active?.assignmentId ?? '') === (runtime.active?.assignmentId ?? '')) return;
          runtime.active = active;
          runtime.progress = 0;
          const seat = seatMap[agent.id]!;
          runtime.target = seat.pos;
          const start: Position = [runtime.root.position.x, runtime.root.position.z];
          if (active) {
            const fx = seat.pos[0] - seat.deskX, fz = seat.pos[1] - seat.deskZ;
            const len = Math.hypot(fx, fz) || 1;
            const front: Position = [fx / len, fz / len];
            const approach: Position = [seat.pos[0] + front[0] * 0.38, seat.pos[1] + front[1] * 0.38];
            const close = Math.hypot(start[0] - seat.pos[0], start[1] - seat.pos[1]) < 1.2;
            const waypoint: Position | undefined = close
              ? [seat.pos[0] + front[0] * 1.25, seat.pos[1] + front[1] * 1.25]
              : undefined;
            const occupied = [...runtimes.values()]
              .filter((other) => other.id !== agent.id && other.state !== 'idle')
              .map((other) => ({ pos: [other.root.position.x, other.root.position.z] as Position, radius: 0.38 }));
            runtime.path = findRoute(start, approach, occupied);
            if (waypoint && !pointBlocked(waypoint, occupied)) runtime.path.splice(1, 0, waypoint);
          } else {
            runtime.path = undefined;
          }
          runtime.pathIndex = 1;
          if (!active && (runtime.state === 'working' || runtime.state === 'sitting')) {
            releaseSeat(runtime, performance.now() / 1000);
            return;
          }
          if (!active && runtime.act === 'stand' && runtime.standUntil > performance.now() / 1000) return;
          runtime.sitPhase = 0;
          runtime.sitUntil = 0;
          runtime.sitFrom = undefined;
          runtime.standFrom = undefined;
          runtime.standTo = undefined;
          runtime.standUntil = 0;
          const nextState = resolveState(active, start, runtime.target, Date.now());
          runtime.state = nextState === 'working' && active ? 'sitting' : nextState;
          if (runtime.state === 'sitting') {
            runtime.sitFrom = start;
            runtime.sitUntil = performance.now() / 1000 + SIT_DURATION;
          }
          setAction(runtime, runtime.state === 'walking' ? 'carry' : actionsFor(runtime)[0] ?? 'rest', performance.now() / 1000);
        });
      },
      setDark(dark) {
        darkTheme = dark;
        applyHour(currentHour);
      },
      setHour(hour) {
        applyHour(hour);
        window.dispatchEvent(new CustomEvent('ai-office-hour', { detail: hour }));
      },
      setCamera,
      focusAgent,
      metrics: () => ({
        ...metrics,
        cameraSteps: metrics.cameraSteps,
        agents: runtimes.size,
        states: [...runtimes.values()].map((runtime) => `${runtime.initials}:${runtime.state}:${Math.round(runtime.progress)}`),
        tasks: [...runtimes.values()].filter((runtime) => runtime.active).map((runtime) => ({
          id: runtime.active?.assignmentId ?? '', agent: runtime.id, state: runtime.state, progress: Math.round(runtime.progress),
        })),
      }),
      cameraState: () => [...camera.position.toArray(), ...controls.target.toArray()],
      positions: () => [...runtimes.values()].map((runtime) => ({
        id: runtime.id, x: runtime.root.position.x, z: runtime.root.position.z, state: runtime.state,
      })),
      agentPose: (id) => {
        const runtime = runtimes.get(id);
        if (!runtime) return null;
        const round = (value: number) => +value.toFixed(3);
        const seat = seatMap[runtime.id]!;
        const dx = seat.deskX - runtime.root.position.x, dz = seat.deskZ - runtime.root.position.z;
        return {
          id, state: runtime.state, act: runtime.act,
          pos: [round(runtime.root.position.x), round(runtime.root.position.z)],
          seat: seat.pos.map(round), deskIndex: deskForAgent(runtime.id, Object.keys(seatMap), runtime.isLead ? runtime.id : undefined),
          facing: round(runtime.root.rotation.y),
          fwd: [round(Math.sin(runtime.root.rotation.y)), round(Math.cos(runtime.root.rotation.y))],
          toDesk: [round(dx), round(dz)],
          sitPhase: round(runtime.sitPhase),
          torsoY: round(runtime.torso.position.y),
          torsoBottomY: round(new THREE.Box3().setFromObject(runtime.torso).min.y),
          seatTopY: seat.kind === 'meeting' ? 0.5375 : 0.62,
          headY: round(runtime.head.position.y),
          armX: [round(runtime.armL.rotation.x), round(runtime.armR.rotation.x)],
          legX: [round(runtime.legL.rotation.x), round(runtime.legR.rotation.x)],
          keyboard: runtime.keyboard.visible, papers: runtime.papers.visible,
          tool: runtime.active ? currentTool(runtime) : null,
        };
      },
      emitFx: (agentId, glyph, duration = 700) => {
        const runtime = runtimes.get(agentId);
        if (!runtime || reducedMotion) return;
        runtime.fx.textContent = glyph;
        runtime.fxUntil = performance.now() + duration;
      },
      dispose() {
        window.cancelAnimationFrame(frameId);
        releaseMotionListener();
        observer.disconnect();
        controls.removeEventListener('start', onControlStart);
        controls.removeEventListener('change', clampPan);
        document.removeEventListener('keydown', onKeyDown);
        document.removeEventListener('keyup', onKeyUp);
        document.removeEventListener('focusin', releaseCameraKeys);
        window.removeEventListener('blur', onBlur);
        controls.dispose();
        for (const runtime of runtimes.values()) {
          scene.remove(runtime.root);
          runtime.badge.remove();
          runtime.bubble.remove();
          runtime.fx.remove();
        }
        runtimes.clear();
        for (const item of disposables) item.dispose();
        renderer.dispose();
        canvas.remove();
        overlay.remove();
      },
    };
    apiRef.current = api;
    Object.assign(window, {
      __aiOfficeGame: {
        ready: true,
        metrics: api.metrics,
        cameraState: api.cameraState,
        positions: api.positions,
        agentPose: api.agentPose,
        emitFx: api.emitFx,
        setCamera,
        setHour: api.setHour,
        focusAgent: api.focusAgent,
      },
    });

    return () => {
      apiRef.current = null;
      api.dispose();
      delete (window as unknown as Record<string, unknown>).__aiOfficeGame;
    };
  }, []);

  const sceneAgents = useMemo<GameAgentView[]>(() => view.agents.map((agent) => {
    const queued = followUps[agent.id];
    if (!queued?.length) return agent;
    return { ...agent, followUps: queued.map((row) => row.id) };
  }), [view.agents, followUps]);
  // U4: discard duplicate slots BEFORE assignment. A stale map never puts two agents
  // on one chair; the resolved unique map is persisted back by the effect below.
  const cleanSlots = useMemo(() => dedupeStickySlots(data.stickySlots), [data.stickySlots]);
  const seatMap = useMemo<SeatMap>(
    () => assignSeats(view.agents.map((agent) => agent.id), view.agents.find((agent) => agent.isLead)?.id, cleanSlots),
    [view.agents, cleanSlots]
  );
  const resolvedSlots = useMemo<Record<string, number>>(() => {
    const value: Record<string, number> = {};
    for (const agent of view.agents) {
      const pos = seatMap[agent.id]?.pos;
      if (pos) value[agent.id] = deskIndexForSeat(pos);
    }
    return value;
  }, [seatMap, view.agents]);
  // Persist the assigned slots so removing an agent never reshuffles the survivors.
  useEffect(() => {
    if (view.agents.length === 0) return;
    const value = resolvedSlots;
    const timer = window.setTimeout(() => {
      void db.settings.get(GAME_SEAT_SLOTS_KEY).then((row) => {
        const stored = row?.value;
        if (stored && typeof stored === 'object' && !Array.isArray(stored)) {
          const previous = stored as Record<string, unknown>;
          const keys = new Set([...Object.keys(previous), ...Object.keys(value)]);
          if ([...keys].every((key) => previous[key] === value[key])) return;
        }
        void db.settings.put({ key: GAME_SEAT_SLOTS_KEY, value }).catch(() => undefined);
      }).catch(() => undefined);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [db, view.agents, seatMap, resolvedSlots]);
  useEffect(() => { apiRef.current?.syncAgents(sceneAgents, localRuns, finished, seatMap); }, [sceneAgents, localRuns, finished, seatMap]);
  useEffect(() => { apiRef.current?.setDark(mode === 'dark'); }, [mode]);
  // Manual time stays put; only the automatic clock follows the wall clock.
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (manualHour === null) setEnvHour(new Date().getHours());
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [manualHour]);
  useEffect(() => { apiRef.current?.setHour(envHour); }, [envHour]);
  // Scene hour changes (debug/UAT/button) propagate to the React pill via one event.
  useEffect(() => {
    const onHour = (event: Event) => {
      const hour = (event as CustomEvent<number>).detail;
      if (typeof hour === 'number') { setManualHour(hour); setEnvHour(hour); }
    };
    window.addEventListener('ai-office-hour', onHour);
    return () => window.removeEventListener('ai-office-hour', onHour);
  }, []);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (typingInForm(event.target) || event.metaKey || event.ctrlKey || event.altKey) return;
      if (document.activeElement && typingInForm(document.activeElement)) return;
      const blockKey = phaseFromKey(event.code);
      if (blockKey && detailAgentId) {
        detailBlockRefs.current[DETAIL_BLOCK_BY_KEY[blockKey === 'assign' ? 0 : blockKey === 'track' ? 1 : blockKey === 'result' ? 2 : 3] ?? 'running']?.scrollIntoView({ block: 'start' });
        return;
      }
      if (event.code === 'KeyF') {
        const id = hoverRef.current;
        if (id) window.__aiOfficeGame?.focusAgent(id);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [detailAgentId]);
  useEffect(() => {
    if (!toasts.length) return;
    const timer = window.setTimeout(() => {
      setToasts((old) => old.filter((toast) => Date.now() - toast.at < 3200));
    }, 3300);
    return () => window.clearTimeout(timer);
  }, [toasts]);
  const chatAuthor = useCallback((agentId?: string) => {
    if (!agentId) return { name: 'Văn phòng AI', color: '#4668d8', initials: 'AI' };
    const agent = view.agents.find((candidate) => candidate.id === agentId);
    return agent
      ? { name: agent.name, color: agent.color, initials: agent.initials }
      : { name: agentId, color: '#6b7483', initials: agentId.slice(0, 2).toUpperCase() };
  }, [view.agents]);

  const queuedTasks = useMemo<TaskOption[]>(() => {
    const claimed = new Set(view.agents
      .map((agent) => effectiveActive(agent, finished)?.assignmentId)
      .filter((id): id is string => !!id));
    return data.assignments
      .map((row) => ({ row, teamId: data.batches.find((batch) => batch.id === row.batchId)?.teamId }))
      // N1: the game rail belongs to ONE team; never surface or delegate another team's ledger.
      .filter(({ row, teamId }) => row.runStatus === 'queued' && !claimed.has(row.id)
        && (flowContext.teamId !== '' && teamId === flowContext.teamId))
      .map(({ row, teamId }) => ({ id: row.id, task: row.task, batchId: row.batchId, ...(teamId ? { teamId } : {}) }));
  }, [data.assignments, data.batches, view.agents, finished, flowContext.teamId]);

  // HUD reads the real scheduler, not the local assignment overlay.
  // T6U G2b/G4: coordinator cards live outside TeamWorkspace; the game rail subscribes directly.
  const [runSnapshot, setRunSnapshot] = useState<TeamRunSnapshot | null>(null);
  useEffect(() => {
    if (!runtimeCoordinator) { setRunSnapshot(null); return undefined; }
    setRunSnapshot(runtimeCoordinator.getState());
    return runtimeCoordinator.subscribe(() => setRunSnapshot(runtimeCoordinator.getState()));
  }, [runtimeCoordinator]);
  const coordinatorApprovals = runSnapshot?.pendingApprovals ?? [];
  const coordinatorPlan = runSnapshot?.pendingPlan ?? null;
  const planDecision = runSnapshot?.lastPlanDecision ?? null;
  const decidedPlan = planDecision ? runSnapshot?.lastPlan ?? null : null;
  // Không fallback số local overlay — khi chưa có phiên leader, HUD nói rõ là chưa có.
  const displayRunning = runtimeCoordinator?.getRunningCount();
  const displayQueued = runtimeCoordinator?.getQueuedCount();
  const countLabel = (value: number | undefined) => value === undefined ? 'chưa rõ' : `${value}`;
  const metricsSnapshot = apiRef.current?.metrics();
  const states = new Map((metricsSnapshot?.states ?? []).map((entry) => {
    const [initials, state] = entry.split(':');
    return [initials ?? '', state ?? 'idle'];
  }));
  const progressOf = (assignmentId: string): number => {
    return metricsSnapshot?.tasks.find((task) => task.id === assignmentId)?.progress ?? 0;
  };

  return (
    <div
      ref={rootRef}
      className="ai-office-game"
      data-theme={mode}
      tabIndex={-1}
    >
      <div className="ai-office-game__stage" ref={stageRef} aria-label="Phòng AI Office 3D" />
      <div className="ai-office-game__camera" role="group" aria-label="Điều khiển camera">
        <button type="button" onClick={cycleTime} title="Chuyển giờ: sáng → hoàng hôn → tối">🌗 Giờ</button>
        <span className={`ai-office-game__time-pill ${timePhase(envHour) === 'night' ? 'night' : ''}`} aria-label="Giờ và ánh sáng phòng">🕘 {clockLabel(envHour)} · {timeLabel(envHour)}</span>
        {/* Cửa vào kênh chung. Badge đếm tin agent đến khi modal đóng. */}
        {/* D-12 tokens are ACCENTS: white digits on --info measure 1.81:1. The count badge uses
            the dedicated fill/ink pair that clears AA in both themes (pinned by tokens.test). */}
        <Badge
          count={chatUnread}
          size="small"
          offset={[0, 6]}
          countColors={{ background: 'var(--badge-count-bg)', color: 'var(--badge-count-fg)' }}
        >
          <button
            type="button"
            className="ai-office-game__chat-open"
            aria-label={chatUnread > 0 ? `Mở hội thoại Văn phòng AI, ${chatUnread} tin chưa đọc` : 'Mở hội thoại Văn phòng AI'}
            onClick={() => {
              chatOpenerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
              setChatChannel('broadcast');
              setChatOpen(true);
            }}
          >💬 Chat</button>
        </Badge>
        <button type="button" onClick={() => window.__aiOfficeGame?.setCamera('reset')} title="Overview">OV</button>
        <button type="button" onClick={() => window.__aiOfficeGame?.setCamera('left')} title="Xoay trái">↶</button>
        <button type="button" onClick={() => window.__aiOfficeGame?.setCamera('right')} title="Xoay phải">↷</button>
        <button type="button" onClick={() => window.__aiOfficeGame?.setCamera('zoom')} title="Zoom">+</button>
        <button type="button" onClick={() => window.__aiOfficeGame?.setCamera('kpi')} title="Bảng KPI">KPI</button>
        <button type="button" onClick={() => window.__aiOfficeGame?.setCamera('top')} title="Nhìn từ trên">Top</button>
        <button type="button" onClick={() => { const id = hoverAgentId; if (id) window.__aiOfficeGame?.focusAgent(id); }} title="Focus agent (F)">F</button>
        <span className="ai-office-game__hint">A/D · ←/→ xoay · kéo giữa/Shift+←→↑↓ pan · F focus · ⌘K lệnh CEO</span>
        {kpiCameraActive && (
          <span className="ai-office-game__camera-note" data-testid="kpi-camera-note" role="status">
            BOARD VIEW · chỉ xem bảng KPI
          </span>
        )}
      </div>
      {ceoPaletteOpen && (
        <div className="ai-office-game__ceo-palette" role="dialog" aria-label="⌘K Lệnh CEO">
          <div className="ai-office-game__ceo-palette-head"><b>⌘K · Lệnh CEO</b><button type="button" onClick={() => setCeoPaletteOpen(false)} aria-label="Đóng lệnh CEO">✕</button></div>
          {CEO_PALETTE_COMMANDS.map((command) => (
            <button key={command.id} type="button" onClick={() => runCeoPaletteCommand(command.id)}>
              <b>{command.label}</b><small>{command.hint}</small>
            </button>
          ))}
        </div>
      )}
      <div className="ai-office-game__toasts" role="status" aria-live="polite">
        {toasts.map((toast) => (
          <span key={toast.id} className={`ai-office-game__toast ${toast.kind}`}>{toast.text}</span>
        ))}
      </div>
      {assignmentConfirmOpen && selectedDraft && selectedAssignmentTarget && (
        <div className="ai-office-game__asg-confirm-backdrop">
          <div className="ai-office-game__asg-confirm-panel" role="dialog" aria-modal="true" aria-label="Xác nhận giao assignment">
            <div className="ai-office-game__chat-head">
              <span className="ai-office-game__chat-avatar" aria-hidden="true">✓</span>
              <span className="ai-office-game__chat-title"><b>Xác nhận giao assignment</b><small>coordinator.send · chờ leader rationale + approve</small></span>
              <button type="button" className="ai-office-game__chat-close" onClick={() => setAssignmentConfirmOpen(false)} aria-label="Đóng xác nhận">✕</button>
            </div>
            <div className="ai-office-game__asg-confirm-body">
              <div className="ai-office-game__asg-row"><span>Nguồn</span><b>{selectedDraft.sourceType}{selectedDraft.sourceId ? ` · ${selectedDraft.sourceId}` : ''} · {selectedDraft.title}</b></div>
              <div className="ai-office-game__asg-row"><span>Đích</span><b>{selectedAssignmentTarget.kind === 'leader' ? 'Leader · delegate_batch' : `@[${selectedAssignmentTarget.name}](agent:${selectedAssignmentTarget.id})`}</b></div>
              <div className="ai-office-game__asg-row"><span>Write path</span><b>coordinator.send → {selectedAssignmentTarget.kind === 'leader' ? 'delegate_batch' : 'mention'}</b></div>
              <label htmlFor="ai-office-assignment-rationale">Rationale (bắt buộc)</label>
              <textarea
                id="ai-office-assignment-rationale"
                ref={assignmentRationaleRef}
                value={assignmentRationale}
                onChange={(event) => setAssignmentRationale(event.target.value)}
                placeholder="Vì sao giao việc này?"
              />
              <div className="ai-office-game__asg-confirm-actions">
                <button type="button" onClick={() => setAssignmentConfirmOpen(false)}>Hủy</button>
                <button type="button" disabled={assignmentSending} onClick={() => void sendAssignment()}>{assignmentSending ? 'Đang gửi…' : 'Giao assignment'}</button>
              </div>
            </div>
          </div>
        </div>
      )}
      {chatOpen && (
        <div
          ref={chatModalRef}
          className="ai-office-game__chat-modal"
          role="dialog"
          aria-modal="true"
          aria-label="Hội thoại Văn phòng AI"
          onKeyDown={(event) => {
            if (event.key !== 'Tab') return;
            const focusable = [...(chatModalRef.current?.querySelectorAll<HTMLElement>('button, textarea, select, [href], [tabindex]:not([tabindex="-1"])') ?? [])]
              .filter((el) => !el.hasAttribute('disabled'));
            if (focusable.length === 0) return;
            const first = focusable[0]!;
            const last = focusable[focusable.length - 1]!;
            if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
            else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
          }}
        >
          <div className="ai-office-game__chat-head">
            {/* A native `title` never shows on a disabled button, and the button itself must stay
                visibly disabled — so the tooltip lives on a wrapper that still receives hover. */}
            <Tooltip
              title={
                viewState.phase !== 'idle' || viewState.queuedCount > 0
                  ? 'Dừng lượt đang chạy trước khi xoá'
                  : confirmClear
                    ? 'Xác nhận xoá hội thoại văn phòng'
                    : 'Xoá hội thoại ở đây. Tin nhắn trong Nhóm AI vẫn còn.'
              }
            >
              <button
                type="button"
                className="ai-office-game__chat-clear"
                onClick={() => {
                  if (!confirmClear) { setConfirmClear(true); return; }
                  setConfirmClear(false);
                  void clearTranscript();
                }}
                disabled={viewState.phase !== 'idle' || viewState.queuedCount > 0}
              >{confirmClear ? 'Xác nhận xoá' : 'Xoá'}</button>
            </Tooltip>
            <button type="button" className="ai-office-game__chat-close" onClick={closeChatModal} aria-label="Đóng hội thoại">✕</button>
            <span className="ai-office-game__chat-avatar" aria-hidden="true">💬</span>
            <span className="ai-office-game__chat-title"><b>Hội thoại Văn phòng AI</b><small>{chatChannel === 'broadcast' ? 'Văn phòng / Broadcast' : (view.agents.find((agent) => agent.id === chatChannel)?.name ?? chatChannel)}</small></span>
            <button type="button" className="ai-office-game__chat-switch" onClick={() => {
              const details = chatModalRef.current?.querySelector<HTMLDetailsElement>('.ai-office-game__chat-switch-details');
              if (details) details.open = true;
              chatModalRef.current?.querySelector<HTMLSelectElement>('.ai-office-game__chat-switch-details select')?.focus();
            }}>Chuyển kênh</button>
          </div>
          <details className="ai-office-game__chat-switch ai-office-game__chat-switch-details">
            <summary>Kênh: {chatChannel === 'broadcast' ? 'Văn phòng / Broadcast' : (view.agents.find((agent) => agent.id === chatChannel)?.name ?? chatChannel)}</summary>
            <select
              value={chatChannel}
              onChange={(event) => {
                const next = switchChatChannel({ draft: chatDraft, history: chatHistory, channel: chatChannel }, event.target.value);
                setChatChannel(next.channel);
                setChatDraft(next.draft);
              }}
            >
              <option value="broadcast">Văn phòng / Broadcast</option>
              {view.agents.map((agent) => <option key={agent.id} value={agent.id}>{agent.name} · {agent.role}</option>)}
            </select>
          </details>
          <p className="ai-office-game__chat-context">Context ban đầu: global · 1 thread duy nhất</p>
          {(chatHistory[chatChannel] ?? []).length > 0 && (
            <TranscriptSearchBar
              rows={chatHistory[chatChannel] ?? []}
              getText={gameChatRowText}
              getId={gameChatRowId}
              value={chatSearchQuery}
              activeMatchId={chatSearchMatchId}
              onQueryChange={(next) => { setChatSearchQuery(next); setChatSearchMatchId(null); }}
              onActiveMatchChange={setChatSearchMatchId}
              placeholder="Tìm trong kênh này…"
              ariaLabel="Tìm trong kênh đang chọn"
            />
          )}
          <div className="ai-office-game__chat-log" role="log" aria-live="polite" ref={chatLogRef} onScroll={onChatLogScroll}>
            {(chatHistory[chatChannel] ?? []).length === 0 && <span className="ai-office-game__empty">Chưa có tin nhắn trong kênh này.</span>}
            {(chatHistory[chatChannel] ?? []).map((message, index) => {
              const author = chatAuthor(message.agentId);
              const isMatch = chatSearchMatches?.has(message.id ?? '') === true;
              const isActiveMatch = Boolean(message.id) && message.id === chatSearchMatchId;
              return (
                <div
                  key={`${chatChannel}-${index}`}
                  className={`ai-office-game__chat-msg ${message.role}`}
                  {...(message.id ? { 'data-chat-message-id': message.id } : {})}
                  {...(isActiveMatch ? { 'data-search-active': 'true' } : {})}
                  // A match is marked on BOTH roles; only the AGENT row may take a background
                  // (see `chatRowMatchStyle` for why, and for the measured numbers).
                  style={chatRowMatchStyle(message.role, isMatch, isActiveMatch)}
                >
                  <span className="ai-office-game__chat-avatar" style={{ background: message.role === 'user' ? '#4668d8' : author.color }} aria-hidden="true">
                    {message.role === 'user' ? 'Bạn' : author.initials}
                  </span>
                  <div className="ai-office-game__chat-body">
                    <b>{message.role === 'user' ? 'Bạn' : author.name}</b>
                    <MarkdownContentRenderer content={message.text} />
                  </div>
                </div>
              );
            })}
          </div>
          {chatLiveLabel && (
            <p className="ai-office-game__chat-live" role="status" aria-live="polite">
              {chatLiveLabel}
            </p>
          )}
          {chatError && <p className="ai-office-game__status blocked">{chatError}</p>}
          {conflictNotice && <Alert type="warning" showIcon message={APPROVAL_CONFLICT_COPY} />}
          {viewState.pendingApproval && (
            <div className="ai-office-game__chat-approval" role="status" aria-label="Xác nhận thay đổi dữ liệu">
              <b>{viewState.pendingApproval.toolName}</b>
              <span>{viewState.pendingApproval.summary}</span>
              <div className="ai-office-game__chat-head-actions">
                <Button
                  danger
                  onClick={() => registry.peek(gameKey!)?.resolveApproval(false)}
                >Từ chối</Button>
                <Button
                  type="primary"
                  onClick={() => registry.peek(gameKey!)?.resolveApproval(true)}
                >Chấp thuận</Button>
              </div>
            </div>
          )}
          {coordinatorApprovals.map((entry) => (
            <div key={entry.key} className="ai-office-game__chat-approval" role="status" aria-label={`Xác nhận thay đổi của ${entry.agentId}`}>
              <b>{entry.info.toolName}</b>
              <span>{entry.info.summary}</span>
              <div className="ai-office-game__chat-head-actions">
                <Button danger onClick={() => runtimeCoordinator?.resolveApproval(false, entry.agentId)}>Từ chối</Button>
                <Button type="primary" onClick={() => runtimeCoordinator?.resolveApproval(true, entry.agentId)}>Chấp thuận</Button>
              </div>
            </div>
          ))}
          {coordinatorPlan && (
            <div className="ai-office-game__chat-approval" role="status" aria-label="Duyệt kế hoạch phân việc">
              <b>Kế hoạch {coordinatorPlan.batchIndex}</b>
              <span>{coordinatorPlan.assignments.map((row) => `${row.agentName}: ${row.task}`).join(' · ').slice(0, 400)}</span>
              <div className="ai-office-game__chat-head-actions">
                <Button danger onClick={() => runtimeCoordinator?.resolvePlan(false)}>Từ chối kế hoạch</Button>
                <Button type="primary" onClick={() => runtimeCoordinator?.resolvePlan(true)}>Chấp thuận kế hoạch</Button>
              </div>
            </div>
          )}
          {view.agents.filter((agent) => Boolean(agent.active?.needInputMessageId)).map((agent) => {
            const assignmentId = agent.active?.assignmentId ?? '';
            const key = `${agent.id}:${assignmentId}`;
            return (
              <div key={key} className="ai-office-game__needinput-row">
                <label htmlFor={`need-input-${agent.id}`}>Phản hồi cần input · {agent.name}</label>
                <input
                  id={`need-input-${agent.id}`}
                  value={needInputReply[key] ?? ''}
                  onChange={(event) => setNeedInputReply((old) => ({ ...old, [key]: event.target.value }))}
                  placeholder="Phản hồi cho leader/agent…"
                  aria-describedby="need-input-guard"
                />
                <button type="button" disabled={needInputSending || needInputSendingRef.current}
                  onClick={async () => {
                    if (needInputSendingRef.current) return;
                    needInputSendingRef.current = true;
                    setNeedInputSending(true);
                    try { await replyNeedInput(agent.id, assignmentId, needInputReply[key] ?? ''); }
                    finally { needInputSendingRef.current = false; setNeedInputSending(false); }
                  }}
                >Phản hồi</button>
                <span id="need-input-guard" className="ai-office-game__detail-muted">Gửi phản hồi có replyToId tới đúng assignment đang hỏi.</span>
              </div>
            );
          })}
          <div className="ai-office-game__chat-compose">
            <textarea
              ref={chatComposerRef}
              value={chatDraft}
              onChange={(event) => setChatDraft(event.target.value)}
              onKeyDown={onComposerKeyDown}
              placeholder="Nhắn cho agent hoặc Broadcast..."
            />
            <div className="ai-office-game__chat-actions">
              <span className="ai-office-game__chat-hint">
                {viewState.pendingApproval && viewState.queuedCount > 0
                  ? 'Đang chờ phê duyệt — tin sẽ gửi sau khi bạn xử lý card.'
                  : 'Nháp giữ lại khi đổi kênh hoặc đóng/mở.'}
              </span>
              {viewState.phase !== 'idle' || viewState.queuedCount > 0 ? (
                <button
                  type="button"
                  className="ai-office-game__chat-stop"
                  title="Dừng lượt đang chạy và bỏ mọi tin đang xếp hàng"
                  onClick={() => {
                    gameAbortRef.current?.abort();
                    if (gameKey) registry.abort(gameKey, 'user-stop');
                  }}
                >Dừng</button>
              ) : null}
              {viewState.queuedCount > 0 ? (
                <span className="ai-office-game__chat-hint" role="status" aria-live="polite">{`Đang xếp hàng · ${viewState.queuedCount} lượt`}</span>
              ) : null}
              <button type="button" onClick={() => void sendGameChat()} disabled={!chatDraft.trim()}>Gửi</button>
            </div>
          </div>
          <details className="ai-office-game__chat-utils" aria-label="Hướng dẫn nhanh">
            <summary>Hướng dẫn · Giao việc · ⌘K</summary>
            <p className="ai-office-game__chat-hint">1/2/3/4 chỉ nhảy block khi đang mở chi tiết agent. ⌘K mở lệnh CEO.</p>
            <div className="ai-office-game__asg ai-office-game__asg-detail">
              <div className="ai-office-game__asg-bar">
                <span className="ai-office-game__asg-gate">CEO/Leader: giao · Agent: chỉ send</span>
                <span className="ai-office-game__asg-pill">{assignmentDrafts.length} draft · {assignmentDraftsHydratedRef.current ? 'persist' : 'chưa persist'}</span>
              </div>
              <button type="button" className="ai-office-game__asg-cta" onClick={() => {
                setAssignmentFormOpen((open) => !open);
                if (!assignmentFormOpen) window.setTimeout(() => {
                  (document.querySelector('.ai-office-game__asg-title') as HTMLInputElement | null)?.focus();
                }, 0);
              }}>+ Tạo assignment</button>
              {assignmentFormOpen && (
                <div className="ai-office-game__asg-form">
                  <select aria-label="Loại nguồn" value={assignmentSourceType} onChange={(event) => setAssignmentSourceType(event.target.value as AssignmentSourceType)}>
                    {ASSIGNMENT_SOURCE_TYPES.map((type) => <option key={type} value={type}>{type}</option>)}
                  </select>
                  <input aria-label="sourceId" className="ai-office-game__asg-source" placeholder="sourceId? (vd CR-1042)" value={assignmentSourceId} onChange={(event) => setAssignmentSourceId(event.target.value)} disabled={assignmentSourceType === 'free'} />
                  <input aria-label="Tiêu đề assignment" className="ai-office-game__asg-title" placeholder="Tiêu đề assignment" value={assignmentTitle} onChange={(event) => setAssignmentTitle(event.target.value)} />
                  <textarea aria-label="Mô tả assignment" placeholder="Mô tả ngắn" value={assignmentBody} onChange={(event) => setAssignmentBody(event.target.value)} />
                  <div className="ai-office-game__asg-form-actions">
                    <button type="button" className="ai-office-game__asg-cta secondary" onClick={() => setAssignmentFormOpen(false)}>Hủy</button>
                    <button type="button" className="ai-office-game__asg-cta" onClick={addAssignmentDraft}>Tạo assignment</button>
                  </div>
                </div>
              )}
              <div className="ai-office-game__asg-list">
                {assignmentDrafts.length === 0 && <p className="ai-office-game__empty">Không còn draft. “Tạo assignment” để thêm.</p>}
                {assignmentDrafts.map((draft) => {
                  const sourceState = assignmentSourceState(draft, activeSourceIds, knownSourceIds);
                  return (
                    <button
                      type="button"
                      key={draft.draftId}
                      draggable={sourceState === 'idle'}
                      onDragStart={(event) => {
                        if (sourceState !== 'idle') { event.preventDefault(); return; }
                        event.dataTransfer.setData('text/asg-draft', draft.draftId);
                        event.dataTransfer.effectAllowed = 'move';
                        setSelectedDraftId(draft.draftId);
                      }}
                      className={`ai-office-game__asg-draft${selectedDraftId === draft.draftId ? ' selected' : ''}${sourceState !== 'idle' ? ` ${sourceState}` : ''}`}
                      onClick={() => setSelectedDraftId(draft.draftId)}
                    >
                      <b>{draft.title}</b>
                      <small>{draft.sourceType}{draft.sourceId ? ` · ${draft.sourceId}` : ' · no sourceId'}</small>
                      {sourceState === 'busy' && <span className="ai-office-game__asg-tag busy">đã có assignment</span>}
                      {sourceState === 'stale' && <span className="ai-office-game__asg-tag stale">stale sourceId</span>}
                    </button>
                  );
                })}
              </div>
              <div className="ai-office-game__asg-targets">
                {assignmentTargets.map((target) => (
                  <button
                    type="button"
                    key={target.id}
                    className={`ai-office-game__asg-target${target.kind === 'leader' ? ' leader' : ''}${target.offseat ? ' offseat' : ''}`}
                    onClick={() => openAssignmentConfirm(target.id)}
                    onDragOver={(event) => event.preventDefault()}
                    onDrop={(event) => {
                      event.preventDefault();
                      const draftId = event.dataTransfer.getData('text/asg-draft');
                      openAssignmentConfirm(target.id, draftId || undefined);
                    }}
                  >
                    <span className="ai-office-game__avatar" style={{ background: view.agents.find((candidate) => candidate.id === target.id)?.color ?? '#4668d8' }}>{target.name.slice(0, 1)}</span>
                    <span className="ai-office-game__meta"><b>{target.name}</b><small>{target.role}</small></span>
                    {target.kind === 'leader' && <span className="ai-office-game__asg-tag">default</span>}
                    {target.offseat && <span className="ai-office-game__asg-tag">ngoài 10 ghế</span>}
                    {target.busy && <span className="ai-office-game__asg-tag busy">bận</span>}
                  </button>
                ))}
              </div>
            </div>
          </details>
        </div>
      )}
      {(() => {
        const selected = view.agents.find((agent) => agent.id === hoverAgentId);
        if (!selected) return null;
        const state = states.get(selected.initials) ?? (selected.active ? 'walking' : 'idle');
        const local = localRuns.find((run) => run.agentId === selected.id);
        const tool = state === 'working'
          ? (local?.tools[Math.floor(progressOf(local.assignmentId) / 34) % local.tools.length]
            ?? selected.active?.tools[0] ?? 'file_read')
          : null;
        return (
          <button
            type="button"
            className="ai-office-game__npc-card"
            onClick={() => openAgentChat(selected, selected.active?.task)}
            aria-label={`Mở hội thoại team của ${selected.name}`}
          >
            <span className="top">
              <span className="avatar ai-office-game__avatar" style={{ background: selected.color }}>{selected.initials}</span>
              <span><b>{selected.name}</b><span className="role">{selected.role}{(followUps[selected.id]?.length ?? 0) > 0 ? ` · ${followUps[selected.id]?.length} việc xếp hàng` : ''}</span></span>
            </span>
            <span className="doing">{state === 'working' ? 'đang làm việc' : state === 'sitting' ? 'đang ngồi vào ghế' : state === 'walking' ? 'đang đi tới bàn' : 'đang rảnh'}</span>
            {tool && <span className="tool">{tool}</span>}
            <span className="cta">💬 Mở hội thoại · kéo task vào đây</span>
          </button>
        );
      })()}
      <div className="ai-office-game__minimap" title={`Giờ máy: ${String(envHour).padStart(2, '0')}:xx · ánh sáng cửa sổ theo giờ`}>
        <span className="title">MAP · {String(envHour).padStart(2, '0')}:00</span>
        <svg viewBox="0 0 100 52" aria-hidden="true">
          {positions.map((pos) => (
            <circle
              key={pos.id}
              r="3.4"
              cx={(50 + pos.x * 5.7).toFixed(1)}
              cy={(26 + pos.z * 4.1).toFixed(1)}
              fill={view.agents.find((agent) => agent.id === pos.id)?.color ?? '#4668d8'}
              opacity={pos.state === 'idle' ? 0.7 : 1}
            />
          ))}
        </svg>
      </div>
      <aside className="ai-office-game__side" aria-label="Việc của CEO">
        <header className="ai-office-game__side-head">
          <span className="ai-office-game__side-title">Việc</span>
          <span className="ai-office-game__side-chip">{countLabel(displayRunning)} chạy · {countLabel(displayQueued)} chờ</span>
        </header>
        {detailAgent ? (() => {
          const agent = detailAgent;
          const local = localRuns.find((run) => run.agentId === agent.id);
          const active = local
            ? { assignmentId: local.assignmentId, task: local.task, tools: local.tools, needInputMessageId: undefined as string | undefined }
            : effectiveActive(agent, finished);
          const progress = active ? progressOf(active.assignmentId) : 0;
          const tool = active?.tools[Math.floor(progress / 34) % active.tools.length] ?? 'file_read';
          const artifact = results.find((result) => result.id === active?.assignmentId)?.artifact
            ?? results.find((result) => result.agent === agent.id)?.artifact;
          const history = chatHistory[agent.id] ?? [];
          return (
            <div className="ai-office-game__detail" role="region" aria-label={`Chi tiết ${agent.name}`}>
              <button type="button" className="ai-office-game__back" onClick={closeDetail}>← Danh sách</button>
              <h2 className="ai-office-game__detail-heading" tabIndex={-1} ref={detailHeadingRef}>{agent.name}</h2>
              <section className="ai-office-game__detail-block" ref={(el) => { detailBlockRefs.current['running'] = el; }}>
                <h3>Đang chạy</h3>
                <p className="ai-office-game__detail-line">{active ? `${active.task} · ${active.assignmentId}` : 'Không có việc đang chạy.'}</p>
                <p className="ai-office-game__detail-muted">Tool: {active ? tool : '—'} · {states.get(agent.initials) ?? (active ? 'walking' : 'idle')}</p>
                {active && (
                  <div className="ai-office-game__progress" role="progressbar" aria-label={`Tiến độ ${active.assignmentId}`} aria-valuenow={Math.round(progress)} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${Math.round(progress)}%` }} /></div>
                )}
                {artifact && <span className="ai-office-game__artifact">artifact · {artifact}</span>}
                {active && followUps[agent.id]?.length ? (
                  <p className="ai-office-game__detail-muted">xếp hàng · {followUps[agent.id]!.map((row) => row.id).join(', ')}</p>
                ) : null}
              </section>
              <section className="ai-office-game__detail-block" ref={(el) => { detailBlockRefs.current['results'] = el; }}>
                <h3>Kết quả</h3>
                <p className="ai-office-game__detail-muted">{artifact ? `${artifact} · hoàn tất` : 'Chưa có artifact trong phiên này.'}</p>
              </section>
              <section className="ai-office-game__detail-block" ref={(el) => { detailBlockRefs.current['all'] = el; }}>
                <h3>Tất cả việc</h3>
                <p className="ai-office-game__detail-muted">{view.agents.length} việc · {countLabel(displayRunning)} chạy · {countLabel(displayQueued)} chờ · {Math.max(0, view.agents.length - (displayRunning ?? 0) - (displayQueued ?? 0))} idle</p>
                {queuedTasks.length === 0 && <p className="ai-office-game__detail-muted">Không có việc queued của team này.</p>}
                {queuedTasks.slice(0, 6).map((task) => <p key={task.id} className="ai-office-game__detail-muted">{task.id} · {task.task.slice(0, 80)}</p>)}
                                {decidedPlan && <p className="ai-office-game__status" role="status">Kế hoạch {decidedPlan.batchIndex}: {planDecision === 'approved' ? 'đã duyệt' : planDecision === 'rejected' ? 'đã từ chối' : 'tự động (bỏ qua plan card)'}</p>}
                {status.text && <p className={`ai-office-game__status${status.blocked ? ' blocked' : ''}`}>{status.text}</p>}
              </section>
              <section className="ai-office-game__detail-block" ref={(el) => { detailBlockRefs.current['history'] = el; }}>
                <h3>Lịch sử hội thoại tạm thời</h3>
                {history.slice(-3).map((message, index) => (
                  <p key={`${agent.id}-${index}`} className="ai-office-game__detail-muted">{message.role === 'user' ? 'CEO' : agent.name} · {message.text.slice(0, 80)}</p>
                ))}
                {history.length === 0 && <p className="ai-office-game__detail-muted">Chưa có hội thoại trong kênh này.</p>}
                {timeline.slice(-3).map((event) => (
                  <p key={`${event.at}-${event.id}-${event.kind}`} className="ai-office-game__detail-muted">{event.kind === 'assign' ? '⇢ nhận' : event.kind === 'done' ? '✓ xong' : '⋮ xếp hàng'} · {event.id}</p>
                ))}
                {data.assignments
                  .filter((row) => row.agentId === agent.id && data.batches.find((batch) => batch.id === row.batchId)?.teamId === flowContext.teamId)
                  .slice(0, 3)
                  .map((row) => <p key={row.id} className="ai-office-game__detail-muted">{row.id} · {row.runStatus} · {row.agentName}</p>)}
                {decidedPlan && <p className="ai-office-game__detail-muted">CEO · quyết định kế hoạch {decidedPlan.batchIndex}: {planDecision}</p>}
              </section>
            </div>
          );
        })() : (
          <div className="ai-office-game__side-list">
            <div className="ai-office-game__delegate-wrap">
              <Tooltip title="chờ rationale + duyệt">
                <span className="ai-office-game__delegate-tip">
                  <button
                    type="button"
                    className="ai-office-game__delegate"
                    aria-describedby="delegate-guard"
                    disabled={delegating || !flowContext.leaderId || queuedTasks.length === 0}
                    onClick={() => {
                      const task = queuedTasks[0];
                      const command = task
                        ? `Ủy quyền cho Leader: hãy xét việc ${task.id} (${task.task}). Nêu rationale và chờ duyệt trước khi delegate_batch.`
                        : 'Ủy quyền cho Leader: hãy rà soát công việc và đề xuất phân việc, chờ duyệt trước khi delegate.';
                      void delegateToLeader(command);
                    }}
                  >Giao cho Leader</button>
                </span>
              </Tooltip>
              <span id="delegate-guard" className="ai-office-game__sr-only">Nút chỉ bật khi có leader và việc queued; leader gửi rationale rồi chờ duyệt.</span>
            </div>
            <ul className="ai-office-game__agent-list" role="list" aria-label="Việc của CEO">
              {view.agents.map((agent) => {
                const local = localRuns.find((run) => run.agentId === agent.id);
                const active = local
                  ? { assignmentId: local.assignmentId, task: local.task, needInputMessageId: undefined as string | undefined }
                  : effectiveActive(agent, finished);
                const tag = active?.needInputMessageId ? 'Cần input' : active ? 'Đang chạy' : 'Rảnh';
                return (
                  <li key={agent.id}>
                    <button
                      type="button"
                      className="ai-office-game__agent-row"
                      ref={(el) => { rowRefs.current[agent.id] = el; }}
                      onClick={() => setDetailAgentId(agent.id)}
                    >
                      <span className="ai-office-game__avatar" style={{ background: agent.color }} aria-hidden="true">{agent.initials}</span>
                      <span className="ai-office-game__row-main">
                        <span className="ai-office-game__row-name">{agent.name}</span>
                        <span className="ai-office-game__row-meta">{active ? `${active.task} · ${active.assignmentId}` : 'Không có việc · chờ giao'}</span>
                      </span>
                      <span className={`ai-office-game__agent-tag ${tag === 'Cần input' ? 'need' : tag === 'Đang chạy' ? 'work' : 'idle'}`}>{tag}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </aside>
    </div>
  );
}

declare global {
  interface Window {
    __aiOfficeGame?: {
      ready: boolean;
      metrics: () => { fps: number; frames: number; cameraSteps: number; agents: number; states: string[]; tasks: Array<{ id: string; agent: string; state: AgentState; progress: number }> };
      cameraState: () => number[];
      setCamera: (mode: CameraMode) => void;
      setHour: (hour: number) => void;
      focusAgent: (id: string) => void;
      positions: () => Array<{ id: string; x: number; z: number; state: AgentState }>;
      agentPose: (id: string) => AgentPose | null;
      emitFx: (agentId: string, glyph: string, duration?: number) => void;
    };
  }
}
