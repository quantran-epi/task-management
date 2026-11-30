# Task D — game modal qua registry (`d0519911`)

Bản đầy đủ: `.planning/quick/261130-q5y-fix-to-n-b-finding-m-phase-2-task-1-unif/REVIEW-TASK-D.md`

## Kết luận

0 BLOCKER / 0 HIGH / 1 MEDIUM / 4 LOW. Holder + deps một nguồn + Stop/approval/chip đúng §D.

## MEDIUM

- **D-M1** `src/components/ai/aiOfficeGameChat.ts:134-153` — `createGameTurnDeps` không set `onAbort` ⇒ Stop game (`registry.abort`) chỉ phá stream LLM, **không** `cancelToolCall` theo call id; task Tauri (oracle_query/ssh_read_tools) vẫn chạy sau khi UI báo "đã dừng". Fix: index call id như drawer `globalRunningToolIds` + `onAbort` cancel; test submit→call→abort⇒cancel gọi đúng id.

## LOW

- D-L1 `AIOfficeGame.tsx:964-970` — `setChatError('')` ở entry `sendGameChat` (queue case xoá lỗi sớm); nên reset trong `prepare()`.
- D-L2 `aiOfficeGameChat.test.ts:140-144` — source-assert chuỗi cấu trúc giòn; giữ assert symbol cũ đã chấp nhận.
- D-L3 `AIOfficeGame.tsx:953-962` — `clearTranscript` xoá chatMessages+teamMessages team thật (LOW-11 chấp nhận, confirm-gated).
- D-L4 — thiếu test "2 submit ⇒ queuedCount 1, getSnapshot 1 key" ở game-level.

## Đạt

`gameTurnHolder` module-scoped overwrite-only, không `set(null)`; deps đọc holder lúc runLoop ⇒ roster lượt 2 đúng (test A→B); `parseOutcome` không clear; `chatBusy`/`chatApproval`/`gameChatRef` xoá, card/chip/Stop từ `viewState`; `createGameTurnDeps` không export (grep rỗng); `saveMessage` no-op + `persistUserMessage:false` ⇒ chat không ghi `chatMessages`; adopt `acquireSharedRegistry(db)`.

Verify: game 10/10, eslint sạch.

## Round 2 (`e7213ef3`) — D-M1 CHƯA ĐÓNG

`aiOfficeGameChat.ts:190-193`: `{...createGameTurnDeps(db), ...(options.onToolEvent ? {onToolEvent: options.onToolEvent} : {})}` — option ghi đè tracker `gameRunningToolIds` (`:148-151`). Production luôn truyền option (`AIOfficeGame.tsx:1020`) ⇒ set rỗng ⇒ `onAbort` early-return ⇒ Stop không `cancelToolCall`. Test mới gọi không option nên xanh giả. Xem `round2.md` R2-H1. Thêm R2-M1: game vẫn `subscribeView` ⇒ re-render mỗi token.
