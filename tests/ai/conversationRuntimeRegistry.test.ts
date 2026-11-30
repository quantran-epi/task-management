import { describe, expect, it, vi } from 'vitest';
import {
  conversationKeyOf,
  createConversationRuntimeRegistry,
} from '../../src/components/ai/runtime/conversationRuntimeRegistry';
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
  db: {} as never,
});

describe('conversation runtime registry (PHASE2-TASK1)', () => {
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

  it('submits one active turn and queues the next FIFO', async () => {
    const started: string[] = [];
    const releaseFirst = new Promise<void>((resolve) => {
      // Resolved by the test after all three submits have been queued.
      (globalThis as { __lxdReleaseFirst?: () => void }).__lxdReleaseFirst = resolve;
    });
    const runLoop = vi.fn(async (options: { messages: Array<{ content: string }> }) => {
      started.push(options.messages.at(-1)!.content);
      if (started.length === 1) await releaseFirst;
      return { fullResponse: 'ok', tokenUsage: undefined } as never;
    });
    const registry = createConversationRuntimeRegistry(() => ({
      ...hangingDeps(),
      runLoop: runLoop as never,
      saveMessage: vi.fn(async () => ({ id: 'msg-1' })) as never,
    }));
    const first = registry.submit(KEY_A, request('first'));
    const second = registry.submit(KEY_A, request('second'));
    const third = registry.submit(KEY_A, request('third'));
    await vi.waitFor(() => expect(started).toEqual(['first']));

    (globalThis as { __lxdReleaseFirst?: () => void }).__lxdReleaseFirst?.();
    await Promise.all([first, second, third]);
    expect(started).toEqual(['first', 'second', 'third']);
    expect(runLoop).toHaveBeenCalledTimes(3);
  });

  it('queued turns run in submission order after the active one settles', async () => {
    const seen: string[] = [];
    const runLoop = vi.fn(async (options: { messages: Array<{ content: string }> }) => {
      seen.push(options.messages.at(-1)!.content);
      return { fullResponse: 'ok', tokenUsage: undefined } as never;
    });
    const registry = createConversationRuntimeRegistry(() => ({
      ...hangingDeps(),
      runLoop: runLoop as never,
      saveMessage: vi.fn(async () => ({ id: 'msg-1' })) as never,
    }));
    const a = registry.submit(KEY_A, request('alpha'));
    const b = registry.submit(KEY_A, request('beta'));
    await Promise.all([a, b]);
    expect(seen).toEqual(['alpha', 'beta']);
  });

  it('duplicate clientTurnId reuses one outcome promise and one provider call', async () => {
    const runLoop = vi.fn(async () => ({ fullResponse: 'ok', tokenUsage: undefined } as never));
    const registry = createConversationRuntimeRegistry(() => ({
      ...hangingDeps(),
      runLoop: runLoop as never,
      saveMessage: vi.fn(async () => ({ id: 'msg-1' })) as never,
    }));
    const first = registry.submit(KEY_A, request('hello', { clientTurnId: 'uuid-1' }));
    const duplicate = registry.submit(KEY_A, request('hello', { clientTurnId: 'uuid-1' }));
    expect(duplicate).toBe(first);
    await first;
    await duplicate;
    expect(runLoop).toHaveBeenCalledTimes(1);
  });

  it('releaseView does not abort; explicit abort hits only one conversation', () => {
    const registry = createConversationRuntimeRegistry(hangingDeps);
    const a = registry.get(KEY_A, 'drawer-tab');
    const b = registry.get(KEY_B, 'game-modal');
    void registry.submit(KEY_A, request('a'));
    void registry.submit(KEY_B, request('b'));

    registry.releaseView(KEY_A, 'drawer-tab');
    expect(a.isRunning()).toBe(true);
    expect(b.isRunning()).toBe(true);

    registry.abort(KEY_A, 'user-stop');
    expect(a.getStatus()).toBe('aborted');
    expect(b.isRunning()).toBe(true);
    expect(b.getStatus()).not.toBe('aborted');
  });

  it('abortAll is the app-exit path', () => {
    const registry = createConversationRuntimeRegistry(hangingDeps);
    const a = registry.get(KEY_A, 'tab');
    const b = registry.get(KEY_B, 'game');
    void registry.submit(KEY_A, request('a'));
    void registry.submit(KEY_B, request('b'));
    registry.abortAll('app-exit');
    expect(a.getStatus()).toBe('aborted');
    expect(b.getStatus()).toBe('aborted');
  });

  it('rejects an unknown abort reason without killing a turn', () => {
    const registry = createConversationRuntimeRegistry(hangingDeps);
    const a = registry.get(KEY_A, 'tab');
    void registry.submit(KEY_A, request('a'));
    registry.abort(KEY_A, 'background-compaction' as never);
    expect(a.isRunning()).toBe(true);
  });
});
