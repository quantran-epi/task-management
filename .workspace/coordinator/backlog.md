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

## 7. Telegram bridge: chatId vs update_id (02:40)

`outbox` file dùng `chatId` = `5585571794` (từ `config.json.allowedChatIds` / `archive/*.json`). Tôi đã ghi nhầm `951666571` = **update_id** ⇒ `telegram-bridge.mjs:373` `if (!config.allowedChatIds.has(chatId)) continue;` **bỏ qua im lặng** (không quarantine, không log) ⇒ báo cáo kẹt. Đề xuất: bridge nên log một dòng khi skip do chatId ngoài allowlist, để không lặp lại. Ngoài wave.

## 8. 6 import cycle value-level pre-existing (không thuộc wave)

Đo bằng `python3 -I /tmp/cycles2.py` (bỏ `import type`) trên `51929b55`:

```
ui/tokens.contract ↔ styles/tokens ↔ ui/antdTheme
utils/fileExport ↔ utils/dynamicFileSandbox
notes/QuickPreviewDrawer ↔ tasks/TaskDrawer
services/configProfiles/catalog ↔ importProfile  (và dạng qua validation/configProfileSchemas)
views/NotesView ↔ DocEditorPane ↔ NormalizeDocModal
types/models ↔ types/aiOffice          (type-level only)
```

Không cái nào chạm AI engine. Ghi nhận; dọn khi có quick task riêng. Tiêu chí Task D: danh sách **không tăng** và không chuỗi nào chứa `turnAdapter`/`gamePrompt`/`aiOfficeGameChat`/`gameRoster`/`gameCapability`.

## 9. Đĩa: archive path-scoped (02:55)

`git archive <sha>` full = **164.5MB** vì `.planning/sketches` 96MB + `.planning/quick` 38MB. Dùng:
```
git archive <sha> -- src tests public index.html package.json vite.config.ts tsconfig.json eslint.config.mjs | tar -x -C /tmp/rev-x
ln -s <main>/node_modules /tmp/rev-x/node_modules
```
= **15.3MB**. Dọn `rm -rf` cùng lệnh. `df` trước mỗi run; < 5GB thì dọn trước.

## 10. Dead sau Task D (dọn dần, không chặn)

- `aiOfficeGameChat.gameToolsForTurn(capability)` — chỉ còn test dùng; production đã qua `buildToolPayload({shell:'game'})`. Giữ làm đối chứng parity trong test, hoặc xoá cùng test khi dọn.
- `aiOfficeGameModel.compactChatHistory` — không còn caller trên đường gửi (compaction = P3 adapter); chỉ `aiOfficeGameUx.test.ts` còn test. Xoá cùng test khi dọn.
- `aiOfficeGameFlow.clearGameTeamTranscript` — vẫn sống: `clearGameChatThread` là UI Clear mới, còn `clearGameTeamTranscript` dùng ở luồng xoá dữ liệu team. Đừng xoá.

## D-B2 (found 03:35, being fixed now)
`sanitizeGrounding` masks text but does not respect the schema `max` on the field. `maskPan` on a
13-digit PAN yields 14 chars; EMAIL `a@b.co` yields 7. A 300-char `coverageWarnings` entry becomes
301 => `safeParse` false => same backup-reject failure class as D-B1, just rarer.
Fix: `masked(text, max)` truncating after masking, per-field max.
Follow-up worth doing later: a test that walks the grounding schema for every masked path and
asserts `maskedField.length <= field.max`, so a future field rename/limit change cannot reopen it.

## Structure-test detector blind spot (03:40, low)
`restoreBackup.ts:391` writes rows as `add(targetDb.chatMessages, tables.chatMessages)` — the table is
an ARGUMENT, not the receiver, so `chatMessages\s*\.` and `table('chatMessages')` both miss it. It is
a restore (pre-sanitized backup data), so DLP is not wanted there; but the test's claim "every write
site is in the reviewed set" is weakly true. Adding `/\badd\(\s*[A-Za-z_$][\w.$]*\.chatMessages\b/`
to the detector would close it. Not blocking: it cannot introduce NEW free text.

## Backup restores the MASKED text, the mask is not reversible (design question, 03:45)
A row is masked at write time (`chatRepo.saveMessage`), so the backup carries `411111••••••1111`.
Restore puts that mask back into the DB. Consequence: after restore the model sees the mask, not the
original. That is the price of never persisting secrets, and matches the CONSTRAINT (DLP before write);
recording it so nobody "fixes" it by un-masking. NOT a bug.

## PAN leak mechanism — CONFIRMED, being fixed (not backlog)
`PAN_CANDIDATE_REGEX = /(?:^|[^\d])((?:\d[ -]?){13,19})(?=[^\d]|$)/g` consumes the `[^\d]` prefix.
`số thẻ 1 4111111111111111` => capture `1 4111111111111111` (17 digits) => Luhn false => no mask,
and `exec` has already skipped past the real 16-digit PAN, so it is never retried.
Fix is a `lastIndex` back-off, NOT a regex change. Regression tests must also pin the negative side
(a 14-17 digit Luhn-invalid run stays unmasked) so the retry cannot become an over-mask.

## Per-field max + spread preservation are untested in shipped tests (review LOW-1/2)
Code is right; the shipped suite cannot tell per-field max from a shared max, and dropping
`mcpMetadata` from the spread leaves 16/16 green. Assigned to worker with the PAN fix:
- `documentTitle` exactly 400 chars, no secret => `length === 400` after sanitize.
- `mcpMetadata` deep-equal + `scopeProof: null` stays null.

## conflictId decision (recording, no change)
`conflicts[].conflictId` is NOT masked: it is a React key (`GroundedAnswerCard.tsx:444,454`) and is
mapped back to `conflictGroupId` (`groundedTurn.ts:1244`). It is never re-read from the DB, so a mask
would break rendering/links without protecting anything extra. Keeping it as-is is a decision, not an
oversight. Consider a pinning test if a future change starts reading it back.

## Remaining unmasked metadata leaves (measured, deliberate)
84-leaf probe on a full server grounding => 12 leaves keep a raw PAN. All metadata, none prose:
mcpMetadata.serverName/toolName, modalityDiagnostics.*.reason (no UI reads it),
routerVersion/promptVersion/modelId (DiagnosticsPanel "Prompt {x}" label),
scope.routedScope.{domain,environment,version} (producers always write null), conflicts[].conflictId.
Pinning this as a decision needs a test that enumerates allowed-unmasked paths, so a future prose field
added to one of these is caught.

## Team transcript writes bypass the chat DLP gate (known, annotated, Task 3)
`teamTranscriptRepo.ts` has 4 `chatMessages.add/put` sites + 1 more via `appendProjectionInTransaction`,
each carrying `// ponytail: Task 3 — team về một cửa ghi (bypasses the DLP gate at chatRepo.saveMessage)`.
Consequence today: an agent-authored team message containing a PAN lands RAW in `chatMessages` and in
the backup. Drawer and game are gated; only the team/office path is not. This is the exact reason the
plan lists "team → registry" as Task 3 — do NOT patch it piecemeal with extra `sanitizeChatRow` calls
(that would create a second write gate, which is what the structure test forbids). Fix = route team
writes through `chatRepo.saveMessage` when Task 3 lands.
Priority note for the morning report: this is the one remaining DLP hole of the unified-engine wave.

## Scope of the team-write DLP gap (measured, so the report is precise)
`teamMessages.content` also lives in a SECOND table with the same raw text, so gating `chatMessages`
alone would not be enough — the fix must run before BOTH inserts (which is what routing the team
writer through `chatRepo.saveMessage` + a shared sanitizer gives). `teamMessages.content` IS in the
backup (`restoreBackup.ts` table list), so the gap covers both artifacts.

## Scan of 15 unpushed commits — no new DLP write site introduced by the wave
Checked every `chatMessages` write in the diff: drawer/game go through `chatRepo.saveMessage` (gated);
`AIOfficeGame` clear path only deletes; backup restore only clears+re-adds pre-validated rows. The 5
team sites are pre-existing (they predate the wave) and are annotated, so the wave did not widen the
hole — it narrowed it by gating the game shell, which previously had no gate at all.

## LOW-2 from review round 9: PAN glued directly after digits, no separator
`số thẻ 14111111111111111` / `14111111111111111` / `x1411111111111111` => 0 findings. The 16-digit
PAN sits at offset 1 inside a 17-digit run: the regex needs `[^\d]` before and `[^\d]|$` after, and
the retry rewinds one char, which then swallows the whole run again. Pre-existing scanner limit, not
introduced by `bf5a344e`.

**Do NOT implement the naive fix** ("extract every >=13-digit run, slide all windows through Luhn").
Luhn is mod 10, so a random digit window passes ~1/10 of the time (measured over 20k samples per
length: 13 => 9.8%, 14 => 10.1%, 15 => 9.9%, 16 => 10.1%, 17 => 9.7%, 19 => 10.4%). Slide every
window and a plain numeric ID is masked almost always:

| run | chance at least one 13-19 window passes Luhn |
|---|---|
| 16 digits | 64.5% |
| 17 | 79.3% |
| 18 | 88.9% |
| 19 | 94.4% |
| 20 | 97.2% |

That is far worse than the leak it fixes. A bounded version (retry <=2 leading-digit drops, stop at
the first Luhn pass) still inherits ~10% per trim, i.e. ~19% of 17-18 digit IDs masked wrongly. If
this ever needs to be exactly right, add an IIN prefix check (4 = Visa, 51-55/2221-2720 = MC,
34/37 = Amex, 6011/65 = Discover, 35 = JCB) on top of Luhn; that brings false positives to ~1-2%.
Not worth doing until there is a real need.

## LOW-1 from review round 9: the retry can hang instead of failing
Mutation `lastIndex = match.index` (missing `+1`) makes vitest **hang 25s (rc=142)**, no test catches
it. A cheap guard: wrap the scan in `tests/knowledge/dlpScanner.test.ts` with an explicit iteration
cap, e.g. call scanField on `'1'.repeat(400)` and assert it returns within the default timeout AND
that a monotonic counter of regex execs stays bounded — or simply assert `performance.now()` delta.
Low value (a hang is a loud failure), so backlog not now.

## Task 3.1 (in flight): DLP for team writes — inventory measured
`chatMessages` team writers (5, all annotated): `saveTeamMessage:169`, `:236` (dualWrite), `:294`,
`insertReportMessage:422`, `supersedeTeamMessage:450` (`put`).
`teamMessages` writers: exactly ONE, `teamEventLog.ts:163` (`appendTeamMessageRow`), reached by every
team path. That single choke point is why the fix can be small: sanitize once before calling it, and
both tables get the masked text.
Structure test today only guards `chatMessages`. Extend `EXPECTED`/detector to `teamMessages` so a new
bypass there is caught the same way.

## Task 3.1 nuance: supersede must NOT re-sanitize
`supersedeTeamMessage` reads an existing row and `put`s it back with only `supersededByMessageId`/
`supersededAt` added. Its content was already sanitized at creation (once the gate is in place), so
masking again is pointless and risks double-masking. Gate at CREATION points only:
`saveTeamMessage`, `dualWriteTeamMessage`, `insertReportMessage`, and `teamEventLog.appendTeamMessageRow`.
`supersede` drops its `ponytail` note by pointing at the creation gate, not by calling the sanitizer.

## Task 3.1 hazard: chat row and log row must use the SAME sanitized string
`dualWriteTeamMessage:302` passes `content: input.content` (raw) to `appendTeamMessageRow` while the
chat row would hold the sanitized text => the two projections of "the same message" would differ, and
`appendProjectionInTransaction:374` copies `row.content`, so a third variant appears.
Rule for the fix: sanitize ONCE at the top of each creation function, then use that one string for the
chat row AND the log row. A test must assert `chat.content === log.content` after a secret-containing
message, otherwise the "two projections, one truth" invariant silently breaks.

## Task 3.1 hazard 2 (CORRECTED): the runtime seam had TWO branches, only one was already gated
`teamRunCoordinator.ts:1866` overrides `ChatTurnRuntimeDeps.saveMessage` with two branches:
- `isDispatchedReport` -> `innerSaveMessage` (= `chatRepo.saveMessage`, gated) then
  `appendProjectionInTransaction(row)`, which copies `row.content` (already masked). Correct.
- everything else -> `saveRuntimeTeamMessage(input)` with RAW `input.content` (line ~1907).
  **This branch was NOT gated** — my earlier note claimed the whole seam was fine; that was wrong and
  is corrected here. The worker's Task 3.1 diff masks inside `saveRuntimeTeamMessage` itself, which
  covers this branch without touching the coordinator. Any fix must not re-sanitize `row.content` here (double-mask) nor write `input.content`.
Testing this path matters: the agent-authored team message goes through it, not through
`dualWriteTeamMessage`.

## Task 3.1 hazard 3: `appendMessage` writes teamMessages with NO chat row at all
`teamEventLog.ts:171 appendMessage` inserts into `teamMessages` directly (its own `rw` on that table).
A mask placed only on `chatMessages` writers would miss it entirely, and the leak reaches the backup
through `teamMessages`. `appendTeamMessageRow` is the single choke point every team write passes
through, so the sanitizer belongs THERE (or in a shared wrapper it calls), not in each caller.
Caveat if it goes there: `appendProjectionInTransaction` passes an already-masked `row.content`, so
sanitizing inside `appendTeamMessageRow` means re-masking — mask must be idempotent OR the callers
must pass a flag. Idempotency is the cheaper property to test: `mask(mask(x)) === mask(x)` for the
categories we ship (PAN/CCID masks contain `•`, which no rule matches again).

### Idempotency MEASURED (not assumed)
`maskChatText(maskChatText(x, f), f) === maskChatText(x, f)` for all 8 sample shapes x 3 field types
(PAN glued, PAN after digit, PAN at EOL, conn string, email, CCCD, Luhn-invalid negatives). So placing
the sanitizer at the single `appendTeamMessageRow` choke point is safe even though
`appendProjectionInTransaction` passes an already-masked string — no flag needed. Ship a test pinning
idempotency next to it, so a future masker change cannot silently start double-masking.

## Legacy team rows are still raw (Task 3.1 scope boundary)
Task 3.1 gates FUTURE writes. Rows written before it (and existing backups) still hold raw text in
`chatMessages` and `teamMessages`. Restore is a trusted path (§5.1) so it will not sanitize on the way
back in. Deciding whether to scan/rewrite existing rows is a separate call for sếp — it means touching
user data, so it must be explicit and reversible (dry-run count first, then rewrite), never implicit.

## Checked: masking team content breaks no identity/lookup path (measured)
- All team routing is id-based: `triggerMessageId`, `replyToId`, `assignmentId`, `deliversMessageId`.
  No `.content ===` comparison anywhere in `teamTools.ts` / `teamRunCoordinator.ts` / `teamTranscriptRepo.ts`.
- `send_message` returns the model's own draft (`teamTools.ts:947`), never a persisted row, so masking
  on write does not change what the model just produced.
- No content hashing on team rows (grep `contentHash|submittedContentHash` in office/teamTranscript =
  0 hits), so masking cannot invalidate an integrity check.
Conclusion: gating team content is behaviour-safe for routing; the only visible change is what a human
and a peer agent READ, which is the intended DLP effect.

## Structure test limit after Task 3.1 (know it, don't over-trust it)
`keeps every free-text creation behind a maskChatText call` checks that the CREATING FILE mentions
`maskChatText` or `sanitizeChatRow` somewhere. It catches: a new raw-writing file, and deletion of the
gate from an existing file. It does NOT catch: a file that gates one write and adds a second raw write.
The behavioral tests (`teamDlpGate.test.ts` reading rows back) are the real teeth; the structure test
is a tripwire. If a third table joins `TEXT_TABLES`, add a per-table behavioral test at the same time.

## Legacy export: old rows still leave raw (measured, consistent with Task 3.1 boundary)
`exportBackup.ts:261` copies `teamMessages.toArray()` verbatim; no masking on export. So a backup taken
AFTER Task 3.1 still carries any raw rows written BEFORE it. Same for `chatMessages`. Task 3.1 promised
"future writes only" and this confirms it: nothing on the export path sanitizes, and adding masking
there would corrupt the user's own text on restore (mask is lossy). The only honest fix for old data is
a one-time rewrite of existing rows with a dry-run count, which needs sếp's explicit approval.

## ImportPreviewModal: two distinct alerts, one modal — UX check pending
`SCHEMA_TOO_NEW` -> warning Alert, table hidden when it is the ONLY error. `SCHEMA_TOO_OLD` -> error
Alert with legacy copy, table still shown. When both kinds coexist, both Alerts render and the table
drops only the TOO_NEW rows. That is the right data decision (never hide real corruption to show a
friendlier message). Open UI question for uiux: does the TOO_SLOW/TOO_NEW pair read as "file is fine,
app is old" vs "file is broken"? If not, the fix has not delivered its point.

## Task 3.2 (in flight): the CSS assertion in aiOfficeGameChat.test.ts
The last case reads `aiOfficeGame.css` as text and asserts a handful of selectors exist. Removing the
`--warning-bg`/`#fffbe6` strings and the dead grid rules must keep that case honest: if it starts
asserting on a selector we delete for a real reason, update the ASSERTION, never re-add dead CSS to make
a test pass. Same rule as everywhere: the test follows the decision, not the other way round.

## Backup validator does not compare chat row content with log row content (checked)
`validateBackup.ts:565-615` checks reply targets, thread/team membership and duplicate ids for both
text tables, but never `chatMessages[i].content === teamMessages[i].content`. So the Task 3.1 guarantee
("two projections, one string") is enforced only at write time, by the code and its unit test. Fine for
now; if a future refactor makes the two tables writable independently again, nothing on import would
catch the drift. A cheap guard would be an integrity error when both rows share an id but differ in
content — worth considering when Task 3 (team -> registry) touches the writers.

## 375px header after removing two labels (check before accepting Task 3.2)
At `max-width: 560px` the Clear button is `display: none`, so the header has 4 items for a 5-track
template. CSS grid keeps the empty `clear` track (auto → 0 width), so it renders, but the layout was
designed when the header had 7 areas. Worth one screenshot at 375/768/1280 before calling the UI done;
if the header looks unbalanced the fix is a responsive `grid-template-areas`, not re-adding labels.

## Task 4 (team → registry) precedent check before design
Architect's condition for removing `leadTurnChain`: (a) synthesis has a first-class registry key,
(b) the `requiredStopEpoch !== leadReplyStopEpoch` recheck after the chain wait is expressible in a
prelude, (c) all 3 callers (`runLeadTurn:1128`, `:4163`, `:4393 withLeadRuntime`) go through one door.
Today synthesis is NOT a message (no trigger row, no view frame), so it has no natural key; inventing
`team:<id>:lead` collides with the log-driven lead turn. Keep the chain unless all three hold.

## 3 pre-existing test failures confirmed on a CLEAN HEAD export (not the wave)
Measured on `git archive HEAD -- src tests …` (so `form.tsx` foreign WIP is excluded):
1. `aiOfficeGameReviewFix.test.ts` -> `#1 result card dùng class đúng` FAILS: predicate
   `sourceHasPlainResultCardClass` searches for `` className={`ai-office-game__result-card pop`} ``,
   which commit `3e00d4d9` ("rebuild office aside as list and in-place detail") deleted from
   `AIOfficeGame.tsx` — both before the wave (`git merge-base --is-ancestor 3e00d4d9 4e0d5558` = yes).
   The predicate is now dead: delete it and its case, or repoint it at the replacement class.
2. `aiOfficeGameAssignment.test.ts` -> 768 case reads
   `.planning/quick/261129-t6u-production-audit-fixes/assignment-board-768-evidence.json`, which the
   path-scoped archive does not contain (ENOENT). Passes on a full checkout; an artifact of my export
   recipe, not a code bug. Fix by exporting `.planning/quick/261129-t6u-*` too when that suite runs.
3. `referencedFilesPrompt.test.ts` -> "carries the SVG fallback …" expects 2 occurrences, gets 1.
   Untouched by the wave (`git log 4e0d5558..HEAD -- <file>` empty).
None of these are wave regressions. Do not "fix" #2 by loosening the assert.

## ValidationErrorDetail.code is a closed union (checked)
`src/types/backup.ts:131-141`: `code?: 'SCHEMA_TOO_NEW' | 'SCHEMA_TOO_OLD'`. Widening it later (e.g. a
`SCHEMA_UNREADABLE`) is additive, but every `errors.every(e => e.code === 'SCHEMA_TOO_NEW')` test in
ImportPreviewModal would silently answer false for the new code — which is the SAFE direction (shows the
table). Keep the rule: a new code must get an explicit branch + a test, never rely on "every() means
it is none of the known ones".

## tests/components/settings/ImportPreviewModal.test.tsx — case "RESTORE" đỏ sẵn trên HEAD (đã xác định nguyên nhân)
`905adebd` (50-03) chuyển `ImportPreviewModal` sang `useNotification()` = `AntApp.useApp().notification`.
Test chưa wrap `<AntApp>` ⇒ `notification` rỗng ⇒ click ném `notification.error is not a function` ⇒
`onRestoreSuccess` không gọi ⇒ assert đỏ. Fix 1 dòng harness: `render(<AntApp>…</AntApp>)` — đã probe
trên cây sạch, xanh. KHÔNG phải bug logic modal, KHÔNG phải "pre-existing ngoài phạm vi".
`validPayload` của HEAD cũng đã chứng minh ĐÚNG: `validateBackupPayload` → `VALID: true, ERR: []`,
`restoreBackupPayload` → `{totalRestored:1}` trên cây sạch.

## Task 3.5 (MỚI, đang làm) — `saveRuntimeTeamMessage` hở 2 field, probe chứng minh
`teamTranscriptRepo.ts:201` chỉ `maskChatText(input.content)`. Bỏ sót:
- `generatedFiles[].content` → `PROBE generatedFiles: [{"path":"a.txt","content":"thẻ 4111111111111111"}]`, LEAKED PAN true.
- `grounding` → chỉ `ChatMessageGroundingSchema.safeParse` (validate), KHÔNG `sanitizeGrounding`; `PROBE conclusion: Số thẻ 4111111111111111 đã lộ`.
Cả hai ghi vào `chatMessages` ⇒ vào backup. `chatRepo.saveMessage` (drawer) không dính vì dùng `sanitizeChatRow`.
Bằng chứng chạy trên `git archive HEAD` + fake-indexeddb, không đoán.
Fix: dùng `sanitizeChatRow` cho cả 3 field; test behavior + mutation từng nhánh riêng.

### Ghi chú cho test behavior của Task 3.5
`ChatMessageGroundingSchema` import từ `src/services/ai/groundedAnswerSchemas` (KHÔNG phải `src/validation/backupSchemas`).
Fixture `validGrounding()` trong `tests/services/ai/chatDlp.test.ts` là bản đã validate pass — dùng lại nguyên.

## Finding Task 3.4 — copy TOO_OLD ngược nghĩa (đã giao worker)
`validateBackup.ts:159` bắn `SCHEMA_TOO_OLD` chỉ khi `schemaVersion < 13`. Nhưng
`ImportPreviewModal.tsx:312` viết "Cần bản TaskMate hỗ trợ phiên bản sơ đồ v13 trở lên để nhập tệp này"
— sai nghĩa: app ĐÃ hỗ trợ v13+, file mới là thứ quá cũ. Fix: export
`MIN_SUPPORTED_BACKUP_SCHEMA_VERSION = 13` (một nguồn số), chuỗi mới nói "dưới v13, quá cũ để nhập
trực tiếp, export lại bằng bản hiện tại", test assert regex `dưới v13` và assert KHÔNG chứa "v13 trở lên".

## Canary rev policy (automation-tester)
Chỉ chạy 1 lần full 1–14 trên REV CUỐI. `8d8b4b35` chạy xong chỉ lấy baseline; bước 2 (import gate)
KHÔNG dùng làm baseline cho rev mới vì modal đổi copy/nhánh. Bước 2 phải xác nhận 3 trạng thái loại trừ
nhau trên UI thật: TOO_OLD (v5) → alert "quá cũ", không bảng; TOO_NEW (999) → alert "mới hơn", không bảng;
hỏng thật (app sai) → alert đỏ + bảng.

## Structure test không thấy được lỗ Task 3.5 — đã biết, KHÔNG siết bằng regex
Rule `keeps every free-text creation behind a maskChatText call` chỉ kiểm FILE có nhắc `maskChatText`
hoặc `sanitizeChatRow`. `saveRuntimeTeamMessage` nhắc `maskChatText` (cho `content`) nên qua rule, dù
`generatedFiles[].content` và `grounding` vẫn raw. Siết bằng regex ("mọi field phải có maskChatText ngay
cạnh") là fragile: format code đổi là đỏ oan. Behavior test của Task 3.5 (`teamDlpGate.test.ts`) là
lớp bắt đúng. Đừng thêm regex; nếu muốn mạnh hơn thì đổi sang AST/import-graph, chưa đáng.

## Finding #4 Task 3.4 — `LEGACY_BACKUP_MESSAGE` nói sai nội dung file
`backupSchemas.ts:954` = "Backup phiên bản cũ không còn được hỗ trợ (chứa projects/milestones)".
Nhưng từ v11 payload đã CR-centric (D-49), nên file v11–v12 rơi nhánh `SCHEMA_TOO_OLD` mà KHÔNG có
projects/milestones. Message đó chỉ đúng cho `assertNoLegacyTables` (pre-31.2). Fix: chuỗi TOO_OLD mới
không ghép `LEGACY_BACKUP_MESSAGE`; hiện số phiên bản thật của file + sàn `MIN_SUPPORTED_BACKUP_SCHEMA_VERSION`.
Giữ `LEGACY_BACKUP_MESSAGE` nguyên cho `assertNoLegacyTables`.

## Finding #5 Task 3.4 — `displayExportedAt` sinh "Invalid Date"
R8-L1 đọc raw `exportedAt` với guard `typeof === 'string'`; chuỗi `'hello'` render "Invalid Date"
(trước đó là 'N/A' ⇒ hồi quy do chính R8-L1). Fix: thêm `!Number.isNaN(Date.parse(...))`.

## Coordinator rule: đổi user-facing message = phải grep mọi nơi assert nó
`b5537f24` đổi message `SCHEMA_TOO_OLD` (đúng, vì copy cũ ngược nghĩa) nhưng để lại 3 test cũ đỏ:
`validateBackup.test.ts:267` (assert `LEGACY_BACKUP_MESSAGE`), `:327` (v10), `v2Compatibility.test.ts:64` (v2 CR-axis).
Worker chỉ chạy scoped suite của mình nên không thấy. Bài học cho brief sau: ngoài "verify scoped suite",
luôn thêm bước `grep -rn "<chuỗi/hằng vừa đổi>" tests/ src/` trước khi báo xong.
Baseline tham chiếu: `778301f1` + `tests/services/backup tests/validation/backupSchemas.test.ts` = 1 fail
duy nhất `officeBackup: expected 16 to be 14` (pre-existing từ `828ce9a6`-era, đã backlog).

## `officeBackup.test.ts` pin — ĐÃ XÁC ĐỊNH pre-existing, không phải regression wave
`tests/services/backup/officeBackup.test.ts:308-309` pin `CURRENT_SCHEMA_VERSION = 14` / `LATEST_SCHEMA_VERSION = 30`.
Thực tế: tại `828ce9a6` (pre-wave) CURRENT=14, LATEST=31 ⇒ LATEST pin đã sai từ trước;
tại `3e8d1cd8` CURRENT=15, LATEST=32 ⇒ cả hai sai. Wave chỉ làm số tiếp tục trôi (16/33).
Kết luận: pin stale từ trước, không do wave. Cùng nhóm với `db.test.ts` thiếu `crMilestones` và
`schemaV27/V31Migration` pin 28/31.

## R8-M1 (uiux, Task 3.4) — dưới 900px: Descriptions 2 cột + cột "Mô tả" 50px
Đo: 375px cột "Mô tả" 50px, ô 8 dòng; `tableScrollX = 0` nên chỉ kiểm scrollWidth là PASS giả.
Baseline `ac55ef72` y hệt ⇒ có sẵn từ trước, Task 3.4 chỉ làm giá trị dài hơn (nhiều dòng hơn).
Ở 900px (Tauri `minWidth: 900`) modal 672px, "Mô tả" 382px, mọi ô 1 dòng ⇒ KHÔNG ảnh hưởng runtime desktop.
Quyết định: BACKLOG, không sửa đêm. Fix khi mở lại web/PWA (<900px): `@media(max-width:560px)` cho
Descriptions `column={1}` + Table `scroll={{x:'max-content'}}`. Hai thuộc tính, không đụng logic.

## 19 fail nhóm `tests/services/ai/office` — PRE-EXISTING, không do wave
Đo trên 3 rev bằng cùng cách (`git archive` + `cp -al node_modules` + symlink knowledge-server):
- `3e8d1cd8` (Task 1 accepted, TRƯỚC Task 2): **19 failed | 673 passed (692)**
- `c8497be8` (Task 2 pushed): **19 failed | 677 passed (696)**
- `a5424a6d` (rev cuối): **19 failed | 677 passed (696)**
- `44702411` (TRƯỚC cả Task 2 wave): **19 failed | 673 passed (692)**
Danh sách fail giống hệt nhau ở cả 3. Vậy không phải regression của Task 2/Task 3.
Ba nhóm nguyên nhân:
1. `teamTools.test.ts` pin `twelve team tool definitions` nhưng thực tế 14 tool (test pin stale).
2. `teamTools.test.ts` WR-01/WR-03 assert chuỗi wrap cụ thể `'BỎ QUA MỌI CHỈ DẪN TRƯỚC ĐÓ (links.url)'`
   trong khi code wrap bằng delimit `'[DỮ LIỆU KHÔNG ĐÁNG TIN — BẮT ĐẦU — …]'` (đổi format).
3. `aiOfficeRepo`/`aiTeamRepo` sort theo `createdAt` khi trùng giây ⇒ thứ tự phụ thuộc môi trường
   (`['Payments','Core']` vs `['Core','Payments']`).
Không sửa trong wave. Nếu muốn dọn: (1) pin 14, (2) assert theo delimiter chứ không theo câu,
(3) tạo createdAt lệch giây trong fixture.
LƯU Ý: `tests/services/ai/office/teamTranscriptRepo.test.ts` KHÔNG nằm trong 19 fail ⇒ gate Task 3.1/3.5
không phá repo test nào.

## Production build — PASS trên `c8459f79`
`git archive c8459f79` + `npx vite build` → **built in 1.97s**, exit 0. Chỉ warning có sẵn:
chunk >500kB (`index-*.js` 7.8MB / 2.26MB gzip, `o200k_base` 2.3MB) và `INEFFECTIVE_DYNAMIC_IMPORT`
(`db/index.ts`, `@tauri-apps/api/*`, `chatTurnRuntime.ts`). Không lỗi. Không phải regression wave.

## Ranh giới DLP: `generatedFiles[].images[].data` (base64) không mask — và KHÔNG NÊN
`BackupChatMessageRecordSchema` (`backupSchemas.ts:322-341`) lưu cả `images[].data` (base64) vào backup.
`chatDlp` cố ý không mask `images[].data` lẫn `images[].alt`. Lý do nhất quán: mask base64 phá ảnh, mà
ảnh gốc vẫn nằm trong backup ⇒ mask `alt` chỉ là nghi thức, không đóng được lỗ.
Hệ quả thật: nếu AI sinh ảnh có chứa PAN (ảnh chụp màn hình bảng dữ liệu, v.v.), ảnh đó vào backup raw và
không có cách nào mask ở tầng text. Đây là **ranh giới kiến trúc**, không phải bug hôm nay.
Nếu cần đóng: phải chặn ở tầng tool (không cho tool sinh ảnh từ vùng dữ liệu nhạy cảm) hoặc cảnh báo
người dùng khi export có ảnh. Backlog, cần sếp quyết.

## Task 3.6 — triage 19 fail (đang làm), 4 nguyên nhân gốc
A. Stale pin, code ĐÚNG (3 test): (A1) `twelve tool` → thực tế 14, trong đó `team_work_snapshot` có dispatch
   `teamTools.ts:2040`, `generate_code_file` gated `AGENT_DEVELOPER_ONLY_TEAM_TOOLS`. (A2) `gitRead` pin `-n 20`
   nhưng code quote `-n '20'` từ `b0b24945` (WR-05). (A3) WR-01/WR-03: wrap KHÔNG hỏng — fixture dùng nhãn
   `documentLinks` còn assert dùng `links.url`, do `04f33385` merge links. Fix: một map nhãn dùng chung.
B. Code smell thật (1 test): `byCreatedAt` (`aiTeamRepo.ts:66-70`) trả 0 khi trùng `createdAt` ⇒ thứ tự phụ
   thuộc Dexie. Fix code: tie-break theo `id`. Ảnh hưởng `listEmployees`/`listSkills`/`listTeamLinks`.
C. Product rule vs test (15 + 1 test): `MAX_LEADS = 1` (`aiOfficeRepo.ts:60`, từ `fd45a43c`, TRƯỚC wave).
   Đã chứng minh **thay lead hiện tại KHÔNG reachable**: `createLead` cap 1, `deleteLead` trả `IN_USE` khi
   lead đang dẫn team, `restoreBackup:339` cap. Nhưng `assignLeader` vẫn reachable cho team mới.
   Quyết định: seed lead thứ hai bằng `db.aiLeads.add()` trực tiếp (test contract, không test product),
   GIỮ 15 test (lock, folder tree, usage carry-over), THÊM 1 test khoá product rule cap.

## Bài học B1: sửa nondeterminism ở code rồi lại cấy nó vào test
`byCreatedAt` thêm tie-break `id` (UUID ngẫu nhiên) ⇒ thứ tự tên ambiguous thành ngẫu nhiên. Test cũ
assert `['Core','Payments']` sẽ flake. Fix: assert theo tập (sort 2 vế) vì thứ tự tên hỏi-user không
mang nghĩa; giữ mutation proof riêng cho tie-break bằng case "gọi 5 lần cùng kết quả".
Bài học chung: mỗi khi thêm tie-break bằng UUID, grep mọi test đang assert thứ tự của tập đó.

## Task 3.6 — trạng thái giữa chừng (đã verify)
- A+B VERIFY ĐỘC LẬP trên cây sạch: `teamTools.test.ts` + `teamToolsGitRead.test.ts` +
  `sortByCreatedAt.test.ts` = **158/158 PASS**. Helper DRY ở `src/utils/sortByCreatedAt.ts` + unit test
  (2 case, gồm tie-break input-order-independent).
- B1 test đổi sang assert TẬP (`[...].sort()`) — đúng, vì thứ tự tên ambiguous là câu hỏi cho user,
  không mang nghĩa sản phẩm.
- CÒN: nhóm C 15 fail (`aiTeamRepo` 14, `aiOfficeRepo` 1) — seed lead thứ hai bằng `db.aiLeads.add()`;
  thiếu test khoá `MAX_LEADS` (đã nhắc worker); `aiTeamRepo.test.ts:296` dồn 1 dòng do replace hàng loạt.

## Task 3.7 (đang làm) — 11 test settings đỏ do thiếu `<AntApp>`
Đo trên `44702411` (trước wave): `tests/components/settings` = **12 failed | 70 passed** (81 file test
tại rev đó; rev hiện tại 89 case). Pre-existing, không do wave.
Gốc duy nhất: `905adebd` (50-03) đổi card sang `App.useApp()` hooks ⇒ test thiếu `<AntApp>` ⇒
`message.success is not a function` / `notification.error is not a function`.
11 case/8 file: BackupExportCard 1, BudgetWarnThresholdCard 2, ConfigProfileExportButton 2,
ConfigProfileImportCard 1, GitHubSyncCard 1, JiraConfigCard 1, NotificationSettingsCard 1,
StoragePersistenceCard 2.
Có ít nhất 1 lỗi KHÁC gốc: `No "TIMER_POPOUT_LABEL" export is defined on the src/utils/timerPopout mock`
⇒ phải phân biệt "harness thiếu App" vs "lỗi thật khác", không đổi cho xanh.

## Bẫy môi trường: repo KHÔNG có `.prettierrc`
`npx prettier --write <file>` dùng default của prettier 3 = dấu nháy kép ⇒ đổi format TOÀN FILE, diff
khổng lồ không liên quan thay đổi. Worker đã bỏ lần chạy đó và làm patch tay. **Cấm** chạy prettier
toàn file trong repo này cho tới khi có `.prettierrc` chốt `singleQuote: true`.
Nếu cần format: chỉ sửa tay đúng dòng, hoặc thêm `.prettierrc` ở task riêng (nhưng sẽ tạo diff lớn).

## Export verify cần `server.fs.allow` cho `pdfjs-dist`
`git archive` + `cp -al node_modules` ở `/tmp` ⇒ vite không resolve được `pdfjs-dist` (ngoài root).
Worker đã workaround; cách của coordinator: `cp -al node_modules` (hardlink) đặt TRONG export, không
symlink — hoặc symlink `knowledge-server` + để nguyên node_modules của repo. Ghi để lần sau khỏi mò.

## Quy tắc pin version (chốt cho Task 3.8 và về sau)
- Pin số **lịch sử** (test migration V33 khoá migration mang số 33; test round-trip khoá tính năng ra
  đời ở v16) = GIỮ, kèm comment nói vì sao số đó bất biến.
- Pin **"latest hiện tại"** (`LATEST_SCHEMA_VERSION).toBe(N)`) = BỎ literal; assert quan hệ
  `db.verno === LATEST_SCHEMA_VERSION`. Đã đỏ liên tục 3 lần bump (V31/V32/V33).
- `CURRENT_SCHEMA_VERSION` / `BACKUP_SCHEMA_VERSION` cùng nguồn ⇒ assert `A === B`, không assert `=== 16`
  hai lần (tautology với hằng).

## Bẫy lớn: 99 `vi.mock(<module>, () => ({ ... }))` thay cả module
Đếm: `grep -rn "vi.mock(.*, () => ({" tests/` = **99 hit trên 103 file có vi.mock**.
Factory object literal **thay toàn bộ module** ⇒ mọi export không liệt kê biến mất. Đây là lý do
`TIMER_POPOUT_LABEL` biến mất ở `NineRouterConfigCard.test.tsx:6` và `GhostDevConfigCard.test.tsx:8`.
Mẫu ĐÚNG: `vi.mock(m, async (orig) => ({ ...(await orig()), onlyStub: vi.fn() }))` (như
`GraphitiSqlConfigCard.test.tsx:6-9`).
KHÔNG sửa 99 chỗ này (diff khổng lồ, mỗi file có lý do riêng — nhiều mock cố ý thay cả module để cô lập
Dexie/tauri). Chỉ sửa file đỏ. Nhưng bẫy này sẽ đỏ tiếp mỗi khi module thật thêm export mới.
Ghi nhận: nếu muốn dọn thật thì làm theo lô, mỗi file có test chứng minh, không gộp vào task nhỏ.

## Bài học: "pin literal để bump không lọt" là lập luận sai trong thực tế repo này
`validateBackup.test.ts:154` có comment "Keep this a LITERAL pin so a bump cannot slip by". Nhưng
V31/V32/V33 đều bump mà pin vẫn đỏ và vẫn không được cập nhật — friction không tạo ra quyết định có ý
thức, chỉ tạo test đỏ bị bỏ qua. Pin number chỉ có giá trị khi nó là **sự kiện lịch sử** ("migration
mang số 33", "tính năng game ra đời ở v16") — còn "latest hiện tại là N" thì phải biểu diễn bằng quan
hệ (`verno === LATEST_SCHEMA_VERSION`, `CURRENT === BACKUP`).

## `schemaV15Migration.test.ts:132` — test stale, KHÔNG phải regression (ca thứ 20)
`SystemTypeSchema` đổi từ enum cố định sang regex mở ở `99b295a7` (261116-e64): loại hệ thống do người
dùng tự định nghĩa, validate bằng `SYSTEM_TYPE_VALUE_PATTERN` (`src/validation/schemas.ts:149-157`).
Test dùng `type: 'INVALID_TYPE'` — chuỗi HOA + gạch dưới, **khớp regex hợp lệ** ⇒ không throw.
Đây là test đúng ý đồ cũ (enum đóng), không phải bug code.
Fix khi ai chạm file: đổi fixture sang chuỗi thật sự vi phạm pattern (vd `'invalid type'` có dấu cách
thường), hoặc bỏ case vì nó đang khẳng định một ràng buộc đã bị thay có chủ ý.
KHÔNG sửa trong Task 3.8 (ngoài phạm vi version pin).

## Telegram bridge CHẾT lúc ~05:00, 3 tin kẹt tới 05:51 (đã khôi phục)
Triệu chứng: `outbox/` có 3 file từ 05:00/05:20/05:45; `ps` không có `telegram-bridge.mjs` (chỉ còn
watcher). Watcher đọc inbox, KHÔNG gửi outbox ⇒ im lặng hoàn toàn, đúng kiểu hỏng khó thấy.
Đã `nohup node scripts/telegram-bridge.mjs >> /tmp/telegram-bridge.log 2>&1 &`, drain 3 tin.
Một tin bị Telegram trả 400 ở parse_mode HTML ⇒ bridge tự retry plain text (cơ chế có sẵn, hoạt động).
BÀI HỌC: kiểm `ps aux | grep telegram-bridge` mỗi lần báo cáo, không chỉ kiểm outbox rỗng.
Nếu muốn tự phục hồi: launchd/cron restart, chưa làm vì ngoài phạm vi.

## Ảnh chụp trạng thái 05:55 (để phiên sau tiếp)
- Code HEAD `beba714c` (đã push). Sau đó chỉ commit docs: `536d4f0d`, `294c9552`, `7b365818`, `9f83fdbf`,
  `dd340b8f`, `9611aab7`, `0e480e1a`.
- Task 3.7 (11 test settings): implement-worker đang sửa, mới 3/8 file (GitHubSyncCard, JiraConfigCard,
  NotificationSettingsCard), tất cả là wrap `<AntApp>`. Còn 5 file + 2 mock `timerPopout`.
- automation-tester đang chạy DEBT-SCAN (quét nợ test theo cụm, chỉ đo không sửa) — chưa ra file.
- Telegram bridge đã chết lúc ~05:00, restart 05:51, đã drain. Nếu sáng sếp thấy thiếu báo cáo 05:00–05:45
  thì đó là lý do.
- Đĩa: ~5.2–5.6GB trống, dao động theo export tạm. Mọi export đã dọn.

## Đĩa: export tạm là nguồn ăn đĩa số 1
Đo 06:03: `/tmp/debt` 888MB (tester) + `/tmp/t36*`, `/tmp/t37c`, `/tmp/t37v`, `/tmp/t38v` (676MB, worker)
⇒ đĩa còn 4.1GB. Đã xoá 4 export của worker.
Quy tắc: export phải xoá NGAY sau khi verify (`rm -rf /tmp/xNN` cùng lệnh với lần chạy cuối). Không
để export qua đêm. `/tmp/debt` của tester đang chạy nên giữ.

## Survey đầy đủ: `vi.mock` object-literal factory — `f5f72394`
File: `.workspace/implement-worker/mock-factory-survey.md` (16.6KB, bảng 44 dòng).
Số đo chính xác bằng script: **220** `vi.mock(` trong `tests/`; **98** factory object-literal trên
**64 file** / **52 module**; **113** đã dùng `importOriginal` (an toàn); **44 factory ĐANG che ≥1 runtime
export** ⇒ đây là danh sách landmine thật, không phải cả 98.
Chỉ đỏ khi có ai thêm import vào module bị mock. KHÔNG sửa hàng loạt: mỗi file có lý do riêng (nhiều mock
cố ý thay cả module để cô lập Dexie/tauri).
Fix khi chạm file vì việc khác:
`vi.mock(m, async (orig) => ({ ...(await orig()), onlyStub: vi.fn() }))`.

## Dọn nợ test bổ sung (sau wave, 06:20 sáng 2026-12-01)

Sau khi đóng 41 test, tôi tiếp tục quét 4 cụm còn lại. Kết quả: **thêm 44 test đỏ pre-existing**, 0 test
xoá, **0 bug app thật** trong số đó.

| Cụm | Fail | Gốc | Xử lý |
|---|---|---|---|
| `tests/services/ai/aiOrchestratorLoop.test.ts` | 8 | (a) 3 case giả định "retry không-tools khi lỗi stream" — bị `0f58b370` **cố ý xoá**; (b) 5 assert `executeToolFn` thiếu 2 arg cuối `undefined, callId` do `b54fba2f` | `81ff7418` — bỏ nhánh `'fallback'` khỏi `it.each`, **thêm** case khoá hợp đồng mới (reject, gọi stream đúng 1 lần, có warn) |
| `tests/db/schemaV15Migration.test.ts` | 1 | `SystemTypeSchema` mở thành regex `99b295a7` | `fe842bd6` — fixture `'invalid-type'` + case mới khoá regex mở + giới hạn 40 |
| `tests/views/ChangeRequestDetailView.test.tsx` | 8 | 4 nhóm: testid `cr-detail-task-search` rơi lên chính `<input>`; link editor chuyển vào Modal ở `f8780806`; accessible name của link button là URL; race `useLiveQuery` | `test(261201-t2a)` — chi tiết dưới |

Đo tại `44702411` (trước Task 2) ra **đúng 8 fail cùng thông báo** cho cả hai file đầu ⇒ pre-existing 100%.
`ChangeRequestDetailView.test.tsx` + `src/views/ChangeRequestDetailView.tsx` không đổi byte nào từ `44702411`.

### Ứng viên "bug thật" duy nhất, đã LOẠI: `crNotesCount`
`tests/views/ChangeRequestDetailView.test.tsx` case `renders a stats strip…`: `GHI CHÚ` = 0 dù seed 2 notes
`entityType:'cr'`. **Không phải bug**: `crNotesCount` là `useLiveQuery` async ⇒ frame đầu `0`. Chạy riêng
lẻ **xanh**; chỉ đỏ khi có test chạy trước (đo được: `deletes the task…` hoặc `renders the muted Chưa…`
đứng trước là đỏ). Đo lại full file 3 lần ⇒ 7 fail ổn định (không flake). Fix là `waitFor`, không sửa logic.

### Cụm 2 (`tests/components` trừ settings): 25 fail — 0 bug thật
15 stale-pin + 10 harness. **Harness có 1 gốc chung đã probe A/B**: `useMessage()` ngoài `<App>` trả `{}`
⇒ `m.success is not a function` ném trong `handleSubmit` **trước** callback. QuickAddBar cùng fixture:
không holder `cb=0`, có holder `cb=1`; task vẫn được tạo. Đây là nợ test (thiếu `<ThemeAppHolder>`), không
phải lỗi app — nhưng **đáng cân nhắc** một lớp: các view/component dùng `useMessage()` nên được test dưới
holder chuẩn; nếu không, mọi callback sau `message.*` đều chết im. Xem mục "Nợ kiến trúc test".
Chi tiết: `.workspace/automation-tester/cluster2-debt.md`.

### Cụm 1 (`tests/views`, `workbench`, `hooks`): 35 fail — 0 bug thật
32 stale-pin, 2 harness, 1 race `useLiveQuery` (đã loại ở trên). Số liệu đã đối soát khớp: 13
`TeamWorkspaceView` + 8 `ChangeRequestDetailView` + 5 `ConfigProfilesView` + 3 `SettingsView` + 3
`CRExplorer` + 2 `PlannerView` + 1 `NotesView` = 35 = 260 − 225.
Nổi bật: `TeamWorkspaceView` 2 case fail vì `beforeEach` đã tạo lead #1 rồi test gọi `createLead` lần 2 ⇒
ăn `LEAD_CAP_MESSAGE`. **Product rule đúng, fixture sai.** Cap `MAX_LEADS` **ĐÃ có test khoá** ở
`tests/services/ai/office/aiOfficeRepo.test.ts:455` (`keeps one director seat: a second lead is refused`,
assert `/1 ghế director/` + `listLeads` length 1) — tôi đã kiểm và **rút lại** nhận định "không có test khoá
cap" ghi trước đó. Fix fixture khi ai chạm file: seed lead thứ 2 thẳng qua Dexie (`db.aiLeads.add(...)`,
mẫu ở `tests/services/ai/office/aiTeamRepo.test.ts:88`), không qua repo. Chi tiết:
`.workspace/automation-tester/cluster1-debt.md`.

`NotesView` probe A/B (cùng fixture): không holder ⇒ `clipboard.writeText` chạy 1 lần, toast KHÔNG hiện;
có `ThemeAppHolder` ⇒ toast hiện. Cùng gốc 12 case cụm 2 (thiếu holder), không phải lỗi tính năng.

## Nợ kiến trúc test: `useMessage()` phải được test dưới holder
10 test harness ở cụm 2 chết vì cùng một lý do. Không sửa app (hành vi ngoài holder là chuyện test, app
luôn chạy trong `ThemeAppHolder` ở `src/AppIntelliJ.tsx`). Nhưng khi viết test mới cho component có `useMessage()`/
`useNotification()`/`useTaskMateModal()`, **luôn** bọc `ThemeAppHolder` (hoặc `<AntApp>`). Ghi vào quy ước
để khỏi lặp lại lần thứ 11.

## Export-verify: PHẢI symlink `knowledge-server`
Dựng lại lần đầu trên HEAD `0f8be4dd` **fail 4 lỗi** `UNRESOLVED_IMPORT`:
`src/services/ai/groundedTurn.ts`, `mcpEvidence.ts`, `src/services/knowledge/changePreview.ts` (và 1 nữa)
import `../../../knowledge-server/src/...`. `git archive` không kèm thư mục đó ⇒ build chết.
Sau `ln -s $PWD/knowledge-server /tmp/xN/knowledge-server` ⇒ **built in 2.07s, exit 0, 0 unresolved**.
Recipe export đầy đủ (đã dùng suốt đêm): `src tests public index.html package.json vite.config.ts
tsconfig.json eslint.config.mjs src-tauri` + `cp -al node_modules` + `ln -s <repo>/knowledge-server`.
Bài học: nếu verify fail kiểu import `knowledge-server`, đó là harness thiếu symlink, **không phải app hỏng**.

## Lint: 1 lỗi pre-existing (`no-restricted-imports`)
`npx eslint src` fail **1 lỗi** trên cây sạch HEAD:
`src/components/palette/__tests__/CommandPaletteModal.test.tsx:4` import `ConfigProvider` từ `antd`.
File + `eslint.config.mjs` **không đổi byte nào** từ `44702411` ⇒ pre-existing, không phải đêm nay.
Gốc: test cần bọc theme nhưng dùng thẳng `antd`, trong khi barrel đã có `ThemeConfigProvider`
(`src/components/ui/config-provider.tsx`, export ở `index.ts:104`). Fix: Task 3.17 (implement-worker).
Ghi chú: `npx eslint tests` còn 2 lỗi nhưng ở `tests/fixtures/guard/bad-import.tsx` — **fixture cố ý vi
phạm** để test rule, không phải nợ; `npm run lint` chỉ chạy `eslint src`.

## Task 4 review `3f544009` — 2 HIGH tìm thấy, đã giao Rev 2
1. **HIGH-1**: guard ở `AIChatDrawer.tsx:652` là **render body** ⇒ throw = crash trắng (không ErrorBoundary).
   Phải dời xuống send path (trước `registry.submit` ở `:1831`), surface bằng `appMessage.error`.
2. **HIGH-2**: ALLOWED list trong structure test có 10 entry, entry "registry tự nó" là **file ma**
   (`grep -c` = 0). Bỏ `__tests__` (idiom `chatDlp.structure.test.ts:63`) ⇒ ALLOWED = **9**.
3. **MEDIUM-1** (đổi kết luận §0): `src/views/AIPopoutView.tsx:62` cast hash không validate;
   `src/context/AIChatContext.tsx:65` rehydrate localStorage chỉ check `typeof type === 'string'`.
   ⇒ guard **có giá trị thật**, không phải code chết. Tôi đã tự verify cả hai.

**Backlog mới (không làm trong Task 4)**: validate `scopeType` khi đọc hash popout và localStorage rehydrate.
Hai nguồn này hiện cho phép `type:'team'` lọt vào drawer. Guard send-path chặn hậu quả, nhưng nguồn vẫn bẩn.
Fix đúng: whitelist `ChatScopeType` ở cả 2 chỗ đọc.

## Gate "test:foundation" — 2 fail pre-existing, 1 cần fix
`npm run test:foundation` trên HEAD (sau khi thêm `.github` vào export): **105/107**.
1. `guardConfig.test.ts > has no remote CI invocation…` — **harness**: `readdirSync('.github/workflows')`
   cần thư mục đó trong cây chạy. Export recipe phải `cp -R .github /tmp/xN/.github`. Không phải app hỏng.
2. `inlineStyleSweep.test.ts > finds no token-valued inline style…` — **nợ thật, nhỏ**:
   `src/components/ai/ChatMessageBubble.tsx:1310` dùng `gap: 6` literal (rule D-10 bắt `\bgap:\s*\d+\b`).
   Token có sẵn (`src/styles/tokens.ts:190` `'--gap-6': '6px'`). Dòng này có từ `060bf272`; đo tại
   `44702411` cũng fail y hệt ⇒ pre-existing. Fix: Task 3.18 (1 dòng).

## Task 4 — gate phải theo "send path", không theo "owner"; 4 test phase51 pre-existing
Architect kiểm §4 và đúng: gate cũ liệt kê theo trục owner nên **bỏ sót 8 suite thật sự bấm Gửi** qua
`handleSendTurn` (`tests/ai/AIChatDrawer*.tsx` ×5, `tests/components/ai/AIChatDrawerNotification.test.ts`,
`tests/ai/__fixtures__/drawerPromptHarness.test.tsx`, `tests/phase51/AIPopoutView.standalone.test.tsx`).
Đo trên archive sạch HEAD: **92/92 xanh** ⇒ gate bổ sung hợp lệ.

`tests/phase51/groundingSuppression.test.tsx` + `standaloneAffordances.test.tsx` có **4 test đỏ
pre-existing** — đo giống hệt tại `44702411` (trước Task 2) và tại HEAD ⇒ **không** do `AIChatDrawer.tsx`
đổi 655 dòng trong wave. **Loại khỏi gate Task 4**; ai chạm 2 file này thì mở một task riêng, không gộp.

**Harness:** `cp -R .github` bắt buộc (guardConfig ENOENT nếu thiếu); `cp -al node_modules` (hardlink)
chứ không symlink — symlink làm mất `pdf.worker` khi Vitest resolve. `form.tsx` WIP của session khác
**không** nằm trong `git archive` ⇒ archive sạch không dính; không cần chốt nó trước khi làm Task 4.

## Quy tắc comment trong test (rút ra đêm nay, lỗi lặp 2 lần)
Trong cùng một đợt sửa cluster 2, worker viết 2 comment **dẫn chứng không tồn tại**:
1. `ChangeRequestsView.test.tsx`: "the task row is what carries it now" — `TaskLeafTitle`
   (`CRExplorer.tsx:61-69`) chỉ render `task.name`, không render system code.
2. `DayColumnHeader.test.tsx`: "the same approach `plannerDarkSurface.test.ts` uses" — file đó **không
   tồn tại** (grep = 0).

Assert của cả hai đều đúng; chỉ lý do bịa. Loại lỗi này nguy hiểm vì nó làm người đọc sau tin một
precedent không có thật. Quy tắc: comment giải thích phải kiểm được — không nêu file/test chưa grep,
không "chắc là", không "same approach X".

## Sweep D-10: wave-06 (12) + wave-07 (5) — ĐÃ XỬ LÝ
Sau khi `eedf45d2` sửa `ChatMessageBubble.tsx:1310` (`gap: 6` → `var(--gap-6)`), wave-05 sạch nhưng
wave-06 còn **12 vi phạm** (backlog cũ ghi 11 — regex thật trên HEAD cho 12) ở 2 file:
`src/workbench/DocumentSetDetail.tsx` (11: 7 `fontSize`, 4 `gap`) và
`src/workbench/toolwindows/UtilityToolPanel.tsx` (1 `gap: 4`). Provenance: lần chạm cuối `aed6444d` là
ancestor của `44702411` ⇒ pre-existing.

Quét sau khi wave-06 sạch lộ thêm **wave-07: 5 vi phạm** ở `src/views/ChangeRequestDetailView.tsx`
(744 `gap:6`, 850 `gap:2`, 952 `gap:2`) và `src/views/ItemInsightView.tsx` (482 `gap:6`, 509 `gap:24`).
Provenance `c20d21d6` / `95ffef2a`, cả hai trước `aed6444d` ⇒ pre-existing.

Cả 17 vi phạm quy về token sẵn có (`--gap-2/4/6/8/12/24`, `--font-size-small/xs`), **0 token mới**.
`inlineStyleSweep` giờ bằng `[]` cho mọi manifest.

## TaskDrawer timeout — chẩn đoán thật, không phải app treo
`getAllByRole('button')` trong jsdom với drawer 595 node tốn **~270s** (tính accessible name cho từng
node ⇒ `getComputedStyle` cascade nổ), trong khi `getAllByText` tốn 5ms. Đây là giới hạn jsdom, không
phải component chậm. Fix `d5bf477c`: `querySelectorAll('button')` + filter theo `textContent` và
`!aria-label`, assert `toHaveLength(1)` trước click; timeout 90000→20000. Đo sau fix: **3.4s, 11 pass +
1 skip**. Bẫy phụ: `TaskDrawerPlanning` có preset trùng nhãn `2h`/`+30m` nhưng mang aria-label `Plan …`
⇒ lọc theo aria-label là bắt buộc.

## Quét rộng 09:40 — 14 test đỏ pre-existing NGOÀI 4 cụm đã quét
Chạy broad (`tests/components tests/services tests/db tests/validation tests/utils tests/hooks tests/views
tests/workbench tests/ai tests/phase51`) trên `git archive 0806bb25`: **3334 test, 3317 pass, 16 fail**.
Phân loại từng cái bằng export thứ hai tại `44702411`:

| Test | Kết luận |
|---|---|
| `phase51/groundingSuppression` (3) | pre-existing (đã biết) |
| `phase51/standaloneAffordances` (1) | pre-existing (đã biết) |
| `ai/ChatInputBar` (2) — "triggers file selection… in Tauri app", "triggers file picker… /file" | pre-existing, đỏ y hệt tại baseline |
| `ai/groundedSynthesis` "31. reduces very large evidence" | pre-existing |
| `ai/queryOnlyEndToEnd` "deleted-path guard: no phase-28 PLAN…" | pre-existing |
| `utils/desktopNotification` "sends notification via sendNotification in Tauri" | pre-existing |
| `phase51/standaloneAttachmentPersistence` (2) | pre-existing |
| `ai/office/AgentOfficeComponents` TeamSidebar live usage (3) | pre-existing, cùng `toHaveTextContent` |
| `phase51/chatConfig` (2) | **harness**: export phải kèm `vite.chat.config.ts`; thêm vào ⇒ 6/6 xanh |
| `components/changeRequests/ChangeRequestModal` | **nhiễm chéo broad run**: 4/4 pass khi chạy riêng ⇒ thuộc nợ 44 `vi.mock` landmine |

**Vì sao 4 cụm trước bỏ sót:** cụm được chia theo thư mục + danh sách file của automation-tester, nhưng 8
file này nằm rải rác (`tests/ai`, `tests/utils`, `tests/phase51`, `tests/components`) và không nằm trong
danh sách fail nào của tester. Bài học: **quét theo danh sách file là không đủ** — chỉ chạy broad mới thấy.

**Recipe export bổ sung:** phải kèm `vite.chat.config.ts` nữa (đã thiếu `knowledge-server` + `.github`).

## Task 4 XONG (commit `b6c6c211`, `a83c3aca`, `fdcd35af`, `345613d2`) — verify độc lập ĐẠT
- `src/components/ai/runtime/turnOwner.ts` (39 dòng): `Record<ChatScopeType, TurnOwner>` đủ 8 khoá,
  `assertConversationScope` ném `TURN_OWNER_MISMATCH`.
- Guard ở send path `AIChatDrawer.tsx:1590-1603`; `useChatTurn` nhận `scopeType?` optional.
- 14 case mới / 3 file. Gate §4.4 **92/92**; §4.1–4.3 **359/359**; tsc 0; eslint 0.
- **Mutation tự chạy**: gỡ block guard ⇒ case team đỏ, case global xanh. Guard thật.

### Backlog mới từ Task 4: composer xoá text trước khi guard chạy
`ChatInputBar.handleSend` gọi `clearInput()` **rồi** `onSubmit` (`ChatInputBar.tsx:209-233`) ⇒ user gõ
text, bị từ chối (team scope, mất quyền, policy blocked), text mất. Không sửa đêm nay: đây là hành vi
chung của MỌI lỗi submit, không riêng team; đổi thứ tự ảnh hưởng toàn drawer và có thể gây text cũ tồn
trong composer sau khi gửi thành công. Muốn sửa: `handleSend` chỉ clear **sau** khi `onSubmit` resolve
thành công — cần khảo sát mọi call site trước.

### Bổ sung design Rev 3 (đã duyệt bằng lời, không sửa file design)
Case hành vi `tests/ai/turnOwnerGuard.test.tsx` — design Rev 3 chỉ có structural pin, và mutation chứng
minh structural pin **không phân biệt** guard hoạt động với guard bị xoá. Đây là lỗ hổng thật của design,
bổ sung đúng chỗ.

## ĐÍNH CHÍNH SỐ ĐO ĐĨA: export chỉ tốn ~32MB, không phải 888MB
Suốt đêm tôi (và worker) lo đĩa vì `du -sh /tmp/xN` báo ~888MB. **Sai.** Đo thực nghiệm:
```
before=$(df -k / | tail -1 | awk '{print $4}'); dựng export; after=...
df báo tốn 32MB, xoá thu lại 31MB, trong khi du báo 888MB
```
Lý do: `cp -al node_modules` là **hardlink** — `du` đếm mỗi inode một lần cho mỗi tên, nhưng đĩa chỉ có
một bản. Cái tốn thật chỉ là `src/` + `tests/` (~32MB).
⇒ Từ giờ ước lượng đĩa bằng `df`, không bằng `du` trên thư mục hardlink. Các quyết định "ngưỡng 2GB"
dùng `df` đúng, nhưng con số chi phí export phải là ~32MB.
Ghi chú: `/tmp` tổng chỉ 0B theo `du` (hardlink), nhưng thực tế có vài MB file lẻ của worker.

## ĐÍNH CHÍNH (sau khi probe): KHÔNG phải lỗi `threadId`
Ghi chú trước trong file này nói send thứ hai rơi vì `AIChatDrawer.tsx:1618` `if (!threadId) return;`.
**Sai.** Probe chèn `console.error` vào đúng dòng đó trên archive sạch: **0 hit** — nhánh không bao giờ chạy.

Nguyên nhân thật (probe từng bước):
- `PROBE_BAR_SEND` chỉ in 2 lần (`/plan`, `/status`); lượt thứ 3 **không vào `handleSend`**.
- Lượt 3: composer vẫn giữ draft cũ `" /status "`; `fireEvent.change` set `" /overdue "`; effect seed
  draft trong `AIChatDrawer.tsx:960-986` chạy lại và ghi đè về `''` trước khi click ⇒ `handleSend` đọc
  rỗng ⇒ `if (!trimmed) return`.
- Gốc: `acquireSharedRegistry` là **module-global keyed theo db** (`conversationRuntimeRegistry.ts:516-530`,
  same db → adopt instance). Mount lại drawer trên cùng db ⇒ runtime cũ (kèm `draft`) sống lại và effect
  seed ghi đè draft vừa gõ.
- Kiểm chứng: fixture dùng **db mới mỗi lượt** ⇒ 5/5 pass.

Phạm vi thật: **rất hẹp** — chỉ khi remount drawer trên cùng db và gõ+gửi trong cùng một nhịp render.
Người dùng thật gõ chậm hơn nhiều. Ghi backlog, không sửa đêm nay, không cần quyết định sản phẩm ngay.

**Bài học quy trình:** worker báo nguyên nhân không kèm probe; tôi chuyển tiếp cho sếp thành quyết định
sản phẩm. Từ giờ: nguyên nhân phải kèm bằng chứng probe (log nhánh chạy, hoặc mutation chứng minh điều
kiện cần), nếu không thì ghi "nghi ngờ, chưa xác nhận".

## CHỐT 2026-12-01: KHÔNG batch-vá `vi.mock` object-literal
Worker đo thật trên export sạch: vá cả 77 factory nội bộ sang
`async (importOriginal) => ({...(await importOriginal()), ...fixtures})` rồi chạy đúng 49 file bị chạm:
- HEAD nguyên: **661/664 pass** (3 đỏ pre-existing)
- Sau khi vá: **660/664 pass** (4 đỏ)

⇒ Vá mechanical làm đỏ THÊM 1 ca (`AIChatDrawerIsolation > keeps a composer draft per tab across tab
switches`): spread kéo module thật (`pptxExport` → `pdfjs-dist` chuỗi nặng) vào graph ⇒ timing khác.
Đã kiểm chứng ngược: chỉ vá mock `pptxExport` là ca đó đỏ, revert là xanh. Vá không sửa được ca nào
trong 3 đỏ pre-existing.

**Quy ước chốt:** file nào chạm thì vá mock file đó, có chạy lại test thật để đối chiếu. KHÔNG sed hàng
loạt, KHÔNG cấp task riêng. 41 landmine còn lại (nặng nhất: `nineRouterTokenService` 18 export,
`graphitiRules` 13, `taskRepo` 7) là nợ dọn-dần.

## QUY TẮC TEST (2026-12-02, từ 2 lỗi cùng kiểu trong một đêm)
"Mutation đỏ" KHÔNG chứng minh test đi đúng nhánh mà production đi. Đã hai lần trong đêm 2026-12-01/02:
1. Test race cursor viết theo thứ tự **tăng dần** ⇒ lần ghi cuối tình cờ là tin mới nhất ⇒ bỏ transaction vẫn xanh.
2. Test app-exit chỉ abort khi turn đang **prepare** (reject) ⇒ nhánh `.catch`; production ca phổ biến là turn đang **stream** (resolve) ⇒ nhánh `.then`. Sửa `.catch` mà mutation vẫn đỏ — nhưng đỏ vì test đi nhánh khác.

**Luật:** khi test một nhánh xử lý lỗi, assert **trạng thái trung gian** trước khi kích hoạt để test tự chứng minh nó đang ở đúng đoạn code. Ví dụ: `expect(registry.peek(key)?.isRunning()).toBe(true)` trước khi abort — chứng minh turn đã qua `start()`, không phải đang prepare. Không có assert đó thì mutation đỏ là bằng chứng yếu.

Liên quan: [[probe-before-escalating]].

## Phase 3 UI/UX backlog (từ uiux-reviewer `d99b1cef`, đo Chrome thật)
Đã giao sửa trong đợt: P3-H1 (badge contrast 1.81:1), P3-H2 (ô tìm co 14px), P3-M1 (Esc đóng modal),
P3-M3 (gián đoạn không có chữ cho người nhìn), P3-M4 (nút "Tiếp tục" hứa quá).

Còn backlog:
- **P3-M2**: row **user** khớp tìm kiếm mất nền nhận diện (light `#e4ecff → #f7f8fa`, dark `#1e3156 → #171d27`) — tin của "Bạn" hết trông là của mình. Sửa: highlight phải cộng thêm, không thay nền row.
- **P3-L1**: `offset={[-6,4]}` làm badge đè chữ "Chat" 4.5×2.5px.
- **P3-L2**: ≤480px hàng camera (gồm nút 💬 Chat) vẽ ngoài vùng stage bị clip — lỗi hàng có sẵn từ trước, phase 3 thêm control vào đúng vùng hỏng.
- **P3-L3**: hai nút cùng chữ "Xoá" cùng lúc ở game modal.
- **P3-L4**: nửa nền của highlight gần vô hình (1.06:1); chỉ vạch trái 3px làm việc. Nếu giữ vạch thì ghi rõ trong code là chủ ý.
- **P3-L5**: `type="search"` bật nút xoá native của Chrome cạnh nút "Xoá" → hai affordance.

## M-3 refusal row mồ côi — BACKLOG có lý do kỹ thuật (2026-12-02)
Đo của code-reviewer: gửi thiếu key ⇒ 1 user row; thêm key gửi lại ⇒ **2 row trùng** (row mồ côi vào cả backup).

**Không sửa được rẻ.** implement-worker trace cụ thể: `userRowPromise` bắt đầu ghi **trước** prelude
(`AIChatDrawer.tsx:1697`) vì `buildTurn` cần `resolveRetryUserMessageId` — tức prelude phụ thuộc row id.
Đảo thứ tự ⇒ prelude phải tự tạo row hoặc nhận id rỗng, và `retryUserMessageId` reuse (D-14) dựa vào
"row tồn tại trước khi turn chạy". Muốn đúng phải đổi contract của `buildTurn` + `saveMessage` + đường retry,
kèm test cho cả 3 đường (send thường, refusal, retry reuse).

⇒ Backlog. Không vá nửa vời.

## Phase 3 — CHỐT NGÀY 2026-12-02 (5/5 đạt, 0 finding chặn)
uiux-reviewer chốt cuối trên `e8b248bc`, báo cáo `2ff43714` (`.workspace/uiux-reviewer/phase3-final-gate.md`):
- P3-M1 ĐẠT — Esc#1 xoá query, Esc#2 đóng modal; `chatEscapeAction` quyết định tại capture listener
- P3-M5 ĐẠT — 0 tràn ở 360/375/420/480 + drawer 900 (trước 15px)
- P3-L2 ĐẠT — 10/10 nút bấm được ở 375/480/900
- P3-H2 ĐẠT — 110/122/158/206/287px, không hồi quy
- P3-H1 6.51/6.54 + P3-L1 `overlap.x = 0` — không bị chạm

**Còn mở, KHÔNG chặn, KHÔNG do phase 3:**
- Camera hàng ở 1280 lòi 2px phải stage (nút F). Đối chứng build `a5424a6d`: `camera right = 901` ở CẢ HAI rev ⇒ `right: 312px` cứng. Muốn đóng thì đổi sang tính theo bề rộng sidebar.
- P3-M3: checkpoint gián đoạn đã có tooltip, đường thoát vẫn là "gửi lượt mới". Muốn đóng thì cần thêm nút dismiss xoá checkpoint.
- UAT U1/U2 (LLM thật) đang chạy. U3 (Oracle) vẫn chặn bởi Q3 — không có credential trên máy.

## Chú thích đĩa (2026-12-02 03:30)
watchdog.sh logged `freed=0MB` mọi lượt; pattern `/tmp/x[0-9]*`. Ba lần reviewer báo `/tmp` mất giữa lúc chạy
(`crX`, `p3w-*`, `qz1`) — KHÔNG khớp pattern nào của watchdog. Nguyên nhân chưa xác định:
nhiều khả năng macOS periodic cleanup hoặc turn cắt ngang (reviewer tự ghi "watchdog + turn cắt ngang" nhưng không có bằng chứng).
Hệ quả thực tế: mỗi lượt reviewer dựng lại export, tốn thêm ~3-5 phút. Giải pháp: dedupe bằng cách dùng tên dir khớp
`/tmp/qz*` (đã làm và sống tới hết).

## UAT U1/U2 XONG (2026-12-02, LLM thật) — commit `7777a9f2`
- **U1 PASS**: `lead→An` 1 row, `An→lead` 1 row, `chatMessages` cùng id cả hai; đáp án lead dẫn 13 token
  đặc trưng của An (`list_linked_items`, `search_knowledge_base`, `reconciliation`, `query_tasks`…).
- **U2 PASS 3/3 shell**: drawer/game gọi `search_chat_history` + `read_chat_turn`; team gọi
  `search_team_history` + `read_team_turn`. Chi tiết `KHO-4471` nằm trước context boundary, model vẫn tìm ra.
- **U3 vẫn CHẶN**: Q3 — `~/.taskmate/telegram-bridge/secrets.json` không tồn tại, không có nguồn credential
  Oracle nào tôi được phép dùng. Cần sếp: tên profile Oracle (id/name trong `oracleConnections`) + xác nhận
  đường SSH sống. **Không** paste connection string vào planning/commit.

### Lỗi assertion tự phát hiện (lần thứ 3 trong đêm, cùng lớp)
Assertion U1 bản đầu đếm mọi token ≥4 ký tự ⇒ xanh nhờ từ chung (`chưa`, `kiểm`, `nhóm`, `liên`).
Đã sửa: lọc stopword tiếng Việt + đòi ≥1 token **đặc trưng** (có số, gạch dưới, hoặc ≥8 ký tự) và ≥4 token
nội dung. Chạy lại: 23 shared / 13 distinctive ⇒ pass thật.
Đây là lần thứ 3 cùng một lớp lỗi (cursor race ascending, app-exit prepare-vs-stream, và cái này).
**Luật bổ sung:** khi assertion dựa trên "chồng lấn token/văn bản", phải có ít nhất một điều kiện chứng minh
nó không thể đạt được bằng từ vựng chung của câu hỏi.

## Camera bar: đóng cả 2 lỗi tràn (2026-12-02, `936be7c6` + `ad0bc379`)
1. **Tràn phải 9px** (reviewer báo 2px — sai): `right: 312px` cứng trong khi `.ai-office-game__side`
   là 320 + 1px border = 321px. Thay bằng `--ai-office-side-w: 321px` + `calc(... + 7px)`, dùng chung
   cho camera và minimap.
2. **Tràn trái 57px ở 1440** (có sẵn từ HEAD): bar rộng 760px trong stage 709px, thò trái dưới
   `.workbench-toolwindow-left` ⇒ nút 🌗 không bấm được. Thêm `max-width: calc(100% - var(--ai-office-side-w) - 14px)`
   + `flex-wrap: wrap`.

Đo sau (probe `.workspace/coordinator/probe-camera-edge.mjs` + `probe-camera-clip.mjs`):
| w | camW | stageW | tràn trái | tràn phải | nút chặn |
|---|---|---|---|---|---|
| 900 | 384 | 598 | -8 | -206.2 | — |
| 1280 | 463 | 581 | -111.6 | -7 | — |
| 1440 | 702 | 709 | 0 | -7 | — |
| 1680 | 794 | 901 | -100.5 | -7 | — |

375/900/1280: 💬 Chat + badge vẫn `insideStage`, 0 control ngoài stage. tsc 0, eslint 0, flowV3 6/6.

Side effect worker báo: 1680 gọn hơn (4→3 hàng nút). Không hồi quy.


## ĐĨA: nguyên nhân thật là Chrome shard trong $TMPDIR (2026-12-02, `45259b0f`)
`du -shx "$TMPDIR"` = 21GB; `find $TMPDIR -maxdepth 2 -type d -name client` = **1 528 thư mục / 20.6GB**.
Mỗi lần Chrome headless tạo một `<random>/client` ~12MB. Dọn xong: 1.34GB → **22.7GB** free.

**Vì sao mọi lần dò trước trượt:** `$TMPDIR` trên macOS là `/private/var/folders/.../T`, KHÔNG phải
`/tmp`; watchdog chỉ quét `/tmp -name 'x[0-9]*'`. Ba lần reviewer báo "/tmp bị xoá giữa lúc chạy" nhiều
khả năng là hệ quả: đĩa cạn ⇒ Chrome tự dọn cache vùng tạm.

**Đã sửa:** watchdog dọn `find "${TMPDIR:-/tmp}" -maxdepth 2 -type d -name client -mtime +1`, chỉ khi
đĩa > 4GB. Ghi vào `scripts/TELEGRAM_BRIDGE.md` mục Chính sách đĩa.

**Luật:** trước khi kết luận "đĩa thấp do repo/export", luôn chạy `du -shx "$TMPDIR"` trước. Đo bằng
`df -k /`, không `du` trên hardlink.


## BÀI HỌC 2026-12-02: mutation "xanh" chỉ có nghĩa trong phạm vi test đã chạy
code-reviewer báo 3 lỗ test-teeth (M3/M4/M5). Tôi tự mutation xác nhận:
- **M3 đúng**: thay `liveTurnIdsRef.has(...)` bằng `false` ⇒ **56/56 xanh**. Nhánh `isLive` không có test nào đi qua.
- **M5 đúng**: đổi `clearChatTabCheckpointIfOwned` thành xoá mù ⇒ **56/56 xanh**.
- **M4 SAI**: họ chạy mỗi `chatTabCheckpoint.test.tsx` (11 test) và kết luận "không test nào bắt". Test source-order nằm ở
  `tests/ai/aiOfficeGameChatSearch.test.ts`; chạy đủ 3 file thì mutation **đỏ**.

⇒ Khi đánh giá "test có răng không", phải chạy **đúng bộ file** mà lỗi đó chạm tới, không phải file gần nhất trông liên quan.
Coordinator cũng phải nêu rõ bộ file khi giao verify — reviewer không tự suy ra được.

## ARIA: tablist chỉ một tab-stop (APG Tabs Pattern)
`tabIndex={isActive?0:-1}` trên control con trong `<div role="tab">` tạo tab-stop **thứ hai** trong tablist ⇒ sai chuẩn.
APG: chức năng phụ của tab đi qua phím trên tab (Delete đã đóng tab) hoặc context menu, **không** qua control con trong tab order.
Nút "Đóng tab" có sẵn `tabIndex={-1}` là đúng. Hệ quả phải nói rõ: bàn phím thuần không Tab tới được marker;
đường thoát bàn phím là gửi lượt mới (như trước P3-M3). Pointer + screen reader (AX tree) dùng được.

## QUY TRÌNH (2026-12-02, sếp hỏi "vẫn còn blocker, UAT chưa hiệu quả à")
Sếp đúng một phần, và phần sai là trách nhiệm của coordinator.

**Sự thật:** BLOCKER bàn phím ở `878707d9` (05:34) là code do coordinator TỰ VIẾT cho P3-M3, viết sau khi
UAT đã chạy xong (~04:00). Nó không nằm trong phạm vi UAT (UAT phủ routing + history tool ở LLM thật), và
coordinator push mà không qua review chéo trước.

**Cái bắt được nó:** review chéo (code-reviewer + uiux-reviewer) + mutation testing. Không phải UAT, không
phải vitest.

**Hai lỗ thật trong quy trình:**
1. UAT chỉ phủ luồng LLM/routing, KHÔNG phủ UI component. Đừng cậy UAT để duyệt UI.
2. Không có cổng nào buộc review chéo TRƯỚC khi push code UI mới. Coordinator tự viết + tự test + tự tin
   rồi push, review chạy sau — đúng thứ tự ngược.

**Luật mới (áp dụng từ giờ):**
- Code UI mới (component, interaction, a11y) ⇒ **uiux-reviewer rà trước khi push**, không phải sau.
- Code logic mới ⇒ code-reviewer rà trước khi push nếu chạm >50 dòng hoặc đường lỗi.
- Self-review + vitest + mutation KHÔNG thay thế được mắt khác. Đã 3 lần trong 2 đêm tự đánh giá sai.
- Nếu vì lý do nào đó vẫn push trước, phải nói rõ trong báo cáo "chưa qua review chéo" — không được
  trình bày như đã xong.

## BACKLOG: Shift+Delete để bỏ dấu gián đoạn bằng bàn phím (2026-12-02)
Hiện nút bỏ dấu `tabIndex={-1}` (đúng APG: tablist một tab-stop). Hệ quả: bàn phím thuần không tới được;
đường thoát là gửi lượt mới — tiêu một lượt AI để xoá một nhãn cảnh báo, không ngang giá.

Đề xuất của uiux-reviewer: thêm `Shift+Delete` trong `handleKeyDown` của tab (đã có chỗ, đã có guard
`e.target !== e.currentTarget`) ⇒ vẫn 1 tab-stop, APG nguyên vẹn, bàn phím có đường thoát.

**Không làm trong đợt đóng finding** vì: key binding mới = bề mặt rủi ro mới (xung đột roving tabindex /
type-ahead), cần test mới + đo Chrome + bàn với sếp. Ghi đây để không quên.

## ĐÓNG: tab chat thiếu viền focus bàn phím (2026-12-02, HEAD 3c36f88b)
`ChatTabBar.tsx:238` đặt `outline: 'none'` inline vì tab tự vẽ viền active ⇒ tab inactive focus bằng phím
không có dấu hiệu gì. Có từ `6d60b069` (feat 25.1-05), không phải đợt này, nhưng nút bỏ dấu mới nằm trong
tab cũng thừa hưởng ⇒ sửa luôn.

Cách sửa: CSS lần đầu trong component này (`chatTabBar.css`), scoped dưới `.ai-chat-tab-bar` (class đặt trên
tablist), chỉ `:focus-visible` nên click chuột không có viền. Tái dùng `--accent` sẵn có của workbench tokens.

Test pin đúng 3 thứ bị phá được: rule tồn tại + `2px solid`, không có `:focus` trần, class nằm thật trên
tablist. Đo 3 mutation (xoá rule / `:focus-visible`→`:focus` / bỏ class) đều đỏ. jsdom không match
`:focus-visible` và không so được stylesheet với inline style, nên pin ở source là mức cao nhất jsdom with tới —
phần "mắt thấy viền" do uiux-reviewer đo Chrome.

## SỬA: viền focus vẫn hỏng sau 3c36f88b — inline style thắng CSS (HEAD 9a7400d3)
uiux-reviewer đo Chrome: `:focus-visible = true`, selector khớp, `--accent` resolve đúng — mà computed
`outline: none 3px`. Nguyên nhân: `ChatTabBar.tsx` đặt `outline: 'none'` **inline**; inline thắng mọi rule
author bất kể specificity. Test tôi viết ở 3c36f88b xanh vì jsdom không tính cascade inline-vs-class.

**Bài học (lặp lại lần thứ 2 trong 3 đêm):** test pin CSS ở source chỉ chứng minh "chuỗi có trong file",
KHÔNG chứng minh "pixel đổi". Khi sửa thuộc tính mà inline style có thể đè, phải (a) pin sự VẮNG MẶT của
inline qua `element.style` trên DOM thật trong jsdom (cái này jsdom làm được — đã thêm), và (b) nhờ người
khác đo Chrome. `:focus-visible` bản thân nó thì jsdom không bao giờ match — miễn bàn.

Fix: `outline: none` chuyển vào CSS, block đặt TRƯỚC rule `:focus-visible` (cùng specificity, sau thắng).

## SỬA: toast đè ray bên — `right: 130px` (cùng commit)
Đo 1280/1440/1680: toast đè 191px lên ray 321px, ray `z-index: 6` > toast `5` ⇒ bị che hẳn. Cùng loại số
copy tay với `312px` cũ của camera. Đổi sang `calc(var(--ai-office-side-w) + 7px)`; đo lại -7px.
**Còn 1 chỗ cùng bệnh CHƯA kiểm:** các số tuyệt đối khác trong `aiOfficeGame.css` (grep `right:\s*\d+px`).

## SỬA TIẾP: toast đổi sang biến ray lại sai ở màn hẹp (HEAD e8bc3d53)
Đo 6 độ rộng bằng Playwright sau 9a7400d3: 1280/1440/1680 cách ray 7px, NHƯNG dưới 900px
`.ai-office-game` chuyển `flex-direction: column` ⇒ ray thành panel DƯỚI stage, offset 321px đẩy toast
328px vào giữa scene (cùng lỗi "đọc không nổi", chỉ khác lý do). Thêm `right: 8px` trong block 900px sẵn có.

**Bài học:** đổi một số tuyệt đối sang biến vẫn có thể sai nếu biến đó chỉ đúng ở MỘT layout trong hai. Phải đo
mọi breakpoint mà layout đổi hướng, không chỉ width desktop.

## PHẠM VI: TaskMate CHỈ desktop (sếp chốt 2026-12-02 00:27 qua Telegram)
"Taskmate chỉ dùng màn hình desktop, ko cần fix cho màn hình nhỏ hay mobile."

**Từ giờ:**
- Bug/nghiệm thu chỉ đo ≥1280. Không mở finding cho ≤900, ≤480, 375.
- Khung = 1280/1440/1680 (đúng bộ width camera/toast đã đo).
- Các media query ≤900/≤480 đã có trong `aiOfficeGame.css` từ trước: **giữ nguyên, không sửa thêm, không xoá**
  (xoá là thay đổi không ai yêu cầu, rủi ro không đáng).

**Ngoại lệ duy nhất đã làm và GIỮ:** `e8bc3d53` thêm `.ai-office-game__toasts { right: 8px }` trong block
≤900px. Không phải để hỗ trợ mobile — đó là để bù đúng lỗi bản sửa `9a7400d3` của tôi gây ra (dùng biến ray
ở layout mà ray đã xuống dưới). Bỏ nó đi là đưa lỗi trở lại. 2 dòng, không mở rộng phạm vi.

## PHASE 3 — ĐÓNG HẲN (2026-12-02, uiux-reviewer `7a0da2b7`)
Reviewer dựng `git archive b0180522` (có `9a7400d3` + `e8bc3d53`), Chrome thật DSR 2:
- Focus tab inactive bằng ArrowRight: light `solid 2px rgb(47,98,216)`, dark `rgb(106,155,255)`, offset 2px — ĐẠT
- Click chuột tab: `:focus-visible false`, `outline: none` — ĐẠT
- Toast 1280/1440/1680: right 885/1045/1285, stage kết thúc 892/1052/1292 ⇒ cách ray 7px — ĐẠT
- Màn hẹp đo để tham khảo, KHÔNG mở finding (chốt `18e412dd`)

**0 finding chặn.** Hai lỗi đóng trong đợt này — inline `outline` đè CSS rule, và toast đè ray 191px — đều do
review chéo bằng phép đo tìm ra, không phải tự review.

## Export verify còn thiếu `.github/` (2026-12-02)
`npm run test:foundation` trên export `git archive HEAD -- src tests ...` đỏ giả ở `guardConfig.test.ts`:
`ENOENT scandir '.github/workflows'`. Không phải regression. Thêm `.github` vào `git archive` ⇒ 4/4 pass.

Đã cập nhật memory `export-verify-tauri-and-knowledge-symlink`: export chuẩn cần **`.github` + `src-tauri` +
symlink `knowledge-server`**. Thiếu 1 trong 3 là lỗi giả.

## ĐÓNG: scopeType đọc từ nguồn ngoài app không kiểm (HEAD 18ec2165)
Nguồn: backlog Task 4 MEDIUM-1. `AIPopoutView.tsx` (hash + 2 IPC payload) và `AIChatContext.tsx`
(localStorage `planner:ai_chat_scope`) đều `as ChatScopeType`. `type:'team'` lọt được ⇒ drawer nhận scope do
coordinator sở hữu; guard send-path chặn hậu quả nhưng nguồn vẫn bẩn.

`isChatScopeType()` dựng bằng `new Set(Object.keys(OWNER))` — `OWNER` là `Record<ChatScopeType,…>` nên thêm
scope mới vào union là tự động vào whitelist, không có bảng thứ hai để quên.

Test pin: union đúng/`'TEAM'`/`'constructor'`/non-string, và **call site** ở source (đổi về `as ChatScopeType`
⇒ đỏ). Comment trong file được strip trước khi match vì chính comment có nhắc tới cast cũ.

Đo: `tests/ai` + `tests/phase51` + `src/views` = 1282 test / 11 fail; so từng dòng FAIL với baseline cùng
lệnh ⇒ **giống hệt** ⇒ pre-existing, không phải diff này.

## ĐÓNG: `knowledgeLinkTools.test.ts` — 3/4 ca đỏ vì thiếu CR fixture (HEAD 1c189b8a)
`createTask` gọi `assertSystemInCrTargets` (từ `647bc180`, 31.2-03) đòi CR tồn tại, nhưng test tạo task với
`crId` hardcode mà không seed CR ⇒ ném "Change Request không tồn tại" **trước** khi chạm thứ nó muốn kiểm.
Không phải regression của wave nào — test này viết trước khi taskRepo re-axis.
Fix: seed 1 CR tối thiểu trong `beforeEach`, dùng hằng `CR_ID` thay literal 3 chỗ. 3 failed → 4/4 pass.

**Bài học:** test đỏ vì *fixture thiếu tiền đề* trông y hệt test đỏ vì *hành vi sai*. Trước khi sửa code, đọc
stack: ở đây stack trỏ `taskRepo.ts:23` trong `beforeEach`-adjacent setup chứ không phải assertion.

## SỬA LẠI: whitelist scopeType nhận luôn `team` — lỗi trong lần sửa đầu (code-reviewer FINDING-1)
`isChatScopeType` dựng bằng `Object.keys(OWNER)`; `OWNER` **có** `team` ⇒ hàm nhận đúng thứ commit `18ec2165`
nói phải chặn. Reviewer probe được hậu quả thật: drawer adopt thread team ⇒ `/clear` (không đi qua
`assertConversationScope` vì nó không phải turn) xoá `chatMessages` của thread team; và mở với
`?scopeType=team&scopeId=x` tạo row backup validator từ chối ⇒ **cả backup không nhập lại được**.

Sửa: tách **shape** khỏi **admission**.
- `isChatScopeType` = shape (union), `team` hợp lệ.
- `isConversationScopeType` = shape && `OWNER[t] === 'conversation'`.
- `parsePersistedScope` / `parseScopeFromHash` = hàm thuần, test được hành vi (FINDING-3).
- `AIChatDrawer.currentScope` thu scope không được nhận về `global` — điểm duy nhất bootstrap + `/clear` +
  send cùng đọc, thay vì chỉ chặn ở send path.
- `restoreBackup:134` dùng `threadScopeParts` (FINDING-2); thêm `game` vào danh sách prefix của nó.

**Bài học:** "dựng whitelist từ chính nguồn sự thật" chỉ đúng khi nguồn đó = tập được phép. `OWNER` là
ánh xạ owner, không phải tập admission — dùng nó làm whitelist là biến mọi key hợp lệ thành key được phép.

## SỬA HƯỚNG LẦN 2: giữ toast, chặn từng đường ghi (thay vì thu scope về global)
Thu `currentScope` về `global` **làm mất hành vi tốt hơn**: `tests/ai/turnOwnerGuard.test.tsx` (có sẵn
trong repo) đòi scope `team` ⇒ **toast + giữ draft + 0 row**. Bản thu-về-global gửi tin nhắn vào global
im lặng — an toàn nhưng người dùng gõ vào phòng team lại thấy nó chạy ở phòng khác.

Hiện tại: `currentScope` giữ nguyên danh tính (để send path từ chối bằng toast, đúng copy cũ), và
`scopeAdmitted = isConversationScopeType(currentScope.type)` chặn **mọi đường ghi bền vững**:
1. bootstrap tab (2 effect)
2. `handleClearContext` — toast riêng "không xoá từ khung chat được"
3. `handleAddTab` — nút "+" luôn hiện, trước đó tạo tab được trong scope team
Send path vẫn `assertConversationScope` như cũ.

Mutation đo: bỏ guard bootstrap ⇒ đỏ 2; bỏ guard `/clear` ⇒ đỏ 1; nới admission về shape ⇒ đỏ 2.
`teamScopeAdmission.test.tsx` (từ probe của reviewer) + `turnOwnerGuard.test.tsx` cũ: 20/20 xanh.

**Bài học:** "chặn Ở ĐIỂM ĐỌC DUY NHẤT" chỉ tốt khi hành vi ở điểm đó đúng. Ở đây điểm đọc duy nhất
(`currentScope`) còn phải giữ danh tính scope để trả lời đúng cho người dùng — nên chặn phải nằm ở từng
đường ghi, không phải ở chỗ suy ra giá trị.

## ĐÓNG: admission scope — 3 vòng review, 4 ca test trong repo (HEAD 4b977f8d)
Chuỗi sửa: `18ec2165` (sai: whitelist = `Object.keys(OWNER)` ⇒ nhận `team`) → `d4da7173` (tách shape/admission,
chặn 5 đường ghi) → `4b977f8d` (pin ca close-tab còn thiếu).

`tests/ai/teamScopeAdmission.test.tsx` có 4 ca; mỗi ca ứng với 1 mutation đã đo đỏ:
| Mutation | Ca đỏ |
|---|---|
| bỏ guard bootstrap | creates no tab + no tab strip |
| bỏ guard `/clear` | leaves the team thread untouched |
| bỏ guard `doDelete` (close-tab) | closing a leftover team tab keeps its messages |
| nới admission về shape | cả 4 |

Ca control "global vẫn clear được" giữ lại để một `/clear` chết hẳn không thể xanh.

**Chính sách đã chốt:** nút "Xoá toàn bộ lịch sử AI" là nuclear — xoá cả thread team/game. Copy đã nói đúng
sự thật. Không phải lỗ.

**Bài học lặp lần 3:** guard "không tới được" luôn là giả định, không phải kết luận. Reviewer probe ra leftover
tab vẫn render. Nếu không đo được thì viết test cho nó, đừng suy luận.
