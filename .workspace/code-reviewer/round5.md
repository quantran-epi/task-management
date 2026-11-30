# REVIEW — Round 5 (`5eea0fa5`)

Ngày: 2026-12-01 · Reviewer: code-reviewer (không sửa code)
Phạm vi: `6fc95b55..5eea0fa5` — gồm `6fc95b55`, `5abe2eba` (CSS header), `5eea0fa5` (khôi phục 2 case chip + timeout + assert âm), docs `4e766b8a`/`5eea0fa5` notes.

## Verdict

**REVIEW ROUND 5: 1 finding** — 0 BLOCKER / 0 HIGH / 0 MEDIUM / **1 LOW**.

BLOCKER round 4 (candidate + refinement chip) **đóng thật** — đã chứng minh bằng mutation. MEDIUM (flaky gộp suite) **đóng** (87/87 ×3). LOW (assert âm) **đóng**. LOW mới: refinement test không bắt được auto-send (cần flush vài tick).

## Cách verify

`git archive 5eea0fa5` → `/tmp/rev-r6` + symlink `node_modules`, config chỉ thêm `fs.allow` (không shim, không stub). Mutation test: sửa source trong `/tmp/rev-r6`, chạy case, rồi `diff` khôi phục về nguyên bản `5eea0fa5` (đã xác nhận cả 3 file `restored`).

---

## (a) Hai case chip khôi phục — PIN HÀNH VI SỐNG, không phải test cho pass ✔

**Sống ở code (đúng như coordinator trích):**
- `ChatMessageBubble.tsx:764` `onSelect={(item) => groundedCallbacks?.onCandidateSelect?.(item.urn || item.id)}`
- `ChatMessageBubble.tsx:780` `onSelect={(item) => groundedCallbacks?.onRefinementSelect?.(item.label)}`
- `AIChatDrawer.tsx:2110-2114` `onCandidateSelect: (urn) => handleSendTurn(urn, …)`
- `AIChatDrawer.tsx:2115-2119` `onRefinementSelect: (label) => setExternalInputValue(label)` — không gửi

**Mutation chứng minh test bắt đúng:**

| Đột biến | Kỳ vọng fail | Kết quả |
|---|---|---|
| candidate `onSelect` → no-op | loop không chạy | **FAIL** `expected "runAiOrchestratorLoop" to be called 1 times, but got 0 times` |
| candidate gửi `item.label` thay `urn` | nội dung sai | **FAIL** `expected 'CYTP1002 Spec V1' to be 'Section 1'` |
| refinement `onSelect` → no-op | composer rỗng | **FAIL** `expected '' to be 'Mở rộng phạm vi tìm kiếm'` |
| refinement tự gửi (thêm `handleSendTurn`) | loop phải không chạy | **PASS ở dạng hiện tại** (xem LOW-1); **FAIL khi chèn `await setTimeout(0)`** — `expected "runAiOrchestratorLoop" to not be called at all, but actually been called 1 times` |

Không xoá case nào khác trong range: `git diff --stat 6fc95b55~1..5eea0fa5` chỉ 3 file (widget CSS, test +74, docs), không có assert cũ bị gỡ.

**Ghi nhận chất lượng dữ liệu (ngoài test):** candidate gửi `sectionAnchor` ('Section 1') vì `ChatMessageBubble.tsx:755-758` ưu tiên `sectionAnchor || citedExcerpt || urn:…`. Builder này **không đổi từ `622a1690` (phase 19)** — tồn tại từ trước wave. Test mới cố ý pin hành vi hiện tại và ghi chú lại; đây là vấn đề dữ liệu gửi model, cần architect chốt, **không phải lỗi test**.

---

## (b) `configure({ asyncUtilTimeout: 5000 })` ở file scope — CHẤP NHẬN ✔, không che bug

- Đặt ngay sau import, **trước** mọi `describe` ⇒ chỉ áp cho file này; `tests/setup.ts` không bị sửa (grep: `setup.ts` không có `configure`).
- Có **tiền lệ trong repo**: `tests/components/ai/office/TeamWorkspaceReceipts.test.tsx:3` cùng một dòng `configure({ asyncUtilTimeout: 5000 })`.
- Testing Library `configure` là global cho module instance trong worker; vitest `fileParallelism:false` + `isolate` mặc định (`true`) ⇒ mỗi file một module registry riêng, nên không rò sang file khác.
- **Không che logic sai:** timeout chỉ nới thời gian chờ `findBy*`/`waitFor`; assert vẫn chạy và vẫn fail khi hành vi sai (chứng minh ở 4 mutation trên — tất cả vẫn fail trong 5s).
- automation-tester đặt thêm `asyncUtilTimeout: 5000` ở **config harness** của họ (`.workspace/automation-tester/scripts/run-q5y-suites.sh:53`) — đặt cả hai **không** nhân đôi tác dụng xấu: cùng giá trị, cùng ngữ nghĩa; harness họ còn stub `classNames`/CSS của `form.tsx` nên cần budget rộng hơn, còn repo thật KHÔNG stub. Không có "pass máy tôi": repo thật (không shim) đã xanh 87/87 ×3.
- Đo lại: 6 suite gộp **87/87 ×3** trên `/tmp/rev-r6` (không shim). Trước fix: 82/3, 83/2, 85/0.

→ Không cần `waitFor(...,{timeout})` từng case; file-scope đúng mức, đúng tiền lệ.

---

## (c) Assert âm `grounded-bubble` đếm chênh lệch — ĐỦ ✔

`tests/ai/AIChatDrawerGroundedWiring.test.tsx:533-548`:
```ts
await screen.findByTestId('grounded-bubble');           // chờ card seed SEED_ONLY hiện
const groundedBubblesBefore = screen.queryAllByTestId('grounded-bubble').length;
submitMessage(...); await waitFor(run called 1);
expect(screen.queryAllByTestId('grounded-bubble')).toHaveLength(groundedBubblesBefore);
```
Đếm chênh lệch là **đúng** ở đây: fixture seed sẵn 1 card SEED_ONLY nên assert tuyệt đối `toBeNull` sẽ sai. Đồng thời vẫn khoá được hồi quy "typed send vẽ thêm grounded card": nếu lượt gõ tay sinh thêm bubble, count tăng ⇒ fail. Không cần assert cứng.

---

## (d) Rà toàn diff `6fc95b55..5eea0fa5` — không nới assert nào khác ✔

| File | Thay đổi | Đánh giá |
|---|---|---|
| `AiChatWidget.tsx` | `flex:'1 1 auto'`→`'1 1 0px'`; tag row `flexShrink:0`→`1`, `minWidth:0`, `marginLeft:'auto'` | CSS-only, đúng R4-L4; comment nêu số đo 768 (146.25 > 133) |
| `tests/ai/AIChatDrawerGroundedWiring.test.tsx` | +2 case chip, +`configure`, +assert âm | chỉ thêm, không sửa assert cũ |
| docs | notes | — |

Không có `skip`/`only`/`todo` mới; không case nào bị xoá; không assert nào bị đổi kỳ vọng.

---

## Số test — đối chiếu

Coordinator đếm **92**. Đo trên `/tmp/rev-r6` (clean export `5eea0fa5`):

| Suite | Tests |
|---|---|
| `AIChatDrawer.test.tsx` | 30 |
| `AIChatDrawerGroundedWiring.test.tsx` | **17** (15 + 2 chip) |
| `AIChatDrawerRetry.test.tsx` | 6 |
| `ActiveAiTurnIndicator.test.tsx` | 14 |
| `AiChatWidget.test.tsx` | 19 |
| `aiOfficeGameFlowV3.test.ts` | 6 |
| **Tổng** | **92** ✔ khớp |

Lưu ý: bộ 6 file trong harness automation-tester **không** gồm `AIChatDrawer.test.tsx` mà gồm `ChatMessageBubble.test.tsx` + `AIChatDrawerNotification.test.ts` (tổng 87 = 14+6+19+27+4+17). Nếu JSON reporter báo **87** thì đúng harness của họ; báo **92** là bộ coordinator đếm. Hai con số khác nhau vì khác danh sách file, không phải mất test.

Regression trên `/tmp/rev-r6`: `AIChatDrawerIsolation` 17/17, `GroundedAnswerCard` 37/37 → 54/54 (cùng 111-set: + `AIChatDrawer` 30 + `ChatMessageBubble` 27 = 111/111, đo ở round 4; round này Isolation+Card xác nhận lại 54/54).

---

## LOW-1 — Refinement test không bắt được auto-send trong vài tick

`AIChatDrawerGroundedWiring.test.tsx` case refinement: `expect(run).not.toHaveBeenCalled()` chạy ngay sau khi composer nhận label. Nếu ai sửa `onRefinementSelect` thành vừa điền vừa gửi, lời hứa `handleSendTurn` chưa kịp chạy trước assert ⇒ **case vẫn pass** (đo: PASS), và chỉ fail khi chèn `await setTimeout(0)` (đo: FAIL đúng).

Không phải lỗi hiện tại (code không gửi), nhưng assert âm nên chờ ổn định. Sửa 1 dòng:
```ts
await new Promise((r) => setTimeout(r, 0));
expect(run).not.toHaveBeenCalled();
```
Hoặc `await waitFor(() => expect(screen.getByLabelText(...).value).toBe(label))` rồi mới assert. Không chặn merge.

---

## Chốt

- BLOCKER R4 (2 case chip): **ĐÓNG**, chứng minh bằng mutation (4 đột biến fail/1 phát hiện hạn chế).
- MEDIUM R4 (flaky gộp): **ĐÓNG**, 87/87 ×3, vị trí `configure` đúng, không che bug.
- LOW R4 (assert âm): **ĐÓNG**, đếm chênh lệch đúng ngữ cảnh.
- LOW mới LOW-1: refinement test thiếu một tick flush — test-only, không chặn.
- **REVIEW ROUND 5: 1 finding (LOW).**
