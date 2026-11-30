# Verdict — case bị xoá trong `AIChatDrawerGroundedWiring.test.tsx` (HEAD `5bc4abdd`)

Câu hỏi coordinator: grounded submit routing / clarify_intent / ScopeChipsBar từ turn / grounded localFallback row — bỏ có chủ ý hay regression?

**Kết luận ngắn: CẢ 4 ĐỀU LÀ "BỎ CÓ CHỦ Ý" — và không phải do wave unified-engine (Task 1) làm, mà bởi quick `261126-diw` ngày 2026-11-26, tức 4 ngày TRƯỚC khi wave bắt đầu (2026-11-30).** Không có regression mới. Nhưng có **dead-code surface** cần quyết định dọn/khôi phục ở một wave riêng — không phải việc của Task 1/2.

## Nguồn chứng minh chính

| Bằng chứng | Chi tiết |
|---|---|
| Commit bỏ nhánh | `38fcd9ed` "feat(261126-diw): remove self-approve and always use analysis tool set in chat", 2026-11-26, đã là ancestor của HEAD (`git merge-base --is-ancestor` → yes) |
| Diff | `git show 38fcd9ed -- src/components/ai/AIChatDrawer.tsx` xoá toàn bộ khối `createDefaultGroundedTurnDeps`/`runGroundedTurn`/`clarify_intent`/`clarify_entity`/`server_empty`/`patchGroundedLoading` khỏi `handleSendTurn` |
| Ghi chú tác giả quick đó | `.planning/quick/261126-diw-…/261126-diw-SUMMARY.md` §Implementation 2: "Deleted obsolete tests for removed grounded/clarification/intent-router and MCP-list paths; kept a test proving `runGroundedTurn` is never called and the analysis payload is sent" |
| Code hiện tại | `grep executeGroundedTurn src` → **0 call site** ngoài định nghĩa `src/services/ai/groundedTurnDeps.ts:122`; `runGroundedTurn` chỉ còn Telegram worker (`telegramHeadlessWorker.ts:50,583`) |
| `clarifyByTab` | writer duy nhất là `setTransientClarifyMessage(tabId, null)` (`AIChatDrawer.tsx:1145,1507,2583`) — không còn ai ghi giá trị khác null |
| `routedScopeByTab` | writer duy nhất `setRoutedScopeByTab({})` (`AIChatDrawer.tsx:2215`, nút "Xoá sạch tất cả") — không còn ai ghi scope thật |
| Cơ chế thay thế | Knowledge retrieval giờ là **tool trong orchestrator loop**: `retrieve_knowledge` (`aiTools.ts:1798` def, `:5011` dispatch), `search_knowledge_base`, `get_document_details`; server-empty notice đi qua tool-event path (`AIChatDrawer.tsx:763-779`) |

## Danh sách case → verdict

| Case bị xoá | Verdict | Hành vi hiện tại / thay thế | Nguồn |
|---|---|---|---|
| `1. grounded submit routing` (`runGroundedTurn` được gọi khi gửi) | **BỎ CÓ CHỦ Ý** (pre-existing, không do wave) | Chat luôn đi `registry.submit → runAiOrchestratorLoop`; retrieval qua tool `retrieve_knowledge` | `38fcd9ed`; `AIChatDrawer.tsx:1496+`; `aiTools.ts:1798,5011` |
| `6. Intent clarification` (`clarify_intent` → `IntentRoutingPrompt` trong drawer) | **BỎ CÓ CHỦ Ý** (cùng commit) | Model hỏi lại bằng lời trong câu trả lời thường; không còn clarify có cấu trúc. Component `IntentRoutingPrompt` vẫn test riêng ở `GroundedAnswerCard.test.tsx #23` | `38fcd9ed`; `clarifyByTab` chỉ ghi `null` |
| `15. ScopeChipsBar sau routing` | **BỎ CÓ CHỦ Ý** (cùng commit) | `routedScopeByTab` chỉ ghi `{}` ⇒ block render `AIChatDrawer.tsx:2462-2470` **không bao giờ hiện**. Component test riêng `#24` | `38fcd9ed`; `setRoutedScopeByTab({})` |
| `16. Pure query_knowledge với live MCP citations` | **BỎ CÓ CHỦ Ý** | Nhánh submit grounded mất ⇒ render path của cùng dữ liệu phủ ở case 14 + component test | `38fcd9ed` |
| `grounded server_empty + localFallback row` | **BỎ CÓ CHỦ Ý** | Banner render path `LOCAL_FALLBACK_SYNTHESIS` còn sống (test mới case `LOCAL_FALLBACK_SYNTHESIS …`); server-empty notice sống qua tool-event path | `38fcd9ed`; `AIChatDrawer.tsx:763-779` |
| `3b. scope change discards a resolving pipeline` | **BỎ CÓ CHỦ Ý** | Không còn pipeline; scope change = `releaseView`, turn chạy tiếp — đúng requirement 8 + DESIGN Task 1 §C | `38fcd9ed`; Task 1 §C |

## Cần nói thêm (không phải regression, nhưng là dead surface)

1. **Không production path nào còn tạo row `grounding:`**. `chatMessages.update(..., { grounding })` ở `AIChatDrawer.tsx:2042` chỉ sửa row **đã có** grounding; mà không còn ai tạo row có grounding (Telegram chạy `runGroundedTurn` nhưng `saveMessage` của nó không truyền `grounding` — `telegramChatTurn.ts:240-250`). ⇒ Toàn bộ render path `GroundedAnswerCard`/`EvidenceOnlyCard`/`SeedEntityCard`/citation chip hiện chỉ chạm được dữ liệu cũ (legacy rows). Test render path vẫn hợp lệ như test component, nhưng "wiring" end-to-end của grounded trong drawer đã không còn.
2. **Dead code cần một quyết định sản phẩm riêng** (không thuộc Task 1/2):
   - `executeGroundedTurn` (`groundedTurnDeps.ts:122`) — 0 caller;
   - `setGroundedTurnTestHooks.runGroundedTurn/executeGroundedTurn` — drawer test vẫn set nhưng drawer không gọi ⇒ hook no-op;
   - `routedScopeByTab` + block `ScopeChipsBar` ở drawer;
   - `clarifyByTab` + `IntentRoutingPrompt` nhánh drawer.
   Hai lựa chọn: (a) **dọn** toàn bộ (xác nhận grounded trong drawer đã bị thay bằng tool retrieval — khớp GOAL: 10 capability không có "grounded answer" riêng, chỉ "tools"), hoặc (b) **khôi phục** grounded submit như feature riêng. Cần sếp chốt; đề xuất (a) vì `261126-diw` đã chốt hướng analysis-mode + tool retrieval có chủ đích.
3. **Task 2 DESIGN không bị ảnh hưởng**: adapter chỉ dựng ordinary turn; bảng "nhánh ở lại shell" (§1) liệt kê grounded/evidence-only là nhánh shell — nay nhánh đó **không còn** ⇒ Task 2 bỏ dòng đó khỏi adapter, và `updateChatMessageGrounding` (§5.1) chỉ còn phục vụ legacy row synthesis, vẫn phải gate DLP (không hại). Nếu sếp chọn (a) dọn, Task 2 có thể bỏ luôn `updateChatMessageGrounding` khỏi phạm vi — chờ chốt.
