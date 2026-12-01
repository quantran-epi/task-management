# REVIEW — Task 2 Task C

Commit rà: `16737906`. Reviewer: code-reviewer — không sửa code.
Header commit ghi "2 files", thực tế **2 file** (`tests/ai/turnAdapter.compaction.test.ts` mới, `src/services/ai/__tests__/inLoopCompaction.test.ts` +34). Số `254 insertions` khớp (223 + 34 −?). Đo trên `git archive 16737906` → `/tmp/rev-c1`, không shim.
Export đã `rm -rf`. **Đĩa cuối review: 3.8Gi trống / 228Gi (99%)** — dưới ngưỡng 5GB; không chạy thêm suite/build.

## Verdict

**0 BLOCKER / 0 HIGH / 1 MEDIUM / 2 LOW.**

## MEDIUM — C-M1 (test chỉ đóng một phần): 3/4 case compaction **vẫn xanh khi adapter bỏ hẳn `compactThreadContext`**

Mutation: `if (apiKey && config.endpoint)` → `if (false && …)`, chạy `turnAdapter.compaction.test.ts`:

| Case | Khi compaction bị tắt |
|---|---|
| `does not summarize an empty thread…` | pass (đương nhiên) |
| `writes exactly one boundary on a long thread…` | **FAIL** ✔ bắt |
| `keeps the current turn row out of history without pruning it` | pass ✘ |
| `surfaces TurnAbortedError when Stop lands during compaction` | pass ✘ |

Case 3 pass vì `seedTurns(10)` + không boundary ⇒ history **rỗng** dù sao; assert `history.some(...)===false` không phân biệt được "đã prune" với "chưa bao giờ có gì". Case 4 pass vì `completeJson` bị abort **cũng** được gọi bởi `routeIntent` (P5, 2 lần — probe thấy `sys: "You are the intent classifier…"`), checkpoint P3 (`discardIfCancelled` sau compaction) vẫn đọc cờ sync ⇒ `TurnAbortedError` nổ bất kể compaction chạy hay không.

Đã chứng minh siết được, không hạ assert (đo trên export):
- Case 3 thêm `expect(request.history).toEqual([])` sau việc seed 20 tin ⇒ tắt compaction **FAIL**.
- Case 4 thêm `expect(vi.spyOn(contextCompaction,'compactThreadContext')).toHaveBeenCalledTimes(1)` ⇒ tắt compaction **FAIL**.
- Bản siết chạy sạch trên commit: **4/4**.

Không chặn C (production đúng; test hiện vẫn bắt được ca quan trọng nhất), nhưng nên siết trước Task D vì D thêm nhánh game vào đúng P3 này.

## LOW-1 — `inLoopCompaction` case mới là arithmetic, **không** khoá production

`inLoopCompaction.test.ts:129` tự tính `tokenBudget = Math.floor(64000 × 0.8)` rồi truyền **số đó** vào hàm ⇒ test chỉ khoá "so sánh biên của `compactMessagesInLoop`", không khoá hằng `0.8`/`0.9`. Đo: đổi `compactAtRatio = 0.8` → `0.5` trong `aiOrchestratorLoop.ts:260` ⇒ 17/17 vẫn xanh. Ngoài ra biên `<` vs `<=` cũng không bị bắt (mutation `<=`→`<` ⇒ 7/7 xanh). Ghi nhận là trần đã-biết (comment case ghi rõ chuỗi được pin ở 3 chỗ khác nhau) — không chặn.

## LOW-2 — chuỗi `contextWindowTokens` đứt ở `chatTurnRuntime.ts:446`

`turnAdapter.test.ts:85` pin adapter đặt `contextWindowTokens` lên request; nhưng mutation **xoá** dòng forward `...(request.contextWindowTokens ? { contextWindowTokens } : {})` ở `chatTurnRuntime.ts:446` ⇒ **17/17 vẫn xanh** (3 file adapter + inLoop). Tức "loop giữ budget nén" chỉ được pin gián tiếp. Task D nên thêm 1 case assert option chạm `runLoop` (fake deps đủ).

## Đã kiểm — ĐẠT

1. **4 case compaction khoá đúng phần lớn hành vi** (chi tiết ở C-M1): 1/4 case là răng thật cho việc "có nén", 3/4 khoá hành vi phụ (không nén thread ngắn, không ăn row hiện tại, Stop thắng). Không có case nào *chỉ* trang trí — case 3/4 vẫn có giá trị chống regression khác (đã đo: bản siết chỉ thêm, không thay).
2. **Boundary race**: `seedTurns` dùng `createdAt` tuyệt đối tăng dần (`2026-01-10T00:00:00Z` + 1s/bước) ⇒ không phụ thuộc đồng hồ thật khi wrapper ghi boundary "now". Đo trên export: 20/20 ×2 khi chạy 4 file gộp; không thấy phụ thuộc tải.
3. **P3 `catch {}` không nuốt Stop** — đúng như DESIGN Rev 9 §4 mục 4: `compactThreadContext` tự bọc `try/catch → { compacted:false }` **bên trong** (`contextCompaction.ts:188-195`), không ném `AbortError` ra; Stop thắng nhờ `discardIfCancelled(slot)` ngay sau P3 đọc **cờ sync** của registry, không phụ thuộc signal hay kết quả nén. Đo: thêm `if (e.name==='AbortError') throw e` vào catch ⇒ **6/6 vẫn xanh** (không đổi hành vi, đúng vì compact nuốt từ trong). `catch {}` là lớp 2 vô hại.
4. **`cache` nuốt lỗi DB thật** (nghi vấn #3 coordinator): chấp nhận được — HEAD cũng nuốt + chỉ log (`AIChatDrawer.tsx:1613-1627` gọi `logAiChatError`), adapter bỏ log. **LOW nhỏ**: adapter nên `logAiChatError` trong catch để parity HEAD (hiện `catch {}` im lặng hoàn toàn, khó chẩn đoán nén hỏng). Không phải finding vì DESIGN §4 mục 4 chốt "không đổi code", nhưng đề nghị coordinator cân nhắc.
5. **`contextWindowTokens` không tautology** nhưng pin lỏng — xem LOW-2.

## Số đo (export sạch, không shim)

| Bộ | Kết quả |
|---|---|
| 4 suite coordinator (`compaction` + `prelude` + `guard` + `inLoopCompaction`) | **20/20** ×2 |
| Riêng `compaction` | 4/4 |
| Bản siết đề nghị (thêm 2 assert, không đổi assert cũ) | 4/4 sạch, 3 fail khi tắt compaction |
| `toolPayload` + `roster` + `guard` trên cùng tree (có `EXTRA_TOOL_COLLIDES_WITH_BASE` từ `51929b55`) | 23/23 |

> Lưu ý thứ tự commit: `51929b55` nằm **sau** `16737906` trên `pre-v1.6-baseline` (đã `merge-base --is-ancestor` xác nhận C là tổ tiên HEAD), nên cây `16737906` chưa có fix va chạm tên. Rà C độc lập vẫn đúng vì C chỉ chạm 2 file test.
