# Checklist nghiệm thu — đợt sửa BLOCKER-1 / HIGH-1 / MEDIUM-1 / MEDIUM-2

Ngày đo: 2026-12-02 · HEAD lúc rà: `62397364` + `f563629d` + `e6d16d0c` (chưa gồm `chatTurnRuntime.ts` đang sửa dở trên cây).
Đo trên export sạch = `git archive HEAD` + **chỉ** các file thuộc đợt sửa (`AIChatDrawer`, `conversationRuntimeRegistry`, `gameModalViewAlias`, `gameChatCursor`, `chatTabRepo`, 3 file test). **Không** chép `src/components/ui/form.tsx` (WIP của session khác — làm suite không load được: `Failed to resolve import "./openidea/Input.module.css"`).

## Kết quả đợt sửa (đo thật, không phải suy từ test xanh)

| Suite | Fixed tree | Ghi chú |
|---|---|---|
| `chatTabCheckpoint` (6 case) | 6/6 | gồm case app-exit mới + ownership |
| `gameChatCursor` (13) | 13/13 | |
| `gameViewRelease` (6) | 6/6 | có case re-attach mới |
| 9 suite Phase 3 gộp | **61/61** | |
| `tsc --noEmit` | rc=0 | |

## Mutation — cái nào chứng minh bản sửa thật

| # | Sửa tạm | Phải đỏ | Kết quả thật | Kết luận |
|---|---|---|---|---|
| M1 | Bỏ nhánh `outcome.reason === 'app-exit'` khi clear (cả `.then` lẫn `.catch`) | case "cut survives a remount" | **ĐỎ đúng 1 case** | ✅ bản sửa có răng |
| M2 | `next.reject(next.cancelled ? aborted() : error)` → `new TurnAbortedError('user-stop')` | như M1 | **ĐỎ đúng 1 case** | ✅ registry là mắt xích bắt buộc |
| M3 | `clearChatTabCheckpointIfOwned` bỏ so `requestId` | case ownership | **ĐỎ đúng 1 case** | ✅ HIGH-1 có răng |
| M4 | `advanceGameChatCursor` bỏ `db.transaction`, trở về read-modify-write | case "never moves backwards when several advances interleave" | ❌ **XANH 3/3 lần** (13/13) | ⛔ **test mới KHÔNG có răng** |
| M4′ | Chính mutation M4, đo bằng probe đúng hình dạng đua (2 advance đối nghịch thứ tự, `Promise.all`) | cursor phải giữ vị trí mới | **20/20 lượt cursor = OLDER** | ✅ bug có thật, chỉ test sai hình dạng |
| M5 | Bỏ `registry.retainView(...)` trong `gameModalViewAlias` | case "re-attaches the alias on close → reopen" | **ĐỎ đúng 1 case** | ✅ MEDIUM-2 có răng |

### Vì sao M4 xanh (phải sửa test, không phải sửa code)

Case mới advance **tuần tự tăng dần** (`n1 < n2 < n3 < n4`). Dexie chỉ serialize trong transaction; ngoài transaction, mỗi `await` đọc xong ghi ngay trước khi lượt kế tiếp kịp chen vào — nên thứ tự đơn điệu tự nó đã an toàn. Đua chỉ xuất hiện khi **lượt mới ghi trước lượt cũ**, tức đúng ca production: effect-mở và scroll là hai nguồn, và `commit` không được gọi tuần tự.

**Test phải viết lại** đúng hình dạng này (đã chứng minh đỏ 20/20 khi bỏ transaction):

```ts
// tests/services/ai/office/gameChatCursor.test.ts — thay case hiện tại
it('never moves backwards when two advances interleave (MEDIUM-1)', async () => {
  // Newer position issued FIRST, older second, fired together: without one `rw` transaction
  // both read the empty cursor and the OLDER write lands last (measured 20/20).
  await Promise.all([
    advanceGameChatCursor(db, THREAD, { messageId: 'new', createdAt: '2026-12-01T10:00:00Z' }),
    advanceGameChatCursor(db, THREAD, { messageId: 'old', createdAt: '2026-12-01T09:00:00Z' }),
  ]);
  expect((await readGameChatCursor(db, THREAD))?.messageId).toBe('new');
});
```

Nếu người sửa muốn giữ case cũ: **giữ cả hai** (case đơn điệu + case đua), nhưng chỉ case đua là mutation-proof. Ghi lại trong test rằng case đơn điệu không bắt được mutation M4 — nếu không, lần sau ai đó bỏ transaction và suite vẫn xanh.

## BLOCKER-1 — test mới phải làm gì (đã có trong `chatTabCheckpoint.test.tsx`)

Cấu trúc đúng đã land ở `62397364`, giữ nguyên khi review tiếp:

1. `abortAllChatTurns('app-exit')` → `await awaitRetiredRegistries()` (**không đủ**).
2. **`await act(async () => { await new Promise(r => setTimeout(r, 350)); })`** — đây là câu quyết định. Không có nó, assert rơi trước `.then`/`.catch` và test xanh cho code đang xoá marker. 350ms không phải chờ "đủ lâu cho CI"; nó là "đã qua trọn cửa sổ settlement của mọi microtask".
3. Assert **hai** thứ sau delay: `(await onlyTab()).checkpoint?.status === 'interrupted'` **và** `aria-label` chứa `'Bị gián đoạn'` sau remount.
4. Assert âm: `chatMessages` không có assistant row (không được bịa phản hồi).

Điều kiện trả lại nếu người sửa lại đổi thành assert ngay sau `awaitRetiredRegistries()`: chạy mutation M1/M2 — nếu vẫn xanh là test đã mất răng.

## HIGH-1 — checklist

- `clearChatTabCheckpointIfOwned(tabId, requestId)` là **đường ghi duy nhất** để clear; mọi `.then`/`.catch` phải đi qua nó, không `updateChatTab(tabId, {checkpoint: undefined})` trực tiếp.
- Case unit (đã có, M3 chứng minh đỏ) là mức tối thiểu. **Chưa** có test end-to-end 2 turn thật (A park approval + B queue) — đã thử dựng, ổn định kém vì harness phải lái approval card; nếu thêm được thì tốt, không thì ghi trần là unit-only.
- Trần đã biết: nếu app-exit trong lúc **một lượt khác đang chạy cùng tab**, marker của lượt vừa xong bị xoá đúng theo ownership ⇒ tab có thể mất marker cho lượt bị cắt. Chấp nhận (một slot/tab), không phải bug của bản sửa.

## MEDIUM-2 — checklist

- `retainView` **không** materialize runtime và **không** ném khi entry chưa có deps — đúng lý do tồn tại (không dùng `get()`).
- Mutation M5 đỏ ⇒ có răng.
- Điều kiện trả lại: nếu ai đổi `retainView` sang `get()`/`ensure` có materialize ⇒ mở lại cửa sổ crash khi deps chưa sẵn.

## Việc còn mở (của đợt này)

| # | Việc | Mức |
|---|---|---|
| 1 | Viết lại case `gameChatCursor` theo hình dạng đua (M4′) — hiện `f563629d` có code đúng nhưng test không chứng minh | **bắt buộc trước khi coi MEDIUM-1 "đóng"** |
| 2 | `chatTurnRuntime.abort(reason)` (đang sửa dở trên cây, chưa commit) phải đi cùng case: Stop ⇒ `reason: 'user-stop'`, app-exit ⇒ `'app-exit'`, và `.then` phải đọc `outcome.reason` (**không** chỉ `.catch`) — vì abort **resolve** outcome, không throw | bắt buộc cùng đợt |
| 3 | `retry` không ghi checkpoint (MEDIUM-4) | backlog |
| 4 | refusal để user row mồ côi (MEDIUM-3) | backlog |

## Lệnh đo tái dùng

```bash
# snapshot coherent: export HEAD rồi chép THẲNG các file thuộc đợt sửa (đừng chép form.tsx)
rm -rf /tmp/rev-p3c && mkdir -p /tmp/rev-p3c
git archive HEAD | tar -x -C /tmp/rev-p3c
for f in src/components/ai/AIChatDrawer.tsx src/components/ai/runtime/conversationRuntimeRegistry.ts \
         src/components/ai/runtime/gameModalViewAlias.ts src/components/ai/runtime/chatTurnRuntime.ts \
         src/services/ai/office/gameChatCursor.ts src/db/repositories/chatTabRepo.ts \
         tests/ai/chatTabCheckpoint.test.tsx tests/services/ai/office/gameChatCursor.test.ts \
         tests/components/ai/gameViewRelease.test.tsx; do cp "$f" "/tmp/rev-p3c/$f"; done
cp -al node_modules /tmp/rev-p3c/node_modules
ln -s "$PWD/knowledge-server" /tmp/rev-p3c/knowledge-server && cp -R .github /tmp/rev-p3c/.github
cd /tmp/rev-p3c && npx vitest run tests/ai/chatTabCheckpoint.test.tsx \
  tests/services/ai/office/gameChatCursor.test.ts tests/components/ai/gameViewRelease.test.tsx
npx tsc --noEmit
rm -rf /tmp/rev-p3c   # xoá NGAY, df -k / (không du)
```

## Bổ sung của coordinator (xác nhận, ghi để người sau không truy lại)

`conversationRuntimeRegistry.ts` trước `62397364` hardcode `TurnAbortedError('user-stop')` ở 4 chỗ (`:327,:334,:343` + queue reject dùng `reason`). `abortEntry` nhận `reason` nhưng chỉ set `cancelled = true`. ⇒ app-exit luôn báo thành user-stop ở **tầng registry**, trước cả drawer. Bản sửa đã thêm `PendingTurn.abortReason` + `aborted()` helper ở cả 3 chỗ. **Kiểm thêm (mới):** `abortEntry` còn gọi `entry.runtime?.abort()` **không truyền reason** ⇒ nhánh in-flight (loop đã chạy) vẫn về `phase:'aborted'` mà không có `reason` — đó là lý do `chatTurnRuntime.ts` phải nhận `reason` (việc đang dở trên cây). Nếu chỉ sửa registry mà không sửa runtime, ca "app-exit giữa lúc model đang stream" vẫn bị xoá marker.
