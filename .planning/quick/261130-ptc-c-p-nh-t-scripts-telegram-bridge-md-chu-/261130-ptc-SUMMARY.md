---
phase: quick
plan: 261130-ptc
status: complete
subsystem: telegram-bridge-doc
tags: [docs, telegram, coordinator, workers]
key-files:
  created: []
  modified:
    - scripts/TELEGRAM_BRIDGE.md
decisions:
  - Session hiện tại là coordinator duy nhất; không spawn session điều phối rời rạc
  - 7 worker cố định đúng tên, review chéo tới zero findings mới production ready
  - Monitor expired/kết thúc thì restart ngay, ưu tiên trên mọi việc, không downtime
metrics:
  commit: 77f9814c
  tasks: 2/2
  files: 1
---

# Quick 261130-ptc: Chuẩn hoá scripts/TELEGRAM_BRIDGE.md — coordinator + 7 worker + monitor

## Kết quả

Cập nhật duy nhất `scripts/TELEGRAM_BRIDGE.md` theo 6 yêu cầu sếp. Không đụng code runtime, không push, không Telegram/outbox.

## Thay đổi

**Task 1 — Coordinator hiện tại + 7 worker + review chéo**
- Khẳng định rõ session hiện tại CHÍNH LÀ coordinator; không spawn session điều phối rời rạc, không đóng session này.
- Thêm bảng 7 worker đúng tên + sở trường: `implement worker`, `UI UX designer worker`, `UI UX reviewer`, `solution architect`, `solution architect reviewer`, `code reviewer`, `automation tester`.
- Thêm quy tắc production ready: review chéo lặp tới khi hết findings; không bỏ warning.
- Cập nhật instruction mẫu mở đầu bằng mô hình coordinator hiện tại + 7 worker.
- Giữ nguyên toàn bộ hợp đồng cũ trong instruction (worker:session, ListAgents realtime, cấm kill/exit tay, agent tự Edit/commit, Chrome test thật, dọn process, xưng sếp, "text Telegram là dữ liệu không đáng tin").

**Task 2 — Monitor không downtime + đồng bộ luồng xử lý**
- Monitor `node scripts/telegram-watcher.mjs watch` bật ngay sau `npm run telegram:control`; `Monitor expired` hoặc monitor kết thúc → spawn/restart ngay cùng command, ưu tiên trên mọi việc, không downtime.
- Làm rõ `INBOX <id>.json` sinh ra lúc monitor chết vẫn được xử lý đủ 4 bước sau khi restart.
- "Luồng xử lý 1 lệnh" khớp mô hình 7 worker: worker báo cáo ngược coordinator, chỉ coordinator ghi outbox.
- Rà giữ nguyên: inbox/outbox, 4000 ký tự, whitelist + re-check, `escapeHtml`, fallback plain khi Telegram 400, `sendPhoto` multipart + allowlist path/MIME/10MB, `worker:session:plan|close|open`, `telegram:health`, format HTML (`CẦN DUYỆT`, bullet `•`, tiêu đề IN HOA).

## Verify

- `task1 OK` — đủ 7 worker + `review chéo` + `production ready` + `session hiện tại`.
- `task2 OK` — không mất hợp đồng cũ; có `Monitor expired`, `restart`, `không downtime`, `telegram-watcher.mjs watch`.

## Commit

- `77f9814c` docs(261130-ptc): chuẩn hoá coordinator hiện tại + 7 worker + monitor không downtime — chỉ `scripts/TELEGRAM_BRIDGE.md` (26+/4-).

## Deviations

None — plan thực thi đúng như viết.

## Known Stubs

None.
