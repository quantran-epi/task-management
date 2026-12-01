import type { TaskPlannerDatabase } from '../../../db';
import { capToolEvents } from './toolTaskStore';
import {
  createChatTurnRuntime,
  type ChatTurnApprovalInfo,
  type ChatTurnRuntime,
  type ChatTurnRuntimeDeps,
  type ChatTurnRequest,
  type ChatTurnStatus,
  type ChatTurnToolEvent,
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

/** Thrown when a hosted turn (or a queued one) was cancelled by Stop / app exit. */
export class TurnAbortedError extends Error {
  readonly reason: 'user-stop' | 'app-exit';
  constructor(reason: 'user-stop' | 'app-exit' = 'user-stop') {
    super(`TURN_ABORTED:${reason}`);
    this.name = 'TurnAbortedError';
    this.reason = reason;
  }
}

export function isTurnAbortedError(value: unknown): value is TurnAbortedError {
  return (
    value instanceof TurnAbortedError ||
    (typeof value === 'object' &&
      value !== null &&
      (value as { name?: unknown }).name === 'TurnAbortedError')
  );
}

export const RUNTIME_DEPS_UNRESOLVED = 'RUNTIME_DEPS_UNRESOLVED';

export type Outcome = Awaited<ReturnType<ChatTurnRuntime['start']>>;

/** Host only reads this shape. Registry writes it inside `notify`. */
export type ConversationPhase = 'idle' | 'queued' | 'preparing' | 'running';

export interface ConversationViewState {
  status: ChatTurnStatus;
  phase: ConversationPhase;
  running: boolean;
  queuedCount: number;
  streamingText: string;
  toolEvents: ChatTurnToolEvent[];
  pendingApproval: ChatTurnApprovalInfo | null;
}

/** Module-level constant so `useSyncExternalStore` fallbacks keep one stable reference. */
/**
 * The subset of view state that drives layout/controls (badge, phase, chip, card). Streaming
 * text is deliberately excluded: a drawer subscribing to full view state would re-render on
 * every token and lose the 50ms coalescing of its tab store.
 */
export interface ConversationUiSignal {
  status: ChatTurnStatus;
  phase: ConversationPhase;
  running: boolean;
  queuedCount: number;
  /** Tool-step list (identity changes once per tool event, never per token). */
  toolEvents: ChatTurnToolEvent[];
  pendingApproval: ChatTurnApprovalInfo | null;
}

export const EMPTY_UI_SIGNAL: ConversationUiSignal = {
  status: 'idle',
  phase: 'idle',
  running: false,
  queuedCount: 0,
  toolEvents: [],
  pendingApproval: null,
};

export const EMPTY_VIEW_STATE: ConversationViewState = {
  status: 'idle',
  phase: 'idle',
  running: false,
  queuedCount: 0,
  streamingText: '',
  toolEvents: [],
  pendingApproval: null,
};

/** Preparer checkpoint handle. `abort` marks this flag synchronously, even mid-await. */
export interface TurnSlot {
  isCancelled(): boolean;
}

interface PendingTurn {
  /** 'submit' = run the preparer; 'retry' = the engine's own lastRequest. */
  kind: 'submit' | 'retry';
  prepare?: (slot: TurnSlot) => Promise<ChatTurnRequest>;
  resolve: (outcome: Outcome) => void;
  reject: (error: unknown) => void;
  cancelled: boolean;
  /**
   * WHY it was cancelled. Without this, a turn aborted by app exit reported `user-stop` (the
   * default), so hosts could not tell "the user pressed Stop" — which is not an interruption —
   * from "the app died mid-turn", which is. Set by `abortEntry` before the slot is released.
   */
  abortReason?: 'user-stop' | 'app-exit' | undefined;
}

interface Entry {
  runtime: ChatTurnRuntime | null;
  deps: ChatTurnRuntimeDeps | null;
  views: Set<string>;
  listeners: Set<() => void>;
  queue: PendingTurn[];
  /** The exact pending currently in the slot; `abort` flips its flag. */
  activePending: PendingTurn | null;
  phase: ConversationPhase;
  dedupe: Map<string, Promise<Outcome>>;
  /** One live retry at a time so a double-click never queues two. */
  retryInFlight: Promise<Outcome> | null;
  status: ChatTurnStatus;
  streamingText: string;
  toolEvents: ChatTurnToolEvent[];
  pendingApproval: ChatTurnApprovalInfo | null;
  /** Stable object identity for `useSyncExternalStore`. */
  viewStateCache: ConversationViewState;
  /** UI-signal listeners: fire only when status/phase/queue/approval change. */
  signalListeners: Set<() => void>;
  signalCache: ConversationUiSignal;
}

export interface SubmitOptions {
  /** Materializes the entry's deps (and runtime) if this is the first turn on the key. */
  createDeps?: () => ChatTurnRuntimeDeps;
  viewId?: string;
  clientTurnId?: string;
}

export type PreparedRequest = ChatTurnRequest | ((slot: TurnSlot) => Promise<ChatTurnRequest>);

type DepsFactory = (key: ConversationKey, viewId: string) => ChatTurnRuntimeDeps;

export interface ConversationRuntimeRegistry {
  /** Attach a view alias and get this conversation's one runtime. Throws if no deps resolve. */
  get(key: ConversationKey, viewId: string, createDeps?: () => ChatTurnRuntimeDeps): ChatTurnRuntime;
  /** Never ensures or materializes; `undefined` means this conversation never had a turn. */
  peek(key: ConversationKey): ChatTurnRuntime | undefined;
  /** One active turn per conversation; a busy conversation queues FIFO. */
  submit(key: ConversationKey, prepared: PreparedRequest, options?: SubmitOptions): Promise<Outcome>;
  /** Retry rides the queue as a normal turn so a following submit cannot hit TURN_IN_PROGRESS. */
  retry(key: ConversationKey, options?: { viewId?: string }): Promise<Outcome>;
  subscribeView(key: ConversationKey, viewId: string, listener: () => void): () => void;
  /** Like `subscribeView` but never fires for streaming-text-only updates (C-M1). */
  subscribeUiSignal(key: ConversationKey, viewId: string, listener: () => void): () => void;
  getUiSignal(key: ConversationKey): ConversationUiSignal | undefined;
  getViewState(key: ConversationKey): ConversationViewState | undefined;
  viewsOf(key: ConversationKey): readonly string[];
  /**
   * Re-attach a view alias without materializing a runtime or throwing when deps are absent.
   * Needed because `subscribeUiSignal` adds the alias only on SUBSCRIBE, and a close→reopen does
   * not re-subscribe (the key is unchanged), so the alias must be re-added explicitly. `get()`
   * cannot serve: it throws when the entry has no deps yet.
   */
  retainView(key: ConversationKey, viewId: string): void;
  /** UI unmount/close/thread switch: detach a view alias, never abort. */
  releaseView(key: ConversationKey, viewId: string): void;
  /** Explicit Stop by user; only this conversation is aborted. */
  abort(key: ConversationKey, reason?: 'user-stop' | 'app-exit'): void;
  /** App exit / global Stop only. */
  abortAll(reason?: 'user-stop' | 'app-exit'): void;
  /** Only conversations that have materialized a runtime. */
  getSnapshot(): Readonly<Record<ConversationKey, ChatTurnRuntime>>;
  /** Await every in-flight assistant-row write (db swap / teardown). */
  drainAllPersistence(): Promise<void>;
}

const derivePhase = (entry: Entry): ConversationPhase =>
  entry.phase === 'running'
    ? 'running'
    : entry.activePending
      ? 'preparing'
      : entry.queue.length > 0
        ? 'queued'
        : 'idle';

/** Single writer of view state. Rebuilds the cached object only when a field changed. */
const notify = (entry: Entry): void => {
  const phase = derivePhase(entry);
  const cached = entry.viewStateCache;
  if (
    cached.status === entry.status &&
    cached.phase === phase &&
    cached.queuedCount === entry.queue.length &&
    cached.streamingText === entry.streamingText &&
    cached.toolEvents === entry.toolEvents &&
    cached.pendingApproval === entry.pendingApproval
  ) {
    entry.phase = phase;
    return;
  }
  entry.phase = phase;
  entry.viewStateCache = {
    status: entry.status,
    phase,
    running: phase === 'running',
    queuedCount: entry.queue.length,
    streamingText: entry.streamingText,
    toolEvents: entry.toolEvents,
    pendingApproval: entry.pendingApproval,
  };
  entry.listeners.forEach((listener) => listener());

  // UI-signal listeners only wake on a layout/control change, never on a text delta.
  const signal = entry.signalCache;
  if (
    signal.status === entry.status &&
    signal.phase === phase &&
    signal.queuedCount === entry.queue.length &&
    signal.toolEvents === entry.toolEvents &&
    signal.pendingApproval === entry.pendingApproval
  ) {
    return;
  }
  entry.signalCache = {
    status: entry.status,
    phase,
    running: phase === 'running',
    queuedCount: entry.queue.length,
    toolEvents: entry.toolEvents,
    pendingApproval: entry.pendingApproval,
  };
  entry.signalListeners.forEach((listener) => listener());
};

/**
 * One active turn + FIFO queue per conversation. Runtime ownership is independent of
 * views/tabs: closing a surface only drops its alias, and only an explicit Stop or app
 * exit aborts the turn. `createChatTurnRuntime` remains the single engine.
 */
export function createConversationRuntimeRegistry(
  factory?: DepsFactory
): ConversationRuntimeRegistry {
  const entries = new Map<ConversationKey, Entry>();

  const ensure = (key: ConversationKey, viewId: string): Entry => {
    let entry = entries.get(key);
    if (!entry) {
      entry = {
        runtime: null,
        deps: null,
        views: new Set(),
        listeners: new Set(),
        queue: [],
        activePending: null,
        phase: 'idle',
        dedupe: new Map(),
        retryInFlight: null,
        status: 'idle',
        streamingText: '',
        toolEvents: [],
        pendingApproval: null,
        viewStateCache: EMPTY_VIEW_STATE,
        signalListeners: new Set(),
        signalCache: EMPTY_UI_SIGNAL,
      };
      entries.set(key, entry);
    }
    entry.views.add(viewId);
    return entry;
  };

  const createEntryRuntime = (entry: Entry, deps: ChatTurnRuntimeDeps): ChatTurnRuntime =>
    createChatTurnRuntime({
      ...deps,
      onStatus: (status) => {
        entry.status = status;
        if (status === 'preparing') entry.streamingText = '';
        if (status !== 'awaiting-approval') entry.pendingApproval = null;
        deps.onStatus?.(status);
        notify(entry);
      },
      onDelta: (text) => {
        // B-M2: state + notify first, host callback second. A background host reads
        // registry.getViewState().streamingText inside its own onDelta, and a trailing
        // callback after notify would make it drop the final chunk.
        entry.streamingText += text;
        notify(entry);
        deps.onDelta?.(text);
      },
      // Same invariant as onDelta: publish the view state BEFORE the host callback, so a host
      // that reads getViewState() inside its own handler never sees a stale badge/card.
      onToolEvent: (event) => {
        entry.toolEvents = capToolEvents(entry.toolEvents, event);
        notify(entry);
        deps.onToolEvent?.(event);
      },
      onAwaitingApproval: (info) => {
        entry.pendingApproval = info;
        notify(entry);
        deps.onAwaitingApproval?.(info);
      },
    });

  const materialize = (
    entry: Entry,
    key: ConversationKey,
    viewId: string,
    createDeps?: () => ChatTurnRuntimeDeps
  ): ChatTurnRuntime => {
    if (entry.runtime) return entry.runtime;
    const deps = createDeps?.() ?? entry.deps ?? (factory ? factory(key, viewId) : null);
    if (!deps) throw new Error(RUNTIME_DEPS_UNRESOLVED);
    entry.deps = deps;
    entry.runtime = createEntryRuntime(entry, deps);
    return entry.runtime;
  };

  const pump = (entry: Entry): void => {
    if (entry.activePending || entry.queue.length === 0) {
      notify(entry);
      return;
    }
    const next = entry.queue.shift()!;
    entry.activePending = next;
    entry.phase = 'preparing';
    notify(entry);
    void (async () => {
      const slot: TurnSlot = { isCancelled: () => next.cancelled };
      // The reason this turn was cancelled, if it was. `abortEntry` records it on the pending so
      // an app-exit turn is not misreported as a user Stop.
      const aborted = () => new TurnAbortedError(next.abortReason ?? 'user-stop');
      try {
        let outcome: Outcome;
        if (next.kind === 'retry') {
          if (next.cancelled) throw aborted();
          entry.phase = 'running';
          notify(entry);
          outcome = await entry.runtime!.retry();
        } else {
          const request = next.cancelled ? null : await next.prepare!(slot);
          // No await between this check and start(): Stop cannot slip in between.
          if (!request || next.cancelled) throw aborted();
          entry.phase = 'running';
          notify(entry);
          outcome = await entry.runtime!.start(request);
        }
        next.resolve(outcome);
      } catch (error) {
        // A turn cancelled while its preparer held the slot must look like a Stop to the host,
        // never like a provider failure (the preparer's fetch aborts with its own error).
        next.reject(next.cancelled ? aborted() : error);
      } finally {
        // Identity guard: a Stop during prepare hands the slot view back immediately, so a
        // newer turn may already own `activePending` by the time this unwinds.
        if (entry.activePending === next) {
          entry.activePending = null;
          entry.phase = 'idle';
        }
        notify(entry);
        pump(entry);
      }
    })();
  };

  const enqueue = (
    key: ConversationKey,
    prepared: PreparedRequest,
    options: SubmitOptions
  ): Promise<Outcome> => {
    const viewId = options.viewId ?? 'submit';
    // Fail-fast at the call site: a turn with no deps must never reach the queue.
    const existingEntry = entries.get(key);
    const clientTurnId =
      options.clientTurnId ??
      (typeof prepared === 'function' ? undefined : prepared.clientTurnId);
    if (existingEntry && clientTurnId) {
      const existing = existingEntry.dedupe.get(clientTurnId);
      if (existing) {
        existingEntry.views.add(viewId);
        return existing;
      }
    }
    const entry = ensure(key, viewId);
    materialize(entry, key, viewId, options.createDeps);

    const promise = new Promise<Outcome>((resolve, reject) => {
      entry.queue.push({
        kind: 'submit',
        prepare: typeof prepared === 'function' ? prepared : async () => prepared,
        resolve,
        reject,
        cancelled: false,
      });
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

  const abortEntry = (key: ConversationKey, reason: 'user-stop' | 'app-exit'): void => {
    const entry = entries.get(key);
    if (!entry) return;
    // Idempotent and non-blocking: a preparing turn stays in the slot until pump's
    // finally releases it, so a second Stop only re-flags the same object.
    if (entry.activePending) {
      // Mark cancelled AND release the slot view now: the preparer still bails at its next
      // checkpoint, but the UI must show idle/Send the moment the user presses Stop.
      // The reason is stored on the pending: `pump` reads it when it builds the rejection, so an
      // app exit is not reported to the host as a user Stop.
      entry.activePending.cancelled = true;
      entry.activePending.abortReason = reason;
      entry.activePending = null;
      entry.phase = 'idle';
    }
    for (const pending of entry.queue.splice(0)) {
      pending.cancelled = true;
      pending.reject(new TurnAbortedError(reason));
    }
    entry.dedupe.clear();
    entry.retryInFlight = null;
    // The reason reaches the OUTCOME, not only the queue's rejection: an abort of a RUNNING turn
    // resolves `{ phase: 'aborted' }` (it does not throw), so this is the only way the host can
    // tell an app exit from a user Stop.
    entry.runtime?.abort(reason);
    notify(entry);
  };

  return {
    get(key, viewId, createDeps) {
      return materialize(ensure(key, viewId), key, viewId, createDeps);
    },
    peek(key) {
      return entries.get(key)?.runtime ?? undefined;
    },
    submit(key, prepared, options = {}) {
      return enqueue(key, prepared, options);
    },
    retry(key, options = {}) {
      const entry = entries.get(key);
      if (!entry?.runtime) return Promise.reject(new Error(RUNTIME_DEPS_UNRESOLVED));
      if (entry.retryInFlight) return entry.retryInFlight;
      entry.views.add(options.viewId ?? 'retry');
      const promise = new Promise<Outcome>((resolve, reject) => {
        entry.queue.push({ kind: 'retry', resolve, reject, cancelled: false });
      });
      entry.retryInFlight = promise;
      void promise
        .finally(() => {
          if (entry.retryInFlight === promise) entry.retryInFlight = null;
        })
        .catch(() => {});
      pump(entry);
      return promise;
    },
    subscribeView(key, viewId, listener) {
      const entry = ensure(key, viewId);
      entry.listeners.add(listener);
      return () => {
        entry.listeners.delete(listener);
      };
    },
    subscribeUiSignal(key, viewId, listener) {
      const entry = ensure(key, viewId);
      entry.signalListeners.add(listener);
      return () => {
        entry.signalListeners.delete(listener);
      };
    },
    getUiSignal(key) {
      return entries.get(key)?.signalCache;
    },
    getViewState(key) {
      return entries.get(key)?.viewStateCache;
    },
    viewsOf(key) {
      return [...(entries.get(key)?.views ?? [])];
    },
    retainView(key, viewId) {
      ensure(key, viewId);
    },
    releaseView(key, viewId) {
      entries.get(key)?.views.delete(viewId);
      // The entry stays alive: an in-flight turn must survive every view unmount.
      // ponytail: no eviction while a view is gone; add when memory is measured —
      // evict only when views.size===0 && !activePending && queue.length===0 && phase==='idle'.
    },
    abort(key, reason = 'user-stop') {
      if (reason !== 'user-stop' && reason !== 'app-exit') return;
      abortEntry(key, reason);
    },
    abortAll(reason = 'app-exit') {
      if (reason !== 'user-stop' && reason !== 'app-exit') return;
      for (const key of [...entries.keys()]) abortEntry(key, reason);
    },
    getSnapshot() {
      const snapshot: Record<ConversationKey, ChatTurnRuntime> = {};
      for (const [key, entry] of entries) {
        if (entry.runtime) snapshot[key] = entry.runtime;
      }
      return snapshot;
    },
    async drainAllPersistence() {
      await Promise.all(
        [...entries.values()].map((entry) => entry.runtime?.drainPersistence())
      );
    },
  };
}

// ---------------------------------------------------------------------------
// Shared registry: exactly one live registry per db. Every call site goes
// through `acquireSharedRegistry(db)`; the installer is not exported so the
// "one registry" invariant is enforced in one place.
// ---------------------------------------------------------------------------

let installed: { registry: ConversationRuntimeRegistry; db: TaskPlannerDatabase } | null = null;
let retiring: Promise<void> = Promise.resolve();

/**
 * Return the single live registry for `db`.
 * - none → create + install
 * - same db → adopt the instance
 * - different db → install a fresh registry, then retire the old one on a microtask
 *   (abort must never publish host callbacks inside render).
 */
export function acquireSharedRegistry(db: TaskPlannerDatabase): ConversationRuntimeRegistry {
  if (installed && installed.db === db) return installed.registry;
  const next = createConversationRuntimeRegistry();
  const previous = installed;
  installed = { registry: next, db };
  if (previous) {
    retiring = retiring
      .then(async () => {
        previous.registry.abortAll('app-exit');
        await previous.registry.drainAllPersistence();
      })
      .catch(() => {});
  }
  return next;
}

/** Await every registry already scheduled for retirement (tests / teardown). */
export function awaitRetiredRegistries(): Promise<void> {
  return retiring;
}

export function getInstalledRuntimeRegistry(): ConversationRuntimeRegistry | null {
  return installed?.registry ?? null;
}

/** App exit / global Stop. No-op when nothing is installed yet. */
export function abortAllChatTurns(reason: 'user-stop' | 'app-exit' = 'app-exit'): void {
  installed?.registry.abortAll(reason);
}

/** Test / app teardown only: abort and drop the reference. */
export function resetSharedRegistry(reason: 'user-stop' | 'app-exit' = 'app-exit'): void {
  const current = installed;
  if (!current) return;
  installed = null;
  current.registry.abortAll(reason);
  retiring = retiring.then(() => current.registry.drainAllPersistence()).catch(() => {});
}
