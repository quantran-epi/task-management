---
status: verifying
trigger: "Debug session for TaskMate Telegram bridge. Chỉ sửa scripts/telegram-bridge.mjs và scripts/telegram-bridge.test.mjs (không đụng src/, CLAUDE.md, config). Triệu chứng báo từ sếp: 'sửa dứt điểm vấn đề bridge ko xử lý outbox để gửi chưa'."
created: 2026-11-28T11:15:22Z
updated: 2026-11-28T11:30:00Z
---

## Current Focus

reasoning_checkpoint:
  hypothesis: "flushOutbox chỉ được gọi từ poll loop sau getUpdates ok; mọi path lỗi (network/HTTP/body) continue qua backoff tới 30s và bỏ qua flush — làm outbox tồn đọng dù process healthy. Parse error và failure thứ 3 dùng unlink => mất file."
  confirming_evidence:
    - "Dòng 339 cũ là callsite duy nhất của flushOutbox(); các nhánh lỗi đều continue/return trước đó."
    - "Quan sát thực tế: 25 ack tồn đọng ~30p, offset vẫn tiến, health healthy, file biến mất đúng lúc getUpdates trả về."
    - "Đường cong backlog khớp cơ chế backoff 2s→30s giữa các lần poll ok."
  falsification_test: "Đưa getUpdates vào trạng thái network error/HTTP 500 liên tục mà file outbox vẫn được gửi → hypothesis đúng. Nếu file vẫn tồn đọng → sai."
  fix_rationale: "Tách flush loop chạy song song poll loop, flush ngay lúc start + mỗi 2s; retry bounded có notBefore; quarantine thay unlink; serialize qua flushQueue; abort sạch 3 controller; send timeout 10s. Sửa đúng nguyên nhân coupling và data loss."
  blind_spots: "Chưa đo trên PID 55256 sau deploy; چưa test sendMessage treo tới timeout thật."
  hypothesis: "Xác nhận — flush độc lập khắc phục backlog."
  test: "19 scoped tests, gồm getUpdates treo/HTTP 500 vẫn flush, parse lỗi quarantine, retry bounded, concurrent flush."
  expecting: "Tất cả xanh; sau fix không còn r phụ thuộc poll."
  next_action: "Commit code + debug doc, báo cáo root cause/fix/test/commit hash cho orchestrator."

## Symptoms

expected: Bridge gửi ack/outbox độc lập, kịp thời, không mất file; delay bounded ngay cả khi getUpdates lỗi hoặc long-poll chậm.
actual: Trong ~30 phút, 25 file ack tồn đọng trong `~/.taskmate/telegram-bridge/outbox/` dù bridge process vẫn chạy (PID 55256), `state.json` offset vẫn tiến, health = healthy; file chỉ biến mất khi có getUpdates trả về. Không có log lỗi gửi.
errors: (không có log lỗi gửi trong control log)
reproduction: Quan sát thực tế — outbox backlog trong lúc bridge chạy; flush chỉ xảy ra sau `requestUpdates` ok.
started: chưa rõ (báo gần đây)

## Eliminated

- hypothesis: Bridge process chết/crash hoặc health fail nên không flush.
  evidence: Process PID 55256 vẫn chạy, health = healthy, state offset vẫn tiến; baseline test 14/14 xanh; outbox hiện đã rỗng (đã gửi). Loại trừ crash.
  timestamp: 2026-11-28T11:19:00Z
- hypothesis: flushOutbox bị skip do stopped=true nhầm.
  evidence: `stopped` chỉ set trong `stop()` (external abort hoặc signal). Không có abort được báo; process chạy bình thường. Loại trừ.
  timestamp: 2026-11-28T11:19:00Z

## Evidence

- timestamp: 2026-11-28T11:15:22Z
  checked: symptoms từ orchestrator (prefilled)
  found: 25 ack files tồn đọng ~30p; bridge healthy, offset tiến; flush chỉ chạy sau requestUpdates ok; network error → `continue` bỏ qua flush.
  implication: Không phải process chết hay health fail. Nghi vấn mạnh là coupling giữa flush và poll loop.
- timestamp: 2026-11-28T11:19:00Z
  checked: `scripts/telegram-bridge.mjs` toàn bộ 362 dòng
  found: `flushOutbox()` chỉ được gọi tại dòng 339 trong `run()`, ngay sau `await handleUpdates(...)`. Các nhánh `!response` (324), `409` (325-327), `!response.ok` (329-332), `!body` (335) đều `continue`/`return` trước dòng 339. `requestUpdates` và `readBody` gọi `waitBackoff()` với `backoffMs` tăng từ 2000 tới 30000ms.
  implication: Mỗi lần getUpdates lỗi, outbox không được flush và còn bị trì hoãn thêm tới 30s. Backlog kéo dài đúng hành vi báo cáo.
- timestamp: 2026-11-28T11:19:00Z
  checked: `flushOutbox()` cũ dòng 244-296; `noteOutboxFailure()` cũ dòng 234-242
  found: Gửi tuần tự từng file, `await sendMessage` không timeout. Lỗi parse JSON → `unlink` (mất file). Lỗi gửi → count++; ở lần thứ 3 `unlink` file. Không có per-file backoff, chỉ retry ở lần flush tiếp theo (phụ thuộc poll ok).
  implication: Ngoài coupling, có 2 data-loss paths và retry không độc lập.
- timestamp: 2026-11-28T11:19:00Z
  checked: baseline `node --test scripts/telegram-bridge.test.mjs`
  found: 14/14 pass, duration ~99ms. Outbox hiện rỗng.
  implication: Bug không tái hiện trong unit test hiện tại vì test chỉ drive poll success rồi 409.
- timestamp: 2026-11-28T11:30:00Z
  checked: scoped test sau fix (19 tests)
  found: 19/19 pass. Các test mới: getUpdates treo vẫn flush; HTTP 500 kéo dài vẫn flush; parse lỗi vào quarantine; retry bounded 3 lần rồi quarantine; flush đồng thời chỉ gửi 1 lần.
  implication: Root cause được loại bỏ, regression được bảo vệ.

## Resolution

root_cause: "Outbox flush bị khóa vào poll loop — chỉ chạy sau getUpdates ok. Mọi path lỗi (network/HTTP/body parse) continue qua backoff 2s→30s và bỏ qua flush, nên ack tồn đọng dù process healthy. Thêm vào đó parse error / failure thứ 3 dùng unlink gây mất file."
fix: "Tách flush loop chạy song song poll loop: flush ngay khi run() bắt đầu và mỗi 2s; retry bounded (3 lần, notBefore 2s/4s) rồi chuyển file vào quarantine/; parse error và nội dung rỗng cũng vào quarantine thay vì xoá; serialize bằng flushQueue (1 in-flight); sendMessage có timeout 10s; abort sạch 3 controller (poll/send/timer); giữ whitelist chatId, HTML fallback, sort file, unlink chỉ sau send ok. Export thêm flushOutbox để test."
verification: "node --test scripts/telegram-bridge.test.mjs → 19/19 pass; git diff --check sạch. Chưa human-verify trên PID 55256 thật."
files_changed:
  - scripts/telegram-bridge.mjs
  - scripts/telegram-bridge.test.mjs
  - .planning/debug/telegram-bridge-outbox-stall.md
