import {
  createChatTurnRuntime,
  type ChatTurnRuntime,
  type ChatTurnRuntimeDeps,
  type ChatTurnRequest,
} from './chatTurnRuntime';

/** Stable conversation identity shared by drawer tabs, team and game modal. */
export type ConversationKey = string;

export function conversationKeyOf(ids: {
  conversationId?: string | undefined;
  threadId?: string | undefined;
  sessionId?: string | undefined;
}): ConversationKey {
  const id = ids.conversationId || ids.threadId || ids.sessionId;
  if (!id) throw new Error('CONVERSATION_KEY_REQUIRED');
  return `conversation:${id}`;
}

type Outcome = Awaited<ReturnType<ChatTurnRuntime['start']>>;
type DepsFactory = (key: ConversationKey, viewId: string) => ChatTurnRuntimeDeps;

interface PendingTurn {
  request: ChatTurnRequest;
  resolve: (outcome: Outcome) => void;
  reject: (error: unknown) => void;
}

interface Entry {
  runtime: ChatTurnRuntime;
  /** View aliases only; dropping one never touches the turn. */
  views: Set<string>;
  queue: PendingTurn[];
  active: { promise: Promise<unknown>; pending: PendingTurn } | null;
  dedupe: Map<string, Promise<Outcome>>;
}

export interface ConversationRuntimeRegistry {
  /** Attach a view alias to the one runtime for this conversation. */
  get(
    key: ConversationKey,
    viewId: string,
    createDeps?: () => ChatTurnRuntimeDeps
  ): ChatTurnRuntime;
  peek(key: ConversationKey): ChatTurnRuntime | undefined;
  /** Submit through the single active turn; a busy conversation queues FIFO. */
  submit(key: ConversationKey, request: ChatTurnRequest): Promise<Outcome>;
  /** UI unmount/close/thread switch: detach a view alias, never abort. */
  releaseView(key: ConversationKey, viewId: string): void;
  /** Explicit Stop by user; only this conversation is aborted. */
  abort(key: ConversationKey, reason?: 'user-stop' | 'app-exit'): void;
  /** App exit / global Stop only. */
  abortAll(reason?: 'user-stop' | 'app-exit'): void;
  getSnapshot(): Readonly<Record<ConversationKey, ChatTurnRuntime>>;
}

/**
 * One active turn + FIFO queue per conversation. Runtime ownership is independent of
 * views/tabs: closing a surface only drops its alias, and only an explicit Stop or app
 * exit aborts the turn. `createChatTurnRuntime` remains the single engine.
 */
export function createConversationRuntimeRegistry(
  factory?: DepsFactory
): ConversationRuntimeRegistry {
  const entries = new Map<ConversationKey, Entry>();

  const ensure = (
    key: ConversationKey,
    viewId: string,
    createDeps?: () => ChatTurnRuntimeDeps
  ): Entry => {
    let entry = entries.get(key);
    if (!entry) {
      const deps = createDeps?.() ?? factory?.(key, viewId) ?? ({} as ChatTurnRuntimeDeps);
      entry = {
        runtime: createChatTurnRuntime(deps),
        views: new Set(),
        queue: [],
        active: null,
        dedupe: new Map(),
      };
      entries.set(key, entry);
    }
    entry.views.add(viewId);
    return entry;
  };

  const pump = (entry: Entry): void => {
    if (entry.active || entry.queue.length === 0) return;
    const next = entry.queue.shift()!;
    const active = {
      pending: next,
      // start() publishes 'preparing' before its first await (and may reject before
      // calling runLoop), so mark the slot synchronously rather than after a microtask.
      promise: (async () => {
        try {
          const outcome = await entry.runtime.start(next.request);
          next.resolve(outcome);
        } catch (error: unknown) {
          next.reject(error);
        } finally {
          entry.active = null;
          pump(entry);
        }
      })(),
    };
    entry.active = active;
  };

  const enqueue = (key: ConversationKey, request: ChatTurnRequest): Promise<Outcome> => {
    const entry = ensure(key, request.scopeKey || request.threadId);
    const clientTurnId = request.clientTurnId;
    if (clientTurnId) {
      const existing = entry.dedupe.get(clientTurnId);
      if (existing) return existing;
    }
    const promise = new Promise<Outcome>((resolve, reject) => {
      entry.queue.push({ request, resolve, reject });
    });
    if (clientTurnId) {
      entry.dedupe.set(clientTurnId, promise);
      void promise
        .finally(() => {
          if (entry.dedupe.get(clientTurnId) === promise) entry.dedupe.delete(clientTurnId);
        })
        .catch(() => {});
    }
    pump(entry);
    return promise;
  };

  return {
    get(key, viewId, createDeps) {
      return ensure(key, viewId, createDeps).runtime;
    },
    peek(key) {
      return entries.get(key)?.runtime;
    },
    submit: enqueue,
    releaseView(key, viewId) {
      entries.get(key)?.views.delete(viewId);
      // The entry stays alive: an in-flight turn must survive every view unmount.
    },
    abort(key, reason = 'user-stop') {
      if (reason !== 'user-stop' && reason !== 'app-exit') return;
      const entry = entries.get(key);
      if (!entry) return;
      for (const pending of entry.queue.splice(0)) {
        pending.reject(new Error(`TURN_ABORTED:${reason}`));
      }
      entry.dedupe.clear();
      entry.runtime.abort();
    },
    abortAll(reason = 'app-exit') {
      if (reason !== 'user-stop' && reason !== 'app-exit') return;
      for (const key of entries.keys()) this.abort(key, reason);
    },
    getSnapshot() {
      return Object.fromEntries([...entries].map(([key, entry]) => [key, entry.runtime]));
    },
  };
}
