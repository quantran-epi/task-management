# Task B — `useChatTurn` dùng registry

Commit: `436e26ab` (+ review fix `d822a6a5`) · 2026-11-30

## Đã làm

`src/components/ai/runtime/useChatTurn.ts`:

- Xoá `globalScopeTurnRuntimes` + `globalConversationRuntimes`.
- `viewId = useId()`; `key = conversationScopeKey({scopeKey, threadId:''})`.
- Registry qua `useMemo(() => acquireSharedRegistry(deps.db), [deps.db])` — **không** short-circuit `getInstalled() ??` (R4-MEDIUM-1).
- `runtime = registry.get(key, viewId, buildDeps)`; `buildDeps` deref `depsRef.current` lúc gọi cho **mọi** callback (`runLoop/saveMessage/describeMutation/preparePatch/enforceRequest/onStatus/onDelta/onToolEvent/onAwaitingApproval/onAbort/onFileGenerated/onUsage/onCompleted/onError`) — B-M1.
- State: `useSyncExternalStore(subscribeView, () => getViewState(key) ?? EMPTY_VIEW_STATE)`; tool-limit ẩn partial text.
- Unmount/scope-change: chỉ `releaseView(key, viewId)`.
- `start` → `registry.submit(key, {...request, clientTurnId}, {viewId, clientTurnId})`; `retry` → `registry.retry(key,{viewId})`; `abort` → `registry.abort(key,'user-stop')`; nuốt `TurnAbortedError` trả outcome `aborted` (giữ API cũ).

## Test

`tests/ai/useChatTurn.test.tsx` (10/10): scope-change không abort + peek còn runtime; unmount không abort (running true); pendingApproval có `conversationId`; queue send thứ 2; deps mới sau re-render vẫn được gọi; retry; tool-limit.

## Ghi chú

3 test fail ở HEAD do contract abort-on-unmount đã được viết lại theo contract mới (unmount = releaseView).
