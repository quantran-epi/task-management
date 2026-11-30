import { conversationKeyOf, type ConversationKey } from './conversationRuntimeRegistry';

export interface ActiveRequest {
  requestId: string;
  /** Conversation key; a tab/session id is only a view alias. */
  conversationKey: ConversationKey;
  /** Legacy view alias kept for debug/telemetry. */
  viewId: string;
  threadId: string;
  controller: AbortController;
  startedAt: number;
}

export interface RequestRegistry {
  begin(
    conversationId: string,
    threadId: string,
    controller?: AbortController,
    viewId?: string
  ): ActiveRequest | null;
  get(requestId: string): ActiveRequest | undefined;
  isCurrent(requestId: string, conversationId: string, controller?: AbortController): boolean;
  abort(conversationKey: ConversationKey): ActiveRequest | undefined;
  finish(requestId: string): void;
  discardView(conversationKey: ConversationKey, viewId: string): void;
  hasActive(conversationKey: ConversationKey): boolean;
}

/**
 * PHASE2-TASK1: request ownership is keyed by conversation. Views are aliases; dropping
 * a view never aborts. Abort is only reachable through the explicit `abort` call.
 */
export function createRequestRegistry(): RequestRegistry {
  const requests = new Map<string, ActiveRequest>();
  const currentByConversation = new Map<ConversationKey, string>();
  const keyOf = (conversationId: string): ConversationKey =>
    conversationId.startsWith('conversation:')
      ? conversationId
      : conversationKeyOf({ conversationId });

  return {
    begin(conversationId, threadId, controller = new AbortController(), viewId = conversationId) {
      const key = keyOf(conversationId);
      if (currentByConversation.has(key)) return null;
      const request: ActiveRequest = {
        requestId: crypto.randomUUID(),
        conversationKey: key,
        viewId,
        threadId,
        controller,
        startedAt: Date.now(),
      };
      requests.set(request.requestId, request);
      currentByConversation.set(key, request.requestId);
      return request;
    },
    get(requestId) {
      return requests.get(requestId);
    },
    isCurrent(requestId, conversationId, controller) {
      const request = requests.get(requestId);
      return Boolean(
        request &&
          request.conversationKey === keyOf(conversationId) &&
          currentByConversation.get(request.conversationKey) === requestId &&
          (!controller || request.controller === controller) &&
          !request.controller.signal.aborted
      );
    },
    abort(conversationKey) {
      const requestId = currentByConversation.get(conversationKey);
      if (!requestId) return undefined;
      const request = requests.get(requestId);
      if (request) request.controller.abort();
      return request;
    },
    finish(requestId) {
      const request = requests.get(requestId);
      if (!request) return;
      requests.delete(requestId);
      if (currentByConversation.get(request.conversationKey) === requestId) {
        currentByConversation.delete(request.conversationKey);
      }
    },
    discardView(conversationKey, viewId) {
      const requestId = currentByConversation.get(conversationKey);
      const request = requestId ? requests.get(requestId) : undefined;
      // A view alias is not the request owner; only drop it when it is the last reference.
      if (request && request.viewId === viewId) request.viewId = '';
    },
    hasActive(conversationKey) {
      return currentByConversation.has(conversationKey);
    },
  };
}
