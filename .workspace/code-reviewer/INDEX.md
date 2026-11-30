# code-reviewer — INDEX

Cập nhật: 2026-11-30 · Branch `pre-v1.6-baseline` · Coordinator: `task-management-67`

## Mục tiêu hiện tại

Rà code wave `261130-q5y` (fix 8 finding Phase 2 Task 1, unified AI engine). Không sửa code — chỉ báo findings.

## Trạng thái

| Task | Commit | Round 1 | Round 2 (`e7213ef3` + `1deefe17`) | File |
|---|---|---|---|---|
| A — registry một-nguồn | `e812ded7` → `d822a6a5` | 0/0/1/6 | MEDIUM + A-L6 **đóng** | [task-a.md](task-a.md) |
| B — useChatTurn | `436e26ab` → `d822a6a5` | 0/0/2/4 | 2 MEDIUM **đóng** | [task-b.md](task-b.md) |
| C — drawer | `6a2e6d8c` | 0/1/2/4 | C-H1/C-M1/C-M2/C-L1/C-L2/C-L3 **đóng**, sinh **R2-M2** | [task-c.md](task-c.md) |
| D — game modal | `d0519911` | 0/0/1/4 | D-M1 **chưa đóng** (R2-H1), sinh **R2-M1** | [task-d.md](task-d.md) |
| E — app-exit/copy | `ac40083a` | 0/0/1/3 | E-M1 **đóng hướng invariant**; thiếu test | [task-e.md](task-e.md) |
| UIUX | `e7213ef3` | 1 BLOCKER/3 HIGH/5 MED/5 LOW | **B1, H1–H3, M1–M5, L3 đóng**; L1 cải thiện một phần | [round2.md](round2.md) |

## Round 3 (`a4b0e437`) — 0 BLOCKER / 0 HIGH / 1 MEDIUM / 3 LOW

- **R2-H1, R2-M2, R2-M1, UIUX R2-M1/R2-L2, M-1, E-M1 refs: ĐÓNG**, verify bằng cách chạy test trên `git archive` của commit cũ (test fail đúng lý do) — không xanh giả.
- **R3-M1 (MEDIUM, pre-existing)**: `AIChatDrawerIsolation.test.tsx:233-252` test draft-per-tab flaky (HEAD 1/6, `1deefe17` 2/6, code draft không đổi). Fix: `waitFor` ở `:244-246`.
- **R3-L1**: game deps đóng băng `forward` hook lượt đầu (an toàn hôm nay, latent).
- **R3-L2**: shim `/tmp/vitest-shim` không che lỗi (chạy không shim cho cùng 2 fail) nhưng untracked.
- **R3-L3**: 2 fail pre-existing (`AiChatWidget:292` assert 1 tham số, code gọi 2; `ActiveAiTurnIndicator` BudgetTopUpModal).
- Chi tiết: [round3.md](round3.md) · `.planning/.../REVIEW-ROUND3.md`

## Task 2 — chuẩn bị (baseline `e211f5c4`, chưa có commit)

- [task-2-prep.md](task-2-prep.md): baseline R2-B1 (7 `raiseIfCancelled()` trong `prepareTurn`), R4-H1 (scope thật là `${scopeKey}:chat:${id}`; game hiện `conversation:ai-office-game`, **chưa có** `game:<teamId>`), golden prompt 4 drawer + 2 game (dùng `systemMessages`).
- `turnAdapter.ts`/`turnPrompt.ts` chưa tồn tại — rà ngay sau commit đầu tiên của Task 2.

## Round 7 (`e211f5c4`) — **ZERO**: 0/0/0/0

- `4926e1fd` poll 1500→500ms: mutation `handleSendTurn` **vẫn FAIL** trong 500ms; 0 dòng `expect(` đổi. LOW đã-biết-và-chấp-nhận (phụ thuộc thời gian prelude, có `ponytail:` ghi trần) — **không chặn push**.
- `e211f5c4` `configure({asyncUtilTimeout:5000})` trong `AIChatDrawer.test.tsx:28`, file-scope, `tests/setup.ts` không đổi; cùng liều với GroundedWiring + tiền lệ `TeamWorkspaceReceipts`.
- Đo `/tmp/rev-r8` không shim: 6 suite 92 **92/92 ×3**; regression 111/111.
- Diff range 2 file +11/−4, 0 skip/only/todo, 0 assert nới.
- Chi tiết: [round7.md](round7.md)

## Round 6 (`89400fd4`) — **1 finding**: 0/0/0/1 LOW

- `d6569db5` bounded 1.5s window cho refinement: **đúng hướng** — mutation `handleSendTurn` ⇒ FAIL đúng, hoàn nguyên 17/17. Có `ponytail:` ghi trần.
- `89400fd4` live region sr-only: geometry **khớp** `AriaLiveRegion.tsx`; `role=status`/testid giữ nguyên; test cũ 19/19 + 17/17 pass; không test nào assert visibility ⇒ không xanh giả.
- **LOW-1**: ca pass **luôn** tiêu 1511ms (đo instrument) cho 1 assert âm; không có cách rẻ hơn nếu không refactor seam (spy trực tiếp boundary). Chấp nhận, không chặn.
- 6 suite gộp `/tmp/rev-r7`: **87/87**. Bộ coordinator 92 vì khác danh sách file harness, không mất test.
- Diff range: 3 file (docs, CSS-only widget, test +12), 0 skip/only/todo, 0 `expect(` bị đổi.
- Chi tiết: [round6.md](round6.md)

## Round 5 (`5eea0fa5`) — **1 finding**: 0/0/0/1 LOW

- BLOCKER R4 (candidate + refinement chip) **ĐÓNG**: khôi phục đúng 2 case; chứng minh bằng mutation — no-op wiring fail, gửi label thay id fail, refinement no-op fail.
- MEDIUM R4 (flaky gộp) **ĐÓNG**: `configure({asyncUtilTimeout:5000})` file-scope (tiền lệ `TeamWorkspaceReceipts.test.tsx:3`), 6 suite gộp **87/87 ×3** trên clean export, không shim.
- LOW R4 (assert âm `grounded-bubble`) **ĐÓNG**: đếm chênh lệch đúng vì fixture seed sẵn card SEED_ONLY.
- **LOW-1 (mới)**: case refinement assert `not.toHaveBeenCalled()` ngay sau khi composer nhận label ⇒ không bắt được auto-send trong vài tick; thêm `await new Promise(r=>setTimeout(r,0))` (đo: chèn thì FAIL đúng).
- Số test: 30+17+6+14+19+6 = **92** ✔ khớp coordinator. Harness automation-tester 87 vì đổi `AIChatDrawer` ↔ `ChatMessageBubble`+`Notification` — không mất test.
- Chi tiết: [round5.md](round5.md)

## Round 4 FINAL (dọn đêm `abac68b4`..`5bc4abdd`) — 1 BLOCKER / 0 HIGH / 1 MEDIUM / 1 LOW

- **BLOCKER**: 2 test của hành vi **còn sống** bị xoá — candidate chip (`ChatMessageBubble.tsx:760` → `onCandidateSelect`), refinement chip (`:771`). Drawer nối live (`AIChatDrawer.tsx:2110-2123`), probe trên HEAD pass cả 2. Doc implement-worker xếp nhầm vào dead code ⇒ thêm lại.
- **MEDIUM**: GroundedWiring dialog mới flaky khi gộp (`:402,444,519`, `findBy` timeout 1s). Gộp 3 lần: 82/3, 83/2, 85/0; +`asyncUtilTimeout:5000` → 85/85 ×3. Tổng 6 suite **85** test (không phải 64).
- **LOW**: thiếu assert âm `grounded-bubble` ở case "manually typed message".
- Đúng: dead-code gỡ test (executeGroundedTurn 0 call site, runGroundedTurn bỏ bởi `38fcd9ed` trước wave, routedScope/clarify chỉ writer rỗng); Budget `12,000` (file không đổi từ `545c5404`); bug `onFreshLookup` (test fail khi xoá fix); Bubble 6 arg; `36674aac` siết notification/V3/retry-fail/draft.
- **REVIEW ROUND 4 = CHƯA SẠCH.**
- Chi tiết: [round4.md](round4.md) · `.planning/.../REVIEW-ROUND4.md`

## Round 2 — phải sửa trước accept

1. **R2-H1 (HIGH)** `aiOfficeGameChat.ts:190-193` — `options.onToolEvent` spread **sau** `createGameTurnDeps` ⇒ ghi đè bộ đếm `gameRunningToolIds`; production (`AIOfficeGame.tsx:1020`) luôn truyền option ⇒ Stop game **vẫn không** `cancelToolCall`. Test mới không bắt vì gọi không option. Fix: compose tracker + option.
2. **R2-M1 (MEDIUM)** `AIOfficeGame.tsx:359-366` — game còn `subscribeView` (full view state) ⇒ re-render mỗi token (C-M1 chỉ sửa drawer). Fix: dùng `subscribeUiSignal`, mang `toolEvents` vào signal.
3. **R2-M2 (MEDIUM)** `AIChatDrawer.tsx:1436-1454` — `drawerViewIdsRef` chỉ nạp trong `handleSendTurn`, rỗng sau remount ⇒ gõ "có" không resolve card đang park, rơi xuống gửi tin mới. Fix: nguồn alias `durableTabs`/`viewsOf`.
4. LOW: R2-L1 thiếu test hai-owner "Dừng tất cả"; R2-L2 DESIGN §C-test #1 (queue khi streaming) không đạt được từ UI; R2-L3 chỉ-game-turn không có indicator; R2-L4 biểu thức dedupe thừa.

## Verify

`aiOfficeGameChat` + `conversationRuntimeRegistry` + `approvalConflict` + `chatTurnTeardown` → **44/44**. Drawer/Widget/Indicator/TeamWorkspace tests **không chạy được** do `src/components/ui/form.tsx` foreign WIP (uncommitted, không phải wave). tsc chỉ lỗi `form.tsx`; scoped eslint sạch.

## Mục lục

- [task-a.md](task-a.md) · [task-b.md](task-b.md) · [task-c.md](task-c.md) · [task-d.md](task-d.md) · [task-e.md](task-e.md) · [round2.md](round2.md) · [round3.md](round3.md)
