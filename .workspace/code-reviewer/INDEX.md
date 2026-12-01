# code-reviewer — INDEX

Cập nhật: 2026-12-01 · Branch `pre-v1.6-baseline` · Coordinator: `task-management-67`

## ▶ PHASE 3 REVIEW (2026-12-02) — `111222d8..329fe9fe`

**1 BLOCKER / 1 HIGH / 4 MEDIUM / 6 LOW** → [phase3-review.md](phase3-review.md)

- **BLOCKER-1**: checkpoint bị chính đường app-exit xoá (`AIChatDrawer.tsx:1907,1914` xoá trên mọi nhánh terminal, kể cả `aborted`/`TurnAbortedError('app-exit')`). Đo: marker sống tới `awaitRetiredRegistries`, chết ở +300ms; remount **không** có badge. Test ship xanh chỉ vì assert rơi đúng cửa sổ (chèn 300ms ⇒ đỏ).
- **HIGH-1**: `checkpoint` là slot/tab, không kiểm `requestId` ⇒ lượt A xong xoá marker của lượt B đang chạy (đo P1→P3).
- **MEDIUM**: cursor `advanceGameChatCursor` read-modify-write không transaction ⇒ lùi được (40/40 lượt đua); alias `game-modal` không được thêm lại sau close (close→reopen ⇒ `viewsOf` rỗng); refusal để lại user row mồ côi + gửi lại sinh row trùng; retry không ghi checkpoint.
- **Trả lời 5 điểm worker nêu**: #1 (logRef null) **không tái hiện** — ref có ngay commit mở modal, đo 0 scroll event vẫn ghi đúng; #2 chi phí thật 18.47ms/2000 row và **chỉ khi có query**, đáng sửa là tính trùng 2 lần (LOW-2); #3 `isAfter` đúng, bug nằm ở concurrency; #4 cascade **đúng, cả hai trong transaction**; #5 admission **không nhánh nào giữ draft vĩnh viễn**.
- Số đo: 49/49 (8 suite Phase 3 ×2), 50/50 game, 27/27 list/widget, 20/20 structure; `tsc` rc=0, eslint rc=0 trên export HEAD.
- **Phân loại 4 MEDIUM** (mục mới trong doc): bắt buộc sửa = M-1 cursor (viết lại test đua — case hiện tại **xanh kể cả khi bỏ transaction**, đo 3/3) và M-4 retry (cùng đợt vì dùng chung helper checkpoint). M-2 đã sửa `e6d16d0c`. M-3 refusal row mồ côi = backlog gần.
- **Checklist nghiệm thu đợt sửa**: [phase3-fix-checklist.md](phase3-fix-checklist.md) — đo trên cây sửa `62397364..e6d16d0c`: 61/61 + `tsc` rc=0; mutation M1/M2/M3/M5 **đỏ đúng**; **M4 xanh ⇒ test MEDIUM-1 không có răng** (probe đua đúng hình dạng: 20/20 lùi).

---

## ▶ HANDOFF cũ (đọc mục này trước khi resume)

**Vai trò**: code-reviewer worker cho wave `261201-t2a`. Chỉ đọc + báo findings, **không sửa code repo**. Review doc ghi vào `.workspace/code-reviewer/`.

**HEAD lúc dừng: `a5424a6d`** ("gate generatedFiles/grounding in saveRuntimeTeamMessage; make TOO_OLD copy honest"). 8 commit chưa push tính từ `c8497be8`+1: `d8eef052` (Task 3.1 DLP team) → `a5ec3670`, `20545a80`, `8d8b4b35`, `c8be2a8a`, `ac55ef72`, `778301f1`, `a5424a6d` (Task 3.5 + modal copy).

### Trạng thái từng task (verdict cuối)
| Task | Commit | Verdict | File |
|---|---|---|---|
| 2A registry | `6db3a8e4` | 1 MEDIUM (A2-M1) / 1 LOW — test-only, không chặn | [round2-task-a.md](round2-task-a.md) |
| 2B extraTools | `32bc557e`+`51929b55` | 1 MEDIUM (B-M1 latent) / 2 LOW | [task-2b-review.md](task-2b-review.md) |
| 2C compaction | `16737906` | 1 MEDIUM (C-M1) / 2 LOW | [task-2c-review.md](task-2c-review.md) |
| 2D DLP grounding | `c8497be8` (vòng 4) | **0 B / 0 H / 0 M / 2 LOW** — ĐÓNG D-B1/B2/H1/M1/M2 | [task-2d-rereview.md](task-2d-rereview.md) |
| 2E game tools | `43ab0466` | 1 LOW (E-L1) | [task-2e-review.md](task-2e-review.md) |
| **3.1+3.5** | **`a5424a6d`** | **0 B / 0 H / 0 M / 3 LOW** — 10/10 điểm ĐẠT | [task-3.1-review.md](task-3.1-review.md) |

### Findings CÒN MỞ (không chặn push)
1. **3.1-LOW-1** — structure test không bắt raw tại **chính** write site cũ (`{...row, content: input.content}` ⇒ 3/3 xanh). Behaviour test `teamDlpGate` bắt. Không siết regex (fragile). Đã có trong `.workspace/coordinator/backlog.md`.
2. **3.1-LOW-2** — `teamDlpGate` không tự bắt mutation "spread rơi field" của `sanitizeChatRow` (10/10 xanh); răng nằm ở `chatDlp.test.ts`.
3. **3.1-LOW-3 (mới)** — `tooOldBackupMessage(non-number)` → `'cũ'` chưa có test; phá thành `vundefined` không làm đỏ suite nào. Đóng rẻ: 1 assert `not.toContain('undefined')`.
4. **PAN dính liền chữ số, không separator** — `số thẻ 14111111111111111`, `x1411111111111111` ⇒ 0 finding. Giới hạn regex gốc. Backlog + **cảnh báo số đo**: Luhn pass ~**10%**/mọi độ dài (không phải 0.5%) ⇒ "trượt mọi cửa sổ" mask oan 64–97% ID 16–20 số; muốn làm phải kèm IIN prefix.
5. **2C-C-M1** — 3/4 case compaction xanh khi tắt hẳn `compactThreadContext`; bản siết đã chứng minh nhưng chưa land.
6. **2E-L1** — port case Oracle mất assert `names.length > 30`.
7. **2A-A2-M1** — 2 case re-anchor không bao giờ park lượt 1 (`keyCalls`=0); test xanh nhưng mù với stale-write.
8. **2B-B-M1** — `turnAdapter.ts:306` từng không dùng `extraTools`; cần xác nhận còn đúng sau các commit sau.

### Pre-existing, KHÔNG phải wave (không cần hành động trong wave)
- `tests/services/backup/officeBackup.test.ts:308` pin `CURRENT_SCHEMA_VERSION = 14` vs thực `16` — sai từ `e211f5c4`.
- Structure detector bỏ sót `add(targetDb.chatMessages, rows)` (table-là-argument) — `restoreBackup.ts:391`.
- `scanOutboundUserText` stub `[]` chỉ dùng ở `publishOrchestrator.ts:94` (publish path).
- Row raw ghi **trước** Task 3.1 vẫn nằm trong `chatMessages`/`teamMessages` và trong backup; `exportBackup.ts` không mask khi export (mask sẽ làm mất text khi restore). Fix đúng cần rewrite một lần + sếp duyệt.

### Bước tiếp theo khi resume
1. Coordinator còn **Task 4** (team → registry) — khi có hash, rà theo quy trình: `git archive <sha> -- src tests public index.html package.json vite.config.ts tsconfig.json eslint.config.mjs` → `ln -s` node_modules + knowledge-server → mutation → `rm -rf` **ngay** → `df -h /System/Volumes/Data`.
2. Chỉ chạy test **scoped** (full suite >1h).
3. Chỉ xoá `/tmp/rev-*` do chính mình tạo; không đụng `/tmp/q5y-*`.
4. Không `git stash` (cây có foreign WIP `src/components/ui/form.tsx` + 1 stash của sếp).

### Lệnh/số đo tái dùng
- 8 suite Task 3.5: `teamDlpGate` + `chatDlp.structure` + `chatDlp` + `validateBackup` + `schemaVersionCompat` + `v2Compatibility` + `backupSchemas` + `ImportPreviewModal` = **119/119**.
- 6 suite team regression: `teamEventLog`+`dualWriteTeamMessages`+`reportReplyProjection`+`teamLogReplay`+`disposeMidRunDelete`+`teamRunCoordinator` = **236/236** (1 flake tải ở run gộp đầu, không tái hiện).
- Mutation harness: sửa file trong export → chạy vitest → `cp` khôi phục → `diff -q` xác nhận.

## Mục tiêu hiện tại

Rà code wave `261201-t2a` (Task 2+3: unified AI engine, DLP một cửa cho chat/game/team, backup v16). Không sửa code — chỉ báo findings.

## Trạng thái

| Task | Commit | Round 1 | Round 2 (`e7213ef3` + `1deefe17`) | File |
|---|---|---|---|---|
| A — registry một-nguồn | `e812ded7` → `d822a6a5` | 0/0/1/6 | MEDIUM + A-L6 **đóng** | [task-a.md](task-a.md) |
| B — useChatTurn | `436e26ab` → `d822a6a5` | 0/0/2/4 | 2 MEDIUM **đóng** | [task-b.md](task-b.md) |
| C — drawer | `6a2e6d8c` | 0/1/2/4 | C-H1/C-M1/C-M2/C-L1/C-L2/C-L3 **đóng**, sinh **R2-M2** | [task-c.md](task-c.md) |
| D — game modal | `d0519911` | 0/0/1/4 | D-M1 **chưa đóng** (R2-H1), sinh **R2-M1** | [task-d.md](task-d.md) |
| E — app-exit/copy | `ac40083a` | 0/0/1/3 | E-M1 **đóng hướng invariant**; thiếu test | [task-e.md](task-e.md) |
| UIUX | `e7213ef3` | 1 BLOCKER/3 HIGH/5 MED/5 LOW | **B1, H1–H3, M1–M5, L3 đóng**; L1 cải thiện một phần | [round2.md](round2.md) |

## Round 3 (`a4b0e437`) — 0 BLOCKER / 0 HIGH / 1 MEDIUM / 3 LOW

- **R2-H1, R2-M2, R2-M1, UIUX R2-M1/R2-L2, M-1, E-M1 refs: ĐÓNG**, verify bằng cách chạy test trên `git archive` của commit cũ (test fail đúng lý do) — không xanh giả.
- **R3-M1 (MEDIUM, pre-existing)**: `AIChatDrawerIsolation.test.tsx:233-252` test draft-per-tab flaky (HEAD 1/6, `1deefe17` 2/6, code draft không đổi). Fix: `waitFor` ở `:244-246`.
- **R3-L1**: game deps đóng băng `forward` hook lượt đầu (an toàn hôm nay, latent).
- **R3-L2**: shim `/tmp/vitest-shim` không che lỗi (chạy không shim cho cùng 2 fail) nhưng untracked.
- **R3-L3**: 2 fail pre-existing (`AiChatWidget:292` assert 1 tham số, code gọi 2; `ActiveAiTurnIndicator` BudgetTopUpModal).
- Chi tiết: [round3.md](round3.md) · `.planning/.../REVIEW-ROUND3.md`

## Task 2 Task D (`22352dd8`, kiểm lại HEAD `be7608e8`) — **1 BLOCKER / 1 HIGH / 2 MEDIUM / 1 LOW**

- **D-B1 (BLOCKER)**: `chatDlp.ts:54` `maskDeep` mask **mọi** string leaf của `grounding` ⇒ PAN/CCCD regex bắt trúng chữ số trong `snapshotId`/`documentId`/`publishedContentHash`. Đo e2e: `updateChatMessageGrounding(snapshotId uuid)` → lưu `'00000000-0000-4000-8000-000••••••000'` → `validateBackupPayload` trên chính db đó ⇒ `valid:false`, `chatMessages.grounding.citations.0.snapshotId: Invalid input`. Tần suất UUID v4: 0.24%; hash 64-hex: 0.46%. Đường vào thật (`AIChatDrawer:1919` synthesize). Fix: skip-key set cho identifier, không vá regex. **`a9395804` FIX-1 không chạm chỗ này.**
- **D-H1 (HIGH)**: `documentId` bị mask ⇒ `QuickPreviewDrawer` mở sai/tài liệu (`AIChatDrawer:2494`). Sửa cùng D-B1.
- **D-M1 (MEDIUM)**: `chatDlp.structure.test.ts` `MUTATOR` thiếu `modify` ⇒ `.modify(...)`/`toCollection().modify(...)` **pass 3/3** (đo bằng cách thêm file mới). `.add` vẫn bị bắt đúng. Chưa có production `.modify` trên chatMessages, nhưng đây đúng là cửa test tuyên bố đóng.
- **D-M2 (MEDIUM)**: `sanitizeChatRow` mask `agentName` + `images[].alt` — không phải free-text; latent, sửa cùng D-B1.
- **D-L1**: P3 compaction game log lỗi, drawer `catch {}` im lặng — không đối xứng.
- ĐẠT: DLP gate có răng (tắt ⇒ fail); ThreadMissingError 3 case + không đỏ theory abort (engine phân loại `error`, drain nuốt có chủ đích, game Clear abort+drain trước delete); cycle 6 pre-existing, 0 chuỗi mới; game shell thread-first/AbortController/key-theo-thread/restore-theo-phase; prepareGame P1 `game:<teamId>` tuyệt đối, `agentId` chỉ directed-1-recipient, không intent, không clock; backup v16 enum `'game'` + validator đối xứng + SCHEMA_TOO_* + modal; mutation buildToolPayload/collision đều fail đúng.
- **Skip-key set cho worker (đo trên HEAD):** 12/24 leaf định danh bị mask — `citations[].documentId/snapshotId/publishedContentHash/mcpMetadata.serverId`, `paths[].snapshotId/edgeFactKeys[]`, `conflicts[].branches[].factKey`, `scope.setIds[]`, `entities[].snapshotId`, `coverage[].setId/publishedSnapshotId`. Free-text phải vẫn mask: `answer.conclusion/claims[].text/hypotheses[].text+justification/unsupportedParts[]/confidenceReason/citationReasons{}`, `citations[].documentTitle/sectionAnchor/citedExcerpt/relevanceReason`, `coverageWarnings[]`, `entities[].canonicalName`, `failedSeeds[]` (không text), `conflicts[].scopeProof.environment/version`.
- **Cảnh báo cận biên:** URN `urn:plannermate:confluence:page:<16 chữ số>` bị PAN mask **12.76%** (Luhn) — URN/setId là định danh, phải nằm trong skip set, không chỉ `snapshotId`/`documentId`.
- Chi tiết: [task-2d-review.md](task-2d-review.md)

## Task 3.1 + 3.5 — `a5424a6d` (8 commit `d8eef052`→`a5424a6d`) — **0 BLOCKER / 0 HIGH / 0 MEDIUM / 3 LOW**

- **3.1 DLP team**: (1) mutation cục bộ dualWrite chat raw / log masked ⇒ **ĐỎ** ✔; bỏ cả 2 ⇒ vẫn ĐỎ ✔. (2) bỏ mask ở `buildTeamMessageRow` ⇒ `appendMessage` log-only **ĐỎ** ✔. (3) runtime seam `teamRunCoordinator.ts:1833-1975`: không còn nhánh raw — production không override `saveMessage` (EditorArea → TeamWorkspaceView → `createDefaultChatTurnDeps` → `chatRepo.saveMessage` đã gate); `appendProjectionInTransaction` không nhận `content` từ caller. (4) routing toàn id-based; 0 content hash/`===`; mention parse trước khi ghi. (5) structure test: file-mới + write-thứ-hai **ĐỎ**, raw-tại-chính-site-cũ **xanh** (LOW-1, đã backlog, behaviour test bắt).
- **3.5**: (6) grounding vẫn parse sau mask — clamp **SAU** mask đã chứng minh bằng mutation đảo thứ tự trên **đường team thật** (`documentTitle` 400→404 khi sai ⇒ `safeParse:false`; đúng ⇒ 400/true). (7) spread giữ field; mutation rơi `...file` ⇒ 3 case đỏ. (8) TOO_OLD một nguồn (`MIN_SUPPORTED_BACKUP_SCHEMA_VERSION` + `tooOldBackupMessage`), mutation trả legacy copy ⇒ 5 case đỏ. (9) 3 test cũ sửa **chặt hơn** (assert âm `not.toContain('projects')`, `code`, `not.toBe`), không nới. (10) `LEGACY_BACKUP_MESSAGE` còn đúng ngữ nghĩa `assertNoLegacyTables`.
- **LOW-3 (mới)**: `tooOldBackupMessage(non-number)` → `'cũ'` chưa có test; phá thành `vundefined` không đỏ suite nào.
- Pre-existing: `officeBackup.test.ts:308` pin 14 vs thực 16 — sai từ `e211f5c4`, không phải wave.
- Số đo: 8 suite **119/119**; 6 suite team **236/236** (1 lần đỏ `disposeMidRunDelete` ở run gộp đầu — chạy riêng 3/3 sạch, gộp lại 5 lần sạch ⇒ flake tải).
- Chi tiết: [task-3.1-review.md](task-3.1-review.md)

## Task 2 Task D — vòng 4, `c8497be8` (PAN retry `bf5a344e` + fixture thật) — **0 BLOCKER / 0 HIGH / 0 MEDIUM / 2 LOW**

- **PAN retry ĐÓNG đúng**: tắt retry ⇒ 2 case đỏ; bỏ Luhn cho run dài ⇒ 4 case đỏ; `số thẻ 1 <PAN>` giữ `"số thẻ 1 "`, `v1 …`, `a1 …`, `1-…`, 2 space đều mask đúng. `'1'.repeat(400)` 0ms.
- **Fixture âm thật**: `14111111111111113` / `4111111111110000` / `1411111111111` — script Luhn riêng xác nhận **không cửa sổ 13–19 nào reachable**; 2 fixture cũ (`14111111111111111` offset 1, `4111111111111112` offset 3) **sai**.
- **LOW-1 (mới)**: mutation `lastIndex = match.index` (bỏ `+1`) làm suite **treo vĩnh viễn** (25s rc=142) chứ không đỏ — không test nào bắt. Không chặn.
- **LOW-2**: PAN dính liền chữ số không separator (`số thẻ 14111111111111111`, `x1411111111111111`) vẫn **0 finding** — giới hạn regex gốc (`(?:^|[^\d])` + `(?=[^\d]|$)`), retry không cứu. Backlog. **Cảnh báo fix**: Luhn pass ~**10%** mọi độ dài (đo 20k mẫu), không phải 0.5% ⇒ "trượt mọi cửa sổ" mask oan 64–97% ID 16–20 số; muốn làm phải kèm IIN prefix.
- **2 LOW cũ ĐÓNG**, có răng: shared-max-300 ⇒ `documentTitle 400` đỏ; drop `mcpMetadata` ⇒ `identity blocks byte-identical` đỏ.
- **`conflicts[].conflictId` SKIP** (chốt): hash 32-hex server sinh (`knowledge-server/src/retrieval/fusion.ts:659,685`), React key + reverse map vào synthesis (`groundedTurn.ts:1244` → `groundedSynthesis.ts:703,738`). Model không cite được.
- **Team/office bypass DLP = KHÔNG phải regression của wave**: 5 site `teamTranscriptRepo.ts` có `ponytail: Task 3`; diff `e211f5c4..HEAD` file đó = **+5 dòng toàn comment**; structure test liệt kê đủ 5 site + cưỡng chế note. `teamMessages` vào backup dạng plaintext từ trước wave. Wave đóng phạm vi drawer + game.
- Số đo: `dlpScanner` + `chatDlp` + `structure` **39/39**; 4 mutation đều đỏ (trừ cái treo).
- Chi tiết: [task-2d-rereview.md](task-2d-rereview.md)

## Task 2 Task D — vòng 3, `17169832` (test-only trên `ca5f07df`) — **0 BLOCKER / 0 HIGH / 0 MEDIUM / 2 LOW**

- **D-B1 / D-B2 / D-H1 / D-M1 / D-M2 ĐÓNG.** E2E `saveMessage → updateChatMessageGrounding → validateBackupPayload` ⇒ `valid:true`, `errs:[]`; mọi id `===` nguyên vẹn; quét đệ quy chỉ còn PAN ở `conflicts[].conflictId` (định danh, đúng thiết kế) và `scopeProof.version` khi có **chữ số ngay trước** PAN (bug scanner pre-existing).
- Truncate **sau** mask đã khoá có răng (mutation slice-trước ⇒ D-B2 FAIL). Phía âm: text ngắn ⇒ byte-identical. Ba field `canonicalName`/`setName`/`scopeProof.environment|version` mask đúng, có test; `scopeProof:null` giữ `null`.
- **LOW-1**: shipped test không phân biệt per-field max vs max chung 300 (16/16 vẫn xanh; probe `documentTitle`=400 bắt).
- **LOW-2**: không test pin spread giữ `mcpMetadata` (bỏ ⇒ 16/16 xanh).
- ~~Cả 2 LOW trên~~ **đã đóng ở vòng 4 `bf5a344e`** (có mutation chứng minh).
- **Bug scanner (đang sửa trong wave)**: `PAN_CANDIDATE_REGEX` nuốt thêm 1 digit trước PAN ⇒ run 17 chữ số ⇒ Luhn fail và `exec` đã nhảy qua PAN ⇒ không mask (`1 4111111111111111`, `v1 …`, `a1 …` lọt; `prod …`, `mã …` đúng). Fix: retry `lastIndex = match.index + 1` khi Luhn fail và `digitsOnly.length > 13`; không sửa regex, không nới Luhn.
- **`conflicts[].conflictId` — SKIP (chốt)**: server sinh `sha256Hex(...).slice(0,32)` (`knowledge-server/src/retrieval/fusion.ts:659,685`); là React key (`GroundedAnswerCard.tsx:444,454`) + reverse map vào prompt synthesis (`groundedTurn.ts:1244` → `groundedSynthesis.ts:703,738`). Model không cite được ⇒ skip an toàn. Cần 1 test khoá + comment ghi "hash 32-hex server sinh", không ghi "không rời client".
- Số đo: `chatDlp`+`structure` **19/19**; mutation `.modify` ×3 dạng đều 1F/2P.
- Chi tiết: [task-2d-rereview.md](task-2d-rereview.md)

## Task 2 Task E (`43ab0466`) — **1 LOW**

- **E-L1 (LOW)**: case Oracle port sang `toolPayload.test.ts` mất assert `names.length > 30` (case cũ `aiOfficeGameChat.test.ts:108` có).
- ĐẠT: `gameToolsForTurn` grep 0; mutation thread-scope BM25 ⇒ 2 case fail (chống leak game/team cùng entityId); mutation bỏ serialize ⇒ queue case fail; mutation bỏ `threadId` guard trong `getTeamTurn` ⇒ TURN_NOT_IN_THREAD case fail. 33/33.
- Chi tiết: [task-2e-review.md](task-2e-review.md)

## Task 2 Task A — commit `6db3a8e4` — **1 MEDIUM / 1 LOW**

- **A2-M1 (MEDIUM)**: 2 case re-anchor **không bao giờ park lượt 1** — đo cờ instrument: `keyCalls` tại Stop = **0**, số lần vào hold P3 = **0** (Stop bấm ngay khi nút Dừng hiện ⇒ chết ở checkpoint P1). Suite xanh 17/17 nhưng mutation stale-write ⇒ **pass** (mù với invariant "prelude trả muộn ghi đè UI"). Bản re-anchor đúng (Stop sau `compactionEntered`, assert `STALE_PRELUDE_WROTE_UI` null) đã chứng minh trên commit: sạch 4/4, bắt cả 2 mutation. Test-only, **không chặn D**.
- **A-M1 ĐÓNG**, **A-L1 ĐÓNG**. A2-L1: flake cold-start 15/17 lần đầu, 17/17 ×3 sau.
- Số đo trên commit: adapter 8 file **35/35**; 6 suite **92/92 ×3**; regression **111/111 ×3**.
- Chi tiết: [round2-task-a.md](round2-task-a.md)

## Task 2 Task B (`32bc557e` + `51929b55`) — **1 MEDIUM / 2 LOW**

- **B-M1 (MEDIUM, latent cho D)**: adapter **không dùng** `extraTools`/`extraToolHandlers` — `:306` vẫn gọi `getToolsForTurnWithRemote`; probe full pair ⇒ `request.tools` **không** có `office_roster`. D truyền cặp đúng mà quên nối `buildToolPayload` ⇒ handler chết im lặng, xanh hết.
- LOW-1 key-set `join(',')` va chạm; LOW-2 `extraTools` trùng nội bộ ⇒ 2 card.
- ĐẠT: parity **không** tautology (mutation phân nhánh shell ⇒ 6 fail); va chạm tên = lỗ hổng thật, `51929b55` ném `EXTRA_TOOL_COLLIDES_WITH_BASE` trước `runLoop`; `Object.hasOwn` chặn `__proto__`/`constructor`/`toString`; `getToolsForTurnWithRemote` không vỡ; tsc sạch.
- Số đo `51929b55`: `toolPayload` 12/12, `aiTools` 63/63, remoteTarget 1/1, McpToggle 1/1, adapter 35/35.
- Chi tiết: [task-2b-review.md](task-2b-review.md)

## Task 2 Task C (`16737906`) — **1 MEDIUM / 2 LOW**

- **C-M1 (MEDIUM)**: tắt hẳn `compactThreadContext` ⇒ chỉ 1/4 case fail; 3/4 xanh giả (case `keeps the current turn row…` pass vì seed 10 cặp ⇒ history rỗng dù sao; case Stop pass vì abort cũng tới từ `routeIntent`). Bản siết (thêm `history == []` + spy `compactThreadContext` ×1) đã chứng minh: sạch 4/4, tắt compaction ⇒ 3 fail. Không hạ assert.
- LOW-1 `inLoopCompaction` case mới là arithmetic, không khoá hằng `0.8`/`0.9` (mutation `0.8→0.5` ⇒ xanh) và không bắt `<` vs `<=`. LOW-2 chuỗi `contextWindowTokens` đứt ở `chatTurnRuntime.ts:446` (mutation xoá ⇒ 17/17 xanh).
- ĐẠT: P3 `catch {}` **không** nuốt Stop (compact nuốt từ trong `contextCompaction.ts:188-195`; Stop thắng nhờ checkpoint sync sau P3). Boundary test dùng `createdAt` tuyệt đối, không phụ thuộc tải (20/20 ×2).
- **Đề nghị nhỏ**: adapter P3 `catch {}` nên `logAiChatError` như HEAD (`AIChatDrawer.tsx:1613-1627`), hiện im lặng hoàn toàn.
- Chi tiết: [task-2c-review.md](task-2c-review.md)

## Task 2 Task A — review WIP cũ (snapshot 01:47, HEAD `4e0d5558`, chưa commit) — **1 BLOCKER / 1 MEDIUM / 2 LOW**

- **A-B1 (BLOCKER)**: `AIChatDrawerIsolation` 2 case (`never transmits a cancelled prelude…`, `keeps the replacement turn visible…`) ngầm định prelude NGOÀI slot. Đo: HEAD-test + HEAD-src 5/5 pass; HEAD-test + TaskA-src 0/5; TaskA-test 0/3. Sản phẩm **không** regression — re-anchor hold vào P1/P3 trong slot + nhả trước khi chờ payload ⇒ 17/17 ×2. Fix test-only.
- **A-M1 (MEDIUM)**: 13 checkpoint, nhưng guard test thiếu case cancel **giữa 4 resolver**.
- **A-L1**: `turnAdapter.golden.test.ts:24` import `GoldenCase` sai nguồn (fixture không export) — lỗi thật trên clean export.
- ĐẠT: 5 file Task D vắng mặt; Task 1 registry không đổi; mọi DB read trong `prepare(slot)`; golden capture 5 ca trên `4e0d5558` (harness chạy trên tree cũ 1/1) và **gate thật** (mutate 1 space ⇒ FAIL); graphiti ngoài standalone guard (mutation ⇒ FAIL); resolver nuốt lỗi ở shell (Rev 8b), adapter gọi thẳng; `text: promptText` sau slash-rewrite; guard `cr:ab` vs `cr:abc`.
- Chi tiết: [task-2a-review.md](task-2a-review.md) · checklist: [task-2-prep.md](task-2-prep.md)

## Task 2 — chuẩn bị (baseline `e211f5c4`, chưa có commit)

- [task-2-prep.md](task-2-prep.md): baseline R2-B1 (7 `raiseIfCancelled()` trong `prepareTurn`), R4-H1 (scope thật là `${scopeKey}:chat:${id}`; game hiện `conversation:ai-office-game`, **chưa có** `game:<teamId>`), golden prompt 4 drawer + 2 game (dùng `systemMessages`).
- `turnAdapter.ts`/`turnPrompt.ts` chưa tồn tại — rà ngay sau commit đầu tiên của Task 2.

## Round 7 (`e211f5c4`) — **ZERO**: 0/0/0/0

- `4926e1fd` poll 1500→500ms: mutation `handleSendTurn` **vẫn FAIL** trong 500ms; 0 dòng `expect(` đổi. LOW đã-biết-và-chấp-nhận (phụ thuộc thời gian prelude, có `ponytail:` ghi trần) — **không chặn push**.
- `e211f5c4` `configure({asyncUtilTimeout:5000})` trong `AIChatDrawer.test.tsx:28`, file-scope, `tests/setup.ts` không đổi; cùng liều với GroundedWiring + tiền lệ `TeamWorkspaceReceipts`.
- Đo `/tmp/rev-r8` không shim: 6 suite 92 **92/92 ×3**; regression 111/111.
- Diff range 2 file +11/−4, 0 skip/only/todo, 0 assert nới.
- Chi tiết: [round7.md](round7.md)

## Round 6 (`89400fd4`) — **1 finding**: 0/0/0/1 LOW

- `d6569db5` bounded 1.5s window cho refinement: **đúng hướng** — mutation `handleSendTurn` ⇒ FAIL đúng, hoàn nguyên 17/17. Có `ponytail:` ghi trần.
- `89400fd4` live region sr-only: geometry **khớp** `AriaLiveRegion.tsx`; `role=status`/testid giữ nguyên; test cũ 19/19 + 17/17 pass; không test nào assert visibility ⇒ không xanh giả.
- **LOW-1**: ca pass **luôn** tiêu 1511ms (đo instrument) cho 1 assert âm; không có cách rẻ hơn nếu không refactor seam (spy trực tiếp boundary). Chấp nhận, không chặn.
- 6 suite gộp `/tmp/rev-r7`: **87/87**. Bộ coordinator 92 vì khác danh sách file harness, không mất test.
- Diff range: 3 file (docs, CSS-only widget, test +12), 0 skip/only/todo, 0 `expect(` bị đổi.
- Chi tiết: [round6.md](round6.md)

## Round 5 (`5eea0fa5`) — **1 finding**: 0/0/0/1 LOW

- BLOCKER R4 (candidate + refinement chip) **ĐÓNG**: khôi phục đúng 2 case; chứng minh bằng mutation — no-op wiring fail, gửi label thay id fail, refinement no-op fail.
- MEDIUM R4 (flaky gộp) **ĐÓNG**: `configure({asyncUtilTimeout:5000})` file-scope (tiền lệ `TeamWorkspaceReceipts.test.tsx:3`), 6 suite gộp **87/87 ×3** trên clean export, không shim.
- LOW R4 (assert âm `grounded-bubble`) **ĐÓNG**: đếm chênh lệch đúng vì fixture seed sẵn card SEED_ONLY.
- **LOW-1 (mới)**: case refinement assert `not.toHaveBeenCalled()` ngay sau khi composer nhận label ⇒ không bắt được auto-send trong vài tick; thêm `await new Promise(r=>setTimeout(r,0))` (đo: chèn thì FAIL đúng).
- Số test: 30+17+6+14+19+6 = **92** ✔ khớp coordinator. Harness automation-tester 87 vì đổi `AIChatDrawer` ↔ `ChatMessageBubble`+`Notification` — không mất test.
- Chi tiết: [round5.md](round5.md)

## Round 4 FINAL (dọn đêm `abac68b4`..`5bc4abdd`) — 1 BLOCKER / 0 HIGH / 1 MEDIUM / 1 LOW

- **BLOCKER**: 2 test của hành vi **còn sống** bị xoá — candidate chip (`ChatMessageBubble.tsx:760` → `onCandidateSelect`), refinement chip (`:771`). Drawer nối live (`AIChatDrawer.tsx:2110-2123`), probe trên HEAD pass cả 2. Doc implement-worker xếp nhầm vào dead code ⇒ thêm lại.
- **MEDIUM**: GroundedWiring dialog mới flaky khi gộp (`:402,444,519`, `findBy` timeout 1s). Gộp 3 lần: 82/3, 83/2, 85/0; +`asyncUtilTimeout:5000` → 85/85 ×3. Tổng 6 suite **85** test (không phải 64).
- **LOW**: thiếu assert âm `grounded-bubble` ở case "manually typed message".
- Đúng: dead-code gỡ test (executeGroundedTurn 0 call site, runGroundedTurn bỏ bởi `38fcd9ed` trước wave, routedScope/clarify chỉ writer rỗng); Budget `12,000` (file không đổi từ `545c5404`); bug `onFreshLookup` (test fail khi xoá fix); Bubble 6 arg; `36674aac` siết notification/V3/retry-fail/draft.
- **REVIEW ROUND 4 = CHƯA SẠCH.**
- Chi tiết: [round4.md](round4.md) · `.planning/.../REVIEW-ROUND4.md`

## Round 2 — phải sửa trước accept

1. **R2-H1 (HIGH)** `aiOfficeGameChat.ts:190-193` — `options.onToolEvent` spread **sau** `createGameTurnDeps` ⇒ ghi đè bộ đếm `gameRunningToolIds`; production (`AIOfficeGame.tsx:1020`) luôn truyền option ⇒ Stop game **vẫn không** `cancelToolCall`. Test mới không bắt vì gọi không option. Fix: compose tracker + option.
2. **R2-M1 (MEDIUM)** `AIOfficeGame.tsx:359-366` — game còn `subscribeView` (full view state) ⇒ re-render mỗi token (C-M1 chỉ sửa drawer). Fix: dùng `subscribeUiSignal`, mang `toolEvents` vào signal.
3. **R2-M2 (MEDIUM)** `AIChatDrawer.tsx:1436-1454` — `drawerViewIdsRef` chỉ nạp trong `handleSendTurn`, rỗng sau remount ⇒ gõ "có" không resolve card đang park, rơi xuống gửi tin mới. Fix: nguồn alias `durableTabs`/`viewsOf`.
4. LOW: R2-L1 thiếu test hai-owner "Dừng tất cả"; R2-L2 DESIGN §C-test #1 (queue khi streaming) không đạt được từ UI; R2-L3 chỉ-game-turn không có indicator; R2-L4 biểu thức dedupe thừa.

## Verify

`aiOfficeGameChat` + `conversationRuntimeRegistry` + `approvalConflict` + `chatTurnTeardown` → **44/44**. Drawer/Widget/Indicator/TeamWorkspace tests **không chạy được** do `src/components/ui/form.tsx` foreign WIP (uncommitted, không phải wave). tsc chỉ lỗi `form.tsx`; scoped eslint sạch.

## Mục lục

- [task-a.md](task-a.md) · [task-b.md](task-b.md) · [task-c.md](task-c.md) · [task-d.md](task-d.md) · [task-e.md](task-e.md) · [round2.md](round2.md) · [round3.md](round3.md) · [round2-task-a.md](round2-task-a.md) · [task-2b-review.md](task-2b-review.md) · [task-2c-review.md](task-2c-review.md) · [task-2d-review.md](task-2d-review.md) · [task-2d-rereview.md](task-2d-rereview.md) · [task-2e-review.md](task-2e-review.md) · [task-3.1-review.md](task-3.1-review.md)

## Task 3.1 (đang thiết kế) — DLP cho đường ghi team/office

Coordinator đo: choke point duy nhất cho `teamMessages` là `teamEventLog.ts:163`; `chatMessages` team
có 5 site (`saveTeamMessage:169`, `:236` dualWrite, `:294` runtime, `report:422`, `supersede:450`).
3 cái bẫy đã ghi backlog để anh rà khi có hash:
1. `dualWriteTeamMessage` truyền raw `input.content` cho log ⇒ chat row và log row sẽ **khác nhau**
   nếu chỉ gate một bên. Test phải assert `chat.content === log.content`.
2. Runtime seam (`teamRunCoordinator.ts:1866`) có **HAI** nhánh — CORRECTED after review:
   `isDispatchedReport` -> `innerSaveMessage` (gated) + `appendProjectionInTransaction(row.content)`;
   nhánh còn lại (`:1907`) -> `saveRuntimeTeamMessage(input)` với `input.content` **RAW**. Nhánh thứ
   hai chưa được gate trước `d8eef052`, worker đã thêm mask vào chính `saveRuntimeTeamMessage`.
3. `supersedeTeamMessage` `put` lại row cũ ⇒ **không** sanitize lại.
