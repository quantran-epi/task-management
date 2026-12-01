# REVIEW — Round 2 Task A

Commit: **`6db3a8e4`** (docs `69284c59`). Reviewer: code-reviewer — không sửa code.
Đo trên `git archive 6db3a8e4` → `/tmp/rev-a1` (symlink `node_modules`, config chỉ `fs.allow`, không shim). Working tree khớp commit byte-for-byte cho 4 file đã rà (`diff -q` ×4). Export đã `rm -rf` sau khi xong.
**Đĩa cuối review: 3.8Gi trống / 228Gi (99%)** — dưới ngưỡng 5GB coordinator đặt. Không chạy thêm suite/build nào cho tới khi dọn thêm.

## Verdict

**1 MEDIUM / 1 LOW.** A-B1 (BLOCKER cũ) **đóng nhưng chưa trọn**: suite xanh 17/17, assert không hạ, nhưng 2 case đã re-anchor **không còn chạm** invariant mà tên chúng tuyên bố. A-M1 **ĐÓNG**. A-L1 **ĐÓNG**.

## MEDIUM — A2-M1: hai case re-anchor **không bao giờ park lượt 1** ⇒ pass vô điều kiện

Đo trực tiếp trên commit bằng cách đếm số lần "hold" thực sự có hiệu lực:

| Case | Cờ instrument | Kết quả |
|---|---|---|
| `never transmits a cancelled prelude when a newer send supersedes it` (`:430`) | `keyCalls` tại thời điểm Stop | **0** ⇒ `getNineRouterApiKey` chưa bao giờ chạy |
| `keeps the replacement turn visible when the cancelled prelude returns late` (`:613`) | số lần vào nhánh hold của `compactThreadContext` | **0** ⇒ P3 chưa bao giờ chạm |

Lý do: cả hai click Stop **ngay khi** nút "Dừng sinh phản hồi" hiện (nó hiện ở `streamingStatus:'preparing'` — *trước* các await), nên `slot.isCancelled()` đã true ở checkpoint P1 → lượt 1 chết trước P2/P3. Mock hold không bao giờ được chạm, nên "prelude trả về muộn" không tồn tại.

Bằng chứng chúng **không còn bắt regression của chính invariant** (mutation trên commit):

| Mutation | Case 1 | Case 2 |
|---|---|---|
| `discardIfCancelled` = no-op (adapter) | **pass** | — |
| adapter no-op **+** xoá gate `next.cancelled` trong registry | **FAIL** đúng (`'Lượt bị hủy'` ≠ `'Lượt thay thế'`) | **FAIL** đúng |
| stale-write UI trong `catch (isTurnAbortedError)` của drawer | — | **pass** |

Nghĩa là: case 2 chỉ bắt được "Stop bị bỏ hoàn toàn"; **không** bắt được kịch bản nó tuyên bố — prelude cũ trả về muộn rồi ghi đè UI lượt mới. Đây là **A-B1 tái sinh ở dạng khác**: trước đây đỏ vì thứ tự; giờ xanh nhưng mù.

**Nhưng không phải BLOCKER**: sản phẩm đúng, và tôi đã dựng bản re-anchor đúng trên **chính commit** để chứng minh sửa được bằng test-only:
- Stop **sau** khi `compactionEntered === true` (chờ hold thực sự vào P3) rồi mới click;
- thêm `expect(screen.queryByText(/STALE_PRELUDE_WROTE_UI/)).toBeNull()` sau khi nhả hold.
- Kết quả: sạch **4/4 pass**; gắn mutation stale-write ⇒ **FAIL đúng**; gắn mutation "tắt cả 2 gate" ⇒ **FAIL đúng**.

Đề nghị: đưa bản re-anchor này vào commit tiếp (test-only, không hạ assert), hoặc ghi trần rõ trong comment rằng case chỉ khoá "Stop sau khi Dừng hiện" chứ không phải "prelude trả muộn". Không chặn Task D.

## LOW — A2-L1: flake cold-start

Lần chạy isolation đầu tiên trên export sạch: 15/17, fail `keeps a composer draft per tab across tab switches` (`'Draft only in tab A'` ≠ `''`, R3-M1 cũ) + `keeps mutation confirmation owned by its own tab` (timeout 1s `ai-mutation-approval`). Chạy lại ×3: **17/17, 17/17, 17/17**. Đây là cold-start (transform/import lạnh), không phải logic. Coordinator báo "2/6 trước khi sửa, 6/6 sạch sau" — tôi tái hiện được **1/3 lần đầu**, các lần sau sạch. Không nới assert.

## Đã kiểm — ĐẠT (round 2)

1. **Phạm vi file**: `git diff-tree 6db3a8e4` đúng 13 file: `AIChatDrawer.tsx` (M), `turnAdapter.ts`/`turnPrompt.ts` (A), `AIChatDrawerIsolation.test.tsx` (M), 9 test/fixture mới. **Không** chạm `AIOfficeGame.tsx`/`aiOfficeGameChat.ts`/`conversationRuntimeRegistry.ts`/`mcpClient.ts` — đúng Rev 6.
2. **A-M1 ĐÓNG**: `guard.test.ts:154` có `aborts when the slot is cancelled during a P2' resolver` — resolver `resolveConventions` resolve `''` bình thường (đúng Rev 8b: shell tự catch), abort đến từ checkpoint adapter ngay sau resolver. Bằng chứng đây là checkpoint thật: **no-op toàn bộ `discardIfCancelled` ⇒ 3 case guard fail** (gồm case này). Bổ sung độc lập: probe cancel-trong-từng-resolver (system/conventions/graphiti/mentions) trên commit ⇒ **cả 4 đều ném `TurnAbortedError`** ⇒ mỗi resolver đều có checkpoint, không nhánh nào nuốt.
3. **Golden gate thật**: sửa 1 space `Current Date: ` → `Current  Date: ` trong `turnPrompt.ts` ⇒ `matches the captured global-standalone prompt byte-for-byte` **FAIL**; hoàn nguyên ⇒ 7/7.
4. **Graphiti ngoài standalone guard**: bọc `resolveGraphitiSkillSegment` vào `if (!isStandaloneChat)` ⇒ `passes input.text to the Graphiti resolver even for standalone turns` **FAIL**; hoàn nguyên ⇒ 5/5.
5. **Text rewrite**: `AIChatDrawer.tsx:1704` `text: promptText` (dòng `:1643` rewrite slash `/plan` → "Lập kế hoạch …"), không phải `trimmed`.
6. **Golden fixture trên `4e0d5558`**: header dòng 2 đúng; harness render drawer thật chạy trên tree cũ không có `turnAdapter` ⇒ pass (đã kiểm ở vòng WIP).
7. **Checkpoint count**: `discardIfCancelled(slot)` = **13** trên commit (baseline cũ 7; 4 resolver thêm 4, P1/P2/P3 tách thêm 2).
8. **A-L1 ĐÓNG**: `turnAdapter.golden.test.ts:23` chỉ `import { DRAWER_PROMPT_GOLDEN }`; không còn `GoldenCase`. `tsc --noEmit` trên commit sạch.

## Số đo (export sạch)

| Bộ | Kết quả |
|---|---|
| 8 file adapter (`golden`/`test`/`guard`/`roster`/`prelude`/`abortSignal`/`resolvers`/`harness`) | **35/35** |
| 6 suite coordinator 92 (`AIChatDrawer` + `GroundedWiring` + `Retry` + `ActiveAiTurnIndicator` + `AiChatWidget` + `aiOfficeGameFlowV3`) | **92/92 ×3** |
| Regression 111 (`AIChatDrawer` 30 + `Isolation` 17 + `ChatMessageBubble` 27 + `GroundedAnswerCard` 37) | **111/111 ×3** |
| `turnAdapterIsolation` riêng | 17/17 ×3 (lần lạnh đầu 15/17 — A2-L1) |

`tsc --noEmit` sạch trên commit. Không file nào ngoài phạm vi bị đụng.
