# Coordinator context — Unified AI Engine

Cập nhật: 2026-11-30 · Branch `pre-v1.6-baseline` · Coordinator session: `task-management-67`

## Mục tiêu dài hạn

Một engine duy nhất cho 3 surface: AI chat drawer (team 1 agent ẩn danh), AI chat team, game modal.
Gates: cross-review toàn team mỗi part; sau tất cả parts → 3 vòng review liên tiếp zero findings; UAT tự động dữ liệu thật + LLM thật, không human. Nguồn: `.planning/GOAL-UNIFIED-AI-ENGINE.md`, `.planning/CHECKPOINT-UNIFIED-AI-ENGINE.md`.

## Mô hình vận hành (bắt buộc)

- Worker = **session Claude Code thật** trong Terminal, mở bằng `npm run worker:session:open -- --session <name> --cwd <repo> --apply`. KHÔNG dùng subagent để thay worker.
- Giao việc bằng SendMessage tới tên session; worker báo cáo ngược bằng SendMessage tới `task-management-67`.
- 7 worker: solution-architect, solution-architecture-reviewer, implement-worker, uiux-designer, uiux-reviewer, code-reviewer, automation-tester. Tên session dùng dấu `-` (không dấu cách).
- Đóng worker: `worker:session:plan` + `worker:session:close --confirmed --apply` với danh sách ListAgents realtime. Cấm kill, cấm đóng coordinator.
- Recycle khi worker compact nhiều lần: cập nhật `.workspace/<worker>.md` trước, close, spawn lại, bảo đọc file context của nó.
- Mỗi worker 1 file `.workspace/<worker>.md`; coordinator rà và ghi `.workspace/coordinator.md`.

## Trạng thái hiện tại

- Phase 1 xong + push. Phase 2 Task 1 commit `0cc5711d` nhưng còn 8 finding mở.
- Quick `261130-q5y` là wave fix; thư mục `.planning/quick/261130-q5y-fix-to-n-b-finding-m-phase-2-task-1-unif/`.
- Đã mở `solution-architect` + `implement-worker`; đã giao architect thiết kế (DESIGN.md + `.workspace/solution-architect.md`).
- Subagent planner/architect trước đó đã bị dừng, không ghi file.

## Đã xong (quick 261130-ptc)

`scripts/TELEGRAM_BRIDGE.md`: coordinator = session hiện tại; 7 worker + review chéo zero findings; monitor Telegram restart không downtime; `.workspace/<worker>.md`; automation tester phải test dữ liệu thật + UAT thật. Push tới `545c5404`.

## Chưa làm

Phase 2 Task 2-4: adapter 3 shell dùng chung runtime, tool parity + compaction, FIFO queue đầy đủ, persistence game chat.
Phase 3: routing 2 chiều, history view + search, seen/cursor, background lifecycle, DLP gate trước `saveMessage`, UAT LLM thật + Oracle thật.

## Ràng buộc an toàn

- Không `reset --hard`, không force push. Push chỉ khi sếp yêu cầu.
- Không credential trong repo/planning/log/commit.
- DLP: tool output Oracle/SSH không vào transcript/backup.
- Scoped vitest only; không `npm test` full.
- Coordinator không tự sửa code ứng dụng — chỉ giao việc, rà soát, báo cáo.
