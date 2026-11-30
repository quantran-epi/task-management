import { describe, expect, it, vi } from 'vitest';
import { conversationKeyOf } from '../../src/components/ai/runtime/conversationRuntimeRegistry';
import { createTabTurnRegistry } from '../../src/components/ai/runtime/tabRuntimes';
import type { ChatTurnRuntimeDeps, ChatTurnRequest } from '../../src/components/ai/runtime/chatTurnRuntime';

const deps = (overrides: Partial<ChatTurnRuntimeDeps> = {}): ChatTurnRuntimeDeps =>
  ({
    runLoop: vi.fn(),
    saveMessage: vi.fn(),
    describeMutation: vi.fn(),
    db: {} as never,
    ...overrides,
  }) as ChatTurnRuntimeDeps;

const request = (text: string): ChatTurnRequest => ({
  threadId: 'thread-a',
  scopeKey: 'global',
  text,
  autoApprove: false,
  model: 'model-a',
  endpoint: 'http://localhost',
  apiKey: 'key',
  systemMessages: [],
  history: [],
  tools: [],
});

/** A runLoop whose turn never settles, so `isRunning()` stays true while asserted. */
const hangingDeps = () =>
  deps({
    runLoop: vi.fn(() => new Promise(() => {})) as never,
    saveMessage: vi.fn(async () => ({ id: 'msg-1' })) as never,
  });

describe('createTabTurnRegistry', () => {
  it('Test 1: returns the same runtime instance for repeated get(tabId) calls', () => {
    const registry = createTabTurnRegistry(() => deps());

    const first = registry.get(conversationKeyOf({ threadId: 'thread-a' }), 'tab-a', () => deps());
    expect(registry.get(conversationKeyOf({ threadId: 'thread-a' }), 'tab-a', () => deps())).toBe(first);
    expect(registry.peek(conversationKeyOf({ threadId: 'thread-a' }))).toBe(first);
  });

  it('Test 2: releasing a view keeps the conversation turn alive and reusable', () => {
    const registry = createTabTurnRegistry(hangingDeps);
    const key = conversationKeyOf({ threadId: 'thread-a' });

    const first = registry.get(key, 'tab-a', () => deps());
    void first.start(request('hello')).catch(() => {});
    expect(first.isRunning()).toBe(true);

    registry.releaseView(key, 'tab-a');
    expect(first.getStatus()).toBe('preparing');
    expect(registry.peek(key)).toBe(first);

    const second = registry.get(key, 'tab-a', () => deps());
    expect(second).toBe(first);
  });

  it('Test 3: two tabs hold independent runtimes and a turn in one leaves the other untouched', async () => {
    const registry = createTabTurnRegistry(hangingDeps);
    const tabA = registry.get(conversationKeyOf({ threadId: 'thread-a' }), 'tab-a', () => deps());
    const tabB = registry.get(conversationKeyOf({ threadId: 'thread-b' }), 'tab-b', () => deps());

    expect(tabA).not.toBe(tabB);

    void tabB.start(request('tab b turn')).catch(() => {});
    expect(tabB.isRunning()).toBe(true);
    expect(tabB.getStatus()).toBe('preparing');
    expect(tabA.isRunning()).toBe(false);
    expect(tabA.getStatus()).toBe('idle');
  });

  it('Test 4: abortTab aborts only the named tab', () => {
    const registry = createTabTurnRegistry(hangingDeps);
    const tabA = registry.get(conversationKeyOf({ threadId: 'thread-a' }), 'tab-a', () => deps());
    const tabB = registry.get(conversationKeyOf({ threadId: 'thread-b' }), 'tab-b', () => deps());

    void tabA.start(request('tab a turn')).catch(() => {});
    void tabB.start(request('tab b turn')).catch(() => {});

    registry.abort(conversationKeyOf({ threadId: 'thread-a' }), 'user-stop');

    expect(tabA.getStatus()).toBe('aborted');
    expect(tabB.isRunning()).toBe(true);
    expect(tabB.getStatus()).not.toBe('aborted');
  });
});
