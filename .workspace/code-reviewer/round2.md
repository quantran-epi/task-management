# Round 2 — fix `e7213ef3` + `1deefe17`

Bản đầy đủ: `.planning/quick/261130-q5y-fix-to-n-b-finding-m-phase-2-task-1-unif/REVIEW-ROUND2.md`

## Kết luận

0 BLOCKER / 1 HIGH / 2 MEDIUM / 4 LOW.

## Đóng thật

C-H1 (owner lọc theo alias drawer), C-M1 (`ConversationUiSignal` + `subscribeUiSignal`, drawer hết re-render mỗi token), C-M2 (2 ca drawer mới), C-L1 (`persistUserMessage:false`), C-L2 (`confirmationResolver` xoá sạch, grep 0), C-L3 (`activeRuntimeTabIdRef`), E-M1 (comment 2-owner đúng, đủ). UIUX: B1 (`color-mix` + token thật), H1 (chip hiện khi park), H2 (`chatLiveLabel`), H3 (copy), M1 (`__chat-stop` danger), M2 (item-level onClick), M3 (`modal.confirm`), M4 (`role=alert/status`), M5 (`--danger` + `<Alert>`), L3 (`variant=` → 0).

## HIGH

- **R2-H1** `src/components/ai/aiOfficeGameChat.ts:190-193` — `...(options.onToolEvent ? { onToolEvent: options.onToolEvent } : {})` spread sau `createGameTurnDeps` ⇒ ghi đè tracker `gameRunningToolIds`. Production luôn truyền option (`AIOfficeGame.tsx:1020-1024`) ⇒ `onAbort` thấy set rỗng, **Stop không cancelToolCall** — D-M1 chưa đóng. Test không bắt vì gọi không option. Fix: `const track = (e) => { if (e.phase==='call') add(e.id); else delete(e.id); options.onToolEvent?.(e); }` rồi gán `onToolEvent: track`. Test mirror production (truyền spy + assert cả hai).

## MEDIUM

- **R2-M1** `src/components/ai/AIOfficeGame.tsx:359-366` — game vẫn `subscribeView` ⇒ re-render mỗi token (component ~2800 dòng + scene). Fix: `subscribeUiSignal` + mang `toolEvents` vào signal.
- **R2-M2** `src/components/ai/AIChatDrawer.tsx:1436-1454` — `drawerViewIdsRef` (chỉ nạp ở `:1483`, clear ở `:1322`) rỗng sau remount ⇒ gõ "có" không tìm owner ⇒ gửi thành tin mới, card vẫn park + transcript rác. Fix: `new Set(durableTabs.map(t => conversationKeyForTab(t.id)))` (vẫn loại game key). Test remount.

## LOW

- R2-L1: "Dừng tất cả" hai-owner chưa test (`ActiveAiTurnIndicator.tsx:292-310`).
- R2-L2: DESIGN §C-test #1 "send while streaming queued" không đạt được — composer chặn (`ChatInputBar.tsx:793`, `:273`; `AiChatWidget.tsx:571`); test mới chỉ chứng minh chặn. Sửa DESIGN hoặc quyết định mở composer.
- R2-L3: chỉ game chạy ⇒ indicator `null` ⇒ không menu "Dừng tất cả" (L4 UIUX, chấp nhận).
- R2-L4: `all.indexOf(key) === index` thừa trong `drawerKeys` (Set).

## Regression rà

`signalListeners` unsubscribe đúng + test pin shape 5 field (`1deefe17`); `notify` signal so 4 field, cache ref ổn định, không loop/double; drawer text vẫn qua tab store (coalesce 50ms) ⇒ đạt. Alias `viewId` không xoá khi unsubscribe — pre-existing.

Verify: 44/44 (4 suite chạy được); drawer/widget/indicator tests chặn bởi `form.tsx` foreign WIP; tsc chỉ lỗi đó; eslint sạch.
