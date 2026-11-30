import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TaskPlannerDatabase } from '../../src/db';
import {
  TurnAbortedError,
  acquireSharedRegistry,
  awaitRetiredRegistries,
  conversationKeyOf,
  createConversationRuntimeRegistry,
  getInstalledRuntimeRegistry,
  isTurnAbortedError,
  resetSharedRegistry,
  abortAllChatTurns,
  EMPTY_VIEW_STATE,
  RUNTIME_DEPS_UNRESOLVED,
  type ConversationRuntimeRegistry,
} from '../../src/components/ai/runtime/conversationRuntimeRegistry';
import { createTabTurnRegistry } from '../../src/components/ai/runtime/tabRuntimes';
import type { ChatTurnRequest, ChatTurnRuntimeDeps } from '../../src/components/ai/runtime/chatTurnRuntime';

const KEY_A = conversationKeyOf({ conversationId: 'conv-a' });
const KEY_B = conversationKeyOf({ sessionId: 'conv-b' });

const request = (text: string, extra: Partial<ChatTurnRequest> = {}): ChatTurnRequest => ({
  threadId: 'thread-a',
  scopeKey: 'conv-a',
  text,
  autoApprove: false,
  model: 'model-a',
  endpoint: 'http://localhost',
  apiKey: 'key',
  systemMessages: [],
  history: [],
  tools: [],
  ...extra,
});

const hangingDeps = (): ChatTurnRuntimeDeps => ({
  runLoop: vi.fn(() => new Promise(() => {})) as never,
  saveMessage: vi.fn(async () => ({ id: 'msg-1' })) as never,
  describeMutation: vi.fn() as never,
  // retry() re-reads the persisted user row before restarting.
  db: { chatMessages: { get: async () => undefined } } as never,
});

/** Let the pump's async IIFE reach `runtime.start` (status preparing, running true). */
const settleIntoRunning = async (runtime: { isRunning(): boolean }) => {
  await vi.waitFor(() => expect(runtime.isRunning()).toBe(true));
};

const dbA = { name: 'db-a' } as unknown as TaskPlannerDatabase;
const dbB = { name: 'db-b' } as unknown as TaskPlannerDatabase;

afterEach(async () => {
  resetSharedRegistry('app-exit');
  await awaitRetiredRegistries();
});

describe('conversation runtime registry — view state and queue (PHASE2-TASK1)', () => {
  it('same conversation in two views shares one runtime; different conversations do not', () => {
    const registry = createConversationRuntimeRegistry(hangingDeps);
    const first = registry.get(KEY_A, 'drawer-tab-1');
    expect(registry.get(KEY_A, 'team-view')).toBe(first);
    expect(registry.get(KEY_B, 'game-modal')).not.toBe(first);
  });

  it('key derivation prefers conversationId over threadId/sessionId', () => {
    expect(conversationKeyOf({ conversationId: 'c', threadId: 't', sessionId: 's' })).toBe(
      conversationKeyOf({ conversationId: 'c' })
    );
  });

  it('fails fast with RUNTIME_DEPS_UNRESOLVED and leaves peek undefined', () => {
    const registry = createConversationRuntimeRegistry();
    expect(() => registry.get(KEY_A, 'drawer')).toThrow(RUNTIME_DEPS_UNRESOLVED);
    expect(registry.peek(KEY_A)).toBeUndefined();
  });

  it('a subscribe-only entry aborts without throwing and reports an idle view', () => {
    const registry = createConversationRuntimeRegistry();
    const listener = vi.fn();
    const unsubscribe = registry.subscribeView(KEY_A, 'drawer', listener);
    expect(registry.getViewState(KEY_A)?.status).toBe('idle');
    expect(registry.getViewState(KEY_A)?.queuedCount).toBe(0);
    expect(() => registry.abort(KEY_A, 'user-stop')).not.toThrow();
    expect(registry.getSnapshot()).toEqual({});
    unsubscribe();
    expect(registry.viewsOf(KEY_A)).toEqual(['drawer']);
  });

  it('queued preparers run FIFO after the active turn settles', async () => {
    const prepareOrder: string[] = [];
    const started: string[] = [];
    const releaseFirst = new Promise<void>((resolve) => {
      (globalThis as { __releaseFirst?: () => void }).__releaseFirst = resolve;
    });
    const registry = createConversationRuntimeRegistry(() => ({
      ...hangingDeps(),
      runLoop: vi.fn(async (options: { messages: Array<{ content: string }> }) => {
        started.push(options.messages.at(-1)!.content);
        if (started.length === 1) await releaseFirst;
        return { fullResponse: 'ok', tokenUsage: undefined } as never;
      }) as never,
    }));
    const prep = (label: string) => async () => {
      prepareOrder.push(label);
      return request(label);
    };
    const first = registry.submit(KEY_A, prep('first'));
    const second = registry.submit(KEY_A, prep('second'));
    await vi.waitFor(() => expect(started).toEqual(['first']));
    // Second preparer is lazy: never runs while the first still holds the slot.
    expect(prepareOrder).toEqual(['first']);
    expect(registry.getViewState(KEY_A)?.phase).toBe('running');
    expect(registry.getViewState(KEY_A)?.queuedCount).toBe(1);

    (globalThis as { __releaseFirst?: () => void }).__releaseFirst?.();
    await Promise.all([first, second]);
    expect(started).toEqual(['first', 'second']);
    expect(prepareOrder).toEqual(['first', 'second']);
    expect(registry.getViewState(KEY_A)?.phase).toBe('idle');
  });

  it('Stop while send0 prepares and send1 queues rejects both and never starts the loop', async () => {
    const runLoop = vi.fn(async () => ({ fullResponse: 'ok', tokenUsage: undefined }) as never);
    const registry = createConversationRuntimeRegistry(() => ({
      ...hangingDeps(),
      runLoop: runLoop as never,
    }));
    let slotSeen = false;
    const stuckPreparer = (slot: { isCancelled(): boolean }) => {
      slotSeen = true;
      return new Promise<ChatTurnRequest>((_, reject) => {
        const tick = setInterval(() => {
          if (slot.isCancelled()) {
            clearInterval(tick);
            reject(new TurnAbortedError('user-stop'));
          }
        }, 1);
      });
    };
    const send0 = registry.submit(KEY_A, stuckPreparer);
    const send1 = registry.submit(KEY_A, async () => request('never'));
    // Attach handlers up front: abort rejects both synchronously, before any await.
    const send0Err = send0.catch((error: unknown) => error);
    const send1Err = send1.catch((error: unknown) => error);
    await vi.waitFor(() => expect(slotSeen).toBe(true));
    expect(registry.getViewState(KEY_A)?.phase).toBe('preparing');
    expect(registry.getViewState(KEY_A)?.queuedCount).toBe(1);

    registry.abort(KEY_A, 'user-stop');

    expect(isTurnAbortedError(await send0Err)).toBe(true);
    expect(isTurnAbortedError(await send1Err)).toBe(true);
    expect(runLoop).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(registry.getViewState(KEY_A)?.phase).toBe('idle'));
    expect(registry.getViewState(KEY_A)?.queuedCount).toBe(0);
  });

  it('Stop only cancels the turn that is preparing, never the completed one', async () => {
    const runLoop = vi.fn(async () => ({ fullResponse: 'ok', tokenUsage: undefined }) as never);
    const registry = createConversationRuntimeRegistry(() => ({
      ...hangingDeps(),
      runLoop: runLoop as never,
    }));
    await registry.submit(KEY_A, request('done'));
    let release!: () => void;
    const stuck = new Promise<void>((resolve) => { release = resolve; });
    const send1 = registry.submit(KEY_A, async () => { await stuck; return request('second'); });
    const send1Err = send1.catch((error: unknown) => error);
    await vi.waitFor(() => expect(registry.getViewState(KEY_A)?.phase).toBe('preparing'));

    registry.abort(KEY_A, 'user-stop');
    release();
    expect(isTurnAbortedError(await send1Err)).toBe(true);
    expect(runLoop).toHaveBeenCalledTimes(1);
  });

  it('Stop during a prelude fetch surfaces TurnAbortedError, never the fetch error', async () => {
    const runLoop = vi.fn(async () => ({ fullResponse: 'ok', tokenUsage: undefined }) as never);
    const registry = createConversationRuntimeRegistry(() => ({
      ...hangingDeps(),
      runLoop: runLoop as never,
    }));
    let started!: () => void;
    const entered = new Promise<void>((resolve) => { started = resolve; });
    const send = registry.submit(KEY_A, async (slot) => {
      started();
      await new Promise<void>((resolve) => setTimeout(resolve, 5));
      if (slot.isCancelled()) throw new Error('AbortError: fetch aborted');
      return request('never');
    });
    const settled = send.then(
      (outcome) => ({ outcome, error: null as unknown }),
      (error: unknown) => ({ outcome: null, error })
    );
    await entered;
    registry.abort(KEY_A, 'user-stop');

    const { outcome, error } = await settled;
    expect(outcome).toBeNull();
    expect(isTurnAbortedError(error)).toBe(true);
    expect(runLoop).not.toHaveBeenCalled();
  });

  it('the newest delta is visible to a host callback that reads view state', async () => {
    const seen: string[] = [];
    const registry = createConversationRuntimeRegistry(() => ({
      ...hangingDeps(),
      runLoop: vi.fn(async (options: { onTextChunk?: (d: string) => void }) => {
        options.onTextChunk?.('one');
        options.onTextChunk?.(' two');
        return { fullResponse: 'one two', tokenUsage: undefined } as never;
      }) as never,
      onDelta: () => {
        // Background hosts read the registry here; the chunk must already be published.
        seen.push(registry.getViewState(KEY_A)?.streamingText ?? '');
      },
    }));
    await registry.submit(KEY_A, request('stream'));
    expect(seen).toEqual(['one', 'one two']);
  });

  it('tool events and approvals are published before the host callback runs', async () => {
    const seen: Array<{ tools: number; approval: string | null }> = [];
    const registry = createConversationRuntimeRegistry(() => ({
      ...hangingDeps(),
      saveMessage: vi.fn(async () => ({ id: 'msg-1' })) as never,
      // These host callbacks read the registry itself: the event they are being told about
      // must already be in view state, or a drawer painting from it lags one event behind.
      onToolEvent: () => {
        const state = registry.getViewState(KEY_A);
        seen.push({ tools: state?.toolEvents.length ?? -1, approval: state?.pendingApproval?.toolName ?? null });
      },
      onAwaitingApproval: () => {
        const state = registry.getViewState(KEY_A);
        seen.push({ tools: state?.toolEvents.length ?? -1, approval: state?.pendingApproval?.toolName ?? null });
      },
      runLoop: vi.fn(async (options: {
        onToolCall?: (call: { id: string; name: string; args: object }) => void;
        onMutationCheck?: (name: string, args: object) => Promise<unknown>;
      }) => {
        options.onToolCall?.({ id: 'c1', name: 'query_notes', args: {} });
        await options.onMutationCheck?.('update_task', {});
        return { fullResponse: 'ok', tokenUsage: undefined } as never;
      }) as never,
    }));
    const send = registry.submit(KEY_A, request('tools'));
    await vi.waitFor(() => expect(seen).toHaveLength(2));
    registry.abort(KEY_A, 'user-stop');
    await send.catch(() => {});
    expect(seen[0]).toEqual({ tools: 1, approval: null });
    expect(seen[1]).toEqual({ tools: 1, approval: 'update_task' });
  });

  it('the UI signal ignores streaming text but fires on status/queue changes', async () => {
    let unblock!: () => void;
    const gate = new Promise<void>((resolve) => {
      unblock = resolve;
    });
    const registry = createConversationRuntimeRegistry(() => ({
      ...hangingDeps(),
      runLoop: vi.fn(async (options: { onTextChunk?: (d: string) => void }) => {
        options.onTextChunk?.('token');
        await gate;
        return { fullResponse: 'token', tokenUsage: undefined } as never;
      }) as never,
    }));
    const signalListener = vi.fn();
    registry.subscribeUiSignal(KEY_A, 'drawer', signalListener);
    const viewListener = vi.fn();
    registry.subscribeView(KEY_A, 'drawer', viewListener);

    const send = registry.submit(KEY_A, request('stream'));
    await vi.waitFor(() => expect(registry.getUiSignal(KEY_A)?.status).toBe('streaming'));
    const afterStatus = signalListener.mock.calls.length;
    expect(afterStatus).toBeGreaterThan(0);
    expect(registry.getViewState(KEY_A)?.streamingText).toBe('token');
    // The token reached the view state without waking the UI-signal subscriber.
    expect(signalListener).toHaveBeenCalledTimes(afterStatus);

    registry.abort(KEY_A, 'user-stop');
    expect(registry.getUiSignal(KEY_A)?.status).toBe('aborted');
    unblock();
    await send.catch(() => {});
    expect(signalListener.mock.calls.length).toBeGreaterThan(afterStatus);
    expect(viewListener.mock.calls.length).toBeGreaterThan(0);
  });

  it('unsubscribed UI-signal listeners stop firing, and the signal never carries text', async () => {
    const registry = createConversationRuntimeRegistry(() => ({
      ...hangingDeps(),
      runLoop: vi.fn(async (options: { onTextChunk?: (d: string) => void }) => {
        options.onTextChunk?.('a');
        options.onTextChunk?.('b');
        return { fullResponse: 'ab', tokenUsage: undefined } as never;
      }) as never,
    }));
    const kept = vi.fn();
    const dropped = vi.fn();
    registry.subscribeUiSignal(KEY_A, 'drawer', kept);
    const unsubscribe = registry.subscribeUiSignal(KEY_A, 'drawer', dropped);
    unsubscribe();

    await registry.submit(KEY_A, request('stream'));
    expect(kept).toHaveBeenCalled();
    expect(dropped).not.toHaveBeenCalled();
    // Unmount must not leave an alias behind forever, and the signal is layout-only data.
    const signal = registry.getUiSignal(KEY_A);
    expect(signal).toBeDefined();
    expect(Object.keys(signal!)).toEqual([
      'status', 'phase', 'running', 'queuedCount', 'toolEvents', 'pendingApproval',
    ]);
    expect(signal!).not.toHaveProperty('streamingText');
  });

  it('view state keeps one reference until a field changes, then swaps it', () => {
    const registry = createConversationRuntimeRegistry(hangingDeps);
    registry.subscribeView(KEY_A, 'view', () => {});
    const before = registry.getViewState(KEY_A);
    expect(before).toBe(EMPTY_VIEW_STATE);
    expect(registry.getViewState(KEY_A)).toBe(before);

    // A-L6: a publish rebuilds the cache with a NEW reference.
    void registry.submit(KEY_A, request('a'), { viewId: 'view' });
    const after = registry.getViewState(KEY_A);
    expect(after).not.toBe(before);
    expect(after?.phase).toBe('preparing');
    expect(registry.getViewState(KEY_A)).toBe(after);
    expect(registry.getViewState(KEY_B)).toBeUndefined();
  });

  it('releaseView drops the alias but the running turn survives', async () => {
    const registry = createConversationRuntimeRegistry(hangingDeps);
    const runtime = registry.get(KEY_A, 'tab');
    void registry.submit(KEY_A, request('a'), { viewId: 'tab' }).catch(() => {});
    await settleIntoRunning(runtime);
    registry.releaseView(KEY_A, 'tab');
    expect(registry.viewsOf(KEY_A)).toEqual([]);
    expect(registry.peek(KEY_A)).toBe(runtime);
    expect(registry.getViewState(KEY_A)?.phase).toBe('running');
  });

  it('dedupe: the same clientTurnId reuses one turn', async () => {
    const runLoop = vi.fn(async () => ({ fullResponse: 'ok', tokenUsage: undefined }) as never);
    const registry = createConversationRuntimeRegistry(() => ({
      ...hangingDeps(),
      runLoop: runLoop as never,
    }));
    const first = registry.submit(KEY_A, request('hello', { clientTurnId: 'uuid-1' }), { clientTurnId: 'uuid-1' });
    const duplicate = registry.submit(KEY_A, request('hello', { clientTurnId: 'uuid-1' }), { clientTurnId: 'uuid-1' });
    expect(duplicate).toBe(first);
    await first;
    expect(runLoop).toHaveBeenCalledTimes(1);
  });

  it('re-submitting a clientTurnId after abort runs as a fresh turn', async () => {
    const runLoop = vi.fn(async () => ({ fullResponse: 'ok', tokenUsage: undefined }) as never);
    const registry = createConversationRuntimeRegistry(() => ({
      ...hangingDeps(),
      runLoop: runLoop as never,
    }));
    const first = registry.submit(KEY_A, request('hello', { clientTurnId: 'uuid-1' }), { clientTurnId: 'uuid-1' });
    const firstErr = first.catch((error: unknown) => error);
    registry.abort(KEY_A, 'user-stop');
    expect(isTurnAbortedError(await firstErr)).toBe(true);
    const second = registry.submit(KEY_A, request('hello', { clientTurnId: 'uuid-1' }), { clientTurnId: 'uuid-1' });
    expect(second).not.toBe(first);
    await second;
    expect(runLoop).toHaveBeenCalledTimes(1);
  });

  it('retry rides the queue behind the active turn', async () => {
    const started: string[] = [];
    const releaseFirst = new Promise<void>((resolve) => {
      (globalThis as { __releaseRetry?: () => void }).__releaseRetry = resolve;
    });
    const registry = createConversationRuntimeRegistry(() => ({
      ...hangingDeps(),
      runLoop: vi.fn(async (options: { messages: Array<{ content: string }> }) => {
        started.push(options.messages.at(-1)!.content);
        if (started.length === 1) await releaseFirst;
        return { fullResponse: 'ok', tokenUsage: undefined } as never;
      }) as never,
    }));
    const first = registry.submit(KEY_A, request('once'));
    const retried = registry.retry(KEY_A);
    await vi.waitFor(() => expect(started).toEqual(['once']));
    expect(registry.getViewState(KEY_A)?.queuedCount).toBe(1);
    (globalThis as { __releaseRetry?: () => void }).__releaseRetry?.();
    await Promise.all([first, retried]);
    expect(started).toEqual(['once', 'once']);
  });

  it('retry dedupes a double click and a Stop-then-Retry runs exactly one turn', async () => {
    const runLoop = vi.fn(async () => ({ fullResponse: 'ok', tokenUsage: undefined }) as never);
    const registry = createConversationRuntimeRegistry(() => ({
      ...hangingDeps(),
      runLoop: runLoop as never,
    }));
    await registry.submit(KEY_A, request('once'));
    const a = registry.retry(KEY_A);
    const b = registry.retry(KEY_A);
    expect(b).toBe(a);
    await a;
    expect(runLoop).toHaveBeenCalledTimes(2);
  });

  it('retry without a materialized runtime fails fast', async () => {
    const registry = createConversationRuntimeRegistry();
    registry.subscribeView(KEY_A, 'view', () => {});
    await expect(registry.retry(KEY_A)).rejects.toThrow(RUNTIME_DEPS_UNRESOLVED);
  });

  it('two createTabTurnRegistry instances never leak state', () => {
    const one = createTabTurnRegistry(hangingDeps);
    const two = createTabTurnRegistry(hangingDeps);
    const first = one.get(KEY_A, 'tab', hangingDeps);
    expect(two.peek(KEY_A)).toBeUndefined();
    expect(first).not.toBe(two.get(KEY_A, 'tab', hangingDeps));
  });

  it('abort only touches the named conversation', async () => {
    const registry = createConversationRuntimeRegistry(hangingDeps);
    const a = registry.get(KEY_A, 'tab');
    const b = registry.get(KEY_B, 'game');
    void registry.submit(KEY_A, request('a'), { viewId: 'tab' }).catch(() => {});
    void registry.submit(KEY_B, request('b'), { viewId: 'game' }).catch(() => {});
    await settleIntoRunning(a);
    await settleIntoRunning(b);
    registry.abort(KEY_A, 'user-stop');
    expect(a.getStatus()).toBe('aborted');
    expect(b.isRunning()).toBe(true);
  });

  it('rejects an unknown abort reason without killing a turn', async () => {
    const registry = createConversationRuntimeRegistry(hangingDeps);
    const a = registry.get(KEY_A, 'tab');
    void registry.submit(KEY_A, request('a'), { viewId: 'tab' }).catch(() => {});
    await settleIntoRunning(a);
    registry.abort(KEY_A, 'background-compaction' as never);
    expect(a.isRunning()).toBe(true);
  });
});

describe('shared registry — acquire / adopt / retire (R4-MEDIUM-1)', () => {
  it('adopts the same instance for the same db', () => {
    const first = acquireSharedRegistry(dbA);
    expect(acquireSharedRegistry(dbA)).toBe(first);
    expect(getInstalledRuntimeRegistry()).toBe(first);
  });

  it('a db swap returns a new instance immediately and retires the old one off-render', async () => {
    const old = acquireSharedRegistry(dbA);
    const oldRuntime = old.get(KEY_A, 'view', hangingDeps);
    void old.submit(KEY_A, request('a'), { viewId: 'view' }).catch(() => {});
    await settleIntoRunning(oldRuntime);
    const drainSpy = vi.spyOn(old, 'drainAllPersistence');
    const abortSpy = vi.spyOn(oldRuntime, 'abort');

    const next = acquireSharedRegistry(dbB);
    expect(next).not.toBe(old);
    expect(getInstalledRuntimeRegistry()).toBe(next);
    // Acquire is sync and React-safe: the old registry has NOT been aborted yet.
    expect(abortSpy).not.toHaveBeenCalled();

    await awaitRetiredRegistries();
    expect(oldRuntime.getStatus()).toBe('aborted');
    expect(drainSpy).toHaveBeenCalled();
  });

  it('reset clears the installed registry and awaitRetiredRegistries resolves', async () => {
    acquireSharedRegistry(dbA);
    resetSharedRegistry();
    expect(getInstalledRuntimeRegistry()).toBeNull();
    await expect(awaitRetiredRegistries()).resolves.toBeUndefined();
  });

  it('abortAllChatTurns is a no-op with nothing installed, then aborts every conversation', async () => {
    expect(() => abortAllChatTurns('user-stop')).not.toThrow();
    const registry = acquireSharedRegistry(dbA);
    const runtime = registry.get(KEY_A, 'view', hangingDeps);
    void registry.submit(KEY_A, request('a'), { viewId: 'view' }).catch(() => {});
    await settleIntoRunning(runtime);
    abortAllChatTurns('user-stop');
    expect(runtime.getStatus()).toBe('aborted');
  });

  it('adoption does not fight over the deps factory: each entry keeps its own deps', () => {
    const gameDeps = vi.fn(hangingDeps);
    const drawerDeps = vi.fn(hangingDeps);
    const registry: ConversationRuntimeRegistry = acquireSharedRegistry(dbA);
    void registry.submit(KEY_A, request('game'), { createDeps: gameDeps, viewId: 'game-modal' });
    const drawerEntry = registry.get(KEY_B, 'drawer', drawerDeps);
    expect(drawerEntry).toBe(registry.peek(KEY_B));
    expect(gameDeps).toHaveBeenCalledTimes(1);
    expect(drawerDeps).toHaveBeenCalledTimes(1);
    // A second createDeps on the same key is ignored — deps freeze at materialize.
    registry.get(KEY_B, 'drawer-2', vi.fn(hangingDeps));
    expect(drawerDeps).toHaveBeenCalledTimes(1);
  });
});
