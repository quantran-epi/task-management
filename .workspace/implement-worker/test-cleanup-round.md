# Đợt dọn test pre-existing — lý do từng thay đổi

Mỗi mục: test cũ sai ở đâu → hành vi đúng theo đâu → đổi thành gì.
Mục đích: code-reviewer soi test-pass-giả.

## 1. `tests/ai/AIChatDrawerRetry.test.tsx`

- `failNext = 2 → 1` (2 chỗ). Sai: comment cũ nói "orchestrator retries once without tools on a
  stream error", nhưng `chatTurnRuntime.start()` không có auto-retry — nó gọi `deps.runLoop` đúng
  một lần; lượt thử lại chỉ xảy ra khi user bấm "Thử lại". Với `failNext = 2`, lượt đầu fail 1 lần
  rồi thành công ngay trong mock ⇒ test chờ error card không bao giờ tới (đó là flaky/timeout cũ).
- Test mới `surfaces a second transport failure on retry instead of hanging`: `failNext = 2` để
  fail cả lượt đầu lẫn lượt retry, assert không có assistant row giả, không có text thành công,
  composer mở lại, user row đúng 1. Giữ coverage "retry cũng fail".

## 2. `tests/components/ai/AIChatDrawerNotification.test.ts`

- Stub `globalThis.fetch` reject trong `beforeEach`, `vi.unstubAllGlobals()` trong `afterEach`:
  `routeIntent → completeJson` đi ra fetch thật (DNS/TLS ~90s) làm suite flaky. Không case nào
  trong file cần network.
- Assert exact payload thay `objectContaining`: drawer luôn gửi đúng 4 key
  `{title, body, tag, deeplink:'#/dashboard'}` (`notifyIfBlurred`, AIChatDrawer.tsx:1370-1377).
  `objectContaining` che mất key thừa/thiếu; pin exact mới giữ nghĩa.
- 2 fail trước đó là do network + field `deeplink` mới (`9adabcf0`), không phải logic sai.

## 3. `src/components/ai/__tests__/aiOfficeGameFlowV3.test.ts`

- Source-assert cũ tìm chuỗi phẳng `assignmentId: correlation.assignmentId` (không còn tồn tại).
  Code thật (`teamRunCoordinator.ts:3360-3363`, dual-write từ `a2d3bca94`) là ternary
  `...(correlation?.assignmentId ? { assignmentId, logAssignmentId } : {})`. Assert cũ vừa
  không khớp vừa mất guard conditional. Đổi sang pin nguyên khối ternary (giữ cả 3 dòng), nên nếu
  ai bỏ ternary ghi vô điều kiện thì fail.

## 4. `tests/ai/AIChatDrawerIsolation.test.tsx`

- "keeps a composer draft per tab across tab switches": assert draft ngay sau `openTab(CHAT_TWO)`;
  tab switch là async (durable tab + runtime seed) nên flaky. Bọc `waitFor` cho assert draft —
  không đổi nghĩa.

## 5. `tests/ai/AIChatDrawerGroundedWiring.test.tsx` (27 fail)

Root cause: commit `38fcd9ed` (plan 261126-diw) **xoá hẳn nhánh grounded khỏi đường submit** của
drawer — `runGroundedTurn`/`executeGroundedTurn` không còn call site trong `src` (chỉ Telegram
worker dùng `runGroundedTurn`), `setRoutedScopeByTab` chỉ còn được gọi với `{}`,
`setTransientClarifyMessage` chỉ còn `null`. Chat luôn đi `registry.submit → orchestrator loop`.
27 case cũ đều assert hook `setGroundedTurnTestHooks({runGroundedTurn})` được gọi ⇒ test đúng ý
định cũ, code chủ ý bỏ.

Behaviour còn sống (và được test lại trong file mới):
- Render path của grounding đã persist: `GroundedAnswerCard`, `EvidenceOnlyCard`,
  `ScopeChipsBar`? (xem dưới), `SeedEntityCard`, citation chip → QuickPreview.
- `synthesizeFromStoredEvidence` qua nút "Tạo câu trả lời từ bằng chứng" (hook còn dùng thật).
- `onFindRelated` → `handleSendTurn` fixed copy (còn dùng thật).
- Tool-event `retrieve_knowledge` = `NO_PUBLISHED_SETS` → system row với
  `KNOWLEDGE_SERVER_EMPTY_NOTICE` (AIChatDrawer.tsx:763-779, còn sống).
- Conventions global đi vào system prompt lượt thường (còn sống).

Case bị xoá vì hành vi không còn tồn tại trong code (báo coordinator, không phải skip):
- `6. Intent clarification`: `clarify_intent` của grounded pipeline; `clarifyByTab` không còn
  writer nào ngoài `null` ⇒ drawer không bao giờ hỏi lại ý định. Component
  `IntentRoutingPrompt` vẫn được test riêng (`GroundedAnswerCard.test.tsx` #23).
- `15. ScopeChipsBar renders after routing`: `routedScopeByTab` không còn writer ⇒ bar không bao
  giờ hiện ở drawer. Component test riêng: `GroundedAnswerCard.test.tsx` #24. (Dead state này nên
  được dọn khỏi drawer ở wave sau — ngoài phạm vi file test.)
- `16. Pure query_knowledge with live MCP citations`: nhánh grounded submit đã bỏ; render path
  của cùng dữ liệu phủ bởi case 14 + `GroundedAnswerCard.test.tsx`.
- `grounded server_empty with localFallback…`: fallback row do nhánh đã bỏ ghi; thay bằng render
  path `LOCAL_FALLBACK_SYNTHESIS` (banner "local" đúng authority local).
- `3b. scope change discards a resolving pipeline`: pipeline không còn; scope change giờ chỉ
  `releaseView` (conversation chạy tiếp — DESIGN §C "Drawer unmount không huỷ", requirement 8).
  Thay bằng test: scope change không abort lượt đang chạy.

## 6. `tests/ai/ActiveAiTurnIndicator.test.tsx` — budget preview

`BudgetTopUpModal` render `Ngân sách mới: ${(budget + added).toLocaleString()} token`, cùng
`toLocaleString` như các dòng "Đã dùng"/"Ngân sách hiện tại" ngay trên. Test cũ assert
`12000` (không dấu phẩy) ⇒ sai, không phải code sai. Đổi thành `12,000` (giữ format tiền tệ
nhất quán trong modal).

## 7. Rewrite `GroundedWiring` — file mới

File mới `AIChatDrawerGroundedWiring.test.tsx` (14 case) thay 29 case cũ. Chi tiết case cũ ↔
mới ở mục 5. Không case nào dùng `.skip`/`.todo`; phần lớn là render path của grounding đã
persist (chạy được độc lập với pipeline submit đã bị xoá), cộng 3 case ownership (close/unmount/
scope-change không abort; Stop không tạo assistant row, không vẽ error card).

Case "Stop" lấy từ case cũ `a turn stopped mid-grounding…` nhưng khẳng định đúng hành vi còn
sống: Stop khi loop treo ⇒ `aborted`, không `inline-api-error-card`, không assistant row.

## Ghi chú: case bị xoá cần coordinator xác nhận

Các case dưới đây assert hành vi **không còn tồn tại trong code** (không phải test yếu đi để pass):

- grounded submit routing (`runGroundedTurn` được gọi khi gửi) — bị bỏ bởi `38fcd9ed`.
- `clarify_intent` (IntentRoutingPrompt hiện trong drawer sau khi gửi) — `clarifyByTab` không
  còn writer. Component vẫn test riêng `GroundedAnswerCard.test.tsx` #23.
- `ScopeChipsBar` "Đang tra cứu:" sau routing — `routedScopeByTab` không còn writer (dead state
  trong drawer, nên dọn ở wave sau, ngoài phạm vi test). Component test riêng #24.
- server_empty grounded + localFallback row (nhánh submit đã bỏ) — thay bằng render path
  `LOCAL_FALLBACK_SYNTHESIS`.
- scope change discards a resolving pipeline — không còn pipeline; thay bằng
  "scope change không abort lượt" (đúng requirement 8 / DESIGN §C).

## 8. BUG THẬT phát hiện khi dọn: `onFreshLookup` không tới card

`AIChatDrawer` dựng `groundedCallbacks.onFreshLookup` (gọi `handleSendTurn(lastSubmittedText)`),
`GroundedAnswerCardCallbacks` khai báo `onFreshLookup`, `GroundedAnswerCard` vẽ nút "Tra cứu lại"
khi có `onFreshLookup` — nhưng `ChatMessageBubble` **không truyền** prop này xuống card. Nút không
bao giờ render ⇒ người dùng mất chức năng tra cứu lại sau một câu trả lời không đạt.

Sửa: `src/components/ai/ChatMessageBubble.tsx` thêm `onFreshLookup={() => groundedCallbacks?.onFreshLookup?.()}`.
Test pin: `"Tra cứu lại" re-sends the last prompt as a fresh turn` (seed card `NO_EVIDENCE` +
một lượt thật để có `lastSubmittedText`, click ⇒ loop dispatch lần 2 với đúng prompt cũ).

## 9. `tests/ai/ChatMessageBubble.test.tsx` — export signature stale (pre-existing)

`261128-ral` (`f4ddb354`) mở rộng `exportContentAsFile(content, filename, format, autoDownload,
images?, db?)`; `handleDownloadGeneratedFile` truyền đủ 6 tham số. Test cũ pin 4 ⇒ luôn fail
(không liên quan thay đổi của wave này — chứng minh bằng cách chạy trên `abac68b4`, vẫn fail 1).
Sửa: pin đủ 6 vị trí, `images` là `undefined` khi file không có ảnh, `db` là `expect.anything()`.

## 10. BLOCKER mở lại: 2 case chip bị xoá nhầm (code reviewer đúng)

`render path of a persisted grounding` có thêm lại:

- `NEEDS_CLARIFICATION candidate chip re-sends the resolved URN through the send path` —
  `ChatMessageBubble:760-766` dựng `CandidateChipList` khi outcome `NEEDS_CLARIFICATION`,
  click ⇒ `onCandidateSelect` ⇒ `AIChatDrawer:2110-2114` ⇒ `handleSendTurn`. Case mới pin việc
  chip chạy thêm một lượt qua loop và nội dung gửi KHÔNG phải nhãn hiển thị.
  ⚠️ Ghi nhận (không sửa trong wave test-only): id gửi đi là `sectionAnchor` ('Section 1'), không
  phải URN tài liệu — thứ tự ưu tiên ở `ChatMessageBubble:755-758`
  (`sectionAnchor || citedExcerpt || urn:...`). Đây là chất lượng dữ liệu gửi lên model, cần
  architect chốt riêng.
- `NO_EVIDENCE refinement chip fills the composer and never auto-sends` —
  `ChatMessageBubble:771-783` ⇒ `onRefinementSelect` ⇒ `AIChatDrawer:2115-2119` ⇒
  `setExternalInputValue`; assert composer nhận label và loop KHÔNG chạy.

## 11. MEDIUM: timeout khi chạy 6 suite gộp

`findBy*` của file này dùng mặc định 1s của Testing Library; chạy gộp 6 suite trên một worker
kéo lần paint đầu quá 1s ⇒ fail chỉ trong run gộp (`:402,444,519` cũ). Sửa: `configure({
asyncUtilTimeout: 5000 })` **trong file test này** (không đụng `tests/setup.ts`, không đổi mặc
định của suite khác). Đã chứng minh bằng run gộp.

## 12. LOW: khôi phục assert âm `grounded-bubble`

Case "a manually typed message still reaches the loop verbatim" thêm kiểm tra số `grounded-bubble`
không tăng sau lượt gõ tay (đếm trước/sau vì card SEED_ONLY đã seed sẵn trên màn hình).

## 13. `AIChatDrawerNotification.test.ts` — flaky quan sát 1 lần

Một vòng chạy lẻ báo 1 failed / 3 passed trong suite này; **không tái lập**: 5 lần chạy liên tiếp sau đó
4/4 xanh, và mọi run gộp (6 suite + 7 suite) đều xanh. Không có log của lần fail. Ghi nhận để reviewer
biết — **không** tính là fail của wave, không sửa gì thêm. Đã stub `fetch` reject trong `beforeEach`
nên nguyên nhân network đã bị loại; nếu tái xuất hiện cần log `--reporter=verbose` của lần đó.

## 14. R5-LOW-1: negative assert refinement chip không quan sát được

Reviewer đúng: `expect(run).not.toHaveBeenCalled()` chạy ngay sau khi composer nhận label, nên một
mutation "vừa điền vừa gửi" vẫn PASS. Nhưng cách sửa reviewer đề (`setTimeout 0`) **không đủ**: tôi đo
bằng mutation thật (`onRefinementSelect` gọi thêm `handleSendTurn`) — send tới `runAiOrchestratorLoop`
sau **~70ms** (prelude: thread read → config → compaction → intent route → tools), nên 1 macrotask vẫn
pass giả. Sửa: cửa sổ bounded 1.5s (`while (Date.now() < deadline && calls === 0) await 10ms`) — vẫn là
negative assert nhưng đủ dài để mutation bị bắt.

Chứng minh:
- mutation `handleSendTurn` trong `onRefinementSelect` ⇒ **FAIL** (`expected "runAiOrchestratorLoop" to
  not be called at all, but actually been called 1 times`).
- hoàn nguyên ⇒ **17/17 PASS**.
