/**
 * Game chat adapter. Shares the drawer's AI engine/tool payload (including configured
 * Oracle connectors) but owns its own thread/history — no team assignment or chat data.
 */
import type { TaskPlannerDatabase } from '../../db';
import { getOracleToolConfig } from '../../services/ai/oracleSqlclService';
import { getSshFsToolConfig } from '../../services/ai/sshFsToolService';
import { getToolsForTurnWithRemote } from '../../services/ai/chatTurnTools';
import { dispatchAiToolCall, runAiOrchestratorLoop } from '../../services/ai/aiOrchestratorLoop';
import {
  createChatTurnRuntime,
  createDefaultChatTurnDeps,
  type ChatTurnApprovalInfo,
  type ChatTurnStatus,
  type ChatTurnToolEvent,
} from './runtime/chatTurnRuntime';
import { getNineRouterApiKey, getNineRouterConfig } from '../../services/ai/nineRouterTokenService';

export interface GameCapability {
  oracleReady: boolean;
  sshReady: boolean;
}

/** Readiness is config existence only; never expose connection strings or credentials. */
export async function gameCapabilities(db: TaskPlannerDatabase): Promise<GameCapability> {
  const [oracle, ssh] = await Promise.all([
    getOracleToolConfig(db).catch(() => null),
    getSshFsToolConfig(db).catch(() => null),
  ]);
  return {
    oracleReady: Boolean(oracle?.sshConfigId && oracle?.connectionString),
    sshReady: Boolean(ssh?.sshConfigId),
  };
}

/** Explicit capability text so the model never claims "no database access" when tools exist. */
export function gameCapabilityPrompt(capability: GameCapability): string {
  const oracle = capability.oracleReady
    ? 'Có kết nối Oracle được cấu hình: oracle_list_connections / oracle_query / oracle_describe là tools thật, dùng chúng khi cần schema hoặc dữ liệu main1/main. Không nói là thiếu credentials/mạng khi connector đã sẵn.'
    : 'Chưa cấu hình kết nối Oracle. Nếu được hỏi về Oracle, nói rõ chưa có connector được cấu hình trong phiên này.';
  const ssh = capability.sshReady
    ? 'Có cấu hình SSH FS; dùng ssh_read_tools khi cần đọc repo.'
    : 'Chưa cấu hình SSH FS cho phiên này.';
  return [
    'Bạn là trợ lý trong Văn phòng AI của TaskMate. Trả lời bằng Markdown, ngắn gọn, đúng sự thật.',
    'Chỉ dùng công cụ được cung cấp trong payload này; không bịa dữ liệu hay từ chối capability có thật.',
    oracle,
    ssh,
    'Game chat chỉ dùng chung engine/tools/capability với AI chat; không đọc assignment hay ledger của nhóm.',
  ].join('\n');
}

/** Same full tool payload as the ordinary drawer, without any team flag or shared chat history. */
export function gameToolsForTurn(capability: GameCapability) {
  return getToolsForTurnWithRemote({
    effectiveAnalysisMode: true,
    globalSshConfigReady: capability.sshReady,
    hasRemoteTarget: false,
    oracleConfigReady: capability.oracleReady,
  });
}

/** Game-owned read-only roster tool — status + real capability/skill, never team ledger. */
export const GAME_ROSTER_TOOL = 'office_roster';
export interface GameRosterEntry {
  id: string;
  name: string;
  role: string;
  state: 'idle' | 'walking' | 'sitting' | 'working';
  queue: number;
  capability?: string | undefined;
  skill?: string | undefined;
  isLead?: boolean | undefined;
}
export function gameRosterToolDefinition() {
  return {
    type: 'function' as const,
    function: {
      name: GAME_ROSTER_TOOL,
      description: 'Liệt kê roster văn phòng: trạng thái bận/rảnh, số việc xếp hàng, capability/kỹ năng thật và leader duy nhất. Dùng để phân việc hợp lý.',
      parameters: { type: 'object' as const, properties: {}, required: [] as string[] },
    },
  };
}
export function gameRosterSnapshot(entries: readonly GameRosterEntry[]): string {
  return JSON.stringify({ leader: entries.find((e) => e.isLead)?.id ?? null, agents: entries });
}

export interface GameChatCallbacks {
  onStatus?: (status: ChatTurnStatus) => void;
  onDelta?: (delta: string) => void;
  onToolEvent?: (event: ChatTurnToolEvent) => void;
  onAwaitingApproval?: (info: ChatTurnApprovalInfo) => void;
  onError?: (message: string) => void;
}

export interface GameChatTurn {
  start(prompt: string): Promise<string>;
  resolveApproval(approved: boolean): void;
  abort(): void;
  isRunning(): boolean;
}

/** Game chat thread id is synthetic: the game owns its transcript in React state only. */
const GAME_CHAT_THREAD_ID = 'ai-office-game';

/**
 * One real engine turn through the SHARED chat-turn runtime, with game-owned transcript.
 * `autoApprove:false` + `mutationPolicy:'approve'` parks mutations on the host approval card.
 * `saveMessage` is a type-safe no-op — the runtime only reads `.id`; nothing is written to
 * `chatMessages`. The only intercept seam is `deps.runLoop`, where `office_roster` is answered
 * locally before the runtime's dispatch runs.
 */
export async function createGameChatTurn(
  db: TaskPlannerDatabase,
  context: {
    history: readonly { role: 'user' | 'agent'; text: string; agentId?: string | undefined }[];
    recipients: readonly { id: string; name: string; role: string }[];
    channel: string;
    roster?: readonly GameRosterEntry[] | undefined;
  },
  callbacks: GameChatCallbacks = {}
): Promise<GameChatTurn> {
  const [apiKey, config, capability] = await Promise.all([
    getNineRouterApiKey(db),
    getNineRouterConfig(db),
    gameCapabilities(db),
  ]);
  if (!apiKey?.trim()) throw new Error('Chưa cấu hình API Key AI trong Cài đặt.');
  const names = context.recipients.map((agent) => `${agent.id} (${agent.name} · ${agent.role})`).join(', ');
  const roster = context.roster ?? [];
  const leader = roster.find((agent) => agent.isLead);
  const systemMessages = [
    gameCapabilityPrompt(capability),
    context.channel === 'broadcast'
      ? `Tin này gửi tới toàn bộ roster: ${names}. Gắn tên agent khi trả lời cho từng người.`
      : `Tin này gửi tới ${names}. Trả lời với tư cách agent này.`,
    leader
      ? `Leader duy nhất: ${leader.name} (${leader.id}). Leader quản lý/chia việc; agent báo cáo/hỏi input qua send_message; brainstorm chỉ khi leader mời.`
      : 'Không có leader trong roster; không tự tạo leader và không dispatch thay leader.',
    `Hiện trạng roster: ${gameRosterSnapshot(roster)}. Dùng capability/skill và trạng thái bận/rảnh/xếp hàng để phối hợp; không random, không bịa kỹ năng, không đọc ledger team.`,
  ].map((content) => ({ role: 'system' as const, content }));
  const tools = context.roster
    ? [...gameToolsForTurn(capability), gameRosterToolDefinition()]
    : gameToolsForTurn(capability);
  const runtime = createChatTurnRuntime({
    ...createDefaultChatTurnDeps(db),
    saveMessage: async () => ({
      id: '', threadId: GAME_CHAT_THREAD_ID, role: 'user', content: '', createdAt: '',
    }),
    runLoop: (options) => {
      const roster = context.roster ?? [];
      return runAiOrchestratorLoop({
        ...options,
        executeToolFn: (name, args, toolDb, signal, loopContext, loopCallId) =>
          name === GAME_ROSTER_TOOL
            ? Promise.resolve(gameRosterSnapshot(roster))
            : (options.executeToolFn ?? dispatchAiToolCall)(name, args, toolDb, signal, loopContext, loopCallId),
      });
    },
    ...(callbacks.onStatus ? { onStatus: callbacks.onStatus } : {}),
    ...(callbacks.onDelta ? { onDelta: callbacks.onDelta } : {}),
    ...(callbacks.onToolEvent ? { onToolEvent: callbacks.onToolEvent } : {}),
    ...(callbacks.onAwaitingApproval ? { onAwaitingApproval: callbacks.onAwaitingApproval } : {}),
    onError: (error) => { callbacks.onError?.(error.message); },
  });
  return {
    start: async (prompt) => {
      const outcome = await runtime.start({
        threadId: GAME_CHAT_THREAD_ID,
        scopeKey: GAME_CHAT_THREAD_ID,
        text: prompt,
        autoApprove: false,
        mutationPolicy: 'approve',
        persistUserMessage: false,
        model: config.defaultModel,
        endpoint: config.endpoint,
        apiKey,
        systemMessages,
        history: context.history.map((turn) => ({
          role: turn.role === 'agent' ? 'assistant' as const : 'user' as const,
          content: turn.text,
        })),
        tools,
      });
      if (outcome.phase === 'complete') return outcome.content?.trim() || 'Không có phản hồi từ engine AI.';
      if (outcome.phase === 'error') throw new Error(outcome.error?.message ?? 'Lỗi engine AI.');
      if (outcome.phase === 'cancelled') return 'Thao tác đã bị từ chối; không có dữ liệu bị thay đổi.';
      if (outcome.phase === 'aborted') return 'Đã dừng lượt này.';
      return 'Đã dừng thu thập bằng chứng; câu trả lời có thể chưa đầy đủ.';
    },
    resolveApproval: (approved) => runtime.resolveApproval(approved),
    abort: () => runtime.abort(),
    isRunning: () => runtime.isRunning(),
  };
}
