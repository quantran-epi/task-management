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
  return createConversationRuntimeRegistry((key, viewId) => createDeps(key, viewId));
}

/** Resolve a conversation key from a legacy tab id (view alias). */
export const conversationKeyForTab = (tabId: string): string =>
  conversationKeyOf({ conversationId: tabId });

/** Kept for call sites that resolve a runtime by view alias before the turn starts. */
export function peekTabRuntime(registry: TabTurnRegistry, tabId: string): ChatTurnRuntime | undefined {
  return registry.peek(conversationKeyForTab(tabId));
}
