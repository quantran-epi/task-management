# coordinator — INDEX

Cập nhật: 2026-12-01 04:40 · Branch `pre-v1.6-baseline` · Coordinator session: `task-management-67`

## Uỷ nhiệm đêm (từ sếp 951666571)

Làm tới production ready, tự quyết, không hỏi, sáng mai xem kết quả. Chi tiết `.workspace/coordinator/night-run.md`.

## Trạng thái

- **Task 1 — ACCEPTED + PUSHED** (`3e8d1cd8`).
- **Task 2 — XONG, PUSHED** (`c8497be8`, 15 commit `4e0d5558..c8497be8`). Game shell dùng cùng engine/DLP/prompt với drawer.
- **Task 3 — XONG + xác minh, CHƯA PUSH** (8 commit `d8eef052..a5424a6d`):
  - `d8eef052` Task 3.1 — DLP gate đường ghi team/office (4 creation site + choke point `buildTeamMessageRow`)
  - `a5ec3670` docs cách mutation đúng cho test hai-projection
  - `20545a80` + `8d8b4b35` Task 3.2 — UI game shell (Clear disabled nhìn thấy, tooltip antd, nhãn Việt; sửa lỗi grid 4 track/5 area)
  - `c8be2a8a` docs — định nghĩa lại Task 3 (writer một cửa), tách Task 4
  - `ac55ef72` Task 3.3 — header 2 hàng ≤560px (tên nhóm 2.25px → 150px)
  - `778301f1` Task 3.4 — ImportPreviewModal 3 trạng thái loại trừ + envelope không "N/A" + nhãn Việt
  - `a5424a6d` Task 3.5 — `saveRuntimeTeamMessage` gate `generatedFiles[].content` + `grounding`; copy TOO_OLD đúng nghĩa; 3 test cũ cập nhật
- **Task 4 (team → registry)** — CỐ Ý KHÔNG LÀM. Handoff: [handoff-task4.md](handoff-task4.md). Phải chốt scheduler bị registry THAY hay BỌC trước.
- Verify rev cuối trên cây sạch (`git archive a5424a6d`): 184/185, fail duy nhất `officeBackup` (pre-existing, pin stale từ `828ce9a6`).

## Backlog (không làm trong wave)

`.workspace/coordinator/backlog.md` — dead grounded surface, 2 test schema stale, `--danger` 4.42:1, shim vitest, candidate chip gửi `sectionAnchor`, Notification flaky 1 lần.

## Mục lục file chi tiết

| File | Nội dung | Cập nhật |
|---|---|---|
| [night-run.md](night-run.md) | Uỷ nhiệm đêm, DoD, ràng buộc, bảng đóng DoD | 2026-12-01 |
| [backlog.md](backlog.md) | Việc tách riêng sau wave | 2026-12-01 |
| [MORNING-REPORT.md](MORNING-REPORT.md) | Báo cáo sáng cho sếp | 2026-12-01 |
| [handoff-task4.md](handoff-task4.md) | Task 4 — điều kiện tiên quyết | 2026-12-01 |
| [task3.1-dlp-team-design.md](task3.1-dlp-team-design.md) | Design Task 3.1 | 2026-12-01 |

## Bước tiếp theo

1. Đủ code-reviewer Round 6 + Mốc 4 sạch → commit docs checkpoint → **push** Task 1.
2. Báo Telegram mốc Task 1 accepted.
3. Thả implement-worker vào Task 2 Task A (golden capture TRƯỚC refactor).

## Chặn đã bắt trong Task D (02:50)

| # | Vấn đề | Xử lý |
|---|---|---|
| D-1 | `scanOutboundUserText` là **stub trả `[]`** (`dlpScanner.ts:398`, commit `d34e25b5`) ⇒ DLP gate nếu dùng = no-op giả | Chốt dùng `scanField`; DESIGN Rev 9c |
| D-2 | `OutboundFieldType` union đóng, không có `chat_*` | Mở rộng additive |
| D-3 | Rule conn-string `scheme://user:pass@host` **chưa tồn tại** | Viết mới + 2 test 2 chiều |
| D-4 | `redactRanges` nếu không truyền `replacementHint` ⇒ conn-string mask sai | Đã thêm `replacementHint` vào `DlpFinding`; tự verify PAN/conn/password/URL âm |
| D-5 | `models.ts:257` comment bị ghép rác | Bắt worker khôi phục |
| D-6 | **Import cycle** `turnAdapter → aiOfficeGameChat → turnAdapter` khi port game | Chốt tách module lá `runtime/gameRoster.ts` (worker xác nhận) |
| D-7 | Parity "hai call site tình cờ giống" | Drawer P6 **và** game đều qua `buildToolPayload` |

Verify độc lập của coordinator trên working tree: `schemaV33 + validateBackup` 45/45; `toolPayload+golden` 19/19; `GroundedWiring+groundedTurn+backupChatGrounding` 87/87; `chatRepo*+history+office` 37/37; temp integration test (PAN/conn mask trên row thật + `ThreadMissingError`) pass rồi xoá.

## Verdict code-reviewer (03:10)

- **Task B — `32bc557e`+`51929b55`: 0 BLOCKER / 0 HIGH / 1 MEDIUM / 2 LOW.**
  - B-M1 (MEDIUM, latent): adapter nhận `extraTools` nhưng **không quảng bá** trên `32bc557e`; key-set check bị bỏ qua ở nhánh handler-only. → đóng trong Task D.
  - B-LOW-1: key-set so `join(',')` va chạm được. B-LOW-2: `[roster, roster]` ⇒ 2 card. → worker fix.
  - ĐẠT: parity không tautology (mutation `game => base.slice(0,3)` ⇒ 6 test fail); va chạm tên ném trước `runLoop`; `Object.hasOwn` chặn `__proto__`/`constructor`/`toString`.
- **Task C — `16737906`: 0/0/1/2.**
  - C-M1 (MEDIUM): 3/4 case compaction vẫn xanh khi adapter **bỏ hẳn** `compactThreadContext`. Reviewer đo bản siết ⇒ mutation FAIL đúng chỗ, 4/4 xanh. → worker siết.
  - C-LOW-2: xoá dòng forward `contextWindowTokens` ở `chatTurnRuntime.ts:446` ⇒ 17/17 vẫn xanh. → worker thêm case fake-deps.
  - C-LOW-1 (0.8/0.9 không khoá) chấp nhận làm trần đã ghi.

## Task D — danh sách chặn bổ sung (03:30)

| # | Vấn đề | Trạng thái |
|---|---|---|
| D-8 | Game transcript **không restore** từ DB khi mount (`gameThreadId` chỉ set trong `sendGameChat`) | Yêu cầu `refreshGameHistory()` theo phase |
| D-9 | History gửi model từ React state, adapter P4 đọc DB ⇒ 2 nguồn lệch | Chốt **DB là nguồn duy nhất**, re-read theo phase (running/idle), **không** dedupe theo content (DLP mask làm content khác nhau) |
| D-10 | Channel attribution sau reload: row không có channel | Dùng `agentId` có sẵn ở request (directed: `agentId/agentName/agentKind:'employee'`), broadcast = mọi row; **không** set `messageKind` |
| D-11 | `ImportPreviewModal` thiếu nhánh "app mới hơn" (§5.4) | Yêu cầu thêm Alert khi `envelope/schemaVersion` |
| D-12 | `aiOfficeGameFlowV3.test.ts:95` còn pin `clearGameTeamTranscript`; `aiOfficeGameUx.test.ts` 7 refs `compactChatHistory` | Yêu cầu đổi |
| D-13 | Clear button không `disabled` khi turn chạy + tooltip sai ("teamMessages") | Yêu cầu sửa |
| D-14 | 9 test file mới thiếu (gameChatPersistence, chatDlp, chatDlp.structure, clearGameThread, chatRepoThreadGuard, gameContexts, rosterGame, backup round-trip, schemaVersionCompat) | Yêu cầu viết |
| D-15 | 5 fail `aiOfficeGameChat.test.ts` do fake `db = {}` quá mỏng (P1 `chatThreads.get` undefined) | Yêu cầu dùng `TaskPlannerDatabase` + fake-indexeddb + seed thread |

tsc hiện **chỉ còn `form.tsx`** (foreign). Adapter/toolPayload/roster 3 file test xanh (29 pass).

## Verify độc lập Task D — 02:45

| Suite | Kết quả |
|---|---|
| `turnAdapter.test/guard/compaction` | 18/18 |
| `aiOfficeGameChat.test` | 12/12 (5 fail cũ hết) |
| `aiOfficeGameFlowV3 + gameChatPersistence + chatDlp` | 21/21 |
| `turnAdapter.gameContexts` | 6/6 |
| `toolPayload` (B-LOW-1 + B-LOW-2 mới) | 14/14 |
| `AIChatDrawerIsolation` (re-anchor + configure 5s) | 17/17 |
| `chatDlp.structure` (sau fix regex + 5 comment ponytail) | 3/3 |
| `tsc --noEmit` | chỉ `form.tsx` foreign |

Còn thiếu: `clearGameThread.test.ts`, `chatRepoThreadGuard.test.ts`, `turnAdapter.rosterGame.test.ts`, `backup/gameThreadRoundTrip.test.ts`, `backup/schemaVersionCompat.test.ts`.

## Sự cố đĩa đầy (02:45)

`/System/Volumes/Data` 100%, còn **281MB** — test bắt đầu fail `no space left on device`. Nguyên nhân: **45 dir `/tmp/rev-*` × ~168MB** (export `git archive` của reviewer). Đã xoá (giữ `/tmp/rev-head`) ⇒ **3.5GB**. Luật mới cho mọi session: `rm -rf` export ngay sau khi xong, symlink `node_modules`, `df` trước mỗi run.

Không đụng worktree của sếp: `.claude/worktrees/261121-agent-developer-worktree` (3.9GB), `worktrees/team-chat-stall-reply-style`, `task-management-integration`, `tele-ai-orchestrator`.

## UAT đợt 1 — PASS trên `51929b55` (02:51)

- Sự cố đĩa làm **hỏng 2 run**: (1) `ENOSPC` khi ghi `t5-*.png`; (2) worktree bị xoá + checkout cụt (`src/` mất) ⇒ mọi `page.goto` lỗi, t0 `SecurityError: Indexed DB denied`. Run cụt **đã vứt**, 4 ảnh `*-error.png` đã xoá.
- Run cuối 02:49–02:51: **t0/t1/t1b/t2/t5/t8 = 6/6 PASS**, `pageErrors: []`.
- 6 suite **92/92 ×3**; regression **111/111** rồi **110/111** — fail đúng flake pre-existing `keeps a composer draft per tab` (có trên `e211f5c4`).
- Guard mới ở runner: `df < 3GB ⇒ exit 3`, kiểm `src/` sau `worktree add`, `worktree prune`.
- ⇒ **A+B+C sạch trên rev `51929b55`.** Đợt 2 (D+E) chờ hash.

## Task D — COMMITTED `22352dd8` (02:56)

45 file, +2386/−362. Coordinator tự verify trên cây đã commit:
- `tsc --noEmit` ⇒ chỉ `form.tsx` (foreign).
- 12 file Task D ⇒ **106/106 pass**.
- eslint 6 path ⇒ sạch.
- Cycle: **6 pre-existing**, không chuỗi nào chứa module AI engine mới.
- Engine abort theory: `ThreadMissingError` rơi vào `catch` của `chatTurnRuntime.ts:716` ⇒ `classifyTurnError` ⇒ phase `error`, không crash; `drainPersistence` `.catch(() => {})`.

Giao: code-reviewer rà 7 mục (`task-2d-review.md`), automation-tester đợt 2 UAT (DLP canary, backup v16, persistence reload, clear/cascade), implement-worker **Task E** (tests-only).

## Xác nhận cơ chế sau commit D (tự đọc code `22352dd8`)

- `createGameTurnDeps` **không** override `saveMessage` nữa ⇒ dùng `createDefaultChatTurnDeps(db)` = `chatRepo.saveMessage` ⇒ **DLP gate + ThreadMissingError áp cho game**. Đây là điểm mấu chốt của "một cửa ghi"; nếu ai sau này override để "game tự lưu state" là mở lại lỗ DLP.
- Engine: `ThreadMissingError` ⇒ `classifyTurnError` ⇒ phase `error` (`chatTurnRuntime.ts:716-726`), không crash; `drainPersistence` nuốt lỗi (`.catch(()=>{})`) ⇒ Clear không treo.

## Việc thêm vào Task E (03:02)

`aiOfficeGameChat.gameToolsForTurn` = **đường dựng tool payload thứ hai** cho game (ngoài `buildToolPayload`). Production không dùng, chỉ test. Xoá để không ai vô tình bypass parity/allowlist/collision. Port assert nào còn giá trị (`capability.sshReady → ssh tools`) sang `toolPayload.test.ts` trước khi xoá.

## Task E — verify của coordinator (03:05)

- `gameToolsForTurn` **đã xoá** (`git grep` = 0); logic còn giá trị port sang `toolPayload.test.ts` (case "advertises the Oracle connector tools when the connector is ready") ⇒ không mất coverage, hết đường dựng payload thứ hai.
- `tests/ai/gameChatHistoryTools.test.ts` (5 case): game thread chỉ trả row game, team thread không trả row game (cùng `entityId` = bẫy), `read_chat_turn` từ chối turn khác thread, trả content đúng thread, `buildToolPayload` không append history tools lần hai.
- Queue case trong `aiOfficeGameChat.test.ts`: 2 submit ⇒ 1 chạy + 1 queued, thứ tự `tin một` → `tin hai`, `queuedCount` 1→0, 2 row user đúng thứ tự.
- Coordinator chạy: `gameChatHistoryTools + toolPayload + aiOfficeGameChat` = **33/33**; `tsc` chỉ `form.tsx`.

## Đĩa — xử lý lần 2 (03:10)

Còn 2.7GB ⇒ nguy cơ chặn UAT (guard của tester: `df < 3GB ⇒ exit 3`). Đã giải phóng:
- `node_modules/.vite` 61M, `~/Library/Caches/node-gyp` 62M, `brew cleanup -s` 79M, `pip cache purge` 54M.
- **`<worktree 261121>/src-tauri/target` 3.7GB** — kiểm trước khi xoá: no `cargo`/`rustc` process, có `CACHEDIR.TAG`, source worktree mtime 21-11, tái sinh bằng `cargo build`. **Báo sếp trong báo cáo sáng.**

Kết quả: **5.9GB** trống.

## BUG THẬT do UAT đợt 2 bắt (03:15) — PAN nuốt dấu cách

Row thật: input `thẻ 4111111111111111 và oracle://scott:tiger@db1:1521/XE` ⇒ row `thẻ 411111••••••1111và oracle://•••:•••@db1:1521/XE`.

Nguyên nhân: `dlpScanner.ts:117` `PAN_CANDIDATE_REGEX` capture **có thể kết thúc bằng separator**; `:244` span = `captured.length` gồm space cuối; `maskPan` strip non-digit ⇒ mất space.

Fix: trim trailing separator khỏi `endOffset` (không sửa `maskPan`). Test: assert **nguyên chuỗi** có space; ca PAN có separator giữa; ca âm URL.

**UAT đợt 2 còn lại đều PASS**: game persistence reload (2 row đúng thread, team thread sạch), clear theo scope, `deleteTeam` cascade gọi thật, backup v16 qua UI (999 ⇒ Alert không bảng lỗi; 15 ⇒ nhận), 6 suite 92/92 ×3, regression 111/111 ×2, `pageErrors: []`.

## Head & commit chain (03:25)

```
be7608e8 docs(261201-t2a): bảng commit D/E/FIX trong implement-worker INDEX
a9395804 fix(dlp): không nuốt separator sau PAN khi mask chat        ← FIX từ UAT đợt 2
33f2d23b docs(261201-t2a): Task 2 A–E kết quả + trạng thái phase 2
43ab0466 test(ai-engine): history/search + queue cho game thread      ← Task E
22352dd8 feat(ai-persist): game transcript + DLP + port + backup v16 ← Task D
51929b55 fix(ai-engine): payload từ chối va chạm tên base             ← B follow-up
16737906 refactor(ai-engine): compaction engine-owned                 ← Task C
32bc557e feat(ai-engine): tool payload parity                          ← Task B
6db3a8e4 refactor(ai-engine): turnAdapter cho drawer, golden           ← Task A
```
Coordinator verify: `chatDlp + chatDlp.structure + dlpScanner` 30/30; `tsc` chỉ `form.tsx`.
Chờ: verdict D, E; UAT canary lại trên `a9395804` + đợt E; rồi push.

## FIX DLP — `595859eb` (03:20) + follow-up đang chạy

`595859eb` `fix(dlp): chỉ mask text khai báo, giữ nguyên định danh grounding` — 6 file, +287/−69.
Coordinator verify độc lập: scope đúng 6 file; `tsc` chỉ `form.tsx`; 6 suite scoped **47/47**;
`sanitizeGrounding(valid)` ⇒ `safeParse true`, `documentId`/`snapshotId`/hash byte-identical.
D-B1 / D-H1 / D-M1 / D-M2 / E-LOW **đóng**.

**Follow-up phát hiện (coordinator tự tìm, chưa ai nêu):** doc comment `chatDlp.ts:79-81` khẳng định
`conflicts[]/paths[]/coverage[]/stageDiagnostics[]` "carry no free text at all" — **sai**:
`PersistedConflictGroupSchema.scopeProof` → `ScopeProofSchema.environment`/`.version`
(`retrievalProtocol.ts:311`, max 32) là free text render ở `ScopeVariationCard.tsx:79-80`,
`GraphPathCard.tsx:373-374`. 32 ký tự vừa đủ chứa PAN 16 số.

Thêm 2 field free-text chưa mask: `entities[].canonicalName` (render `SeedEntityCard.tsx:57`,
Telegram `telegramHeadlessWorker.ts:444`, input `AIChatDrawer.tsx:1944`) và
`citations[].setMemberships[].setName` (`SourcesPanel.tsx:287`). Mask an toàn vì card key là
`${snapshotId}:${urn}`, không phải name.

Đã giao worker 3 việc: mask 3 chỗ đó (nullable → `maskedOrNull`), sửa doc comment sai, test khoá 2 phía.

## `ca5f07df` (03:55) — 3 field free-text + D-B2

2 file (`chatDlp.ts` +96, `chatDlp.test.ts` +104). Coordinator verify độc lập: `tsc` chỉ `form.tsx`,
6 suite scoped **50/50**. Đọc code xác nhận: `masked(text, max)` slice SAU mask; max đúng từng
field; `maskedOrNull` giữ null; id/urn/factKey/conflictId không chạm; doc comment đã sửa.

Tự kiểm 2 nguồn max: `canonicalName` max 200 = biên schema thật
(`PersistedEntityRefSchema.canonicalName`); `setName` nguồn là `DocumentSet.name` (UI cắt 122 ở
`DocumentSetForm.tsx:382`) và `PersistedCitationSchema` không có `.max()` ⇒ clamp 200 không bao giờ
cắt dữ liệu thật.

## Còn 1 chỗ nữa (test-only) — GATED list nói dối

`tests/services/ai/chatDlp.test.ts:317` `GATED = ['content','agentName','generatedFiles','grounding']`
nhưng D-M2 đã bỏ mask `agentName` ⇒ danh sách tự mâu thuẫn và case "probe every GATED slot" không
chứng minh gì cho `agentName`. Giao worker sửa test-only, sẽ là hash cuối để push.

## `17169832` (04:10) — rev cuối, và probe e2e D-B2 của coordinator

`17169832` test-only (`chatDlp.test.ts` +21/−9): `GATED` bỏ `agentName`, `agentName`/`alt` sang
NOT_FREE_TEXT có lý do, probe đặt **secret thật** vào 2 nhãn đó rồi assert nguyên vẹn.

Coordinator tự chứng minh răng: thêm lại `maskChatText` cho `agentName` trong `saveMessage`
⇒ case `classifies every ChatMessage key…` **FAIL**; restore ⇒ xanh. Trước đó test này **xanh cả
khi over-mask** — đúng lỗ đã bắt.

**Probe e2e của coordinator (throwaway, đã xoá)** — `coverageWarnings[0]` đúng 300 ký tự chứa PAN13
`4111111111101`, đi qua `saveMessage` thật + `TaskPlannerDatabase` + `fake-indexeddb`:
```
STORED len 300  raw? false  masked? true
PARSE ok? true
BACKUP valid? true   errors []
```
⇒ D-B2 đóng ở tầng repo + backup, không chỉ ở unit test.

**8 suite scoped: 68/68** (`chatDlp`, `chatDlp.structure`, `chatRepoThreadGuard`, `gameChatPersistence`,
`gameThreadRoundTrip`, `toolPayload`, `gameChatHistoryTools`, `aiOfficeGameChat`).
`tsc` chỉ `form.tsx` (foreign). Working tree src/tests **chỉ** còn `form.tsx`. Đĩa 5.4GB.

## CODE-REVIEW ROUND 8 — verdict `17169832`: 0 BLOCKER / 0 HIGH / 0 MEDIUM / 2 LOW

File `.workspace/code-reviewer/task-2d-rereview.md`. Xác nhận trong code: truncate-sau-mask (có răng),
max-đúng-field (code đúng, **test chưa khoá**), phía âm byte-identical, spread giữ toàn bộ field
optional. E2E qua `saveMessage → updateChatMessageGrounding → validateBackupPayload` = `valid:true`.

2 LOW (test-only) đã giao worker cùng commit PAN.

## CODE-REVIEWER BẮT ĐƯỢC 1 BUG THẬT NGOÀI WAVE — và tôi xác nhận nó nằm TRONG wave

`PAN_CANDIDATE_REGEX` consume `[^\d]` prefix ⇒ `"số thẻ 1 4111111111111111"` capture 17 chữ số ⇒
Luhn fail ⇒ không mask, và `exec` đã nhảy qua PAN thật nên không thử lại từ đầu sạch. Đo trên
`maskChatText` (probe của coordinator):
```
LEAK   "số thẻ 1 4111111111111111"
LEAK   "v1 4111111111111111"
LEAK   "a1 4111111111111111"
LEAK   "14111111111111111"
masked "số thẻ 4111111111111111" · "mã …" · "x…" · ":…" · "(…)" · "[…]" · "#…"
```
Hậu quả: user gõ "số thẻ **1** 4111…" ⇒ PAN raw vào IndexedDB **và** backup. Fix = `lastIndex`
back-off (KHÔNG đổi regex, KHÔNG nới Luhn), kèm test âm chống over-mask. Đang chạy, sẽ là rev push.

## `bf5a344e` (04:35) — PAN retry, và 2 fixture âm SAI

Fix đúng: `lastIndex = match.index + 1` khi Luhn fail && `digitsOnly.length > 13`. Coordinator probe:
`"số thẻ 1 <PAN>"` → `"số thẻ 1 411111••••••1111"`; `"v1 <PAN>"`, `"a1 <PAN>"` cũng mask;
`'1'.repeat(400)` → ms=0, unchanged (không treo).

**Fixture âm của worker không Luhn-clean** (code-reviewer cảnh báo trước, coordinator đo lại xác nhận):
- `14111111111111111` có cửa sổ `start=1 len=16` = `4111111111111111` ⇒ Luhn PASS.
- `4111111111111112` có cửa sổ `start=3 len=13` = `1111111111112` ⇒ Luhn PASS.
Test vẫn xanh nhưng vì `^` chỉ khớp index 0 và mọi vị trí sau là chữ số nên regex không có
`[^\d]` để consume ⇒ xanh sai lý do (răng giả).

Fixture thật (coordinator tự tìm, mọi cửa sổ 13–19 mọi offset đều fail): `14111111111111113`,
`4111111111110000`, `1411111111111`. Đã giao worker sửa test-only + assert byte-identical.

## `c8497be8` (04:50) — rev push, fixture âm đã đúng

1 file test. 2 fixture giả (`14111111111111111` có cửa sổ Luhn-pass start=1 len=16;
`4111111111111112` có start=3 len=13) → thay bằng `14111111111111113` / `4111111111110000` /
`1411111111111`; comment ghi tiêu chí chọn; thêm assert byte-identical nên over-mask cũng đỏ.

Coordinator verify độc lập: 8 suite scoped **83/83**, `tsc` chỉ `form.tsx`. Tree sạch (chỉ `form.tsx`
foreign, sha1 `88b2493…`).

## Commit chain sẽ push (15 commit, `git log origin/pre-v1.6-baseline..HEAD`)
```
c8497be8 test(dlp): fixture âm không cửa sổ Luhn
bf5a344e fix(dlp): retry PAN sau capture quá dài          ← leak PAN thật
17169832 test(dlp): GATED khớp D-M2
ca5f07df fix(dlp): 3 field free-text + không vượt max      ← D-B2
595859eb fix(dlp): mask theo khai báo, giữ định danh        ← D-B1/D-H1
be7608e8 docs(261201-t2a): bảng commit D/E/FIX
a9395804 fix(dlp): không nuốt separator sau PAN
33f2d23b docs(261201-t2a): Task 2 A–E kết quả
43ab0466 test(ai-engine): history/search + queue game
22352dd8 feat(ai-persist): game transcript + DLP một cửa + v16
51929b55 fix(ai-engine): payload va chạm tên base
16737906 refactor(ai-engine): compaction engine-owned
32bc557e feat(ai-engine): tool payload parity
6db3a8e4 refactor(ai-engine): turnAdapter drawer + golden
51929b55 … (đủ 15 dòng: `git log --oneline origin/pre-v1.6-baseline..HEAD`)
```

## Diff audit trước push (15 commit, `origin/pre-v1.6-baseline..HEAD`)

- Không có `password`/`passphrase`/token literal trong diff. 2 hit `authType: 'password'` chỉ là enum
  giá trị form SSH.
- 1 `console.log` trong diff: `drawerPromptHarness.test.ts` `[golden] wrote …` — chỉ chạy khi
  `CAPTURE_DRAWER_PROMPT=1` (regenerate fixture), có `eslint-disable no-console`. Giữ.
- Không `TODO`/`FIXME`/`HACK` mới.

## Golden prompt: 7/7 — nhưng CHỈ trên cây sạch, không trên working tree

Trong working tree `tests/ai/turnAdapter.golden.test.ts` **fail to load**:
`Failed to resolve import "./native/classNames" from "src/components/ui/form.tsx"` — đó là
`form.tsx` **foreign WIP của session khác**, không phải lỗi của wave. Bằng chứng: `git show HEAD:src/.../form.tsx`
**không** có dòng import đó; chỉ working tree có.

Verify trên export sạch `git archive HEAD -- src tests …` (17MB) + `cp -al node_modules` +
symlink `knowledge-server` (thiếu nó thì `groundedTurn.ts:39` không resolve):
```
tests/ai/turnAdapter.golden.test.ts  7 passed
```
Kèm trước đó trên cây thật: `turnAdapter.gameContexts` + `turnAdapter.rosterGame` + `validateBackup`
+ `gameThreadRoundTrip` = **58/58**. Export đã `rm -rf`.
**Lưu ý cho lần sau:** `knowledge-server` phải symlink vào export, nếu không mọi suite chạm
`groundedTurn` sẽ fail giả.

## Trạng thái 05:05 — chờ 2 kết quả cuối để push

- **code-reviewer**: đang rà `c8497be8` (mixed verdict round 8 = 0/0/0/2 LOW; 2 LOW đã đóng ở `bf5a344e`).
- **automation-tester**: đang chạy `uat/t14-grounding-dlp.mjs` 12 bước trên `c8497be8`. Tester tự sửa
  1 lỗi harness của chính họ (fixture team/employee không phải UUID ⇒ `validateBackup` reject) —
  lỗi harness, không phải app.
- Coordinator: 8 suite scoped **83/83**, golden **7/7** trên cây sạch, `tsc` chỉ `form.tsx`,
  diff audit 15 commit không secret, tree sạch.
- **Backlog mới, quan trọng cho báo cáo sáng:** đường ghi **team/office** (`teamTranscriptRepo.ts`
  5 site) vẫn **bypass DLP gate** — tức tin nhắn agent chứa PAN vào `chatMessages` **và**
  `teamMessages` dạng raw, và cả hai đều vào backup. Đây là lỗ DLP **duy nhất còn lại** của wave,
  và đúng là lý do Task 3 ("team về một cửa ghi") tồn tại. Không vá lẻ (sẽ tạo cửa ghi thứ hai —
  thứ structure test cấm); fix đúng = route team writer qua `chatRepo.saveMessage` ở Task 3.

## 6-suite trên HEAD `c8497be8` — 92/92 (cây sạch)

Working tree: 5/6 suite **fail to load** vì `form.tsx` foreign WIP (import `./openidea/Input.module.css`
+ `./native/classNames` không tồn tại ở HEAD). Không phải lỗi wave.

Trên export sạch (`git archive HEAD -- src tests …` + `cp -al node_modules` + symlink
`knowledge-server`, 881MB nhưng hardlink):
```
AIChatDrawer + GroundedWiring + Retry + ActiveAiTurnIndicator + AiChatWidget + aiOfficeGameFlowV3
Test Files 6 passed · Tests 92 passed
```
Khớp đúng con số "6 suite = 92" của Task 1. Export đã `rm -rf`.

## CODE-REVIEW ROUND 9 — verdict `c8497be8`: 0 BLOCKER / 0 HIGH / 0 MEDIUM / 2 LOW → **PUSH ĐƯỢC**

File `.workspace/code-reviewer/task-2d-rereview.md`. Reviewer verify độc lập fixture bằng script Luhn
riêng; xác nhận retry có răng 2 chiều; xác nhận **team/office bypass là Task 3, không phải regress
của wave** (đo: diff `e211f5c4..HEAD` trên `teamTranscriptRepo.ts` = +5 dòng toàn comment, 0 logic).

2 LOW mới, **không chặn**, đã ghi backlog kèm phân tích:
- LOW-1: mutation `lastIndex = match.index` làm **treo 25s** chứ không đỏ — không test nào gác.
- LOW-2: PAN **dính liền** chữ số không separator vẫn lọt (`số thẻ 14111111111111111`). Tôi ghi rõ
  trong backlog: **đừng** implement kiểu "trượt mọi cửa sổ Luhn" — 19 số có hàng chục cửa sổ, mỗi
  cửa sổ ~0.5% Luhn-pass ⇒ sẽ mask cả ID số thường (over-mask tệ hơn leak). Chỉ retry ≤2 lần.

## 6-suite + golden + scoped trên HEAD
- 6-suite (AIChatDrawer/GroundedWiring/Retry/ActiveAiTurnIndicator/AiChatWidget/aiOfficeGameFlowV3)
  trên cây sạch: **92/92** — khớp Task 1.
- `turnAdapter.golden`: **7/7** trên cây sạch.
- 8 suite DLP/backup/toolPayload/game: **83/83** trên cây thật.
- Working tree chỉ fail `form.tsx` foreign — **không** phải lỗi wave (HEAD không có import đó).

## Task 3.1 — điều tra (05:25)

Hỏi architect A vs B + có mask `teamMessages.content` không.

**Phát hiện khi đọc code (chưa ai nêu):**
- `teamMessages` có **đúng 1** write site: `teamEventLog.ts:163` `appendTeamMessageRow`. Mọi đường team
  đều đi qua đó ⇒ choke point duy nhất ⇒ fix nhỏ được.
- Nhưng đường **runtime** (`teamRunCoordinator.ts:1866-1975`) install `saveMessage` gọi
  `innerSaveMessage` (= `chatRepo.saveMessage`, **đã gate**) rồi tự `appendProjectionInTransaction`
  với `row.content` ⇒ đường này **đã đúng**, vì `row.content` đã mask. Nếu fix tay vào đây là
  double-mask.
- Ngược lại `dualWriteTeamMessage:302` truyền `input.content` **raw** cho `appendTeamMessageRow` ⇒
  chat row và log row sẽ **khác nhau** nếu chỉ gate một bên. Rule: sanitize **một lần** ở đầu hàm,
  dùng cùng chuỗi cho cả hai; test assert `chat.content === log.content`.
- `supersedeTeamMessage:450` `put` lại row đã có ⇒ **không** sanitize lại (double-mask).

## PUSHED `c8497be8` (05:20)

`git push origin pre-v1.6-baseline` → `4e0d5558..c8497be8`. 15 commit lên origin.
Báo sếp qua Telegram outbox (chatId `5585571794`, đã drain: outbox 0 file).

Trước push đã tự verify: 6-suite **92/92** + golden **7/7** trên export sạch
(`/tmp/clean6`, đã xoá), 8 suite DLP **83/83** trên cây thật, `tsc` chỉ `form.tsx`,
diff audit 15 commit không secret, tree sạch.

Verification của code-reviewer round 9 (viết độc lập): **0/0/0/2 LOW**, xác nhận team/office bypass
là Task 3 chứ không phải regress của wave (diff `e211f5c4..HEAD` trên `teamTranscriptRepo.ts` = +5 dòng
toàn comment).

## Task 3.1 — CHỐT design, giao worker (05:50)

Architect Rev 9d chốt: (a) mask `teamMessages.content` (backup chứa cả 2 bảng ⇒ gate một bên là
đổi chỗ rò); (b) làm ngay, task riêng, không gộp Task D đã push.
Design doc: `.workspace/coordinator/task3.1-dlp-team-design.md`.

Điểm siết architect thêm: sanitize MỘT lần đầu hàm ở 3 creation site + `appendTeamMessageRow` tự gate
(choke point phủ đường log-only `appendMessage`); `supersede` không sanitize; đừng copy clamp của
grounding (TeamMessage.content không max); idempotence phải pin bằng test chứ không dựa vào đo.
Lưu ý architect verify: `TeamMessage.content = z.string()` **không max** (`backupSchemas.ts:900`).

Trần đã ghi: chỉ đóng leak về sau; row raw đã ghi trước đó không được làm sạch ⇒ backlog
"quét legacy team rows" để sếp quyết.

## UIUX R7 (Task 2 UI) — 1 HIGH / 1 MEDIUM / 2 LOW, KHÔNG ZERO

Rà trên `c8497be8` (Chrome thật, seed thật), file `.workspace/uiux-reviewer/261201-t2a-task-2.md`.

- **R7-H1 (HIGH)**: nút Clear disabled **không đổi một pixel** — đo `getComputedStyle` light+dark,
  y hệt bản bật (opacity 1, cursor pointer). Nguyên nhân: `.ai-office-game__chat-clear` không có
  `:disabled`; rule chung `.ai-office-game__chat-head button` đặt `cursor: pointer`. Các nút khác
  TRONG CÙNG FILE đều có `:disabled` (`:190`, `:234`, `:320`, `:645`) ⇒ thiếu cục bộ.
  Kèm **R7-L2**: `title` trần **không hiện** trên phần tử disabled ở Chrome ⇒ đúng lúc cần lý do nhất
  thì không có gì hiện.
- **R7-M1 (MEDIUM)**: tooltip dùng "transcript team" — thuật ngữ không xuất hiện ở nhãn nào khác.
  Nhãn thật người dùng thấy là **"Nhóm AI"** (`WorkbenchLayout.tsx:213`), tôi đã kiểm.
- **R7-L1 (LOW)**: 4 nhãn tiếng Anh trong UI tiếng Việt: `Clear`, `SWITCH`,
  `Context: global · 1 thread`, `auto-compact`.
- **Flash khi restore: KHÔNG CÓ** — 0/50 sample trong 2s có placeholder; t≈41ms đã đủ tin.
- **Queue chip: đã duyệt ở Task 1**, wave này không đổi.
- Xác nhận `AIChatDrawer.tsx` diff 655 dòng nhưng **0 thay đổi markup** (tôi kiểm độc lập, khớp).

Chưa sửa — giao **Task 3.2** (UI-only) khi worker rảnh. Tôi đã hỏi uiux 3 câu (opacity `.5` hay token;
"Nhóm AI" có phải nhãn người dùng nhận ra; 2 nhãn kỹ thuật dịch hay bỏ).

## `d8eef052` + `a5ec3670` — Task 3.1 verified (06:20)

Coordinator verify độc lập:
- `teamDlpGate` 7/7 · `structure` 3/3 · `chatDlp` 18/18 · `validateBackup` 44/44 · `dlpScanner` = **90/90**.
- Team regression 6 suite = **236/236** (`teamEventLog`, `dualWriteTeamMessages`, `teamRunCoordinator`,
  `reportReplyProjection`, `teamLogReplay`, `disposeMidRunDelete`).
- `tsc` chỉ `form.tsx`; cycle vẫn 6 pre-existing.
- **3 fail pre-existing đã xác nhận không liên quan**: `db.test.ts` thiếu `crMilestones` (từ `828ce9a6`,
  `git show c8497be8:tests/db.test.ts | grep -c crMilestones` = 0), `schemaV27/V31Migration` pin 30/31 vs
  LATEST 33, `TeamWorkspaceReceipts` fail-to-load vì `form.tsx` foreign.

**Design của tôi có 1 lỗi, worker bắt được**: tôi khẳng định "seam runtime đã đúng sẵn" — sai.
`teamRunCoordinator.ts:1866` có hai nhánh; `:1907` gọi `saveRuntimeTeamMessage` với `input.content` raw.
Worker tự thêm site đó vào Task 3.1. Đã ghi correction trong backlog.

Chờ: code-reviewer rà `d8eef052`; UAT canary 14 bước trên `a5ec3670`.

## UIUX R7 trả lời 3 câu — có đo, không đoán

1. **`opacity: .5` bị bác**: contrast thật light 3.95:1 (dưới AA 4.5), dark 4.73:1 (sát ngưỡng).
   Token `--fg-muted` + `--bg-elev`: light 4.93:1, dark 6.54:1 — cả 2 qua AA, và khớp
   `.ai-office-game__delegate:disabled` sẵn có. **Dùng token.**
2. **"tab Team" cũng là thuật ngữ dev**: nhãn thật là tên nhóm (`AiOfficeExplorer.tsx:102-106`), panel
   trái "Nhóm AI (N)" (`:242`), `aria-label="Hội thoại nhóm"` (`TeamWorkspace.tsx:1103`) ⇒ tooltip dùng
   **"Nhóm AI"**.
3. **Bỏ cả 2 nhãn kỹ thuật**: `auto-compact` không có hành vi nào phía sau; `Context: global · 1 thread`
   trùng thông tin với `:2795` ("Context ban đầu: global · 1 thread duy nhất"). `Clear` → `Xoá`,
   `SWITCH` → `Chuyển kênh`.

Giao **Task 3.2** UI-only 1 commit cho worker.

## `20545a80` Task 3.2 — 4 UIUX fix landed, nhưng grid SAI (4 tracks / 5 areas)

`aiOfficeGame.css:501` `grid-template-columns: auto auto minmax(28px, 1fr) auto` = **4 tracks**,
`:502` `grid-template-areas: 'clear close avatar name switch'` = **5 areas** ⇒ `switch` rơi vào implicit
column. Render đúng là **may** (implicit track `auto`), không phải thiết kế. Đã giao worker sửa 1 dòng
(`+ auto`) trong commit riêng, không amend.

Bài học ghi lại: diff CSS nhìn "hợp lý" vẫn có thể sai số đếm; tôi đã bắt được vì đếm `areas` vs
`columns` bằng script thay vì đọc mắt.

## `8d8b4b35` — grid fix (06:50)

`grid-template-columns: auto auto minmax(28px, 1fr) auto auto` (5 track) khớp
`grid-template-areas: 'clear close avatar name switch'` (5 area). Coordinator chạy 5 game suite =
**35/35**, `tsc` chỉ `form.tsx`, tree sạch.

Đã giao uiux verify trên `8d8b4b35`: (1) `getComputedStyle` disabled khác bản bật ở 2 theme,
(2) antd tooltip hiện được khi nút disabled, (3) nhãn tiếng Việt + đã xoá 2 span kỹ thuật.
Kèm 1 câu hỏi tôi tự nêu: ở `max-width: 560px` Clear bị `display:none` ⇒ 4 item cho 5 track;
uiux kiểm 375px xem header có lệch không.

## 04:05 — xin architect plan Task 3 đầy đủ (team → registry)

4 câu hỏi: (1) phạm vi tối thiểu — chỉ writer (A), lifecycle (B), hay cả hai (C); (2) rủi ro
assignment ledger / `finalizeAttempt` / supersede / `triggerMessageId` / beforeToolRound / steering khi
turn đi qua registry; (3) có chia 2–3 commit được không, thứ tự nào; (4) **có nên làm đêm nay** hay để
sáng — vì team run đang chạy được, vỡ nó tệ hơn để nợ.

Đo trước khi hỏi: `teamRunCoordinator.ts` 4791 dòng, `buildRuntimeDeps` per-agent (không phải
per-team), `leadTurnChain` chỉ serialize LEAD turns, **không** dùng registry; registry serialize theo
conversation key ⇒ nếu (B) thì 2 lớp serialize có thể đánh nhau. Không hỏi suông.

## Task 3 risk inventory (coordinator tự đọc, trước khi có plan architect)

`teamRunCoordinator.ts` **4791 dòng**, `TeamRunCoordinator` interface có **21 method** gắn vòng đời:
`send`, `finalizeAttempt` (the ONE terminal writer), `runBatch`, `retryAssignment`, `resolvePlan`,
`resolveApproval`, `stopAgent`, `abortAll`, `topUp`, `applyBudgetSettings`, `dispose`,
`setTeamSettings/Budget/ThresholdPct`, `getRunningCount/getQueuedCount`, `drainInbox`, `subscribe`,
`getState`.

Đây **không** phải "shell" như drawer/game — nó là **orchestrator đa-agent** với scheduler riêng,
ledger `aiTeamAssignments`, supersede, budget, MCP timeout, steering inbox. Registry hiện tại
(`ConversationRuntimeRegistry`) quản lý **một turn một key**, serialize theo key — nó không biết
"batch", "assignment", "ledger".

⇒ Task 3 (B) rủi ro cao. Ghi lại để quyết định không bị trôi: nếu architect nói "làm (B) đêm nay",
tôi cần thấy đường verify thật (không chỉ unit), vì team run là feature người dùng đang dùng.

## Task 3 ĐỊNH NGHĨA LẠI (architect Rev 9e) — 04:20

**"team → registry" là tên sai.** Task 3 đúng nghĩa = **writer team về một cửa ghi**, và `d8eef052`
đã làm xong: `grep -rn "ponytail: Task 3" src tests` = **0 hit**, `EXPECTED` đã chuyển sang dạng
`chatMessages.add`/`teamMessages.add`.

**Task 4 (mới) = team turn → registry: CHƯA LÀM, để sáng.** Ba cổng sở hữu vòng đời turn team:
`scheduler.acquire(controller.signal)` (`:848,3649,4333`), `leadTurnChain` (`:812,1105`),
`agentDeferreds`; cộng `assignmentControllers`, `retiredAssignmentIds`, `finalizeAttempt` (ledger
transition cùng transaction). Đưa turn vào registry = **owner thứ hai** cho cùng turn ⇒ vỡ §0.2 của
Task 2 design + post-condition Phase 1, và 3 lớp serialize tranh nhau không ai định nghĩa thứ tự.
**Điều kiện tiên quyết cho design Task 4**: chốt scheduler bị registry **thay** hay **bọc**.

Đã commit `c8be2a8a` (docs checkpoint). Commit 1 architect đề xuất (dọn allowlist) **đã nằm trong
`d8eef052`** — không cần làm lại.

## UIUX verify `8d8b4b35` — 4 finding cũ ĐÓNG, 1 MEDIUM mới R7-M2

Đo thật (getComputedStyle, light + dark):
- **R7-H1 ĐÓNG**: disabled `rgb(108,112,126)`/`rgb(247,248,250)`/`cursor: not-allowed` (light),
  `rgb(154,168,189)`/`rgb(23,29,39)` (dark) — khác hẳn bản bật ở cả 2 theme.
- **R7-L2 ĐÓNG**: `title` = null; hover nút disabled ⇒ `.ant-tooltip` present, text đúng.
- **R7-L1 + M1 ĐÓNG**: header thật "Xoá ✕ 💬 Hội thoại Văn phòng AI Lan Chuyển kênh"; 2 nhãn kỹ thuật
  đã bỏ; dòng "Context ban đầu…" giữ đúng chủ ý.
- **R7-M2 (MỚI, MEDIUM)**: ở **375px** pane docked còn 178px ⇒ header 154px. Đo:
  `grid-template-columns: 0px 28px 28px 2.25px 60.16px` — track `clear` = 0px vẫn chiếm chỗ,
  track `name` = **2.25px** (tên nhóm còn 1 ký tự). **`overflowX = 0`** ⇒ kiểm scrollWidth sẽ PASS giả.
  uiux thử sửa số track ⇒ **không đủ** (154 < 218 tối thiểu).

Giao **Task 3.3** (CSS-only): `@media (max-width: 560px)` 2 dòng
`'close avatar switch' / 'name name name'` + 3 track `28px 28px minmax(0,1fr)`.
Giữ MEDIUM (không hạ LOW) vì workbench docked ở laptop nhỏ cũng có thể xuống dưới 260px.

## ImportPreviewModal UIUX (R8) — 1 MEDIUM / 3 LOW, giao Task 3.4

uiux đo bằng Chrome thật, 4 fixture (schema hiện tại 16): newer 999 / older 12 / legacyTables / corrupt.
- **R8-M1 (MEDIUM)**: `older` và `corrupt` **nhìn giống hệt** — cùng 1 Alert đỏ + bảng 1 dòng; khác
  biệt chỉ ở câu chữ trong bảng. Nguyên nhân: `ImportPreviewModal.tsx:288-290` dùng `SCHEMA_TOO_OLD`
  chỉ để chọn description, không đổi Alert type như `SCHEMA_TOO_NEW` (`:204-207`). Fix: đối xử
  TOO_OLD đối xứng TOO_NEW (warning riêng "Bản sao lưu quá cũ" + `olderAppVersionOnly` ẩn bảng).
- **R8-L1**: envelope "N/A" ở mọi case lỗi ⇒ case TOO_NEW hiện "Ứng dụng: N/A" cạnh Alert "đến từ
  phiên bản mới hơn" (tự mâu thuẫn). Fix: đọc `payload.schemaVersion/exportedAt/app` thô để HIỂN THỊ.
- **R8-L2**: `LEGACY_BACKUP_MESSAGE` in 2 lần (alert + ô Mô tả) — tự hết khi R8-M1 xong.
- **R8-L3**: bảng in tên khoá JSON (`envelope`/`tables`/`schemaVersion`/`table`) — map tiếng Việt.

Điểm tốt uiux xác nhận: dùng error code thay so chuỗi là đúng, `newerAppVersionOnly` đúng quyết định.
Giao **Task 3.4**.

## 3 fail trên cây SẠCH (không do wave) — đã ghi backlog
`aiOfficeGameReviewFix` (predicate tìm class đã bị `3e00d4d9` xoá trước wave),
`aiOfficeGameAssignment` (ENOENT evidence file `.planning/quick/261129-t6u-*` ngoài archive — artifact của
recipe export của tôi, không phải bug code), `referencedFilesPrompt` (2 vs 1). `git log 4e0d5558..HEAD`
trên cả 3 file = rỗng.
