# solution-architect — Task 2 DESIGN (quick 261201-t2a)

Cập nhật: 2026-11-30 · **DESIGN Rev 9 = R9-HIGH-1 hijack extra tool ↔ base (sau Task B `32bc557e`)** — chốt (a) throw `EXTRA_TOOL_COLLIDES_WITH_BASE` (đóng vòng 1: 3B/4H/4M/3L, vòng 2: 1B/2H/3M/3L, vòng 3: 1H/5M/3L, vòng 4: 1H/2M/4L)
Chi tiết: `.planning/quick/261201-t2a-unified-engine-task2-adapter-tool-parity/DESIGN.md` · Response: `DESIGN-REVIEW-RESPONSE.md`

## Trạng thái

- Task 1 (Rev 9) đã land vào `src/` — verify bằng code: `acquireSharedRegistry` (`conversationRuntimeRegistry.ts:516`), `useChatTurn.ts:79`, `AIChatDrawer.tsx:603`, `AIOfficeGame.tsx:359`, `gameTurnHolder` (`aiOfficeGameChat.ts:120`).
- Task 2 DESIGN viết xong: 5 task A→E, mỗi task files/changes/tests/verify/commit.
- Chưa sửa `src/`. Không push.

## Trình tự & lý do

```
A (adapter dùng chung) → B (tool parity) → C (compaction) → D (persistence + DLP) → E (history/queue)
```

A trước vì B/C/D/E đều đi qua payload/history/persistence do adapter dựng. D sau C để `saveMessage` chỉ nằm trong deps adapter.

## Quyết định chính

| # | Quyết định | Lý do |
|---|---|---|
| 1 | `buildTurn(input)` = cửa duy nhất dựng `ChatTurnRequest` cho drawer + game | ba nơi dựng payload riêng là nguồn lệch tool/compaction hiện tại |
| 2 | `buildToolPayload` là wrapper của `getToolsForTurnWithRemote` (không đổi signature) | hàm cũ bị nhiều test pin; wrapper chỉ thêm `extraTools` + một cửa |
| 3 | Game thêm MCP/Graphiti discovery + `contextWindowTokens` | tool parity "theo config, không theo shell" |
| 4 | Compaction = `compactThreadContext` trong adapter cho mọi shell có thread thật; bỏ heuristic React-state trên đường gửi | capability 4 "engine sở hữu" |
| 5 | Game có thread thật: `scopeType:'game'`, `scopeKey='game:<teamId>'`, `entityId=teamId` | không dùng `'team'` vì validator siết `team:<id>` và sẽ lẫn transcript |
| 6 | `GAME_CHAT_KEY` hằng → `gameChatKey(threadId)` | key phải theo thread thật, ổn định qua reload |
| 7 | **DLP trong `chatRepo`** (một cửa ghi) phủ `content` + `generatedFiles[].content`; `updateChatMessageGrounding` cho grounded path | B1/H1: không caller nào bypass; role×shell đồng nhất, mask cả user |
| 7b | **Không persist tool raw** là biện pháp chính; regex chỉ lớp phụ + trần ghi rõ | H2: regex hẹp, không được coi là đủ |
| 8 | Game persist bằng engine (`persistUserMessage:true`), shell không eager-save | tránh double row; game không có send-while-stream (M-1) |
| 9 | `clearGameChatThread` lọc `scopeType==='game' && scopeKey==='game:<teamId>'`; **không dùng `entityId`**; `deleteTeam` cascade `game:<id>` | B3: helper cũ xoá cả team thread; clear khi running phải disable + abort + drain (M4) |
| 9b | Game chưa chọn team ⇒ không tạo thread, composer disable kèm copy | tránh thread rỗng + backup noise |
| 10 | Team shell (`shell:'team'`) chỉ placeholder | team sang registry là Task 3 |
| 11 | `BACKUP_SCHEMA_VERSION` 15→16 + ImportPreview copy | B2: không bump ⇒ app cũ reject cả file với lỗi schema chung chung |
| 12 | Golden fixture 4 tổ hợp thay "byte-identical" + `hostContext` discriminated + bảng nhánh ở shell | H4: prompt phụ thuộc state; clarify/grounded/slash ở shell |
| 13 | Compaction ở bước 0-2 với `THREAD_MISSING` guard; tin hiện tại không vào `history` | H3: tránh race thread mới/tin chưa ghi |
| 14 | `extraToolHandlers` dispatch trước `dispatchAiToolCall` | M1: giữ intercept `office_roster` |
| 15 | `gameKey: ConversationKey \| null`; subscribe no-op khi null | M2: thread chưa load |
| 16 | Clear disabled khi `phase !== 'idle'` + abort + drain | M4: tránh row mồ côi |
| 17 | `inLoopCompaction.test.ts` path `src/services/ai/__tests__/`; schemaV27/V31/V33 vào verify | L1 |

## Rev 9e — Task 3 chốt phạm vi (không phải team→registry)

1. "Task 3 xong" = **writer về một cửa**: sau `d8eef052` + Task 3.1, ghi team đã gated (`teamTranscriptRepo.ts:151,221,278,423`, `teamEventLog.ts:123`); còn lại chỉ xoá 5 entry `task-3` khỏi `WRITE_ALLOWLIST` + đổi note.
2. **KHÔNG** đưa team turn vào registry: registry là owner turn lifecycle; team đã có owner (`dispatchAssignment` `:3629` + scheduler `:848,3649,4333`). Hai owner cho một turn = vi phạm §0.2, bẻ post-condition "chat row ⇒ log row cùng transaction".
3. 6 điểm gắn attempt nên không chuyển được: `assignmentControllers`, `scheduler.acquire(signal)`, `retiredAssignmentIds`, `agentDeferreds` (release duy nhất ở `finally`), `activeAssignmentByAgent`+`finalizeAttempt`, `beforeToolRound`+`triggerMessageId`.
4. **3 cổng serialize** (`leadTurnChain`, scheduler slot, registry per-key) ⇒ deadlock nếu chồng. "Team → registry" = **Task 4+**, tiên quyết: chốt scheduler thay hay bọc.
5. Đêm nay chỉ làm 2 commit rủi ro ~0 (test allowlist + doc checkpoint); runtime đổi để sáng.

## Rev 9d — Task 3.1 chốt: mask cả `teamMessages`

1. **Mask `teamMessages.content`**: chỉ gate `chatMessages` thì `teamMessages` raw vẫn vào backup (`restoreBackup.ts:59`, `exportBackup.ts:224`) ⇒ không đóng lỗ. Agent đọc tin đồng đội thấy mask = đúng ý DLP (nhất quán H1: drawer cũng mask bản hiển thị).
2. **Làm ngay, task riêng `Task 3.1`**, không gộp Task D — lỗ bảo mật ở code đã push (`c8497be8`).
3. **Cách rẻ, không refactor `saveMessage`**: sanitize 1 lần đầu hàm ở 3 creation site, dùng chung chuỗi cho chat+log; `appendTeamMessageRow` (`teamEventLog.ts:163`) tự sanitize — choke point duy nhất của `teamMessages`, phủ `appendMessage` (`:171`) đường không có chat row; `supersedeTeamMessage` không cần; `maskChatText` idempotent (đo 8×3) ⇒ double-sanitize vô hại.
4. **Structure test**: mở rộng `EXPECTED` + detector sang `teamMessages`; thêm test hành vi "PAN ⇒ cả hai bảng masked"; note ponytail chỉ còn cho restore/delete.
5. **Trần**: không làm sạch row raw đã ghi trước đó / backup cũ (restore = trusted path) ⇒ backlog "quét legacy team rows".

## Rev 9c — 3 sự thật DLP (Task D đang chạy)

1. `scanOutboundUserText` là **stub no-op** (`dlpScanner.ts:398-401`) ⇒ dùng `scanField` (`:324`). Risk: gate no-op giả.
2. `OutboundFieldType` (`types/dlp.ts:17`) phải thêm 3 giá trị `chat_*` (additive, 0 call site ngoài scanner/types).
3. Rule conn-string **chưa có** ⇒ L3 là viết mới (regex `:124`, `extraHint='CONN_STRING'` `dlpMasker.ts:84`) + test 2 chiều + ca âm.

## Rev 9b — 2 ghi nhận doc (không đổi code)

1. **Bẫy test seed cùng 1ms**: `chatRepo` đóng `createdAt = Date.now()`; `getMessagesByThreadId` phá tie bằng id (`:142-146`) ⇒ seed nhiều tin trong 1ms làm boundary chèn giữa transcript ⇒ test đỏ ngẫu nhiên. Luật: seed `createdAt` tuyệt đối tăng dần, tin "mới" sau boundary (áp `16737906`; Task D `gameChatPersistence` theo luật).
2. **Stop không bị nuốt ở P3**: `compactThreadContext` tự catch → `{compacted:false}` (`contextCompaction.ts:188-195`); `discardIfCancelled(slot)` sau P3 (`turnAdapter.ts:242`) đọc cờ sync registry (`conversationRuntimeRegistry.ts:323`) ⇒ `TurnAbortedError('user-stop')` vẫn ném.

## Rev 9 — R9-HIGH-1 hijack extra tool (sau Task B `32bc557e`)

1. **Lỗ hổng**: `toolPayload.ts:84-97` dedupe base-thắng ⇒ MCP thật quảng bá `office_roster` thì card MCP sống; dispatch `extraToolHandlers` trước ⇒ handler game chạy ⇒ trả roster sai. Test hiện tại assert payload nên không bắt.
2. **Chốt (a)**: `buildToolPayload` **throw `EXTRA_TOOL_COLLIDES_WITH_BASE`** khi tên `extraTools` ∩ base ≠ ∅. Chặn trước `runLoop` ⇒ không đường nào để dispatch lệch payload.
3. **Loại (b)**: `dispatchAiToolCall` không có nhánh "không xử lý được". **Loại (c)**: để hijack.
4. **Test**: đổi case "base thắng" → "throw" + ca âm (không trùng ⇒ append); Task D thêm ca MCP discovery trả `office_roster` ⇒ throw, không gọi model.

## Rev 8d — amend theo code Task A đã land (`6db3a8e4`)

1. `BaseAdapterInput.resolveRetryUserMessageId` (eager user row ⇒ id ở `prepare`; resolve P4; dùng history exclusion + `request.retryUserMessageId`).
2. `ui.onConfigResolved` + `ui.onTurnStarted` — shell mirror config vào refs / dựng debug row; adapter không fan-out UI.
3. Golden 5 tổ hợp captured: 73 / 73+CR-GOLDEN / 73+`<global_context>` / 8 standalone / 81 remote.
4. `AIChatDrawerIsolation` park case đổi điểm treo → P3 `compactThreadContext` (P1 thêm await ⇒ Stop thắng race cũ).
5. Task D không truyền `resolveRetryUserMessageId`; tái dùng 2 hook UI kia.

## Rev 8c — đóng vòng 8b (1 MEDIUM / 3 LOW)

1. **R8b-M1**: ghi đủ **5 nhánh** `systemInstruction` — thêm `global ⇒ buildGlobalContextPrompt` (`AIChatDrawer.tsx:1739-1745`, impl `:254-298`). Golden 4 → **5 tổ hợp** (thêm global non-standalone).
2. **L-1**: `turnAdapter.resolvers.test.ts` vào verify A.
3. **L-2**: **adapter** dựng wrapper `<mentioned_entities>` (`turnPrompt.ts:77`); resolver trả `string[]` thô.
4. **L-3**: §0.7 sửa cùng M-1.

## Rev 8b — đóng vòng 8 (3 MEDIUM / 3 LOW)

1. **M-1**: bỏ `HOST_CONTEXT_RESOLVE_FAILED` — HEAD nuốt lỗi (systemInstruction catch cả khối `:1687-1745`, mentioned per-entity `:1756-1766`). **Resolver ở shell** tự catch + `logAiChatError` + `''`/`[]`; **adapter gọi thẳng, không try/catch** (giữ truy vết). Fail-fast = thay đổi sản phẩm riêng, ghi §8 trần.
2. **M-2**: §1 H4 sửa 2 dòng (chuỗi = `referencedFilesBlock` + `clock`; resolver = 4 kèm graphiti).
3. **M-3**: §9 DoD thêm mục resolver + 3 grep invariant.
4. **LOW**: §11 wording; `turnAdapter.resolvers.test.ts` (standalone-skip, nuốt lỗi); golden pin thứ tự 3 block; P2' ghi lý do skip conventions standalone.

## Rev 8 — hostContext: 4 resolver async trong P2' (mâu thuẫn cơ chế)

1. **Mâu thuẫn**: §0.7/§1 "mọi DB read trong `prepare(slot)`" vs "fragment resolve sẵn ở shell thành chuỗi". `systemInstruction` (`AIChatDrawer.tsx:1678-1720`), `conventionsSegment` (`:1685-1703,1866-1873`), `mentionedContexts` (`:1752-1804`) đều **cần DB** ⇒ shell resolve trước `buildTurn` = tái phát R2-B1.
2. **Chốt (coordinator bác đề xuất giữ ngoại lệ)**: **4 resolver** async `resolveSystemInstruction`/`resolveConventions`/`resolveGraphitiSkillSegment(text)`/`resolveMentionedContexts`; adapter await **trong P2'** (sau P2 config+apiKey, trước P3 compaction); `check slot` mỗi resolver; `HOST_CONTEXT_RESOLVE_FAILED`; conventions + graphiti catch→`''` + `ponytail:`; `isStandaloneChat` ⇒ bỏ 2 resolver đầu, **graphiti vẫn chạy** (parity HEAD `AIChatDrawer.tsx:1838` ngoài khối `:1753-1807`).
3. **Không ngoại lệ**: shell không đọc DB trước `buildTurn` cho bất kỳ fragment nào; graphiti đọc settings cũng là DB read ⇒ resolver thứ 4 (1 dòng spec + 1 dòng code).

## Rev 7 — đóng vòng 6 (4 MEDIUM / 6 LOW, doc-only)

1. `compactChatHistory` gỡ ở **D** (caller `AIOfficeGame.tsx:993,2503`; `aiOfficeGameUx.test.ts`).
2. `turnAdapter.gameContexts.test.ts` = **D** (cần map); vào verify D.
3. `roster.test.ts` chia **A (allowlist thuần)** / **D (`rosterGame.test.ts` đọc `gameTurnContexts`)**.
4. **8 call site `prepareGameChatTurn`** (`aiOfficeGameChat.test.ts:31,42,45,120,176,177,205,232`) phải port — grep invariant rỗng sau D.
5. LOW: D Files thêm `runtime/turnAdapter.ts`; verify D thêm 4 test; DoD golden 4+2; §2 bỏ dẫn §0.3; B/C có Verify block; commit D nhắc port.

## Rev 6 — amend thứ tự (hướng A, sau APPROVE)

1. **Task A chỉ drawer** (§2): không chạm `AIOfficeGame.tsx`/`aiOfficeGameChat.ts`. Prompt game, `gameTurnContexts` map, golden game, `gameContexts.test` dời **Task D**.
2. **Task B**: `toolPayload.ts` hàm thuần; wiring game dời D. **Task C**: compaction chỉ drawer; bỏ `AIOfficeGame.tsx` khỏi Files.
3. **Task D = persistence + DLP + port game** cùng commit, thứ tự nội bộ (a) schema+enum+validator+v16 → (b) `createOrGetThread` → (c) port `buildTurn` → (d) persist + DLP gate.
4. **Lý do**: ở Task A không có thread game (id `'ai-office-game'` không UUID, `scopeKey 'ai-office-game'`, `saveMessage` no-op — `aiOfficeGameChat.ts:92-97,225-226`) ⇒ P1 không thể pass; tạo thread `'game'` trước khi enum backup có `'game'` ⇒ chính app export payload validator tự reject.
5. **Đánh đổi chấp nhận**: A–C có 2 đường dựng request; D xoá `prepareGameChatTurn` cùng commit. Hướng B (kéo schema/backup/DLP lên A) **loại** — commit A to, dễ sơ suất DLP trước persist.

## Rev 5 — vòng 4 (bản khoá)

1. **P1 assert scope đúng dạng per-tab** (R4-HIGH-1): drawer `scopeType === hostContext.scope.type && (scopeKey === input.scopeKey || scopeKey.startsWith(input.scopeKey + ':chat:'))`; game `=== 'game'` + `=== 'game:'+teamId`. Cấm literal bằng-nhau (`chatTabRepo.ts:51` sinh `<scopeKey>:chat:<uuid>` vs `buildScopeKey` sinh `cr:<id>`).
2. **Bỏ `TurnSlot.signal`** (R4-MEDIUM-2a): không sửa `conversationRuntimeRegistry.ts` (Task 1 land); chỉ P3 compaction nhận `input.signal`; P6 discovery không huỷ được (mcpClient không có signal) ⇒ ghi trần + backlog.
3. **Dead grounded surface thu hẹp** (R4-MEDIUM-2b): chỉ `executeGroundedTurn` + `setGroundedTurnTestHooks` + `routedScopeByTab`/`clarifyByTab` nhánh drawer là dead. **KEEP** render path `GroundedAnswerCard`/`EvidenceOnlyCard`/`SeedEntityCard` + synthesize + `updateChatMessageGrounding`.
4. **Chốt đếm allowlist** (R4-LOW-1): 9 writer + 5 delete + 1 restore ⇒ 14 entry; ngưỡng fail = writer thứ 10.
5. **LOW khác**: mô tả `turnAdapter.guard` dùng `db.chatThreads.get`; `restoreBackup` = trusted path `restore:true/gated:false`; ghi chú ~68 chỗ test `saveMessage`.
6. **Amend sau APPROVE (doc-only)**: enum zod literal `backupSchemas.ts:184` + `BACKUP_SCHEMA_VERSION :938`; `DrawerHostContext.scope: ActiveScope` (`AIChatDrawer.tsx:276`), không `ChatScope`; game tự tạo `AbortController` cho `input.signal` (không có ⇒ P3 game không huỷ, trần 10s, bail ở P7).

## Rev 4 — vòng 3 (bản khoá)

1. **`gameTurnContexts: Map<ConversationKey, GameTurnContext>`** thay `gameTurnHolder` một ô (R3-HIGH-1): per-thread key ⇒ 2 team chạy song song không đè roster; deps closure giữ key; `clearGameTurnContext(key)` ở clear/cascade/retire.
2. **`TurnSlot.signal`** (R3-MEDIUM-2): registry sở hữu `AbortController`/pending; adapter `AbortSignal.any([host, slot])` cho compaction + MCP discovery ⇒ Stop huỷ fetch.
3. **`saveMessage` assert thread tồn tại trong cùng transaction** (R3-MEDIUM-4): `ThreadMissingError` ⇒ không row mồ côi khi deleteTeam/clear giữa lượt; không disable nút xoá team.
4. **Allowlist 9 writer** (R3-MEDIUM-1/5): 2 gated + 5 team `task-3` + 2 metadata-only (`finalizeAttempt:1451`, `buildRuntimeDeps:1944`); grep DoD loại `__tests__`.
5. **DoD grep clear đổi target** (R3-MEDIUM-3): chỉ `AIOfficeGame.tsx`, giữ helper.
6. **Golden game** (L-1) broadcast+directed; **P1 assert scope** (L-2) `THREAD_SCOPE_MISMATCH`; **dọn import** (L-3).
7. **Chốt coordinator**: giữ `updateChatMessageGrounding` + DLP phủ `grounding` (legacy rows + backup cũ); không khôi phục grounded submit; không xoá dead grounded surface — backlog riêng.

## Rev 3 — vòng 2 (đổi so với Rev 2)

1. **Prelude TRONG `prepare(slot)`** (R2-B1): `buildTurn` chỉ validate đồng bộ; P1–P7 (thread, config, compaction, history, intent, tools, build) chạy trong slot + `slot.isCancelled()` mỗi bước. Test `turnAdapter.prelude`.
2. **Fragment động resolve ở shell** (R2-H1): `clock`, `conventionsSegment`, `graphitiSkillSegment`, `referencedFilesBlock`, `mentionedContexts`, `systemInstruction` là field required của `DrawerHostContext`; adapter không đọc clock/DB cho prompt ⇒ golden deterministic (clock `2026-01-15`).
3. **"Một cửa ghi" chỉ drawer+game** (R2-H2): `WRITE_ALLOWLIST` 11 entry; 5 site `teamTranscriptRepo` mang `task:'task-3'` + comment `// ponytail: Task 3`; site thứ 12 ⇒ fail.
4. **P1 = `db.chatThreads.get(threadId)`**, không `getThreadByScope` — drawer per-tab thread có `scopeKey 'cr:<id>:chat:<uuid>'` không khớp `buildScopeKey` (tự kiểm phát hiện, đã sửa).
5. Test pin: `validateBackup.test.ts:153,202` 15→16; `aiOfficeGameFlowV3.test.ts:95` đổi sang `clearGameChatThread` + assert âm.
6. `extraToolHandlers` allowlist tên (`GAME_EXTRA_TOOL_HANDLERS`), name lạ ⇒ `EXTRA_TOOL_NOT_ALLOWLISTED`.
7. Conn-string mask giữ `scheme://` + `@host`, chỉ mask `user:pass`.
8. `schemaV33Migration` pin literal 33; 2 test stale (V27:76, V31:27) **không sửa** — pre-existing, quick dọn riêng.

## Pre-existing (đã chạy xác nhận, không phải do wave này)

- `tests/db/schemaV27Migration.test.ts:76` pin `LATEST_SCHEMA_VERSION === 30`, `schemaV31Migration.test.ts:27` pin 31; code là **32** ⇒ 2 test FAIL ở HEAD. Task D đổi literal → `LATEST_SCHEMA_VERSION`.
- `teamRunCoordinator.ts:1451,1944` có `chatMessages.update` metadata-only (đã đọc: `runStatus/stopReason/incomplete/batchId/...`) — allowlist của test cấu trúc, không phải bypass free-text.

## Phụ thuộc

- Task 1 đã land, không sửa.
- Task 3 (team→registry) chưa làm — adapter **không** route team.
- Không đổi `BACKUP_SCHEMA_VERSION`; chỉ mở rộng enum `scopeType` + nhánh validate `'game'`.
- Schema Dexie: `version(33)` chỉ enum mới, không upgrade hook, không đổi index.

## Rủi ro lớn nhất

1. Prompt drawer phải **byte-identical** khi dời vào `buildSystemMessages` — test pin.
2. Đổi `GAME_CHAT_KEY` chạm 5 call site + 20 chỗ trong `aiOfficeGameChat.test.ts`; grep sau phải rỗng.
3. DLP mask false-positive làm hỏng câu trả lời — chỉ mask category rõ ràng + test false-positive.
4. Game chưa có team (`flowContext.teamId === ''`) ⇒ không có thread ⇒ chat disable rõ ràng, không tạo thread rỗng.
5. Trần DLP: dữ liệu nghiệp vụ model tóm tắt không khớp regex ⇒ không mask; UAT phải có case Oracle echo (ghi §8 DESIGN).

## Câu hỏi mở (không chặn)

- Capability "seen/cursor" cho game: để Task 3/Phase 3.
- Copy `clearTranscript` mới: "Xoá transcript trò chuyện game (không xoá lịch sử nhóm)".
- Không backfill transcript game cũ (ở state, không persist).
