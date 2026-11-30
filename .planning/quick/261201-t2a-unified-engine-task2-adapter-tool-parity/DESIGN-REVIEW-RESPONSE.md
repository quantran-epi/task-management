## Rev 6 — amend thứ tự (hướng A) sau review tìm lỗ hổng thứ tự

**Nguồn**: code-reviewer ⇒ coordinator verify độc lập trong code.

### Lỗ hổng
Rev 5 §1 P1 đòi `db.chatThreads.get(threadId)` + assert `scopeType==='game' && scopeKey==='game:'+teamId`, nhưng "thread game" nằm ở Task D (§5.2) và §7 ghi "C đầy đủ sau D". Ở Task A, game thật đang là: thread id `'ai-office-game'` (không phải UUID), `scopeKey 'ai-office-game'` (`aiOfficeGameChat.ts:92-97,225-226`), `saveMessage` no-op ⇒ **không tồn tại thread game** để P1 pass hay để assert `game:<teamId>`.

### Chốt: HƯỚNG A — Task A chỉ drawer, game port sang adapter ở Task D
| Khía cạnh | Hướng A (chốt) | Hướng B (loại) |
|---|---|---|
| Task A phạm vi | drawer + `turnAdapter`/`turnPrompt` | + tạo thread game + `ChatScopeType 'game'` + enum backup + v16 |
| Thread nửa vời | không (thread `'game'` sinh ra khi đã đủ enum/validator/persist) | có, từ A tới D |
| Backup self-reject | không (enum `backupSchemas.ts:184` + validator + v16 cùng D) | có, nếu A tạo thread `'game'` trước khi enum có `'game'` |
| DLP trước persist | gate land đúng lúc bật persist | phải giữ gate chặt trước khi persist ở D, dễ sơ suất |
| Adapter | 1 adapter cho drawer; game 2 đường tới D | 1 adapter từ đầu |
| Commit A | nhỏ | to, kéo schema/backup của D lên |

### Đã amend (DESIGN `261201-t2a`)
1. **§2 Task A Files**: `KHÔNG chạm AIOfficeGame.tsx / aiOfficeGameChat.ts`. Prompt game (mục 2), `gameTurnContexts` map (R3-HIGH-1, mục 4), `gamePrompt.golden.ts`, `turnAdapter.gameContexts.test.ts`, case game trong `turnAdapter.test.ts` — **dời Task D**. Verify Task A chỉ còn drawer + `eslint … AIChatDrawer.tsx`. Commit message bỏ "+game".
2. **§3 Task B Files**: `aiOfficeGameChat.ts` dời sang D; `toolPayload.ts` là hàm thuần, test thuần (`shell:'drawer'` vs `shell:'game'` cùng tập tool), wiring game chuyển D.
3. **§4 Task C Files**: bỏ `AIOfficeGame.tsx`; game giữ `compactChatHistory` tới D.
4. **§5 Task D mở rộng**: "Persistence game + DLP + **port game sang adapter**", thêm **Files** đầy đủ + **Port game — 6 việc** (AbortController, `createOrGetThread`, `buildTurn`, `gamePrompt`, tool payload, compaction, tests) + **thứ tự nội bộ (a→d)** ở §5.2.
5. **§7 thứ tự**: `A (DRAWER) → B (thuần) → C (DRAWER) → D (+ PORT GAME) → E`; thêm lý do + đánh đổi (A–C có 2 đường dựng request, D xoá đường cũ cùng commit) + rủi ro commit D lớn (§8).
6. **§9 DoD**: điều kiện sau-D gắn nhãn rõ; grep invariant `prepareGameChatTurn` phải rỗng sau D.
7. **§1**: `GameHostContext` ghi chú "Task A dựng kiểu sẵn, chưa caller; D port".
8. **§12**: `6b` ghi chốt hướng A + lý do loại B.

### Không đổi
Mọi cơ chế Rev 5 (P1 scope assert dạng per-tab, DLP một cửa, `Map<ConversationKey, GameTurnContext>`, `ThreadMissingError`, backup v16, allowlist 14 entry) — chỉ **đổi task chứa** các phần game.

### Tự kiểm Rev 6
| Cơ chế | Rủi ro | Kết luận |
|---|---|---|
| 2 đường dựng request trong A–C | sửa bug một đường bỏ sót đường kia | test chéo `aiOfficeGameChat.test.ts` xanh liên tục; D đổi sang adapter rồi mới xoá đường cũ |
| Port game dồn vào D | commit lớn | cho phép commit con trong D; mỗi commit con tự xanh; DLP gate đã thiết kế xong từ Rev 5 |
| Thread `'game'` chỉ sinh ở D | P1 assert `game:<teamId>` không test được ở A | test fixture thread `'game'` dựng trong DB test của D; Task A guard test dùng thread `team:<id>` cho case mismatch |
| E sau D | `search_chat_history` game chưa có ở A–D | đúng; E vốn đã sau D |
| `GAME_CHAT_KEY` còn sống tới D | badge/queue vẫn dùng key cũ trong A–C | không đổi hành vi, không rò rỉ: grep `GAME_CHAT_KEY` chỉ phải rỗng **sau D** (đã ghi §9) |

# DESIGN-REVIEW-TASK2 response — quick 261201-t2a

## Vòng 4 — Rev 5 (1 HIGH / 2 MEDIUM / 4 LOW) — BẢN KHOÁ

### R4-HIGH-1 — assert scope P1 mâu thuẫn per-tab thread ✅ ĐÃ SỬA
- **Sửa spec đúng dạng** (§1 P1):
  - game: `thread.scopeType === 'game' && thread.scopeKey === 'game:' + hostContext.teamId`
  - drawer: `thread.scopeType === hostContext.scope.type && (thread.scopeKey === input.scopeKey || thread.scopeKey.startsWith(input.scopeKey + ':chat:'))`
- **Lý do ghi rõ**: `chatTabRepo.ts:51` sinh `scopeKey: \`${input.scopeKey}:chat:${id}\``, còn `input.scopeKey = buildScopeKey(...)` = `cr:<id>` ⇒ literal bằng-nhau sẽ ném `THREAD_SCOPE_MISMATCH` ở **mọi** lượt drawer. Đã ghi "cấm implement literal assert bằng nhau".
- Test: 4 tổ hợp drawer dùng thread per-tab thật ⇒ pass; thread team cho lượt game ⇒ fail; thêm ca prefix `cr:ab` vs `cr:abc`.

### R4-MEDIUM-2a — `TurnSlot.signal` lan sang Task 1 + `mcpClient` không nhận signal ✅ ĐÃ SỬA (chọn hướng đơn giản)
- **Bỏ `TurnSlot.signal` hoàn toàn** ⇒ không sửa `conversationRuntimeRegistry.ts` (Task 1 đã land), Files Task A không đổi.
- **Chỉ P3 compaction** nhận `input.signal` (host sở hữu, đã có trong `BaseAdapterInput`).
- **P6 discovery KHÔNG huỷ được** — `discoverGraphitiSqlMcpTools`/`discoverGatedMcpTools`/`discoverServerTools`/`fetchServerTools` (`mcpClient.ts:540,548,499,438`) không có tham số signal; web fallback tự dựng `AbortController` + 10s timeout (`:380-381`). Ghi **trần** ở §1 P6 + §9 DoD + backlog §12 item 6.
- Test `turnAdapter.abortSignal.test.ts`: chỉ assert P3 abort + Stop giữa P6 ⇒ settle rồi ném ở P7. **Không** assert "discovery bị huỷ".

### R4-MEDIUM-2b — render path grounded bị xếp nhầm là dead ✅ ĐÃ SỬA
- §1 nhánh + §12 backlog chia đúng:
  - **DEAD**: `executeGroundedTurn` (`groundedTurnDeps.ts:122`), `setGroundedTurnTestHooks.{runGroundedTurn,executeGroundedTurn}`, `routedScopeByTab` + `ScopeChipsBar` block, `clarifyByTab`/`IntentRoutingPrompt` nhánh drawer.
  - **KEEP (đang sống)**: `GroundedAnswerCard`/`EvidenceOnlyCard`/`SeedEntityCard` (`ChatMessageBubble.tsx:824,839`), `handleEvidenceOnlySynthesize` (`AIChatDrawer.tsx:1982`), `synthesizeFromStoredEvidence`, `updateChatMessageGrounding` + DLP gate `grounding`.
- Khớp 3 điều chốt của coordinator; xoá mâu thuẫn (a)/(b) vs (c).

### LOW
- **R4-LOW-1**: chốt **một** con số toàn DESIGN — **9 writer** (2 gated + 5 team `task-3` + 2 metadata-only) + 5 delete/clear + 1 restore ⇒ **14 entry**; ngưỡng fail = "writer thứ 10". Sửa §0.3, §5.1, §9, §11.
- **R4-LOW-2**: mô tả `turnAdapter.guard.test.ts` đổi sang `db.chatThreads.get(threadId)` + thêm case `THREAD_SCOPE_MISMATCH`.
- **R4-LOW-3**: `restoreBackup` entry → `restore: true, gated: false` + ghi chú trusted path; structure test quét cả helper `add(targetDb.chatMessages, …)`; **không** tính vào 9 writer.
- **R4-LOW-4**: ghi chú ~68 chỗ test `saveMessage`, spot-check 4 suite đều seed thread; danh sách suite scoped khi implement (§5.3).

### Amend sau APPROVE — 3 LOW doc-only (Rev 5, không Rev 6)
- **L1**: `BackupChatThreadRecordSchema.scopeType` là **literal** `z.enum(['global','task','cr','system','document','team','remote'])` tại `backupSchemas.ts:184` (không dùng `ChatScopeType`) ⇒ thêm `'game'` trực tiếp; `BACKUP_SCHEMA_VERSION` cùng file `:938`. §5.4 cite cả hai.
- **L2**: `DrawerHostContext.scope` = `ActiveScope` (`AIChatDrawer.tsx:276`, dùng `ChatScopeType` + `id/title`), không phải `ChatScope` (type này không tồn tại).
- **L3**: `input.signal` cho game do **shell** tạo `AbortController` trong `AIOfficeGame.tsx` (mỗi submit, abort khi Stop). Không tạo ⇒ P3 compaction game không huỷ được, chỉ bail ở P7 checkpoint (registry `isCancelled` vẫn thắng); trần `completeJson` 10s. Backlog §12 item 6 = `mcpClient` nhận signal.

### Tự kiểm Rev 5
Prefix `scopeKey + ':chat:'` không nhầm `cr:ab` với `cr:abc` (có `:chat:` chặn); legacy thread không có `:chat:` phủ bởi nhánh `===`; bỏ `TurnSlot.signal` ⇒ nếu Task D bật compaction cho game thì shell giữ `AbortController` (không sửa Task 1); Stop giữa P6 chờ ≤10s — ghi trần.

## Vòng 3 — Rev 4 (1 HIGH / 5 MEDIUM / 3 LOW)

### R3-HIGH-1 — holder đơn × per-thread key ⇒ 2 team đè roster ✅ ĐÃ SỬA
- **Nguyên nhân**: `gameChatKey(threadId)` biến game thành nhiều conversation; registry chỉ serialize **trong một key**. Hai team ⇒ 2 entry ⇒ pump song song ⇒ `gameTurnHolder.set()` của B ghi đè `current` mà runLoop A đọc để trả `office_roster`.
- **Sửa**: `gameTurnContexts: Map<ConversationKey, GameTurnContext>` + `setGameTurnContext(key, ctx)` / `readGameTurnContext(key)` / `clearGameTurnContext(key)`. `createGameTurnDeps(db, key)` đóng gói key vào `executeToolFn` ⇒ mỗi lượt đọc đúng context của mình. `gameTurnHolder` (một ô) bị xoá.
- Test `turnAdapter.gameContexts.test.ts`: A running, set ctxB, gọi `office_roster` cho keyA ⇒ roster A; keyB ⇒ roster B; `clearGameTurnContext(keyA)` chỉ xoá A.
- DESIGN §2, §11.

### R3-MEDIUM-1 — allowlist thiếu writer thứ 9 ✅ ĐÃ SỬA
- Thêm `{ fn:'buildRuntimeDeps', metadataOnly:true, task:'task-3' }` (`teamRunCoordinator.ts:1944`, nơi override `saveMessage`); giữ `finalizeAttempt:1451`. Đếm chính xác **9 writer** (2 gated + 5 team + 2 metadata-only); 5 file delete/clear chỉ liệt kê.
- DESIGN §5.1.

### R3-MEDIUM-2 — Stop không huỷ fetch nặng ✅ ĐÃ SỬA
- `TurnSlot` thêm `readonly signal: AbortSignal`; `pump` tạo `AbortController` mỗi pending; `abortEntry` abort nó cùng `cancelled`. Adapter truyền `AbortSignal.any([host, slot])` vào `compactThreadContext` + MCP discovery ⇒ Stop huỷ fetch ngay, không chỉ bail ở checkpoint sau. Game không cần controller riêng — registry sở hữu.
- Test `turnAdapter.abortSignal.test.ts`.
- DESIGN §1, §5.1.

### R3-MEDIUM-3 — DoD grep tự mâu thuẫn ✅ ĐÃ SỬA
- Grep đổi thành `grep -n "clearGameTeamTranscript" src/components/ai/AIOfficeGame.tsx → rỗng` (chỉ caller). Helper `aiOfficeGameFlow.ts:74` giữ nguyên cho `aiOfficeGameFlowClear.test.ts`.
- DESIGN §9.

### R3-MEDIUM-4 — deleteTeam ⇒ row mồ côi ✅ ĐÃ SỬA (ở owner state)
- Chặn **trong `chatRepo.saveMessage`**: đọc `chatThreads.get(threadId)` **trong cùng transaction** trước `chatMessages.add`; không có thread ⇒ `ThreadMissingError` ⇒ không row rác. Engine đã catch save error ⇒ turn `error`, dữ liệu không hỏng. P7 re-check để báo sớm. Không cần disable nút xoá team (band-aid).
- Test `chatRepoThreadGuard.test.ts` + `clearGameThread.test.ts`.
- DESIGN §1, §5.3.

### R3-MEDIUM-5 — grep DoD quét `__tests__` ✅ ĐÃ SỬA
- `grep -rn --exclude-dir=__tests__ --exclude='*.test.ts' --exclude='*.test.tsx'` ⇒ loại `aiOfficeGameFlowClear.test.ts:28,29` (fixture); đếm 9 khớp allowlist.
- DESIGN §9.

### R3-LOW-1 — game prompt không golden ✅ ĐÃ SỬA
- `gamePrompt.golden.ts`, 2 tổ hợp (broadcast, directed), clock cố định ⇒ pin 100%, không chỉ contains-check.

### R3-LOW-2 — P1 không assert scope ✅ ĐÃ SỬA
- P1 assert `thread.scopeType`/`thread.scopeKey` khớp shell/scope ⇒ `THREAD_SCOPE_MISMATCH` (bắt truyền nhầm thread team cho lượt game).

### R3-LOW-3 — import còn sót ✅ ĐÃ SỬA
- Task D xoá **cả** `AIOfficeGame.tsx:34` import và `:980` call.

### Coordinator chốt (không thuộc review)
- **Không khôi phục grounded submit**; case đã gỡ là đúng.
- **Không xoá dead grounded surface trong wave** — backlog riêng (`executeGroundedTurn`, `setGroundedTurnTestHooks`, `routedScopeByTab`, `clarifyByTab` nhánh drawer, grounded render path).
- **GIỮ `updateChatMessageGrounding` + DLP gate cho `grounding`** dù grounded submit đã gỡ: IndexedDB còn row legacy, backup cũ restore chúng, nút "Tạo câu trả lời từ bằng chứng" vẫn sửa ⇒ trường vẫn vào transcript/backup ⇒ phải gate. Ghi rõ trong DESIGN §5.1.
- Bảng "nhánh ở shell" (§1) **bỏ** dòng grounded/evidence-only (không còn nhánh production).

### Tự kiểm Rev 4
Bảng 9 ca ở DESIGN §11 phần "Tự kiểm Rev 4": Map phình (bounded, clear ở 4 chỗ), cùng-key ghi đè (pump serialize), `AbortSignal.any` fallback, abort muộn vô hại, `saveMessage` guard chỉ phủ drawer+game (team = task-3), boundary ghi khi thread mất (best-effort đã bọc try), deleteTeam giữa lượt (dữ liệu không hỏng), golden game thứ tự field, P1 mismatch.

## Vòng 2 — Rev 3 (1 BLOCKER / 2 HIGH / 3 MEDIUM / 3 LOW)

### R2-BLOCKER-1 — prelude ngoài slot ⇒ tái race Task 1 §A2b ✅ ĐÃ SỬA
- `buildTurn` chỉ validate input **đồng bộ** (không await, không DB) rồi trả `{prepare, deps}`. Toàn bộ P1–P7 (thread check, config, compaction, history, intent, tools discovery, build request) chạy **trong `prepare(slot)`**, mỗi bước có `slot.isCancelled()` checkpoint.
- Test mới `turnAdapter.prelude.test.ts`: turn1 prepare treo ở compaction stub → turn2 submit cùng thread ⇒ spy chứng minh `compactThreadContext`/`getMessagesByThreadId`/`discoverGraphitiSqlMcpTools` **không** chạy lần hai tới khi turn1 settle.
- DESIGN §0.7, §1, §2.

### R2-HIGH-1 — golden bất khả thi (clock/DB fragments) ✅ ĐÃ SỬA
- Mọi fragment động resolve ở **shell**: `systemInstruction`, `referencedFilesBlock`, `mentionedContexts`, `conventionsSegment`, `graphitiSkillSegment`, `clock.{todayStr,weekday,time}` nằm trong `DrawerHostContext` (required). Adapter **không** gọi `dayjs()`/`getTodayDateString()`/`loadMultiRepoConventions()`/`getGraphitiSkillSegment()`.
- Golden fixture chụp với clock cố định `2026-01-15 / Thursday / 09:30` + DB seed cố định; script `capture-drawer-prompt.mjs` chạy **trước** refactor, commit cùng Task A để diff = 0.
- DESIGN §1, §2.

### R2-HIGH-2 — "một cửa ghi" là an toàn giả ✅ ĐÃ SỬA
- Scope chốt rõ: một cửa **chỉ drawer + game**. Team transcript ghi thẳng là **allowlist tường minh** (đã grep + map hàm): `teamTranscriptRepo.ts:168 saveTeamMessage`, `:234 saveRuntimeTeamMessage`, `:291 dualWriteTeamMessage`, `:418 insertReportMessage`, `:445 supersedeTeamMessage` — mỗi entry `task:'task-3'` + comment `// ponytail: Task 3`.
- Verdict cấu trúc dùng `WRITE_ALLOWLIST` 11 entry (7 ghi + metadata-only + delete). Site thứ 12 chưa khai báo ⇒ fail. `teamRunCoordinator.ts:1451,1944` metadata-only (đã đọc code).
- TODO Task 3 ghi trong §7 + comment; xoá 5 entry khi Task 3 land và grep comment phải về 0.
- DESIGN §0.3, §5.1, §7, §9.

### R2-MEDIUM-1 — `getThreadById` không tồn tại ✅ ĐÃ SỬA (và tự kiểm phát hiện thêm)
- Không có `getThreadById`. **Không** dùng `getThreadByScope` như đề xuất ban đầu: drawer per-tab thread có `scopeKey = 'cr:<id>:chat:<uuid>'` (`chatRepo.ts:205-220`) không khớp `buildScopeKey` ⇒ lookup theo scope sẽ trả undefined ⇒ `THREAD_MISSING` sai.
- Chốt: P1 = `db.chatThreads.get(threadId)`; game tạo thread qua `createOrGetThread({scopeType:'game'})` rồi truyền `thread.id`. Ghi ở §11 Tự kiểm (đây là lỗ tự phát hiện khi rà vòng 3).

### R2-MEDIUM-2 — `validateBackup.test.ts` fail ✅ ĐÃ SỬA
`:153` pin `CURRENT_SCHEMA_VERSION === 15`, `:202` `envelope.schemaVersion === 15` → đổi sang **16** (literal) cùng Task D; file vào verify list.

### R2-MEDIUM-3 — `aiOfficeGameFlowV3.test.ts:95` fail ✅ ĐÃ SỬA
Source-assert `'clearGameTeamTranscript'` → `'clearGameChatThread'` + assert âm; file vào verify Task D.

### L1 — pin tautology ✅ ĐÃ SỬA
`schemaV33Migration.test.ts` pin **literal 33**. 2 test stale (`schemaV27:76` pin 30, `schemaV31:27` pin 31) **không** sửa — ngoài phạm vi, fail ở HEAD, đề xuất quick dọn riêng; ghi §5.5 + §9.

### L2 — handler che tool thật ✅ ĐÃ SỬA
`GAME_EXTRA_TOOL_HANDLERS` allowlist tên hằng; `extraTools`/`extraToolHandlers` key set phải khớp; name lạ ⇒ `EXTRA_TOOL_NOT_ALLOWLISTED`.

### L3 — conn-string mask ✅ ĐÃ SỬA
Giữ `scheme://` + `@host`, mask `user:pass` → `•••:•••`. Test: `oracle://scott:tiger@db1:1521/XE` ⇒ `oracle://•••:•••@db1:1521/XE`; `oracle://db1:1521/XE` không đổi.

### Tự kiểm Rev 3
Bảng 13 ca ở DESIGN §11. Phát hiện + sửa 1 lỗ: P1 dùng `getThreadByScope` sẽ sai cho drawer per-tab thread ⇒ đổi sang `db.chatThreads.get(threadId)`.

## Vòng 1 — Rev 2

Ngày: 2026-11-30 · Reviewer: solution-architect-reviewer · Responder: solution-architect
DESIGN Rev 2: `.planning/quick/261201-t2a-unified-engine-task2-adapter-tool-parity/DESIGN.md`
Review gốc: `DESIGN-REVIEW-TASK2.md` (3 BLOCKER / 4 HIGH / 4 MEDIUM / 3 LOW)

## Kết luận

Vòng 1: 14/14 xử lý (11 sửa, 3 ghi nhận). Vòng 2: 9/9 xử lý. Vòng 3: 9/9 xử lý. **Vòng 4: 7/7 xử lý — Rev 5 là bản khoá trước implement.** Không sửa `src/`.

## BLOCKER

### B1 — DLP bypass qua `grounding` + `generatedFiles[].content` ✅ ĐÃ SỬA (một cửa, schema-level)
- **Chọn hướng chống bypass vĩnh viễn**: DLP nằm **trong `chatRepo`**, không ở shell. Mọi writer `chatMessages` đi qua đó ⇒ không caller nào (engine, drawer eager, game, compaction boundary, grounded update) bypass được.
- `sanitizeChatRow` phủ `content` (mọi role) + `generatedFiles[].content`; `updateChatMessageGrounding(id, grounding, db)` (**mới**) thay `db.chatMessages.update(...{grounding})` tại `AIChatDrawer.tsx:2042` và phủ toàn bộ string leaf của grounding (conclusion/claims[].text/unsupportedParts/coverageWarnings/citation label).
- **Schema-level ép**: test liệt kê `Object.keys(ChatMessage)` — key text mới mà không khai báo báo sanitize ⇒ fail. Không thể thêm trường free-text "quên gate".
- Test cấu trúc: `chatMessages.add|update|bulkAdd` chỉ ở `src/db/repositories/` + allowlist `teamRunCoordinator.ts:1451,1944` (**đã đọc code: metadata-only** `runStatus/stopReason/incomplete/batchId/assignmentId/attemptNo`, không free-text).
- DESIGN §5.1.

### B2 — Không bump ⇒ backup mới fail cả file trên app cũ ✅ ĐÃ SỬA
- `BACKUP_SCHEMA_VERSION` 15→16, `z.literal(16)`. App mới accept ≤16 (code `validateBackup.ts:150` đã reject `> CURRENT`).
- App cũ gặp v16: envelope reject **trước** validate bảng ⇒ message `Phiên bản sơ đồ (16) không tương thích (chỉ hỗ trợ phiên bản 15)`. Không còn ca "fail vì row `'game'` rơi vào enum" ⇒ lý do đúng, không báo nhầm "dữ liệu hỏng".
- `ImportPreviewModal` thêm nhánh `envelope/schemaVersion` → Alert "Backup được tạo bởi phiên bản app mới hơn. Cập nhật app rồi import lại."; ẩn danh sách row lỗi (không có).
- Test `schemaVersionCompat.test.ts`: payload 16 trên validator cấu hình 15 ⇒ `valid:false` với **duy nhất** envelope message chứa "16"; 15 trên code mới ⇒ valid; 16 trên code mới (row game hợp lệ) ⇒ valid.
- DESIGN §5.4.

### B3 — Clear/cascade dùng `entityId`, xoá cả team thật ✅ ĐÃ SỬA
- Hàm mới `clearGameChatThread(db, teamId)` lọc `scopeType === 'game' && scopeKey === 'game:<teamId>'` — **không** dùng `entityId`.
- `AIOfficeGame.clearTranscript` đổi sang hàm mới; grep `clearGameTeamTranscript` trong `src/components` phải rỗng. Helper cũ giữ cho ngữ nghĩa team (không xoá).
- `deleteTeam` (`aiTeamRepo.ts:554`) cascade thêm `where('scopeKey').equals('game:'+id)` (messages + thread), cùng transaction.
- Xoá **cả messages + thread** ⇒ reload không hồi sinh khung rỗng; lần sau tạo thread mới ⇒ key mới.
- Test: team thread + game thread cùng `entityId` ⇒ clear chỉ xoá game; deleteTeam xoá cả hai.
- DESIGN §5.3.

## HIGH

### H1 — DLP khác shell, user row không mask ✅ ĐÃ SỬA (gate ở repo ⇒ đồng nhất)
- Bảng role × shell trong §5.1: **mask mọi role ở mọi shell** vì gate nằm ở `saveMessage` chứ không ở shell.
- Drawer eager-save và game engine-persist đều đi qua `saveMessage` ⇒ cùng mask. Không còn "game mask, drawer raw".
- Lý do mask cả user: user dán secret là đúng ca leak vào transcript/backup; chi phí 1 regex sync. Hệ quả ghi rõ: transcript hiển thị cũng đã mask (không giữ raw ở UI) — đánh đổi có chủ đích, khớp capability 10.

### H2 — Regex không phủ tool output thật ✅ ĐÃ SỬA (đổi trọng tâm)
- **Biện pháp chính = cấu trúc**: engine **không bao giờ** persist tool result. Đã verify 3 call site ghi (`chatTurnRuntime.ts:392` user, `:694` assistant, `contextCompaction.ts:178` boundary) chỉ nhận câu user gõ / câu trả lời model / summary model. `toolResult` chỉ vào `onToolEvent` (in-memory) + context loop. Test cấu trúc grep cưỡng chế.
- **Lớp phụ**: thêm **một** rule regex conn-string không keyword (`scheme://user:pass@host`) + test true/false positive.
- **Trần ghi rõ (không giấu)**: dữ liệu nghiệp vụ model tóm tắt (bảng khách, số dư, tên) không khớp regex ⇒ không mask. Giảm thiểu: prompt Oracle/SSH trả tổng hợp, `pruneToolOutputsInMessages` bound context, không persist raw. UAT có case Oracle echo. DESIGN §5.1 + §8.

### H3 — Compaction vs user row ✅ ĐÃ SỬA (chốt thứ tự)
- Thứ tự chốt §1: `getThreadById` (throw `THREAD_MISSING` nếu chưa có) → config → compaction (chỉ đọc row **đã persist**) → history → tools → prompt.
- **Tin hiện tại không bao giờ nằm trong `history`**: engine nhận `request.text` riêng, tự append làm message user cuối trong loop (`chatTurnRuntime.ts:425-427`) ⇒ compaction không thể prune/sai thứ tự tin đang gửi; không phụ thuộc timing eager-save.
- Game `persistUserMessage:true`: engine ghi user row trong `start`, **sau** khi request dựng ⇒ không ảnh hưởng history lượt này.
- Test: thread rỗng ⇒ `shouldCompactThread` not-needed, no-op, history `[]`, không throw; thread 20 tin ⇒ 1 boundary; tin hiện tại không bị prune.
- DESIGN §1, §4.

### H4 — "byte-identical" khó, nhánh stateful ✅ ĐÃ SỬA (golden + discriminated + phân nhánh)
- Thay mô tả bằng **golden fixture**: `tests/ai/__fixtures__/drawerPrompt.golden.ts` chụp `systemMessages[0].content` + `tools.map(name).sort()` **trước refactor** cho 4 tổ hợp scope (task / cr / global standalone / remote); `turnAdapter.golden.test.ts` khớp 100%, diff = fail.
- `hostContext` thành **discriminated union** `DrawerHostContext | GameHostContext` với field cụ thể (scope, systemInstruction, referencedFilesBlock, mentionedContexts, isStandaloneChat, isCrScope, currentRemoteTarget, attachedPaths,…) — không `Record<string, unknown>`.
- **Bảng nhánh ở lại shell** (§1): clarify continuation, slash, grounded/evidence-only (grounded ghi qua `updateChatMessageGrounding`), reference/attachment resolution, eager user row. Adapter chỉ phục vụ ordinary turn drawer + game.

## MEDIUM

### M1 — `office_roster` intercept ✅ ĐÃ SỬA
`buildTurn` nhận `extraToolHandlers`; `runLoop` do adapter dựng và dispatch handler **trước** `dispatchAiToolCall`. Handler `office_roster` đọc `gameTurnHolder.current` tại thời điểm dispatch (closure), không đọc lúc build. Test `turnAdapter.roster.test.ts`: roster trả từ holder; `dispatchAiToolCall` không được gọi cho `office_roster`; tool khác vẫn dispatch.

### M2 — `gameChatKey` khi thread chưa load ✅ ĐÃ SỬA
`gameKey: ConversationKey | null`; `subscribeView`/`abort`/`submit` chỉ chạy khi non-null; snapshot fallback `EMPTY_UI_SIGNAL` (module const); không tạo entry rỗng, không key tạm. Reload giữa turn: `thread.id` ổn định (unique index `scopeKey`) ⇒ key không đổi. Test mount-chưa-thread.

### M3 — history tools thread-scoped ✅ ĐÃ VERIFY, không cần sửa
`getTeamTurn(threadId, turnId)` (`teamTranscriptRepo.ts:580-587`) từ chối khi `row.threadId !== threadId`; `buildTeamBm25Docs(threadId)` = `readThreadMessages(threadId)` — **thuần thread-scoped**, không phụ thuộc team membership. Test cross-thread refuse + đúng thread content.

### M4 — clear khi turn chạy ✅ ĐÃ SỬA
Nút Clear `disabled` khi `phase !== 'idle' || queuedCount > 0` (tooltip "Dừng lượt đang chạy trước khi xoá"); handler trước xoá vẫn `registry.abort(gameKey,'user-stop')` + `await registry.peek(gameKey)?.drainPersistence()`. Test: clear khi running ⇒ không row mồ côi.

## LOW

### L1 — §7 thiếu path/schema test ✅ ĐÃ SỬA
`src/services/ai/__tests__/inLoopCompaction.test.ts` (path đúng); thêm `tests/db/schemaV27Migration.test.ts`, `schemaV31Migration.test.ts`, `schemaV33Migration.test.ts` vào verify Task D. **Đã chạy xác nhận** 2 test schema đang FAIL ở HEAD (`LATEST_SCHEMA_VERSION = 32` vs pin 30/31) — Task D thay literal bằng `LATEST_SCHEMA_VERSION`.

### L2 — `redactRanges` không tồn tại ✅ ĐÃ SỬA
Khai báo rõ là **hàm mới** trong `chatDlp.ts`: reverse-order replace span bằng `getMaskedReplacement` (`dlpMasker.ts:84`).

### L3 — composer disable mơ hồ ✅ ĐÃ SỬA
`disabled = !thread || !draft.trim()`; **không** disable khi running (queue, Task 1 M-1).

## Tự kiểm Rev 2 (cơ chế mới sinh race mới nào)

| Cơ chế mới | Race/rủi ro | Kết luận |
|---|---|---|
| DLP trong `saveMessage` | Grounded update vẫn đi đường khác | Đã thay bằng `updateChatMessageGrounding`; test cấu trúc quét `chatMessages.update` ngoài allowlist |
| DLP trong `saveMessage` | Boundary summary (compaction) chứa raw tiền thân | Mask boundary như mọi text; content boundary là summary model, không raw |
| `sanitizeChatRow` theo schema | Thêm key text mới quên khai báo | Key-enumeration test fail ⇒ buộc khai báo |
| `THREAD_MISSING` bước 0 | Game submit trước khi thread tạo | Shell tạo thread trước submit; test guard |
| Compaction ở bước 2 | Thread vừa tạo, chưa có message | `shouldCompactThread` trả not-needed; test thread rỗng |
| `gameKey = null` | `useSyncExternalStore` với null key | Subscribe no-op; snapshot module const ⇒ không loop |
| Clear xoá cả thread | Entry cũ còn sống trên key cũ | Entry chỉ chết khi app-exit (Task 1 §A3b); key cũ không có thread ⇒ không subscribe mới; test clear-rồi-mở-lại |
| backup v16 | Backup 15 của người dùng hiện tại | accept ≤16; test 15-trên-code-mới |
| `extraToolHandlers` | Handler trùng tên tool dispatch | Handler ưu tiên trước `dispatchAiToolCall`; test roster |
| `teamRunCoordinator` update allowlist | Team thêm free-text update sau này | Test cấu trúc quét key free-text trong patch ⇒ fail nếu thêm |

## Verify không đổi

`npx tsc --noEmit`; `npx eslint <scoped>`; `npx vitest run <scoped>`; `git diff --check`. Không `npm test` full. Không push.
