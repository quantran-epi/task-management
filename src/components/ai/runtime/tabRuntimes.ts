import type { ChatTurnRuntime, ChatTurnRuntimeDeps } from './chatTurnRuntime';
import {
  conversationKeyOf,
  createConversationRuntimeRegistry,
  type ConversationRuntimeRegistry,
} from './conversationRuntimeRegistry';

/** Host-side prelude abort controller (grounded routing / prompt assembly). */
export function createHostAbortController(): AbortController {
  return new AbortController();
}

/**
 * PHASE2-TASK1: tab ids are view aliases over a conversation-keyed registry.
 * The old tab-owned runtime/abort registry is gone; no second abort owner remains.
 */
export type TabTurnRegistry = ConversationRuntimeRegistry;

export function createTabTurnRegistry(
  createDeps: (key: string, viewId: string) => ChatTurnRuntimeDeps
): TabTurnRegistry {
  const registry = createConversationRuntimeRegistry((key, viewId) => createDeps(key, viewId));
  return {
    get(key, viewId, deps) {
      return registry.get(key, viewId, deps);
    },
    peek(key) {
      return registry.peek(key);
    },
    submit(key, request) {
      return registry.submit(key, request);
    },
    releaseView(key, viewId) {
      registry.releaseView(key, viewId);
    },
    abort(key, reason) {
      registry.abort(key, reason);
    },
    abortAll(reason) {
      registry.abortAll(reason);
    },
    getSnapshot() {
      return registry.getSnapshot();
    },
  };
}

/** Resolve a conversation key from a legacy tab id (view alias). */
export const conversationKeyForTab = (tabId: string): string =>
  conversationKeyOf({ conversationId: tabId });

/** Kept for call sites that resolve a runtime by view alias before the turn starts. */
export function peekTabRuntime(registry: TabTurnRegistry, tabId: string): ChatTurnRuntime | undefined {
  return registry.peek(conversationKeyForTab(tabId));
}
