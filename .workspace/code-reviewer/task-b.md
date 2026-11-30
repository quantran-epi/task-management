# Task B — useChatTurn qua registry (`436e26ab`)

Bản đầy đủ: `.planning/quick/261130-q5y-fix-to-n-b-finding-m-phase-2-task-1-unif/REVIEW-TASK-B.md`

## Kết luận

0 BLOCKER / 0 HIGH / 2 MEDIUM / 4 LOW. Kiến trúc đúng §B (registry owner, `useId()` alias, unmount chỉ `releaseView`, submit/retry vào queue, nuốt `TurnAbortedError`). Test 10/10 nhưng 2 MEDIUM là lỗ hổng thật.

## MEDIUM

- **B-M1** `src/components/ai/runtime/useChatTurn.ts:88-133` — `...live()` chụp `onAbort`/`onFileGenerated`/`onUsage` tại materialize ⇒ closure đóng băng. Vi phạm danh sách deref MEDIUM-6 (DESIGN §B liệt kê cả 3). Kịch bản: re-render đổi `onFileGenerated` bind tab mới → file gắn tab cũ; `onAbort` cũ → Stop không huỷ tool tab đang chạy. Fix: thêm 3 dòng deref.
- **B-M2** `useChatTurn.ts:115-121` + `conversationRuntimeRegistry.ts:224-228` — wrapper registry gọi `deps.onDelta` **trước** `notify`; hook background đọc `getViewState().streamingText` ⇒ trễ 1 delta, chunk cuối có thể mất (regression so HEAD). Fix: đổi thứ tự `notify` trước `deps.onDelta` (một chỗ, lợi cả 3 shell).

## LOW

- B-L1 `:157-174` — `start` background lỗi thật trước `runtime.start` ⇒ `aiTurnManager` kẹt `'preparing'`, indicator quay mãi. Fix: catch rethrow kèm `finishTurn(scopeKey,'error')`.
- B-L2 `tests/ai/useChatTurn.test.tsx:260-283` — test MEDIUM-6 chỉ phủ `onToolEvent`; thiếu lỗi-thật-không-bị-nuốt và double-start dedupe.
- B-L3 `:99-114` — `registerTurn({ streamingText: '' })` mỗi status publish xoá text (pre-existing HEAD).
- B-L4 `:135-138` — materialize runtime trong render (idempotent, vô hại).

## Đạt

`useId()` ổn định; scope-change release đúng cặp; unmount không abort (test thật); `useSyncExternalStore` không loop/miss; `clientTurnId` mới mỗi start, dedupe tầng registry; retry qua queue; `stageLabelFor` export dùng được; import type đúng; grep sạch `globalScopeTurnRuntimes`/`globalConversationRuntimes`.

## Round 2 — re-verify `d822a6a5`

- **B-M1 ĐÓNG**: `useChatTurn.ts:126-128` — `onAbort`/`onFileGenerated`/`onUsage` deref `depsRef.current` tại thời điểm gọi (override literal sau `...live()`). Không còn capture closure. (Test riêng 3 callback chưa có → B-L2.)
- **B-M2 ĐÓNG**: `conversationRuntimeRegistry.ts:225-231` — `entry.streamingText += text; notify(entry); deps.onDelta?.(text);`. Test `:205` assert `seen === ['one','one two']`.
- Rà regression yêu cầu: không double-notify (host `onDelta` không gọi lại notify); subscriber thấy text sớm hơn, không trễ; drawer `setTurnRevision` nằm ở `onStatus` (không `onDelta`) → không đổi hành vi.
- Note: `onToolEvent`/`onAwaitingApproval` vẫn `deps` trước `notify` (`:233-241`) — chấp nhận; nếu Task C đọc `getViewState().pendingApproval` trong callback thì đảo luôn.
- Còn LOW: B-L1 (`start` lỗi thật ⇒ manager kẹt `preparing`), B-L2 (test thiếu), B-L3 (streamingText wipe, pre-existing).
- Verify: 38/38, tsc + eslint sạch.
