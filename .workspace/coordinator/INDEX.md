# coordinator — INDEX

Cập nhật: 2026-12-01 00:20 · Branch `pre-v1.6-baseline` · Coordinator session: `task-management-67`

## Uỷ nhiệm đêm (từ sếp 951666571)

Làm tới production ready, tự quyết, không hỏi, sáng mai xem kết quả. Chi tiết `.workspace/coordinator/night-run.md`.

## Trạng thái

- **Task 1 — ACCEPTED + PUSHED** (`3e8d1cd8`, 31 commit trên `origin/pre-v1.6-baseline`).
  - code-reviewer Round 7 = 0/0/0/0; uiux-reviewer Round 6 = ZERO; Mốc 4: gateway `cc-high` → `deepseek-v4-1-flash-1017`, 6 suite gộp **92/92 ×6**, regression **111/111 ×2**, UAT thật **8/8** (0 pageerror).
  - LOW đã-biết-và-chấp-nhận: cửa sổ poll 500ms của case refinement phụ thuộc thời gian (trần ghi `ponytail:`).
  - Backlog tách riêng: `.workspace/coordinator/backlog.md` (6 mục).
- **Task 2 — ĐANG LÀM, Task A (drawer-only theo Rev 6)**.
  - Rev 6 amend: game port dời sang Task D (không có thread game ở Task A; tạo scope `'game'` trước enum backup sẽ làm export vỡ).
  - Task A phạm vi: mới `runtime/turnAdapter.ts` + `turnPrompt.ts` + golden fixture; sửa `AIChatDrawer.tsx`; **không chạm** `AIOfficeGame.tsx`/`aiOfficeGameChat.ts`.
  - Bước #0 bắt buộc: capture golden `systemMessages` (mảng `{role,content}`) TRƯỚC refactor.
- **Task 2**: DESIGN đã amend **Rev 6** (game port dời sang Task D), reviewer rà 4 mục amend. Plan A→E: `.workspace/implement-worker/task2-plan.md`.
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
