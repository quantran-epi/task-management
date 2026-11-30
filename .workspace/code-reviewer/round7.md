# REVIEW — Round 7 (`e211f5c4`)

Ngày: 2026-12-01 · Reviewer: code-reviewer (không sửa code)
Phạm vi: `89400fd4..e211f5c4` — `4926e1fd` (500ms poll window), `e211f5c4` (`configure` file-scope cho `AIChatDrawer.test.tsx`). Cả hai test-only.

## Verdict

**REVIEW ROUND 7: ZERO** — 0 BLOCKER / 0 HIGH / 0 MEDIUM / 0 LOW.

Round 6 LOW-1 (poll 1500ms) **đóng**: cửa sổ 500ms là **LOW đã-biết-và-chấp-nhận** (xem ghi chú dưới). Không nới assert, không tắt case nào.

## Cách verify

`git archive e211f5c4` → `/tmp/rev-r8` + symlink `node_modules`, config chỉ `fs.allow` (không shim, không stub). Mutation áp rồi `diff` khôi phục (đã xác nhận `restored`).

---

## 1. `4926e1fd` — 500ms window ✔

- Diff chỉ 3 dòng: comment + `const deadline = Date.now() + 1500` → `+ 500`. **0** dòng `expect(` đổi/xoá.
- Mutation `onRefinementSelect → handleSendTurn`: **FAIL** đúng `expected "runAiOrchestratorLoop" to not be called at all, but actually been called 1 times` — vẫn bắt trong 500ms.
- Ca pass trên hash này: 6.17s cho cả file khi chạy `-t "refinement chip"` (chủ yếu setup/import; cửa sổ 500ms thay vì 1500 ⇒ tiết kiệm ~1s/lần).
- Comment `ponytail` cập nhật đúng: "500ms ceiling ≈ 7× the measured prelude; raise it if the prelude grows".

**LOW đã-biết-và-chấp-nhận:** negative assert phụ thuộc thời gian; nếu prelude vượt 500ms trong tương lai, mutation lại pass giả. Trần được ghi rõ trong `ponytail:` ⇒ chấp nhận, **không chặn push** (đây là chi phí/độ bền test, không phải logic).

## 2. `e211f5c4` — `configure` file-scope ✔

- `tests/ai/AIChatDrawer.test.tsx:28` `configure({ asyncUtilTimeout: 5000 })` đặt sau import, trước `describe` đầu tiên ⇒ phạm vi file.
- `tests/setup.ts` **không** có `configure`/`asyncUtilTimeout` (grep sạch) ⇒ không đổi mặc định toàn cục.
- Cùng liều + lý do với `AIChatDrawerGroundedWiring.test.tsx:28` và tiền lệ `tests/components/ai/office/TeamWorkspaceReceipts.test.tsx:3`.
- Diff: +8/−1, chỉ import `configure` + 1 block comment + 1 dòng gọi. **0** dòng `expect(` đổi, **0** `skip/only/todo`.

## Đo trên hash cuối (không shim)

| Bộ | Kết quả |
|---|---|
| 6 suite coordinator (92) gộp ×3 | **92/92, 92/92, 92/92**, exit 0 cả 3 |
| Regression `AIChatDrawer` 30 + `Isolation` 17 + `ChatMessageBubble` 27 + `GroundedAnswerCard` 37 | **111/111** |
| Mutation refinement tại 500ms | **FAIL** đúng (bắt bug) |

## Rà toàn diff `89400fd4..e211f5c4`

2 file, +11/−4. Không case nào bị disable, không assert nào bị nới, không kỳ vọng nào bị đổi kỳ vọng. Hai commit thuần hạ tầng test.

## Chốt

**REVIEW ROUND 7: ZERO.** Task 1 sẵn sàng push từ phía code review. Một mục LOW đã biết (cửa sổ poll 500ms phụ thuộc thời gian prelude) — chấp nhận, có `ponytail:` ghi trần, không chặn.
