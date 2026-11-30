import { afterEach, describe, it, expect, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { TaskPlannerDatabase } from '../../src/db';
import type { ChatMessage } from '../../src/types/models';
import { useChatTurn, stageLabelFor, conversationScopeKey } from '../../src/components/ai/runtime/useChatTurn';
import {
  acquireSharedRegistry,
  awaitRetiredRegistries,
  resetSharedRegistry,
} from '../../src/components/ai/runtime/conversationRuntimeRegistry';
import type {
  ChatTurnRequest,
  ChatTurnRuntimeDeps,
} from '../../src/components/ai/runtime/chatTurnRuntime';
import type { AiOrchestratorLoopOptions } from '../../src/services/ai/aiOrchestratorLoop';

const SCOPE_KEY = 'chat:project-1:cr-1:INTAKE';
const KEY = conversationScopeKey({ scopeKey: SCOPE_KEY, threadId: '' });

function makeRequest(overrides: Partial<ChatTurnRequest> = {}): ChatTurnRequest {
  return {
    threadId: 'thread-1',
    scopeKey: SCOPE_KEY,
    text: 'Xin chào',
    autoApprove: false,
    model: 'model-x',
    endpoint: 'https://example.invalid/v1',
    apiKey: 'sk-secret',
    systemMessages: [],
    history: [],
    tools: [],
    ...overrides,
  };
}

/** Shared db object so acquire() adopts the same registry across hooks in one test. */
const fakeDb = {
  chatMessages: { get: async () => undefined },
} as unknown as TaskPlannerDatabase;

let saveCounter = 0;
const fakeSave = (async (input: { threadId: string; role: string; content: string }) => {
  saveCounter += 1;
  return {
    id: `msg-${saveCounter}`,
    threadId: input.threadId,
    role: input.role,
    content: input.content,
    createdAt: new Date().toISOString(),
  } as ChatMessage;
}) as unknown as ChatTurnRuntimeDeps['saveMessage'];

const baseDeps = (
  runLoop: (options: AiOrchestratorLoopOptions) => Promise<{ fullResponse: string; tokenUsage: {} }>
): Omit<ChatTurnRuntimeDeps, 'onStatus' | 'onDelta'> => ({
  runLoop: runLoop as unknown as ChatTurnRuntimeDeps['runLoop'],
  saveMessage: fakeSave,
  describeMutation: async () => 'Cập nhật tác vụ "A"',
  db: fakeDb,
});

afterEach(async () => {
  resetSharedRegistry('app-exit');
  await awaitRetiredRegistries();
});

describe('useChatTurn binding (registry-backed)', () => {
  it('releases the old view alias on scope change without aborting the turn', async () => {
    const deps = baseDeps(async () => ({ fullResponse: 'ok', tokenUsage: {} }));
    const { result, rerender } = renderHook(
      ({ scopeKey }: { scopeKey: string }) => useChatTurn({ scopeKey, deps }),
      { initialProps: { scopeKey: SCOPE_KEY } }
    );

    const registry = acquireSharedRegistry(fakeDb);
    const firstRuntime = result.current.runtime;
    const abortSpy = vi.spyOn(firstRuntime, 'abort');

    rerender({ scopeKey: 'chat:project-1:cr-2:INTAKE' });

    expect(abortSpy).not.toHaveBeenCalled();
    expect(result.current.runtime).not.toBe(firstRuntime);
    // Old conversation entry survives: the view alias is gone, the runtime is not.
    expect(registry.peek(KEY)).toBe(firstRuntime);
  });

  it('does NOT abort the in-flight turn on unmount (background false)', async () => {
    const deps = baseDeps(() => new Promise(() => {}));
    const { result, unmount } = renderHook(() => useChatTurn({ scopeKey: SCOPE_KEY, deps }));

    const registry = acquireSharedRegistry(fakeDb);
    const runtime = result.current.runtime;
    const abortSpy = vi.spyOn(runtime, 'abort');
    void result.current.start(makeRequest());
    await waitFor(() => expect(runtime.isRunning()).toBe(true));

    unmount();
    expect(abortSpy).not.toHaveBeenCalled();
    expect(runtime.isRunning()).toBe(true);
    expect(registry.getViewState(KEY)?.phase).toBe('running');
  });

  it('preserves the in-flight runtime on unmount when background is true', async () => {
    const deps = baseDeps(async () => ({ fullResponse: 'ok', tokenUsage: {} }));
    const { result, unmount } = renderHook(() =>
      useChatTurn({ scopeKey: 'chat:bg-test', deps, background: true })
    );

    const abortSpy = vi.spyOn(result.current.runtime, 'abort');
    unmount();
    expect(abortSpy).not.toHaveBeenCalled();
  });

  it('maps statuses to the four UI-SPEC staged labels', () => {
    expect(stageLabelFor('preparing')).toBe('Chuẩn bị ngữ cảnh');
    expect(stageLabelFor('tool')).toBe('Truy xuất công cụ');
    expect(stageLabelFor('streaming')).toBe('Đang phản hồi');
    expect(stageLabelFor('synthesizing')).toBe('Đang phản hồi');
    expect(stageLabelFor('awaiting-approval')).toBe('Chờ phê duyệt');
    expect(stageLabelFor('idle')).toBeNull();
    expect(stageLabelFor('complete')).toBeNull();
    expect(stageLabelFor('tool-limit')).toBeNull();
  });

  it('clears partial text on tool-limit and exposes terminal rounds', async () => {
    const onError = vi.fn();
    const onCompleted = vi.fn();
    const onToolEvent = vi.fn();
    const deps = { ...baseDeps(async (options) => {
      options.onTextChunk?.('partial');
      options.onToolCall?.({ id: 'one', name: 'query_notes', args: {} });
      return { fullResponse: 'partial', tokenUsage: {}, loopLimitReached: true };
    }), onError, onCompleted, onToolEvent };
    const { result } = renderHook(() => useChatTurn({ scopeKey: SCOPE_KEY, deps }));
    await act(async () => { await result.current.start(makeRequest({ maxToolRounds: 7 })); });
    expect(result.current.status).toBe('tool-limit');
    expect(result.current.streamingText).toBe('');
    expect(result.current.streamingStatusLabel).toBeNull();
    expect(result.current.runtime.getToolLimitRounds()).toBe(7);
    expect(result.current.runtime.isRunning()).toBe(false);
    expect(onToolEvent).toHaveBeenCalledTimes(1);
    expect(onError).not.toHaveBeenCalled();
    expect(onCompleted).not.toHaveBeenCalled();
  });

  it('accumulates streamingText across onDelta and resets it when a new turn begins', async () => {
    let second = false;
    let releaseSecond!: () => void;
    const gate = new Promise<void>((resolve) => { releaseSecond = resolve; });
    const deps = baseDeps(async (options) => {
      if (second) {
        await gate;
      } else {
        options.onTextChunk?.('Xin ');
        options.onTextChunk?.('chào');
      }
      return { fullResponse: 'Xin chào', tokenUsage: {} };
    });

    const { result } = renderHook(() => useChatTurn({ scopeKey: SCOPE_KEY, deps }));

    await act(async () => {
      await result.current.start(makeRequest());
    });

    await waitFor(() => expect(result.current.status).toBe('complete'));
    expect(result.current.streamingText).toBe('Xin chào');

    // Reset happens when the new turn publishes 'preparing' inside the slot, not eagerly.
    second = true;
    let pending!: Promise<unknown>;
    await act(async () => { pending = result.current.start(makeRequest({ text: 'Lần hai' })); });
    await waitFor(() => expect(result.current.status).toBe('preparing'));
    expect(result.current.streamingText).toBe('');
    await act(async () => { releaseSecond(); await pending; });
  });

  it('retry xóa partial và approval trước delta mới', async () => {
    let attempts = 0;
    let release!: () => void;
    const deps = baseDeps(async (options) => {
      attempts += 1;
      if (attempts === 1) {
        options.onTextChunk?.('Dở dang');
        throw new Error('Lỗi');
      }
      await new Promise<void>((resolve) => { release = resolve; });
      options.onTextChunk?.('Trả lời mới');
      return { fullResponse: 'Trả lời mới', tokenUsage: {} };
    });
    deps.db = {
      chatMessages: {
        get: async () => ({ id: 'user', role: 'user', threadId: 'thread-1', content: 'Xin chào' }),
      },
    } as unknown as TaskPlannerDatabase;
    const { result } = renderHook(() => useChatTurn({ scopeKey: SCOPE_KEY, deps }));
    await act(async () => { await result.current.start(makeRequest()); });
    expect(result.current.streamingText).toBe('Dở dang');
    let pending!: ReturnType<typeof result.current.retry>;
    await act(async () => { pending = result.current.retry(); });
    await act(async () => { release(); await pending; });
    expect(result.current.streamingText).toBe('Trả lời mới');
    expect(result.current.status).toBe('complete');
  });

  it('sets pendingApproval from onAwaitingApproval and clears it on resolveApproval', async () => {
    const deps = baseDeps(async (options) => {
      await options.onMutationCheck?.('update_task', { id: 't-1' });
      return { fullResponse: 'đã cập nhật', tokenUsage: {} };
    });

    const { result } = renderHook(() => useChatTurn({ scopeKey: SCOPE_KEY, deps }));

    let turn: Promise<unknown> | undefined;
    await act(async () => {
      turn = result.current.start(makeRequest());
      await Promise.resolve();
    });

    await waitFor(() => expect(result.current.pendingApproval).not.toBeNull());
    expect(result.current.pendingApproval).toEqual({
      toolName: 'update_task',
      summary: 'Cập nhật tác vụ "A"',
      conversationId: SCOPE_KEY,
    });
    expect(result.current.streamingStatusLabel).toBe('Chờ phê duyệt');

    await act(async () => {
      result.current.resolveApproval(true);
      await turn;
    });

    expect(result.current.pendingApproval).toBeNull();
  });

  it('queues a second send instead of dropping it while the first runs', async () => {
    const starts: string[] = [];
    let releaseFirst!: () => void;
    const firstGate = new Promise<void>((resolve) => { releaseFirst = resolve; });
    const deps = baseDeps(async (options) => {
      starts.push(String(options.messages.at(-1)?.content));
      if (starts.length === 1) await firstGate;
      return { fullResponse: 'ok', tokenUsage: {} };
    });

    const { result } = renderHook(() => useChatTurn({ scopeKey: SCOPE_KEY, deps }));
    let first!: Promise<unknown>;
    await act(async () => { first = result.current.start(makeRequest({ text: 'one' })); });
    await waitFor(() => expect(starts).toEqual(['one']));
    expect(result.current.status).toBe('preparing');

    let second!: Promise<unknown>;
    await act(async () => { second = result.current.start(makeRequest({ text: 'two' })); });
    expect(acquireSharedRegistry(fakeDb).getViewState(KEY)?.queuedCount).toBe(1);

    await act(async () => { releaseFirst(); await Promise.all([first, second]); });
    expect(starts).toEqual(['one', 'two']);
  });

  it('calls the newest deps callbacks after a re-render (MEDIUM-6)', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const deps = baseDeps(async (options) => {
      await gate;
      options.onToolCall?.({ id: 'c1', name: 'query_notes', args: {} });
      return { fullResponse: 'ok', tokenUsage: {} };
    });

    const { result, rerender } = renderHook(
      ({ onToolEvent }: { onToolEvent: (event: { id: string; name: string; phase: 'call' | 'result' }) => void }) =>
        useChatTurn({ scopeKey: SCOPE_KEY, deps: { ...deps, onToolEvent } }),
      { initialProps: { onToolEvent: vi.fn() as unknown as (event: { id: string; name: string; phase: 'call' | 'result' }) => void } }
    );

    let turn!: Promise<unknown>;
    await act(async () => { turn = result.current.start(makeRequest()); });

    const freshSpy = vi.fn();
    rerender({ onToolEvent: freshSpy });

    await act(async () => { release(); await turn; });
    expect(freshSpy).toHaveBeenCalledTimes(1);
  });
});
