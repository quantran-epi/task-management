/**
 * Game chat adapter. Shares the drawer's AI engine/tool payload (including configured
 * Oracle connectors) but owns its own thread/history — no team assignment or chat data.
 */
import type { TaskPlannerDatabase } from '../../db';
import { getToolsForTurnWithRemote } from '../../services/ai/chatTurnTools';
import { dispatchAiToolCall, runAiOrchestratorLoop } from '../../services/ai/aiOrchestratorLoop';
import {
  createDefaultChatTurnDeps,
  type ChatTurnOutcome,
  type ChatTurnRequest,
  type ChatTurnRuntimeDeps,
  type ChatTurnToolEvent,
} from './runtime/chatTurnRuntime';
import {
  conversationKeyOf,
  type ConversationKey,
  type TurnSlot,
} from './runtime/conversationRuntimeRegistry';
import { buildTurn } from './runtime/turnAdapter';
import { cancelToolCall } from '../../services/sshService';

// Roster + capability primitives now live in leaf modules so `turnAdapter`/`gamePrompt` can use
// them without importing this file (which imports `buildTurn` back — that would be a cycle).
export {
  GAME_ROSTER_TOOL,
  GAME_BROADCAST_CHANNEL,
  gameRosterToolDefinition,
  gameRosterSnapshot,
  type GameRosterEntry,
} from './runtime/gameRoster';
export {
  gameCapabilities,
  gameCapabilityPrompt,
  type GameCapability,
} from './runtime/gameCapability';
import { GAME_ROSTER_TOOL, gameRosterSnapshot, type GameRosterEntry } from './runtime/gameRoster';
import type { GameCapability } from './runtime/gameCapability';

/** Same full tool payload as the ordinary drawer, without any team flag or shared chat history. */
export function gameToolsForTurn(capability: GameCapability) {
  return getToolsForTurnWithRemote({
    effectiveAnalysisMode: true,
    globalSshConfigReady: capability.sshReady,
    hasRemoteTarget: false,
    oracleConfigReady: capability.oracleReady,
  });
}

/**
 * Conversation key for one game thread. Task D replaces the old constant key with a per-thread
 * one: the transcript is now durable and a clear deletes the thread, so a fixed key would make a
 * fresh thread inherit the previous one's registry entry.
 */
export function gameChatKey(threadId: string): ConversationKey {
  return conversationKeyOf({ threadId });
}

/** Everything a single game turn needs, read when the loop runs. */
export interface GameTurnContext {
  /** Which team this turn belongs to; also the `game:<teamId>` scope key's entity id. */
  teamId: string;
  /** Model resolved by the shell for this turn. */
  model: string;
  recipients: readonly { id: string; name: string; role: string }[];
  channel: string;
  roster: readonly GameRosterEntry[];
  lastUserText: string;
}

/**
 * R3-HIGH-1: one context PER CONVERSATION KEY, never a single module-wide slot. Two teams (or a
 * remount racing a stale turn) would otherwise read each other's roster. Keyed by `gameChatKey`.
 */
const gameTurnContexts = new Map<ConversationKey, GameTurnContext>();

/** Called by the adapter for THIS entry's key — never a bare `set`. */
export function setGameTurnContext(key: ConversationKey, ctx: GameTurnContext): void {
  gameTurnContexts.set(key, ctx);
}

export function readGameTurnContext(key: ConversationKey): GameTurnContext | undefined {
  return gameTurnContexts.get(key);
}

export function clearGameTurnContext(key: ConversationKey): void {
  gameTurnContexts.delete(key);
}

/**
 * Live tool call ids for the game conversation. Same contract as the drawer index: the
 * explicit Stop path cancels each running tool by its real model call id (D-M1).
 */
const gameRunningToolIds = new Set<string>();

/**
 * Game deps: the default chat deps plus the per-turn roster dispatch and a Stop path that
 * cancels real model tool calls. `readContext` is injected so the closure holds THIS turn's key
 * rather than a module-wide holder (R3-HIGH-1).
 */
export function createGameTurnDeps(
  db: TaskPlannerDatabase,
  readContext: () => GameTurnContext | undefined,
  forward?: (event: ChatTurnToolEvent) => void
): ChatTurnRuntimeDeps {
  return {
    ...createDefaultChatTurnDeps(db),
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
          const ctx = readContext();
          if (!ctx) throw new Error('GAME_TURN_CONTEXT_MISSING');
          return name === GAME_ROSTER_TOOL
            ? Promise.resolve(gameRosterSnapshot(ctx.roster))
            : (options.executeToolFn ?? dispatchAiToolCall)(name, args, toolDb, signal, loopCtx, callId);
        },
      }),
  };
}

/** Outcome → the text the game shows in the transcript. Unchanged from the pre-adapter path. */
export function parseGameOutcome(outcome: ChatTurnOutcome): string {
  if (outcome.phase === 'complete') return outcome.content?.trim() || 'Không có phản hồi từ engine AI.';
  if (outcome.phase === 'error') throw new Error(outcome.error?.message ?? 'Lỗi engine AI.');
  if (outcome.phase === 'cancelled') return 'Thao tác đã bị từ chối; không có dữ liệu bị thay đổi.';
  if (outcome.phase === 'aborted') return 'Đã dừng lượt này.';
  return 'Đã dừng thu thập bằng chứng; câu trả lời có thể chưa đầy đủ.';
}

/**
 * One game turn through the SAME adapter the drawer uses. The shell (`AIOfficeGame`) owns the
 * thread, the controller and the registry submit; this builds the request + deps and publishes
 * this turn's per-key context so the roster handler reads the right one (R3-HIGH-1).
 */
export async function prepareGameChatTurn(
  db: TaskPlannerDatabase,
  threadId: string,
  context: GameTurnContext,
  clientTurnId: string,
  signal: AbortSignal,
  options: { onToolEvent?: (event: ChatTurnToolEvent) => void } = {}
): Promise<{ prepare(slot: TurnSlot): Promise<ChatTurnRequest>; deps: ChatTurnRuntimeDeps }> {
  const key = gameChatKey(threadId);
  const turn = await buildTurn({
    db,
    threadId,
    scopeKey: `game:${context.teamId}`,
    text: context.lastUserText,
    clientTurnId,
    signal,
    hostViewId: 'game-modal',
    hostContext: {
      shell: 'game',
      teamId: context.teamId,
      channel: context.channel,
      recipients: context.recipients,
      roster: context.roster,
      lastUserText: context.lastUserText,
    },
    ui: {
      resolveModel: () => context.model,
      createDeps: () => createGameTurnDeps(db, () => readGameTurnContext(key), options.onToolEvent),
    },
  });

  return {
    deps: turn.deps,
    prepare: async (slot: TurnSlot) => {
      // Publish this turn's context BEFORE the prelude: the roster handler may run during the
      // loop, and the map is keyed by THIS thread so two teams can never read each other's.
      setGameTurnContext(key, context);
      return turn.prepare(slot);
    },
  };
}
