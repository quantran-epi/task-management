# Task D — Game chat qua registry, holder module-scoped, Stop riêng

Commit: `d0519911` · 2026-11-30

## Đã làm

`aiOfficeGameChat.ts`:

- `GAME_CHAT_CONVERSATION_ID = 'ai-office-game'`, `GAME_CHAT_KEY`; `GAME_CHAT_THREAD_ID` = cùng id.
- `GameTurnContext` (thêm `lastUserText`); `gameTurnHolder` module-scoped IIFE, overwrite-only, **không bao giờ clear**.
- `createGameTurnDeps` **không export** (R4-LOW-2), chỉ `prepareGameChatTurn` dùng; `runLoop` đọc `gameTurnHolder.current` lúc chạy.
- `prepareGameChatTurn(db, ctx, clientTurnId, {onToolEvent?})` trả `{prepare, deps, parseOutcome}`; `prepare()` `set(context)` rồi dựng request (API key thiếu ⇒ throw như HEAD).
- Xoá `createGameChatTurn` + `GameChatTurn` interface.

`AIOfficeGame.tsx`:

- `registry = useMemo(() => acquireSharedRegistry(db), [db])`; `viewState = useSyncExternalStore(subscribeView(GAME_CHAT_KEY,'game-modal'))`.
- Xoá `chatBusy/chatApproval/gameChatRef`. `sendGameChat` → `registry.submit(GAME_CHAT_KEY, prepared.prepare, {createDeps:()=>prepared.deps, viewId:'game-modal', clientTurnId})`; catch `isTurnAbortedError` im lặng.
- Approval card render từ `viewState.pendingApproval` → `registry.peek(GAME_CHAT_KEY)?.resolveApproval`.
- Nút Dừng khi `phase!=='idle' || queuedCount>0` → `registry.abort(GAME_CHAT_KEY,'user-stop')`; chip "Đang xếp hàng · N". Send button chỉ disable khi draft rỗng.
- `conflictNotice` (E2 copy) set từ `isApprovalAlreadyPending(event.result)`, clear khi `phase==='preparing'`.

## Test

`src/components/ai/__tests__/aiOfficeGameChat.test.ts` 10/10: game turn qua registry; approval qua `getViewState`; 2 lượt liên tiếp dùng roster riêng (holder module-scoped); 2 deps chung holder; releaseView không abort, `registry.abort` mới dừng; source-assert mới (`getViewState(GAME_CHAT_KEY)`, `registry.abort(GAME_CHAT_KEY`, không `createGameChatTurn`/`chatApproval`/`gameChatRef`).

`aiOfficeGameFlowV3` 1 fail pre-existing (source-assert `correlation?.assignmentId`), xác nhận fail cả ở HEAD.
