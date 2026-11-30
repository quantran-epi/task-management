# Task C — drawer qua registry (`6a2e6d8c`)

Bản đầy đủ: `.planning/quick/261130-q5y-fix-to-n-b-finding-m-phase-2-task-1-unif/REVIEW-TASK-C.md`

## Kết luận

0 BLOCKER / 1 HIGH / 2 MEDIUM / 4 LOW. Queue + xoá prelude bookkeeping + badge đúng §C. HIGH do registry dùng chung drawer+game.

## HIGH

- **C-H1** `src/components/ai/AIChatDrawer.tsx:1435-1456` — `approvalOwner = Object.entries(registry.getSnapshot()).find(awaiting-approval)` tìm trên **toàn registry** (drawer tabs + game + useChatTurn). Game park card `create_task`, user gõ "có" trong drawer ⇒ `resolveApproval(true)` cho game ⇒ mutation apply không consent. Fix: lọc theo `drawerViewIdsRef` alias / ưu tiên `activeKey`, không duyệt key ngoài drawer; thêm test cross-conversation.

## MEDIUM

- **C-M1** `AIChatDrawer.tsx:1294-1303` — subscription view-state mới ⇒ drawer re-render mỗi token (mất coalesce 50ms). `activeViewState` chỉ dùng `running/phase/queuedCount`; text lấy từ tab store. Fix: rebuild cache theo ui-signal, hoặc selector store.
- **C-M2** `tests/ai/AIChatDrawerIsolation.test.tsx` — thiếu 4 ca §C: queue-not-drop, queued message hiện ngay, send khi park approval, 2 rapid sends.

## LOW

- C-L1 `AIChatDrawer.tsx:1915-1930` — request không có `persistUserMessage:false` (khoá kép A2c) ⇒ nếu row bị xoá giữa prepare/start, engine ghi thêm user row thứ hai.
- C-L2 `runtime/tabTypes.ts:72` — `confirmationResolver` dead (chỉ còn set `undefined`).
- C-L3 `AIChatDrawer.tsx:1272-1278` — `handleConfirmAction` dùng `activeTabId` thay `activeRuntimeTabId` (ca hydrate).
- C-L4 `AIChatDrawerIsolation.test.tsx:451-483` — test "every alias" chỉ mở 1 tab.

## Đạt

Grep 10 symbol prelude cũ = 0; queue thay drop; eager user row + `.catch`; catch phân loại `TurnAbortedError`/`SendRefusedError`; alias clear qua `viewsOf`; badge `peek().getStatus()`; notify trước deps (test pin); chip hiện đúng điều kiện, không tràn header.

Verify: isolation 14/14, registry 25/25; AiChatWidget không chạy được do `form.tsx` foreign WIP; eslint sạch.

## Round 2 (`e7213ef3`)

- **C-H1 ĐÓNG**: owner lọc theo `drawerViewIdsRef` + ưu tiên visible key; test `never resolves a card parked by another surface…` (game key trên shared registry ⇒ không resolve). Nhưng sinh **R2-M2**: ref rỗng sau remount ⇒ card park không resolve được (xem round2.md).
- **C-M1 ĐÓNG** drawer: `ConversationUiSignal` (5 field, không text) + `subscribeUiSignal`/`getUiSignal`; test `1deefe17` pin unsubscribe + shape.
- **C-M2 ĐÓNG một phần**: thêm ca parked-approval queue (card giữ + row 1 lần + chip). Ca "streaming ⇒ queue" thực tế chỉ là "composer chặn" ⇒ R2-L2 spec drift.
- **C-L1** `persistUserMessage:false` thêm ở `:1929`. **C-L2** `confirmationResolver` grep 0 (xoá tabTypes + 7 chỗ). **C-L3** `handleConfirmAction` dùng `activeRuntimeTabIdRef`.
