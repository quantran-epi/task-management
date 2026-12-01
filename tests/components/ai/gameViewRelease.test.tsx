import { describe, it, expect, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { renderHook, cleanup } from '@testing-library/react';
import {
  conversationKeyOf,
  createConversationRuntimeRegistry,
  type ConversationRuntimeRegistry,
} from '../../../src/components/ai/runtime/conversationRuntimeRegistry';
import type {
  ChatTurnRequest,
  ChatTurnRuntimeDeps,
} from '../../../src/components/ai/runtime/chatTurnRuntime';
import {
  GAME_MODAL_VIEW_ID,
  useGameModalViewAlias,
} from '../../../src/components/ai/runtime/gameModalViewAlias';

/**
 * Phase 3 §5.2: the game modal never released its view alias, so `viewsOf` kept reporting a
 * live surface after every close and after unmount. LOW today only because nothing evicts on
 * `views` yet — the alias has to be correct BEFORE that logic exists.
 *
 * The game component is not renderable in jsdom (three.js/WebGL), so the behaviour is pinned on
 * the hook it calls, with a real runtime and a genuinely running turn. The call site itself is
 * pinned structurally in the last case.
 */

const VIEW = GAME_MODAL_VIEW_ID;
const KEY = conversationKeyOf({ conversationId: 'game-thread-1' });
const OTHER_KEY = conversationKeyOf({ conversationId: 'game-thread-2' });

const request = (): ChatTurnRequest => ({
  threadId: 'thread-1',
  scopeKey: 'game:team-1',
  text: 'xin chào',
  autoApprove: false,
  model: 'model-a',
  endpoint: 'http://localhost',
  apiKey: 'key',
  systemMessages: [],
  history: [],
  tools: [],
});

const hangingDeps = (): ChatTurnRuntimeDeps => ({
  runLoop: vi.fn(() => new Promise(() => {})) as never,
  saveMessage: vi.fn(async () => ({ id: 'msg-1' })) as never,
  describeMutation: vi.fn() as never,
  db: { chatMessages: { get: async () => undefined } } as never,
});

/** One live registry per case, with an alias registered exactly like the game does it. */
const setup = (): {
  registry: ConversationRuntimeRegistry;
  runtime: ReturnType<ConversationRuntimeRegistry['get']>;
} => {
  const registry = createConversationRuntimeRegistry(hangingDeps);
  const runtime = registry.get(KEY, 'game-surface-test');
  registry.subscribeUiSignal(KEY, VIEW, () => {});
  return { registry, runtime };
};

afterEach(() => {
  cleanup();
});

describe('game modal view alias', () => {
  it('detaches exactly its own alias when the modal closes — never other views, never an abort', async () => {
    const { registry, runtime } = setup();
    // A turn is really running, and another surface holds an alias on the same conversation.
    registry.subscribeUiSignal(KEY, 'another-surface', () => {});
    void registry.submit(KEY, request(), { viewId: 'game-surface-test' }).catch(() => {});
    await vi.waitFor(() => expect(runtime.isRunning()).toBe(true));
    expect(registry.viewsOf(KEY)).toContain(VIEW);

    const { rerender } = renderHook(
      ({ active }: { active: boolean }) => useGameModalViewAlias(registry, KEY, active),
      { initialProps: { active: true } }
    );
    rerender({ active: false });

    // Exactly this alias is gone — `length === 0` would also pass if every alias was dropped.
    expect(registry.viewsOf(KEY)).not.toContain(VIEW);
    expect(registry.viewsOf(KEY)).toContain('another-surface');
    // Closing a surface is not a Stop.
    expect(registry.peek(KEY)).toBe(runtime);
    expect(runtime.isRunning()).toBe(true);
  });

  it('releases on unmount and keeps another conversation’s alias untouched', () => {
    const { registry } = setup();
    registry.subscribeUiSignal(OTHER_KEY, VIEW, () => {});

    const { unmount } = renderHook(() => useGameModalViewAlias(registry, KEY, true));
    expect(registry.viewsOf(KEY)).toContain(VIEW);
    unmount();

    expect(registry.viewsOf(KEY)).not.toContain(VIEW);
    expect(registry.viewsOf(OTHER_KEY)).toContain(VIEW);
  });

  it('releases a stale alias on mount when the modal is already closed', () => {
    const { registry } = setup();
    expect(registry.viewsOf(KEY)).toContain(VIEW);

    renderHook(() => useGameModalViewAlias(registry, KEY, false));
    expect(registry.viewsOf(KEY)).not.toContain(VIEW);
  });

  it('does nothing without a thread key', () => {
    const { registry } = setup();
    renderHook(() => useGameModalViewAlias(registry, null, true));
    expect(registry.viewsOf(KEY)).toContain(VIEW);
  });

  it('re-attaches the alias on close → reopen with the same key (MEDIUM-2)', () => {
    // `subscribeUiSignal` deps are [registry, key], so a reopen with the SAME key does not
    // re-subscribe and nothing re-adds the alias the close released: `viewsOf` stayed empty.
    const { registry } = setup();
    const { rerender } = renderHook(
      ({ open }: { open: boolean }) => useGameModalViewAlias(registry, KEY, open),
      { initialProps: { open: true } }
    );
    expect(registry.viewsOf(KEY)).toContain(VIEW);

    rerender({ open: false });
    expect(registry.viewsOf(KEY)).not.toContain(VIEW);

    rerender({ open: true });
    expect(registry.viewsOf(KEY), 'mở lại phải có alias trở lại').toContain(VIEW);
  });

  it('is called by the game shell, on the same alias constant it subscribes with', () => {
    // The component cannot render here, so the wiring is pinned on source text. Both halves use
    // the exported constant, or the two names could drift apart silently.
    const source = readFileSync('src/components/ai/AIOfficeGame.tsx', 'utf8');
    expect(source).toContain('useGameModalViewAlias(registry, gameKey, chatOpen)');
    expect(source).toContain('subscribeUiSignal(gameKey, GAME_MODAL_VIEW_ID, cb)');
  });
});
