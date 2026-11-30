# DESIGN-REVIEW-TASK2 — Phase 2 Task 2 (adapter / tool parity / compaction / persistence)

Reviewer: solution-architect-reviewer · Ngày 2026-11-30 · Branch `pre-v1.6-baseline`
Đối tượng: `.planning/quick/261201-t2a-unified-engine-task2-adapter-tool-parity/DESIGN.md` (331 dòng, 5 task A→E)
Phạm vi: rà thiết kế, KHÔNG sửa DESIGN/code.
Ghi chú: **Task 1 CHƯA accepted** (đang dọn test) — review này không giả định Task 1 final; chỗ nào dựa vào Task 1 sẽ nêu rõ.

## Kết luận nhanh

- Hướng tổng: đúng (gom "dựng request" về adapter, tool parity theo config, compaction engine-owned, thread thật cho game, DLP tại `saveMessage`).
- **3 BLOCKER**, **4 HIGH**, **4 MEDIUM**, **3 LOW**. Fix BLOCKER/HIGH trước implement.

---

## BLOCKER

### BLOCKER-1 — DLP bypass qua `grounding` (TEXT/claims) và `generatedFiles.content`; gate `saveMessage.content` không đủ

- **Vị trí**: DESIGN §5.2 (203-215), code `saveMessage` (`chatRepo.ts:96-131`), `ChatGeneratedFile.content` (`types/models.ts:318`), grounding persist qua `db.chatMessages.update(..., { grounding })` (`AIChatDrawer.tsx:2042`).
- **Vấn đề**: DESIGN chỉ bọc `input.content` trong `saveTranscriptMessage`. Nhưng một row `chatMessages` có **nhiều trường text persist** và tất cả đều vào backup/transcript:
  1. `grounding` — `ChatMessageGrounding` chứa claim text / conclusion (grounded answer). Grounded path ghi trực tiếp bằng `db.chatMessages.update(target.id, { grounding })` — **không** qua `saveTranscriptMessage` (thậm chí không qua `saveMessage`). Nếu Oracle/SSH output chui vào grounded answer, DLP không thấy.
  2. `generatedFiles[].content` — `generate_file`/`generate_pptx` trả nội dung file; có thể chứa nguyên văn tool output (đúng ca DLP quan tâm nhất). `saveMessage` ghi `generatedFiles` nguyên trạng.
  3. `attachments` là path (an toàn); `content` là markdown chính (đã gate).
- **Kịch bản fail**: model gọi `oracle_query` → trả connection dump (canary PAN) → model viết grounded conclusion chứa PAN, hoặc `generate_file` ghi nguyên bảng kết quả → row lưu `grounding.conclusion`/`generatedFiles[0].content` có PAN nguyên bản; `saveTranscriptMessage` chỉ scan `content` ⇒ lọt vào transcript + backup.
- **Đề xuất**: Gate phải phủ **mọi trường text** của row trước `saveMessage`:
  - `scanField` cho `content`, mỗi `grounding` claim/conclusion, và mỗi `generatedFiles[].content` (nếu có);
  - Hoặc cấm tuyệt đối: `generatedFiles[]` với tool-derived content không được persist raw (chỉ filename/marker) — đúng capability 10 ("chỉ marker + summary đã redact");
  - Grounded update path (`AIChatDrawer:2042`) phải đi qua gate hoặc chứng minh grounding không chứa tool raw. Ghi invariant rõ: “**không trường text nào của `chatMessages` được ghi mà không qua DLP**”.

### BLOCKER-2 — `scopeType:'game'` không bump `BACKUP_SCHEMA_VERSION` ⇒ backup mới restore trên app cũ **fail cả file**, không chỉ bỏ row

- **Vị trí**: DESIGN §7 (289), §8 (297), `validateBackup.ts:150-158` (envelope schemaVersion), `backupSchemas.ts:184` (enum), `CURRENT_SCHEMA_VERSION = BACKUP_SCHEMA_VERSION = 15` (`exportBackup.ts:10`, `backupSchemas.ts:938`).
- **Vấn đề**: DESIGN nói "không bump; backup cũ vẫn valid; backup mới với 'game' không restore được ở app cũ — chấp nhận". Nhưng cơ chế thật:
  - App cũ có `BACKUP_SCHEMA_VERSION = 15`, enum `scopeType` **không có** `'game'`. Backup mới vẫn ghi `schemaVersion: 15` (không bump) ⇒ envelope check `candidate.schemaVersion > CURRENT_SCHEMA_VERSION` **pass** (15 > 15 false).
  - `validateTable('chatThreads', BackupChatThreadRecordSchema, …)` → `z.enum` reject row `'game'` ⇒ **đẩy vào `errors[]`**. `validateBackupPayload` cuối hàm `if (errors.length > 0) return { valid:false }` ⇒ **toàn bộ backup bị từ chối**, user mất khả năng restore mọi thứ (không chỉ row game).
  - Đây là đánh đổi chấp nhận được **chỉ khi** ghi rõ: app cũ không restore được backup mới (không mất dữ liệu cũ, nhưng không restore được). Nhưng DESIGN mô tả như "chỉ row bị bỏ" — **sai**. Ngoài ra không bump version khiến app cũ **không thể phân biệt** "backup mới có game" để báo lỗi rõ ràng — nó báo lỗi schema chung chung.
- **Kịch bản**: user chạy app mới, backup có thread game; mở app cũ (hoặc downgrade), import ⇒ `valid:false`, mất toàn bộ import kèm thông báo lỗi row, dễ hiểu nhầm dữ liệu hỏng.
- **Đề xuất**: Bump `BACKUP_SCHEMA_VERSION` (15→16) + schemaVersion literal. Backup cũ (15) vẫn restore (≤ current). Backup mới (16) trên app cũ bị envelope reject **rõ ràng** ("phiên bản không tương thích"). Đây là ngữ nghĩa đúng. Nếu quyết không bump: phải ghi rõ "backup mới KHÔNG restore được trên app cũ, kể cả các bảng khác" + test `validateBackup` với row game trên enum cũ để xác nhận hành vi thực (hiện tại sẽ là fail-toàn-file).

### BLOCKER-3 — Hai nguồn thread game: `scopeKey='game:<teamId>'` vs validator/tool/clear dùng `entityId`; `clearGameTeamTranscript` xoá **mọi** thread có `entityId === teamId` (gồm cả thread team thật + thread game)

- **Vị trí**: DESIGN §5.1 (189-200), §5.4 (222-223); code `clearGameTeamTranscript` (`aiOfficeGameFlow.ts:70-80` — `where('entityId').equals(teamId)`), `aiTeamRepo.deleteTeam` (`aiTeamRepo.ts:554` — `where('scopeKey').equals('team:'+id)`).
- **Vấn đề**:
  1. `clearGameTeamTranscript` hiện xoá theo **`entityId === teamId`** — sẽ khớp **cả** thread `team:<id>` (team thật) **và** thread mới `game:<id>` (vì cả hai `entityId = teamId`). DESIGN §5.4 nói "chỉ xoá thread game" nhưng code helper hiện **xoá cả hai** theo `entityId`. Nếu Task D chỉ đổi call site mà không đổi helper ⇒ vẫn xoá team thật (LOW-11 không đóng được).
  2. `deleteTeam` (`aiTeamRepo:554`) xoá thread theo `scopeKey === 'team:'+id` — **không** xoá thread `game:<id>`. Team bị xoá nhưng thread game còn ⇒ backup restore fail referential (validator nhánh game sẽ đòi `entityId ∈ aiTeams`, row mồ côi). Cần cascade thêm `game:<id>`.
  3. Nếu team đổi (`flowContext.teamId` khác), DESIGN §5.1 nói "mỗi team một thread". Nhưng `clearTranscript`/`clearGameTeamTranscript` gọi với `teamId` hiện tại — user đổi team A→B→A, clear ở B có thể xoá nhầm? Không nếu helper dùng `scopeKey='game:'+currentTeamId`. Nhưng helper hiện dùng `entityId`, phải sửa helper thành lọc `scopeKey` **và** `scopeType==='game'`.
- **Kịch bản fail**: user bấm "Clear" trong game modal → `clearGameTeamTranscript(db, teamId)` → xoá `chatMessages` của **cả** thread team thật lẫn game → mất lịch sử nhóm (đúng điều LOW-11 muốn tránh, và DESIGN lại tuyên bố đã đóng).
- **Đề xuất**: Viết lại `clearGameTeamTranscript` (hoặc hàm mới `clearGameChatThread`) lọc `scopeType === 'game' && scopeKey === 'game:'+teamId`; **không** dùng `entityId` chung cho cả hai scope. `deleteTeam` cascade thêm `scopeKey === 'game:'+id`. Test: hai thread cùng `entityId` (team + game), clear game ⇒ chỉ thread game mất, team còn.

---

## HIGH

### HIGH-1 — `persistUserMessage:true` cho game: user row đi qua `saveMessage` (engine) nhưng **không** qua `saveTranscriptMessage` ⇒ user gõ secret không mask; drawer thì eager-shell-save cũng không mask. Hai shell khác nhau, invariant mơ hồ

- **Vị trí**: DESIGN §5.2 (215, 301), code: user row engine ghi `deps.saveMessage({role:'user'...})` (`chatTurnRuntime.ts:391-395`), drawer eager-save (`AIChatDrawer.tsx:1663...`), DESIGN nói "engine persist game, shell không eager-save".
- **Vấn đề**: DESIGN đặt `saveTranscriptMessage` thay `deps.saveMessage` cho game. Nhưng **cả user và assistant row** đi qua cùng `deps.saveMessage` (engine ghi user khi `persistUserMessage !== false`, rồi assistant khi xong). Vậy nếu game đặt `deps.saveMessage = saveTranscriptMessage`:
  - user row **có bị mask** (khác drawer). Drawer user row eager-shell-save đi thẳng `saveMessage` → **không** mask.
  - ⇒ cùng một câu user gõ, drawer lưu raw, game lưu masked ⇒ không nhất quán; DLP thực chất phụ thuộc shell.
  - DESIGN không nói rõ user row có mask không; §5.2 chỉ nói "nếu model dán raw secret vào câu trả lời".
- **Đề xuất**: Chốt invariant: DLP gate áp cho **mọi role** (user + assistant + system boundary) ở mọi shell. Drawer eager-save cũng phải qua `saveTranscriptMessage` (không chỉ game). Nếu cố ý không mask user row (vì user tự gõ, threat model khác): ghi rõ + áp dụng nhất quán cả hai shell. Không để "game mask, drawer không".

### HIGH-2 — DLP `getMaskedReplacement` (category PAN/CREDENTIAL/PIN/CVV/HSM/PII) **không** phủ "canary do model tóm tắt lại" (raw Oracle/SSH không khớp regex secret nhưng vẫn là dữ liệu nhạy cảm: schema dump, dữ liệu khách hàng dạng bảng, connection string không có keyword)

- **Vị trí**: DESIGN §5.2 (213 "nếu model dán raw secret vào câu trả lời ⇒ gate này che"), `dlpScanner.ts` patterns (113-125), `getMaskedReplacement` (`dlpMasker.ts:84-109`).
- **Vấn đề**: DLP scanner là regex **category-specific** (PAN 13-19 số + Luhn, credential keywords, PIN keyword, PII email/CCCD/phone…). Tool output Oracle/SSH hay gặp:
  - connection string không có keyword `password=`: `oracle://user:pw@host` (password inline **không** khớp `PASSWORD_FIELD_REGEX` vì format `user:pw@`); 
  - kết quả query: danh sách tên khách, số dư, mã giao dịch — **không** phải PAN/PII regex ⇒ không mask;
  - SSH đọc file config: base64/blob, token hex 32 ký tự **không** có keyword ⇒ không khớp CREDENTIAL.
  ⇒ Khẳng định của DESIGN "model dán raw ⇒ gate che" là **sai cho nhiều dạng tool-output thực tế**. Gate này chỉ bắt được tập con hẹp.
- **Kịch bản**: `oracle_query` trả `ACCOUNT_NO | BALANCE | NAME` (không phải PAN Luhn) → model tóm tắt vào câu trả lời → save raw ⇒ transcript + backup chứa dữ liệu khách thật.
- **Đề xuất**: Ghi rõ giới hạn: DLP regex chỉ là **lớp phụ**. Biện pháp chính phải ở **chia tách kênh**: tool output raw không bao giờ trả về cho model ở dạng persistable — hoặc engine strip tool-result khỏi `content` trước save (marker + summary), hoặc coi "assistant content có thể chứa tool-derived data" là chấp nhận được (ghi §8). Không được tuyên bố DLP=gate đã che hết.

### HIGH-3 — Compaction adapter gọi `compactThreadContext` **trước** khi user row/turn tồn tại ⇒ race với turn đầu của thread game mới tạo; `saveMessage` boundary ghi trước user row có thể làm history/messages lệch

- **Vị trí**: DESIGN §1 (55 bước 2, "bỏ qua nếu chưa có thread UUID"), §4 (154 "game tham gia khi Task D cho thread thật"), code `compactThreadContext` (`contextCompaction.ts:123-128` đọc `getMessagesByThreadId`), `createOrGetThread` (`chatRepo.ts:56-86`).
- **Vấn đề**: DESIGN đặt compaction ở bước 2 (trước history read ở bước 3), giống drawer. Nhưng với game Task D: thread tạo bằng `createOrGetThread` **trong** handler mở modal. Nếu compaction chạy trước khi thread tồn tại (lần đầu game) → `getMessagesByThreadId` trên thread rỗng (nếu thread đã tạo) hoặc fail nếu chưa tạo. Hơn nữa compaction ghi boundary bằng `saveMessage` (contextCompaction.ts:180) — nếu chạy **trước** user row của turn đầu, boundary đứng trước tin user ⇒ sort `createdAt` OK nhưng nếu đặt compaction ở `prepare()` (trong slot) còn user row eager (ngoài slot) ở drawer → thứ tự row thực tế phụ thuộc timing. Game chọn engine persist (`persistUserMessage:true`) ⇒ user row ghi **sau** compaction boundary ⇒ history read sau boundary bỏ sót tin user vừa gửi? Không — `buildTurn` bước 3 đọc history **trước** khi user row ghi (engine ghi user ở `runtime.start` sau `prepare`). Nhưng compaction chạy ở `buildTurn` (trước `submit`) còn engine ghi user trong `start` ⇒ boundary trước user ⇒ **nếu** compaction xoá/prune tin user cũ sát boundary thì thứ tự có thể sai.
- **Đề xuất**: Nêu rõ thứ tự: compaction đọc messages **đã persist** (trừ tin hiện tại chưa ghi) → prune cũ → boundary. Với game (engine persist), tin user hiện tại chưa ở DB khi compaction chạy ⇒ phải bảo đảm history lấy từ DB **sau** boundary + append tin hiện tại từ request (không đọc lại DB). Tương tự drawer hiện tại. Thêm test: turn đầu thread mới (0 messages) ⇒ compaction no-op, không throw; turn 2 với lịch sử dài ⇒ boundary đúng vị trí, tin hiện tại không bị prune.

### HIGH-4 — Adapter "drawer byte-identical": prompt drawer phụ thuộc nhiều bước stateful đọc `tabRuntimes`/`clarifyByTab`/`grounded` **trước** prelude; `buildTurn` thuần dữ liệu không tái tạo được toàn bộ

- **Vị trí**: DESIGN §1 (51-61 bước), §2 (72-82), code `AIChatDrawer.tsx:1498-1960`: clarify continuation (1498-1516), slash alias (1517-1532), referenced files (1543-1547), scope-based systemInstruction (1700-1815), mention contexts (1740-1800), MCP discovery (1814-1832), graphiti skill (1833-…), grounded routing branch.
- **Vấn đề**: "Byte-identical" khó vì prompt drawer được lắp từ: `clarifyByTab` (React state), `tabRuntimes.references`, `effectiveScope`, `mentioned` entities, `isStandaloneChat`, grounded path (có thể **return sớm** không qua `runtime.start` — grounded/chat phân nhánh). `buildTurn(TurnAdapterInput)` với `hostContext: Record<string, unknown>` không đủ định nghĩa các nhánh này một cách type-safe; dễ khiến implementer dựng prompt khác dù "dời code". Ngoài ra grounded path và clarify path có thể bypass `buildTurn` hoàn toàn (chúng return trước `registry.submit`) — DESIGN không nói adapter xử lý các nhánh này hay chúng ở lại shell.
- **Đề xuất**: 
  - Xác định rõ **nhánh nào** ở lại shell (clarify/grounded/evidence-only) và nhánh nào qua adapter. Ghi rõ adapter chỉ phục vụ "ordinary turn".
  - Thay "byte-identical" bằng **golden test**: capture `systemMessages[0].content` hiện tại cho một scope cố định trước refactor, assert sau refactor khớp 100%. Không dựa mô tả.
  - Type `hostContext` nên là union theo shell (discriminated) thay `Record<string, unknown>` để tránh dựng sai field.

---

## MEDIUM

### MEDIUM-1 — `office_roster` intercept: adapter trả `deps` nhưng intercept nằm trong `runLoop` của game; nếu adapter tự dựng `runLoop` (drawer loop) sẽ mất intercept

- **Vị trí**: DESIGN §1 (46 `deps` một nguồn), §2 (81 "createGameTurnDeps bị xoá, thay bằng deps của adapter"), code `createGameTurnDeps.runLoop` (`aiOfficeGameChat.ts:167-178`).
- **Vấn đề**: `office_roster` được trả lời **trong `runLoop`** bằng closure đọc `gameTurnHolder` (`aiOfficeGameChat.ts:170-176`). Nếu adapter gom `deps.runLoop` về một hàm dùng chung (drawer loop) và chỉ game "đăng ký extra tool", intercept phải chuyển vào `executeToolFn`/dispatch, không phải `runLoop`. DESIGN không mô tả cơ chế giữ intercept ⇒ rủi ro `office_roster` gọi `dispatchAiToolCall` (không tồn tại) → tool fail.
- **Đề xuất**: Nêu rõ adapter nhận `extraToolHandlers?: Record<name, (args)=>string>` để `buildToolPayload` thêm định nghĩa + loop dispatch handler trước `dispatchAiToolCall`. Hoặc game giữ `runLoop` riêng (adapter cho phép override `runLoop`). Test: adapter game path vẫn trả roster từ holder.

### MEDIUM-2 — `gameChatKey(threadId)` thay hằng: reload/re-mount khi thread chưa load xong ⇒ key tạm/none, subscribeView trước khi có thread ⇒ entry rỗng tạo nhầm hoặc abort sai

- **Vị trí**: DESIGN §5.1 (194-200), code `GAME_CHAT_KEY` dùng 8 chỗ (`AIOfficeGame.tsx:364,367,1029,2713,2717,2787` + `aiOfficeGameChat.ts:96`).
- **Vấn đề**: `gameChatKey(thread.id)` cần `thread.id` có sau async `createOrGetThread`. Trong lúc chờ, component render với thread `undefined` ⇒ `gameKey` undefined. `subscribeView(undefined)`/`useSyncExternalStore` sẽ phải xử lý key tạm. Nếu key tạm cố định (vd `'pending'`), turn chạy trên key tạm rồi thread có ⇒ key thật khác ⇒ state mất. DESIGN không mô tả lifecycle "thread loading" và composer disable khi chưa có thread (§9b) nhưng không nói key/subscribe xử lý sao trong khoảng đó.
- **Đề xuất**: Mô tả rõ: `gameKey = thread ? gameChatKey(thread.id) : null`; subscribe/abort/submit chỉ khi `gameKey` có; composer disable khi `!thread`; không tạo entry rỗng. Test: mount chưa có thread ⇒ không subscribe/no entry; thread load ⇒ subscribe đúng key; reload giữa turn ⇒ turn vẫn chạy trên key cũ (entry sống theo conversation key = threadId ổn định).

### MEDIUM-3 — `search_chat_history`/`read_chat_turn` dùng `buildTeamBm25Docs(threadId)` — thread game `scopeType:'game'` có được index không? `read_chat_turn` chặn cross-thread thế nào?

- **Vị trí**: DESIGN §6 (E2, 252), code `chatHistoryTools.ts:87,99`, `buildTeamBm25Docs`.
- **Vấn đề**: `executeChatHistoryTool` nhận `threadId` từ `dispatchAiToolCall` (`aiOrchestratorLoop.ts:65` ← `request.threadId` từ `chatTurnRuntime.ts:459`). Với game thread thật, `threadId` truyền đúng. Nhưng `buildTeamBm25Docs(threadId)` — cần kiểm hàm này có lọc theo `threadId` độc lập scopeType hay không (nếu nó giả định team thread). `read_chat_turn` cross-thread reject dựa `getTeamTurn(threadId, turnId)` — phải đảm bảo turnId thuộc thread game được chấp nhận và turn thread khác bị từ chối. DESIGN chỉ nói "test" không nêu cơ chế.
- **Đề xuất**: Xác nhận `buildTeamBm25Docs`/`getTeamTurn` là thread-scoped thuần (không phụ thuộc team membership). Nếu có lọc team ⇒ phải mở cho game. Test âm `read_chat_turn` với turnId của thread khác ⇒ refuse.

### MEDIUM-4 — `clearTranscript` khi turn đang chạy (registry còn active) ⇒ xoá `chatMessages` thread đang được engine ghi (assistant row `save` sau đó) ⇒ row hồi sinh / thread row mất gây lỗi `chatThreads.update`

- **Vị trí**: DESIGN §5.4 (222), `clearGameTeamTranscript` (`aiOfficeGameFlow.ts:74-79`), `saveMessage` cập nhật `chatThreads.update` (`chatRepo.ts:126-127`).
- **Vấn đề**: Nếu user bấm Clear khi turn đang chạy: thread bị xoá (nếu hàm xoá cả thread) trong khi engine còn `pendingSave` assistant → `saveMessage` ghi `chatMessages.add` + `chatThreads.update(threadId)` trên thread đã xoá ⇒ add row mồ côi (threadId không tồn tại) hoặc update no-op. Ngoài ra registry entry còn active trên key threadId cũ; reload sau đó tạo thread mới (id mới) ⇒ transcript "hồi sinh" mồ côi.
- **Đề xuất**: Clear phải `registry.abort(key,'user-stop')` + `await` settle (hoặc drain) trước khi xoá; hoặc disable Clear khi `viewState.phase !== 'idle'`. Ghi rõ. Test: clear khi running ⇒ không row mồ côi.

---

## LOW

### LOW-1 — §7 verify list thiếu vài file Task 2 chạm
- `tests/db/schemaV31Migration.test.ts` hiện assert `LATEST_SCHEMA_VERSION === 31` nhưng code đã 32 ⇒ nếu thêm `version(33)` sẽ chạm test schema. Kiểm `tests/db/schema*` vào §7 Task D.
- `tests/ai/inLoopCompaction.test.ts` thật ra ở `src/services/ai/__tests__/inLoopCompaction.test.ts`; DESIGN §4.2 ghi `tests/ai/inLoopCompaction.test.ts` ⇒ path sai, gate bỏ qua.

### LOW-2 — `redactRanges` không tồn tại ở HEAD; DESIGN §5.2 dùng nó như hàm có sẵn
- `grep redactRanges src` rỗng. `scanField` trả findings có offset; cần hàm mask tự viết (reverse-order replace, giống `dlpScanner.ts:344-368`). DESIGN phải nêu "thêm `redactRanges` mới" hoặc dùng helper sẵn có.

### LOW-3 — Game composer: "chưa chọn team ⇒ disable" (9b) + "send button không disable theo running" (Task 1) — hai điều kiện disable khác nguồn; ghi rõ để không disable nhầm khi đang chạy

- **Vị trí**: §5.1 (192), §D2 Task 1 (send disable chỉ khi draft rỗng).
- **Vấn đề**: Thêm điều kiện "chưa có team/thread ⇒ disable composer" dễ implement sai thành "disable khi !thread || !draft". Cần tách: composer `disabled = !thread` (khi chưa có team) HOẶC `!draft.trim()`; KHÔNG disable khi running (queue). Ghi rõ.

---

## Đối chiếu 8 mục rà

1. **DLP**: ✗ BLOCKER-1 (grounding/generatedFiles bypass), HIGH-1 (user row khác shell), HIGH-2 (regex hẹp cho tool output). `getMaskedReplacement` không đủ cho toàn bộ output Oracle/SSH; canary model-tóm-tắt không khớp regex.
2. **Backup**: ✗ BLOCKER-2 (không bump ⇒ fail toàn file trên app cũ); BLOCKER-3 (cascade/clear dùng `entityId` chung nhầm team).
3. **Compaction**: ✗ HIGH-3 (race thread mới/tin user chưa ghi). `compactThreadContext` cần thread row — game thread tạo lúc mở modal, chưa rõ timing với turn đầu.
4. **Adapter**: ✗ HIGH-4 (byte-identical khó, hostContext không type-safe, nhánh clarify/grounded); MEDIUM-1 (office_roster intercept trong runLoop bị mất nếu adapter gom loop).
5. **gameChatKey**: MEDIUM-2 (thread-loading key tạm); tham chiếu đúng — nhưng DESIGN ghi `aiOfficeGameChat.ts:92,95,96`, thực tế là `:96` (một chỗ) + `AIOfficeGame.tsx:13,364,367,1029,2713,2717,2787` (7 chỗ). Số liệu call site hơi lệch nhưng grep sau đã yêu cầu rỗng — OK.
6. **Phụ thuộc Task 1**: ✓ xác nhận tồn tại — `acquireSharedRegistry` (`conversationRuntimeRegistry.ts:516`), `useChatTurn.ts:79` dùng `acquireSharedRegistry`, `gameTurnHolder` (`aiOfficeGameChat.ts:120`). Lưu ý Task 1 **chưa accepted** ⇒ nếu Task 1 đổi khi dọn test, Task 2 phải rebase.
7. **DoD/grep invariant**: MEDIUM — §9 có DoD nhưng chưa nêu grep/test cưỡng chế như Task 1: cần `grep -rn "GAME_CHAT_KEY" src tests` rỗng, `grep "saveMessage" game` chỉ `saveTranscriptMessage`, test `validateBackup` với game row, test cascade delete team → game thread.
8. **Rủi ro bỏ sót**: (a) thread game cùng team khi team xoá (BLOCKER-3b); (b) clear khi turn chạy (MEDIUM-4); (c) backup canary cũ trước DLP land — dữ liệu đã persist trước wave này (state-only, chưa persist) nên không có; nhưng nếu Task D bật persist **trước** khi DLP gate đúng ⇒ cửa sổ ghi raw. DESIGN phải nói Task D land DLP **cùng commit** với bật persist, không trước.

## Khuyến nghị

- Sửa BLOCKER-1/2/3 (DLP đa trường, bump schema version hoặc ghi rõ hành vi, sửa helper clear/cascade theo `scopeKey`) trước khi implement.
- HIGH-1/2 (chốt DLP invariant đa role; nêu giới hạn regex) và HIGH-3/4 (thứ tự compaction; golden prompt test + phân nhánh shell) cùng wave.
- MEDIUM-1..4 bắt buộc; LOW khi tiện.
- Biến invariant thành grep/test trong §7/§9: `GAME_CHAT_KEY` rỗng; `saveMessage` game chỉ qua DLP; validateBackup game row; deleteTeam cascade game thread.

---

# ROUND 2 — Rev 2 (re-review)

Reviewer: solution-architect-reviewer · Ngày 2026-11-30
Đối tượng: `DESIGN.md` Rev 2 (373 dòng) + `DESIGN-REVIEW-RESPONSE.md`.
Trace: Rev 2 + code `chatRepo.ts`, `teamTranscriptRepo.ts` (5 writer), `teamRunCoordinator.ts:1451,1944`, `contextCompaction.ts`, `AIChatDrawer.tsx` (prelude 1589-1960, prompt 1895-1910, grounded update 2042), `validateBackup.ts:150-186`, `backupSchemas.ts:938`, `AIChatDrawer` time source, `tests/db/schemaV27/V31`, `tests/services/backup/validateBackup.test.ts:153,202`, `aiOfficeGameFlowV3.test.ts:95`.

## Xác nhận đóng vòng 1 (đúng, có verify độc lập)

| V1 | Đóng thật? | Ghi chú |
|---|---|---|
| B2 (bump 15→16) | ✅ phần lõi | `validateBackup.ts:184-186` return sớm **sau** envelope: backup 16 trên validator 15 → đúng 1 lỗi envelope chứa "16", không validate bảng, không crash. Trace đúng. (thiếu test update — xem R2-MEDIUM-2) |
| B3 (clear/cascade) | ✅ hướng | `clearGameChatThread` lọc `scopeType==='game'&&scopeKey`; `deleteTeam` thêm `game:<id>`. Verify: chỉ `aiOfficeGameFlow.ts:75` lọc `entityId` team; `cascadeRepo:51`/`chatRepo:235` là CR scope (crId) — không đụng team. Không còn helper khác xoá chatMessages theo `entityId` team. |
| H1 (gate repo, mask user) | ✅ | role×shell đồng nhất một hàm. (nhưng §0.3 phạm vi sai — R2-HIGH-2) |
| H2 (không persist tool raw) | ✅ phần cấu trúc | 3 call site engine user(`:392`)/assistant(`:694`)/boundary(`contextCompaction:178`) chỉ nhận user text/model reply/summary. Trần regex ghi rõ. |
| H3 (compaction vs user row) | ✅ logic | `chatTurnRuntime.ts:425-427` engine tự append `request.text`; tin hiện tại không vào history → không prune. |
| M1/M2/M3/M4, L1/L2/L3 | ✅ | extraToolHandlers, gameKey null, history tools thread-scoped, clear-running guard, path, redactRanges new, composer disable — đều đóng. |
| claim "teamRunCoordinator:1451,1944 metadata-only" | ✅ XÁC NHẬN | 1451: `runStatus/stopReason/incomplete`; 1944: `batchId/assignmentId/attemptNo/runStatus/stopReason` — không free-text. Claim đúng. |

## Finding mới

### R2-BLOCKER-1 — `buildTurn` chạy compaction/history **ngoài slot** (theo thứ tự §1) ⇒ tái xuất race Task 1 §A2b (prelude chồng giữa turn đang chạy)

- **Vị trí**: DESIGN §1 (86-98: bước 0–6 rồi "7. prepare(slot)"), code hiện tại `AIChatDrawer.tsx:1589-1610` (compaction + history **bên trong** `prepareTurn` = trong slot).
- **Vấn đề**: §1 liệt kê bước 0 (`getThreadById`) … 6 (`buildSystemMessages`) là thân `buildTurn` (trả `{prepare, deps}`), chỉ bước 7 nằm trong `prepare(slot)`. Nếu đọc đúng nghĩa literal: compaction (bước 2) + history read (bước 3) chạy **trong `buildTurn`, trước `registry.submit`**, tức **ngoài slot**.
  - Hiện tại drawer chạy compaction/history **trong** `prepareTurn` (slot) đúng Task 1 §A2b: "Bỏ guard isRunning() mà build prelude ngay ⇒ hai prelude cùng thread chồng nhau: `compactThreadContext` ghi boundary giữa turn đang chạy".
  - Nếu Task 2 dời 2 bước này ra `buildTurn` (ngoài slot): user gửi tin 2 khi tin 1 đang chạy ⇒ `buildTurn` của tin 2 chạy `compactThreadContext` **gần như đồng thời** với turn 1 đang stream ⇒ ghi boundary/prune giữa lúc turn 1 đọc DB; history read nửa vời; đúng race A2b.
- **Kịch bản fail (chuỗi)**: turn1 đang `runtime.start` (streaming, đọc `getMessagesByThreadId` trong loop) → user gửi tin2 → shell gọi `buildTurn` (ngoài slot) → bước 2 `compactThreadContext(threadId)` chèn boundary + prune row → turn1's in-loop history/context bị mutate giữa chừng; tin2's history read có thể thấy boundary dở.
- **Đề xuất**: Chốt rõ **mọi DB read/mutate của prelude (compaction, history, tools, prompt) chạy BÊN TRONG `prepare(slot)`** — `buildTurn` chỉ resolve config/apiKey đồng bộ-được + trả `prepare` mà thân prepare làm bước 2–6. Hoặc đổi signature: `buildTurn` trả một hàm mà shell gọi **bên trong** `registry.submit`'s preparer. Cập nhật §1 để bước 0–6 nằm trong `prepare(slot)`, `slot.isCancelled()` checkpoint giữa mỗi bước. Test: 2 turn cùng thread, turn1 treo → turn2's `prepare` **không** chạy compaction/history tới khi turn1 settle (spy `compactThreadContext`).

### R2-HIGH-1 — Golden fixture "byte-identical" không khả thi: prompt nhúng thời gian hiện tại `now.format('HH:mm')`/`dddd`/`todayStr`, không có trong `hostContext` ⇒ snapshot đổi mỗi lần chạy

- **Vị trí**: DESIGN §1 (`DrawerHostContext` không có time/date, 54-67), §2 (125-126 golden 4 tổ hợp), code `AIChatDrawer.tsx:1885-1910` (`todayStr=getTodayDateString()`, `now=dayjs()`, `now.format('dddd')`, `now.format('HH:mm')` nhúng thẳng vào `ordinaryPrompt`).
- **Vấn đề**: Golden test so `systemMessages[0].content` nguyên văn. Chuỗi chứa `Current Date: <today> (<weekday>). Time: <HH:mm>.` sinh runtime ⇒ khác mỗi ngày/phút ⇒ golden **luôn fail** trừ khi inject. `DrawerHostContext` hiện không có `dateLine`/`now`. Tương tự `graphitiSkillSegment` (`getGraphitiSkillSegment(db, promptText)`) và `conventionsSegment` (`buildConventionsSegment` từ `globalConvText` + `loadMultiRepoConventions(targetSystemIds)`) là DB/query-dependent — không nằm trong hostContext, phải seed DB hoặc inject.
- **Kịch bản fail**: chạy `turnAdapter.golden.test.ts` hôm nay pass, ngày mai fail (date) hoặc lệch giờ; CI flaky.
- **Đề xuất**: Thêm vào `DrawerHostContext`: `nowIso` (hoặc `dateLine: string` đã format) + `graphitiSkillSegment: string` (shell resolve) + `conventionsSegment: string` (shell resolve) — hoặc inject `clock: () => Dayjs`. Prompt builder nhận các chuỗi đã resolve, **không** tự gọi `dayjs()/getTodayDateString()/getGraphitiSkillSegment`. Golden freeze clock + fixed segments. Test golden hiện tại thiếu các field này.

### R2-HIGH-2 — §0.3 "mọi row `chatMessages` đi qua một cửa `chatRepo`" SAI tại HEAD: `teamTranscriptRepo` có 5 writer `chatMessages.add/put` trực tiếp mang `content`; structure test allowlist chỉ kể `teamRunCoordinator:1451,1944` nên sẽ pass dù team content không gate

- **Vị trí**: DESIGN §0.3 (18), §5.1 (201-208 table + structure test 276), code `teamTranscriptRepo.ts:168,234,291,418,445` (`chatMessages.add/put` với `content: input.content`), nằm **dưới `src/db/repositories/`**.
- **Vấn đề**: 
  1. Phát biểu "**mọi** row chatMessages (mọi role, mọi shell, mọi đường …) đi qua một hàm ghi trong chatRepo" là **không đúng** ở HEAD: `saveTeamMessage`/`saveRuntimeTeamMessage`/`dualWriteTeamMessage`/`appendReportRow`/`supersedeTeamMessage` ghi thẳng `chatMessages` với `content` (agent report/instruction lấy từ model, có thể chứa tool-derived Oracle/SSH). Chúng **không** qua `chatRepo.saveMessage` ⇒ **không** bị DLP.
  2. Structure test (§5.1) quét `chatMessages.add|update|bulkAdd` → "chỉ `src/db/repositories/` + allowlist coordinator". `teamTranscriptRepo` nằm trong `src/db/repositories/` ⇒ **pass**, dù content team không gate. Allowlist chỉ nêu coordinator `:1451,1944` (update metadata) — bỏ sót 5 `add/put` của teamTranscriptRepo.
- **Hệ quả**: team transcript (report từ agent dùng Oracle/SSH) lưu raw, không DLP — trái capability 10 nếu hiểu "một cửa". Có thể chấp nhận **nếu** task scope rõ "team = Task 3", nhưng §0.3 phát biểu tuyệt đối thì sai và structure test tạo cảm giác an toàn giả.
- **Đề xuất**: (a) Sửa §0.3: "mọi đường ghi của **drawer + game**; team (`teamTranscriptRepo`) là Task 3, ghi trực tiếp, **chưa** gate — ghi rõ ngoài phạm vi". (b) Structure test allowlist phải liệt kê **tường minh** `teamTranscriptRepo.ts` (5 dòng) là ngoại lệ có chủ đích (Task 3), để không ai tưởng đã gate. (c) Nếu muốn "một cửa" thật: route `teamTranscriptRepo` qua `chatRepo` + gate — nhưng đó là scope Task 3, ghi rõ hoãn.

### R2-MEDIUM-1 — `getThreadById` không tồn tại ở HEAD; §1 bước 0 gọi nó
- **Vị trí**: DESIGN §1 (89), code `chatRepo.ts` chỉ có `getThreadByScope` (49); `AIChatDrawer.tsx:824` dùng thẳng `db.chatThreads.get(id)`.
- **Vấn đề**: `buildTurn` gọi `getThreadById(threadId)` → undefined function. 
- **Đề xuất**: Khai báo thêm `getThreadById` vào `chatRepo` (hoặc adapter dùng `db.chatThreads.get(threadId)`), test THREAD_MISSING khi không có.

### R2-MEDIUM-2 — Bump 15→16 làm fail 2 pin có sẵn: `validateBackup.test.ts:153` (`CURRENT_SCHEMA_VERSION).toBe(15)`) và `:202` (`envelope?.schemaVersion).toBe(15)`; §5.4 test list không nhắc
- **Vị trí**: DESIGN §5.4 (261, 278), code `tests/services/backup/validateBackup.test.ts:153,202`.
- **Vấn đề**: bump → 2 assertion fail; DESIGN chỉ thêm `schemaVersionCompat.test.ts` mới, không cập nhật `validateBackup.test.ts`. Gate §5.4 (285) chạy `validateBackup.test.ts`? Không liệt kê → có thể "xanh" do bỏ qua file, nhưng thực tế fail nếu chạy.
- **Đề xuất**: Thêm `tests/services/backup/validateBackup.test.ts` vào §5.4 verify + sửa 2 pin sang 16 (hoặc `CURRENT_SCHEMA_VERSION`).

### R2-MEDIUM-3 — Đổi `clearTranscript` sang `clearGameChatThread` làm fail `aiOfficeGameFlowV3.test.ts:95` (`expect(src).toContain('clearGameTeamTranscript')` đọc `AIOfficeGame.tsx`)
- **Vị trí**: DESIGN §5.3 (254 "không còn caller clearGameTeamTranscript từ AIOfficeGame.tsx"), code `aiOfficeGameFlowV3.test.ts:95` (`src = readFileSync('AIOfficeGame.tsx')`, assert contains `clearGameTeamTranscript`).
- **Vấn đề**: bỏ call khỏi `AIOfficeGame.tsx` ⇒ assert source fail. §5.5 chỉ nhắc cập nhật pin `GAME_CHAT_KEY`, không nhắc V3:95.
- **Đề xuất**: Cập nhật `aiOfficeGameFlowV3.test.ts` (đổi assert sang `clearGameChatThread` hoặc bỏ) + thêm vào verify list. `aiOfficeGameFlowClear.test.ts` giữ nguyên (test helper `clearGameTeamTranscript` vẫn còn).

### R2-LOW-1 — Pre-existing schema pin tests: xác nhận + cách sửa
- **Xác nhận**: `npx vitest run tests/db/schemaV27Migration.test.ts tests/db/schemaV31Migration.test.ts` → **2 failed** ("expected 32 to be 31", pin 30). Do `LATEST_SCHEMA_VERSION=32` (`schema.ts:227`) vs pin 30/31 ⇒ **pre-existing, không do wave**. Coordinator verify độc lập khớp.
- **Về `LATEST_SCHEMA_VERSION` có tự sửa**: Task D đổi 2 pin sang `LATEST_SCHEMA_VERSION` ⇒ pass nhưng thành **tautology** (expect(latest).toBe(latest)) — mất giá trị regression. 
- **Đề xuất**: thay vì tautology, pin giá trị cụ thể `33` (hoặc `import { SCHEMA_V33 }`); ghi 2 test này là **dọn kèm** (incidental), không phải deliverable Task 2.

### R2-LOW-2 — `extraToolHandlers` có thể che tool thật nếu key trùng tên built-in/MCP
- **Vị trí**: DESIGN §1 (52), §2 (121 "dispatch trước dispatchAiToolCall").
- **Vấn đề**: handler map dispatch **trước** `dispatchAiToolCall`; nếu key trùng tên tool thật ⇒ che. `office_roster` hiện unique, nhưng cần invariant.
- **Đề xuất**: assert lúc build: mọi key `extraToolHandlers` không thuộc `getToolsForTurnWithRemote`/MCP names (hoặc chỉ cho phép allowlist `office_roster`). Test.

### R2-LOW-3 — Rule conn-string mới: `getMaskedReplacement` không có category conn-string; cần mask chỉ phần `user:pass`, giữ scheme/host, test true/false positive
- **Vị trí**: DESIGN §5.1 (224), code `dlpMasker.ts:84-109` (switch không có nhánh conn-string).
- **Đề xuất**: candidate `CREDENTIAL` với `extraHint='CONN_STRING'` → mask `user:pass` (hoặc chỉ `pass`) giữ `scheme://...@host`, tránh mask cả chuỗi làm hỏng nội dung; test `oracle://u:p@h`, `postgres://`, không mask URL không credential.

## G. Kết luận Round 2

- Vòng 1: **đóng thật** (B2 lõi đúng, B3 hướng đúng + verify không còn helper khác, H1/H2/H3 + M/L đóng). Claim coordinator `:1451,1944` metadata-only **xác nhận đúng**. 2 test schema pre-existing **xác nhận** (chạy: 2 failed, pin 30/31 vs latest 32).
- **KHÔNG sạch**: 1 BLOCKER + 2 HIGH + 3 MEDIUM + 3 LOW (đều có fix cụ thể).
  - **R2-BLOCKER-1**: chốt prelude (compaction/history) phải ở **trong `prepare(slot)`** — nếu ở `buildTurn` (ngoài slot) tái xuất race Task 1 A2b.
  - **R2-HIGH-1**: golden cần inject clock/date + graphiti/conventions segments; nếu không golden flaky.
  - **R2-HIGH-2**: §0.3 "một cửa" sai — teamTranscriptRepo 5 writer bypass; scope lại + allowlist structure test tường minh.

Round 2: **1 BLOCKER / 2 HIGH / 3 MEDIUM / 3 LOW** — chưa zero. Rev 3 sửa BLOCKER + 2 HIGH (và 3 MEDIUM) rồi re-review vòng 3.

---

# ROUND 3 — Rev 3 (476 dòng)

Đã đọc toàn bộ Rev 3 + verify độc lập bằng grep/đọc code HEAD (không dựa prose). Không sửa code/DESIGN.

## A. Xác nhận vòng 2 đóng thật (theo 7 điểm coordinator yêu cầu)

1. **R2-B1 prelude trong slot** — CƠ CHẾ ĐÚNG. `TurnSlot` (`conversationRuntimeRegistry.ts:98-100`) chỉ lộ `isCancelled()`. `pump` tạo slot gắn cờ `next.cancelled` (`:323`), `abortEntry` lật `cancelled=true` + nhả slot ngay (`:394-401`). Vậy Stop-trong-prepare bail ở checkpoint kế. Test "turn1 treo compaction ⇒ turn2 prelude không chạy" HỢP LỆ vì `pump` chỉ chạy pending kế sau `finally` (`:345-359`) — hai submit cùng key không chồng. ✔ (nhưng xem M-2: không có AbortSignal từ slot).
2. **R2-H1 adapter không tự đọc clock/DB** — ĐÚNG hướng: các fragment hiện nằm trong `AIChatDrawer.tsx` (`getGraphitiSkillSegment:1839`, `loadMultiRepoConventions:1869`, `todayStr/weekday/time` qua params `:218-233`). Dời vào `hostContext` required field là đúng. ✘ Nhưng golden chỉ phủ DRAWER (xem L-1: game không có golden).
3. **R2-H2 inventory writer** — ĐÚNG phần lớn, có 2 lỗ (M-1, M-3 dưới).
4. **R2-M1 P1 `db.chatThreads.get(threadId)`** — ĐÚNG. `createChatTabThread` scopeKey `cr:${crId}:chat:${id}` (`chatRepo.ts:211`) ≠ `buildScopeKey('cr',crId)`=`cr:<crId>` (`:42-47`) ⇒ `getThreadByScope` không thấy per-tab thread. `get(threadId)` đúng. ✔ (thêm L-3: thiếu assert scopeType).
5. **M2/M3/L/L** — M2 (`gameKey null`), M3 (`getTeamTurn`/`buildTeamBm25Docs` thread-scoped, `teamTranscriptRepo:580`), L1 (pin 33 literal), L2 (`GAME_EXTRA_TOOL_HANDLERS`), L3 (conn-string) — chốt đúng hướng. ✔
6. **§11 race** — trace ở mục C; có case bị bỏ sót (HIGH-1, M-4).
7. **§7/§9 DoD grep** — có invariant tự mâu thuẫn + grep quét nhầm test (M-3, M-5).

## B. Finding mới

### R3-HIGH-1 — Per-thread `gameChatKey` + `gameTurnHolder` đơn (module) ⇒ 2 lượt game khác team chạy ĐỒNG THỜI đè holder, tool đọc roster sai team
- **Vị trí**: DESIGN §5.2 (276-280 `gameChatKey(threadId)`), §1 (135 `gameTurnHolder` module-scoped). Code: `aiOfficeGameChat.ts:120` holder = 1 ô `current`; `:170` `executeToolFn` đọc `gameTurnHolder.current`; `:202` `prepare` ghi `set(context)`. Registry serialize **theo conversation key** (`conversationRuntimeRegistry.ts` entries keyed, pump per-entry) — KHÔNG toàn cục.
- **Fail scenario** (thực tế): mở chat game gửi team A → đóng modal (Task 1: unmount = releaseView, lượt A **vẫn chạy**) → đổi active team sang B (`gameFlowContext` đọc `getActiveTeamView()`, effect `[db,data]` chạy lại) → mở chat gửi team B. Lượt B `prepare` chạy trên key `gameChatKey(threadB)` trong khi lượt A đang `running` trên key `gameChatKey(threadA)` (2 entry khác nhau ⇒ pump độc lập ⇒ chạy song song). B `gameTurnHolder.set(ctxB)`; khi A's runLoop gọi `office_roster`, `executeToolFn` đọc `current`=ctxB ⇒ trả roster **team B** cho lượt A ⇒ sai attribution/grounding.
- **Vì sao mới**: code hiện tại dùng hằng `GAME_CHAT_KEY` (1 conversation) ⇒ mọi lượt game serialize dưới 1 key ⇒ holder đơn an toàn. Đổi sang per-thread key **phá giả định 1-conversation** đó. Task 1 R3-HIGH-1 chỉ bảo đảm holder module-scoped *trong một* conversation; đây là *hai* conversation.
- **Đề xuất**: (a) holder thành `Map<ConversationKey, Context>` và `executeToolFn` resolve theo key của chính lượt (thread key phải được đóng gói vào deps closure); HOẶC (b) khi `flowContext.teamId` đổi, `registry.abort(gameKeyCũ,'app-exit'|'user-stop')` trước khi cho gửi team mới (và test: send A→đổi team→A bị abort hoặc tool A vẫn đọc roster A). Chọn (a) bền hơn. Test: 2 key game chạy đan xen, `office_roster` mỗi lượt trả roster đúng team.

### R3-MEDIUM-1 — WRITE_ALLOWLIST thiếu site `teamRunCoordinator.ts:1944` (nằm trong `buildRuntimeDeps`, KHÔNG phải `finalizeAttempt`)
- **Vị trí**: DESIGN §5.1 (240 entry `fn:'finalizeAttempt', metadataOnly`). Code: `:1451` trong `finalizeAttempt` (decl `:1366`); `:1944` trong `saveMessage` override **bên trong `buildRuntimeDeps`** (decl `:1829`). Cả hai metadata-only (đã đọc: `batchId/assignmentId/attemptNo/runStatus/stopReason`).
- **Vấn đề**: allowlist khai `finalizeAttempt` chỉ phủ `:1451`. Site `:1944` (writer thứ 9) không khớp entry nào ⇒ test cấu trúc sẽ hoặc FAIL ("site chưa khai báo"), hoặc pass-giả nếu match lỏng theo hàm. §9 DoD lại khẳng định "mỗi kết quả khớp đúng một entry" → sai.
- **Đề xuất**: thêm entry `{ fn:'buildRuntimeDeps', metadataOnly:true, task:'task-3' }` (hoặc đặt tên closure `saveMessageOverride`), cùng comment `// ponytail: Task 3`. `:1944` cũng cần comment TODO Task 3 trong code.

### R3-MEDIUM-2 — `TurnSlot` không lộ AbortSignal; game không có host controller ⇒ Stop giữa P3 (compaction LLM) / P6 (discovery) chỉ bail ở checkpoint sau, fetch không huỷ
- **Vị trí**: DESIGN §1 (52 `signal: AbortSignal`, P3 `:102`, P6 `:105`), §11 chỉ bàn "Stop giữa `get` rất nhanh". Code: registry `TurnSlot` = `{isCancelled}` (`:98-100`), KHÔNG có signal. Drawer có `hostSignal(tabId)` (`AIChatDrawer.tsx:618`) bị `abortHostTurn` (`:626`) huỷ. `AIOfficeGame.tsx` **không có** host abort controller.
- **Vấn đề**: với game, `compactThreadContext` (`contextCompaction.ts:123-186`) gọi `completeJson(..., signal)`; nếu `signal` không bị abort khi Stop (không nguồn), fetch summarize chạy hết (maxTokens 1000) rồi mới tới checkpoint P4 throw. Stop "đơ" tới hết compaction; tương tự P6 discovery tới timeout. Không hỏng dữ liệu nhưng Stop không tức thời như drawer.
- **Đề xuất**: chỉ rõ nguồn `signal` cho game: tạo `AbortController` ở `sendGameChat`, `abort` nó trong Stop handler (`registry.abort` hiện không chạm host controller) HOẶC thêm signal vào `TurnSlot` (`abortController.signal`, registry đã có `entry.runtime.requestController`). Test: Stop trong P3 ⇒ `completeJson` nhận signal.aborted.

### R3-MEDIUM-3 — DoD grep `grep -rn "clearGameTeamTranscript" src/components → rỗng` TỰ MÂU THUẪN §5.3 (helper được GIỮ trong `src/components/ai/aiOfficeGameFlow.ts`)
- **Vị trí**: DESIGN §9 (412) vs §5.3 (300 "giữ nguyên"), §5.3 note. Code: `aiOfficeGameFlow.ts:74` export `clearGameTeamTranscript`; path `src/components/ai/aiOfficeGameFlow.ts`.
- **Vấn đề**: grep `src/components` KHÔNG thể rỗng — trúng định nghĩa `aiOfficeGameFlow.ts` + `__tests__/aiOfficeGameFlowClear.test.ts` + `aiOfficeGameFlowV3.test.ts`. Invariant "chạy tay trước khi báo xong" sẽ fail dù đúng.
- **Đề xuất**: đổi invariant thành `grep -n "clearGameTeamTranscript" src/components/ai/AIOfficeGame.tsx → rỗng` (chỉ bỏ CALLER), giữ helper. Ghi rõ helper còn (để test `aiOfficeGameFlowClear.test.ts` vẫn xanh).

### R3-MEDIUM-4 — Xoá thread giữa P1 và start (deleteTeam không gate phase) ⇒ engine ghi row mồ côi dưới thread đã mất; M4 chỉ gate Clear, không gate deleteTeam
- **Vị trí**: DESIGN §5.3 (M4 gate Clear khi `phase!=='idle'`), §1 P1 existence-only. Code: `aiTeamRepo.deleteTeam` (`:520-560`) xoá thread+messages trong 1 transaction, KHÔNG kiểm registry phase; `chatRepo.saveMessage:126` `chatMessages.add` + `chatThreads.update(thread.id)` (update trên key đã xoá = 0 hàng, không lỗi).
- **Fail scenario**: lượt game team A đang prepare/queued; user xoá team A (deleteTeam) ⇒ thread game A bị xoá; P1 đã qua (thread từng tồn tại) → engine `start` ghi user+assistant row với `threadId` đã mất ⇒ messages mồ côi (không có thread), backup round-trip có row treo threadId, DLP vẫn gate nhưng dữ liệu rác. Tương tự nếu thread bị xoá qua `clearGameChatThread` bởi tab khác (nhưng M4 chặn) — deleteTeam thì KHÔNG.
- **Đề xuất**: `deleteTeam` trước khi xoá: `registry.abort(gameChatKeyOf(team)) + await drainPersistence()` (hoặc disable xoá team khi game turn của team đang chạy); HOẶC P7 re-check `db.chatThreads.get(threadId)` (đồng bộ ngay trước return) và throw `THREAD_MISSING` nếu mất — giảm cửa sổ nhưng không đóng hoàn toàn (xoá ngay sau P7). Test: xoá team khi game turn đang chạy ⇒ không row mồ côi.

### R3-MEDIUM-5 — DoD grep `db.chatMessages.(add|...)` quét cả `__tests__` ⇒ trúng `aiOfficeGameFlowClear.test.ts:28,29` không thuộc allowlist ⇒ invariant "mỗi kết quả khớp đúng một entry" FAIL
- **Vị trí**: DESIGN §9 (410). Thực tế grep: `src/components/ai/__tests__/aiOfficeGameFlowClear.test.ts:28,29` chứa `db.chatMessages.add({...})`.
- **Vấn đề**: command `grep -rn ... src` trả 11 dòng; 2 dòng test không có entry ⇒ vừa chạy đã fail (dù prod đúng).
- **Đề xuất**: thêm `--exclude-dir=__tests__ --exclude='*.test.ts*'` vào lệnh DoD, hoặc nêu rõ "bỏ qua test-fixture writes". Đồng thời sửa §0.3/§9 "11 entry" — block §5.1 liệt kê **13** hàng (2 gated + 5 team + 1 coordinator + 5 delete), và cần thêm `buildRuntimeDeps` (M-1) ⇒ số writer thực là 9, không 7/8.

### R3-LOW-1 — Golden chỉ 4 tổ hợp DRAWER; prompt game không có golden (chỉ contains-check)
- **Vị trí**: DESIGN §2 (138-140 drawer 4 tổ hợp; 140 `turnAdapter.test.ts` game = "chứa capability + roster line").
- **Rủi ro**: hồi quy hình dạng prompt game (leader line, broadcast vs directed, roster snapshot) không bị bắt; chỉ drawer được pin 100%.
- **Đề xuất**: thêm 1 golden game (broadcast + directed) với clock cố định, hoặc chấp nhận và ghi rõ "game prompt chỉ smoke-test".

### R3-LOW-2 — P1 không assert `thread.scopeType`/`scopeKey` khớp shell/scope trước khi dùng
- **Vị trí**: §1 P1 (98) chỉ check existence. Nếu caller truyền nhầm `threadId` (vd thread team cho lượt game), P1 pass ⇒ ghi vào thread sai scope; clear/cascade theo `game:<teamId>` sẽ không khớp ⇒ thread lẫn + không dọn được.
- **Đề xuất**: P1 assert `thread.scopeType === (shell game ? 'game' : hostContext.scope.type)` và `thread.scopeKey === input.scopeKey` ⇒ throw `THREAD_SCOPE_MISMATCH`. Test.

### R3-LOW-3 — `aiOfficeGameFlowV3.test.ts:95` đổi assert: phải bỏ cả IMPORT `clearGameTeamTranscript` khỏi `AIOfficeGame.tsx:34`, không chỉ call
- **Vị trí**: §5.3 (301) nói assert âm `not.toContain('clearGameTeamTranscript')`. Code: import tại `AIOfficeGame.tsx:34` (cùng call `:980`). Bỏ call thôi vẫn còn import ⇒ assert âm fail.
- **Đề xuất**: ghi rõ dọn cả import lẫn call trong `AIOfficeGame.tsx`.

## C. Trace độc lập 5 ca race (§11) — cái match / cái sót

1. **Stop giữa tools discovery (P6)**: checkpoint sau P6 throw ⇒ không dùng tool; nhưng fetch discovery KHÔNG huỷ (M-2). Chấp nhận được về dữ liệu, xấu về độ trễ. ✔ (M-2 ghi).
2. **Thread bị xoá giữa P1 và P7**: ✘ SÓT (M-4) — P1 existence không chặn được deleteTeam; engine ghi orphan.
3. **Đổi team khi lượt cũ đang chạy**: ✘ SÓT (HIGH-1) — 2 conversation game chạy song song, holder đơn đè nhau.
4. **Stop giữa P4 history read** (coordinator hỏi): P4 là ĐỌC ⇒ không dirty write; checkpoint sau P4 throw trước khi build ⇒ ✔. Dirty write duy nhất trong prelude là P3 boundary (`contextCompaction.ts:178`) — nếu Stop ngay sau khi boundary ghi thì boundary hợp lệ còn lại, không hỏng. ✔.
5. **Stop rồi Retry dedupe**: `abortEntry` null `retryInFlight` + `dedupe.clear` (`:400-407`), `retry()` dedupe theo identity (`:420-427`) ⇒ đúng 1 lượt. ✔.

## D. Kết luận Round 3

- KHÔNG zero: **1 HIGH (R3-HIGH-1) / 5 MEDIUM / 3 LOW**. HIGH có fail scenario cụ thể (2 lượt game song song khác team đè `gameTurnHolder`).
- **R3-HIGH-1 do chính refactor GAME_CHAT_KEY→gameChatKey sinh ra** — không phải carry-over vòng 2; cần chốt holder theo conversation (Map) hoặc abort lượt cũ khi đổi team.
- Phần còn lại **hẹp** (invariant/grep/allowlist/độ-trễ-Stop): khuyến nghị approve implement + biến thành invariant/test:
  - M-1, M-5: sửa WRITE_ALLOWLIST (thêm `buildRuntimeDeps`, đếm đúng 9) + grep DoD bỏ `__tests__`.
  - M-3: sửa DoD grep `clearGameTeamTranscript` → chỉ file caller.
  - M-2, M-4: nêu rõ nguồn `signal` cho game + gate deleteTeam khi turn chạy (hoặc P7 re-check).
  - L-1..L-3: golden game (hoặc ghi chấp nhận), assert scope P1, dọn import.

**TASK2 DESIGN ROUND 3: chưa zero — 1 HIGH / 5 MEDIUM / 3 LOW. Sửa HIGH-1 (bắt buộc) + 5 MEDIUM cùng wave hoặc chốt thành invariant; phần còn lại hẹp.**

---

# ROUND 4 — Rev 4 (564 dòng, scoped)

Chỉ verify 9 fix vòng 3 + 3 điều chỉnh coordinator, đối chiếu code HEAD. Không sửa DESIGN/code.

## A. 9 fix vòng 3 — xác nhận có thật (không đổi chữ)

1. **R3-HIGH-1** ✔ `gameTurnContexts: Map<ConversationKey, GameTurnContext>` (§2:154-175). `createGameTurnDeps(db, key, …)` đóng `key` vào `executeToolFn` → `readGameTurnContext(key)`; `prepareGameTurn` nhận `key` tường minh, cùng key với `registry.submit`. Test 2 team song song có kịch bản cụ thể (A chạy → set ctxB → `executeToolFn('office_roster',…,keyA)` ⇒ roster A, keyB ⇒ roster B; `clearGameTurnContext(keyA)` không đụng keyB). `gameTurnHolder` cũ bị xoá (§2:155). Map lifecycle clear khi clear/deleteTeam/abortAll (§11:495). Đúng.
2. **R3-MEDIUM-1** ✔ allowlist thêm `buildRuntimeDeps` metadataOnly (`:1944`); đếm **9 writer** = 2 gated + 5 team + 2 metadata. Khớp grep thực tế POST-refactor: `db.chatMessages.{add,update}` ở `chatRepo` (add + updateChatMessageGrounding) = 2, team 5, coordinator `:1451,:1944` = 2 ⇒ 9. Đúng.
3. **R3-MEDIUM-2** ⚠ `TurnSlot.signal` — xem M-2 dưới (lan sang Task 1 + mcpClient không nhận signal).
4. **R3-MEDIUM-3** ✔ DoD grep đổi còn `grep -n "clearGameTeamTranscript" src/components/ai/AIOfficeGame.tsx → rỗng` (§9:474), giữ helper `aiOfficeGameFlow.ts:74`. Đúng.
   **R3-MEDIUM-4** ✔ cơ chế `chatRepo.saveMessage` assert thread cùng transaction + `ThreadMissingError` (§5.3:349-359) + P7 re-check; `deleteTeam` KHÔNG cần gate phase. ThreadMissing chỉ áp drawer/game/engine (qua `saveMessage`); 5 team writer đi thẳng `teamTranscriptRepo` (không qua `chatRepo`) ⇒ không bị chặn — đúng scope. `compactThreadContext` bọc try ⇒ boundary không crash (§11:500). Đúng.
   **R3-MEDIUM-5** ✔ grep DoD thêm `--exclude-dir=__tests__ --exclude='*.test.ts*'`. Đúng.
5. **L-1** ✔ golden game 2 tổ hợp broadcast+directed (§2:181). **L-2** ⚠ assert scope P1 — xem HIGH dưới. **L-3** ✔ dọn cả import (`AIOfficeGame.tsx:34`) lẫn call (`:980`) (§5.3 R3-LOW-3). 
6. **3 điều chỉnh coordinator** — (a) grounded: `executeGroundedTurn` 0 call site production (chỉ def `groundedTurnDeps.ts:122`) ✔; nhưng path **evidence-only synthesize vẫn SỐNG** (`handleEvidenceOnlySynthesize` → `synthesizeFromStoredEvidence` `groundedTurn.ts:1177` → `db.chatMessages.update(target.id,{grounding})` `AIChatDrawer.tsx:2042`, wired `:2581`) ⇒ §1 "evidence-only không còn nhánh production" SAI một phần (xem M-2b). (b) backlog dead surface — xem M-2b (render path còn sống). (c) giữ `updateChatMessageGrounding` + DLP grounding cho legacy/synthesize ✔ đúng.

## B. Finding mới

### R4-HIGH-1 — L-2 assert scope ở P1 mâu thuẫn chính cơ chế per-tab thread ⇒ chặn MỌI lượt drawer
- **Vị trí**: DESIGN §1 P1 (100-102): `drawer ⇒ hostContext.scope.type + input.scopeKey → lệch = throw THREAD_SCOPE_MISMATCH`. Code: `input.scopeKey` = `buildScopeKey(currentScope.type, id)` = `cr:<crId>` (`AIChatDrawer.tsx:547`, plumb vào request `:1935`); thread của lượt là **per-tab** `chatTabs.threadId`, có `thread.scopeKey = '<scopeKey>:chat:<uuid>'` (`chatTabRepo.ts:51` `scopeKey: \`${input.scopeKey}:chat:${id}\``).
- **Fail scenario**: mọi lượt drawer scope `cr`/`task`/`remote`… có `thread.scopeKey = cr:<id>:chat:<uuid>` ≠ `input.scopeKey = cr:<id>` ⇒ nếu implement literal `thread.scopeKey === input.scopeKey` thì `THREAD_SCOPE_MISMATCH` ném ở P1 ⇒ **mọi lượt drawer chết**. Chính Rev 3 §11 đã biết per-tab scopeKey ≠ buildScopeKey (lý do bỏ `getThreadByScope`) ⇒ Rev 4 tự mâu thuẫn.
- **Đề xuất**: assert đúng dạng: `thread.scopeType === hostContext.scope.type && (thread.scopeKey === input.scopeKey || thread.scopeKey.startsWith(input.scopeKey + ':chat:'))`; game ⇒ `thread.scopeType === 'game' && thread.scopeKey === 'game:' + teamId`. Test: 4 tổ hợp drawer (mỗi tổ hợp dùng thread per-tab thật) pass; chỉ mismatch thật (vd thread team cho lượt game) mới ném.

### R4-MEDIUM-2a — `TurnSlot.signal` phải sửa file Task 1 đã land (`conversationRuntimeRegistry.ts`) — KHÔNG có trong Files Task A; và `discover*` không nhận signal (mcpClient không trong Files)
- **Vị trí**: DESIGN §1:115-128, §2 Files:148. Code: `TurnSlot` interface `conversationRuntimeRegistry.ts:98`, literal `:323 const slot: TurnSlot = { isCancelled: () => next.cancelled }`, `PendingTurn` `:108-117`, `abortEntry` `:387-407`. `discoverGraphitiSqlMcpTools(db)` / `discoverGatedMcpTools(db)` / `discoverServerTools(server,forceRefresh)` / `fetchServerTools(server)` **không có tham số signal** (`mcpClient.ts:540,548,499,438`; web fallback tự dựng `AbortController` + 10s timeout `:380-381`).
- **Vấn đề**: (i) thêm `readonly signal` vào interface buộc sửa literal `:323` + `PendingTurn` + `abortEntry` — đây là **code Task 1 đã land**, mà DESIGN §7 nói "Task 1 đã land, không sửa" và Task A Files không liệt kê `conversationRuntimeRegistry.ts` ⇒ phụ thuộc + file omission (tsc sẽ đỏ nếu không sửa). (ii) P6 "discovery nhận signal aborted" **bất khả thi** trừ khi mở rộng `mcpClient.ts` (không trong Files) — compaction P3 thì OK (`compactThreadContext` đã nhận `signal` → `completeJson`).
- **Đề xuất**: thêm `conversationRuntimeRegistry.ts` + `mcpClient.ts` vào Files (hoặc ghi "phụ thuộc Task 1 + Task B mở rộng mcpClient nhận signal"); hoặc bỏ claim P6-abort, chỉ áp signal cho P3 compaction. Test `turnAdapter.abortSignal` chỉ assert P3 + (nếu mở rộng) P6.

### R4-MEDIUM-2b — Backlog "dead grounded surface" xếp nhầm `GroundedAnswerCard`/`EvidenceOnlyCard` render path là dead, nhưng chúng ĐANG SỐNG
- **Vị trí**: DESIGN §12:564 "Backlog … `GroundedAnswerCard`/`EvidenceOnlyCard`/`SeedEntityCard` render path". Code: `ChatMessageBubble.tsx:824,839` render `EvidenceOnlyCard`/`GroundedAnswerCard`; `groundedCallbacks` wired `AIChatDrawer.tsx:2581`; `onEvidenceOnlySynthesize` → `handleEvidenceOnlySynthesize` (`:1982`) → `synthesizeFromStoredEvidence` → `db.chatMessages.update({grounding})` `:2042` — path **đang chạy**.
- **Vấn đề**: nếu quick backlog xoá các component này như mô tả, row legacy có `grounding` sẽ **không render được**, và nút "Tạo câu trả lời từ bằng chứng" gãy. Chỉ `executeGroundedTurn`/`setGroundedTurnTestHooks` mới thực sự dead. §1 bảng "evidence-only không còn nhánh production" cũng chỉ đúng cho *submit grounded*, không đúng cho *synthesize*.
- **Đề xuất**: sửa backlog + §1: dead = `executeGroundedTurn`, `setGroundedTurnTestHooks.*`, `routedScopeByTab`/ScopeChipsBar, `clarifyByTab`/IntentRoutingPrompt; **giữ** `GroundedAnswerCard`/`EvidenceOnlyCard`/`SeedEntityCard` render + `updateChatMessageGrounding` + synthesize handler (đúng như (c) coordinator chốt — nhưng (a)/(b) đang mâu thuẫn (c)).

### R4-LOW-1 — Đếm allowlist lẫn ("7 đường" §0.3:22 / "9 writer" §5.1 / "site thứ 12" §11:549 / "site thứ 10" §9) — chốt một con số
- §0.3 vẫn "đúng 7 đường … đường thứ 10"; §11:549 "Site thứ 12"; §5.1/§9 "9 writer/site thứ 10". Tài liệu không thống nhất.

### R4-LOW-2 — `turnAdapter.guard.test.ts` mô tả cũ: "thread row không tồn tại (`getThreadByScope` trả undefined)" (§2:182) — P1 dùng `db.chatThreads.get(threadId)`, không `getThreadByScope`. Sửa mô tả.

### R4-LOW-3 — `restoreBackup` bulkAdd `chatMessages` KHÔNG qua DLP và allowlist ghi `delete:true`
- Code `restoreBackup.ts:391` `await add(targetDb.chatMessages, tables.chatMessages)` (helper `:380` `table.bulkAdd`). Grep DoD `db\.chatMessages\.` không khớp (`targetDb.chatMessages,` — không có dấu `.` sau `chatMessages`) ⇒ escape khỏi structure test; allowlist chỉ khai `delete:true` (§5.1:288) dù nó **ghi**. Rủi ro: backup chỉnh tay chứa secret → restore ghi raw. Không sai trong wave (restore = import validated), nhưng nên ghi rõ "restore là cửa ghi thứ 10, không gate (tin backup đã mask/validated)" thay vì dán nhãn delete.

### R4-LOW-4 — `saveMessage` thread-assert chạm 68 chỗ test gọi `saveMessage`
- Spot-check `chatRepo.test`, `chatHistoryTools.test`, `chatRepoGrounding.test`, `chatTurnRuntime.test` đều seed thread qua `createOrGetThread` trước ⇒ OK. `makeRequest` mặc định `threadId: ''` chỉ dùng qua override `{threadId}` thật. Không thấy test nào ghi vào thread không tồn tại. Ghi nhận để chạy toàn bộ suite liên quan khi implement (không chặn thiết kế).

## C. Verdict vòng 4

- **KHÔNG approve** dưới dạng văn bản hiện tại: **1 HIGH (R4-HIGH-1) + 2 MEDIUM (R4-MEDIUM-2a, 2b) + 4 LOW**.
- HIGH-1 là **1 dòng spec** (công thức assert scope) nhưng nếu implement literal sẽ chặn mọi lượt drawer — cần sửa trước implement. Fix cụ thể ở trên.
- 2 MEDIUM: (2a) phụ thuộc Task 1 (`TurnSlot.signal` sửa `conversationRuntimeRegistry.ts`, không trong Files) + mcpClient không nhận signal; (2b) backlog xếp nhầm render path grounded còn sống.
- 4 LOW đều hẹp (đếm allowlist, mô tả test, restore gate, test-count).

**Verdict: chưa APPROVE — sửa R4-HIGH-1 (bắt buộc, 1 dòng) + R4-MEDIUM-2a/2b (Files + backlog) rồi chốt; 4 LOW khiếm khuyết tài liệu.**

---

# ROUND 5 — Rev 5 (591 dòng, scoped — chỉ verify 3 dòng spec vòng 4 + LOW)

Đối chiếu code HEAD. Không sửa DESIGN/code.

## A. 3 dòng spec vòng 4 — xác nhận

### 1. R4-HIGH-1 — assert scope P1 ✔ ĐÚNG
`§1 P1:100-108`: `check slot → db.chatThreads.get(threadId)`; game `scopeType==='game' && scopeKey==='game:'+teamId`; drawer `scopeType===hostContext.scope.type && (scopeKey===input.scopeKey || scopeKey.startsWith(input.scopeKey+':chat:'))`.
- Verify với code: per-tab thread `chatTabRepo.ts:51` = `'<scopeKey>:chat:<uuid>'` đúng dạng prefix; `buildScopeKey` (`chatRepo.ts:42`) = `cr:<id>` đúng dạng `input.scopeKey` (`AIChatDrawer.tsx:547`). Cả 2 nhánh (legacy `===`, per-tab `:chat:`) phủ.
- Prefix `cr:ab` vs `cr:abc`: thread `cr:abc:chat:x` **không** bắt đầu bằng `cr:ab:chat:` ⇒ không nhầm. Test `cr:ab` vs `cr:abc` có trong §11:525. `global` scope: thread `global:chat:<uuid>`, `input.scopeKey='global'` ⇒ `startsWith('global:chat:')` ✔.
- Không còn mâu thuẫn per-tab. **ĐÓNG THẬT.**

### 2. R4-MEDIUM-2a — bỏ `TurnSlot.signal` ✔ ĐÚNG
`§1:122` "không đổi `TurnSlot`/`conversationRuntimeRegistry.ts`, không mở rộng `mcpClient.ts`". `§2:124` "`TurnSlot` giữ nguyên `{isCancelled()}` ⇒ Task A không chạm file Task 1". Files Task A:148 = `turnAdapter.ts, turnPrompt.ts, AIChatDrawer.tsx, aiOfficeGameChat.ts, AIOfficeGame.tsx` — **không** có `conversationRuntimeRegistry.ts`/`mcpClient.ts`.
- Verify-list Task A (`:191`): `turnAdapter.abortSignal.test.ts` còn đó, nhưng **không** còn `tests/ai/conversationRuntimeRegistry.test.ts` (grep rỗng) ⇒ đúng (bỏ case slot.signal). ✔
- P3 dùng `input.signal` (`BaseAdapterInput.signal`, host sở hữu) → `compactThreadContext({signal})` ✔; P6 ghi trần "không huỷ được, settle ≤10s, checkpoint P7 thắng" + backlog §12:6. Test chỉ assert P3 abort (`:128`). Đúng.

### 3. R4-MEDIUM-2b — DEAD/KEEP tách đúng ✔
`§1:140` + `§12:5`: **DEAD** = `executeGroundedTurn` (0 caller — xác nhận `groundedTurnDeps.ts:122`), `setGroundedTurnTestHooks.*`, `routedScopeByTab`/`ScopeChipsBar`, `clarifyByTab`/`IntentRoutingPrompt`. **KEEP** = `GroundedAnswerCard`/`EvidenceOnlyCard`/`SeedEntityCard` (`ChatMessageBubble.tsx:824,839`), `handleEvidenceOnlySynthesize` (`AIChatDrawer.tsx:1982`) → `synthesizeFromStoredEvidence` → `updateChatMessageGrounding` (DLP). Đúng như (c) coordinator. Mâu thuẫn (a)/(b)/(c) hết. ✔

### 4. LOW ✔
- **14 entry nhất quán**: §0.3:23, §5.1:296, §8:451, §9:473, §11:536 đều "9 writer + 4 delete + 1 restore = 14 entry, writer thứ 10 fail". ✔ Đếm khớp grep: chatRepo 2 gated + team 5 + coordinator 2 metadata = 9. ✔
- **L-2 guard test**: sửa `db.chatThreads.get(threadId)` (`:182`, `§11:517`) ✔.
- **L-3 restore**: entry `{ restore: true, gated: false }` + note trusted path + structure test quét helper `add(targetDb.chatMessages,…)` (`:285-292`) ✔.
- **L-4 68 test**: `§5.3:364` ghi chú + danh sách suite scoped ✔. Spot-check lại: `chatRepo.test`/`chatHistoryTools.test`/`chatRepoGrounding.test`/`chatTurnRuntime.test` đều `createOrGetThread` trước khi `saveMessage`. ✔

## B. LOW mới (doc-only, không chặn)

### R5-LOW-1 — `BackupChatThreadRecordSchema` zod enum (`src/validation/backupSchemas.ts:184`) phải thêm `'game'` — hiện chỉ ngầm
`§5.5` nói rõ `ChatScopeType` thêm `'game'` (models.ts:243); `§5.4` "enum mở rộng chỉ thêm giá trị". Nhưng zod enum tại **`backupSchemas.ts:184`** (literal list, KHÔNG dùng `ChatScopeType`) là chỗ thứ 2 phải sửa — §5.4 chỉ cite `:938` (version), không cite `:184`. Nếu quên ⇒ export→import row `'game'` fail validateBackup. **Có test bắt**: `gameThreadRoundTrip.test.ts` (trong verify Task D) ⇒ không phải rủi ro runtime, nhưng nên ghi file:line `backupSchemas.ts:184` vào §5.4 cho implementer.

### R5-LOW-2 — `DrawerHostContext.scope: ChatScope` — type `ChatScope` KHÔNG tồn tại
Codebase dùng `ActiveScope` (`AIChatDrawer.tsx:276` `{type: ChatScopeType; id?; title?}`, `AIChatContext.tsx:4`). `ChatScope` không export ở đâu. Đổi tên type trong §1 cho khớp `ActiveScope` (hoặc định nghĩa mới), tránh tsc đỏ.

### R5-LOW-3 — nguồn `input.signal` cho GAME chưa nêu
`BaseAdapterInput.signal` required. Drawer có `hostSignal(tabId)`; game **không** host controller (§11:527 đã nhận). Cần ghi: adapter game truyền `new AbortController().signal` (không bao giờ abort) ⇒ P3 compaction game không huỷ được (đã ghi trần), không crash. Không blocking.

## C. Verdict Round 5

- 3 dòng spec vòng 4 **đóng thật** (HIGH-1 prefix đúng cả 2 nhánh + test `cr:ab` vs `cr:abc`; MEDIUM-2a bỏ TurnSlot.signal, Files/verify không chạm Task 1; MEDIUM-2b DEAD/KEEP đúng). LOW cũ đóng.
- Chỉ còn **3 LOW doc-only** (enum `:184`, type `ChatScope`→`ActiveScope`, nguồn game signal) — không có HIGH/MEDIUM, không có race/lỗ mới.
- Không phát hiện contradiction mới với teamRunRegistry/Task 3.

**VERDICT: APPROVE IMPLEMENT (Rev 5).** 3 LOW là chỉnh tài liệu khi implement, không chặn; `gameThreadRoundTrip.test.ts` đã bắt ca enum.
