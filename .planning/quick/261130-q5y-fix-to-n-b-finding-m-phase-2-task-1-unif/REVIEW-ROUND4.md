# REVIEW — Round 4 (dọn test + UIUX R3) → FINAL "dọn đêm"

Ngày: 2026-12-01 · Reviewer: code-reviewer (không sửa code)
Phạm vi: 5 commit `abac68b4`, `a4fcf012`, `36674aac`, `4c1d7ba2`, `5bc4abdd` (log `7a4aa528..HEAD`).

## Kết luận

**1 BLOCKER / 0 HIGH / 1 MEDIUM / 1 LOW.**

Không có "sửa test cho pass" dạng nới assert. Nhưng **có 2 test của hành vi CÒN SỐNG bị xoá không thay thế** (BLOCKER theo tiêu chí coordinator), và suite viết lại **flaky khi chạy gộp** (MEDIUM) ⇒ lời khai "64/64 ×3" không tái lập được.

## Cách verify

`git archive HEAD` → `/tmp/rev-r5` + symlink `node_modules`, config khai `fs.allow` — **không shim module, không stub import**. Probe tạm đặt trong `/tmp` (đã xoá). Repo không bị chạm.

---

## BLOCKER — test của code còn sống bị xoá (candidate chip + refinement chip)

**Bằng chứng code còn sống (không phải dead code):**

| Đường dẫn | Trạng thái |
|---|---|
| `ChatMessageBubble.tsx:760-766` `candidatesSlot` khi `outcome === 'NEEDS_CLARIFICATION'` → `onCandidateSelect(item.urn \|\| item.id)` | **SỐNG** |
| `ChatMessageBubble.tsx:771-783` `refinementsSlot` khi `outcome === 'NO_EVIDENCE' \| 'UNSUPPORTED'` → `onRefinementSelect(item.label)` | **SỐNG** |
| `AIChatDrawer.tsx:2110-2123` `onCandidateSelect` → `handleSendTurn(urn…)`; `onRefinementSelect` → `setExternalInputValue(label)` | **SỐNG** |
| Grounding `NEEDS_CLARIFICATION` được **persist và đọc lại**: `contextCompaction.ts:64`, `groundedTurn.ts:784-789`, schema `groundedAnswerSchemas.ts:317` | **SỐNG** |

Tôi đã **chạy probe trên HEAD** (2 test tạm, xoá sau):
- Refinement: seed grounding `NO_EVIDENCE` + `coverageWarnings` → click chip → composer nhận đúng label, loop **không** chạy. **PASS** ⇒ đường dây sống.
- Candidate: seed `NEEDS_CLARIFICATION` → click chip → `runAiOrchestratorLoop` được gọi lần 2 với nội dung từ `sectionAnchor` (`ChatMessageBubble.tsx:752-755` dùng `urn = sectionAnchor \|\| citedExcerpt \|\| urn:…`). **PASS** ⇒ đường dây sống.

**Test cũ bị xoá:**

| Test cũ | Hành vi | Có thay thế? |
|---|---|---|
| `4. Candidate chip click re-sends with resolved URN` | live (trên) | **KHÔNG**. `CandidateChipList.test.tsx` chỉ test component tự gọi `onSelect`; không test drawer nối `onSelect → handleSendTurn`. |
| `5. Refinement chip click populates input without auto-send` | live (trên) | **KHÔNG**. |

Doc `test-cleanup-round.md` §5 xếp 2 case này vào "hành vi không còn tồn tại" — **sai**: 2 case này không đi qua `runGroundedTurn`, chúng chạy trên **render path của grounding đã persist**, đúng thứ file mới tự nhận là còn sống.

**Sửa:** thêm 2 case vào `describe('render path of a persisted grounding')` (dùng `seedAssistantGrounding` sẵn có). Nội dung cần khoá: (a) candidate chip → loop chạy lần 2 với urn/label từ grounding; (b) refinement chip → composer nhận label và loop **không** chạy.

---

## MEDIUM — suite GroundedWiring mới flaky khi chạy gộp

`tests/ai/AIChatDrawerGroundedWiring.test.tsx:402,444,519` — 3 case ("Tìm liên quan" ×2, "scope change releases view alias").

Đo trên clean export:

| Cách chạy | Kết quả |
|---|---|
| Suite một mình, 3 lần | 15/15 ×3 |
| `-t "find-related"`, 6 lần | 3/3 ×6 |
| **6 suite gộp** (đúng lệnh của implement-worker) | **85 tests: 82 pass / 3 fail (run 1), 83/2 (run 2), 85/0 (run 3)** |
| 6 suite gộp + `configure({asyncUtilTimeout: 5000})` | **85/85 ×3** |

Nguyên nhân: fixture đầu tiên `await screen.findByRole('button', {name:'Tìm liên quan'})` và `findByText('…')` dùng timeout **1000ms** mặc định của Testing Library; `tests/setup.ts` không đặt `asyncUtilTimeout`, và `vite.config.ts:29` `testTimeout: 15000` không áp cho lookup. Dưới tải 85 test trong 1 worker, DB seed + hydrate vượt 1s. Fail khi hết 1s: `Unable to find role="button" name "Tìm liên quan"`; case ownership fail `expected [] to have length 1`.

⇒ Không phải logic sai, nhưng **"64/64 ×3" trong `INDEX.md` không tái lập**: tổng 6 suite là **85 test**, và gộp 3 lần cho 3/2/0 fail. Phải sửa trước khi tính là xanh: thêm `asyncUtilTimeout` (hoặc `await waitFor(..., {timeout})`) trong file mới — test-only.

---

## LOW — mất assert "không render bubble khi lượt thường"

Old `13. Operational intent` có `expect(screen.queryByTestId('grounded-bubble')).toBeNull()`. New suite không còn assert này (chỉ assert loop được gọi). Không phải dead code (gate `38fcd9ed` bỏ nhánh grounded, nên bubble không thể render từ lượt thường) — nhưng assert âm là rẻ; thêm 1 dòng vào case "a manually typed message still reaches the loop verbatim".

---

## ĐÃ XÁC MINH ĐÚNG (chi tiết theo yêu cầu)

### 1. Claim "dead code" — kiểm từng cái

| Claim | Kiểm độc lập | Kết luận |
|---|---|---|
| `executeGroundedTurn` zero call site | `grep -rn "executeGroundedTurn(" src tests` → chỉ **định nghĩa** `groundedTurnDeps.ts:122` | ✔ dead |
| drawer không còn `runGroundedTurn` | `grep` trong `/tmp/d-pw.tsx` (pre-wave) và HEAD → **0**; chỉ `telegramHeadlessWorker.ts:50,583` dùng `runGroundedTurn` | ✔ đúng; mất mát này **trước** wave (`38fcd9ed`, ancestor của `545c5404`) |
| `setRoutedScopeByTab` không writer | pre-wave `:2194` và HEAD `:2215` đều chỉ `setRoutedScopeByTab({})` | ✔ dead ⇒ xoá test 15 (ScopeChipsBar-after-routing) đúng |
| `setTransientClarifyMessage` không writer | pre-wave `:1140,1489,2556` + HEAD `:1145,1507,2583` — toàn `null` | ✔ dead ⇒ xoá test 6 (clarify_intent) đúng |
| scope-change không abort | pre-wave `:1295` đã có "Intentionally do NOT abort tab runtimes on unmount"; cleanup scope-change chỉ xoá prelude token | ✔ test 3/3b cũ đã stale từ trước wave; test mới đúng DESIGN §C req 8 |
| unmount không abort | như trên — pre-wave **không** abort khi unmount, nên old test 2 "unmount still aborts" là **sai từ trước** | ✔ test mới `:482` đúng DESIGN |

### 2. ActiveAiTurnIndicator budget — "test pin sai"

- Test cũ: `getByText(/Ngân sách mới: 12000 token/)` (`ActiveAiTurnIndicator.test.tsx:340-343`).
- Code render: `BudgetTopUpModal.tsx:94` — `Ngân sách mới: ${(budget + added).toLocaleString()} token — …`; dòng "Đã dùng 8,000 token"/"Ngân sách hiện tại 10,000 token" cùng modal cũng `toLocaleString()`.
- **File `BudgetTopUpModal.tsx` không đổi giữa `545c5404` và HEAD** (`git diff` rỗng); format đến từ `2c91b59d` (trước wave).
⇒ Test cũ sai, sửa `12,000` là **đúng kỳ vọng**, không phải đổi format. Không nới (regex còn chặt hơn vì khoá định dạng).

### 3. Bug thật `onFreshLookup` — độc lập, sửa đúng chỗ

- `abac68b4^:ChatMessageBubble.tsx` nhánh `GroundedAnswerCard` **không** có `onFreshLookup` (đã `git show` xác nhận).
- `GroundedAnswerCard.tsx:120` — `if (!onFreshLookup) return null` ⇒ nút "Tra cứu lại" **không bao giờ render**.
- Fix 1 dòng tại đúng nơi thiếu (`ChatMessageBubble.tsx:846`); nhánh `EvidenceOnlyCard` không có CTA này nên không cần.
- Test pin: `"Tra cứu lại" re-sends the last prompt as a fresh turn` — click → `runAiOrchestratorLoop` **lần 2** với `messages.at(-1) === {role:'user', content:'CYTP1002 là gì?'}`.
- **Chứng minh test bắt bug:** xoá dòng fix trên clean export → fail `Unable to find an element with the text: Tra cứu lại` 6089ms. ⇒ không xanh giả.
- Bug **pre-existing độc lập** (do `38fcd9ed`/`261126-1q1` gỡ pipeline để lại CTA mồ côi), không do wave.

### 4. `4c1d7ba2` Bubble 6 arg

- Signature `fileExport.ts:761-767`: `(content, filename, format?, autoDownload=true, images?, db?)` — **6 tham số**.
- Call site `ChatMessageBubble.tsx:997`: `exportContentAsFile(msg.content, …, format, false, undefined, db)` — truyền đủ 6.
- Test pin `false, undefined, expect.anything()` ⇒ khoá đúng vị trí, không che lỗi thiếu arg (nếu call site bỏ arg, `db` thành `undefined` ⇒ `expect.anything()` fail).
- Đổi signature từ `f4ddb354` (trước wave). ✔ đúng.

### 5. `36674aac` — 3 assert siết

| Assert | Kiểm | Kết quả |
|---|---|---|
| Notification exact + `deeplink:'#/dashboard'` | `AIChatDrawer.tsx:1370-1377` gửi đúng 4 key | ✔ **siết** (đóng R4-L1). Chạy exact: 4/4 |
| V3 ternary đầy đủ | pin nguyên khối `...(correlation?.assignmentId\n ? { assignmentId…, logAssignmentId… }\n : {}),` — đúng `teamRunCoordinator.ts:3360-3363` | ✔ **siết** (đóng R4-L2) |
| Retry second-failure | test mới `:194-220` `failNext=2`, retry fail lần 2, assert 0 assistant row / 1 user row / composer mở / không text thành công | ✔ **đóng R4-L3** |
| Draft waitFor | `AIChatDrawerIsolation.test.tsx:240-250` bọc `waitFor` quanh assert rỗng | ✔ đóng R3-M1, không đổi nghĩa |

### 6. Số đo 6 suite + regression

Trên clean HEAD, không shim:

| Suite | Tests |
|---|---|
| `ActiveAiTurnIndicator` | 14 |
| `AIChatDrawerRetry` | 6 |
| `AiChatWidget` | 19 |
| `ChatMessageBubble` | 27 |
| `AIChatDrawerNotification` | 4 |
| `AIChatDrawerGroundedWiring` | 15 |
| **Tổng** | **85** (không phải 64) |

- Gộp: run1 **82/3**, run2 **83/2**, run3 **85/0**; +5s asyncUtilTimeout → **85/85 ×3** (MEDIUM ở trên).
- Regression Isolation + Bubble + GroundedAnswerCard + AIChatDrawer: **111/111 ×2** ("×3" chưa chạy lần 3; 2 lần liên tiếp xanh).

## Danh sách test đã gỡ — phân loại

| Test cũ | Loại |
|---|---|
| `6. Intent clarification (clarify_intent)` | **dead code đã gỡ** — đúng (component test riêng `GroundedAnswerCard #23`) |
| `15. ScopeChipsBar after routing` | **dead code** — đúng (component test `#24`) |
| `16. Pure query_knowledge with live MCP citations` | dead submit-branch; render path phủ bởi `#1` |
| `grounded server_empty + localFallback row` | dead submit-branch; thay `LOCAL_FALLBACK_SYNTHESIS` render |
| `3. Scope change aborts controller` | stale từ trước wave — thay bằng "không abort" (đúng) |
| `3b. scope change discards resolving pipeline` | dead pipeline — thay đúng |
| `2. unmount still aborts` | **test cũ sai** (code không abort từ trước wave) — thay đúng |
| **`4. Candidate chip re-sends urn`** | **BLOCKER — hành vi còn sống, không thay thế** |
| **`5. Refinement chip populates input`** | **BLOCKER — hành vi còn sống, không thay thế** |
| `261125-u4w conventions` (×2) | phủ bởi `AIChatDrawerConventions.test.tsx` 6/6 ✔ |

## Chốt

**REVIEW ROUND 4 = CHƯA SẠCH.**
- BLOCKER: 2 test của hành vi live bị gỡ (candidate/refinement chip drawer wiring) — thêm lại.
- MEDIUM: GroundedWiring flaky khi gộp (asyncUtilTimeout) — sửa config/test.
- LOW: thiếu assert âm `grounded-bubble` ở case "manually typed message".
- Các mục còn lại của đợt dọn: **đúng, siết assert, không nới**.
