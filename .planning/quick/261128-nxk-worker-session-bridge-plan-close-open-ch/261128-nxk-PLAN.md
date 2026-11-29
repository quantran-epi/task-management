---
quick_id: 261128-nxk
date: 2026-11-28
status: in-progress
title: worker session bridge plan/close/open
---

# Quick 261128-nxk — worker session bridge

## Scope

Code duy nhất được sửa: `scripts/worker-session.mjs`, `scripts/worker-session.test.mjs`, `scripts/TELEGRAM_BRIDGE.md`, `package.json`. Không đụng `src/`, `services/product`, PWA, Chrome, Terminal thật, network.

## Task

1. Viết `scripts/worker-session.mjs`: export `planWorkerSession`, `closeWorkerSession`, `openWorkerSession`, `parseArgs`, `run` + CLI guard.
   - `plan`: mặc định an toàn `busy=true`, `contextUseful=true`; chỉ `REPLACE` khi `!contextUseful && !busy`; JSON `{action, reason, session}`; không gọi `execImpl`.
   - `close`: yêu cầu `--confirmed`; whitelist 4 peer worker; chặn tuyệt đối `task-management-85` và tên ngoài whitelist; dry-run mặc định, chỉ gọi `osascript` với `--apply`; AppleScript chỉ đóng tab có chứa session name, không quit app; `execImpl` injectable.
   - `open`: dry-run mặc định; `--apply` spawn `osascript` với argv array, `shell:false`; không log secret; `execImpl` injectable.
2. Viết `scripts/worker-session.test.mjs` (node:test) phủ 7 ca bắt buộc.
3. Thêm npm scripts `worker:session:plan|close|open` + đoạn docs ngắn trong `scripts/TELEGRAM_BRIDGE.md`.
4. Verify: `node --check` cả 2 file, `node --test scripts/worker-session.test.mjs`, `git diff --name-only` đúng 4 file.
5. Báo cáo đầy đủ cho session điều phối qua `SendMessage`, CHỜ xác nhận rồi mới commit pathspec rõ ràng; không push.

## Out of scope

Không sửa file `.planning/` khác, không commit docs GSD, không chạy full vitest suite, không network/Chrome/Terminal thật.
