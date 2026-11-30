# DESIGN — Phase 2 Task 2 (unified engine: adapter 3 shell + tool parity + compaction + persistence)

Ngày: 2026-11-30 · Branch: `pre-v1.6-baseline` · Owner: solution-architect · Coordinator: `task-management-67`
Nguồn: `.planning/GOAL-UNIFIED-AI-ENGINE.md`, `.planning/CHECKPOINT-UNIFIED-AI-ENGINE.md`, `.planning/quick/261130-q5y-…/DESIGN.md` (Rev 9).
Review: `DESIGN-REVIEW-TASK2.md` — vòng 1 (3 BLOCKER / 4 HIGH / 4 MEDIUM / 3 LOW), vòng 2 (1 BLOCKER / 2 HIGH / 3 MEDIUM / 3 LOW), vòng 3 (1 HIGH / 5 MEDIUM / 3 LOW), vòng 4 (1 HIGH / 2 MEDIUM / 4 LOW). **Rev 5 = APPROVE IMPLEMENT.** **Rev 6 = amend thứ tự (game port dời sang Task D) — chốt bởi coordinator sau khi code-reviewer bắt lỗ hổng thứ tự.**

## Revision log

| Rev | Nội dung |
|---|---|
| **6** | **Amend thứ tự — hướng A (doc-only).** Task A **chỉ drawer**: `buildTurn` phục vụ drawer; game giữ nguyên đường cũ (`prepareGameChatTurn`) tới Task D. Lý do: ở Task A **không tồn tại thread game nào** (game dùng thread id `'ai-office-game'` không phải UUID, `scopeKey 'ai-office-game'`, `saveMessage` no-op — `aiOfficeGameChat.ts:92-97,225-226`) ⇒ P1 `db.chatThreads.get(threadId)` + assert `scopeType==='game' && scopeKey==='game:'+teamId` **không thể pass**; và nếu tạo thread `'game'` ở A khi enum backup (`backupSchemas.ts:184`) chưa có `'game'` thì export/validate của chính app vỡ. **Task D** làm trọn gói cùng commit: thread `scopeType:'game'` + `ChatScopeType 'game'` + Dexie V33 + enum backup literal + v16 + persist + DLP gate + clear/cascade + **port game sang `buildTurn`**. Hệ quả: Task A Files **không còn** `AIOfficeGame.tsx`/`aiOfficeGameChat.ts`; `gameTurnContexts` map, `gamePrompt`, golden game, roster handler, `turnAdapter.gameContexts` đều dời sang D. Đánh đổi chấp nhận: A–C có 2 đường dựng request (drawer mới / game cũ). |
| **5** | **Đóng vòng 4** (1 HIGH / 2 MEDIUM / 4 LOW) — bản khoá. R4-H1: P1 assert scope **đúng dạng per-tab** (`thread.scopeKey === input.scopeKey \|\| thread.scopeKey.startsWith(input.scopeKey + ':chat:')`; game `=== 'game:'+teamId`), cấm literal bằng-nhau. R4-M2a: **bỏ `TurnSlot.signal`** (không sửa `conversationRuntimeRegistry.ts` Task 1); chỉ P3 compaction nhận `input.signal`; P6 MCP discovery không huỷ được bằng signal ⇒ ghi trần + backlog. R4-M2b: dead grounded surface **chỉ** `executeGroundedTurn` + `setGroundedTurnTestHooks` + `routedScopeByTab`/`clarifyByTab` nhánh drawer; **render path `GroundedAnswerCard`/`EvidenceOnlyCard`/`SeedEntityCard` + synthesize handler KEEP**. LOW: chốt đếm allowlist 9 writer/14 entry; sửa mô tả `turnAdapter.guard`; `restoreBackup` = cửa ghi trusted không gate; ghi chú 68 chỗ test `saveMessage`. **Amend sau APPROVE (L1/L2/L3 doc-only)**: enum zod literal `backupSchemas.ts:184`+`:938`; `DrawerHostContext.scope: ActiveScope` (`AIChatDrawer.tsx:276`); nguồn `input.signal` cho game = `AbortController` shell (không có ⇒ P3 game chỉ bail ở P7, trần 10s). |
| 1 | Bản đầu: 5 task A–E (adapter, tool parity, compaction, persistence, history/queue) |
| **4** | **Đóng vòng 3** (1 HIGH / 5 MEDIUM / 3 LOW) — bản khoá trước implement. R3-H1: holder thành `Map<ConversationKey, GameTurnContext>`, deps closure giữ key của lượt (2 team chạy song song không đè nhau). M-1 allowlist thêm `buildRuntimeDeps` (9 writer). M-2 host `AbortController` theo game key + `signal` xuống P3/P6 (**bị Rev 5 thay thế** — chỉ P3, không sửa Task 1). M-3 DoD grep chỉ `AIOfficeGame.tsx`. M-4 chặn row mồ côi **trong `chatRepo.saveMessage`** (assert thread tồn tại cùng transaction) + P7 re-check. M-5 grep DoD loại `__tests__`. L-1 golden game broadcast+directed. L-2 P1 assert scope. L-3 dọn cả import lẫn call. Chốt coordinator: **giữ** `updateChatMessageGrounding` + DLP phủ `grounding` (legacy rows + backup cũ); dead grounded surface không xoá trong wave, đưa backlog. |
| **3** | **Đóng vòng 2** (1 BLOCKER / 2 HIGH / 3 MEDIUM / 3 LOW). R2-B1: **toàn bộ prelude DB read nằm TRONG `prepare(slot)`** + checkpoint mỗi bước nặng. R2-H1: golden khả thi bằng **inject clock + host resolve mọi fragment động** (todayStr/weekday/time/graphiti/conventions/referencedFiles). R2-H2: "một cửa ghi" **chỉ drawer+game**; team allowlist tường minh 5 site + TODO Task 3. M1: `getThreadByScope`. M2: thêm `validateBackup.test.ts` vào verify. M3: cập nhật `aiOfficeGameFlowV3.test.ts`. L1: pin literal 33, tách task dọn pre-existing. L2: allowlist tên tool. L3: conn-string giữ scheme/host. |
| **2** | **Đóng vòng 1.** B1: DLP thành **một cửa ghi duy nhất trong `chatRepo`** phủ mọi trường text (`content`, `generatedFiles[].content`, `grounding`) + ghi rõ trần regex. B2: bump `BACKUP_SCHEMA_VERSION` 15→16 + copy import. B3: clear/cascade lọc `scopeType+scopeKey`, không dùng `entityId`. H1: bảng DLP role × shell (gate ở repo ⇒ đồng nhất, mask cả user). H2: không persist tool raw là biện pháp chính, regex lớp phụ + trần ghi rõ. H3: chốt thứ tự compaction vs user row + test thread rỗng. H4: golden snapshot 4 tổ hợp + `hostContext` discriminated + bảng nhánh ở shell. M1–M4 chốt hướng; L1–L3 đóng. |

## 0. Nguyên tắc

1. `createChatTurnRuntime` là engine duy nhất; `ConversationRuntimeRegistry` là owner duy nhất lifecycle. Adapter **chỉ dựng request + deps**, không sở hữu turn.
2. Task 2 không tạo owner thứ hai. Nó gom phần "dựng request" (tools, prompt, history/compaction) về một adapter để shell không tự lắp payload.
3. **Persistence là một cửa — phạm vi wave này: drawer + game.** Mọi row `chatMessages` do drawer/game/engine sinh ra (mọi role, mọi đường — engine, shell eager-save, compaction boundary, grounded update) đi qua **một hàm ghi** trong `chatRepo` và hàm đó áp DLP.
   **Ngoại lệ có chủ đích (không phải bug):** team transcript ghi thẳng trong `src/db/repositories/teamTranscriptRepo.ts` tại 5 site — `saveTeamMessage:168`, `saveRuntimeTeamMessage:234`, `dualWriteTeamMessage:291`, `insertReportMessage:418`, `supersedeTeamMessage:445` (đã grep + map hàm). Lý do: team đi qua optimizer/dual-write/atomic ledger khác hẳn; đưa team về một cửa là **Task 3** (team→registry).
   Test cấu trúc vì vậy dùng **allowlist tường minh**: **9 writer** = 2 gated (`chatRepo.saveMessage` + `chatRepo.updateChatMessageGrounding`) + 5 site team (`task:'task-3'`) + 2 metadata-only (`teamRunCoordinator.finalizeAttempt:1451`, `buildRuntimeDeps:1944`); cộng 4 file delete/clear (không ghi text) + 1 restore (trusted, không gate) ⇒ **14 entry**. Test fail nếu xuất hiện **writer thứ 10** chưa khai báo — và fail nếu một entry Task 3 còn tồn tại sau khi Task 3 land (TODO kiểm bằng grep comment `ponytail:`). Con số này dùng nhất quán toàn DESIGN (§5.1, §8, §9, §11).
4. Task 2 không đụng team run (`teamRunRegistry.ts`) — Task 3. Adapter chỉ drawer + game; `shell:'team'` là placeholder, không implement.
5. Schema/backup thay đổi phải đi qua Dexie version + backup schema + validate/restore, không phá dữ liệu cũ.
6. Chỉ Stop/app-exit abort; clear transcript không abort ngầm — nó từ chối khi turn đang chạy (M4).
7. **Mọi prelude DB read/mutate nằm TRONG `prepare(slot)`** (R2-B1). Adapter **không** đọc DB ở thân `buildTurn` ngoài slot. Hai lượt liên tiếp trên cùng thread không thể chạy prelude chồng nhau — chính là lý do tồn tại của preparer-lazy ở Task 1 §A2b.

### Hiện trạng đã verify (code HEAD)

| Vấn đề | Bằng chứng |
|---|---|
| Ba nơi dựng request | drawer `AIChatDrawer.tsx:1498-1960`; game `aiOfficeGameChat.ts:200-245`; team `teamRunCoordinator.ts` (Task 3) |
| Tool parity lệch | drawer `getToolsForTurnWithRemote({dynamicMcpTools, standaloneCapability, intent})`; game gọi thiếu `dynamicMcpTools`, `intent` ⇒ thiếu MCP/Graphiti |
| Compaction lệch | drawer `compactThreadContext` (`contextCompaction.ts:123`); game `compactChatHistory` React-state (`aiOfficeGameModel.ts:425`); team `listRecentTurns` window 10 |
| Game không persist | `AIOfficeGame.tsx:354` state only; `aiOfficeGameChat.ts:147-151` `saveMessage` no-op; thread id `'ai-office-game'` không phải UUID |
| Grounded bypass | `AIChatDrawer.tsx:2042` `db.chatMessages.update(target.id, { grounding })` — không qua `saveMessage` |
| `generatedFiles[].content` không gate | `saveMessage` (`chatRepo.ts:88-131`) ghi nguyên trạng `generatedFiles` |
| Clear xoá cả team thật | `aiOfficeGameFlow.ts:74-79` `where('entityId').equals(teamId)` |
| deleteTeam không cascade game | `aiTeamRepo.ts:554` chỉ `scopeKey === 'team:'+id` |
| `getTeamTurn`/`buildTeamBm25Docs` thread-scoped thuần | `teamTranscriptRepo.ts:580-602` (`row.threadId !== threadId ⇒ undefined`) ⇒ dùng được cho game |
| 2 test schema FAIL ở HEAD (pre-existing) | `tests/db/schemaV27Migration.test.ts:76` pin 30, `schemaV31Migration.test.ts:27` pin 31, `LATEST_SCHEMA_VERSION = 32` (`schema.ts:227`) — đã chạy xác nhận |

## 1. Adapter

`src/components/ai/runtime/turnAdapter.ts` (mới) — thuần dữ liệu:

```ts
interface BaseAdapterInput {
  db: TaskPlannerDatabase;
  threadId: string;              // UUID thread thật, ĐÃ tồn tại trong chatThreads
  scopeKey: string;
  text: string;
  clientTurnId: string;
  signal: AbortSignal;
  retryUserMessageId?: string | undefined;
  /** Extra tool handlers dispatched BEFORE dispatchAiToolCall (M1). */
  extraToolHandlers?: Record<string, (args: Record<string, unknown>) => Promise<string> | string>;
}
export interface DrawerHostContext {
  shell: 'drawer';
  scope: ActiveScope;                    // `AIChatDrawer.tsx:276` (= `ChatScopeType` + id/title), không Record<string, unknown>
  // R2-H1: mọi fragment ĐỘNG (phụ thuộc thời gian / DB / state) do SHELL resolve TRƯỚC,
  // truyền vào dưới dạng chuỗi cuối. Adapter không tự đọc DB/clock ⇒ golden test khả thi.
  systemInstruction: string;
  referencedFilesBlock: string;
  mentionedContexts: string[];
  conventionsSegment: string;
  graphitiSkillSegment: string;
  /** Đã format: 'YYYY-MM-DD' · 'dddd' · 'HH:mm' — shell (hoặc clock inject) quyết. */
  clock: { todayStr: string; weekday: string; time: string };
  isStandaloneChat: boolean;
  isCrScope: boolean;
  currentRemoteTarget: RemoteToolTarget | null;
  attachedPaths: string[] | null;
  tabConfigMcpEnabled: boolean;
}
export interface GameHostContext {
  shell: 'game';                        // Task A: kiểu dựng sẵn, chưa caller. D: game port sang đây.
  teamId: string;
  channel: string;
  recipients: Array<{ id: string; name: string; role: string }>;
  roster: readonly GameRosterEntry[];
  lastUserText: string;
  clock: { todayStr: string; weekday: string; time: string };
}
export type AdapterInput = BaseAdapterInput & { hostContext: DrawerHostContext | GameHostContext; ui: UiHooks };

export interface TurnAdapterOutput {
  prepare(slot: TurnSlot): Promise<ChatTurnRequest>;
  deps: ChatTurnRuntimeDeps;             // MỘT nguồn deps (Task 1 R4-LOW-2)
}
export async function buildTurn(input: AdapterInput): Promise<TurnAdapterOutput>;
```

**R2-B1 — toàn bộ prelude nằm trong slot.** `buildTurn` chỉ validate input đồng bộ (không await, không DB) rồi trả `{ prepare, deps }`. **Mọi** việc nặng chạy bên trong `prepare(slot)`:

```
prepare(slot):
  P1. check slot → db.chatThreads.get(threadId)
       → undefined = throw THREAD_MISSING
       → assert scope khớp shell (R3-LOW-2, sửa Rev 5 R4-HIGH-1):
           game:   thread.scopeType === 'game' && thread.scopeKey === 'game:' + hostContext.teamId
           drawer: thread.scopeType === hostContext.scope.type
                   && (thread.scopeKey === input.scopeKey
                       || thread.scopeKey.startsWith(input.scopeKey + ':chat:'))
           lệch = throw THREAD_SCOPE_MISMATCH
      (KHÔNG dùng getThreadByScope và KHÔNG assert bằng-nhau tuyệt đối: drawer per-tab thread
       có scopeKey '<scopeKey>:chat:<uuid>' do chatTabRepo:51 sinh, còn input.scopeKey =
       buildScopeKey(...) = 'cr:<id>' — assert bằng nhau sẽ chặn MỌI lượt drawer)
  P2. check slot → config + apiKey → throw nếu thiếu
  P3. check slot → compactThreadContext(threadId, { signal: input.signal })   [DB read + LLM call]
  P4. check slot → history = getMessagesByThreadId sau boundary + sanitizeHistoryTurns
  P5. check slot → intent route (drawer only)
  P6. check slot → tools discovery (MCP/Graphiti, có bound 10s nội bộ) + buildToolPayload
       (discovery KHÔNG nhận signal — xem Rev 5 R4-MEDIUM-2a; Stop có hiệu lực ở checkpoint kế P7)
  P7. check slot (ĐỒNG BỘ, không await giữa check và return) → trả request
```

`check slot` = `if (slot.isCancelled()) throw new TurnAbortedError('user-stop')`.

**Rev 5 — R4-MEDIUM-2a: chỉ P3 nhận signal. Không đổi `TurnSlot` / `conversationRuntimeRegistry.ts` (Task 1 đã land), không mở rộng `mcpClient.ts`.**

- `TurnSlot` giữ nguyên `{ isCancelled() }` như Task 1 đã land ⇒ Task A **không** chạm file Task 1 (không phát sinh phụ thuộc ngoài Files).
- **P3 compaction** dùng `input.signal` (đã có trong `BaseAdapterInput`, host sở hữu): `compactThreadContext(threadId, { signal: input.signal })` → `completeJson` huỷ được ngay.
- **L3 — nguồn `input.signal` cho game**: drawer host đã giữ `AbortController`; **game shell phải tự tạo `AbortController`** trong `AIOfficeGame.tsx` (mỗi submit một controller, abort khi user bấm Stop) và truyền `controller.signal` vào `buildTurn`. Nếu không tạo ⇒ `input.signal` là signal không bao giờ abort ⇒ P3 compaction của game **không huỷ được**, chỉ bail ở checkpoint P7 (`slot.isCancelled()` do registry sở hữu — registry vẫn abort được qua `isCancelled`, chỉ là công việc nặng P3 đã chạy xong trước khi checkpoint tới). Trần: compaction LLM có timeout **10s** nội bộ (`completeJson`) ⇒ trường hợp xấu nhất chờ ≤10s. Backlog §12 item 6 mở rộng cho `mcpClient`; nếu muốn game huỷ thật ngay lập tức thì chỉ cần controller ở shell — không sửa Task 1.
- **P6 tools discovery KHÔNG huỷ được bằng signal** — `discoverGraphitiSqlMcpTools(db)`/`discoverGatedMcpTools(db)`/`discoverServerTools(server,forceRefresh)`/`fetchServerTools(server)` (`mcpClient.ts:540,548,499,438`) không có tham số signal; web fallback tự dựng `AbortController` + timeout 10s riêng (`:380-381`). Đây là **trần của design hiện tại**, ghi rõ không giấu: Stop giữa P6 chỉ có hiệu lực ở checkpoint kế (P7); discovery tự settle trong ≤10s. Backlog: cho `mcpClient` nhận `signal` truyền xuống `fetch` — không làm trong Task 2 (nới phạm vi sang file không thuộc adapter).

Test: `tests/ai/turnAdapter.abortSignal.test.ts`: abort `input.signal` khi P3 compaction đang await ⇒ `completeJson` nhận signal `aborted === true`, turn ném `TurnAbortedError` ở checkpoint kế; Stop giữa P6 ⇒ discovery stub settle rồi P7 checkpoint ném. **Không** assert "discovery bị huỷ".

Hệ quả (chính là bằng chứng đóng B1): hai submit liên tiếp cùng thread ⇒ lượt 2 chưa được cấp slot nên `prepare` của nó chưa chạy ⇒ **không** có hai compaction/history/tools discovery chồng nhau. Test bắt buộc: turn1 prepare treo ở compaction ⇒ turn2 đã `submit` nhưng `compactThreadContext`/`getMessagesByThreadId`/`discover*` **không** được gọi lần hai cho tới khi turn1 settle.

**Tin hiện tại KHÔNG bao giờ nằm trong `history`**: engine nhận `request.text` riêng và tự append làm message user cuối trong loop (`chatTurnRuntime.ts:425-427`). Compaction (P3) chạy trước khi user row của lượt này tồn tại ⇒ không prune tin hiện tại, không phụ thuộc timing eager-save. Với game (`persistUserMessage:true`), engine ghi user row bên trong `start` **sau** khi request đã dựng.

### Nhánh Ở LẠI shell, không qua adapter (H4)

| Nhánh | Xử lý |
|---|---|
| Clarify continuation (`AIChatDrawer.tsx:1498-1516`) | Shell xử lý & return sớm — không tạo turn engine |
| Slash `/clear`, `/clear-all` (`:1517-1532`) | Shell |
| Grounded submit / clarify / ScopeChipsBar từ turn | **Không còn nhánh production** (gỡ ở `38fcd9ed`, 2026-11-26 — trước wave; `executeGroundedTurn` 0 call site; `clarifyByTab` chỉ ghi `null`; `routedScopeByTab` chỉ ghi `{}`). Adapter **không** phục vụ nhánh này. **SỐNG và giữ**: render path `GroundedAnswerCard`/`EvidenceOnlyCard`/`SeedEntityCard` (`ChatMessageBubble.tsx:824,839`), synthesize handler `handleEvidenceOnlySynthesize` (`AIChatDrawer.tsx:1982` → `synthesizeFromStoredEvidence`) + `updateChatMessageGrounding` — row legacy có `grounding` vẫn render và vẫn sửa được ⇒ vẫn phải gate DLP (§5.1). Chỉ `executeGroundedTurn` + `setGroundedTurnTestHooks.*` là dead ⇒ quick backlog riêng |
| Reference/attachment resolution, conventions, graphiti segment, clock | Shell resolve, truyền chuỗi cuối vào `hostContext` (R2-H1) |
| Eager user row (drawer) | Shell — qua `saveMessage` (đã gate ở repo) |

Adapter chỉ phục vụ **ordinary turn của drawer + game turn**. **Rev 6 — thứ tự**: Task A mới nối **drawer**; game nối ở Task D khi thread `game` tồn tại (P1 chỉ pass khi có thread thật). Trong A–C game chạy `prepareGameChatTurn` cũ; `GameHostContext` là kiểu chuẩn bị sẵn cho D.

## 2. Task A — Adapter (ưu tiên #1)

**Files (Rev 6 — chỉ drawer)**: mới `runtime/turnAdapter.ts`, `runtime/turnPrompt.ts`; sửa `AIChatDrawer.tsx` (khối dựng ordinary request → `buildTurn`). **KHÔNG chạm** `AIOfficeGame.tsx` / `aiOfficeGameChat.ts` (§0.3 ngoại lệ tạm thời: game giữ đường cũ tới Task D).

**Thay đổi**
1. Prompt drawer dời vào `turnPrompt.ts::drawerPrompt(hostContext)` với **mọi fragment động đã resolve ở shell** (`systemInstruction`, `referencedFilesBlock`, `mentionedContexts`, `conventionsSegment`, `graphitiSkillSegment`, `clock.{todayStr,weekday,time}`). Adapter không gọi `dayjs()`, `getTodayDateString()`, `loadMultiRepoConventions()`, `getGraphitiSkillSegment()` — nếu vẫn gọi thì golden test bất khả thi và **R2-H1 tái phát**.
2. ~~Prompt game~~ → **chuyển Task D (Rev 6)**: `gamePrompt(hostContext)` dời từ `gameCapabilityPrompt` + roster/channel/leader lines (`aiOfficeGameChat.ts:206-218`).
3. `deps`: `createTurnDeps(db, ui, hooks)` — drawer truyền `enforceRequest` (device policy) + deref ref. `runLoop` do adapter dựng; `extraToolHandlers` dispatch trước `dispatchAiToolCall`, **chỉ cho tool nằm trong allowlist `extraToolHandlers`** (L2, xem Task B). Ở Task A, `extraToolHandlers` chưa có caller (game dùng nó ở Task D).
   **R3-HIGH-1 → chuyển Task D (Rev 6)**: per-turn context của game đi qua **`Map<ConversationKey, GameTurnContext>`**; deps closure giữ `conversationKey` của chính entry và đọc `gameTurnContexts.get(key)` trong `executeToolFn` ⇒ hai team khác nhau không thể đọc nhầm roster.
4. **[Task D]** `createGameTurnDeps` xoá khỏi `aiOfficeGameChat.ts`. **`gameTurnHolder` (một ô `current`) cũng bị xoá** — thay bằng:

```ts
// aiOfficeGameChat.ts
const gameTurnContexts = new Map<ConversationKey, GameTurnContext>();

/** Called by the game adapter for THIS entry's key — never a bare `set`. */
export function setGameTurnContext(key: ConversationKey, ctx: GameTurnContext): void {
  gameTurnContexts.set(key, ctx);
}
export function readGameTurnContext(key: ConversationKey): GameTurnContext | undefined {
  return gameTurnContexts.get(key);
}
export function clearGameTurnContext(key: ConversationKey): void {
  gameTurnContexts.delete(key);
}
```

`prepareGameChatTurn(db, context, clientTurnId, key)` nhận `key` tường minh; `createGameTurnDeps(db, key, ...)` đóng gói `key` vào `executeToolFn` (`readGameTurnContext(key)`). `prepare()` gọi `setGameTurnContext(key, context)` — không bao giờ ghi đè context của key khác. **File này (map + `set/read/clear`) được tạo ở Task D cùng lúc port game, không phải Task A (Rev 6).**

**Test bắt buộc (R3-HIGH-1, Task D)**: `tests/ai/turnAdapter.gameContexts.test.ts`: gửi team A (prepare xong, `running` với runLoop stub treo) → `setGameTurnContext(keyB, ctxB)` → chạy `executeToolFn('office_roster', …, keyA)` ⇒ **roster A**; rồi `keyB` ⇒ **roster B**; `clearGameTurnContext(keyA)` ⇒ `readGameTurnContext(keyA) === undefined`, `keyB` còn nguyên.

**Test**
- `tests/ai/__fixtures__/drawerPrompt.golden.ts` (mới): chụp `systemMessages[0].content` **trước refactor** cho 4 tổ hợp scope cố định (task / cr / global standalone / remote), với **clock cố định** (`2026-01-15` / `Thursday` / `09:30`) và **DB seed cố định** (convention rows + graphiti flag cố định) + `tools.map(name).sort()`. Cách chụp: một script `tests/ai/__fixtures__/capture-drawer-prompt.mjs` chạy **trước** refactor, in ra fixture; commit cả hai cùng Task A để review thấy diff = 0.
- `tests/ai/turnAdapter.golden.test.ts` (mới): sau refactor 4 tổ hợp khớp 100% với clock/DB seed cố định; diff = fail (H4). Test này dùng `injectClock` nên chạy lại bất kỳ ngày nào vẫn xanh.
- `tests/ai/turnAdapter.test.ts` (mới): drawer input ⇒ `text`/`threadId`/`clientTurnId`/`scopeKey` đúng; game input ⇒ **chưa** route qua `buildTurn` (Rev 6) — assert nhánh game không được gọi ở Task A.
- ~~`gamePrompt.golden.ts`~~ → **Task D (Rev 6)**: `tests/ai/__fixtures__/gamePrompt.golden.ts` + 2 tổ hợp game (broadcast, directed) với clock cố định, pin cùng lúc port game.
- `tests/ai/turnAdapter.guard.test.ts` (mới): thread row không tồn tại (`db.chatThreads.get(threadId)` trả `undefined`) ⇒ `THREAD_MISSING`; scope lệch shell ⇒ `THREAD_SCOPE_MISMATCH` (4 tổ hợp drawer dùng thread per-tab thật pass; thread `team:<id>` cho lượt drawer scope `cr` fail; case game mismatch chuyển Task D); thiếu apiKey ⇒ throw; `slot.isCancelled()` sau **mỗi** bước P1–P7 ⇒ `TurnAbortedError`.
- `tests/ai/turnAdapter.prelude.test.ts` (mới, R2-B1): turn1 `prepare` treo ở compaction stub; turn2 `submit` cùng thread ⇒ `compactThreadContext`/`getMessagesByThreadId`/`discoverGraphitiSqlMcpTools` chỉ được gọi **cho turn1**; sau khi turn1 settle thì turn2 mới chạy prelude — spy call count chứng minh (không chồng).
- `tests/ai/turnAdapter.roster.test.ts` (mới, M1+L2): `extraToolHandlers.office_roster` trả roster từ holder; `dispatchAiToolCall` **không** được gọi cho `office_roster`; tool khác vẫn dispatch; handler name ngoài allowlist ⇒ `EXTRA_TOOL_NOT_ALLOWLISTED`; nếu `office_roster` xuất hiện trong `AI_DATABASE_TOOLS` thì vẫn dùng handler game (không che tool thật khác).
- Regression: `AIChatDrawerConventions`, `AIChatDrawerGroundedWiring`, `AIChatDrawerIsolation`, `src/components/ai/__tests__/aiOfficeGameChat.test.ts`.

**Verify**
```
npx tsc --noEmit
npx eslint src/components/ai/runtime src/components/ai/AIChatDrawer.tsx
npx vitest run tests/ai/turnAdapter.golden.test.ts tests/ai/turnAdapter.test.ts tests/ai/turnAdapter.guard.test.ts tests/ai/turnAdapter.roster.test.ts tests/ai/turnAdapter.prelude.test.ts tests/ai/turnAdapter.abortSignal.test.ts tests/ai/AIChatDrawerConventions.test.tsx tests/ai/AIChatDrawerGroundedWiring.test.tsx tests/ai/AIChatDrawerIsolation.test.tsx
```

**Commit**: `refactor(ai-engine): turnAdapter cho drawer, golden prompt (261201-t2a)`

## 3. Task B — Tool parity theo config

**Files (Rev 6)**: mới `runtime/toolPayload.ts` (hàm thuần). **Sửa `aiOfficeGameChat.ts` dời sang Task D** — game chỉ có payload mới khi port sang adapter.

```ts
export interface ToolPayloadInput {
  shell: 'drawer' | 'game';
  effectiveAnalysisMode: boolean;
  dynamicMcpTools: AiToolDefinition[];
  standaloneCapability: boolean;
  intent: IntentLabel | null;
  globalSshConfigReady: boolean;
  oracleConfigReady: boolean;
  hasRemoteTarget: boolean;
  allowedToolNames?: readonly string[];
  extraTools?: AiToolDefinition[];
}
export function buildToolPayload(input: ToolPayloadInput): AiToolDefinition[];
```

1. Wrapper quanh `getToolsForTurnWithRemote` + append `extraTools` (dedupe tên). Không đổi signature hàm cũ (nhiều test pin).
2. **[Task D]** Game thêm MCP/Graphiti discovery giống drawer (`discoverGraphitiSqlMcpTools` + `discoverGatedMcpTools`, bound/timeout hiện có; fail ⇒ không MCP, turn vẫn chạy) — wiring tại port.
3. **[Task D]** Game truyền `contextWindowTokens: config.contextWindowTokens` (drawer đã có) — wiring tại port.
4. `mutationPolicy:'approve'`, `autoApprove:false` giữ nguyên.
5. **L2 — `extraTools` phải có allowlist tên.** `extraTools` và `extraToolHandlers` phải cùng key set; adapter từ chối (`throw EXTRA_TOOL_NOT_ALLOWLISTED`) nếu handler name không nằm trong tập hằng khai báo (`GAME_EXTRA_TOOL_HANDLERS = { office_roster: ... }`). Lý do: một tool DB thật tên trùng (vd sau này có `office_roster` trong `AI_DATABASE_TOOLS`) sẽ bị handler giả che. Test: handler name lạ ⇒ throw; `office_roster` không có trong payload chuẩn thì vẫn append đúng định nghĩa `gameRosterToolDefinition()`.

**Test**: `tests/ai/toolPayload.test.ts` (mới, thuần): cùng config ⇒ `shell:'drawer'`/`shell:'game'` cho cùng tập DB/SSH/Oracle; khác duy nhất `extraTools` + intent pruning. **[Task D]** `aiOfficeGameChat.test.ts`: payload game chứa MCP stub khi discovery trả tool. Regression `tests/ai/aiTools.test.ts`, `tests/ai/chatTurnRemoteTarget.test.ts`, `tests/ai/AIChatDrawerMcpToggle.test.tsx`.

**Commit**: `feat(ai-engine): tool payload parity theo config cho mọi shell (261201-t2a)`

## 4. Task C — Compaction engine-owned

**Files (Rev 6)**: sửa `turnAdapter.ts` (đường drawer). **Sửa `AIOfficeGame.tsx`** (bỏ `useEffect` compact 600ms + `compactChatHistory` khỏi đường gửi) **dời sang Task D** — trước D, game vẫn chạy heuristic cũ và không có thread. `contextCompaction.ts` không đổi.

1. Adapter gọi `compactThreadContext` cho shell có thread row + apiKey + endpoint (§1 P1–P3). Ở Task C = drawer. Game tham gia khi Task D tạo thread + port (Rev 6).
2. `compactChatHistory` ra khỏi đường gửi; nếu không còn caller ⇒ xoá hàm + test.
3. In-loop compaction giữ nguyên (engine đã có token budget).

**Test**: `tests/ai/turnAdapter.compaction.test.ts` (mới): thread rỗng ⇒ **không** gọi summarize, không throw, history `[]`; thread 20 tin ⇒ đúng 1 boundary sau prune; tin hiện tại **không** có trong history và không bị prune. `src/services/ai/__tests__/inLoopCompaction.test.ts` (path đúng — L1) thêm case `contextWindowTokens` từ adapter path.

**Commit**: `refactor(ai-engine): compaction thuộc engine cho mọi shell (261201-t2a)`

## 5. Task D — Persistence game + DLP một cửa + **port game sang adapter**

**Files (Rev 6 — gộp phần game đã dời khỏi A/B/C)**: mới `src/services/ai/dlp/chatDlp.ts`, `runtime/gamePrompt.ts`; sửa `chatRepo.ts` (gate + `updateChatMessageGrounding` + `saveMessage` thread assert), `aiOfficeGameChat.ts` (**port sang `buildTurn`** + `gameTurnContexts` map + xoá `GAME_CHAT_KEY`/`createGameTurnDeps`/`gameTurnHolder`), `aiOfficeGameChat.ts`+`AIOfficeGame.tsx` (thread `'game'`, `AbortController` cho `input.signal`, bỏ `useEffect` compact + `compactChatHistory`, clear → `clearGameChatThread`, import `:34` + call `:980`), `AIChatDrawer.tsx:2042` (→ `updateChatMessageGrounding`), `chatRepo`/`chatTabRepo` (scope `'game'`), `aiTeamRepo.ts:554` (cascade), `validation/backupSchemas.ts:184,938`, `validateBackup.ts`, `ImportPreviewModal`, `db/schema.ts` (V33), `types/models.ts` (`ChatScopeType`).

**Vì sao gộp (Rev 6)**: thread `'game'` chỉ có nghĩa khi enum backup/validator + Dexie V33 + persist + DLP cùng land — nếu tạo thread trước, backup export của chính app sẽ tự reject. Và game chỉ được route qua `buildTurn` khi P1 (`db.chatThreads.get(threadId)` + assert `game:<teamId>`) có thread thật để pass.

**Port game — 6 việc (dời từ A/B/C):**
1. `AIOfficeGame.tsx`: tạo `AbortController` mỗi submit → `input.signal` (Rev 5 L3), tạo/lấy thread `createOrGetThread({scopeType:'game', entityId:teamId})` **trước** submit, `gameKey = gameChatKey(thread.id)`, `registry.submit`.
2. `aiOfficeGameChat.ts`: `prepareGameChatTurn` → `buildTurn({... hostContext: GameHostContext})`; xoá `GAME_CHAT_KEY` + `GAME_CHAT_CONVERSATION_ID` + `GAME_CHAT_THREAD_ID` (Rev 6: hằng `'ai-office-game'` chết), `createGameTurnDeps` → `createTurnDeps`, `gameTurnHolder` → `gameTurnContexts` map (R3-HIGH-1).
3. `runtime/gamePrompt.ts::gamePrompt(hostContext)` (từ `gameCapabilityPrompt` + roster/channel/leader lines `:206-218`) + `gamePrompt.golden.ts` 2 tổ hợp (broadcast, directed) pin cùng commit (R3-LOW-1).
4. Tool payload: `buildToolPayload({shell:'game', …})` + MCP/Graphiti discovery + `contextWindowTokens` + `extraToolHandlers` allowlist `GAME_EXTRA_TOOL_HANDLERS` (§3 mục 2–5).
5. Compaction: bỏ `useEffect` 600ms + `compactChatHistory` khỏi đường gửi; adapter P3 gọi `compactThreadContext` cho game (§4 mục 1–2).
6. Tests: `turnAdapter.test.ts` thêm case game route, `turnAdapter.gameContexts.test.ts`, `turnAdapter.roster.test.ts` chạy cho game thật; `aiOfficeGameChat.test.ts` cập nhật 20 chỗ pin `GAME_CHAT_KEY`/`'ai-office-game'`.

### 5.1 DLP — một cửa ghi cho DRAWER + GAME, phủ mọi trường text (đóng B1, H1, H2, L2, R2-H2)

**Cửa ghi của wave này = `chatRepo`** cho mọi row do drawer/game/engine sinh ra. DLP nằm **trong** đó ⇒ không bypass từ caller nào của hai shell này.
**Không** phải "toàn repo một cửa": team transcript ghi thẳng, là allowlist tường minh dưới đây (R2-H2 — tránh "an toàn giả").

`src/services/ai/dlp/chatDlp.ts` (mới):

```ts
/** Mask mọi category đã biết. Trả nguyên văn khi không có finding. */
export function maskChatText(text: string, fieldType: 'chat_body' | 'chat_grounding' | 'chat_file'): string;
/** L2: hàm MỚI (không có ở HEAD). Reverse-order replace span bằng getMaskedReplacement (dlpMasker.ts:84). */
export function redactRanges(text: string, findings: readonly DlpFinding[]): string;
/** Duyệt mọi string leaf ĐÃ KHAI BÁO của row trước khi ghi. */
export function sanitizeChatRow<T extends { content: string; generatedFiles?: ChatGeneratedFile[]; grounding?: ChatMessageGrounding }>(row: T): T;
/** Cho grounded update path — cùng gate, không dựng row mới. */
export function sanitizeGrounding(g: ChatMessageGrounding): ChatMessageGrounding;
```

| Đường ghi | Trường phủ |
|---|---|
| `chatRepo.saveMessage` (nội bộ `sanitizeChatRow`) | `content` (mọi role: user/assistant/system/boundary), `generatedFiles[].content` |
| `chatRepo.updateChatMessageGrounding(id, grounding, db)` (**mới**) thay `db.chatMessages.update(...{grounding})` tại `AIChatDrawer.tsx:2042` | toàn bộ string leaf của `grounding` (conclusion, claims[].text, unsupportedParts[], coverageWarnings[], citation label/title). **Giữ dù grounded submit đã bị gỡ**: IndexedDB của người dùng còn row legacy có `grounding`, backup cũ restore lại chúng, và nút "Tạo câu trả lời từ bằng chứng" vẫn sửa row đó ⇒ trường này vẫn vào transcript/backup ⇒ vẫn phải gate |
| `telegramChatTurn` | tự động qua `saveMessage` |
| `teamRunCoordinator.ts:1451,1944` (`chatMessages.update`) | **metadata-only** (`runStatus/stopReason/incomplete/batchId/assignmentId/attemptNo`) — không free-text (đã đọc code) |

`sanitizeChatRow` duyệt theo **schema khai báo**, không heuristic: test liệt kê `Object.keys(ChatMessage)` và khẳng định mỗi key text-ish hoặc được sanitize, hoặc thuộc danh sách "không free-text" (`id/threadId/role/createdAt/*Ids/*At`). Thêm key text mới mà không khai báo ⇒ test fail.

**R2-H2 — allowlist tường minh của test cấu trúc (grep toàn bộ `src` đã chạy, 2026-11-30):**

```ts
// tests/ai/chatDlp.structure.test.ts
const WRITE_ALLOWLIST = [
  { file: 'src/db/repositories/chatRepo.ts', fn: 'saveMessage', gated: true },
  { file: 'src/db/repositories/chatRepo.ts', fn: 'updateChatMessageGrounding', gated: true },   // mới ở Task D
  // Ngoại lệ có chủ đích — team transcript, KHÔNG thuộc wave Task 2:
  { file: 'src/db/repositories/teamTranscriptRepo.ts', fn: 'saveTeamMessage',        gated: false, task: 'task-3' },
  { file: 'src/db/repositories/teamTranscriptRepo.ts', fn: 'saveRuntimeTeamMessage', gated: false, task: 'task-3' },
  { file: 'src/db/repositories/teamTranscriptRepo.ts', fn: 'dualWriteTeamMessage',   gated: false, task: 'task-3' },
  { file: 'src/db/repositories/teamTranscriptRepo.ts', fn: 'insertReportMessage',    gated: false, task: 'task-3' },
  { file: 'src/db/repositories/teamTranscriptRepo.ts', fn: 'supersedeTeamMessage',   gated: false, task: 'task-3' },
  // Metadata-only updates (không free-text):
  { file: 'src/services/ai/office/teamRunCoordinator.ts', fn: 'finalizeAttempt',      gated: false, task: 'task-3', metadataOnly: true },  // :1451
  { file: 'src/services/ai/office/teamRunCoordinator.ts', fn: 'buildRuntimeDeps',    gated: false, task: 'task-3', metadataOnly: true },  // :1944 (R3-MEDIUM-1)
  // Cascade deletes (xoá theo threadId, không ghi text):
  { file: 'src/db/repositories/cascadeRepo.ts', delete: true },
  { file: 'src/db/repositories/chatTabRepo.ts', delete: true },
  { file: 'src/db/repositories/noteRepo.ts', delete: true },
  { file: 'src/db/repositories/aiTeamRepo.ts', delete: true },
  // Restore = cửa GHI (bulkAdd qua helper add(table, rows)) nhưng là trusted path:
  // payload đã qua validateBackup + mask/validated trước khi ghi; KHÔNG gate lại (R4-LOW-3).
  // Regex grep `db\.chatMessages\.` KHÔNG khớp vì helper truyền `targetDb.chatMessages,`
  // ⇒ structure test phải quét cả `add(targetDb.chatMessages` / `bulkAdd` trong restoreBackup.
  { file: 'src/services/backup/restoreBackup.ts', restore: true, gated: false },
];
```

Đếm chính xác (**R3-MEDIUM-5**, chốt một con số — R4-LOW-1): **9 writer** = 2 gated (`saveMessage`, `updateChatMessageGrounding`) + 5 team (`task-3`) + 2 metadata-only (`finalizeAttempt:1451`, `buildRuntimeDeps:1944`); + 4 file delete/clear (liệt kê, không gate) + 1 restore (ghi nhưng trusted, không gate) ⇒ **14 entry** (9 writer + 4 delete + 1 restore). Test khẳng định mọi `chatMessages.add|put|bulkAdd|bulkPut|update` trong `src` (trừ `__tests__`/`*.test.ts*`, **kể cả** helper indirection `add(table, …)` của `restoreBackup`) khớp đúng **một** entry; entry có `task:'task-3'` **phải** mang comment `// ponytail: Task 3 — team về một cửa ghi` ngay trên site ⇒ khi Task 3 land, grep comment đó (hoặc xoá entry) là biết đã dọn. **Writer thứ 10** chưa khai báo ⇒ fail.

**TODO Task 3 (ghi trong DESIGN §7 + comment code):** team transcript về `chatRepo` gate; xoá 5 entry `task-3` khỏi allowlist cùng lúc. Không làm trong wave này — đúng ranh giới checkpoint ("team sang registry là Task 3").

**L3 — conn-string mask giữ scheme/host:** rule `scheme://user:pass@host` thay phần `user:pass` bằng `•••:•••`, **giữ** `scheme://` và `@host` (để câu trả lời còn nghĩa: "kết nối tới host X"). Test: `oracle://scott:tiger@db1:1521/XE` ⇒ `oracle://•••:•••@db1:1521/XE`; chuỗi không có `user:pass@` (vd `oracle://db1:1521/XE`) **không** đổi.

**H1 — bảng role × shell (chốt: gate ở repo ⇒ đồng nhất, mask CẢ user):**

| Role | Drawer | Game | Kết luận |
|---|---|---|---|
| user | eager-save → `saveMessage` → mask | engine `persistUserMessage:true` → `saveMessage` → mask | **mask cả hai**, một hàm |
| assistant | engine → `saveMessage` → mask | engine → `saveMessage` → mask | mask |
| system/boundary (compaction summary) | `compactThreadContext` → `saveMessage` → mask | như trên | mask |
| grounding (grounded path) | `updateChatMessageGrounding` → mask | n/a | mask |

Lý do mask cả user: user dán secret vào chat là đúng ca leak vào transcript/backup; chi phí 1 regex sync; không mask riêng shell nào để invariant không phụ thuộc shell. Hệ quả: bản hiển thị trong transcript cũng đã mask (không giữ raw ở UI) — đánh đổi có chủ đích, khớp capability 10.

**H2 — trần regex, biện pháp chính:**

1. **Biện pháp chính (cấu trúc)**: engine **không bao giờ** persist tool result. Ba call site ghi (`chatTurnRuntime.ts:392` user, `:694` assistant, `contextCompaction.ts:178` boundary) chỉ nhận câu user gõ / câu trả lời model / summary model — không nhận `toolResult`. `toolResult` chỉ vào `onToolEvent` (in-memory) và context loop. Test cấu trúc: grep khẳng định không `saveMessage` nào nhận `toolResult`/`toolEvents`.
2. **Một rule regex bổ sung** cho connection string không keyword (`scheme://user:pass@host`) như candidate CREDENTIAL, **giữ scheme/host, mask user:pass** (L3) + test true/false positive.
3. **Trần ghi rõ (không giấu)**: dữ liệu nghiệp vụ model **tóm tắt lại** (bảng khách, số dư, tên) **không** khớp regex secret ⇒ **không** mask. Giảm thiểu: prompt Oracle/SSH yêu cầu trả về tổng hợp; `pruneToolOutputsInMessages` bound context; **không** persist raw. UAT có case Oracle echo.

### 5.2 Thread game + key (đóng B3 phần thread, M2, L3)

- Scope mới **`'game'`**, `scopeKey = 'game:<teamId>'`, `entityId = teamId` — **không** dùng `'team'` (validator siết `team:<entityId>`, sẽ lẫn transcript).
- Tạo thread ở shell **trước** khi submit: `createOrGetThread({ scopeType:'game', entityId:teamId, title })` (transaction chống StrictMode double-insert).
- `GAME_CHAT_KEY` (hằng) **xoá**; thay `gameChatKey(threadId)`.
- **M2 — lifecycle khi thread chưa load**: `const gameKey = thread ? gameChatKey(thread.id) : null`. `subscribeView`/`abort`/`submit` chỉ chạy khi `gameKey !== null`; `useSyncExternalStore` subscribe no-op khi null, snapshot trả `EMPTY_UI_SIGNAL` (module const). Không tạo entry rỗng, không key tạm.
- **L3 — composer**: `disabled = !thread || !draft.trim()`; **không** disable khi running (queue, Task 1 M-1).
- Reload giữa turn: `thread.id` ổn định (unique index `scopeKey`) ⇒ key không đổi ⇒ entry cũ đúng conversation.
- **Rev 6 — tạo thread + port game nằm CÙNG commit Task D** (§5 port list). Không có trạng thái trung gian "thread game tồn tại nhưng game chưa qua adapter" hay ngược lại: P1 của adapter chỉ pass khi thread có ⇒ thứ tự trong commit là (a) schema + enum + validator + v16 → (b) `createOrGetThread` ở shell → (c) port sang `buildTurn` → (d) bật persist + DLP gate. Không export/validate backup giữa (a) và (b).

### 5.3 Clear + cascade (đóng B3, M4)

```ts
/** Chỉ thread game của team này. Không đụng thread team thật. */
export async function clearGameChatThread(db: TaskPlannerDatabase, teamId: string): Promise<number> {
  const threads = await db.chatThreads
    .filter((t) => t.scopeType === 'game' && t.scopeKey === `game:${teamId}`)
    .toArray();
  await db.transaction('rw', [db.chatMessages, db.chatThreads], async () => {
    for (const t of threads) {
      await db.chatMessages.where('threadId').equals(t.id).delete();
      await db.chatThreads.delete(t.id);
    }
  });
  return threads.length;
}
```

- `aiOfficeGameFlow.clearGameTeamTranscript` **giữ nguyên** (ngữ nghĩa xoá dữ liệu team khác); `clearTranscript` trong `AIOfficeGame.tsx` **đổi sang** `clearGameChatThread`. Grep: không còn caller `clearGameTeamTranscript` từ `AIOfficeGame.tsx`.
- **R3-LOW-3 — dọn cả import lẫn call**: `AIOfficeGame.tsx:34` import `clearGameTeamTranscript` và `:980` call; Task D xoá **cả hai** (nếu còn chỗ khác dùng thì giữ import — hiện chỉ 1 call).
- **R2-MEDIUM-3 — cập nhật test cùng Task D**: `src/components/ai/__tests__/aiOfficeGameFlowV3.test.ts:95` có source-assert `expect(src).toContain('clearGameTeamTranscript')`. Đổi sang `expect(src).toContain('clearGameChatThread')` **và** thêm assert âm `expect(src).not.toContain('clearGameTeamTranscript')`; giữ `'Xác nhận xoá'` + `'void clearTranscript()'`. File này vào verify list Task D.
- Xoá **cả messages + thread** (không giữ khung rỗng) ⇒ reload không "hồi sinh"; lần mở sau `createOrGetThread` tạo thread mới ⇒ key mới, không dính entry cũ.
- `deleteTeam` (`aiTeamRepo.ts:554`): cascade thêm `where('scopeKey').equals('game:'+id)` (messages + thread), cùng transaction.
- **M4 — clear khi turn chạy**: nút Clear `disabled` khi `phase !== 'idle' || queuedCount > 0` (tooltip "Dừng lượt đang chạy trước khi xoá"); handler trước khi xoá vẫn gọi `registry.abort(gameKey,'user-stop')` + `await registry.peek(gameKey)?.drainPersistence()`. Test: clear khi running ⇒ không row mồ côi.
- **R3-MEDIUM-4 — chặn row mồ côi ở cửa ghi (đúng owner state, không band-aid)**: `chatRepo.saveMessage` hiện `chatMessages.add` rồi `chatThreads.update` trong cùng transaction; nếu thread đã bị xoá (deleteTeam, clear từ tab khác, restore) thì `update` không lỗi ⇒ row treo `threadId`. Sửa **trong `saveMessage`**:

```ts
await db.transaction('rw', [db.chatMessages, db.chatThreads], async () => {
  const thread = await db.chatThreads.get(input.threadId);
  if (!thread) throw new ThreadMissingError(input.threadId);   // cùng transaction, trước add
  await db.chatMessages.add(message);
  await db.chatThreads.update(input.threadId, { updatedAt: now });
});
```

Engine đã catch lỗi save ⇒ lượt kết thúc `error`/`aborted`, không row rác. `deleteTeam` **không** cần gate phase: nếu lượt đang chạy, lần save kế ném `THREAD_MISSING` — dữ liệu không hỏng. Thêm P7 re-check `db.chatThreads.get(threadId)` (đồng bộ ngay trước return) để báo lỗi sớm và rẻ hơn. Test: xoá team khi game turn đang chạy ⇒ không row nào có `threadId` không tồn tại.
**R4-LOW-4 (phạm vi test khi implement)**: assert thread trong `saveMessage` chạm ~68 chỗ test gọi `saveMessage`; spot-check `chatRepo.test`, `chatHistoryTools.test`, `chatRepoGrounding.test`, `chatTurnRuntime.test` đều `createOrGetThread` trước khi ghi ⇒ OK. Khi implement chạy scoped các suite `chatRepo*`, `chatHistoryTools`, `chatTurnRuntime`, `gameChatPersistence`, `telegram*` — không chạy full suite.

### 5.4 Backup (đóng B2)

- `BACKUP_SCHEMA_VERSION` **15 → 16** (`validation/backupSchemas.ts:938`), `z.literal(16)`.
- App mới accept **≤16** (`validateBackup.ts:150` đã reject `> CURRENT`); backup 15 restore bình thường (≥13).
- App cũ (15) gặp backup 16: envelope reject **trước** khi validate bảng ⇒ message đúng nguyên nhân: `Phiên bản sơ đồ (16) không tương thích (chỉ hỗ trợ phiên bản 15)`. Không còn ca "fail vì row `'game'` lọt enum" ⇒ không báo "dữ liệu hỏng".
- `ImportPreviewModal` (`:245,264`): thêm nhánh khi `errors` có `table==='envelope' && field==='schemaVersion'` → Alert "Backup được tạo bởi phiên bản app mới hơn. Cập nhật app rồi import lại."; ẩn danh sách row lỗi (không có row lỗi).
- **L1 — enum `scopeType` của `BackupChatThreadRecordSchema` là literal list**, không dùng `ChatScopeType`: `src/validation/backupSchemas.ts:184` = `z.enum(['global','task','cr','system','document','team','remote'])` ⇒ thêm `'game'` **trực tiếp vào đó**; `BACKUP_SCHEMA_VERSION` cùng file ở `:938`. Không import/reuse `ChatScopeType` (zod cần enum literal để validate payload thật — coupling vào type TS sẽ mất kiểm tra runtime).
- Validate nhánh `'game'`: `scopeType==='game'` ⇒ `entityId` ∈ `aiTeams` && `scopeKey === 'game:'+entityId` (đối xứng nhánh team, không sửa nhánh team).
- **Backup cũ (15) không có `'game'`** ⇒ vẫn valid trên code mới (enum mở rộng chỉ thêm giá trị).
- **R2-MEDIUM-2 — cập nhật test pin version cùng Task D**: `tests/services/backup/validateBackup.test.ts:153` assert `CURRENT_SCHEMA_VERSION === 15` và `:202` `envelope?.schemaVersion === 15` (case "normalizes v14"). Đổi sang **16** (literal — giữ phong cách pin hiện có); nếu Task D chỉ đổi `BACKUP_SCHEMA_VERSION` mà quên 2 assert này thì suite backup fail. File này vào verify list.

### 5.5 Schema Dexie

`SCHEMA_V33 = { ...SCHEMA_V32 }` — payload-only (không index mới), `LATEST_SCHEMA_VERSION = 33`, `this.version(33).stores(SCHEMA_V33)` không upgrade hook. `ChatScopeType` thêm `'game'`.

**L1 — pin literal, không tautology**: `tests/db/schemaV33Migration.test.ts` (mới) assert `expect(LATEST_SCHEMA_VERSION).toBe(33)` — **số literal**, không `toBe(LATEST_SCHEMA_VERSION)` (tautology, không bắt regression).

**Pre-existing, tách task dọn riêng (không phải deliverable Task 2)**: `tests/db/schemaV27Migration.test.ts:76` pin `30` và `schemaV31Migration.test.ts:27` pin `31`, trong khi `LATEST_SCHEMA_VERSION = 32` ⇒ **2 test FAIL ở HEAD** (đã chạy scoped vitest xác nhận: `expected 32 to be 30`, `expected 32 to be 31`). Hai test này đã stale từ trước wave; Task D **không** sửa chúng (sửa sẽ là sửa test của phase khác, ngoài phạm vi + che pre-existing). Chỉ **thêm** `schemaV33Migration.test.ts` pin 33. Ghi vào §7 như "known pre-existing fail, không thuộc Task 2" + đề xuất một quick dọn test schema riêng.

**Test Task D**
- `tests/ai/gameChatPersistence.test.ts` (mới): send ⇒ user+assistant row đúng thread game; remount ⇒ transcript từ DB; clear ⇒ messages+thread game mất, team thread còn.
- `tests/ai/chatDlp.test.ts` (mới): content PAN/conn-string ⇒ mask; `generatedFiles[].content` mask; `grounding` mask qua `updateChatMessageGrounding`; **key-enumeration** (thêm key free-text mới không khai báo ⇒ fail).
- `tests/ai/chatDlp.structure.test.ts` (mới): quét AST/grep mọi `chatMessages.add|update|bulkAdd` — chỉ được ở `src/db/repositories/` **hoặc** trong allowlist `teamRunCoordinator.ts` với patch **không** chứa key free-text (`content|grounding|generatedFiles`); grep không `saveMessage` nào nhận `toolResult`.
- `tests/ai/clearGameThread.test.ts` (mới): team thread + game thread cùng `entityId` ⇒ clear chỉ xoá game; `deleteTeam` xoá cả hai + `clearGameTurnContext(key)`.
- `tests/ai/chatRepoThreadGuard.test.ts` (mới, R3-MEDIUM-4): `saveMessage` với `threadId` không tồn tại ⇒ `ThreadMissingError`, **không** row nào được ghi; xoá thread khi turn đang chạy ⇒ `drainPersistence` không tạo row mồ côi.
- `tests/ai/turnAdapter.gameContexts.test.ts` + `turnAdapter.abortSignal.test.ts` (mới, Task A).
- `tests/services/backup/gameThreadRoundTrip.test.ts`, `tests/services/backup/schemaVersionCompat.test.ts` (mới): payload 16 trên validator cấu hình 15 ⇒ `valid:false` với **duy nhất** envelope/schemaVersion message chứa "16"; 15 trên code mới ⇒ valid; 16 trên code mới (row game hợp lệ) ⇒ valid.
- Cập nhật mọi test pin `GAME_CHAT_KEY`/`'ai-office-game'` (`src/components/ai/__tests__/aiOfficeGameChat.test.ts`: 20 chỗ) **và** `aiOfficeGameFlowV3.test.ts:95` (R2-MEDIUM-3).
- `tests/services/backup/validateBackup.test.ts:153,202` đổi pin 15→16 (R2-MEDIUM-2).

**Verify**
```
npx tsc --noEmit
npx eslint src/db src/services/ai/dlp src/services/backup src/components/ai
npx vitest run tests/ai/gameChatPersistence.test.ts tests/ai/chatDlp.test.ts tests/ai/chatDlp.structure.test.ts tests/ai/clearGameThread.test.ts \
  tests/services/backup/gameThreadRoundTrip.test.ts tests/services/backup/schemaVersionCompat.test.ts \
  tests/services/backup/restoreBackup.test.ts tests/services/backup/restoreFailure.test.ts tests/services/backup/validateBackup.test.ts \
  tests/db/schemaV33Migration.test.ts tests/db/aiTeamRunRepo.test.ts \
  src/components/ai/__tests__/aiOfficeGameChat.test.ts src/components/ai/__tests__/aiOfficeGameFlowV3.test.ts
```

**Commit**: `feat(ai-persist): game transcript + DLP một cửa + backup v16 + clear/cascade theo scope (261201-t2a)`

## 6. Task E — History/search + queue cho game

- `buildToolPayload` giữ `CHAT_HISTORY_TOOL_DEFINITIONS` (qua `getToolsForTurnWithRemote:207`), không append lần hai.
- **M3 (đã verify)**: `getTeamTurn(threadId, turnId)` (`teamTranscriptRepo.ts:580-587`) từ chối khi `row.threadId !== threadId`; `buildTeamBm25Docs(threadId)` đọc `readThreadMessages(threadId)` — thuần thread-scoped, **không** phụ thuộc team membership ⇒ game chạy được, không sửa repo.
- Queue: giữ hành vi Task 1; game 2 tin liên tiếp ⇒ 1 chạy + 1 queued, 2 row đúng thứ tự, `queuedCount` 1→0; Stop xoá queue.

**Test**: `tests/ai/gameChatHistoryTools.test.ts` (mới): `search_chat_history` trả hit thread game; `read_chat_turn` turnId thread khác ⇒ refuse `TURN_NOT_IN_THREAD`; đúng thread ⇒ content. `aiOfficeGameChat.test.ts` thêm ca 2 submit.

**Commit**: `feat(ai-engine): history/search + queue cho game thread thật (261201-t2a)`

## 7. Thứ tự & phụ thuộc

```
A (adapter — DRAWER) → B (toolPayload thuần) → C (compaction — DRAWER) → D (persistence + DLP + backup + clear + PORT GAME) → E (history/queue cho game)
```

- A trước vì B/C/D đi qua hàm adapter. **Rev 6**: A/B/C chỉ phục vụ **drawer**; game vẫn chạy đường cũ (`prepareGameChatTurn`) tới D.
- Vì sao không port game sớm: ở Task A **không có thread game** (thread id `'ai-office-game'` không phải UUID, `scopeKey 'ai-office-game'`, `saveMessage` no-op — `aiOfficeGameChat.ts:92-97,225-226`) ⇒ P1 `db.chatThreads.get(threadId)` + assert `game:<teamId>` không thể pass; và tạo thread `'game'` trước khi enum backup (`backupSchemas.ts:184`) có `'game'` ⇒ chính app export ra payload mà validator của nó reject.
- Đánh đổi chấp nhận: khoảng A–C có **2 đường dựng request** (drawer: `buildTurn`; game: `prepareGameChatTurn`). Không phải nợ kỹ thuật kéo dài — D xoá đường cũ cùng commit.
- C đầy đủ sau D với **game**; ở Task C compaction chỉ cho drawer. Trước D game giữ heuristic `compactChatHistory` (không đổi, không lỗi).
- **D land DLP + persist + port game cùng commit** — không bật persist trước gate (tránh cửa sổ ghi raw), không có thread nửa vời, không có payload backup không validate được. D bump backup version ⇒ schema+enum+validator+copy+port cùng commit.
- E sau D vì `search_chat_history`/`read_chat_turn` cho game cần thread thật + adapter.

| Phụ thuộc | Trạng thái | Ảnh hưởng |
|---|---|---|
| Task 1 (Rev 9) | đã land (`acquireSharedRegistry:516`, `useChatTurn:79`, `gameTurnHolder:120`) — **chưa accepted** (đang verify) | Task 2 rebase nếu Task 1 đổi khi final; **Task 2 khởi công chỉ sau Task 1 accepted** |
| `ConversationUiSignal` | đã land | không cần mở rộng |
| Team run → registry (Task 3) | chưa | adapter không route team; `shell:'team'` placeholder |
| `chatRepo.saveMessage` dùng bởi telegram | có | gate áp luôn telegram transcript — đúng, không phải nới scope |
| **TODO Task 3** | — | team transcript về `chatRepo` gate; xoá 5 entry `task-3` khỏi `WRITE_ALLOWLIST` + comment `// ponytail: Task 3`. Không làm trong wave |

## 8. Rủi ro & trần (ghi rõ, không giấu)

| Rủi ro | Chặn |
|---|---|
| DLP ở repo làm chậm mọi save | `scanField` sync, regex cục bộ; transcript cá nhân nhỏ; đo nếu cần |
| DLP mask đổi nội dung test pin | đa số fixture không chứa secret; nếu có ⇒ cập nhật fixture + ghi lý do |
| **Trần regex**: dữ liệu nghiệp vụ model tóm tắt không khớp secret ⇒ không mask | ghi rõ; biện pháp chính = không persist tool raw (3 call site verified); UAT case Oracle echo |
| Grounded path quên gate | `updateChatMessageGrounding` là cửa duy nhất; grep `chatMessages.update` ngoài repo rỗng |
| Backup v16 trên app cũ | reject envelope với message version; test `schemaVersionCompat` |
| Đổi `GAME_CHAT_KEY` ⇒ lệch badge/queue | call site `AIOfficeGame.tsx:13,364,367,1029,2713,2717,2787` + `aiOfficeGameChat.ts:96`; grep `GAME_CHAT_KEY` sau phải rỗng |
| `gameKey === null` lúc thread load | subscribe no-op, không entry, composer disable; test mount-chưa-thread |
| Clear khi running ⇒ row mồ côi | disable + abort + drain trước xoá (M4) |
| deleteTeam để lại thread game | cascade `game:<id>` cùng transaction (B3) |
| Prompt drawer lệch khi dời | golden fixture 4 tổ hợp với clock + DB seed cố định (`injectClock`), diff = fail (H4, R2-H1) |
| **Rev 6: 2 đường dựng request trong A–C** | drawer qua `buildTurn`, game qua `prepareGameChatTurn`; sửa bug ở một đường có thể bỏ sót đường kia | Chấp nhận trong A–C; D xoá `prepareGameChatTurn` cùng commit. Test chéo: `aiOfficeGameChat.test.ts` vẫn xanh liên tục, D đổi sang adapter rồi mới xoá đường cũ |
| **Rev 6: port game ở D là commit lớn** | D gộp schema+backup+DLP+persist+port ⇒ diff lớn | Bù bằng thứ tự nội bộ commit (a→d, §5.2) + DLP gate đã thiết kế xong ở Rev 5; chia commit con trong D được phép nếu mỗi commit con tự xanh |
| Prelude chạy ngoài slot ⇒ race Task 1 tái phát | mọi DB read/mutate trong `prepare(slot)` + checkpoint mỗi bước; test `turnAdapter.prelude` (R2-B1) |
| "Một cửa ghi" thành an toàn giả | `WRITE_ALLOWLIST` tường minh **14 entry** = 9 writer (2 gated + 5 team `task-3` + 2 metadata-only) + 4 delete + 1 restore; writer thứ 10 ⇒ fail (R2-H2, R3-M1, R4-LOW-1) |
| `extraToolHandlers` che tool thật trùng tên | allowlist tên hằng `GAME_EXTRA_TOOL_HANDLERS`; name lạ ⇒ `EXTRA_TOOL_NOT_ALLOWLISTED` (L2) |
| `extraToolHandlers` bỏ quên ⇒ office_roster dispatch sai | handler chạy trước `dispatchAiToolCall`; test roster (M1) |
| Schema version pin cũ | **không** sửa 2 test stale (ngoài phạm vi); thêm `schemaV33Migration.test.ts` pin literal 33; ghi nhận pre-existing (L1) |
| Test pin version backup bị quên | `validateBackup.test.ts:153,202` trong verify Task D (R2-MEDIUM-2) |
| Source-assert `clearGameTeamTranscript` fail | `aiOfficeGameFlowV3.test.ts:95` cập nhật cùng Task D (R2-MEDIUM-3) |

## 9. Definition of Done

- **Cuối wave (sau D)**: drawer + game dựng ordinary request qua **một** `buildTurn`; golden drawer 4 tổ hợp (Task A) + golden game 2 tổ hợp (Task D) khớp 100%; nhánh clarify/grounded/slash **ở shell** (bảng §1).
- **Sau D**: tool payload game = drawer (khác `extraTools` + intent pruning); MCP/Graphiti có khi config bật; `contextWindowTokens` truyền cho game. **Sau A–C**: `toolPayload.ts` là hàm thuần, game chưa gọi.
- Compaction do adapter gọi; thread rỗng no-op; tin hiện tại không bao giờ nằm trong history.
- Game transcript persist `scopeType:'game'`, reload còn, backup round-trip, `clearGameChatThread` chỉ xoá game, `deleteTeam` cascade game.
- **DLP một cửa (drawer + game)**: mọi writer `chatMessages` do hai shell sinh ra ở `chatRepo`; `saveMessage` mask `content` + `generatedFiles[].content` mọi role; `updateChatMessageGrounding` mask `grounding`; key-enumeration test. Team transcript = allowlist tường minh `task-3`, có comment TODO.
- **Prelude trong slot**: mọi DB read/mutate ở `prepare(slot)`; test turn1-treo/turn2-chờ; Stop huỷ **P3 compaction** qua `input.signal`; P6 discovery **không** huỷ được (trần ghi rõ, backlog).
- **Game context theo conversation key**: `gameTurnContexts: Map`; `office_roster` mỗi lượt đọc context của key mình; test 2 team song song.
- **Không row mồ côi**: `saveMessage` assert thread tồn tại cùng transaction; test xoá team khi turn chạy.
- **Golden prompt**: 4 tổ hợp với clock + DB seed cố định khớp 100%.
- Backup v16; app mới accept ≤16; app cũ reject sạch với message version; `ImportPreviewModal` copy rõ.
- `search_chat_history`/`read_chat_turn` chạy cho game thread; cross-thread refuse.
- **Grep invariant (chạy tay trước khi báo xong):**
  - `grep -rn "GAME_CHAT_KEY" src tests` → rỗng (sau D; trước D chỉ đảm bảo drawer không tham chiếu)
  - `grep -rn "prepareGameChatTurn" src` → rỗng (sau D — port xong)
  - `grep -rn --exclude-dir=__tests__ --exclude='*.test.ts' --exclude='*.test.tsx' "db\.chatMessages\.\(add\|put\|update\|bulkAdd\|bulkPut\)" src` → mỗi kết quả khớp **đúng một** entry `WRITE_ALLOWLIST`: 2 gated + 5 team (`task-3`) + 2 metadata-only = **9 writer** (allowlist 14 entry = 9 + 4 delete + 1 restore). Loại `__tests__` theo R3-MEDIUM-5 (`aiOfficeGameFlowClear.test.ts:28,29` là fixture).
  - `grep -rn "// ponytail: Task 3" src/db/repositories/teamTranscriptRepo.ts` → **5** (TODO dọn khi Task 3)
  - `grep -n "clearGameTeamTranscript" src/components/ai/AIOfficeGame.tsx` → rỗng (**chỉ caller**; helper `aiOfficeGameFlow.ts:74` được giữ nguyên cho `aiOfficeGameFlowClear.test.ts` — R3-MEDIUM-3)
  - `grep -rn "saveMessage(" src/components/ai src/services/ai` → chỉ `deps.saveMessage`/`chatRepo`
- `npx tsc --noEmit`, scoped eslint, scoped vitest từng task xanh. **Pre-existing ngoài phạm vi, không sửa, không tính là fail của Task 2**: `schemaV27Migration.test.ts:76` (pin 30), `schemaV31Migration.test.ts:27` (pin 31) — đã fail ở HEAD vì `LATEST_SCHEMA_VERSION = 32`; đề xuất quick dọn riêng. Không push. Commit atomic A–E.

## 10. Đối chiếu review

### Vòng 3 — Rev 4 (1 HIGH / 5 MEDIUM / 3 LOW)

| Finding | Cách đóng | Nơi |
|---|---|---|
| **R3-HIGH-1** holder đơn × per-thread key ⇒ 2 team đè roster | `gameTurnContexts: Map<ConversationKey, GameTurnContext>`; deps closure giữ key; `office_roster` đọc `readGameTurnContext(key)`; test 2 team song song + clear một key không ảnh hưởng key khác | §2, §11 |
| **R3-MEDIUM-1** allowlist thiếu `buildRuntimeDeps:1944` | thêm entry `metadataOnly` + `task:'task-3'`; đếm đúng **9** writer | §5.1 |
| **R3-MEDIUM-2** Stop không huỷ fetch nặng ở game | ~~`TurnSlot.signal`~~ — **Rev 5 thay bằng**: chỉ P3 compaction nhận `input.signal`; P6 discovery không huỷ được (trần ghi §1, backlog §12) | §1, §9 |
| **R3-MEDIUM-3** DoD grep tự mâu thuẫn | grep chỉ `src/components/ai/AIOfficeGame.tsx`; helper giữ cho `aiOfficeGameFlowClear.test.ts` | §9 |
| **R3-MEDIUM-4** deleteTeam ⇒ row mồ côi | `saveMessage` assert thread tồn tại **trong cùng transaction** ⇒ `ThreadMissingError`; P7 re-check; không cần gate deleteTeam | §1, §5.3 |
| **R3-MEDIUM-5** grep DoD quét `__tests__` | `--exclude-dir=__tests__ --exclude='*.test.ts*'`; đếm 9 | §9 |
| **R3-LOW-1** game prompt không golden | thêm `gamePrompt.golden.ts` 2 tổ hợp (broadcast, directed) + clock cố định | §2 |
| **R3-LOW-2** P1 không assert scope | `THREAD_SCOPE_MISMATCH` khi `scopeType`/`scopeKey` lệch shell | §1 |
| **R3-LOW-3** import còn sót | Task D xoá cả `AIOfficeGame.tsx:34` import và `:980` call | §5.3 |

**Tự kiểm Rev 4:**

| Cơ chế | Race/rủi ro mới | Kết luận |
|---|---|---|
| `gameTurnContexts: Map` | Map phình khi đổi team nhiều lần | `clearGameTurnContext(key)` gọi ở: `clearGameChatThread`, `deleteTeam` cascade, entry retire (`abortAll`), unmount không xoá (background sống). Bounded bởi số team người dùng có (vài chục) — ghi `ponytail:` ngưỡng nếu cần |
| `gameTurnContexts: Map` | Hai lượt cùng key (Task 1 pump serialize) ghi đè | Cùng key ⇒ serialize ⇒ lượt sau `prepare` ghi sau lượt trước settle ⇒ đúng (giữ hành vi Task 1) |
| ~~`TurnSlot.signal`~~ (Rev 5 bỏ) | `AbortSignal.any` không có ở target cũ | Không còn: chỉ dùng `input.signal` của host ⇒ không cần `AbortSignal.any` |
| ~~`TurnSlot.signal`~~ (Rev 5 bỏ) | Registry abort sau khi pump finally đã nhả → signal abort muộn | Không còn: P3 nghe `input.signal`; abort muộn vẫn vô hại (pending đã settle) |
| `saveMessage` thread assert | Nhiều writer team ghi qua `teamTranscriptRepo` (không đi qua `saveMessage`) ⇒ vẫn có thể orphan | Đúng và đã ghi: team là `task-3`; invariant này chỉ phủ drawer+game |
| `saveMessage` thread assert | Compaction boundary ghi khi thread vừa bị xoá | Ném `ThreadMissingError` ⇒ `compactThreadContext` catch best-effort (đã bọc try) ⇒ turn vẫn chạy, không crash |
| `deleteTeam` không gate | Xoá team giữa lượt ⇒ lượt error | Chấp nhận: dữ liệu không hỏng (đúng hơn band-aid disable nút xoá team) |
| Golden game | Prompt game có `rosterSnapshot` JSON — thứ tự field phụ thuộc input | Fixture dựng roster theo thứ tự cố định; assert chuỗi đã render |
| P1 scope assert | Drawer remote scope dùng `scopeType:'remote'` — hostContext.scope.type phải khớp | Test 4 tổ hợp drawer + 1 mismatch |

### Vòng 4 — Rev 5 (1 HIGH / 2 MEDIUM / 4 LOW)

| Finding | Cách đóng | Nơi |
|---|---|---|
| **R4-HIGH-1** assert scope P1 mâu thuẫn per-tab thread | P1 assert **đúng dạng**: drawer `scopeType === hostContext.scope.type && (scopeKey === input.scopeKey \|\| scopeKey.startsWith(input.scopeKey + ':chat:'))`; game `=== 'game'` + `=== 'game:'+teamId`. Lý do ghi rõ: `chatTabRepo.ts:51` sinh `'<scopeKey>:chat:<uuid>'`, `buildScopeKey` sinh `'cr:<id>'`; **cấm** implement literal bằng-nhau (sẽ chặn mọi lượt drawer). Test 4 tổ hợp drawer pass + 1 mismatch game fail | §1 P1, §2 guard test |
| **R4-MEDIUM-2a** `TurnSlot.signal` lan sang Task 1 + `mcpClient` không nhận signal | **Bỏ `TurnSlot.signal`** — không sửa `conversationRuntimeRegistry.ts` (Task 1 đã land) ⇒ Task A Files không đổi. Chỉ **P3 compaction** nhận `input.signal`. **P6 discovery không huỷ được** — `mcpClient.ts:438-548` không có tham số signal, web fallback tự bound 10s ⇒ ghi trần §1 + backlog `mcpClient` nhận signal. Test chỉ assert P3 abort | §1, §9, §12 |
| **R4-MEDIUM-2b** render path grounded bị xếp nhầm là dead | Sửa §1 nhánh + §12 backlog: **dead** = `executeGroundedTurn`, `setGroundedTurnTestHooks.*`, `routedScopeByTab`/`ScopeChipsBar`, `clarifyByTab`/`IntentRoutingPrompt` nhánh drawer. **KEEP** = `GroundedAnswerCard`/`EvidenceOnlyCard`/`SeedEntityCard` (`ChatMessageBubble.tsx:824,839`), `handleEvidenceOnlySynthesize`, `synthesizeFromStoredEvidence`, `updateChatMessageGrounding`. Khớp (c) coordinator | §1, §12 |
| **R4-LOW-1** đếm allowlist lẫn | Chốt **một** con số toàn DESIGN: **9 writer** (2 gated + 5 team + 2 metadata-only) + 4 delete/clear + 1 restore ⇒ **14 entry**; "writer thứ 10" là ngưỡng fail. Sửa §0.3, §5.1, §9, §11 | §0.3, §5.1 |
| **R4-LOW-2** mô tả test `getThreadByScope` | `turnAdapter.guard.test.ts`: `db.chatThreads.get(threadId)` trả `undefined` ⇒ `THREAD_MISSING` + case `THREAD_SCOPE_MISMATCH` | §2 |
| **R4-LOW-3** `restoreBackup` bulkAdd nhãn sai | Đổi entry thành `restore: true, gated: false` + ghi chú: restore là **trusted path** (payload qua `validateBackup`), không gate lại; structure test phải quét cả helper indirection `add(targetDb.chatMessages, …)`. Restore KHÔNG tính vào 9 writer | §5.1 |
| **R4-LOW-4** `saveMessage` assert chạm 68 chỗ test | Spot-check 4 suite đều seed thread trước ⇒ OK; ghi danh sách suite scoped cần chạy khi implement. Không chặn design | §5.3 |

**Tự kiểm Rev 5 — 3 dòng sửa sinh race/lỗ mới nào?**

| Cơ chế | Rủi ro mới | Kết luận |
|---|---|---|
| P1 scope assert dạng `startsWith(scopeKey + ':chat:')` | Thread per-tab của scope khác nhưng prefix trùng (vd `cr:abc` vs `cr:abc:chat:x` của scope `cr:abc`) — prefix là `scopeKey + ':chat:'` ⇒ không nhầm `cr:ab` với `cr:abc` (có dấu `:chat:` sau) | Đúng; test `cr:ab` vs `cr:abc` |
| P1 scope assert dạng `startsWith(scopeKey + ':chat:')` | Legacy thread `scopeKey` đúng `buildScopeKey` (không `:chat:`) | Nhánh `=== input.scopeKey` phủ; test cả hai dạng |
| Bỏ `TurnSlot.signal`, chỉ P3 nhận `input.signal` | Game không có host controller ⇒ P3 compaction game không huỷ được | Game compaction chạy sau Task D (có thread); hiện tại game không gọi P3 compaction thật. Nếu Task D bật compaction cho game ⇒ truyền `input.signal` từ `registry.abort` qua một `AbortController` do **shell** giữ (Task D), không sửa Task 1 — ghi §12 backlog nếu cần |
| Bỏ `TurnSlot.signal` | Stop giữa P6 chờ tới 10s | Chấp nhận + ghi trần; UI đã ở phase `preparing`, Stop vẫn thắng ở P7 (turn không chạy) |

### Vòng 2 — Rev 3 (1 BLOCKER / 2 HIGH / 3 MEDIUM / 3 LOW)

| Finding | Cách đóng | Nơi |
|---|---|---|
| **R2-B1** prelude ngoài slot ⇒ tái race | Toàn bộ P1–P7 trong `prepare(slot)` + `slot.isCancelled()` mỗi bước; `buildTurn` chỉ validate đồng bộ; test turn1-treo/turn2-chờ | §0.7, §1, §2 |
| **R2-H1** golden bất khả thi (clock/DB fragments) | Mọi fragment động resolve ở shell; `clock` inject; golden dùng clock `2026-01-15` + DB seed cố định; script capture chạy trước refactor | §1, §2 |
| **R2-H2** "một cửa" là an toàn giả | Scope chốt drawer+game; `WRITE_ALLOWLIST` tường minh — 14 entry = 9 writer + 4 delete + 1 restore; entry team `task:'task-3'` + comment TODO; writer lạ ⇒ fail | §0.3, §5.1, §9 |
| **R2-MEDIUM-1** `getThreadById` không tồn tại | Đổi sang `db.chatThreads.get(threadId)` — **không** `getThreadByScope`, vì drawer per-tab thread có scopeKey `cr:<id>:chat:<uuid>` không khớp `buildScopeKey` (tự kiểm phát hiện) | §1 P1, §11 |
| **R2-MEDIUM-2** `validateBackup.test.ts` fail | Thêm `:153,202` pin 15→16 vào Task D + verify list | §5.4 |
| **R2-MEDIUM-3** `aiOfficeGameFlowV3.test.ts:95` fail | Assert `clearGameChatThread` + assert âm `clearGameTeamTranscript`; file vào verify Task D | §5.3 |
| **L1** pin tautology | `schemaV33Migration.test.ts` pin literal 33; 2 test stale tách task dọn riêng, không deliverable | §5.5, §9 |
| **L2** handler che tool thật | `GAME_EXTRA_TOOL_HANDLERS` allowlist tên; name lạ ⇒ `EXTRA_TOOL_NOT_ALLOWLISTED` | §2, §3 |
| **L3** conn-string mask | Giữ `scheme://` + `@host`, chỉ mask `user:pass`; test 3 ca | §5.1 |

### Vòng 1 — Rev 2

| Finding | Cách đóng | Nơi |
|---|---|---|
| **B1** grounding/generatedFiles bypass | DLP **trong `chatRepo`** (một cửa) phủ `content` + `generatedFiles[].content`; `updateChatMessageGrounding` cho grounded path; key-enumeration test; grep writer | §5.1 |
| **B2** không bump ⇒ app cũ reject cả file | `BACKUP_SCHEMA_VERSION` 15→16; envelope reject trước khi validate bảng; ImportPreview copy; test v16-trên-15 | §5.4 |
| **B3** clear/cascade dùng `entityId` | `clearGameChatThread` lọc `scopeType==='game' && scopeKey==='game:<teamId>'`; `deleteTeam` cascade `game:<id>`; test 2 thread cùng teamId | §5.3 |
| **H1** DLP khác shell, user row không mask | gate ở repo ⇒ bảng role×shell đồng nhất; mask cả user; lý do ghi rõ | §5.1 |
| **H2** regex hẹp | biện pháp chính = không persist tool raw (3 call site verified) + rule conn-string; trần ghi rõ §8; UAT case | §5.1, §8 |
| **H3** compaction vs user row | thứ tự chốt §1; thread phải tồn tại (bước 0); tin hiện tại không vào history; test thread rỗng no-op | §1, §4 |
| **H4** byte-identical khó | golden fixture 4 tổ hợp + `hostContext` discriminated union + bảng nhánh ở shell | §1, §2 |
| **M1** office_roster intercept | `extraToolHandlers` trong adapter; dispatch trước `dispatchAiToolCall`; handler đọc holder lúc chạy | §1, §2 |
| **M2** key khi thread chưa load | `gameKey: ConversationKey \| null`; subscribe no-op; không entry; composer disable | §5.2 |
| **M3** history tool thread-scoped | verified `getTeamTurn`/`buildTeamBm25Docs` thuần threadId; cross-thread test | §6 |
| **M4** clear khi turn chạy | disable khi `phase!=='idle'` + abort + drain trước xoá; test row mồ côi | §5.3 |
| **L1** §7 thiếu path/schema test | `src/services/ai/__tests__/inLoopCompaction.test.ts`; thêm `tests/db/schemaV33Migration.test.ts` (V27/V31 để ngoài — pre-existing, xem §5.5) | §4, §5.5 |
| **L2** `redactRanges` không tồn tại | khai báo là **hàm mới** trong `chatDlp.ts`, reverse-order qua `getMaskedReplacement` | §5.1 |
| **L3** composer disable mơ hồ | `disabled = !thread \|\| !draft.trim()`; không disable khi running | §5.2 |

## 11. Tự kiểm Rev 3 — cơ chế vừa đổi sinh race/lỗ mới nào?

| Cơ chế | Rủi ro mới | Kết luận |
|---|---|---|
| Toàn bộ prelude trong `prepare(slot)` | Compaction/history chạy muộn ⇒ composer spinner lâu hơn | Đúng ý: prelude là "preparing", UI đã có phase đó; không đổi hành vi drawer hiện tại |
| Toàn bộ prelude trong `prepare(slot)` | Queue nhiều lượt ⇒ lượt 2 chờ lâu | Đã là hành vi Task 1 (pump serialize); không mới |
| Toàn bộ prelude trong slot | `buildTurn` trả `deps` trước khi thread tồn tại ⇒ deps materialize với threadId sai | `deps` chỉ là closure (db + ui), không đọc thread; `threadId` nằm trong request dựng ở `prepare` ⇒ an toàn |
| Slot checkpoint sau **mỗi** bước | Stop giữa `db.chatThreads.get` (rất nhanh) bị bỏ qua | Checkpoint ngay sau await; nếu Stop tới sau checkpoint, engine `start` vẫn nhận abort — không turn mồ côi |
| Shell resolve fragment (clock/conventions/graphiti) | Shell quên resolve ⇒ prompt thiếu segment | `DrawerHostContext` required fields (không optional) ⇒ tsc bắt buộc; golden test so khớp |
| Golden với clock cố định | Prompt thật vẫn phụ thuộc `dayjs` ở shell | Shell chấp nhận; adapter không đọc clock ⇒ test deterministic |
| `WRITE_ALLOWLIST` 14 entry (9 writer + 4 delete + 1 restore) | Grep khớp nhầm substring (vd `chatMessages.where` không phải write) | Regex chỉ `add|put|update|bulkAdd|bulkPut`; `where(...).delete()` liệt kê riêng là delete |
| `WRITE_ALLOWLIST` | Site mới thêm ở team sau này lọt | **Writer thứ 10** không có entry ⇒ fail; entry team có comment TODO grep được |
| `updateChatMessageGrounding` mới | Grounded path khác còn gọi `chatMessages.update` trực tiếp | Test cấu trúc phủ `update`; chỉ 2 site coordinator metadata-only được liệt kê |
| Tra cứu thread ở P1 | Drawer per-tab thread có `scopeKey = 'cr:<id>:chat:<uuid>'` (`chatRepo.ts:205-220`), không khớp `buildScopeKey` ⇒ `getThreadByScope` sẽ không thấy | **Tự kiểm phát hiện**: P1 dùng `db.chatThreads.get(threadId)` (row tồn tại), **không** `getThreadByScope`. Game tạo thread qua `createOrGetThread({scopeType:'game'})` và truyền `thread.id` vào adapter. |
| `extraToolHandlers` allowlist | Handler `office_roster` cần định nghĩa tool trong payload; nếu roster rỗng hiện tại code cũ bỏ định nghĩa | Giữ hành vi cũ: chỉ append `gameRosterToolDefinition()` khi `roster.length > 0` (nhánh trong `buildToolPayload`/`gamePrompt`) |
| Bump backup 16 | Backup 15 cũ có `crMilestones` normalization (case `:202`) | Đổi pin sang 16, hành vi normalize giữ nguyên; test cũ vẫn chạy |
| Clear xoá thread game | `chatThreads.delete` khi entry registry còn subscribe key cũ | Entry không tự chết; subscribe mới dùng key mới. Không leak state giữa thread (test reload) |

**Kết luận tự kiểm**: 1 lỗ tìm thấy và đã sửa ngay trong Rev 3 — P1 phải là `db.chatThreads.get(threadId)`, không `getThreadByScope`. Với drawer per-tab thread (`cr:<id>:chat:<uuid>`, `chatRepo.ts:205-220`), `getThreadByScope(scopeKey)` không thấy ⇒ `THREAD_MISSING` sai. `getThreadByScope` không dùng ở adapter; game dùng `createOrGetThread({scopeType:'game'})` (đã trả row).

## 12. Câu hỏi mở (không chặn)

1. Seen/cursor cho game: Task 3/Phase 3.
2. Copy clear: "Xoá trò chuyện game (không xoá lịch sử nhóm)".
3. Không backfill transcript game cũ (state-only, mất khi reload — chấp nhận).
4. Transcript hiển thị cũng masked (vì gate trước khi ghi) — xác nhận nếu sếp muốn giữ raw trên UI; mặc định masked.
5. **Backlog riêng (không thuộc Task 1/2)** — quick "dọn dead grounded surface", **chỉ** các mục thực sự dead: `executeGroundedTurn` (`groundedTurnDeps.ts:122`, 0 caller), `setGroundedTurnTestHooks.{runGroundedTurn,executeGroundedTurn}`, `routedScopeByTab` + block `ScopeChipsBar` trong drawer, nhánh `clarifyByTab`/`IntentRoutingPrompt` trong drawer. **KEEP — không đưa vào backlog dọn**: `GroundedAnswerCard`/`EvidenceOnlyCard`/`SeedEntityCard` render path (`ChatMessageBubble.tsx:824,839` — row legacy có `grounding` vẫn render), `handleEvidenceOnlySynthesize` + `synthesizeFromStoredEvidence` + `updateChatMessageGrounding` (đường synthesize đang sống). Coordinator ghi `.workspace/coordinator/backlog.md`. **Không xoá đêm nay.**
6. **Backlog nhỏ**: `mcpClient.ts` nhận `signal` truyền xuống `fetch` để Stop huỷ được tools discovery (R4-MEDIUM-2a — trần hiện tại: discovery tự settle ≤10s).
6b. **Rev 6 chốt**: hướng **A** — game port sang adapter ở Task D, không phải A. Nếu sau này muốn một adapter từ đầu, phải kéo schema/backup/DLP lên trước A (đã cân nhắc và loại: commit A to, dễ sơ suất DLP trước khi bật persist).
7. **Backlog nhỏ**: 2 test schema stale (`schemaV27Migration.test.ts:76`, `schemaV31Migration.test.ts:27`).
