/**
 * Turn adapter — builds the ordinary drawer turn's request + deps (Task A, DESIGN Rev 6/7 §2).
 *
 * Contract: `buildTurn` validates synchronously and returns `{ prepare, deps }`. EVERY heavy
 * step (DB reads, config, compaction, history, intent routing, tool discovery) runs inside
 * `prepare(slot)`, with a cancellation checkpoint after each one. That is what stops turn 2's
 * prelude from overlapping turn 1's (R2-B1).
 *
 * hostContext carries three async resolvers because those prompt fragments need the DB
 * (grounding reads the scoped entity, conventions read the CR's target systems, mentions read
 * mentioned entities). They are invoked INSIDE prepare — after P2, so `config.charLimit` is
 * available — never by the shell before `buildTurn`. Rev 8 will document this; see the
 * coordinator message of 2026-12-01.
 */
import type { ActiveScope } from '../AIChatDrawer';
import type { TaskPlannerDatabase } from '../../../db';
import type { RemoteToolTarget } from '../../../types/sshFsTool';
import {
  compactThreadContext,
  sanitizeHistoryTurns,
} from '../../../services/ai/contextCompaction';
import { getMessagesByThreadId } from '../../../db/repositories/chatRepo';
import { getNineRouterApiKey, getNineRouterConfig } from '../../../services/ai/nineRouterTokenService';
import { routeIntent, type IntentLabel } from '../../../services/ai/intentRouter';
import { getMcpServers, discoverGatedMcpTools, discoverGraphitiSqlMcpTools } from '../../../services/ai/mcpClient';
import { SOURCE_TOOL_NAMES } from '../../../services/ai/graphitiRules';
import { getOracleToolConfig } from '../../../services/ai/oracleSqlclService';
import { getSshFsToolConfig } from '../../../services/ai/sshFsToolService';
import { getToolsForTurnWithRemote } from '../../../services/ai/chatTurnTools';
import type { ChatTurnRequest, ChatTurnRuntimeDeps } from './chatTurnRuntime';
import type { AiToolDefinition } from '../../../services/ai/aiTools';
import type { TurnSlot } from './conversationRuntimeRegistry';
import { TurnAbortedError } from './conversationRuntimeRegistry';
import { ordinaryPrompt, standalonePrompt, type DrawerPromptContext } from './turnPrompt';
import {
  GAME_EXTRA_TOOL_HANDLERS,
  ExtraToolNotAllowlistedError,
  assertExtraToolHandlersAllowlisted,
  assertExtraToolKeySetMatches,
} from './toolPayload';

export { ExtraToolNotAllowlistedError };

/**
 * P2 refused because no NineRouter key is stored. The drawer renders its own "open Settings"
 * card for this (HEAD did it inline at `AIChatDrawer.tsx:1672-1680`), so it gets a type rather
 * than a message match.
 */
export class MissingApiKeyError extends Error {
  constructor() {
    super('MISSING_API_KEY');
    this.name = 'MissingApiKeyError';
  }
}

export interface DrawerHostContext {
  shell: 'drawer';
  scope: ActiveScope;
  /** Shell pins the clock (no DB read); adapter never calls dayjs()/getTodayDateString(). */
  clock: { todayStr: string; weekday: string; time: string };
  /** Static: built from the attached-path list the shell already holds. */
  referencedFilesBlock: string;
  // NOTE (Rev 8b): every resolver degrades instead of throwing — HEAD wraps each DB-backed
  // fragment in its own try/catch and logs, so a failed grounding/conventions/graphiti load
  // never fails the turn. The shells own that catch+log; the adapter calls straight through.
  /** Resolves the scoped grounding block. Runs inside prepare, after config is known. */
  resolveSystemInstruction: (config: { charLimit: number | undefined }) => Promise<string>;
  /** Global + repo conventions block ('' when nothing applies or the load failed). */
  resolveConventions: (config: { charLimit: number | undefined }) => Promise<string>;
  /** Mentioned-entity grounding blocks. */
  resolveMentionedContexts: () => Promise<string[]>;
  /**
   * Graphiti rules block. Runs INSIDE prepare (it reads `getGraphitiSqlServers(db)`), and it is
   * called even for standalone turns — HEAD resolves it outside the `if (!isStandaloneChat)`
   * branch. The shell keeps HEAD's swallow-and-log and returns ''.
   */
  resolveGraphitiSkillSegment: (text: string) => Promise<string>;
  isStandaloneChat: boolean;
  isCrScope: boolean;
  currentRemoteTarget: RemoteToolTarget | null;
  attachedPaths: string[] | null;
  tabConfigMcpEnabled: boolean;
}

export interface BaseAdapterInput {
  db: TaskPlannerDatabase;
  threadId: string;
  scopeKey: string;
  text: string;
  clientTurnId: string;
  /** Used by P3 compaction only: discovery cannot be cancelled (documented ceiling). */
  signal: AbortSignal;
  retryUserMessageId?: string | undefined;
  /**
   * Drawer only: the eager user row is written before the slot opens, so its id is known only
   * inside prepare. Resolved in P4 and used for BOTH the history exclusion and the request's
   * `retryUserMessageId` (the engine then reuses that row instead of writing a duplicate).
   */
  resolveRetryUserMessageId?: (() => Promise<string | undefined>) | undefined;
  /** Extra tool handlers dispatched BEFORE dispatchAiToolCall (allowlist enforced). */
  extraToolHandlers?: Record<string, (args: Record<string, unknown>) => Promise<string> | string>;
  /** Extra tool definitions advertised alongside those handlers (same key set). */
  extraTools?: AiToolDefinition[];
}

export type AdapterInput = BaseAdapterInput & {
  hostContext: DrawerHostContext;
  ui: DrawerAdapterUiHooks;
  /** View id the host's deps factory is keyed by (the drawer tab id). */
  hostViewId: string;
};

/**
 * Host-owned hooks. The drawer's runtime deps carry ~200 lines of tab-scoped UI fan-out
 * (status → badges, tool events → debug rail + server-empty notice, approval, error), so the
 * adapter does NOT rebuild them: the host passes the deps factory it already owns, and this
 * module owns only request assembly. That keeps Task A a pure move, not a rewrite.
 */
export interface DrawerAdapterUiHooks {
  /** Opens the debug turn row for this turn (host: aiDebugService.startTurn). */
  onTurnStarted?: (info: {
    scope: string;
    model: string;
    systemPrompt: string;
    userText: string;
    history: unknown[];
    tools: unknown[];
  }) => void;
  /** Shell mirrors endpoint/contextWindowTokens/defaultModel into its own refs (loop fallback). */
  onConfigResolved?: (config: { endpoint: string; contextWindowTokens?: number; defaultModel?: string }) => void;
  /** Resolves the model for this turn (device policy can clamp it). */
  resolveModel: () => string;
  /** Shell-owned warning when a configured source MCP server yields no tools. */
  onSourceToolsMissing?: (() => void) | undefined;
  /** The host's per-tab deps (status, tool events, approval, error, abort, saveMessage). */
  createDeps: (tabId: string, threadId: string) => ChatTurnRuntimeDeps;
}

export interface TurnAdapterOutput {
  prepare(slot: TurnSlot): Promise<ChatTurnRequest>;
  deps: ChatTurnRuntimeDeps;
}

/** Re-exported for the roster tests; the allowlist itself lives with the payload builder. */
export const ADAPTER_EXTRA_TOOL_HANDLERS = GAME_EXTRA_TOOL_HANDLERS;

/** Synchronous validation only: no awaits, no DB, so callers can build inside render paths. */
export async function buildTurn(input: AdapterInput): Promise<TurnAdapterOutput> {
  if (!input.threadId) throw new Error('ADAPTER_INPUT_MISSING_THREAD_ID');
  if (!input.clientTurnId) throw new Error('ADAPTER_INPUT_MISSING_CLIENT_TURN_ID');
  if (input.hostContext.shell !== 'drawer') throw new Error('ADAPTER_SHELL_NOT_SUPPORTED_IN_TASK_A');
  // Handlers must be allowlisted. The extra tools/handlers KEY SET must also match, but only
  // when extra tools are advertised: the drawer passes neither, and a handler-only call is the
  // Task A shape (the game passes both at Task D).
  assertExtraToolHandlersAllowlisted(input.extraToolHandlers);
  if (input.extraTools && input.extraTools.length > 0) {
    assertExtraToolKeySetMatches(input.extraTools, input.extraToolHandlers);
  }

  const { db, hostContext } = input;
  const isStandaloneChat = hostContext.isStandaloneChat;

  const discardIfCancelled = (slot: TurnSlot) => {
    if (slot.isCancelled()) throw new TurnAbortedError('user-stop');
  };

  async function prepare(slot: TurnSlot): Promise<ChatTurnRequest> {
    // ---- P1: the thread row must exist and belong to this shell's scope ----------------
    const thread = await db.chatThreads.get(input.threadId);
    if (!thread) throw new Error(`THREAD_MISSING: ${input.threadId}`);
    const scopeMatches =
      thread.scopeType === hostContext.scope.type &&
      (thread.scopeKey === input.scopeKey ||
        thread.scopeKey.startsWith(`${input.scopeKey}:chat:`));
    if (!scopeMatches) {
      throw new Error(
        `THREAD_SCOPE_MISMATCH: thread=${thread.scopeType}/${thread.scopeKey} turn=${hostContext.scope.type}/${input.scopeKey}`
      );
    }
    discardIfCancelled(slot);

    // ---- P2: config + api key ---------------------------------------------------------
    const apiKey = await getNineRouterApiKey(db);
    const config = await getNineRouterConfig(db);
    discardIfCancelled(slot);
    input.ui.onConfigResolved?.({
      endpoint: config.endpoint,
      ...(config.contextWindowTokens ? { contextWindowTokens: config.contextWindowTokens } : {}),
      ...(config.defaultModel ? { defaultModel: config.defaultModel } : {}),
    });
    discardIfCancelled(slot);
    if (!apiKey) throw new MissingApiKeyError();

    // ---- P2': DB-backed prompt fragments (resolvers run INSIDE the slot) ---------------
    const promptCtx: DrawerPromptContext = {
      clock: hostContext.clock,
      systemInstruction: '',
      conventionsSegment: '',
      graphitiSkillSegment: '',
      referencedFilesBlock: hostContext.referencedFilesBlock,
    };
    let mentionedContexts: string[] = [];
    if (!isStandaloneChat) {
      // Resolvers are contract-bound to return a degraded value (''/[]) rather than throw; the
      // shells catch + log (Rev 8b). No try/catch here: a silent swallow would hide the log.
      promptCtx.systemInstruction = await hostContext.resolveSystemInstruction({
        charLimit: config.charLimit,
      });
      discardIfCancelled(slot);

      promptCtx.conventionsSegment = await hostContext.resolveConventions({
        charLimit: config.charLimit,
      });
      discardIfCancelled(slot);
    }

    // Runs for standalone turns too: HEAD resolves the rules block outside the standalone
    // branch (`AIChatDrawer.tsx:1838`), so skipping it here would drift the golden fixture.
    promptCtx.graphitiSkillSegment = await hostContext.resolveGraphitiSkillSegment(input.text);
    discardIfCancelled(slot);

    if (!isStandaloneChat) {
      mentionedContexts = await hostContext.resolveMentionedContexts();
      discardIfCancelled(slot);
    }

    // ---- P3: compaction (the only step that receives the host abort signal) ------------
    if (apiKey && config.endpoint) {
      try {
        await compactThreadContext({
          threadId: input.threadId,
          db,
          endpoint: config.endpoint,
          apiKey,
          model: input.ui.resolveModel(),
          signal: input.signal,
        });
      } catch {
        // Best-effort, exactly like the pre-refactor drawer.
      }
    }
    discardIfCancelled(slot);

    // ---- P4: history after the last boundary ------------------------------------------
    const allThreadMsgs = await getMessagesByThreadId(input.threadId, db);
    let boundaryIndex = -1;
    for (let i = allThreadMsgs.length - 1; i >= 0; i--) {
      if (allThreadMsgs[i]?.isContextBoundary) {
        boundaryIndex = i;
        break;
      }
    }
    const historyMsgs = boundaryIndex >= 0 ? allThreadMsgs.slice(boundaryIndex + 1) : allThreadMsgs;
    const retryUserMessageId =
      input.retryUserMessageId ?? (await input.resolveRetryUserMessageId?.());
    const historyTurns = sanitizeHistoryTurns(historyMsgs, retryUserMessageId ?? undefined);
    discardIfCancelled(slot);

    // ---- P5: intent (drawer only) ------------------------------------------------------
    let turnIntent: IntentLabel | null = null;
    try {
      const routed = await routeIntent(input.text, {
        completeJsonArgs: {
          endpoint: config.endpoint,
          apiKey,
          model: input.ui.resolveModel(),
        },
        recentTurns: historyTurns.slice(-3),
        signal: input.signal,
      });
      turnIntent = routed.intent;
    } catch {
      // A routing failure only keeps the full payload; never blocks the turn (HEAD).
    }
    discardIfCancelled(slot);

    // ---- P6: tool discovery + payload ---------------------------------------------------
    let dynamicMcpTools: AiToolDefinition[] = [];
    const sourceEnabled = (await getMcpServers(db)).some(
      (s) => s.id === 'svng-source' && s.enabled
    );
    // NOTE (ceiling): mcpClient discovery has no signal parameter; it settles on its own
    // 10s bound. Stop during P6 takes effect at the P7 checkpoint, not mid-discovery.
    try {
      dynamicMcpTools = await discoverGraphitiSqlMcpTools(db);
    } catch {
      // HEAD: discovery failure degrades to no MCP tools, never blocks the turn.
    }
    const missingSourceTool =
      sourceEnabled &&
      !dynamicMcpTools.some((tool) => SOURCE_TOOL_NAMES.includes(tool.function.name as never));
    if (missingSourceTool) input.ui.onSourceToolsMissing?.();
    if (hostContext.tabConfigMcpEnabled) {
      try {
        dynamicMcpTools = [...dynamicMcpTools, ...(await discoverGatedMcpTools(db))];
      } catch {
        // Same as HEAD: gated discovery failure leaves the graphiti/sql set only.
      }
    }
    discardIfCancelled(slot);

    const [oracleCfg, sshFsCfg] = await Promise.all([
      getOracleToolConfig(db).catch(() => null),
      getSshFsToolConfig(db).catch(() => null),
    ]);
    const toolsForTurn = getToolsForTurnWithRemote({
      effectiveAnalysisMode: true,
      dynamicMcpTools,
      standaloneCapability: isStandaloneChat,
      globalSshConfigReady: Boolean(sshFsCfg?.sshConfigId),
      hasRemoteTarget: Boolean(hostContext.scope.type === 'remote' && hostContext.currentRemoteTarget),
      oracleConfigReady: Boolean(oracleCfg?.sshConfigId && oracleCfg?.connectionString),
      intent: turnIntent,
    });
    discardIfCancelled(slot);

    // ---- P7: synchronous final assembly ------------------------------------------------
    const systemPrompt = isStandaloneChat
      ? standalonePrompt(promptCtx)
      : ordinaryPrompt({ ...promptCtx, mentionedContexts });

    input.ui.onTurnStarted?.({
      scope:
        hostContext.scope.title ||
        `${hostContext.scope.type}${hostContext.scope.id ? `:${hostContext.scope.id}` : ''}`,
      model: input.ui.resolveModel(),
      systemPrompt,
      userText: input.text,
      history: historyTurns,
      tools: toolsForTurn,
    });

    discardIfCancelled(slot);

    return {
      threadId: input.threadId,
      scopeKey: input.scopeKey,
      clientTurnId: input.clientTurnId,
      text: input.text,
      ...(retryUserMessageId
        ? { retryUserMessageId, persistUserMessage: false }
        : {}),
      autoApprove: false,
      model: input.ui.resolveModel(),
      endpoint: config.endpoint,
      apiKey,
      systemMessages: [{ role: 'system', content: systemPrompt }],
      history: historyTurns,
      tools: toolsForTurn,
      ...(config.contextWindowTokens ? { contextWindowTokens: config.contextWindowTokens } : {}),
      ...(hostContext.isCrScope && hostContext.scope.id ? { crScopeId: hostContext.scope.id } : {}),
      ...(hostContext.currentRemoteTarget ? { remoteTarget: hostContext.currentRemoteTarget } : {}),
      ...(hostContext.attachedPaths ? { attachedPaths: hostContext.attachedPaths } : {}),
    };
  }

  // The host owns the tab-scoped deps (UI fan-out, debug rail, server-empty notice). The
  // adapter's contract is request assembly; passing the host's own factory keeps behaviour
  // byte-identical while removing the payload construction from the shell.
  const deps = input.ui.createDeps(input.hostViewId, input.threadId);

  return { prepare, deps };
}
