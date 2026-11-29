---
quick_id: 261129-grd
status: complete
date: 2026-11-29
commit: 55f72b1b
---

# Quick Task 261129-grd: Telegram bridge gửi ảnh qua outbox

Hoàn thành. Chỉ 3 file code/docs được sửa, đúng phạm vi cho phép.

## Thay đổi

- `scripts/telegram-bridge.mjs`: outbox `{id, chatId, text, photo}` → `sendPhoto` multipart. Validate `photo` tuyệt đối, extension/MIME png/jpeg, size <=10MB, `realpath` trong allowlist (workdir/bridge dir/temp/`TELEGRAM_BRIDGE_PHOTO_DIRS`), chặn `..`. Caption = text bỏ tag slice 4000. Fallback 400 1 lần, retry/backoff/quarantine giữ nguyên. Ảnh lỗi → quarantine, không gửi caption trơ. Text-only vẫn `sendMessage` HTML.
- `scripts/telegram-bridge.test.mjs`: 9 test mới inject `fetchImpl`/`fileReader`: whitelist, caption, multipart photo, fallback 400, path ngoài allowlist, traversal, extension/MIME/size, read fail, text-only. Tổng 29/29 pass.
- `scripts/TELEGRAM_BRIDGE.md`: hợp đồng outbox photo, env optional, ví dụ HTML/photo cho coordinator.

## Verify

`node --test scripts/telegram-bridge.test.mjs` → 29 pass, 0 fail. `node --check` sạch cho cả 2 file .mjs.

## Risk

- Chưa gọi Telegram thật bằng token thật trong task này; test dùng `fetchImpl` inject. Cần UAT gửi ảnh thật khi bot/bridge chạy.
- macOS `/var` ↔ `/private/var` đã xử lý bằng `realpath` cả file lẫn root allowlist.
- Không push theo chỉ định; chờ điều phối push.
