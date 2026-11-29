---
quick_id: 261129-grd
slug: telegram-bridge-h-tr-g-i-nh-qua-outbox
date: 2026-11-29
status: planned
---

# Quick Task 261129-grd: Telegram bridge hỗ trợ gửi ảnh qua outbox

## Task 1: Mở rộng bridge gửi ảnh an toàn

Files: `scripts/telegram-bridge.mjs`

- Outbox payload `{id, chatId, text, photo}` với `photo` = đường dẫn tuyệt đối tới png/jpg.
- Validate: whitelist chat ID, extension + MIME png/jpeg, size <= 10MB, path tuyệt đối, nằm trong allowlist thư mục (repo/workdir + bridge dir + scratchpad; optional `TELEGRAM_BRIDGE_PHOTO_DIRS`). Chặn `..`, symlink thoát allowlist bằng realpath.
- Đọc ảnh bằng `readFile` (injectable `fileReader`, hỗ trợ `openAsBlob` hook), gửi `sendPhoto` qua `FormData`/`Blob`, `chat_id` whitelist, `caption` = HTML text escape/slice 4000 (dùng lại shortcut HTML→plain).
- Fallback 400: caption plain 1 lần. Retry/backoff/quarantine y hệt sendMessage. Lỗi đọc file → log + quarantine, không gửi caption trơ trẽn. Không log token/chat ID/response body.
- Giữ nguyên path text-only → `sendMessage`.

Verify: `node --test scripts/telegram-bridge.test.mjs` — test cũ vẫn pass.

## Task 2: Test inject dependency + docs hợp đồng

Files: `scripts/telegram-bridge.test.mjs`, `scripts/TELEGRAM_BRIDGE.md`

- Test: inject `fetchImpl`/`fileReader`/`formData`; assert `sendPhoto` đúng whitelist, caption escape+slice, multipart có photo; reject path ngoài allowlist, path traversal, extension/MIME/size sai, file đọc hỏng → quarantine không gửi; fallback 400 caption plain; text-only vẫn `sendMessage`.
- Docs: hợp đồng outbox photo, allowlist, env optional, ví dụ HTML/photo cho coordinator.

Verify: `node --test scripts/telegram-bridge.test.mjs` scoped.

## Constraints

- Chỉ sửa 3 file được phép. Không đụng `src/`, game/docx/sketch. Không push. Commit riêng.
