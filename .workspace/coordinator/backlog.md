# Backlog — phát hiện trong đêm 2026-11-30

## 1. Dọn dead grounded surface (quick task riêng, sau Task 2)

Nguồn: verdict `.workspace/solution-architect/grounded-case-verdict.md` + verify độc lập của coordinator.

Dead surface (không có production path tạo row `grounding:` mới):
- `executeGroundedTurn` (src/services/ai/groundedTurnDeps.ts:122) — 0 call site.
- `setGroundedTurnTestHooks.runGroundedTurn` — no-op.
- `routedScopeByTab` (AIChatDrawer.tsx:405) — chỉ còn reset `{}`.
- nhánh `clarifyByTab` trong drawer — chỉ ghi `null`.

SỐNG (KHÔNG xoá — reviewer bắt lỗi backlog v1): `GroundedAnswerCard`, `EvidenceOnlyCard`, `SeedEntityCard` render path vẫn active (`ChatMessageBubble.tsx:31,36,824,839`; `groundedCallbacks` wired `AIChatDrawer.tsx:2104,2581`; "Tạo câu trả lời từ bằng chứng" `synthesize→chatMessages.update:2042`). Chỉ chạm row legacy có `grounding` + luồng synthesize evidence — xoá sẽ gãy.

Quyết định: KHÔNG khôi phục grounded submit; KHÔNG xoá trong wave Task 1/2. Tạo quick task "dọn dead grounded surface" sau khi Task 2 land.

Lưu ý: legacy rows + backup cũ vẫn có `grounding` ⇒ DLP gate cho trường `grounding` PHẢI giữ (Task 2 Task D).

## 2. 2 test schema stale pre-existing

- `tests/db/schemaV27Migration.test.ts:76` pin 30, `schemaV31Migration.test.ts:27` pin 31, thực tế `LATEST_SCHEMA_VERSION=32` (src/db/schema.ts:227).
- Không do wave. Tách quick dọn riêng; không nhồi vào Task 2 (architect đã đồng ý).

## 3. Token `--danger` light contrast 4.42:1

`#d1484f` trên nền trắng = 4.42:1 (thiếu 0.08 cho chữ 11px/700). Token toàn app, ngoài wave. Ghi nhận, sửa khi rảnh.

## 4. Test config shim `/tmp/vitest-shim`

Workaround ngoài repo cho `form.tsx` foreign WIP. Không đưa vào repo. Khi session learn-and-earn xong `form.tsx` thì bỏ.

## 5. Candidate chip gửi `sectionAnchor` thay vì document URN

`ChatMessageBubble.tsx:754-758` — `urn: c.sectionAnchor || c.citedExcerpt || \`urn:plannermate:docs:doc:${c.documentId}\``. Với citation persist thật luôn có `sectionAnchor` ⇒ chip gửi `'Section 1'` cho model thay vì `documentId`. Test `AIChatDrawerGroundedWiring` pin đúng wiring hiện tại + assert âm (không gửi nhãn hiển thị). Đây là chất lượng payload, không phải regression wave. Cần solution-architect chốt thứ tự ưu tiên (`documentId` trước `sectionAnchor`?) rồi mới sửa.

## 6. `AIChatDrawerNotification` flaky nhẹ

Quan sát 1 lần 3/4 trong một run lẻ, sau đó 5/5 xanh liên tiếp và xanh trong run gộp. Không tái lập được. Ghi nhận; nếu automation-tester bắt được log thì điều tra tiếp.
