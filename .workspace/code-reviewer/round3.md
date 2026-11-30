# Round 3 — fix `a4b0e437`

Bản đầy đủ: `.planning/quick/261130-q5y-fix-to-n-b-finding-m-phase-2-task-1-unif/REVIEW-ROUND3.md`

## Kết luận

0 BLOCKER / 0 HIGH / 1 MEDIUM / 3 LOW. R2-H1, R2-M2, R2-M1, UIUX R2-M1/R2-L2, M-1, E-M1 refs đều **đóng**, đã verify độc lập (chạy test trên source cũ để chứng minh test không xanh giả).

## MEDIUM

- **R3-M1** `tests/ai/AIChatDrawerIsolation.test.tsx:233-252` — test draft-per-tab flaky **pre-existing**, không do wave. Đo: HEAD 1/6 fail, `1deefe17` 2/6 fail, code draft không đổi giữa 2 commit. Fail ở `:244-246` (assert tức thời sau `openTab`, chưa chờ composer cập nhật). Fix: `await waitFor(...)`. Chặn verify ổn định nên nên sửa trước đóng wave.

## LOW

- **R3-L1** `aiOfficeGameChat.ts:197` + registry `:305` — deps materialize 1 lần/entry ⇒ `forward = options.onToolEvent` của lượt đầu bị giữ mãi. An toàn hôm nay (hook chỉ setState); latent nếu hook đọc props (lớp MEDIUM-6). Ghi Design §D1.
- **R3-L2** shim `/tmp/vitest-shim` không tạo pass giả: chạy **không shim** trên clean export cho cùng 2 fail của 2 suite (giống bản có shim). Nhưng shim untracked ⇒ CI không có. Quyết: commit kèm chú thích, hoặc bỏ khi `form.tsx` merge.
- **R3-L3** 2 fail pre-existing: `tests/ai/AiChatWidget.test.tsx:292` assert `toHaveBeenCalledWith(true)` nhưng code gọi `(true, turn.approvalAgentId)` ⇒ `(true, undefined)`; `ActiveAiTurnIndicator` (BudgetTopUpModal) cùng loại. Có ở `0b1de16e` ⇒ ngoài wave; nên sửa assert.

## Đạt (chi tiết)

1. **R2-H1**: `createGameTurnDeps(db, forward?)` tracker rồi forward; `prepareGameChatTurn` truyền `options.onToolEvent` vào, không spread ghi đè. Không path khác override. Test mới **fail trên source cũ** (`expected vi.fn() called with ['call-oracle-1'], calls: 0`) ⇒ bắt đúng bug.
2. **R2-M2**: `drawerKeys = durableTabsRef ∪ drawerViewIdsRef`. Game key không nằm trong `listTabsByScope` ⇒ loại chắc. Team run không đăng ký registry (`teamRunRegistry.ts:38` engine riêng) ⇒ không có card team. Test remount **fail trên source cũ** (`expected <div> to be null`).
3. **R2-M1**: signal thêm `toolEvents` (so identity), không text; shape test 6 field + `not.toHaveProperty('streamingText')`; game grep `getViewState`/`EMPTY_VIEW_STATE` = 0; source-assert pin.
4. **UIUX R2-M1**: tag row `flexWrap` + chip `+N` chỉ khi có card; không card ⇒ đủ "Đang xếp hàng · N lượt".
5. **UIUX R2-L2**: 1 live region (`ai-turn-status-live`) gộp 3 mảnh; test `getAllByRole('status')` = 1 + textContent đủ.
6. **M-1**: test streaming-send đã xoá; không assert nào còn kỳ vọng gửi khi streaming; comment 3-cửa-queue đúng code.
7. **E-M1 refs**: drawer `:705-707`, useChatTurn `:111`, teamRunCoordinator `:2443`/`:2454` đúng; comment 2-owner đủ.
8. **Signal perf**: mỗi tool event = 2 rebuild (call+result), không theo token ⇒ chấp nhận.

## Verify

Clean export `/tmp/rev-r3` (git archive, không stub): core 39/39; drawer isolation 17/17 (5/6). Repo HEAD core 4 suite 44/44. Baseline `/tmp/rev-r2`, `/tmp/rev-b0` dùng đối chứng.
