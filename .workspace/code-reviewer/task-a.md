# Task A — registry một-nguồn (`e812ded7`)

Bản đầy đủ: `.planning/quick/261130-q5y-fix-to-n-b-finding-m-phase-2-task-1-unif/REVIEW-TASK-A.md`

## Kết luận

0 BLOCKER / 0 HIGH / 1 MEDIUM / 6 LOW. Cơ chế đúng DESIGN §A; test 26/26. Không cần sửa cấu trúc.

## MEDIUM

- **A-M1** `src/components/ai/runtime/conversationRuntimeRegistry.ts:282-284` — `pump` catch `next.reject(error)` không phân loại cancelled. Stop lúc preparer đang `await fetch` (compaction/routing) ⇒ fetch ném `AbortError` ⇒ host thấy lỗi thật ⇒ card lỗi đỏ khi Stop. Fix: `next.reject(next.cancelled ? new TurnAbortedError('user-stop') : error)`.

## LOW

- A-L1 `:269,276` — `TurnAbortedError.reason` hardcode `'user-stop'` cả khi `abortEntry(reason='app-exit')`.
- A-L2 `:248` — `?? entry.deps` là dead code (deps chỉ set cùng runtime).
- A-L3 `:312`/`:363` — `submit` throw đồng bộ, `retry` reject ⇒ API không nhất quán.
- A-L4 — hằng `RUNTIME_REGISTRY_ALREADY_INSTALLED` (DESIGN §A1) không tồn tại (đúng vì bỏ install export; DESIGN lệch).
- A-L5 `tabRuntimes.ts:30` — export chết `peekTabRuntime`.
- A-L6 `tests/ai/conversationRuntimeRegistry.test.ts:178-185` — thiếu assert "reference đổi sau notify" và phase `preparing`/`running` tường minh (§A5).

## Đạt

`abort` idempotent không nhảy UI; no-await giữa check và start; `retryInFlight` dedupe + Stop-rồi-Retry 1 lượt; `acquire` adopt/retire ngoài render (test assert abort chưa xảy ra khi acquire trả); fail-fast `RUNTIME_DEPS_UNRESOLVED`; `notify` idempotent; không evict có `ponytail:`; grep invariants rỗng.

## Round 2 — re-verify `d822a6a5`

- **A-M1 ĐÓNG**: `conversationRuntimeRegistry.ts:288` `next.reject(next.cancelled ? new TurnAbortedError('user-stop') : error)`; test `:178` "Stop during a prelude fetch…" (preparer ném `AbortError`, assert `TurnAbortedError`, `runLoop` 0 lần).
- **A-L6 ĐÓNG**: test `:223` reference ổn định → đổi sau notify → `phase==='preparing'`.
- Fix thêm 2 guard đã rà, đúng: `abortEntry` release slot ngay (`:350-355`, UI idle tức thì); `pump` finally identity guard (`:290-297`, không xoá slot lượt mới). Không double-notify/double-start. Cần cho Stop-rồi-Send-ngay.
- Còn LOW: A-L1 (reason nhãn cứng), A-L3 (submit throw/reject không nhất quán), A-L5 (dead export).
- Verify: 38/38 test, tsc + eslint sạch.
