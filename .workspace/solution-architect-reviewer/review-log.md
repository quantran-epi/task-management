# solution-architect-reviewer — review log

Cập nhật: 2026-11-30 · HEAD `545c5404` · Coordinator `task-management-67`

## Checklist (đã rà xong)

1. [x] 8 finding HIGH-1/HIGH-2/MEDIUM-3/MEDIUM-4/MEDIUM-5/LOW-6/LOW-7/LOW-8 đều có task — ĐỦ, không thiếu.
2. [x] Nguyên tắc một engine/registry-owner — đúng hướng; 2 điểm cần siết (teamRunRegistry claim, singleton db-reset).
3. [x] Wrap callbacks: stale closure `useChatTurn` (MEDIUM-6), infinite-loop cache thiếu field (LOW-8); drawer ref-stable OK.
4. [x] Task B unmount chỉ releaseView — đạt; không còn abort ngầm.
5. [x] Task C double-submit: prelude-token + queue + clientTurnId UUID — đạt; nhưng stop→queued reject (MEDIUM-5) + prelude drop (LOW-9).
6. [x] Task D: key tách team, không ghi DB; nhưng deps roster đóng băng (HIGH-2), clearTranscript xoá team thật (LOW-11).
7. [x] Task E: seam `useTeamRunTeardown` đúng; refusal re-export giữ import — đạt; indicator soft (LOW-10).
8. [x] Thứ tự A→B/C/D→E đúng; verify §7 thiếu `tabTurnRegistry.test.ts` (HIGH-3) + path game sai (MEDIUM-4).
9. [x] Rủi ro §8 bỏ sót 5 mục — xem DESIGN-REVIEW §C.9.

## Findings (tóm tắt; chi tiết ở DESIGN-REVIEW.md)

### HIGH
- HIGH-1: Task C2 pre-start `tabRuntimes.patch` xoá streamingText/toolEvents/pendingConfirmation của lượt ĐANG chạy ⇒ trắng UI + ẩn approval card + dead-lock nếu đang park approval. (AIChatDrawer.tsx:1472-1480, DESIGN §3 C2).
- HIGH-2: Game `registry.submit(..., () => prepared.deps)` — materialize chỉ 1 lần ⇒ roster/intercept deps đóng băng lần gửi đầu ⇒ office_roster stale lượt 2+. (DESIGN §4 D1-D2, aiOfficeGameChat.ts:146-160).
- HIGH-3: A4 singleton làm `createTabTurnRegistry` mất cô lập ⇒ vỡ `tests/ai/tabTurnRegistry.test.ts` (key trùng thread-a), file không có trong verify §7; đồng thời mất seam reset khi `db` đổi.

### MEDIUM
- MEDIUM-4: §7/D3 dùng path game sai (`tests/ai/__tests__/` → thực là `src/components/ai/__tests__/`); source-assert `createGameChatTurn(`/`chatApproval &&` sẽ fail, chưa có bước sửa.
- MEDIUM-5: Stop khi có lượt queued → submit reject `TURN_ABORTED` lọt catch drawer ⇒ hiện lỗi sau khi user Dừng.
- MEDIUM-6: `useChatTurn` buildDeps đóng băng `depsRef.current` ⇒ host callback stale (mất liveness). Cần deref ref trong body callback.
- MEDIUM-7: DoD "không còn createChatTurnRuntime ngoài registry" đá nhau với `teamRunRegistry.ts:38` (per-agent, hợp lệ). Scope lại claim.

### LOW
- LOW-8: Entry thiếu `viewStateCache` (DESIGN §8 yêu cầu cache) → nguy cơ loop useSyncExternalStore.
- LOW-9: Guard preludeTabs drop send trong cửa sổ prelude (không queue) — nêu rõ là chấp nhận.
- LOW-10: E1 "nên đổi" abortAllChatTurns còn mềm → indicator "Dừng tất cả" không dừng game chat; chốt thành task.
- LOW-11: `clearTranscript` game xoá chatMessages+teamMessages team thật (confirm-gated) — DESIGN mô tả "local only" dễ hiểu nhầm.

## Kết luận

- 3 HIGH, 4 MEDIUM, 4 LOW.
- Fix HIGH-1/2/3 trong DESIGN trước khi implement; MEDIUM-4/5 bắt buộc cùng wave.

## Bước tiếp theo

Báo coordinator `task-management-67` (≤10 dòng + số finding + path) → idle.

---

## Round 2 — Rev 5 (2026-11-30)

### Xác nhận vòng 1 đóng thật
10/10 fix là sửa thật (không đổi chữ): HIGH-1 (eager/preparer tách, reset trong preparer), HIGH-2 (GameTurnHolder), HIGH-3 (createTabTurnRegistry độc lập + install seam + tabTurnRegistry vào §7), MEDIUM-4 (path + assert + 3 file), MEDIUM-5 (TurnAbortedError), MEDIUM-6 (deref ref), MEDIUM-7 (DoD ngoại lệ), LOW-8 (viewStateCache), LOW-9 (queue thay drop), LOW-10 (indicator). LOW-11 chấp nhận hợp lý.

### Findings mới — 2 HIGH / 3 MEDIUM / 2 LOW
- R2-HIGH-1 (§D1 508/521/542): holder clear trong parseOutcome sai thứ tự vs pump → lượt 2 crash. Clear trong pump hoặc holder theo clientTurnId.
- R2-HIGH-2 (§A4 244/269/530): game submit trước drawer mount → registry orphan khi drawer cài B. ensureDefault adopt registry đang cài.
- R2-MEDIUM-1 (§C2 350-363/429/434): sendsByTabRef đọc nhưng không add/remove → Stop không huỷ mọi send; Map phình.
- R2-MEDIUM-2 (§C2 355/437): queuedCount + đổi turnStatusForPaint nhưng thiếu AiChatWidget.tsx + tabTypes.ts trong Files → chặn tsc.
- R2-MEDIUM-3 (§A1 75/§A2b 130-147): Entry.active boolean không giữ active pending → abort không đánh dấu lượt prelude; Stop bỏ sót send0.
- R2-LOW-1 (§7): thiếu AiChatWidget.test.tsx, AIChatDrawerRetry.test.tsx, AIChatDrawer.test.tsx.
- R2-LOW-2 (§A4 221): install không bảo vệ 1 registry sống (orphan r1 im lặng).

### Kết luận
KHÔNG zero. Blocker Rev 6: R2-HIGH-1/2 + R2-MEDIUM-1/2/3. Chờ Rev 6 → re-review vòng 3.

---

## Round 3 — Rev 6 (2026-11-30)

### Xác nhận 7/7 R2 đóng thật
R2-HIGH-1 (holder overwrite-only, pump serialize), R2-HIGH-2 (acquireSharedRegistry adopt cùng db), R2-MEDIUM-1 (xoá sendsByTabRef, Stop=registry.abort), R2-MEDIUM-2 (AiChatWidget.tsx vào Files, tabTypes.ts không đổi, test pin vào §7), R2-MEDIUM-3 (activePending + slot.isCancelled, pump check đồng bộ trước start), R2-LOW-1 (§7 đủ test), R2-LOW-2 (không export install).

### Findings mới — 1 HIGH / 2 MEDIUM / 2 LOW
- R3-HIGH-1 (§D2 634): holderRef per-component, entry sống qua unmount ⇒ game remount đổi workbench tab → holder mới B, deps cũ đọc A ⇒ office_roster stale lượt sau. Chuỗi: send1(mount1)→unmount→remount→send2(mount2 holder B, deps vẫn A ctx1). Fix module/registry-scoped holder. Nit: useRef<GameTurnHolder>({current:null}) thiếu set().
- R3-MEDIUM-1 (§B 368, §C 525): retry() → runtime.retry() trực tiếp, không tạo activePending ⇒ pump không biết bận; submit mới trong lúc retry → runtime.start TURN_IN_PROGRESS → error card sai. Fix registry.retry(key).
- R3-MEDIUM-2 (§A4 287): acquireSharedRegistry trong render, nhánh db-swap abortAll → notify → setState-during-render (StrictMode/test). Fix useMemo + effect.
- R3-LOW-1: eager double-save + chatRepo sort createdAt/UUID ⇒ 2 tin cùng ms đảo thứ tự hiển thị (note, test assert theo turn order).
- R3-LOW-2: db-swap abort không await drain ⇒ assistant row đang persist có thể mất (note).

### Kết luận
KHÔNG zero. Blocker Rev 7: R3-HIGH-1 + R3-MEDIUM-1/2. Chờ Rev 7 → re-review vòng 4.

---

## Round 4 — Rev 7 (2026-11-30)

### Xác nhận 5/5 R3 đóng thật
R3-HIGH-1 (gameTurnHolder module-scoped IIFE, component bỏ holderRef, invariant grep), R3-MEDIUM-1 (registry.retry enqueue kind:'retry', pump serialize, retryInFlight dedupe, handleRetry bỏ guard), R3-MEDIUM-2 (acquire sync + retire microtask chain + drainAllPersistence, drawer useMemo[db]), R3-LOW-1 (ghi nhận), R3-LOW-2 (chấp nhận, drain nền).

### Trace độc lập 5 ca then chốt
1. Holder serialize: runLoop trong runtime.start; pump prepare N+1 sau N settle → holder overwrite không đè N đang chạy. ✔
2. Retry dedupe/Stop-rồi-Retry: abort null retryInFlight, identity .finally không xoá nhầm, đúng 1 lượt. ✔
3. Acquire adopt StrictMode: cùng db → adopt, không retire. ✔
4. Retire chain 2 db-swap: tuần tự, getInstalled trỏ mới ngay. ✔
5. Game 1 instance: EditorArea chỉ 1 activeTab, không 2 game cùng context. ✔

### Findings mới — 0 HIGH / 1 MEDIUM (hẹp) / 3 LOW
- R4-MEDIUM-1 (§A4 375, §B 413, §D2 719): `getInstalled() ?? acquire(db)` short-circuit bỏ db-check ⇒ dùng registry sai db khi đã cài db khác. `acquire(db)` đã idempotent ⇒ bỏ tiền tố, gọi thẳng acquire(db). Test dbA→dbB.
- R4-LOW-1 (§D3 759): test "unmount→remount" không thật mount/unmount; API bỏ holder param ⇒ đổi tên hoặc unit test 2 deps chia sẻ module holder.
- R4-LOW-2 (§D1 670/D2 727/D3 751): hai nguồn deps game; chốt một (bỏ deps khỏi prepareGameChatTurn return).
- R4-LOW-3 note: abort giữa runLoop ⇒ tool muộn N đọc holder N+1 (vô hại).

### Kết luận
KHÔNG BLOCKER/HIGH. Chỉ còn hẹp → KHUYẾN NGHỊ APPROVE IMPLEMENT + fix R4-MEDIUM-1 (1 dòng) + biến 4 invariant thành grep/test.

---

## Task 2 — review trước (2026-11-30)

Đối tượng: `.planning/quick/261201-t2a-unified-engine-task2-adapter-tool-parity/DESIGN.md`. Full: `DESIGN-REVIEW-TASK2.md`.

### Kết quả: 3 BLOCKER / 4 HIGH / 4 MEDIUM / 3 LOW

BLOCKER:
- B1 DLP bypass: chỉ gate input.content; grounding (AIChatDrawer:2042 update trực tiếp) + generatedFiles[].content lọt raw. Gate mọi trường text hoặc cấm persist tool-derived raw.
- B2 backup: thêm 'game' enum không bump BACKUP_SCHEMA_VERSION(15) ⇒ backup mới trên app cũ reject cả file (validateTable errors → valid:false). Bump 15→16 hoặc ghi rõ.
- B3 clear/cascade: clearGameTeamTranscript lọc entityId===teamId ⇒ xoá cả team + game; deleteTeam cascade chỉ team:<id>. Sửa lọc scopeType/scopeKey, cascade thêm game.

HIGH:
- H1 user row game qua saveMessage engine mask, drawer eager không mask ⇒ DLP phụ thuộc shell. Chốt invariant đa role.
- H2 DLP regex hẹp (PAN Luhn/credential keyword/PII); Oracle connection inline/bảng KH, SSH hex không keyword lọt. Nêu giới hạn, tách kênh là biện pháp chính.
- H3 compaction trước user row (engine persist) ⇒ race thread mới; nêu thứ tự.
- H4 adapter byte-identical khó (clarifyByTab/grounded return sớm); golden test + discriminated hostContext.

MEDIUM: M1 office_roster intercept runLoop; M2 gameChatKey thread-loading; M3 history tools thread-scoped; M4 clear khi turn chạy.
LOW: L1 §7 thiếu schema tests + inLoopCompaction path sai; L2 redactRanges chưa tồn tại; L3 composer disable.

Phụ thuộc Task 1 xác nhận tồn tại (acquireSharedRegistry:516, useChatTurn:79, gameTurnHolder:120) nhưng Task 1 CHƯA accepted.

### Kết luận
Chưa đạt. Sửa BLOCKER + HIGH cùng wave rồi re-review.

---

## Task 2 — vòng 2 (Rev 2) 2026-11-30

Full: `DESIGN-REVIEW-TASK2.md` mục "ROUND 2 — Rev 2".

### Xác nhận vòng 1 đóng thật
B2 lõi (validateBackup return sớm sau envelope → 1 lỗi version, không crash); B3 hướng (clear lọc scopeType+scopeKey, deleteTeam cascade; không helper khác xoá team); H1/H2/H3, M1-M4, L1-L3 đóng. Claim coordinator :1451,1944 metadata-only XÁC NHẬN ĐÚNG (1451 runStatus/stopReason/incomplete; 1944 batchId/assignmentId/attemptNo/runStatus/stopReason). 2 test schema pre-existing XÁC NHẬN (chạy: 2 failed, pin 30/31 vs 32).

### Findings mới: 1 BLOCKER / 2 HIGH / 3 MEDIUM / 3 LOW
- R2-BLOCKER-1: buildTurn bước 0-6 (compaction/history) ngoài slot nếu literal ⇒ race Task1 A2b. Phải trong prepare(slot).
- R2-HIGH-1: golden flaky (time/graphiti/conventions không trong hostContext). Inject clock+segments.
- R2-HIGH-2: §0.3 "một cửa" sai — teamTranscriptRepo 5 writer bypass, structure allowlist pass giả. Scope lại + allowlist tường minh.
- R2-MEDIUM-1: getThreadById không tồn tại.
- R2-MEDIUM-2: bump 16 fail validateBackup.test.ts:153,202.
- R2-MEDIUM-3: clearGameChatThread fail aiOfficeGameFlowV3.test.ts:95.
- R2-LOW-1: schema pin tautology → pin 33.
- R2-LOW-2: extraToolHandlers che tool thật.
- R2-LOW-3: conn-string mask giữ scheme/host.

### Kết luận
Chưa zero. Rev 3 sửa BLOCKER+2 HIGH+3 MEDIUM → vòng 3.

---

## Task 2 — vòng 3 (Rev 3) 2026-11-30

Full: `DESIGN-REVIEW-TASK2.md` mục "ROUND 3 — Rev 3".

### Xác nhận 7 điểm coordinator
R2-B1 đúng cơ chế (`TurnSlot` = `{isCancelled}` `:98-100`, pump per-entry serialize, abort nhả slot `:394-401`); R2-H1 hướng đúng (fragment đang ở drawer `:1839,1869,218-233`); R2-H2 gần đúng; R2-M1 P1 `get(threadId)` đúng (per-tab scopeKey `cr:<id>:chat:<uuid>` `chatRepo.ts:211` ≠ `buildScopeKey` `:42`); M2/M3/L1/L2/L3 hướng đúng.

### Findings mới: 1 HIGH / 5 MEDIUM / 3 LOW
- **R3-HIGH-1**: `gameChatKey(threadId)` per-thread + holder đơn ⇒ 2 lượt game khác team chạy song song (pump per-key) đè `gameTurnHolder.current` (`aiOfficeGameChat.ts:120,170,202`) ⇒ `office_roster` đọc roster sai team. Code hiện dùng hằng `GAME_CHAT_KEY` (1 conv) nên an toàn; refactor phá giả định. Fix: holder `Map<key,ctx>` hoặc abort lượt cũ khi `flowContext.teamId` đổi.
- **R3-MEDIUM-1**: allowlist khai `finalizeAttempt` (`:1451`) nhưng `:1944` ở `buildRuntimeDeps` (`:1829`) — writer thứ 9 không khớp.
- **R3-MEDIUM-2**: `TurnSlot` không lộ AbortSignal, game không host controller ⇒ Stop giữa P3 compaction `completeJson` / P6 discovery không huỷ.
- **R3-MEDIUM-3**: DoD grep `clearGameTeamTranscript src/components → rỗng` mâu thuẫn §5.3 (giữ helper `aiOfficeGameFlow.ts:74`).
- **R3-MEDIUM-4**: deleteTeam (`aiTeamRepo:520-560`) xoá thread không gate phase; P1 existence không chặn ⇒ row mồ côi. M4 chỉ gate Clear.
- **R3-MEDIUM-5**: DoD grep `chatMessages.(add|...)` quét `__tests__` ⇒ trúng `aiOfficeGameFlowClear.test.ts:28,29`. Đếm đúng: 9 writer (2 gated + 5 team + 2 coordinator metadata), không 7/8.
- **LOW**: L1 golden game thiếu; L2 P1 không assert scopeType/scopeKey; L3 V3:95 phải bỏ cả import `AIOfficeGame.tsx:34`.

### Trace 5 race
Stop-discovery:-; xoá-thread-giữa-P1/P7: SÓT (M-4); đổi-team-khi-chạy: SÓT (HIGH-1); Stop-P4 (chỉ đọc, không dirty): ✔; Stop→Retry dedupe: ✔.

### Kết luận
Chưa zero. HIGH-1 bắt buộc (do chính refactor sinh). Còn lại hẹp → khuyến nghị approve implement + biến thành invariant/test.

---

## Task 2 — vòng 4 (Rev 4) 2026-11-30 — scoped

Full: `DESIGN-REVIEW-TASK2.md` mục "ROUND 4 — Rev 4".

### 9 fix vòng 3
R3-HIGH-1 ✔ (Map gameTurnContexts, deps closure giữ key, test 2 team); M-1 ✔ (9 writer khớp grep); M-3 ✘ HIGH-1 mới (xem dưới); M-4 ✔ (saveMessage assert thread tx + P7, team writer đi thẳng đúng scope); M-5 ✔; L-1 ✔ golden game; L-2 ✘ HIGH-1; L-3 ✔ import+call.

### 3 điều chỉnh coordinator
(a) grounded submit dead ✔ (`executeGroundedTurn` 0 call site) NHƯNG synthesize path SỐNG; (b) backlog xếp nhầm render path còn sống; (c) giữ updateChatMessageGrounding ✔ đúng — nhưng (a)/(b) mâu thuẫn (c).

### Findings: 1 HIGH / 2 MEDIUM / 4 LOW
- **R4-HIGH-1**: L-2 assert scope P1 (`thread.scopeKey === input.scopeKey`) mâu thuẫn per-tab thread `cr:<id>:chat:<uuid>` (§11 Rev 3 đã biết) ⇒ chặn mọi lượt drawer. Fix: chấp nhận `startsWith(input.scopeKey+':chat:')`.
- **R4-MEDIUM-2a**: `TurnSlot.signal` sửa `conversationRuntimeRegistry.ts` (Task 1 đã land, không trong Files Task A); `discover*` không nhận signal (`mcpClient.ts` không trong Files) ⇒ tsc đỏ + P6-abort bất khả thi.
- **R4-MEDIUM-2b**: backlog xếp `GroundedAnswerCard`/`EvidenceOnlyCard`/`SeedEntityCard` render path là dead, ĐANG SỐNG (ChatMessageBubble:824,839; groundedCallbacks:2581; synthesize:2042).
- LOW: đếm allowlist (7/9/10/12); guard test mô tả `getThreadByScope`; restoreBackup bulkAdd không gate + nhãn delete; 68 test saveMessage (spot-check seed OK).

### Verdict
Chưa APPROVE. Sửa R4-HIGH-1 (1 dòng) + R4-MEDIUM-2a/2b (Files + backlog) → chốt; 4 LOW tài liệu.

---

## Task 2 — vòng 5 (Rev 5) 2026-12-01 — scoped

Full: `DESIGN-REVIEW-TASK2.md` mục "ROUND 5 — Rev 5".

### 3 dòng spec vòng 4 — đóng thật
1. R4-HIGH-1 ✔ P1 assert đúng 2 nhánh (`=== input.scopeKey || startsWith(input.scopeKey+':chat:')`; game `'game:'+teamId`); `cr:ab` vs `cr:abc` không nhầm; khớp `chatTabRepo.ts:51`/`buildScopeKey chatRepo.ts:42`.
2. R4-MEDIUM-2a ✔ bỏ `TurnSlot.signal`; Files Task A (`:148`) + verify (`:191`) không còn Task 1 file; P3 `input.signal`, P6 trần ≤10s + backlog.
3. R4-MEDIUM-2b ✔ DEAD/KEEP tách đúng; mâu thuẫn (a)/(b)/(c) hết.
LOW cũ: 14 entry nhất quán (9 writer); guard test `get(threadId)`; restore `restore:true`; 68 test note. ✔

### LOW mới (doc-only, 3)
- R5-LOW-1 zod enum `backupSchemas.ts:184` phải thêm `'game'` (§5.4 chỉ cite `:938`; test `gameThreadRoundTrip` bắt).
- R5-LOW-2 `DrawerHostContext.scope: ChatScope` — type không tồn tại; dùng `ActiveScope` (`AIChatDrawer.tsx:276`).
- R5-LOW-3 nguồn `input.signal` game chưa nêu (AbortController không abort; đã có trần P3 game).

### Verdict
**APPROVE IMPLEMENT (Rev 5).** 0 HIGH/MEDIUM; 3 LOW doc-only. Task 2 khởi công chỉ sau Task 1 accepted (§7).

---

## Task 2 — vòng 6 (Rev 6) 2026-12-01 — doc-only amend hướng A

Full: `DESIGN-REVIEW-TASK2.md` mục "ROUND 6 — Rev 6".

Lỗ hổng thứ tự gốc ĐÓNG: Task A/B/C bỏ hết game (Files/verify/commit); thread `'game'` chỉ sinh ở D; thứ tự nội bộ (a) schema+enum(`backupSchemas.ts:184`)+v16 → (b) createOrGetThread → (c) port buildTurn → (d) persist+DLP — kín, không export/validate giữa a/b.

Mới: M-1 `compactChatHistory` step ở C nhưng caller dời D (+`aiOfficeGameUx.test.ts` 7 refs); M-2 nhãn `gameContexts` "Task A" vs §2 "D", thiếu verify D; M-3 `roster.test` A nhưng cần game ctx; M-4 8 call site `prepareGameChatTurn` test không nhắc (grep sẽ fail).
LOW: D Files thiếu `turnAdapter.ts`; verify D thiếu nhiều test; DoD golden "4 tổ hợp"; §2 dẫn §0.3 ngoại lệ không có; B/C thiếu Verify block; commit D không nhắc port.

Verdict: amend đúng, sửa 4 MEDIUM + 6 LOW → Rev 7.

---

## Task 2 — vòng 7 (Rev 7) 2026-12-01 — scoped

Full: `DESIGN-REVIEW-TASK2.md` mục "ROUND 7 — Rev 7".

10/10 amend vòng 6 đóng thật: M-1 (`compactChatHistory` → D, `AIOfficeGame.tsx:993,2503` + `aiOfficeGameUx.test.ts` 7 refs), M-2 (`gameContexts`=D, verify D), M-3 (split `roster.test` A / `rosterGame.test` D), M-4 (8 call site `prepareGameChatTurn` liệt kê đúng), L-1..L-6.

Còn 4 LOW doc: (1) §5:270 "6 việc" còn câu M-3 cũ "roster.test chạy game thật"; (2) verify D thiếu `turnAdapter.test.ts`; (3) verify A:197 `#` nuốt 3 file regression; (4) Task E thiếu Verify block.

Verdict: **APPROVE IMPLEMENT (Rev 7)**. 4 LOW amend tại chỗ (không cần Rev 8).

### Round 7.1 — 4 LOW amend
Mục 6 §5 dùng `rosterGame.test.ts` ✔; verify D có `turnAdapter.test.ts` ✔; verify A comment tách dòng, lệnh đủ 9 file ✔; Task E có Verify block ✔. **Zero findings — APPROVE IMPLEMENT (Rev 7).**

---

## Task 2 — vòng 8 (Rev 8) 2026-12-01 — cơ chế

Full: `DESIGN-REVIEW-TASK2.md` mục "ROUND 8 — Rev 8".

4 resolver trong P2' đúng hướng (đóng R2-B1; graphiti hết ngoại lệ). M-1: P2' biến systemInstruction+mentionedContexts thành fatal, HEAD nuốt lỗi (parity vỡ). M-2: bảng H4:160,161 còn sai (graphiti "không cần DB", thiếu resolver). M-3: §9 thiếu invariant resolver. 3 LOW.

Verdict: chưa pass — 3 MEDIUM/3 LOW.

---

## Task 2 — vòng 8b (Rev 8b) 2026-12-01

Full: `DESIGN-REVIEW-TASK2.md` mục "ROUND 8b — Rev 8b".

3 MEDIUM + 3 LOW vòng 8 đóng thật: M-1 bỏ fail-fast, 4 resolver tự catch+log ở shell (khớp HEAD bọc try/catch), adapter gọi thẳng; M-2 H4 4 resolver; M-3 §9 3 grep invariant; L-1..L-4.
Mới: R8b-MEDIUM-1 doc/test gap — systemInstruction thiếu nhánh `buildGlobalContextPrompt` (global non-standalone) trong DESIGN; impl đã có (`AIChatDrawer.tsx:261`), golden không phủ. 3 LOW: resolvers.test không trong verify A; wrapper `<mentioned_entities>` chưa chốt nơi dựng; §0.7 cùng gốc.

Verdict: chưa pass, đều hẹp.

---

## Task 2 — vòng 8c (Rev 8c) 2026-12-01

Full: `DESIGN-REVIEW-TASK2.md` mục "ROUND 8c — Rev 8c".

R8b-M1 ✔: §0.7+§12 6c đủ 5 nhánh (global ⇒ buildGlobalContextPrompt `contextGrounding.ts:400`); golden 5 tổ hợp; khớp `AIChatDrawer.tsx:262`. L-1 verify A 10 file; L-2 adapter dựng wrapper (`turnPrompt.ts:73-86`) khớp HEAD `:1803-1812`; L-3 ✔.
Còn 2 LOW doc: "4 tổ hợp" ở bảng lịch sử `:603,:698`; golden global-non-standalone chưa nói conventions segment.

Verdict: **APPROVE IMPLEMENT (Rev 8c)**.

## 2026-12-01 — Task 4 DESIGN review (bọc scheduler)

Nguồn `.workspace/solution-architect/task4-design.md` (`23661084`). Verify từng claim bằng code.

**Verdict: APPROVE-WITH-CHANGES — 2 HIGH / 1 MEDIUM / 2 LOW.**

- HIGH-1 guard `AIChatDrawer.tsx:652` là render body (`:652-654` sau useEffect trước return) + 0 ErrorBoundary bọc app (`AlertErrorBoundary` chỉ re-export, `src/components/ui/alert.tsx:8`) ⇒ throw render = crash trắng. Chuyển send path.
- HIGH-2 d1: regex chạy ra 10 file nhưng file 10 = `__tests__/aiOfficeGameChat.test.ts:37`; registry `grep -c`=0 tự import ⇒ entry "tự nó" file ma; idiom `chatDlp:63` lọc `__tests__` ⇒ ALLOWED=9.
- MEDIUM-1 §0 quá mạnh: `AIPopoutView.tsx:60-64` (hash cast) + `AIChatContext.tsx:62-65` (localStorage) inject `team` được; guard không dead nhưng reword.
- LOW-1 d3 bỏ sót `const k='team:'+id`. LOW-2 c2 comment `:8-9` làm nhiễu index; strip → 24<25.

Xác nhận: `chatScopeForAgent` 0 caller prod; `TeamWorkspace` dùng AiChatWidget riêng; d2/d4 xanh (coordinator `createTeamRunScheduler`=1, registry import=0).
