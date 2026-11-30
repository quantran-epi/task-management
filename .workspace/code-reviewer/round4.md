# Round 4 (FINAL — dọn đêm)

Bản đầy đủ: `.planning/quick/261130-q5y-fix-to-n-b-finding-m-phase-2-task-1-unif/REVIEW-ROUND4.md`

## Kết luận

**1 BLOCKER / 0 HIGH / 1 MEDIUM / 1 LOW. REVIEW ROUND 4 = CHƯA SẠCH.**

> **Cập nhật (round 5, `5eea0fa5`)**: cả 3 mục dưới đã ĐÓNG — xem [round5.md](round5.md).

## BLOCKER — test của code CÒN SỐNG bị xoá

Candidate chip + refinement chip trong drawer vẫn sống: `ChatMessageBubble.tsx:760-783` dựng `candidatesSlot`/`refinementsSlot` → `onCandidateSelect`/`onRefinementSelect`; drawer `AIChatDrawer.tsx:2110-2123` nối vào `handleSendTurn`/`setExternalInputValue`. Grounding `NEEDS_CLARIFICATION` vẫn persist (`groundedTurn.ts:784`). Probe trên HEAD PASS cả 2 đường. Old test `4. Candidate chip…` và `5. Refinement chip…` bị xoá, **không thay thế**; doc implement-worker xếp nhầm vào "hành vi không còn". → thêm lại 2 case vào `describe('render path of a persisted grounding')`.

## MEDIUM — GroundedWiring mới flaky khi chạy gộp

`:402,444,519` dùng `findBy*` timeout 1000ms mặc định; `tests/setup.ts` không đặt `asyncUtilTimeout`. Suite một mình 15/15 ×3; 6 suite gộp: **82/3, 83/2, 85/0**; +`asyncUtilTimeout: 5000` → **85/85 ×3**. Không phải logic sai nhưng "64/64 ×3" không tái lập (tổng thật **85** test).

## LOW

Case "manually typed message" mất assert âm `queryByTestId('grounded-bubble')` (old `13`). Thêm 1 dòng.

## Đã xác minh ĐÚNG (không nới)

- Dead-code gỡ test: `executeGroundedTurn` 0 call site; drawer 0 `runGroundedTurn` (bỏ bởi `38fcd9ed`, TRƯỚC wave); `setRoutedScopeByTab`/`setTransientClarifyMessage` chỉ còn `{}`/`null` ⇒ xoá test 6/15/16/localFallback đúng.
- Budget `12,000`: `BudgetTopUpModal.tsx:94` `toLocaleString()`, file **không đổi** từ `545c5404` ⇒ test cũ sai, đổi đúng.
- Bug `onFreshLookup`: pre-fix không truyền prop ⇒ card `return null`; fix 1 dòng đúng chỗ; xoá fix → test fail `Unable to find Tra cứu lại` ⇒ test thật.
- Bubble 6 arg: `fileExport.ts:761` đúng 6 tham số, call site truyền đủ, `expect.anything()` khoá `db`.
- `36674aac`: notification exact + `deeplink`, V3 ternary đầy đủ, retry-fail case, draft waitFor — đều **siết**, đóng R4-L1/L2/L3 + R3-M1.
- 6 suite (không shim): 14+6+19+27+4+15 = **85**; regression 111/111 ×2.

## Danh sách test gỡ

Dead/stale đúng: clarify_intent, ScopeChipsBar-routing, query_knowledge-MCP, server_empty+localFallback, scope-change-abort (stale), 3b, unmount-aborts (test cũ sai), conventions (phủ bởi `AIChatDrawerConventions` 6/6).
**Sai (BLOCKER): candidate chip, refinement chip.**
