# Task A — registry hardening

Commit: `e812ded7` · 2026-11-30 · Branch `pre-v1.6-baseline`

## Đã làm

`src/components/ai/runtime/conversationRuntimeRegistry.ts` viết lại theo DESIGN Rev 7/8:

- `TurnAbortedError` (+ `isTurnAbortedError`) — tín hiệu duy nhất cho "user Stop / app exit".
- `RUNTIME_DEPS_UNRESOLVED` fail-fast ở `materialize`; entry có thể tồn tại chỉ với `subscribeView` (KHÔNG placeholder `{} as deps`).
- Entry state một nguồn: `status/streamingText/toolEvents/pendingApproval/activePending/phase/viewStateCache`; `notify()` là cửa duy nhất rebuild `ConversationViewState` và early-return khi không đổi (stable ref cho `useSyncExternalStore`).
- `submit(key, prepared, {createDeps, viewId, clientTurnId})` — preparer lazy trong slot; `pump` serialize FIFO `submit` + `retry`.
- `retry(key, {viewId})` enqueue `PendingTurn{kind:'retry'}`; `retryInFlight` dedupe; `abort` clear `retryInFlight` + `dedupe`.
- `abort(key)` set `activePending.cancelled` + reject queue bằng `TurnAbortedError` + `runtime.abort()`; idempotent, không chờ.
- `subscribeView/getViewState/viewsOf/peek` pull-model; `EMPTY_VIEW_STATE` const module-level.
- `releaseView` không evict entry (ponytail comment).
- `drainAllPersistence()` trên registry.
- `acquireSharedRegistry(db)` adopt/tạo/retire-nền (`queueMicrotask` chain + `drainAllPersistence`), `awaitRetiredRegistries`, `getInstalledRuntimeRegistry`, `abortAllChatTurns`, `resetSharedRegistry`; **không export installer**.

`tabRuntimes.ts`: `createTabTurnRegistry` trả thẳng registry độc lập (không còn wrapper chép method) — `get/submit/...` kế thừa từ `ConversationRuntimeRegistry`.

## Test (26/26 xanh)

`tests/ai/conversationRuntimeRegistry.test.ts` + `tests/ai/tabTurnRegistry.test.ts`:
fail-fast deps; subscribe-only abort; preparer lazy FIFO + phase; Stop send0-prepare+send1-queued ⇒ runLoop 0 lần; Stop chỉ huỷ lượt preparing; view-state stable ref; releaseView không abort; dedupe + submit lại sau abort; retry vào queue sau lượt đang chạy; retry dedupe double-click; retry chưa materialize fail-fast; 2 registry độc lập; unknown reason bỏ qua; **acquire adopt cùng db; dbA→dbB instance mới + abort chưa chạy lúc acquire trả về + sau `awaitRetiredRegistries()` dbA aborted + drain gọi**; adopt không tranh factory; `abortAllChatTurns` no-op/abort.

## Verify

`npx tsc --noEmit` sạch · eslint scoped sạch · `git diff --check` sạch.
