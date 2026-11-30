# Task 2 — kế hoạch thực thi (từ DESIGN Rev 5)

Nguồn: `.planning/quick/261201-t2a-unified-engine-task2-adapter-tool-parity/DESIGN.md` (Rev 5, 593 dòng).
Review: `.workspace/solution-architect-reviewer/INDEX.md` §Vòng 5 (APPROVE, 3 LOW doc-only).
Điều kiện bắt đầu: **Task 1 accepted** (DESIGN §7). Trước đó chỉ đọc, không code.

Thứ tự bắt buộc: **A → B → C → D → E** (B/C/D/E đều đi qua adapter).

Môi trường: mọi vitest scoped chạy với `--config /tmp/vitest-shim/foreign-form.config.mts`
(`form.tsx` là foreign WIP, không đụng). Không `git stash`. Không push.

**Định nghĩa "6 suite" (chuẩn của automation-tester, chốt 2026-12-01)** — dùng đúng bộ này khi báo số:
`tests/ai/AIChatDrawer.test.tsx` (30) + `AIChatDrawerGroundedWiring.test.tsx` (17) +
`AIChatDrawerRetry.test.tsx` (6) + `ActiveAiTurnIndicator.test.tsx` (14) + `AiChatWidget.test.tsx` (19) +
`src/components/ai/__tests__/aiOfficeGameFlowV3.test.ts` (6) = **92** trên `5eea0fa5`.
`AIChatDrawerNotification.test.ts` (4) và `ChatMessageBubble.test.tsx` (27) vẫn chạy trong verify nhưng
KHÔNG tính vào con số "6 suite".

---

## Task A — Adapter (`buildTurn` dùng chung drawer + game)

**Files**
- MỚI: `src/components/ai/runtime/turnAdapter.ts`, `src/components/ai/runtime/turnPrompt.ts`,
  `src/components/ai/runtime/toolPayload.ts` (chỉ khung `buildToolPayload` ở Task A; nội dung đầy đủ Task B), *
  `tests/ai/__fixtures__/drawerPrompt.golden.ts`, `tests/ai/__fixtures__/gamePrompt.golden.ts`,
  `tests/ai/__fixtures__/capture-drawer-prompt.mjs`.
- SỬA: `AIChatDrawer.tsx` (khối dựng ordinary request → `buildTurn`), `aiOfficeGameChat.ts`
  (bỏ `createGameTurnDeps`, `gameTurnHolder` → `Map<ConversationKey, GameTurnContext>`),
  `AIOfficeGame.tsx` (path mới, giữ `registry.submit`).
- KHÔNG chạm: `conversationRuntimeRegistry.ts`, `mcpClient.ts` (Rev 5 R4-MEDIUM-2a).

**Nội dung then chốt**
1. `buildTurn` chỉ validate **đồng bộ** (không await, không DB) rồi trả `{ prepare, deps }`.
2. Mọi prelude P1–P7 nằm trong `prepare(slot)`, `if (slot.isCancelled()) throw new TurnAbortedError('user-stop')`
   sau **mỗi** bước nặng.
3. P1: `db.chatThreads.get(threadId)` (KHÔNG `getThreadByScope`) → `THREAD_MISSING`;
   assert scope đúng dạng:
   - drawer: `scopeType === hostContext.scope.type && (scopeKey === input.scopeKey || scopeKey.startsWith(input.scopeKey + ':chat:'))`
   - game: `scopeType === 'game' && scopeKey === 'game:' + hostContext.teamId`
   - CẤM so bằng literal tuyệt đối (chặn mọi lượt drawer vì `chatTabRepo.ts:51` sinh `'<scopeKey>:chat:<uuid>'`).
4. Chỉ **P3** nhận `input.signal` (compaction). P6 discovery không huỷ được — ghi trần ≤10s.
5. Adapter KHÔNG gọi `dayjs()` / `getTodayDateString()` / `loadMultiRepoConventions()` /
   `getGraphitiSkillSegment()` — `DrawerHostContext` (required: `clock`, `conventionsSegment`,
   `graphitiSkillSegment`, `referencedFilesBlock`, `mentionedContexts`, `systemInstruction`,
   `scope: ActiveScope`) do shell resolve.
6. `gameTurnContexts: Map<ConversationKey, GameTurnContext>` + `set/read/clearGameTurnContext`;
   deps closure giữ key của chính entry.

**Test thêm**
- `turnAdapter.golden.test.ts` — 4 tổ hợp drawer (task / cr / global standalone / remote) + 2 tổ hợp game
  (broadcast, directed), clock cố định `2026-01-15` / `Thursday` / `09:30`, DB seed cố định, diff = fail.
- `turnAdapter.test.ts` — text/threadId/clientTurnId đúng.
- `turnAdapter.guard.test.ts` — THREAD_MISSING, THREAD_SCOPE_MISMATCH (4 tổ hợp drawer pass; team thread cho
  lượt game fail; `cr:ab` vs `cr:abc` không nhầm prefix), thiếu apiKey, cancel sau mỗi P1–P7.
- `turnAdapter.prelude.test.ts` — turn1 treo ở compaction ⇒ turn2 chờ (không chồng prelude).
- `turnAdapter.roster.test.ts` — handler allowlist, `office_roster` không qua `dispatchAiToolCall`,
  tên lạ ⇒ `EXTRA_TOOL_NOT_ALLOWLISTED`.
- `turnAdapter.gameContexts.test.ts` — 2 team song song, clear key A không ảnh hưởng B.
- `turnAdapter.abortSignal.test.ts` — abort khi P3 đang await ⇒ `TurnAbortedError` ở checkpoint kế.
- Regression: `AIChatDrawerConventions`, `AIChatDrawerGroundedWiring`, `AIChatDrawerIsolation`,
  `src/components/ai/__tests__/aiOfficeGameChat.test.ts`.

**Điều kiện dừng**: `tsc --noEmit` sạch (trừ `form.tsx`) + scoped eslint trên 4 file + tất cả test
trên xanh **×3** (chạy gộp, không chỉ lẻ). Golden diff = 0 (capture script chạy **trước** refactor,
commit cùng Task A để review thấy diff rỗng).

**Rủi ro lớn nhất**: prompt drawer không byte-identical ⇒ golden fail. Cách chặn: capture fixture
TRƯỚC khi sửa bất cứ dòng nào của `AIChatDrawer.tsx`; nếu lệch thì sửa adapter, KHÔNG sửa fixture.

---

## Task B — Tool parity theo config

**Files**: MỚI `runtime/toolPayload.ts` (hoàn thiện); SỬA `aiOfficeGameChat.ts`.

**Nội dung**
1. `buildToolPayload` là wrapper quanh `getToolsForTurnWithRemote` (giữ signature cũ) + append `extraTools`
   (dedupe theo tên).
2. Game thêm `discoverGraphitiSqlMcpTools` + `discoverGatedMcpTools` như drawer (fail ⇒ không MCP, turn vẫn chạy).
3. Game truyền `contextWindowTokens`.
4. `mutationPolicy:'approve'` + `autoApprove:false` giữ nguyên.
5. `GAME_EXTRA_TOOL_HANDLERS` allowlist tên; `extraTools` và `extraToolHandlers` **cùng** key set.

**Test**: MỚI `toolPayload.test.ts` (cùng config ⇒ drawer/game cùng tập DB/SSH/Oracle; khác chỉ
`extraTools` + intent pruning); thêm case vào `aiOfficeGameChat.test.ts` (payload game có MCP stub);
regression `aiTools.test.ts`, `chatTurnRemoteTarget.test.ts`, `AIChatDrawerMcpToggle.test.tsx`.

**Điều kiện dừng**: tsc + eslint + các suite trên xanh ×3.

**Rủi ro lớn nhất**: dedupe `extraTools` vô tình che một tool DB thật trùng tên (vd `office_roster`).
Cách chặn: test roster ở Task A (handler chạy trước dispatch) + test ở đây nếu `AI_DATABASE_TOOLS` có tên đó.

---

## Task C — Compaction engine-owned

**Files**: SỬA `turnAdapter.ts`; SỬA `AIOfficeGame.tsx` (bỏ `useEffect` compact 600ms + `compactChatHistory`
khỏi đường gửi). `contextCompaction.ts` KHÔNG đổi.

**Nội dung**
1. Adapter gọi `compactThreadContext` cho mọi shell có thread + apiKey + endpoint (P3).
2. `compactChatHistory` ra khỏi đường gửi; không còn caller ⇒ xoá hàm + test.
3. In-loop compaction giữ nguyên.

**Test**: MỚI `turnAdapter.compaction.test.ts` (thread rỗng ⇒ không summarize, `history []`; thread 20 tin
⇒ đúng 1 boundary, tin hiện tại KHÔNG trong history); thêm case `contextWindowTokens` vào
`src/services/ai/__tests__/inLoopCompaction.test.ts`.

**Điều kiện dừng**: tsc + eslint + 2 suite trên xanh ×3 + regression `AIChatDrawer.test.tsx`.

**Rủi ro lớn nhất**: compaction chạy cho game trước khi Task D có thread ⇒ đảm bảo nó **no-op** (không
throw) khi thread chưa tồn tại; ghi chú trong code và test.

---

## Task D — Persistence game + DLP một cửa + backup v16 + clear/cascade

Task lớn nhất; chia 4 lần commit nội bộ nhưng **một** commit theo DESIGN (DLP phải land cùng lúc với persist).

**Files**
- MỚI: `src/services/ai/dlp/chatDlp.ts`, `tests/ai/gameChatPersistence.test.ts`, `tests/ai/chatDlp.test.ts`,
  `tests/ai/chatDlp.structure.test.ts`, `tests/ai/clearGameThread.test.ts`, `tests/ai/chatRepoThreadGuard.test.ts`,
  `tests/services/backup/gameThreadRoundTrip.test.ts`, `tests/services/backup/schemaVersionCompat.test.ts`,
  `tests/db/schemaV33Migration.test.ts`.
- SỬA: `src/db/repositories/chatRepo.ts` (`sanitizeChatRow`, `updateChatMessageGrounding`, assert thread trong
  transaction), `src/db/schema.ts` (`SCHEMA_V33`, `LATEST_SCHEMA_VERSION = 33`), `ChatScopeType` +
  `'game'`, `src/validation/backupSchemas.ts:184` (enum literal thêm `'game'`) + `:938`
  (`BACKUP_SCHEMA_VERSION` 15→16), `validateBackup` nhánh game, `ImportPreviewModal` copy version,
  `AIOfficeGame.tsx` (thread creation + `gameChatKey(threadId)` + clear + composer disable),
  `aiOfficeGameChat.ts` (`GAME_CHAT_KEY` → `gameChatKey`), `aiTeamRepo.deleteTeam` (cascade `game:<id>`),
  `AIChatDrawer.tsx:2042` → `updateChatMessageGrounding`.
- Test SỬA: `aiOfficeGameChat.test.ts` (~20 chỗ `GAME_CHAT_KEY`/`'ai-office-game'`),
  `aiOfficeGameFlowV3.test.ts:95` (assert `clearGameChatThread` + assert âm `clearGameTeamTranscript`),
  `tests/services/backup/validateBackup.test.ts:153,202` (pin 15→16 **literal**).

**Test thêm/điều kiện dừng**: tsc + eslint (`src/db src/services/ai/dlp src/services/backup src/components/ai`)
+ toàn bộ verify list §5.5 xanh ×3. Grep invariant: `GAME_CHAT_KEY` rỗng;
`grep -rn "clearGameTeamTranscript" src/components/ai/AIOfficeGame.tsx` rỗng;
`grep -rn "// ponytail: Task 3" src/db/repositories/teamTranscriptRepo.ts` = 5.

**Rủi ro lớn nhất**: assert thread trong `saveMessage` chạm ~68 test call site ⇒ chạy scoped các suite
`chatRepo*`, `chatHistoryTools`, `chatTurnRuntime`, `gameChatPersistence`, `telegram*`. Cách chặn:
spot-check 4 suite chính đều `createOrGetThread` trước khi ghi (DESIGN đã xác nhận); nếu suite nào fail vì
lý do này thì sửa **test** (seed thread), không nới guard.

**KHÔNG sửa**: `schemaV27Migration.test.ts:76`, `schemaV31Migration.test.ts:27` (pre-existing, ngoài phạm vi).

---

## Task E — History/search + queue cho game

**Files**: SỬA `aiOfficeGameChat.ts` (nếu còn), `toolPayload.ts` (giữ `CHAT_HISTORY_TOOL_DEFINITIONS`);
MỚI `tests/ai/gameChatHistoryTools.test.ts`.

**Nội dung**
1. `buildToolPayload` không append history tools lần hai (`getToolsForTurnWithRemote:207` đã có).
2. `getTeamTurn`/`buildTeamBm25Docs` thuần thread-scoped ⇒ dùng được cho game, không sửa repo.
3. Queue giữ hành vi Task 1: 2 tin ⇒ 1 chạy + 1 queued, `queuedCount` 1→0, Stop xoá queue.

**Test**: `search_chat_history` trả hit thread game; `read_chat_turn` turnId thread khác ⇒
`TURN_NOT_IN_THREAD`; thêm case 2 submit vào `aiOfficeGameChat.test.ts`.

**Điều kiện dừng**: tsc + eslint + 2 suite xanh ×3.

**Rủi ro lớn nhất**: history tool đọc nhầm thread team thật (cùng `entityId`). Cách chặn: test 2 thread
cùng teamId (game + team) và chỉ game trả hit.

---

## Ghi chú chung

- Mỗi task: commit atomic riêng, message theo DESIGN §2–§6.
- Sau mỗi task: báo coordinator (commit hash + số test + lệch nếu có).
- Backlog (không thuộc Task 2, coordinator ghi riêng): dead grounded surface (`executeGroundedTurn`,
  `setGroundedTurnTestHooks`, `routedScopeByTab`/`ScopeChipsBar`, `clarifyByTab`/`IntentRoutingPrompt`),
  `mcpClient` nhận signal, 2 test schema stale.
- KEEP (không dọn): `GroundedAnswerCard`/`EvidenceOnlyCard`/`SeedEntityCard`, `handleEvidenceOnlySynthesize`,
  `synthesizeFromStoredEvidence`, `updateChatMessageGrounding`.

---

## Task A — KẾT QUẢ (2026-12-01)

Commit: `6db3a8e4` (không push). 13 file, +2498 / −398.

**File thật (cho `TASK2_SUITES`)**
- MỚI src: `src/components/ai/runtime/turnAdapter.ts`, `src/components/ai/runtime/turnPrompt.ts`
- SỬA src: `src/components/ai/AIChatDrawer.tsx`
- MỚI test: `tests/ai/turnAdapter.{golden,test,guard,prelude,abortSignal,roster,resolvers}.test.ts`,
  `tests/ai/__fixtures__/drawerPromptHarness.test.tsx`, `tests/ai/__fixtures__/drawerPrompt.golden.ts`
- SỬA test: `tests/ai/AIChatDrawerIsolation.test.tsx`

**Golden**: capture trên `4e0d5558` trong worktree tách rời `/tmp/golden-5` (đã xoá).
5 tổ hợp tool-count: task 73 / cr 73 / global 73 (`<global_context>` ✓) / global-standalone 8 / remote 81.

**Số test**: 11 file gộp = **75/75**, xanh ×6 lần liên tiếp.
(34 adapter+harness, 41 regression = 23 Conventions+Wiring + 17 Isolation + 1 harness).

**Lệch so với kế hoạch**
- `turnAdapter.roster.test.ts` chỉ tầng allowlist (đúng Rev 7); tầng game → Task D.
- Thêm `resolveRetryUserMessageId` + `onConfigResolved` + `onTurnStarted.userText` trên UiHooks
  để giữ parity eager-user-row / refs / debug `messagesSent` của HEAD.
- `AIChatDrawerIsolation` case "replacement turn visible": đổi park từ api-key sang P3 + cờ
  (P1 thêm await ⇒ Stop luôn thắng race cũ). Không nới assert.
- Rev 8b: bỏ `HostContextResolveError`; resolver degrade, shell catch+log.
