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
  createDefaultChatTurnDeps,
  type ChatTurnOutcome,
  type ChatTurnRequest,
  type ChatTurnRuntimeDeps,
  type ChatTurnToolEvent,
} from './runtime/chatTurnRuntime';
import { conversationKeyOf, type ConversationKey } from './runtime/conversationRuntimeRegistry';
import { getNineRouterApiKey, getNineRouterConfig } from '../../services/ai/nineRouterTokenService';
import { cancelToolCall } from '../../services/sshService';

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

/** Game chat thread id is synthetic: the game owns its transcript in React state only. */
const GAME_CHAT_THREAD_ID = 'ai-office-game';

/** One stable conversation identity for the whole game modal. */
export const GAME_CHAT_CONVERSATION_ID = 'ai-office-game';
export const GAME_CHAT_KEY: ConversationKey = conversationKeyOf({
  conversationId: GAME_CHAT_CONVERSATION_ID,
});

/** Everything a single game turn needs; lives in the holder, read when the loop runs. */
export interface GameTurnContext {
  history: readonly { role: 'user' | 'agent'; text: string; agentId?: string | undefined }[];
  recipients: readonly { id: string; name: string; role: string }[];
  channel: string;
  roster: readonly GameRosterEntry[];
  conversationId: string;
  lastUserText: string;
}

export interface GameTurnHolder {
  readonly current: GameTurnContext | null;
  set(ctx: GameTurnContext): void;
}

/**
 * R3-HIGH-1: module-scoped, ONE instance per process (the game has exactly one conversation
 * key). The registry entry outlives the component, so a per-component holder would leave the
 * old deps closure reading a stale roster after remount.
 */
export const gameTurnHolder: GameTurnHolder = (() => {
  let current: GameTurnContext | null = null;
  return {
    get current() {
      return current;
    },
    // Overwrite-only. Never cleared: pump serializes turns, and a dirty holder is only read
    // inside a runLoop that ran right after its own prepare() set it.
    set: (ctx) => {
      current = ctx;
    },
  };
})();

/**
 * Live tool call ids for the game conversation. Same contract as the drawer index: the
 * explicit Stop path cancels each running tool by its real model call id (D-M1).
 */
const gameRunningToolIds = new Set<string>();

/** R4-LOW-2: not exported. `prepareGameChatTurn` is the only place that builds game deps. */
function createGameTurnDeps(
  db: TaskPlannerDatabase,
  forward?: (event: ChatTurnToolEvent) => void
): ChatTurnRuntimeDeps {
  return {
    ...createDefaultChatTurnDeps(db),
    // The game keeps its transcript in React state; the runtime only reads `.id`.
    saveMessage: async () => ({
      id: '', threadId: GAME_CHAT_THREAD_ID, role: 'user', content: '', createdAt: '',
    }),
    onToolEvent: (event) => {
      // R2-H1: the caller's hook composes with the tracker. Spreading it over this deps object
      // used to replace the tracker entirely, so a production turn never indexed a call id and
      // Stop's onAbort found nothing to cancel.
      if (event.phase === 'call') gameRunningToolIds.add(event.id);
      else gameRunningToolIds.delete(event.id);
      forward?.(event);
    },
    // Stop is the ONLY path that ends tool tasks: cancel each by its real call id.
    onAbort: () => {
      if (gameRunningToolIds.size === 0) return;
      const ids = [...gameRunningToolIds];
      gameRunningToolIds.clear();
      for (const callId of ids) void cancelToolCall(callId).catch(() => {});
    },
    runLoop: (options) =>
      runAiOrchestratorLoop({
        ...options,
        executeToolFn: (name, args, toolDb, signal, loopCtx, callId) => {
          const ctx = gameTurnHolder.current;
          if (!ctx) throw new Error('GAME_TURN_CONTEXT_MISSING');
          return name === GAME_ROSTER_TOOL
            ? Promise.resolve(gameRosterSnapshot(ctx.roster))
            : (options.executeToolFn ?? dispatchAiToolCall)(name, args, toolDb, signal, loopCtx, callId);
        },
      }),
  };
}

/**
 * One real engine turn through the shared chat-turn runtime, with game-owned transcript.
 * `autoApprove:false` + `mutationPolicy:'approve'` parks mutations on the host approval card.
 * Per-turn data (roster, history, channel) rides the module holder, read when runLoop runs.
 */
export function prepareGameChatTurn(
  db: TaskPlannerDatabase,
  context: GameTurnContext,
  clientTurnId: string,
  options: { onToolEvent?: (event: ChatTurnToolEvent) => void } = {}
): {
  /** Runs inside the registry slot: publishes this turn's context, then returns the request. */
  prepare(): Promise<ChatTurnRequest>;
  /** The single deps source for this turn; registry materializes the entry with it. */
  deps: ChatTurnRuntimeDeps;
  parseOutcome(outcome: ChatTurnOutcome): string;
} {
  const deps: ChatTurnRuntimeDeps = createGameTurnDeps(db, options.onToolEvent);

  return {
    deps,
    async prepare() {
      gameTurnHolder.set(context); // overwrite — never clear
      const [apiKey, config, capability] = await Promise.all([
        getNineRouterApiKey(db),
        getNineRouterConfig(db),
        gameCapabilities(db),
      ]);
      if (!apiKey?.trim()) throw new Error('Chưa cấu hình API Key AI trong Cài đặt.');
      const names = context.recipients.map((agent) => `${agent.id} (${agent.name} · ${agent.role})`).join(', ');
      const leader = context.roster.find((agent) => agent.isLead);
      const systemMessages = [
        gameCapabilityPrompt(capability),
        context.channel === 'broadcast'
          ? `Tin này gửi tới toàn bộ roster: ${names}. Gắn tên agent khi trả lời cho từng người.`
          : `Tin này gửi tới ${names}. Trả lời với tư cách agent này.`,
        leader
          ? `Leader duy nhất: ${leader.name} (${leader.id}). Leader quản lý/chia việc; agent báo cáo/hỏi input qua send_message; brainstorm chỉ khi leader mời.`
          : 'Không có leader trong roster; không tự tạo leader và không dispatch thay leader.',
        `Hiện trạng roster: ${gameRosterSnapshot(context.roster)}. Dùng capability/skill và trạng thái bận/rảnh/xếp hàng để phối hợp; không random, không bịa kỹ năng, không đọc ledger team.`,
      ].map((content) => ({ role: 'system' as const, content }));
      const tools = context.roster.length > 0
        ? [...gameToolsForTurn(capability), gameRosterToolDefinition()]
        : gameToolsForTurn(capability);
      return {
        threadId: GAME_CHAT_THREAD_ID,
        scopeKey: GAME_CHAT_THREAD_ID,
        clientTurnId,
        text: context.lastUserText,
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
      };
    },
    parseOutcome(outcome) {
      if (outcome.phase === 'complete') return outcome.content?.trim() || 'Không có phản hồi từ engine AI.';
      if (outcome.phase === 'error') throw new Error(outcome.error?.message ?? 'Lỗi engine AI.');
      if (outcome.phase === 'cancelled') return 'Thao tác đã bị từ chối; không có dữ liệu bị thay đổi.';
      if (outcome.phase === 'aborted') return 'Đã dừng lượt này.';
      return 'Đã dừng thu thập bằng chứng; câu trả lời có thể chưa đầy đủ.';
    },
  };
}
