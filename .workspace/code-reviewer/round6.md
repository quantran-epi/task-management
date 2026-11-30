# REVIEW — Round 6 (`89400fd4`)

Ngày: 2026-12-01 · Reviewer: code-reviewer (không sửa code)
Phạm vi: `5eea0fa5..89400fd4` — `d6569db5` (bounded 1.5s window cho case refinement), `89400fd4` (live region sr-only).

## Verdict

**REVIEW ROUND 6: 1 finding** — 0 BLOCKER / 0 HIGH / 0 MEDIUM / **1 LOW**.

BLOCKER/MEDIUM/LOW của round 4–5 đều đóng. LOW mới là **chi phí + độ bền của cửa sổ 1.5s** (không chặn merge, đã có `ponytail:` ghi trần).

## Cách verify

`git archive 89400fd4` → `/tmp/rev-r7` + symlink `node_modules`, config chỉ `fs.allow` (không shim). Mutation được áp rồi `diff` khôi phục (đã xác nhận `restored`).

---

## (a) Cửa sổ 1.5s — đúng hướng, đủ hôm nay ✔

- Đo trên mutation thật (`onRefinementSelect` gọi thêm `handleSendTurn`): **FAIL** đúng `expected "runAiOrchestratorLoop" to not be called at all, but actually been called 1 times`. Hoàn nguyên → 17/17.
- Đo thời gian tới lần gọi `run` của mutation: prelude ~70ms theo implement-worker; cửa sổ 1500ms phủ dư ~20×.
- **Đo thực tế cửa sổ khi PASS** (instrument tạm, đã xoá): **1511ms** — tức là ca pass *luôn* tiêu hết trần. Xem (b).
- Có `ponytail:` ghi rõ trần và điều kiện nâng ("raise it if the prelude grows") ⇒ nếu prelude phình quá 1.5s, test yếu đi **có ghi chú**, đúng quy ước dự án. Chấp nhận.
- Lưu ý kèm: nếu prelude vượt trần trong tương lai, mutation sẽ lại pass giả im lặng. Đó là bản chất negative assert + thời gian; đã ghi trần ⇒ đủ cho nay.

## (b) Cost khi pass — 1.5s mỗi lần chạy ⚠ (LOW-1)

- Ca refinement ở dạng pass **luôn** chạy hết 1511ms vòng poll (đo). Trước commit (`5eea0fa5`) ca này gần như tức thời.
- Ảnh hưởng: GroundedWiring tăng ~1.5s/lần; 6 suite gộp vẫn **87/87** (đo `/tmp/rev-r7`), thời gian file 13.1s.
- Không phải lỗi — nhưng trả 1.5s cho một assert âm mỗi run là đắt khi chạy gộp 3 lần (mất ~4.5s). Ghi nhận, không chặn.

## (c) Cách rẻ hơn — có, đề xuất ở LOW (không chặn)

Ba hướng rẻ hơn mà **không** yếu đi:
1. `await waitFor(() => expect(run).not.toHaveBeenCalled(), { timeout: 1500, interval: 10 })` — Testing Library dừng ngay khi condition thoả... thực tế `waitFor` với `not.toHaveBeenCalled()` cũng **thoả ngay lập tức** (condition true từ đầu) nên không chờ — tệ hơn. Không dùng.
2. Inject seam: `loopSpy` ghi thời điểm gọi; sau khi composer nhận label, `await new Promise(r => setTimeout(r, 0))` **rồi** assert `run` không được gọi *và* đợi prelude đã chạy bằng cách chờ một sự kiện prelude (vd `getNineRouterConfig` spy được gọi ≥1 lần) — nếu `onRefinementSelect` chỉ điền input, prelude **không bao giờ** chạy ⇒ chờ một promise sẽ treo; phải dùng race với timeout ⇒ quay lại vấn đề cũ.
3. **Rẻ nhất**: kiểm bằng seam ở tầng component — `ChatMessageBubble` test đã có `onRefinementSelect` được gọi với label; chỉ cần thêm 1 assert ở drawer rằng `onRefinementSelect` **không** gọi `handleSendTurn` bằng spy `handleSendTurn` (không phải `run`), tức quan sát trực tiếp hàm thay vì chờ chuỗi async. Đây là "observe the boundary closest to the mutation" — chính xác và tức thời.
   - Không bắt buộc vì `handleSendTurn` là closure nội bộ, không export; muốn spy phải refactor. Vì vậy giữ cửa sổ 1.5s là **đánh đổi hợp lý** hiện tại.

→ Không có cách nào vừa rẻ vừa không refactor. Chấp nhận; ghi LOW.

## Live region sr-only (`89400fd4`) ✔

- Style khớp **đúng** `src/components/common/AriaLiveRegion.tsx` (position/width/height/padding/margin/clip/whiteSpace/border) — tái dùng geometry chuẩn của dự án, không tự chế.
- `role="status"` + `aria-live="polite"` + `data-testid` giữ nguyên ⇒ test hiện có (`AiChatWidget.test.tsx:351,378`, `AIChatDrawerIsolation.test.tsx:606`) vẫn pass: 19/19 + 17/17.
- Không test nào assert *visibility* của live region (grep: chỉ assert `textContent`/`getAllByRole('status')`), nên đổi style không làm test xanh giả; uiux-reviewer đã đo computed-style 0px chiếm dòng.

## Diff range `5eea0fa5..89400fd4` — không nới ✔

3 file: docs +14, `AiChatWidget.tsx` +15/−3 (CSS-only), test +12 (chỉ thêm vòng poll + comment). **0** `skip/only/todo` mới; **0** dòng `expect(` bị xoá/đổi trong test file.

## Số test

- 6 suite gộp trên `/tmp/rev-r7`: **87/87** (14+6+19+27+4+17). Bộ coordinator đếm 92 = 30 (`AIChatDrawer`) + 17 + 6 + 14 + 19 + 6 — khác danh sách file harness automation-tester, không mất test.
- `AIChatDrawerGroundedWiring` một mình: 17/17, 13.13s.

## Chốt

**REVIEW ROUND 6: 1 finding (LOW-1: cửa sổ poll tiêu 1.5s mỗi run pass; không có cách rẻ hơn nếu không refactor seam — chấp nhận, đã có ponytail).** Không chặn merge.
