import type { TaskPlannerDatabase } from '../../../db';
import type { ChatGeneratedFile, ChatMessage, ChatTokenUsage } from '../../../types/models';
import type { RemoteToolTarget } from '../../../types/sshFsTool';
import {
  runAiOrchestratorLoop,
  dispatchAiToolCall,
  type AiOrchestratorLoopResult,
} from '../../../services/ai/aiOrchestratorLoop';
import { saveMessage } from '../../../db/repositories/chatRepo';
import { describeToolMutationWithContext, normalizeToolName } from '../../../services/ai/aiTools';
import { stripThinkingBlocks } from '../../../services/ai/nineRouterClient';
import type { ChatCompletionMessage } from '../../../services/ai/types';
import {
  preparePatch,
  type ArtifactPatchProposal,
  type ArtifactToolRefusal,
  type ArtifactToolResult,
} from '../../../services/ai/patchProposal';

export type ChatTurnStatus =
  | 'idle'
  | 'preparing'
  | 'streaming'
  | 'tool'
  | 'synthesizing'
  | 'awaiting-approval'
  | 'complete'
  | 'tool-limit'
  | 'error'
  | 'aborted';

export type ChatTurnPhase = 'complete' | 'cancelled' | 'aborted' | 'error' | 'tool-limit';

export interface ChatTurnToolEvent {
  id: string;
  name: string;
  phase: 'call' | 'result';
  durationMs?: number;
  /** Serialized tool arguments (D-04: expandable details, never auto-expanded). */
  args?: string;
  result?: string;
}

export interface ChatTurnApprovalInfo {
  toolName: string;
  summary: string;
  /** Conversation + tool call identity; the control plane keys pending cards by these. */
  conversationId?: string | undefined;
  toolCallId?: string | undefined;
  /** Prepared, immutable artifact patch shown in the diff card. */
  patch?: ArtifactPatchProposal;
}

export interface ChatTurnErrorInfo {
  code: string;
  message: string;
}

export interface ChatTurnRequest {
  threadId: string;
  scopeKey: string;
  /** Client-generated UUID; deduped by the conversation runtime registry. */
  clientTurnId?: string | undefined;
  text: string;
  retryUserMessageId?: string;
  autoApprove: boolean;
  model: string;
  endpoint: string;
  apiKey: string;
  systemMessages: Array<{ role: 'system'; content: string }>;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  tools: unknown[];
  maxTokens?: number;
  /**
   * Opt-in round ceiling. Omitted by every production host: a turn then runs until the model
   * stops calling tools or the user stops it, so a long evidence-gathering turn is not cut
   * off. Only a caller that genuinely wants a bound sets one.
   */
  maxToolRounds?: number;
  /** Provider context window, when the host resolves one (auto-compaction threshold). */
  contextWindowTokens?: number;
  /** WR-19: CR this turn is bound to; tool calls outside it are rejected. */
  crScopeId?: string;
  /**
   * Phase 47 D-13: explicit remote target from the active chat scope. Forwarded into the real
   * drawer turn's dispatch options so SSH git reads use exactly this host/repo/branch.
   */
  remoteTarget?: RemoteToolTarget;
  /** 261126-rfx: exact attached identities validated for this turn's tool family. */
  attachedPaths?: string[];
  /** Phase 34 D-31: AI Office attribution forwarded into the persisted assistant row. */
  agentId?: string | undefined;
  agentName?: string | undefined;
  agentKind?: 'lead' | 'employee' | undefined;
  messageKind?: 'instruction' | 'report' | 'synthesis' | 'plan' | undefined;
  /** D-12: employee turns write no user row, so concurrent turns cannot fake human bubbles. */
  persistUserMessage?: boolean | undefined;
  /** D-12: `read-only` refuses every mutation before the artifact and auto-approve branches. */
  mutationPolicy?: 'approve' | 'read-only' | undefined;
  /**
   * D-09/D-21: awaited at every loop round boundary including round 1, with the turn
   * signal. Messages it returns are appended by the loop before the next model call.
   */
  beforeToolRound?:
    | ((round: number, signal: AbortSignal) => Promise<ChatCompletionMessage[] | void>)
    | undefined;
}

export interface ChatTurnOutcome {
  phase: ChatTurnPhase;
  requestId: string;
  userMessageId: string | null;
  content?: string;
  cancellationResult?: string;
  error?: ChatTurnErrorInfo;
  /**
   * Why an `aborted` outcome aborted. An abort RESOLVES this outcome (it does not throw), so the
   * host's `.then` is the only place an app exit can be seen — and without this field it could
   * not tell an app exit (an interruption worth reporting) from the user pressing Stop.
   */
  reason?: 'user-stop' | 'app-exit' | undefined;
}

export const POLICY_BLOCKED_TURN_ERROR: ChatTurnErrorInfo = {
  code: 'policy_blocked',
  message:
    'Chính sách thiết bị hết hạn hoặc bị thu hồi. Liên hệ admin để cập nhật quyền.',
};

export interface ChatTurnRuntimeDeps {
  runLoop: typeof runAiOrchestratorLoop;
  saveMessage: typeof saveMessage;
  describeMutation: typeof describeToolMutationWithContext;
  /**
   * Single request choke point: applied inside start() to every turn, including retry and
   * programmatic starts. Returns a possibly-rewritten request (policy model clamp), or null
   * to refuse the turn before any provider call or persistence.
   */
  enforceRequest?: ((request: ChatTurnRequest) => ChatTurnRequest | null) | undefined;
  /** Prepares the artifact patch shown before approval; injectable for tests. */
  preparePatch?: typeof preparePatch;
  db: TaskPlannerDatabase;
  onStatus?: (status: ChatTurnStatus) => void;
  onDelta?: (text: string) => void;
  onToolEvent?: (event: ChatTurnToolEvent) => void;
  onAwaitingApproval?: (info: ChatTurnApprovalInfo) => void;
  onCompleted?: (message: { content: string; tokenUsage: ChatTokenUsage }) => void;
  onError?: (error: ChatTurnErrorInfo) => void;
  /**
   * Explicit Stop hook: the host cancels every RUNNING tool task for this tab by call id
   * through the Rust registry BEFORE the local controller is aborted. Registry owns liveness;
   * abort() alone only stops the UI turn and must never cancel a tool by itself.
   */
  onAbort?: (() => void) | undefined;
  /** Tool-produced files, forwarded to the host so it can keep rendering them. */
  onFileGenerated?: (file: ChatGeneratedFile) => void;
  /** Cumulative per-turn usage, so a coordinator never re-sums round deltas. */
  onUsage?: (usage: ChatTokenUsage) => void;
}

export interface ChatTurnRuntime {
  start(request: ChatTurnRequest): Promise<ChatTurnOutcome>;
  retry(): Promise<ChatTurnOutcome>;
  /**
   * Stop the turn. `reason` rides through to the `aborted` OUTCOME (which resolves rather than
   * throws), so a host can tell an app exit from a user Stop. Defaults to `'user-stop'`.
   */
  abort(reason?: 'user-stop' | 'app-exit'): void;
  resolveApproval(approved: boolean): void;
  getStatus(): ChatTurnStatus;
  getToolLimitRounds(): number | null;
  isRunning(): boolean;
  drainPersistence(): Promise<void>;
}

/**
 * Production deps for a host that wires the standard orchestrator and chat persistence.
 * Keeps those imports out of every host component so exactly one wiring point exists.
 */
export function createDefaultChatTurnDeps(
  db: TaskPlannerDatabase
): Pick<ChatTurnRuntimeDeps, 'runLoop' | 'saveMessage' | 'describeMutation' | 'preparePatch' | 'db'> {
  return {
    runLoop: runAiOrchestratorLoop,
    saveMessage,
    describeMutation: describeToolMutationWithContext,
    preparePatch,
    db,
  };
}

/** UI-SPEC AI-turn-failure copy with every provider detail stripped (T-25.3-23). */
export const SANITIZED_TURN_ERROR =
  "Không thể xử lý yêu cầu: lỗi kết nối nhà cung cấp AI. Bấm 'Thử lại' để gửi lại lượt này mà không mất ngữ cảnh.";

/**
 * 261129-docx-media: classify provider failures without trusting the thrown string.
 * Only the typed NineRouterClientError contract carries a whitelisted detail line; plain
 * stream Errors are classified by safe patterns and always get fixed planner copy, so a
 * patched `Error` with a fake `.code` or a raw provider body can never leak into the UI.
 */
export function classifyTurnError(err: unknown): ChatTurnErrorInfo {
  const code = (err as { code?: unknown } | null)?.code;
  const message = err instanceof Error ? err.message : String(err);
  const typedProvider = err instanceof Error && err.name === 'NineRouterClientError';
  // Whitelist: a detail line is shown only when it is one of the fixed messages the
  // provider client itself throws. Everything else (including `apiKey=sk-...`) is dropped.
  const detail =
    typedProvider && (
      /^API Error \(\d{3}\): /.test(message) ||
      /^Lỗi gửi yêu cầu tới 9router/.test(message) ||
      /^Lỗi kết nối tới /.test(message) ||
      /Thời gian chờ phản hồi từ máy chủ AI/.test(message)
    )
      ? message.slice(0, 240)
      : '';

  if (typedProvider && (code === 'NETWORK_ERROR' || code === 'TIMEOUT')) {
    return {
      code: 'provider_unreachable',
      message: `${detail || 'Máy chủ AI không phản hồi.'} Kiểm tra endpoint/API Key trong Cài đặt AI rồi bấm 'Thử lại'.`,
    };
  }
  if (typedProvider && (code === 'REMOTE_ERROR' || code === 'INVALID_RESPONSE')) {
    return {
      code: 'provider_rejected',
      message: `${detail || 'Nhà cung cấp AI từ chối yêu cầu.'} Bấm 'Thử lại' sau khi sửa cấu hình.`,
    };
  }
  // Plain Errors from streamChatEvents are redacted at source but still arbitrary text.
  // Pattern-match the cause; never echo the message.
  if (/timeout|timed out|Thời gian chờ phản hồi|ERR_CONNECTION|ECONNREFUSED|refused|network|CORS|Lỗi gửi yêu cầu tới 9router|Lỗi kết nối tới /i.test(message)) {
    return {
      code: 'provider_unreachable',
      message: "Máy chủ AI không phản hồi hoặc không thể kết nối. Kiểm tra endpoint/API Key trong Cài đặt AI, khởi chạy daemon local nếu cần, rồi bấm 'Thử lại'.",
    };
  }
  if (/^API Error \(4\d{2}\)/.test(message) || /unauthorized|forbidden|invalid key|invalid api key|authentication/i.test(message)) {
    return {
      code: 'provider_rejected',
      message: 'Nhà cung cấp AI từ chối yêu cầu (cấu hình, API Key hoặc quyền truy cập). Kiểm tra Cài đặt AI rồi bấm "Thử lại".',
    };
  }
  return {
    code: 'request_failed',
    message: SANITIZED_TURN_ERROR,
  };
}

export const formatToolLimitMessage = (rounds: number): string =>
  `Đã dừng thu thập bằng chứng sau ${rounds} vòng. Câu trả lời có thể chưa đầy đủ — xem danh sách công cụ bên trên hoặc thử lại với câu hỏi hẹp hơn.`;

/**
 * Only reachable if an injected loop reports `loopLimitReached` without the runtime having
 * passed a ceiling — production hosts pass none, so this is a defensive terminal state, not
 * a normal outcome. It deliberately names no round count it cannot vouch for.
 */
export const TOOL_LIMIT_UNCAPPED_MESSAGE =
  'Đã dừng thu thập bằng chứng. Câu trả lời có thể chưa đầy đủ — xem danh sách công cụ bên trên.';

const DECLINED_CANCELLATION = JSON.stringify({
  cancelled: true,
  message: 'Người dùng đã từ chối thao tác này. Không có dữ liệu nào bị thay đổi.',
});

const PATCH_TOOL_NAME = 'patch_artifact_section';

/** D-12: structural refusal for an employee turn, before any approval path. */
export const READ_ONLY_REFUSAL = JSON.stringify({
  cancelled: true,
  code: 'READ_ONLY_EMPLOYEE',
  message:
    'Nhân viên AI chỉ được đọc dữ liệu. Thao tác ghi này bị từ chối và không có thay đổi nào được thực hiện.',
});

const SYNTHESIS_STATUS_MARKER = 'tổng hợp';

function isAbortError(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    (err as { name?: string }).name === 'AbortError'
  );
}

export function createChatTurnRuntime(deps: ChatTurnRuntimeDeps): ChatTurnRuntime {
  let status: ChatTurnStatus = 'idle';
  let running = false;
  let toolLimitRounds: number | null = null;
  let requestId: string | null = null;
  let controller: AbortController | null = null;
  let approvalResolver: ((approved: boolean) => void) | null = null;
  let declined = false;
  let parkedArtifactPatch = false;
  let lastRequest: ChatTurnRequest | null = null;
  let lastUserMessageId: string | null = null;
  let pendingSave: Promise<ChatMessage> | null = null;
  /** Guard so explicit Stop cancels registry tools exactly once per turn. */
  let stopToolsRequested = false;

  const publish = (next: ChatTurnStatus) => {
    if (status === next) return;
    status = next;
    deps.onStatus?.(next);
  };

  const isCurrent = (id: string, ctrl: AbortController) =>
    requestId === id && !ctrl.signal.aborted;

  const resolveApproval = (approved: boolean) => {
    const resolver = approvalResolver;
    approvalResolver = null;
    // An artifact patch rejection records only its own decision (D-04); it must not
    // discard later successful cards in the same turn.
    if (!approved && !parkedArtifactPatch) declined = true;
    parkedArtifactPatch = false;
    resolver?.(approved);
  };

  /** Why the CURRENT turn was aborted; read by every `phase: 'aborted'` return. */
  let abortReason: 'user-stop' | 'app-exit' = 'user-stop';

  const abort = (reason: 'user-stop' | 'app-exit' = 'user-stop') => {
    if (!running) return;
    abortReason = reason;
    // Registry-first: every live tool task for this tab is cancelled by its real call id
    // before the local loop is aborted. Guard against re-entry so repeated Stop clicks do
    // not re-cancel tasks already settled.
    if (!stopToolsRequested) {
      stopToolsRequested = true;
      deps.onAbort?.();
    }
    controller?.abort();
    // A turn parked on an approval must not stay parked after abort.
    resolveApproval(false);
    declined = false;
    // 37.1 UAT gap 1: abort must be AUTHORITATIVE, not advisory. `running` used to clear
    // only in `start()`'s `finally`, i.e. once `deps.runLoop()` settled — and a loop parked
    // on an unabortable provider call never settles, so every later `start()` threw
    // `TURN_IN_PROGRESS` and the runtime was permanently wedged. Detaching the controller
    // here makes the late loop result a no-op: `isCurrent()` already rejects it, and
    // `start()`'s `finally` only touches `running` when `controller === turnController`.
    controller = null;
    approvalResolver = null;
    running = false;
    publish('aborted');
  };

  const start = async (rawRequest: ChatTurnRequest): Promise<ChatTurnOutcome> => {
    if (running) throw new Error('TURN_IN_PROGRESS');

    // Single choke point for send AND retry: no turn reaches the LLM with a model or
    // authorization state that policy refused. Refusal happens before any persistence.
    const request = deps.enforceRequest?.(rawRequest) ?? (deps.enforceRequest ? null : rawRequest);
    if (!request) {
      const requestId = crypto.randomUUID();
      publish('error');
      deps.onError?.(POLICY_BLOCKED_TURN_ERROR);
      return { phase: 'error', requestId, userMessageId: null, error: POLICY_BLOCKED_TURN_ERROR };
    }

    running = true;
    toolLimitRounds = null;
    // `undefined` means "no ceiling": the loop then ends only on the model's own stop or an
    // abort. A host that passes a value still gets the bounded behaviour, and the reported
    // round count is that same value — never a default nobody asked for.
    const requestedRounds = request.maxToolRounds;
    const maxToolRounds =
      typeof requestedRounds === 'number' &&
      Number.isFinite(requestedRounds) &&
      requestedRounds > 0
        ? Math.max(1, Math.floor(requestedRounds))
        : undefined;
    declined = false;
    approvalResolver = null;
    stopToolsRequested = false;
    lastRequest = request;
    const turnId = crypto.randomUUID();
    const turnController = new AbortController();
    requestId = turnId;
    controller = turnController;

    // Published before the first await so the host can paint loading feedback (D-19).
    publish('preparing');

    let userMessageId: string | null = null;

    try {
      if (request.retryUserMessageId) {
        const candidate = (await deps.db.chatMessages.get(
          request.retryUserMessageId
        )) as ChatMessage | undefined;
        if (
          candidate &&
          candidate.role === 'user' &&
          candidate.threadId === request.threadId &&
          candidate.content === request.text
        ) {
          userMessageId = candidate.id;
        }
      }
      if (!isCurrent(turnId, turnController)) {
        return { phase: 'aborted', requestId: turnId, userMessageId, reason: abortReason };
      }
      if (!userMessageId && request.persistUserMessage !== false) {
        const saved = await (pendingSave = deps.saveMessage(
          { threadId: request.threadId, role: 'user', content: request.text },
          deps.db
        ));
        userMessageId = saved.id;
      }
      if (userMessageId) lastUserMessageId = userMessageId;

      if (!isCurrent(turnId, turnController)) {
        publish('aborted');
        return { phase: 'aborted', requestId: turnId, userMessageId, reason: abortReason };
      }

      let fullResponse = '';
      let tokenUsage: ChatTokenUsage = {};
      let cancellationResult: string | undefined;
      // Tool badges must name the tool on the result event too; the loop only reports the call id.
      const toolNames = new Map<string, string>();
      // Thinking blocks are never shown; the host receives only the newly visible remainder.
      let displayed = '';
      const generatedFiles: ChatGeneratedFile[] = [];
      const startedAt = Date.now();
      // Request-local caches: the serialized loop reports each call's id before it is
      // checked and dispatched, so a prepared proposal is keyed by that exact call.
      let currentCallId: string | null = null;
      const preparedPatches = new Map<string, ArtifactPatchProposal>();
      const preparePatchFn = deps.preparePatch ?? preparePatch;

      const result: AiOrchestratorLoopResult = await deps.runLoop({
        endpoint: request.endpoint,
        apiKey: request.apiKey,
        model: request.model,
        messages: [
          ...request.systemMessages,
          ...request.history,
          { role: 'user', content: request.text },
        ],
        tools: request.tools as any[],
        ...(maxToolRounds !== undefined ? { maxLoops: maxToolRounds } : {}),
        ...(typeof request.maxTokens === 'number' && Number.isFinite(request.maxTokens) && request.maxTokens > 0
          ? { maxTokens: request.maxTokens }
          : {}),
        db: deps.db,
        signal: turnController.signal,
        ...(request.remoteTarget ? { remoteTarget: request.remoteTarget } : {}),
        ...(request.attachedPaths ? { attachedPaths: request.attachedPaths } : {}),
        // 37.1 §4.2: `beforeToolRound` is the ONE way a message reaches a running turn.
        // The coordinator's drain reads the durable log and returns what to append.
        ...(request.beforeToolRound
          ? { beforeToolRound: (r: number) => request.beforeToolRound!(r, turnController.signal) }
          : {}),
        keepRecentToolOutputs: 20,
        maxOldToolChars: 100_000,
        compactAtRatio: 0.9,
        ...(request.contextWindowTokens ? { contextWindowTokens: request.contextWindowTokens } : {}),
        executeToolFn: (name, args, toolDb, signal, _options, loopCallId) => {
          // Post-approve execution returns the exact prepared proposal, never a recompute
          // against an editor that may have moved on (T-27-02).
          const callId = loopCallId ?? currentCallId;
          const prepared = callId ? preparedPatches.get(callId) : undefined;
          if (prepared) return Promise.resolve(JSON.stringify(prepared));
          return dispatchAiToolCall(name, args, toolDb, signal, {
            allowMutation: request.autoApprove,
            ...(request.crScopeId ? { crScopeId: request.crScopeId } : {}),
            ...(callId ? { callId } : {}),
            ...(request.remoteTarget ? { remoteTarget: request.remoteTarget } : {}),
            ...(request.attachedPaths ? { attachedPaths: request.attachedPaths } : {}),
            ...(request.threadId ? { threadId: request.threadId } : {}),
          });
        },
        onTextChunk: (delta) => {
          if (!isCurrent(turnId, turnController)) return;
          fullResponse += delta;
          const stripped = stripThinkingBlocks(fullResponse);
          if (stripped.length > displayed.length) {
            const visibleDelta = stripped.slice(displayed.length);
            displayed = stripped;
            publish('streaming');
            deps.onDelta?.(visibleDelta);
          }
        },
        onStatusChange: (loopStatus) => {
          // Stop must be authoritative: the loop keeps unwinding after abort and its late
          // callbacks must never drag a terminal 'aborted' turn back to an active stage.
          if (!isCurrent(turnId, turnController)) return;
          if (loopStatus && loopStatus.includes(SYNTHESIS_STATUS_MARKER)) {
            publish('synthesizing');
          }
        },
        onUsage: (usage) => {
          // Phase 38 D-09: cache tokens are charged as input, so a multi-round turn must
          // sum them too — keeping only the last round's value would under-charge.
          // The cache keys stay ABSENT when no round reported one, so a cache-less turn's
          // persisted usage keeps its exact shape.
          const cacheRead = (tokenUsage.cacheReadTokens || 0) + (usage.cacheReadTokens || 0);
          const cacheCreation =
            (tokenUsage.cacheCreationTokens || 0) + (usage.cacheCreationTokens || 0);
          tokenUsage = {
            promptTokens: (tokenUsage.promptTokens || 0) + (usage.promptTokens || 0),
            completionTokens: (tokenUsage.completionTokens || 0) + (usage.completionTokens || 0),
            totalTokens: (tokenUsage.totalTokens || 0) + (usage.totalTokens || 0),
            ...(cacheRead > 0 ? { cacheReadTokens: cacheRead } : {}),
            ...(cacheCreation > 0 ? { cacheCreationTokens: cacheCreation } : {}),
          };
          deps.onUsage?.(tokenUsage);
        },
        onToolCall: (call) => {
          if (isCurrent(turnId, turnController)) publish('tool');
          currentCallId = call.id;
          toolNames.set(call.id, call.name);
          deps.onToolEvent?.({
            id: call.id,
            name: call.name,
            phase: 'call',
            args: JSON.stringify(call.args ?? {}),
          });
        },
        onToolResult: (callId, toolResult, durationMs) => {
          if (isCurrent(turnId, turnController)) publish('tool');
          deps.onToolEvent?.({
            id: callId,
            name: toolNames.get(callId) ?? callId,
            phase: 'result',
            durationMs,
            result: toolResult,
          });
        },
        onFileGenerated: (file) => {
          generatedFiles.push(file);
          deps.onFileGenerated?.(file);
        },
        onMutationCheck: async (toolName, args) => {
          // T6S/T6U: employees advertise the full DB payload under `mutationPolicy:'approve'`.
          // Only an explicit read-only turn refuses here; an approve turn must take the same
          // park -> resolve path as the lead (resolved by the host control plane).
          if (request.mutationPolicy === 'read-only') {
            return { proceed: false, cancellationResult: READ_ONLY_REFUSAL };
          }
          // Fixed guard order (T-25.3-21): artifact patch, auto-approve, explicit wait.
          // Analysis Mode is a prompt preference only; it never blocks or bypasses execution.
          if (normalizeToolName(toolName) === PATCH_TOOL_NAME) {
            const callId = currentCallId;
            const prepared: ArtifactToolResult = await preparePatchFn(deps.db, args);
            if (!isCurrent(turnId, turnController)) {
              return { proceed: false, cancellationResult: DECLINED_CANCELLATION };
            }
            if ((prepared as ArtifactToolRefusal).refused === true) {
              // Structured refusals surface immediately; nothing to approve (D-10).
              return { proceed: false, cancellationResult: JSON.stringify(prepared) };
            }
            const proposal = prepared as ArtifactPatchProposal;
            if (callId) preparedPatches.set(callId, proposal);

            const summary = await deps.describeMutation(toolName, args, deps.db);
            if (!isCurrent(turnId, turnController)) {
              return { proceed: false, cancellationResult: DECLINED_CANCELLATION };
            }
            if (approvalResolver !== null) {
              return {
                proceed: false,
                cancellationResult: JSON.stringify({
                  cancelled: true,
                  code: 'APPROVAL_ALREADY_PENDING',
                  message: 'Lượt này đang chờ phê duyệt một thao tác khác. Hãy quyết định card hiện tại trước khi gửi thao tác mới.',
                }),
              };
            }
            parkedArtifactPatch = true;
            // Resolver is installed before publishing so a synchronous subscriber
            // cannot lose the click.
            const approved = await new Promise<boolean>((resolve) => {
              approvalResolver = resolve;
              publish('awaiting-approval');
              deps.onAwaitingApproval?.({
                toolName,
                summary,
                patch: proposal,
                ...(request.scopeKey ? { conversationId: request.scopeKey } : {}),
                ...(callId ? { toolCallId: callId } : {}),
              });
            });
            parkedArtifactPatch = false;
            if (approved) return { proceed: true };
            const rejectedJson = JSON.stringify({
              cancelled: true,
              message: 'Người dùng đã từ chối đề xuất chỉnh sửa này. Trình soạn thảo không thay đổi.',
            });
            if (callId) preparedPatches.delete(callId);
            return { proceed: false, cancellationResult: rejectedJson };
          }

          // Analysis Mode does not gate execution: auto-approve still wins when the user enabled it.
          if (request.autoApprove) {
            return { proceed: true };
          }
          const summary = await deps.describeMutation(toolName, args, deps.db);
          if (!isCurrent(turnId, turnController)) return { proceed: false, cancellationResult: DECLINED_CANCELLATION };
          // A runtime resolves ONE park per turn. A second concurrent card would overwrite
          // the resolver and leave the first tool parked forever, so refuse it loudly before
          // publishing a card the control plane cannot settle.
          if (approvalResolver !== null) {
            return {
              proceed: false,
              cancellationResult: JSON.stringify({
                cancelled: true,
                code: 'APPROVAL_ALREADY_PENDING',
                message: 'Lượt này đang chờ phê duyệt một thao tác khác. Hãy quyết định card hiện tại trước khi gửi thao tác mới.',
              }),
            };
          }
          // Resolver is installed BEFORE publish/callback so a synchronous control-plane
          // resolve cannot be lost; the artifact branch uses the same order.
          const approved = await new Promise<boolean>((resolve) => {
            approvalResolver = resolve;
            publish('awaiting-approval');
            deps.onAwaitingApproval?.({
              toolName,
              summary,
              ...(request.scopeKey ? { conversationId: request.scopeKey } : {}),
              ...(currentCallId ? { toolCallId: currentCallId } : {}),
            });
          });
          if (!approved) cancellationResult = DECLINED_CANCELLATION;
          return approved
            ? { proceed: true }
            : { proceed: false, cancellationResult: DECLINED_CANCELLATION };
        },
      });

      fullResponse = result.fullResponse || fullResponse;
      // WR-09: the loop's own total wins, but it must not strip the cache fields the
      // per-round accumulation above collected — a cache-less result would otherwise
      // overwrite a cache-inclusive sum and under-charge the persisted message usage.
      tokenUsage = result.tokenUsage
        ? {
            ...result.tokenUsage,
            ...(result.tokenUsage.cacheReadTokens === undefined &&
            tokenUsage.cacheReadTokens !== undefined
              ? { cacheReadTokens: tokenUsage.cacheReadTokens }
              : {}),
            ...(result.tokenUsage.cacheCreationTokens === undefined &&
            tokenUsage.cacheCreationTokens !== undefined
              ? { cacheCreationTokens: tokenUsage.cacheCreationTokens }
              : {}),
          }
        : tokenUsage;

      if (!isCurrent(turnId, turnController)) {
        publish('aborted');
        return { phase: 'aborted', requestId: turnId, userMessageId, reason: abortReason };
      }

      if (declined) {
        publish('complete');
        return {
          phase: 'cancelled',
          requestId: turnId,
          userMessageId,
          ...(cancellationResult ? { cancellationResult } : {}),
        };
      }

      if (result.loopLimitReached) {
        // A ceiling is the only way the loop can report this now, so `maxToolRounds` is
        // normally set; the uncapped branch keeps an injected loop honest instead of
        // silently reporting success.
        toolLimitRounds = maxToolRounds ?? null;
        publish('tool-limit');
        return {
          phase: 'tool-limit', requestId: turnId, userMessageId,
          error: {
            code: 'tool_limit',
            message:
              maxToolRounds !== undefined
                ? formatToolLimitMessage(maxToolRounds)
                : TOOL_LIMIT_UNCAPPED_MESSAGE,
          },
        };
      }

      if (result.truncated) {
        const error: ChatTurnErrorInfo = {
          code: 'truncated',
          message: "Phản hồi của nhà cung cấp AI đã chạm giới hạn độ dài; nội dung chưa hoàn chỉnh không được lưu. Bấm 'Thử lại' hoặc điều chỉnh giới hạn đầu ra rồi gửi lại.",
        };
        publish('error');
        deps.onError?.(error);
        return { phase: 'error', requestId: turnId, userMessageId, error };
      }

      const clean = stripThinkingBlocks(fullResponse);
      if (!clean.trim()) {
        const error: ChatTurnErrorInfo = {
          code: 'invalid_response',
          message: SANITIZED_TURN_ERROR,
        };
        publish('error');
        deps.onError?.(error);
        return { phase: 'error', requestId: turnId, userMessageId, error };
      }

      // Only a validated complete turn reaches IndexedDB (T-25.3-22).
      await (pendingSave = deps.saveMessage(
        {
          threadId: request.threadId,
          role: 'assistant',
          content: clean,
          tokenUsage,
          durationMs: Date.now() - startedAt,
          ...(generatedFiles.length > 0 ? { generatedFiles } : {}),
          ...(request.agentId ? { agentId: request.agentId } : {}),
          ...(request.agentName ? { agentName: request.agentName } : {}),
          ...(request.agentKind ? { agentKind: request.agentKind } : {}),
          ...(request.messageKind ? { messageKind: request.messageKind } : {}),
        },
        deps.db
      ));
      if (!isCurrent(turnId, turnController)) {
        return { phase: 'aborted', requestId: turnId, userMessageId, reason: abortReason };
      }

      publish('complete');
      deps.onCompleted?.({ content: clean, tokenUsage });
      return { phase: 'complete', requestId: turnId, userMessageId, content: clean };
    } catch (err) {
      if (isAbortError(err) || turnController.signal.aborted) {
        // An external AbortController abort can reach this path without `abort()` being
        // called; the registry must still be told to cancel this tab's live tools.
        if (!stopToolsRequested) {
          stopToolsRequested = true;
          deps.onAbort?.();
        }
        publish('aborted');
        return { phase: 'aborted', requestId: turnId, userMessageId, reason: abortReason };
      }
      const error = classifyTurnError(err);
      publish('error');
      deps.onError?.(error);
      return { phase: 'error', requestId: turnId, userMessageId, error };
    } finally {
      if (controller === turnController) {
        controller = null;
        approvalResolver = null;
        running = false;
      }
    }
  };

  const retry = async (): Promise<ChatTurnOutcome> => {
    if (!lastRequest) throw new Error('NO_TURN_TO_RETRY');
    return start({
      ...lastRequest,
      ...(lastUserMessageId ? { retryUserMessageId: lastUserMessageId } : {}),
    });
  };

  return {
    start,
    retry,
    abort,
    resolveApproval,
    getStatus: () => status,
    getToolLimitRounds: () => toolLimitRounds,
    isRunning: () => running,
    // Chỉ chờ write đã bắt đầu, không chờ provider có thể bỏ qua abort.
    drainPersistence: async () => { await pendingSave?.catch(() => {}); },
  };
}
