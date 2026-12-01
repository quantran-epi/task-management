# solution-architect-reviewer — INDEX

Cập nhật: 2026-11-30 · Branch `pre-v1.6-baseline` · Coordinator: `task-management-67`

## Mục tiêu hiện tại

Rà thiết kế AI engine. Không sửa code, không sửa DESIGN — chỉ báo findings.

## Task 1 — (đang dọn test, chưa accepted)

Round 1: 3 HIGH / 4 MEDIUM / 4 LOW → Round 2: 2 HIGH / 3 MEDIUM / 2 LOW → Round 3: 1 HIGH / 2 MEDIUM / 2 LOW → Round 4 (Rev 7): 0 HIGH / 1 MEDIUM hẹp / 3 LOW → khuyến nghị approve.

## Task 2 — DESIGN review

Full: `.planning/quick/261201-t2a-…/DESIGN-REVIEW-TASK2.md`, response: `…/DESIGN-REVIEW-RESPONSE.md`.

### Vòng 1 (Rev 1): 3 BLOCKER / 4 HIGH / 4 MEDIUM / 3 LOW
B1 DLP bypass (grounding/generatedFiles), B2 backup không bump, B3 clear/cascade entityId; H1 user row khác shell, H2 regex hẹp, H3 compaction race, H4 adapter byte-identical; M1 roster intercept, M2 gameKey loading, M3 history tools, M4 clear khi running.

### Vòng 2 (Rev 2): 1 BLOCKER / 2 HIGH / 3 MEDIUM / 3 LOW
Xác nhận vòng 1 đóng THẬT (B2 lõi đúng, B3 hướng đúng + verify không helper khác, H1/H2/H3, M/L). Claim coordinator `teamRunCoordinator:1451,1944` metadata-only **xác nhận đúng** (đọc code). 2 test schema pre-existing **xác nhận** (chạy: 2 failed, pin 30/31 vs latest 32).

Finding mới:
- **R2-BLOCKER-1** §1: `buildTurn` bước 0–6 (compaction/history) chạy NGOÀI slot nếu đọc literal ⇒ tái xuất race Task 1 A2b (prelude chồng). Chốt: DB read/mutate phải ở TRONG `prepare(slot)`.
- **R2-HIGH-1** §1/§2: golden "byte-identical" không khả thi — prompt nhúng `now.format('HH:mm')/dddd/todayStr` + graphiti/conventions segments (DB) không có trong `DrawerHostContext` ⇒ flaky. Inject clock/date + segments.
- **R2-HIGH-2** §0.3: "mọi row chatMessages qua một cửa chatRepo" SAI — `teamTranscriptRepo.ts:168,234,291,418,445` ghi thẳng content; structure test allowlist chỉ kể coordinator :1451,1944 ⇒ pass giả. Scope lại + allowlist tường minh teamTranscriptRepo (Task 3).
- **R2-MEDIUM-1**: `getThreadById` không tồn tại (chỉ `getThreadByScope`).
- **R2-MEDIUM-2**: bump 15→16 fail `validateBackup.test.ts:153,202` (pin 15) — không trong §5.4 list.
- **R2-MEDIUM-3**: `clearGameChatThread` làm fail `aiOfficeGameFlowV3.test.ts:95`.
- **R2-LOW-1**: schema pin — `LATEST_SCHEMA_VERSION` đổi tautology; nên pin literal 33, dọn kèm không deliverable.
- **R2-LOW-2**: `extraToolHandlers` trùng tên che tool thật — assert allowlist.
- **R2-LOW-3**: conn-string mask cần hint CONN_STRING giữ scheme/host, test.

### Vòng 3 (Rev 3): 1 HIGH / 5 MEDIUM / 3 LOW
Xác nhận R2-B1 (prelude trong slot — cơ chế đúng: `TurnSlot` chỉ `isCancelled`, pump serialize), R2-H1 hướng đúng, R2-H2 gần đúng, R2-M1 P1 `get(threadId)` đúng. Finding mới:
- **R3-HIGH-1** `gameChatKey(threadId)` per-thread + `gameTurnHolder` đơn ⇒ 2 lượt game khác team chạy SONG SONG (registry serialize theo key) đè holder ⇒ `office_roster` đọc roster sai team. Do refactor GAME_CHAT_KEY→per-thread sinh ra. Fix: holder `Map<key,ctx>` hoặc abort lượt cũ khi đổi team.
- **R3-MEDIUM-1** WRITE_ALLOWLIST thiếu `teamRunCoordinator:1944` (trong `buildRuntimeDeps`, không phải `finalizeAttempt`) ⇒ writer thứ 9 không khớp entry.
- **R3-MEDIUM-2** `TurnSlot` không lộ AbortSignal; game không có host controller ⇒ Stop giữa P3 compaction/P6 discovery không huỷ fetch.
- **R3-MEDIUM-3** DoD grep `clearGameTeamTranscript src/components → rỗng` tự mâu thuẫn (helper giữ ở `aiOfficeGameFlow.ts`).
- **R3-MEDIUM-4** Xoá thread giữa P1/P7 (deleteTeam không gate phase) ⇒ row mồ côi; M4 chỉ gate Clear.
- **R3-MEDIUM-5** DoD grep `chatMessages.(add|update)` quét cả `__tests__` ⇒ trúng `aiOfficeGameFlowClear.test.ts:28,29` ⇒ fail.
- **R3-LOW-1..3** golden game thiếu; P1 không assert scopeType/scopeKey; `aiOfficeGameFlowV3.test.ts:95` phải bỏ cả import.

### Vòng 4 (Rev 4, 564 dòng): 1 HIGH / 2 MEDIUM / 4 LOW — CHƯA approve
Scoped verify 9 fix vòng 3: R3-HIGH-1 (Map gameTurnContexts, deps closure giữ key) ĐÚNG; M-1 (allowlist 9 writer) ĐÚNG grep; M-3/M-4/M-5 ĐÚNG; L-1/L-3 ĐÚNG; 3 điều chỉnh coordinator: (c) giữ updateChatMessageGrounding ĐÚNG.
- **R4-HIGH-1** L-2 assert scope P1 mâu thuẫn chính cơ chế per-tab thread (`thread.scopeKey = cr:<id>:chat:<uuid>` ≠ `input.scopeKey = cr:<id>`) ⇒ implement literal chặn MỌI lượt drawer. Fix: chấp nhận `scopeKey.startsWith(input.scopeKey + ':chat:')`.
- **R4-MEDIUM-2a** `TurnSlot.signal` buộc sửa `conversationRuntimeRegistry.ts` (Task 1 đã land, KHÔNG trong Files Task A) + `discover*` không nhận signal (`mcpClient.ts` không trong Files) ⇒ tsc đỏ / P6-abort bất khả thi.
- **R4-MEDIUM-2b** backlog xếp `GroundedAnswerCard`/`EvidenceOnlyCard`/`SeedEntityCard` render path là dead, nhưng ĐANG SỐNG (ChatMessageBubble:824,839 + groundedCallbacks:2581 + synthesize :2042) ⇒ xoá sẽ gãy row legacy + nút synthesize.
- **LOW**: đếm allowlist lẫn (7/9/10/12); guard test mô tả cũ (getThreadByScope); restoreBackup bulkAdd không gate + dán nhãn delete sai; 68 chỗ test saveMessage cần seed thread (spot-check OK).

**Verdict: chưa APPROVE — sửa HIGH-1 (1 dòng) + 2 MEDIUM (Files + backlog) rồi chốt; 4 LOW tài liệu.**

### Vòng 5 (Rev 5, 591 dòng): APPROVE IMPLEMENT — 0 HIGH / 0 MEDIUM / 3 LOW (doc-only)
3 dòng spec vòng 4 đóng thật:
1. R4-HIGH-1 ✔ assert scope P1 đúng cả 2 nhánh (`=== input.scopeKey || startsWith(input.scopeKey+':chat:')`; game `'game:'+teamId`); test `cr:ab` vs `cr:abc` không nhầm prefix; khớp `chatTabRepo.ts:51` + `buildScopeKey chatRepo.ts:42`.
2. R4-MEDIUM-2a ✔ bỏ `TurnSlot.signal`; Files/verify Task A không còn `conversationRuntimeRegistry.ts`/`mcpClient.ts`; P3 dùng `input.signal`, P6 trần "settle ≤10s" + backlog.
3. R4-MEDIUM-2b ✔ DEAD (`executeGroundedTurn` 0 caller, `setGroundedTurnTestHooks`, `routedScopeByTab`/`clarifyByTab`) / KEEP (`GroundedAnswerCard`/`EvidenceOnlyCard`/`SeedEntityCard` render + synthesize) tách đúng; mâu thuẫn (a)/(b)/(c) hết.
LOW cũ: allowlist 14 entry nhất quán (9 writer); guard test `get(threadId)`; restore `restore:true` trusted; 68 test note. ✔
LOW mới (doc): (1) zod enum `backupSchemas.ts:184` phải thêm `'game'` (test round-trip bắt); (2) `ChatScope` type không tồn tại → dùng `ActiveScope`; (3) nguồn `input.signal` game chưa nêu (AbortController không abort).

**Verdict: APPROVE IMPLEMENT (Rev 5)** — 3 LOW doc-only, không chặn.

### Vòng 6 (Rev 6, 614 dòng): amend hướng A — ĐÚNG, còn 4 MEDIUM / 6 LOW (doc)
Lỗ hổng thứ tự gốc (P1 cần thread game mà Task A không có) ĐÃ ĐÓNG: Task A/B/C bỏ hết game khỏi Files+verify+commit; thread `'game'` chỉ sinh ở D; thứ tự nội bộ (a) schema+enum+v16 → (b) createOrGetThread → (c) port buildTurn → (d) persist+DLP kín.
M-1 §4 mục 2 gỡ `compactChatHistory` kẹt ở C nhưng caller duy nhất đã dời D (`AIOfficeGame.tsx:993,2503` + `aiOfficeGameUx.test.ts` 7 refs không nhắc) → chuyển D.
M-2 §5:406 nhãn `gameContexts` "Task A" mâu thuẫn §2 "Task D"; thiếu trong verify D.
M-3 `roster.test` ở A verify nhưng cần game ctx (3 phát biểu đá nhau) → chia A(thuần)/D(game).
M-4 D mục 6 chỉ nhắc 20 pin `GAME_CHAT_KEY`, thiếu 8 call site `prepareGameChatTurn` trong `aiOfficeGameChat.test.ts` (grep `prepareGameChatTurn → rỗng` sẽ fail).
LOW: D Files thiếu `turnAdapter.ts`; verify D thiếu gameContexts/roster/golden/Ux; DoD golden còn "4 tổ hợp"; §2 dẫn "§0.3 ngoại lệ" không tồn tại; B/C thiếu block Verify; commit D không nhắc port.

**Verdict: amend đúng, sửa 4 MEDIUM (chỗ đặt task/label) + 6 LOW → khoá Rev 7.**

### Vòng 7 (Rev 7, 659 dòng): APPROVE IMPLEMENT — 0 HIGH / 0 MEDIUM / 4 LOW (doc)
10/10 amend vòng 6 đóng THẬT: M-1 (`compactChatHistory` ở D + `aiOfficeGameUx.test.ts`), M-2 (`gameContexts`=D, verify D), M-3 (`roster.test` A thuần / `rosterGame.test` D), M-4 (8 call site `prepareGameChatTurn`), L-1 (D Files `turnAdapter.ts`), L-2 (verify D), L-3 (DoD 4+2 golden), L-4 (§2 dẫn §7), L-5 (B/C Verify + commit), L-6 (commit D port).
LOW còn (doc): (1) §5:270 "6 việc" còn "roster.test chạy game thật" (tàn dư M-3); (2) verify D thiếu `turnAdapter.test.ts`; (3) verify A:197 bị `#` nuốt 3 file regression; (4) Task E thiếu Verify block. Amend tại chỗ, không cần Rev 8.

**Verdict: APPROVE IMPLEMENT (Rev 7) — ROUND 7.1: 4/4 LOW đóng, zero findings.**

### Vòng 8 (Rev 8, cơ chế): 3 MEDIUM / 3 LOW — chưa pass
Chốt 4 resolver trong P2' đúng hướng, đóng mâu thuẫn R2-B1; graphiti hết ngoại lệ (đúng). `DrawerHostContext` khớp impl (`turnAdapter.ts:55,57,59,65`).
- **R8-MEDIUM-1** P2' biến `systemInstruction`+`mentionedContexts` thành FATAL (`HOST_CONTEXT_RESOLVE_FAILED`), HEAD chỉ log + thiếu segment (`AIChatDrawer.tsx:1687-1745`; mention catch per-entity `:1756-1766`) ⇒ vỡ parity "byte-identical"; golden seed cố định không bắt. Chọn: giữ parity (catch→''/per-entity) hoặc ghi đè có chủ đích + test.
- **R8-MEDIUM-2** bảng H4 §1 (`:160`,`:161`) còn sai: "graphiti segment … không cần DB" + resolver liệt kê 3 (thiếu graphiti).
- **R8-MEDIUM-3** §9 DoD không có mục resolver/P2' (grep `resolver`=0) ⇒ cần grep invariant (Drawer không còn `getTask/getChangeRequest/getSystem/loadMultiRepoConventions/getGraphitiSkillSegment` ngoài resolver).
- LOW: §11:664 wording cũ; `turnAdapter.guard` thiếu case standalone-skip/throw; mentions merge order không pin golden; skip conventions standalone ghi lý do.

**Verdict: chưa pass — sửa 3 MEDIUM + 3 LOW.**

### Vòng 8b (Rev 8b, 719 dòng): 1 MEDIUM (doc/test gap) / 3 LOW — chưa pass, đều hẹp
M-1 vòng 8 ✔ đóng đúng: fail-fast bỏ, 4 resolver tự catch+log ở shell, adapter gọi thẳng không try/catch; khớp HEAD `:1687-1745` (systemInstruction cả khối), `:1756-1801` (mentioned per-entity), `:1864-1882`, `:1838-1842`. M-2 H4 ✔ (4 resolver, graphiti hết "không cần DB"). M-3 §9 invariant ✔ (3 grep). L-1..L-4 ✔.
- **R8b-MEDIUM-1 (doc/test gap)**: DESIGN §0.7:31 + §12 6c liệt kê systemInstruction thiếu nhánh `buildGlobalContextPrompt` (global non-standalone, HEAD `:1739-1745`). **Impl đã có** (`AIChatDrawer.tsx:261` trong `resolveTurnSystemInstruction`) ⇒ không phải lỗi hành vi; golden 4 tổ hợp (global = standalone ⇒ skip) không phủ ⇒ hồi quy không pin. Fix: 1 câu doc + 1 case golden/test global non-standalone.
- LOW: `turnAdapter.resolvers.test.ts` không có trong verify A; `resolveMentionedContexts: Promise<string[]>` nhưng không nói wrapper `<mentioned_entities>` dựng ở adapter hay shell (chọn 1 nơi); §0.7 cùng gốc M-1.

**Verdict: chưa pass — sửa MEDIUM (1 câu + 1 case) + 3 LOW, đều hẹp.**

### Vòng 8c (Rev 8c, 739 dòng): APPROVE IMPLEMENT — 0 HIGH / 0 MEDIUM / 2 LOW (doc)
R8b-M1 ✔ đóng thật: §0.7:31 + §12 6c ghi đủ 5 nhánh systemInstruction (global ⇒ `buildGlobalContextPrompt`, `contextGrounding.ts:400`); golden 4→5 tổ hợp (global non-standalone, assert `<global_context>` + resolver được gọi); §8/§9 cập nhật. Khớp code `AIChatDrawer.tsx:262`.
L-1 ✔ verify A 10 file (có `turnAdapter.resolvers.test.ts`). L-2 ✔ chốt adapter dựng wrapper `<mentioned_entities>` (`turnPrompt.ts:73-86`), resolver trả `string[]` thô, nối trước `referencedFilesBlock` — khớp HEAD `:1803-1812`. L-3 ✔.
LOW còn: (1) tàn dư "4 tổ hợp" ở 2 bảng lịch sử `:603,:698` (chấp nhận); (2) golden `global non-standalone` chưa nói conventions segment rỗng hay có (vị trí conventions sau ANALYSIS_PROMPT_SEGMENT `:1909`).

**Verdict: APPROVE IMPLEMENT (Rev 8c).**

## Task 4 — DESIGN review (bọc scheduler)

Full: `task4-design-review.md`. Nguồn `.workspace/solution-architect/task4-design.md` (`23661084`).

**Verdict: APPROVE-WITH-CHANGES** — 2 HIGH / 1 MEDIUM / 2 LOW.
- **T4-HIGH-1** guard đặt `AIChatDrawer.tsx:652` (render body, `:652-654` sau useEffect, trước return) + **0 ErrorBoundary bọc app** (`AlertErrorBoundary` chỉ re-export) ⇒ throw trong render = crash trắng. Chuyển assert xuống send path (`:1591`/`:1831`), surface bằng `appMessage.error`/`RefusedSendError`, không throw render.
- **T4-HIGH-2** d1 allowlist sai: chạy regex ⇒ 10 file, nhưng file thứ 10 là `__tests__/aiOfficeGameChat.test.ts`; registry **không tự import** (`grep -c`=0) ⇒ entry `conversationRuntimeRegistry.ts // tự nó` là file ma. Idiom `chatDlp.structure.test.ts:63` lọc `__tests__` ⇒ ALLOWED phải là **9**. Đỏ ngay bước §7.2.
- **T4-MEDIUM-1** §0 "không đường nào" quá mạnh: `AIPopoutView.tsx:60-64` cast hash `scopeType` không validate → drawer; `AIChatContext.tsx:62-65` rehydrate localStorage không validate. Guard là backstop thật (không dead) nhưng cần reword §0/§6.1.
- **T4-LOW-1** d3 regex bỏ sót `const k='team:'+id` indirection; bất biến thật ở d1/d2.
- **T4-LOW-2** c2 naive index bị doc comment `useTeamRunTeardown.ts:8-9` (`abortAllChatTurns('app-exit')` có paren) làm nhiễu; strip comment trước → 24<25.

Trả lời 5 câu: (1) leaf giữ, guard có giá trị nhưng đổi vị trí; (2) guard send-path không đỏ test; (3) allowlist 9; (4) d3 yếu; (5) c2 strip comment.

## Handoff checkpoint (2026-12-01, worker đóng)

- Task 2 Rev 8c: **APPROVE IMPLEMENT** — đã chốt, không còn gì chờ.
- Task 4 DESIGN review: **APPROVE-WITH-CHANGES**, commit `3f544009` (đã push `pre-v1.6-baseline`). File full: `task4-design-review.md`.
  - **Chưa chốt** (chờ coordinator/architect amend): HIGH-1 (guard render→send), HIGH-2 (allowlist 9), MEDIUM-1 (reword §0), LOW-1/LOW-2.
  - **Bước tiếp theo khi mở lại**: nếu architect ra revision Task 4 mới → review lại 3 mục trên có đóng thật không (code: `AIChatDrawer.tsx:652-654`, `:1591`, `:1831`; `chatDlp.structure.test.ts:63`; `AIPopoutView.tsx:60-64`; `AIChatContext.tsx:62-65`; `useTeamRunTeardown.ts:8-9`).
- Không có việc treo khác. Không sửa code/`src`/DESIGN.

## Kết luận hiện tại

Task 2 Rev 8c: **APPROVE IMPLEMENT**. Task 4 (bọc scheduler): **APPROVE-WITH-CHANGES** (2 HIGH sửa trước thi công).

## Mục lục file

| File | Nội dung |
|---|---|
| [review-log.md](review-log.md) | Task 1 4 vòng + Task 2 2 vòng |
| Task 1 full | `.planning/quick/261130-q5y-…/DESIGN-REVIEW.md` |
| Task 2 full | `.planning/quick/261201-t2a-…/DESIGN-REVIEW-TASK2.md` |

## Bước tiếp theo

Báo coordinator vòng 3. Idle.
