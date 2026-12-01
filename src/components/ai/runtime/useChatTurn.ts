import { useCallback, useEffect, useId, useMemo, useRef, useSyncExternalStore } from 'react';
import {
  type ChatTurnApprovalInfo,
  type ChatTurnOutcome,
  type ChatTurnRequest,
  type ChatTurnRuntime,
  type ChatTurnRuntimeDeps,
  type ChatTurnStatus,
} from './chatTurnRuntime';
import { aiTurnManager, ACTIVE_AI_STATUSES } from '../../../services/ai/aiTurnManager';
import {
  EMPTY_VIEW_STATE,
  acquireSharedRegistry,
  conversationKeyOf,
  isTurnAbortedError,
  type ConversationRuntimeRegistry,
} from './conversationRuntimeRegistry';
import type { ChatScopeType } from '../../../types/models';
import { assertConversationScope } from './turnOwner';

export interface UseChatTurnOptions {
  scopeKey: string;
  deps: Omit<ChatTurnRuntimeDeps, 'onStatus' | 'onDelta'>;
  /** When true, the turn continues executing in the background across view switches and unmounts */
  background?: boolean;
  /**
   * Scope type of `scopeKey`. Optional because the key alone (`conversation:<id>`) cannot be
   * mapped back to a `ChatScopeType`; a host that knows it passes it and gets the ownership
   * guard before any queue entry is created.
   */
  scopeType?: ChatScopeType;
}

export interface UseChatTurnResult {
  status: ChatTurnStatus;
  streamingText: string;
  streamingStatusLabel: string | null;
  pendingApproval: ChatTurnApprovalInfo | null;
  start: (request: ChatTurnRequest) => Promise<ChatTurnOutcome>;
  retry: () => Promise<ChatTurnOutcome>;
  abort: () => void;
  resolveApproval: (approved: boolean) => void;
  runtime: ChatTurnRuntime;
}

/** UI-SPEC staged labels (D-19). Raw reasoning is never surfaced (D-04). */
export function stageLabelFor(status: ChatTurnStatus): string | null {
  switch (status) {
    case 'preparing':
      return 'Chuẩn bị ngữ cảnh';
    case 'tool':
      return 'Truy xuất công cụ';
    case 'streaming':
    case 'synthesizing':
      return 'Đang phản hồi';
    case 'awaiting-approval':
      return 'Chờ phê duyệt';
    case 'tool-limit':
      return null;
    default:
      return null;
  }
}

export function conversationScopeKey(request: Pick<ChatTurnRequest, 'scopeKey' | 'threadId'>): string {
  return conversationKeyOf({
    conversationId: request.scopeKey,
    threadId: request.threadId,
  });
}

/** An aborted turn keeps the old public shape so hosts need no new branch. */
const ABORTED_OUTCOME: ChatTurnOutcome = { phase: 'aborted', requestId: '', userMessageId: null };

/**
 * One turn per conversation, owned by the shared conversation-keyed registry.
 * Unmount / scope change only releases the view alias: the turn lives until an explicit
 * Stop or app exit. Deps are dereferenced through a ref at call time, so a host that
 * rebuilds callbacks every render keeps them live.
 */
export function useChatTurn({ scopeKey, deps, background = false, scopeType }: UseChatTurnOptions): UseChatTurnResult {
  const depsRef = useRef(deps);
  depsRef.current = deps;

  // R4-MEDIUM-1: no `getInstalled() ??` short-circuit — acquire() adopts by db identity.
  const registry = useMemo<ConversationRuntimeRegistry>(
    () => acquireSharedRegistry(depsRef.current.db),
    [deps.db]
  );
  const registryRef = useRef(registry);
  registryRef.current = registry;

  const viewId = useId();
  const key = conversationScopeKey({ scopeKey, threadId: '' });

  const buildDeps = useCallback((): ChatTurnRuntimeDeps => {
    const live = () => depsRef.current;
    return {
      ...live(),
      // Every callback below dereferences depsRef at call time; spreading `live()` alone
      // would freeze whichever callbacks this render happened to hold (B-M1).
      runLoop: (options) => live().runLoop(options),
      saveMessage: (...args) => live().saveMessage(...args),
      describeMutation: (...args) => live().describeMutation(...args),
      ...(live().preparePatch
        ? { preparePatch: (...a: Parameters<NonNullable<ChatTurnRuntimeDeps['preparePatch']>>) => live().preparePatch!(...a) }
        : {}),
      ...(live().enforceRequest ? { enforceRequest: (r) => live().enforceRequest!(r) } : {}),
      onStatus: (status) => {
        if (!background) return;
        if (ACTIVE_AI_STATUSES.includes(status)) {
          aiTurnManager.registerTurn({
            id: scopeKey,
            scopeKey,
            title: scopeKey,
            status,
            streamingStatusLabel: stageLabelFor(status),
            streamingText: '',
            abort: () => registryRef.current.abort(key, 'user-stop'),
          });
        } else {
          aiTurnManager.finishTurn(scopeKey, status);
        }
      },
      onDelta: (delta) => {
        if (!background) return;
        void delta;
        aiTurnManager.updateTurn(scopeKey, {
          streamingText: registryRef.current.getViewState(key)?.streamingText ?? '',
        });
      },
      onToolEvent: (event) => live().onToolEvent?.(event),
      onAwaitingApproval: (info) => live().onAwaitingApproval?.(info),
      onAbort: () => live().onAbort?.(),
      onFileGenerated: (file) => live().onFileGenerated?.(file),
      onUsage: (usage) => live().onUsage?.(usage),
      onCompleted: (message) => {
        live().onCompleted?.(message);
        if (background) aiTurnManager.finishTurn(scopeKey, 'complete');
      },
      onError: (error) => {
        live().onError?.(error);
        if (background) aiTurnManager.finishTurn(scopeKey, 'error');
      },
    };
  }, [background, key, scopeKey]);

  const runtime = useMemo(
    () => registry.get(key, viewId, buildDeps),
    [registry, key, viewId, buildDeps]
  );

  const viewState = useSyncExternalStore(
    useCallback((cb) => registry.subscribeView(key, viewId, cb), [registry, key, viewId]),
    () => registry.getViewState(key) ?? EMPTY_VIEW_STATE,
    () => EMPTY_VIEW_STATE
  );

  // Unmount / scope change: release the view alias only. The turn keeps running.
  useEffect(
    () => () => {
      registry.releaseView(key, viewId);
    },
    [registry, key, viewId]
  );

  const start = useCallback(
    async (request: ChatTurnRequest): Promise<ChatTurnOutcome> => {
      // Refuse a coordinator-owned scope before `submit`, so a team turn can never acquire a
      // queue slot here. No-op when the host did not declare its scope type.
      if (scopeType !== undefined) assertConversationScope(scopeType);
      const clientTurnId = request.clientTurnId ?? crypto.randomUUID();
      if (background) {
        aiTurnManager.registerTurn({
          id: scopeKey,
          scopeKey,
          title: scopeKey,
          status: 'preparing',
          streamingStatusLabel: stageLabelFor('preparing'),
          streamingText: '',
          abort: () => registryRef.current.abort(key, 'user-stop'),
        });
      }
      try {
        return await registry.submit(key, { ...request, clientTurnId }, { viewId, clientTurnId });
      } catch (error) {
        if (isTurnAbortedError(error)) return { ...ABORTED_OUTCOME };
        throw error;
      }
    },
    [background, key, registry, scopeKey, scopeType, viewId]
  );

  const retry = useCallback(async (): Promise<ChatTurnOutcome> => {
    try {
      return await registry.retry(key, { viewId });
    } catch (error) {
      if (isTurnAbortedError(error)) return { ...ABORTED_OUTCOME };
      throw error;
    }
  }, [key, registry, viewId]);

  const abort = useCallback(() => {
    registry.abort(key, 'user-stop');
    if (background) aiTurnManager.abortTurn(scopeKey);
  }, [background, key, registry, scopeKey]);

  const resolveApproval = useCallback(
    (approved: boolean) => {
      registry.peek(key)?.resolveApproval(approved);
    },
    [key, registry]
  );

  return {
    status: viewState.status,
    // Terminal tool-limit keeps partial evidence out of the transcript surface (D-19).
    streamingText: viewState.status === 'tool-limit' ? '' : viewState.streamingText,
    streamingStatusLabel: stageLabelFor(viewState.status),
    pendingApproval: viewState.pendingApproval,
    start,
    retry,
    abort,
    resolveApproval,
    runtime,
  };
}
