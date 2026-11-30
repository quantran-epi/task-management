# coordinator — INDEX

Cập nhật: 2026-12-01 00:20 · Branch `pre-v1.6-baseline` · Coordinator session: `task-management-67`

## Uỷ nhiệm đêm (từ sếp 951666571)

Làm tới production ready, tự quyết, không hỏi, sáng mai xem kết quả. Chi tiết `.workspace/coordinator/night-run.md`.

## Trạng thái

- **Task 1**: HEAD **`89400fd4`** (chưa push). Code + test xong.
  - `5abe2eba` — R4-L4 tag row co giãn (`flexShrink: 1` + `minWidth: 0`), đo 768: row vừa khung, 0 tag clip/tràn.
  - `5eea0fa5` — khôi phục 2 case chip hành vi sống (candidate/refinement) + `asyncUtilTimeout: 5000` file-scope + assert âm `grounded-bubble` đếm chênh lệch.
  - `8e61df0d` plan Task 2 A→E; `4e766b8a` chốt định nghĩa 6-suite.
  - `d6569db5` — R5-L1: case refinement "never auto-sends" dùng cửa sổ bounded 1.5s (mutation chứng minh FAIL khi chip tự gửi).
  - `89400fd4` — R5-L1: live region `ai-turn-status-live` chuyển sr-only (1×1, clip), giữ `role=status`/`aria-live`.
  - **code-reviewer**: R5 = 0/0/0/1-LOW (đóng ở `d6569db5`). **uiux-reviewer**: R5 = 1 LOW (đóng ở `89400fd4`), **R6 = ZERO**.
  - Định nghĩa 6-suite chuẩn = `AIChatDrawer` 30 + `GroundedWiring` 17 + `Retry` 6 + `Indicator` 14 + `Widget` 19 + `GameFlowV3` 6 = **92**. Coordinator tự chạy trên `89400fd4`: **92/92 pass**; tsc chỉ lỗi `form.tsx` (foreign); eslint scoped 0 error; `git diff --check` sạch.
  - **Còn chờ**: code-reviewer Round 6, automation-tester Mốc 4 (6 suite ×3 + regression ×2 + UAT 8/8).
- **Task 2**: DESIGN Rev 5 APPROVE IMPLEMENT + plan `8e61df0d`. **Đang chờ Rev 6**: code-reviewer phát hiện lỗ hổng thứ tự — P1 đòi thread tồn tại + assert `game:<teamId>` nhưng thread game chỉ tạo ở Task D; hiện game dùng `conversationKeyOf({conversationId:'ai-office-game'})` (`aiOfficeGameChat.ts:92-97,225-226`). Coordinator chốt hướng A: Task A chỉ drawer, game port cùng commit Task D. Đã giao solution-architect amend Rev 6 + reviewer rà.
- Gateway: chỉ `cc-high` → `deepseek-v4-1-flash-1017`; `cc-low`/`cc-medium` remap sang model ngoài duyệt.

## Backlog (không làm trong wave)

`.workspace/coordinator/backlog.md` — dead grounded surface, 2 test schema stale, `--danger` 4.42:1, shim vitest, candidate chip gửi `sectionAnchor`, Notification flaky 1 lần.

## Mục lục file chi tiết

| File | Nội dung | Cập nhật |
|---|---|---|
| [night-run.md](night-run.md) | Uỷ nhiệm đêm, DoD, ràng buộc, bảng đóng DoD | 2026-12-01 |
| [backlog.md](backlog.md) | Việc tách riêng sau wave (6 mục) | 2026-12-01 |

## Bước tiếp theo

1. Đủ code-reviewer Round 6 + Mốc 4 sạch → commit docs checkpoint → **push** Task 1.
2. Báo Telegram mốc Task 1 accepted.
3. Thả implement-worker vào Task 2 Task A (golden capture TRƯỚC refactor).
