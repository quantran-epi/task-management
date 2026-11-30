# REVIEW — Task A (registry một-nguồn)

Ngày: 2026-11-30 · Commit `e812ded7` (3 file, +641/−138) · Reviewer: code-reviewer (không sửa code)
Đối chiếu: DESIGN §A1–A5, §A4 call-site table, §9 DoD; CHECKPOINT finding MEDIUM-3 / HIGH-1/2.
Verify đã chạy: `vitest run tests/ai/conversationRuntimeRegistry.test.ts tests/ai/tabTurnRegistry.test.ts` → **26/26 pass**; `tsc --noEmit` sạch trên 3 file Task A/B (17 lỗi còn lại đều ở `AIChatDrawer.tsx` — WIP Task C trong working tree, không phải lỗi Task A); scoped eslint 3 file sạch.

## Kết luận

**Không BLOCKER, không HIGH.** Cơ chế đúng đặc tả §A: preparer lazy trong slot, `TurnSlot.isCancelled()`, `activePending` giữ reference, `abort` idempotent không chờ, `retryInFlight` dedupe, `acquire` adopt/retire ngoài render, fail-fast `RUNTIME_DEPS_UNRESOLVED`. Test thật sự bắt ca Stop-giữa-prepare và Stop-không-phá-lượt-đã-xong.

Số finding: **0 BLOCKER / 0 HIGH / 1 MEDIUM / 6 LOW.**

---

## MEDIUM

### A-M1 — `pump` reject lỗi gốc của preparer khi slot đã cancelled ⇒ host hiện lỗi thật thay vì im lặng (hở MEDIUM-5)

`src/components/ai/runtime/conversationRuntimeRegistry.ts:264-291` (catch ở `:282-284`).

```ts
} catch (error) {
  next.reject(error);          // ← không phân loại cancelled
}
```

**Kịch bản fail:** DRAWER Stop → `abortHostTurn(tabId)` abort `hostSignal`; preparer đang `await fetch(compaction/routing)` → fetch ném `DOMException AbortError`. Design §C2 yêu cầu mỗi checkpoint `if (cancelled()) throw new TurnAbortedError`, nhưng checkpoint đó chỉ chạy **sau** khi `await` ném; nếu preparer không tự bọc try/catch, rejection tới `pump` là `AbortError`. Host `catch (isTurnAbortedError(err))` = false ⇒ `patchTurnError('request_failed', …)` ⇒ **card lỗi đỏ hiện ra khi user bấm Stop** — đúng triệu chứng MEDIUM-5 mà wave này phải diệt.

**Cách sửa (đề xuất, 3 dòng, tại nơi duy nhất):**
```ts
} catch (error) {
  next.reject(next.cancelled ? new TurnAbortedError('user-stop') : error);
}
```
Slot đã cancelled thì mọi lỗi thoát ra đều là "do Stop", phân loại ở registry thay vì tin vào kỷ luật của từng preparer. Không đổi hành vi lỗi thật (chưa ai Stop ⇒ `next.cancelled === false`).

---

## LOW

### A-L1 — `TurnAbortedError.reason` luôn `'user-stop'` kể cả app-exit
`conversationRuntimeRegistry.ts:269,276` — pump throw hardcode `'user-stop'`; `abortEntry` với reason `'app-exit'` không truyền reason cho pending. Hôm nay host chỉ dùng `isTurnAbortedError` nên vô hại; nếu sau này phân biệt app-exit để bỏ qua telemetry thì sai nhãn. Sửa khi cần: thêm `abortReason?: 'user-stop'|'app-exit'` vào `PendingTurn`, set trong `abortEntry`, dùng lúc throw.

### A-L2 — nhánh `?? entry.deps` là dead code
`conversationRuntimeRegistry.ts:248` — `createDeps?.() ?? entry.deps ?? (factory ? … : null)`. `entry.deps` chỉ được set cùng lúc `entry.runtime`; mà `materialize` `if (entry.runtime) return` đã chặn. Không tồn tại trạng thái `runtime===null && deps!==null`. Bỏ `?? entry.deps` cho đọc hiểu dễ (hoặc để nguyên — vô hại).

### A-L3 — `submit()`/`retry()` khai báo trả `Promise` nhưng throw đồng bộ
`conversationRuntimeRegistry.ts:312` (`materialize` throw `RUNTIME_DEPS_UNRESOLVED` trong `enqueue`) và `:363` (`retry` trả `Promise.reject`). `submit` throw đồng bộ buộc caller dùng try/catch, không dùng `.catch`. Host hiện bọc trong `async` nên ổn; nhưng API không nhất quán (retry = reject, submit = throw). Đề nghị `submit` cũng `Promise.reject` cho đồng nhất — hoặc ghi chú rõ "fail-fast đồng bộ là chủ đích" để người sau không tưởng bug.

### A-L4 — `RUNTIME_REGISTRY_ALREADY_INSTALLED` (DESIGN §A1) không tồn tại
Design export hằng này; implementation bỏ vì `install` không export nữa (R2-LOW-2). Đúng tinh thần, nhưng DESIGN §A1 giờ lệch code — ghi nhận để architect đóng reference, không phải lỗi code.

### A-L5 — export chết `peekTabRuntime`
`src/components/ai/runtime/tabRuntimes.ts:30` — không call site nào (`grep` rỗng). Pre-existing từ HEAD, giữ nguyên cũng được; chỉ đánh dấu dead export.

### A-L6 — test thiếu 2 mệnh đề §A5
`tests/ai/conversationRuntimeRegistry.test.ts:178-185` chỉ assert `getViewState` giữ **cùng reference** khi lặp và `EMPTY_VIEW_STATE.status==='idle'`. §A5 đòi thêm: "đổi reference **sau** `notify`" và "`phase` chuyển `preparing`/`running` đúng". Phase `running`/`preparing` được assert gián tiếp ở test FIFO và test Stop; nhưng "reference đổi sau notify" hoàn toàn không có — nếu ai đó làm `notify` trả early-return vô điều kiện, test vẫn xanh. Thêm:
```ts
const before = registry.getViewState(KEY_A)!;
await registry.submit(KEY_A, request('a'));      // phase → running
const during = registry.getViewState(KEY_A)!;
expect(during).not.toBe(before);
expect(during.phase).toBe('running');
```

---

## Đã kiểm và ĐẠT (không finding)

- `abort` idempotent: gọi 2 lần chỉ re-flag `activePending.cancelled`; `phase` giữ `preparing` tới pump `finally` — không nhảy UI. (test Stop-giữa-prepare xác nhận.)
- Không có `await` giữa `if (!request||cancelled) throw` và `runtime.start` ⇒ Stop không chen.
- `retryInFlight` dedupe: double-click trả cùng promise; `abort` null hoá có identity-check ở `finally` ⇒ Stop-rồi-Retry chạy đúng 1 lượt. (test xác nhận.)
- `acquireSharedRegistry`: sync, không callback React-observable; adopt cùng db; db đổi → registry mới trả **ngay**, retire chuỗi `then` tuần tự (`abortAll`+`drainAllPersistence`); `awaitRetiredRegistries()` quan sát được. (test assert abort **chưa** xảy ra tại thời điểm acquire trả về — đúng R3-MEDIUM-2.)
- `fail-fast RUNTIME_DEPS_UNRESOLVED` không bị nuốt: `get` throw, `retry` reject, `peek` undefined; `createDeps` bỏ qua khi entry đã materialize (§A3c, test adopt-factory xác nhận).
- `notify` idempotent: so đủ 5 field bằng `Object.is`-tương thích (toolEvents là ref mới qua `capToolEvents`) ⇒ không re-render thừa, không loop.
- Không evict entry: có `ponytail:` comment đúng vị trí (`releaseView`).
- `createGameTurnDeps` không export — đúng DoD (Task D chưa tới, ghi nhận).
- Không còn `globalConversationRuntimes`/`globalScopeTurnRuntimes`/`installSharedRuntimeRegistry`/`ensureDefaultViewRegistry`/`getInstalled() ??` — grep rỗng.

## Đề xuất cho coordinator

Sửa A-M1 (3 dòng, tại `pump` catch) trước khi Task C/D dựa vào phân loại `TurnAbortedError` — nếu không, "Stop không hiện lỗi" của Task C có thể vỡ đúng lúc prelude đang fetch. A-L1..A-L6 không chặn; A-L6 nên thêm test reference-đổi-sau-notify.

---

# Round 2 — re-verify trên `d822a6a5`

Verify đã chạy tại commit: `vitest run tests/ai/conversationRuntimeRegistry.test.ts tests/ai/tabTurnRegistry.test.ts tests/ai/useChatTurn.test.tsx` → **38/38**; `tsc --noEmit` sạch; eslint 2 file Task A/B sạch.

## A-M1 — ĐÓNG THẬT

`conversationRuntimeRegistry.ts:288`:
```ts
next.reject(next.cancelled ? new TurnAbortedError('user-stop') : error);
```
Test mới `:178` "Stop during a prelude fetch surfaces TurnAbortedError, never the fetch error": preparer ném `new Error('AbortError: fetch aborted')` sau khi slot cancelled; assert `isTurnAbortedError(error)` true, `runLoop` 0 lần. Đúng ca hở cũ: phân loại nằm ở registry, không phụ thuộc kỷ luật của từng preparer. Lỗi thật (chưa ai Stop) vẫn propagate vì `next.cancelled === false`.

## A-L6 — ĐÓNG THẬT

Test `:223` "view state keeps one reference until a field changes, then swaps it": before submit = `EMPTY_VIEW_STATE`; sau submit `after !== before`, `after.phase === 'preparing'`; lặp lại giữ nguyên `after`. Đủ mệnh đề §A5 (reference ổn định + đổi sau notify + phase tường minh).

## Phát sinh từ fix — 2 guard thêm (tốt, không finding)

Fix kèm 2 thay đổi ngoài 3 MEDIUM, đã rà race:

1. `abortEntry` giờ release slot ngay (`:350-355`): `activePending.cancelled=true; activePending=null; phase='idle'` — UI về idle/Send tức thì thay vì chờ preparer unwound. **Race đã kiểm:** `pump` từ `shift()` tới `activePending=next` hoàn toàn đồng bộ (không await) nên abort không chen giữa. Submit mới ngay sau abort: enqueue→pump thấy `activePending=null` ⇒ lượt mới vào slot; preparer cũ khi unwound đi vào nhánh identity guard (dưới) ⇒ không xoá slot của lượt mới.
2. `pump` `finally` identity guard (`:290-297`): `if (entry.activePending === next)` mới hạ slot. Chính là điều kiện để (1) an toàn — không có nó, lượt cũ unwound muộn sẽ xoá `activePending` của lượt mới + `pump` chạy 2 lượt. Không double-notify (notify idempotent theo cache), không double-start (pump thấy activePending khác ⇒ early return).

**Không sinh regression**: abort giữa `await prepare` → continuation sau abort thấy `next.cancelled` ⇒ throw `TurnAbortedError`, không `runtime.start`. Abort sau khi đã `runtime.start` (continuation chạy trước click) → `runtime.abort()` dừng engine, `start` resolve `aborted` — như cũ.

## Còn mở (LOW, không chặn)

- A-L1 vẫn còn: `pump` catch map cancelled→`'user-stop'` cứng, kể cả khi huỷ do app-exit. Vô hại hôm nay (host chỉ `isTurnAbortedError`).
- A-L3: `submit` throw đồng bộ / `retry` reject — chưa đổi (chấp nhận).
- A-L5: `peekTabRuntime` dead export — chưa đổi.
