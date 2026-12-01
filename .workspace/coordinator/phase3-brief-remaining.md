# Phase 3 — brief còn lại (cho implement-worker)

Nguồn: `.planning/quick/261201-t2a-unified-engine-task2-adapter-tool-parity/DESIGN-PHASE3.md` §11/§12.

Bước 1 (routing test) XONG `2c8e0619`. Bước 2 (game `releaseView`) đang làm. Bước 3 (`checkpoint`) chờ.

## Bước 4a — `id?: string` optional trong projection game
- `AIOfficeGame.tsx:1020-1043` `refreshGameHistory`: thêm `id: row.id` vào object `turn`.
- Type khai báo **optional** (`id?: string`): 3 producer, chỉ 1 có id thật
  (`attributeBroadcastReply` `aiOfficeGameModel.ts:463-467` không có id, `compactChatHistory` `:425` generic).
- Không sửa test cũ: không test nào render `AIOfficeGame` (3 file đều `readFileSync` đọc source).
- Verify: 1 ca test mới giữ `id`; `tsc`; `eslint`.

## Bước 4b — cursor bằng `settings` KV, KHÔNG bảng V34
- Key: `game_chat_last_read:<threadId>`. Value: JSON `{ messageId, createdAt }`.
- So monotonic bằng `(createdAt, id)` vì `chatMessages` không có `seq` (`schema.ts:65`).
- Không đụng Rust: `settings` đã ở `SQLITE_LOCAL_TABLES` (`localSqlitePersistence.ts:42`).
- Backup round-trip tự động: `isSafeBackupSetting` (`exportBackup.ts:52-65`) chỉ chặn hậu tố
  `_token/_key/_passphrase/_secret/_pat`; key này qua.
- Cascade: xoá key ở `aiTeamRepo.ts:568` (cạnh dòng xoá team cursor).
- Trần: không query được "mọi thread chưa đọc" — chấp nhận (1 thread/team).
- **Không bật badge trước khi cursor chạy.**

## Bước 5 — badge chưa đọc, chỉ ở nút mở chat của game (Q2a).
## Bước 6 — `TranscriptSearchBar` render Ở `AiChatWidget.tsx` cạnh `{headerSlot}` (~`:487`), truyền `searchQuery` xuống list qua prop optional.
  - KHÔNG đặt trong root `ChatMessageList`: root (`:283`) vừa là scroll container `overflowY:'auto'` vừa là `root` của `IntersectionObserver` (`:271`); chèn vào ⇒ input thành row bị observe, lệch `scrollTop`, empty-state `margin:'auto'` căn giữa cả input.
## Bước 7 — ô tìm riêng cho game, per-channel (không tìm xuyên kênh), dùng `id` từ 4a.

## Hoãn
- Q3 Oracle UAT: không có credential trên máy.
- Q4 cross-shell routing (game → drawer): feature mới, không phải Phase 3.
