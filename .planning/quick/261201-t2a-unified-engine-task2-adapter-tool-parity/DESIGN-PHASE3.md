# DESIGN — Phase 3: routing / history / seen-cursor / background lifecycle

Ngày: 2026-12-01 · Branch `pre-v1.6-baseline` · HEAD khi viết: `3329ed9e`
Owner: solution-architect · Coordinator: `task-management-67`
Nguồn: `.planning/CHECKPOINT-UNIFIED-AI-ENGINE.md` §Phase 3 · `.workspace/solution-architect/INDEX.md` · `task4-design.md` (Rev 3, khoá `f49eb2f0`)

**Phạm vi: design-only. Không sửa `src/` trong tài liệu này.** Mọi dòng `file:line` dưới đây là đo trên HEAD `3329ed9e`.

Quy ước đọc: mỗi mục có **ĐÃ CÓ** (kèm `file:line`, không thiết kế lại) và **THIẾU** (kèm thiết kế tối thiểu + verify). P1 = rủi ro dữ liệu/hồi quy cao, P2 = tính năng, P3 = bề mặt UI.

## Revision log

| Rev | Nội dung |
|---|---|
| **2** | **Sửa lỗi do coordinator probe.** Rev 1 viết "cả 3 shell dùng chung `ChatMessageList` qua `AiChatWidget`" — **sai**: `AiChatWidget` chỉ có 2 user (`AIChatDrawer.tsx:2383`, `TeamWorkspace.tsx:1176`); game tự render per-channel tại `AIOfficeGame.tsx:2802-2816` từ state `chatHistory` (`:354`). ⇒ §1 ô #2, §3.2, §3.3, §8 Q1, §9 viết lại; thêm bảng 3 phương án cho game (chốt **(b) ô tìm riêng trong kênh đang chọn**, tách (c) refactor renderer thành task riêng). Phát sinh thêm: projection game **bỏ `id`** ⇒ thêm điều kiện tiên quyết 2 dòng ở §4.3 (cursor cần messageId). |
| 1 | Bản đầu: 6 mục Phase 3, phân P1/P2/P3, câu hỏi sếp ở §8. |

---

## 1. Bảng tổng — 6 mục Phase 3 × trạng thái thật

| # | Mục (theo CHECKPOINT §Phase 3) | Trạng thái thật ở HEAD | P | Ghi chú |
|---|---|---|---|---|
| 1 | Two-way routing test/UAT | **Team: một nửa**. Drawer/game: không tồn tại (đúng thiết kế) | **P2** | Thiếu test `employee → lead` và `employee → peer`; thiếu pin "không có route chéo shell" |
| 2 | History view + search trên 3 shell | **Model tool: có, đầy đủ. UI: KHÔNG có.** Drawer+team dùng chung `ChatMessageList`; **game render riêng, per-channel** | **P1** (quyết định phạm vi) + P2 (code) | Rủi ro chính là *đọc toàn transcript lần thứ hai*, không phải BM25. Game không dùng chung được component (§3.2) |
| 3 | Seen/cursor | **Team: xong**. Drawer: không cần (đồng bộ). Game: thiếu | **P1** (schema) + P3 (badge) | Chỉ nơi có tin *đến bất đồng bộ* mới cần cursor |
| 4 | Background lifecycle | **Gần xong**. Thiếu: game không `releaseView`; `checkpoint` là field chết ⇒ restart không phân biệt được turn bị cắt | **P1** (durability) + P2 (leak) | — |
| 5 | DLP gate trước `saveMessage` | **ĐÃ XONG** (Task 2 D + Task 3.1) | — | Chỉ còn 1 pin hồi quy, không thiết kế lại |
| 6 | UAT automatic LLM thật + Oracle thật | **Harness có, ca two-way chưa có; Oracle chưa có nguồn credential** | **P2** | Chặn bởi câu hỏi Q3 (§8) |

**Ba câu quyết định thay đổi khối lượng công việc — hỏi sếp trước khi code (§8):** Q1 (history view là gì), Q2 (badge ở đâu), Q3 (Oracle UAT).

---

## 2. P2 — Two-way routing

### 2.1 ĐÃ CÓ (không thiết kế lại)

| Cơ chế | Bằng chứng |
|---|---|
| `send_message` là **primitive duy nhất** agent tự khởi động turn; leader và employee dùng chung một impl | `teamRunCoordinator.ts:3470` `sendFromParticipant`, intercept `:1811-1813` |
| Validate người nhận theo roster **trong DB**, không theo lời model; chặn tự gửi; `to[]` không rỗng | `teamTools.ts:942-973` (`sendMessage`) |
| Employee được gọi `send_message`, không được `delegate_batch` | `teamTools.ts:547-558` (`LEAD_ONLY_TEAM_TOOLS`, `EMPLOYEE_ONLY_TEAM_TOOLS`); test `tests/services/ai/office/teamTools.test.ts:131` |
| User → lead (composer team) | `TeamWorkspace.tsx:721` `coordinator.send`; test route `teamRunCoordinator.test.ts:472,493,517` |
| Leader → employee idle ⇒ employee chạy turn, đọc được nội dung | `teamRunCoordinator.test.ts:5530` (R6) |
| Employee → lead **tự động** qua report, có `replyToId` | `teamRunCoordinator.ts:1435-1460`; `tests/services/ai/office/reportReplyProjection.test.ts:141` |
| `replyToId` normalize + từ chối cross-thread/cross-team/self | `teamTranscriptRepo.ts:48-88`; test `dualWriteTeamMessages.test.ts:45` |
| Drawer/game: user ↔ assistant là **một chiều duy nhất đúng thiết kế**; `team` scope bị từ chối ở send path | `turnOwner.ts`; test `tests/ai/turnOwnerGuard.test.tsx` |

### 2.2 THIẾU (3 test, không sửa `src`)

**T1 — employee → lead khởi động lead turn (đường thật, không phải report).**
Report path đã có test; đường `send_message` từ employee tới lead **chưa có**. Nó khác report: report là terminal của assignment, `send_message` là chat chủ động giữa hai lượt.
Ca: harness `createHarness`, script `EMP_A_MODEL` gọi `executeToolFn('send_message', { to: [leadId], content }, ...)`, script `LEAD_MODEL` ghi lại `options.messages.at(-1)?.content`. Assert: log có row `from: empA, to: [lead]`, **chat row cùng id cùng nội dung** (post-condition Phase 1), lead chạy đúng 1 turn và đọc được câu đó.
Đặt trong `tests/services/ai/office/teamRunCoordinator.test.ts`, cùng `describe` với R6 (`:5526`).

**T2 — employee → peer (agent↔agent), peer idle.**
Cùng khuôn, hai employee. Assert: peer chạy turn, `from` là empA, `to` là empB, và **lead không bị đánh thức**.

**T3 — không có route chéo shell (pin cấu trúc).**
Mở rộng `tests/ai/turnOwner.structure.test.ts`:
- (e1) `src/services/ai/office/**` không import `conversationRuntimeRegistry` — **đã có** ở case (d2), không viết lại.
- (e2) `AIOfficeGame.tsx` không chứa `coordinator.send` / `TeamRunCoordinator`; `TeamWorkspace.tsx` không chứa `registry.submit`. Hai shell không mượn owner của nhau.
- (e3) `chatRepo`/`teamTranscriptRepo` không có writer nào đọc `scopeType` để định tuyến — routing chỉ theo owner (`turnOwner.ts`), không theo dữ liệu.

**Verify**
```
npx vitest run tests/services/ai/office/teamRunCoordinator.test.ts -t "send_message"
npx vitest run tests/ai/turnOwner.structure.test.ts tests/ai/turnOwner.test.ts tests/ai/turnOwnerGuard.test.tsx
```
Trần: T1/T2 cần harness LLM giả (script map có sẵn), **không** phải UAT LLM thật — đó là mục 6.

---

## 3. P1 (quyết định) + P2 (code) — History view + search

### 3.1 ĐÃ CÓ (không thiết kế lại)

| Thành phần | Bằng chứng |
|---|---|
| Định nghĩa tool `search_chat_history` / `read_chat_turn`, **không có tham số `threadId`** (dispatcher tiêm) | `chatHistoryTools.ts:29-68`; pin `chatHistoryTools.test.ts:46-57` |
| Executor thread-scoped + refuse có mã (`THREAD_CONTEXT_MISSING`, `TURN_NOT_IN_THREAD`, `UNKNOWN_CHAT_HISTORY_TOOL`) | `chatHistoryTools.ts:70-114` |
| BM25 + snippet dùng chung team | `utils/bm25.ts:52` (`rankBM25`), `:143` (`extractRelevantSnippet`); nguồn `teamTranscriptRepo.ts:616-628` |
| Dispatch + quảng bá cho mọi shell (kể cả standalone, kể cả game) | `aiOrchestratorLoop.ts:64-65`; `chatTurnTools.ts:207`; test game `tests/ai/gameChatHistoryTools.test.ts` |
| Bọc untrusted trước khi trả model | `chatHistoryTools.ts:91,108` (`wrapUntrusted`) |
| Trần đã ghi: `buildTeamBm25Docs` đọc cả thread mỗi lần gọi | `chatHistoryTools.ts:86` (`ponytail: cap 2 000 rows`) |

### 3.2 THIẾU — và đây là chỗ dễ thiết kế sai

**Hai sự thật đo được, đừng trộn:**

**(i) Drawer + team — một `ChatMessageList` chung, render TOÀN BỘ thread.**
`AiChatWidget` chỉ có **2** user production: `AIChatDrawer.tsx:2383` và `TeamWorkspace.tsx:1176`. Cả hai đọc bằng `chatRepo.getMessagesByThreadId` (`chatRepo.ts:190-200`, không limit), `ChatMessageList.tsx:321` map mọi row. Drawer query ở `AIChatDrawer.tsx:1127-1131`, team ở `TeamWorkspace.tsx:317-320`.

**(ii) Game — bề mặt RIÊNG, per-channel, render từ state trong RAM.**
Game **không** import `AiChatWidget`, **không** render `ChatMessageList` (grep 0 hit). Nó tự map `chatHistory[chatChannel]` → `<MarkdownContentRenderer>` tại `AIOfficeGame.tsx:2802-2816`, đọc từ `useState` khai báo ở `:354`; `<select>` chọn kênh ở `:2795-2800` (`broadcast` hoặc một agent). `chatHistory` được dựng lại từ DB bởi `refreshGameHistory` (`:1018-1046`) nhưng **theo kênh**, và projection **mất `id` của row**: phần tử chỉ có `{ role, text, agentId }`, key React là `${channel}-${index}` (`:2806`).

⇒ Hệ quả 1: **không có "lịch sử bị ẩn" để mở ra xem** ở cả hai bề mặt — dữ liệu đã hiển thị hết.
⇒ Hệ quả 2: bất kỳ panel nào *đọc lại* thread lần thứ hai sẽ **nhân đôi RAM/thời gian mở** trên thread dài. Rủi ro chính, không phải BM25.
⇒ Hệ quả 3: danh sách thread (thread browser) gần như vô nghĩa — drawer đã có `ChatTabBar` (`ChatTabBar.tsx:30-39`), team chỉ có **một** thread (`teamTranscriptRepo.ts:89-96`), game cũng chỉ **một** thread (`game:<teamId>`) chia kênh bằng attribution.

**Khuyến nghị (Q1a): "history view" = ô tìm trên transcript đang hiển thị.**

*Drawer + team (1 component dùng chung):*
- Component mới `src/components/ai/TranscriptSearchBar.tsx` (~60–80 dòng) — input + đếm kết quả + ↑/↓ + "xoá lọc".
- Đặt trong `ChatMessageList` (header của list) ⇒ tự phủ **cả hai** shell, không phải `ChatHeader` (shell-specific).
- Lọc trên `messages` **đã có trong props** — **không** đọc DB. Thêm `O(1)` (một mảng index).
- Cuộn/đánh dấu: tái dùng `targetMessageRef` + deeplink scroll đã có (`ChatMessageList.tsx:158-176`); không viết cơ chế cuộn mới.
- Tái dùng thuật toán: `normalizeVietnamese` (`utils/bm25.ts:23`) + `includes` là đủ cho highlight; nếu cần xếp hạng thì import `rankBM25`/`extractRelevantSnippet` (`bm25.ts:52,143`). **Không** gọi `executeChatHistoryTool` — nó trả JSON string cho model (`chatHistoryTools.ts:82-114`), UI sẽ phải parse lại chính JSON của mình.

*Game — chọn một trong ba, đề xuất (b):*

| Phương án | Diff | Rủi ro | Kết luận |
|---|---|---|---|
| (a) Không search trong game | 0 | Người dùng game phải tự cuộn; tool `search_chat_history` vẫn chạy cho **model** nên ca "hỏi lại chi tiết cũ" vẫn được — chỉ thiếu affordance thủ công | Chấp nhận được; rẻ nhất |
| **(b) Search riêng, trong kênh đang chọn** | ~50–70 dòng trong `AIOfficeGame` (input + `useMemo` filter trên `chatHistory[chatChannel]` đã có trong RAM) + vài dòng CSS | Thấp. Hợp ngữ nghĩa: kênh là đơn vị người dùng đang nhìn. **Không** nhảy kênh tự động — kết quả chỉ trong kênh hiện tại, và nói rõ bằng nhãn "trong kênh: <tên>" | **Đề xuất** |
| (c) Refactor game sang `ChatMessageList` trước rồi dùng chung | **Lớn**: phải giữ per-channel projection, `chatAuthor` avatar/màu (`:2803`), `MarkdownContentRenderer` thay `ChatMessageBubble`, `role="log" aria-live` (không được để live region đọc lại cả transcript), và bỏ key theo index; cộng test `aiOfficeGameUx/V4/V5`, `aiOfficeGameChat`, `aiOfficeGameFlowV3` đang khoá DOM hiện tại | Cao cho Phase 3, và **không** cần để làm search | **Tách task riêng.** Không gộp: mục tiêu Phase 3 là hành vi, không phải hợp nhất renderer. Nếu refactor thì nó là điều kiện tiên quyết của "một renderer duy nhất", không phải của "có search" |

*Vì sao (b) chứ không "search tất cả kênh":* nhảy kênh tự động khiến kết quả và màn hình lệch nhau, và kênh hiện tại là ngữ cảnh người dùng chọn. Nếu sau này cần tìm xuyên kênh thì đó là **ô tìm trong toàn thread** — nhưng lúc đó phải đọc lại DB (projection per-channel không đủ), tức đúng cái Q1b mô tả. Để backlog.

**Nếu sếp chọn Q1b (panel lịch sử paged thật)** thì thiết kế tối thiểu, theo đúng thứ tự:
1. Thêm `seq` vào `ChatMessage` (`types/models.ts:332-369`) + index `[threadId+seq]` (`schema.ts:65`) ⇒ `SCHEMA_V34` (`schema.ts:229-233`), **payload + index**, không upgrade hook.
2. `seq` phải được cấp **trong cùng transaction** với insert, ở **mọi** writer: `chatRepo.saveMessage` (`chatRepo.ts:153`), `teamTranscriptRepo` 5 site (`:175, :250, :313, :441, :470`) và restore (`services/backup/restoreBackup.ts:206-234` — dựng lại seq khi import, cùng luật đã dùng cho `teamMessages`).
3. Backup: `BackupChatMessageRecordSchema` là `z.object` thường (`backupSchemas.ts:311`) ⇒ key không khai báo bị **strip im lặng**; phải khai báo `seq` optional thì round-trip mới giữ. Không bump `BACKUP_SCHEMA_VERSION` (field optional, không đổi nghĩa — đúng luật ở `backupSchemas.ts:930-943`).
4. Reader paged: `readChatPage(threadId, afterSeq, limit)` theo đúng khuôn `readMessagesAfter` (`teamEventLog.ts:242-256`).
5. **Chỉ khi** 1–4 xong mới làm panel; và panel vẫn là "tìm + nhảy tới", không phải bản sao transcript.

Chi phí so sánh: Q1a ~60 dòng, 0 schema, 0 writer; Q1b ~6 writer + 1 schema version + 1 backup schema + restore rebuild. **Đề xuất Q1a.**

### 3.3 Verify

Q1a:
```
npx vitest run src/components/ai/__tests__/ChatMessageList.test.tsx tests/ai/AiChatWidget.test.tsx
npx tsc --noEmit
```
Test mới `src/components/ai/__tests__/TranscriptSearchBar.test.tsx` (jsdom):
- gõ từ khoá ⇒ chỉ row khớp được đánh dấu, đếm đúng;
- ↑/↓ di chuyển target, không scroll khi rỗng;
- xoá lọc ⇒ mọi row hiện lại;
- **không** gọi `getMessagesByThreadId` lần thứ hai: `vi.spyOn(chatRepo,'getMessagesByThreadId')` = 0 lần sau khi gõ.

Game (phương án b) — `src/components/ai/__tests__/aiOfficeGameChatSearch.test.ts`:
- gõ từ khoá ⇒ chỉ tin trong **kênh đang chọn** khớp; đổi kênh ⇒ kết quả tính lại, **không** tự đổi kênh;
- 0 kết quả ⇒ nhãn rỗng đúng tiếng Việt, không crash;
- kênh có 0 tin ⇒ không render ô tìm.

Q1b (nếu chọn): `tests/db/schemaV34Migration.test.ts` (khuôn `schemaV33Migration.test.ts`) + `tests/services/ai/chatRepoSeq.test.ts` cho 6 writer + `tests/services/backup/validateBackup.test.ts` thêm ca round-trip `seq`.

---

## 4. P1 (schema) + P3 (badge) — Seen / cursor

### 4.1 ĐÃ CÓ

| Thành phần | Bằng chứng |
|---|---|
| Bảng cursor team: `'id, [teamId+participantId]'` | `schema.ts:165`; table decl `db/index.ts:122` |
| Kiểu `TeamReadCursor` (`lastSeq`, `updatedAt` = seen-at) | `types/teamChat.ts:74-83`; `cursorId` `:92-95` |
| Advance **một chiều** (replay không "un-read") | `teamEventLog.ts:286-312` |
| `getCursor` mặc định `lastSeq: 0` | `teamEventLog.ts:265-282` |
| `seenBy` = ai đã đọc (trừ tác giả) | `teamEventLog.ts:316-330` |
| `deliveryStateFor` | `teamEventLog.ts:332-338` |
| UI team: unread, firstUnread, lastRead, seenStates, addressedTo, `onMessageRead` | `TeamWorkspace.tsx:521-610, 666-695` |
| `ChatMessageList` đã có sẵn toàn bộ prop read-tracking (messageId-based) | `ChatMessageList.tsx:56-72, 140, 218-235` |
| Backup round-trip cursor team (clamp `lastSeq` khi restore) | `restoreBackup.ts:206-215`; validate `validateBackup.ts:282` |
| SQLite flush cursor team | `localSqlitePersistence.ts:41` |

### 4.2 Drawer: KHÔNG cần cursor (kết luận, ghi rõ để người sau không thêm)

Drawer chỉ có user → assistant. Tin "đến" chỉ là phản hồi của chính lượt bạn vừa gửi; không có ai viết khi bạn không ở đó. `ChatMessageList` hỗ trợ `lastReadMessageId`/`onMessageRead` nhưng drawer **cố ý không truyền** (`AIChatDrawer.tsx:2482-2492` — `messageListExtensions` chỉ có scrollTrigger/grounded/clarify). Thêm cursor ở đây = thêm bảng, thêm cascade, thêm backup cho một badge không bao giờ hiện. **Không làm.**

### 4.3 Game: THIẾU — thiết kế tối thiểu

Giá trị thật: turn chạy nền khi modal đóng (`AIOfficeGame.tsx:712-720` — close chỉ `setChatOpen(false)`, turn tiếp tục), nên hàng mới có thể xuất hiện khi chat button đóng. Cần badge + "đọc tới đâu".

**Schema (bảng mới, additive):**

```ts
// schema.ts — SCHEMA_V34
export const SCHEMA_V34 = {
  ...SCHEMA_V33,
  // Cursor đọc cho thread chat KHÔNG thuộc team (hiện: game). Một row/thread.
  chatReadCursors: 'id, threadId',
} as const;
export const LATEST_SCHEMA_VERSION = 34;
```

```ts
// types/models.ts
/**
 * Vị trí đã đọc của một thread chat không-team. `id === threadId` (1 row/thread).
 * Dùng messageId, không dùng seq: `ChatMessageList` đã nói bằng messageId
 * (`lastReadMessageId`, `onMessageRead`) nên không cần thêm cột `seq` cho chatMessages.
 */
export interface ChatReadCursor {
  id: string;          // = threadId
  threadId: string;
  lastReadMessageId: string | null;   // null = chưa đọc gì
  updatedAt: string;
}
```

- **Ai ghi:** chỉ `AIOfficeGame` qua một hàm repo mới `advanceChatReadCursor(threadId, messageId, db)` trong `chatRepo.ts` (monotonic: nếu `messageId` mới **nằm sau** `lastReadMessageId` trong thứ tự `getMessagesByThreadId` thì mới ghi; ngược lại no-op — cùng tính chất `advanceCursor` `teamEventLog.ts:286`). Gọi khi `chatOpen` **và** log đang ở đáy (cùng luật 48px như `ChatMessageList.tsx:178-181`; game hiện **chưa có** phép đo này — thêm ~10 dòng vào `AIOfficeGame`).
- **Điều kiện tiên quyết nhỏ:** projection của game **đang bỏ `id`** (`AIOfficeGame.tsx:1020-1043` sinh `{ role, text, agentId }`, key React là `${channel}-${index}`). Phải thêm `id: row.id` vào cả nhánh user và agent. Không làm thì **không có** messageId để so cursor. Đây là 2 dòng, và cũng là thứ ô tìm của game (phương án Q1b) cần.
- **Ai đọc:** `AIOfficeGame` — `useLiveQuery(db.chatReadCursors.get(threadId))`; badge đếm trên **`chatHistory.broadcast`** (kênh duy nhất chứa mọi row của thread; các kênh directed là bản sao lọc nên đếm trên chúng sẽ nhân đôi). Đếm = số row sau `lastReadMessageId` và `role === 'agent'`. Không đọc DB lần hai.
- **Cascade:** `clearGameChatThread` (`aiOfficeGameFlow.ts:77`) xoá thread game ⇒ phải xoá cursor cùng transaction; `deleteTeam` cascade `['team:<id>', 'game:<id>']` (`aiTeamRepo.ts:551`) ⇒ xoá cursor của thread game đó.
- **Backup:** thêm bảng optional vào type `BackupEnvelope['tables']` + `exportBackup.ts` (site `:234, :298, :334`) + `validateBackup.ts` (site `:282`, `:923`) + `restoreBackup.ts` (`:49, :276, :295, :377`) + schema `BackupChatReadCursorRecordSchema` (`{ id: uuid, threadId: uuid, lastReadMessageId: uuid.optional()|nullable, updatedAt: string }`). **Không bump `BACKUP_SCHEMA_VERSION`**: bảng optional, v16 cũ vẫn restore (cursor bị xoá trắng, đúng nghĩa "chưa đọc").
- **SQLite:** thêm `'chatReadCursors'` vào `SQLITE_DOMAIN_TABLES` (`localSqlitePersistence.ts:14-41`) — nếu thiếu, Tauri reload mất cursor trong khi Dexie còn, hai nguồn lệch.

**Không** đụng `chatMessages` (không thêm `seq`) trừ khi sếp chọn Q1b — hai việc độc lập, đừng gộp.

### 4.4 P3 — badge UI

Nút mở chat game (`AIOfficeGame.tsx` ~`:2736` `{chatOpen && (` mở modal; opener là nút chat). Thêm `Badge count` quanh nút mở (`antd` `Badge` đã dùng ở `ChatTabToolbox.tsx:2`). Aria: badge phải có `aria-label` kiểu "3 tin chưa đọc" — badge số trần không đọc được bằng screen reader.

### 4.5 Verify

```
npx vitest run tests/db/schemaV34Migration.test.ts
npx vitest run src/components/ai/__tests__/clearGameThread.test.ts src/components/ai/__tests__/aiOfficeGameFlowClear.test.ts
npx vitest run tests/services/backup/validateBackup.test.ts tests/services/backup/restoreBackup.test.ts
npx vitest run tests/services/localSqlitePersistence.test.ts
npx tsc --noEmit
```
Test mới:
- `tests/db/schemaV34Migration.test.ts` — mở DB mới ⇒ `db.verno === LATEST_SCHEMA_VERSION`; ghi/đọc `chatReadCursors` được; **không** assert literal 34 (bài học `schemaV33Migration.test.ts:1-10`).
- `tests/services/ai/chatReadCursor.test.ts` — monotonic (advance lùi ⇒ no-op); `lastReadMessageId` không tồn tại trong thread ⇒ no-op; xoá thread ⇒ cursor mất (cascade).
- `src/components/ai/__tests__/aiOfficeGameReadCursor.test.tsx` — projection game **giữ `id`** sau `refreshGameHistory` (điều kiện tiên quyết); badge đếm trên `broadcast` không nhân đôi khi có kênh directed.
- `tests/services/backup/*` — export→import round-trip giữ cursor; payload v16 **không** có bảng này vẫn validate; restore xoá cursor local trước khi ghi.

---

## 5. P1 (durability) + P2 (leak) — Background lifecycle

### 5.1 ĐÃ CÓ

| Cơ chế | Bằng chứng |
|---|---|
| Turn sống qua unmount; `releaseView` **không** abort | `conversationRuntimeRegistry.ts:471-476` |
| Drawer: unmount không abort (comment nói rõ) | `AIChatDrawer.tsx:1421-1425` |
| Game: đóng modal chỉ `setChatOpen(false)`, turn tiếp tục | `AIOfficeGame.tsx:712-720` |
| App exit: abort registry **rồi** dispose team, đúng thứ tự | `useTeamRunTeardown.ts:24-26`; pin cấu trúc `tests/ai/turnOwner.structure.test.ts` (c2) + hành vi `tests/ai/chatTurnTeardown.test.tsx:13`, `tests/hooks/useTeamRunTeardown.test.ts:44` |
| Flush SQLite trước khi đóng cửa sổ | `useLocalSqlitePersistence.ts:38-46` |
| Chỉ Stop/app-exit abort; `abortAll` cả hai tập | `ActiveAiTurnIndicator.tsx:317-318`, `conversationRuntimeRegistry.ts:481-484` |
| Team: turn bị cắt được suy ra từ row đã persist | `teamTranscriptRepo.ts:567` (`listInterruptedAssignments`), UI `TeamWorkspace.tsx:334-345` |

### 5.2 THIẾU-1 (P2) — game không bao giờ `releaseView`

`AIOfficeGame.tsx:387` gọi `registry.subscribeUiSignal(gameKey, 'game-modal', cb)`; `subscribeUiSignal` gọi `ensure(key, viewId)` (`conversationRuntimeRegistry.ts:455-461`) ⇒ **thêm** `'game-modal'` vào `entry.views`. Grep `releaseView` trong `AIOfficeGame.tsx` = **0 hit**. Comment ở `closeChatModal` (`:713`) nói "releases the view only" nhưng code không release.

Hệ quả: `viewsOf(key)` luôn chứa `game-modal` kể cả sau khi clear/xoá thread; mọi logic eviction tương lai dựa trên `views` sẽ sai. Hiện chưa có eviction (`:473-476` `ponytail`) nên là **LOW**, không phải rò rỉ bộ nhớ vô hạn (Set).

Sửa tối thiểu: một `useEffect` trong `AIOfficeGame` release view khi `chatOpen` chuyển `false`, và khi unmount/release với `gameKey` hiện tại. **Không** abort (đúng lifecycle rule).

### 5.3 THIẾU-2 (P1) — `checkpoint` là field chết ⇒ restart không phân biệt được turn bị cắt

`ChatTab.checkpoint` tồn tại trong model (`types/models.ts:279-295`), trong backup (`backupSchemas.ts:251`, export `exportBackup.ts:171`) — nhưng **không ai ghi** (`updateChatTab` nhận `checkpoint` trong patch `chatTabRepo.ts:162`, 0 caller production). UI "turn bị gián đoạn" chỉ đọc trạng thái **runtime**: `AIChatDrawer.tsx:2500` `activeRuntime?.status === 'interrupted'`.

⇒ Sau khi tắt app giữa turn (đúng đường `abortAllChatTurns('app-exit')` `useTeamRunTeardown.ts:25`): runtime biến mất, row user đã persist, **không có** row assistant, **không có** dấu vết nào ⇒ người dùng thấy hội thoại "lửng" như thể model không trả lời. Team đã giải quyết ca này (`listInterruptedAssignments`); drawer/game thì chưa.

Thiết kế tối thiểu (không thêm bảng):
- Ghi checkpoint ở **send path** của drawer: `updateChatTab(turnTabId, { checkpoint: { requestId: clientTurnId, step: 'streaming', startedAt, status: 'interrupted' } })` **trước** `registry.submit`, và **xoá** (`checkpoint: undefined`) khi outcome terminal.
- Đọc: `tabStatuses` (`AIChatDrawer.tsx:1360-1371`) hiện lấy runtime trước, fallback `tabRuntimes.get(t.id)?.status ?? 'idle'`. Thêm nhánh fallback cuối: `tab.checkpoint?.status === 'interrupted' && !rt` ⇒ `'interrupted'`.
- Game: **không** làm cùng lúc — game thread không có bảng tab. Nếu sếp muốn, cách rẻ là dùng `chatReadCursors` vừa thêm? Không — sai ngữ nghĩa. Để backlog, ghi trần.

Trần ghi rõ: checkpoint chỉ phân biệt "có turn bị cắt", **không** resume được (không có nửa transcript của assistant để nối). Đừng hứa resume.

### 5.4 Verify

```
npx vitest run tests/ai/conversationRuntimeRegistry.test.ts
npx vitest run tests/ai/chatTurnTeardown.test.tsx tests/hooks/useTeamRunTeardown.test.ts
npx vitest run tests/ai/AIChatDrawerAbortCommit.test.tsx tests/ai/AIChatDrawer.test.tsx
npx vitest run src/components/ai/__tests__/aiOfficeGameChat.test.ts
```
Test mới:
- `tests/components/ai/gameViewRelease.test.tsx` — mount game có thread, đóng chat modal, `registry.viewsOf(gameChatKey(threadId))` (**không** còn `game-modal`) và `peek(...).isRunning()` vẫn phản ánh turn đang chạy (không abort).
- `tests/ai/chatTabCheckpoint.test.tsx` — gửi turn, kill bằng `abortAllChatTurns('app-exit')`, unmount drawer, remount ⇒ tab có badge `interrupted`; gửi turn hoàn tất ⇒ `checkpoint === undefined`; **không** row assistant nào bị tạo giả.

---

## 6. P0 — DLP gate trước `saveMessage`: ĐÃ XONG, chỉ pin

Không thiết kế lại. Bằng chứng:

| Điều | Bằng chứng |
|---|---|
| Gate chạy ở **repository boundary**, trước khi row tồn tại | `chatRepo.saveMessage` `chatRepo.ts:116-123` |
| Gate phủ `content` + `generatedFiles[].content` + `grounding` | `sanitizeChatRow` `dlp/chatDlp.ts:184` |
| Update grounding cũng gate | `chatRepo.ts:185` `sanitizeGrounding`; là cửa duy nhất (grep `chatMessages.update` ngoài repo: chỉ 2 chỗ metadata `teamRunCoordinator.ts:1451,1944`) |
| Team log cũng gate, dùng **cùng chuỗi** cho chat row và log row | `teamTranscriptRepo.ts:433` (`maskChatText` tại `insertReportMessage`); test `tests/services/ai/teamDlpGate.test.ts:63` |
| `supersedeTeamMessage` không mask lại (row đã mask) | `teamTranscriptRepo.ts:468-470` + comment |
| Không ai viết thẳng ⇒ test cấu trúc allowlist | `tests/services/ai/chatDlp.structure.test.ts:17-35` |
| Backup không mang secret khỏi settings | `exportBackup.ts:52-65` `isSafeBackupSetting` |

**Việc duy nhất của Phase 3 ở mục này:** chạy lại `tests/services/ai/chatDlp.structure.test.ts` + `tests/services/ai/teamDlpGate.test.ts` sau **mỗi** commit Phase 3 (bảng mới `chatReadCursors` không chứa text nên không vào `TEXT_TABLES`; nếu ai thêm cột text vào đó thì test phải bắt — khi đó mới khai báo).

---

## 7. P2 — UAT automatic: LLM thật + Oracle thật

### 7.1 ĐÃ CÓ

- Harness: `.planning/quick/261130-q5y-…/uat/lib.mjs` — `launch/seed/sendDrawer`, `pageErrors` capture, comment policy model.
- Gate model: `.workspace/automation-tester/scripts/gateway-check.mjs` — chỉ `cc-high` → `deepseek-v4.1-flash` được duyệt; alias khác **phải** fail.
- Khuôn UAT cho history tool: `t13-tools-queue.mjs` (chạy `executeChatHistoryTool` **thật** trong page, hai thread cùng `entityId`).
- Khuôn DLP: `t10-dlp-persist.mjs`, `t12-dlp-exact.mjs`.

### 7.2 THIẾU

**U1 — two-way routing với LLM thật (không kịch bản).**
Kịch bản: gửi cho lead "hỏi An xem luồng đối soát có vấn đề gì"; assert trên **DB đã persist** (không phải text UI): có row `from: lead, to: [an]`, có row `from: an, to: [lead]` (report hoặc `send_message`), và **chat row cùng id** cho cả hai. Rồi assert câu trả lời cuối của lead nhắc nội dung An trả lời (đọc từ DB, không so khớp văn xuôi tuyệt đối).
Đặt: `.planning/quick/261201-t2a-…/uat/p3-routing.mjs`, ghi `uat/p3-routing.json`.

**U2 — history search trên cả 3 shell với LLM thật (mức TOOL, không phải UI).**
Một thread dài (seed 3 000 ký tự), hỏi một chi tiết nằm sâu; assert model gọi `search_chat_history`/`read_chat_turn` (đọc `toolEvents` đã persist hoặc debug log) **và** trả đúng chi tiết. Lặp cho drawer / game / team (team dùng `search_team_history`). Mức này **đã** chạy được ở HEAD cho cả 3 (`chatTurnTools.ts:207`, `aiOrchestratorLoop.ts:64`); U2 là bằng chứng end-to-end, không phải chứng minh bề mặt UI.

**U3 — Oracle thật.** Chặn bởi Q3 (§8). Script phải: đọc credential từ nguồn ngoài repo, **không** in ra log, và assert raw output Oracle **không** xuất hiện trong `chatMessages.content` hay backup (đúng DLP). Khuôn đã có (`t10-dlp-persist.mjs:18-19,123-129`).

**Verify**
```
Q5Y_MODEL=cc-high Q5Y_EXPECT_MODEL=deepseek-v4.1-flash \
  node .workspace/automation-tester/scripts/gateway-check.mjs
node .planning/quick/261201-t2a-unified-engine-task2-adapter-tool-parity/uat/p3-routing.mjs
```
Điều kiện fail-fast: `pageErrors` khác rỗng ⇒ đỏ, không đọc tiếp kết quả.

---

## 8. Câu hỏi cần sếp quyết (chốt trước khi code P1)

**Q1 — "History view" là gì?**
(a) *Đề xuất:* ô tìm trên transcript đang hiển thị — **một** component cho drawer+team (đặt trong `ChatMessageList`), **một** ô riêng nhỏ cho game (per-channel). 0 schema, không đọc DB thêm ở cả hai. Tổng ~110–150 dòng cho cả hai bề mặt, không phải "60 dòng dùng chung 3 shell".
(b) Panel lịch sử có phân trang thật (tìm xuyên kênh/thread): cần thêm `seq` + index + sửa 6 writer + restore rebuild + backup schema (~lớn hơn 10×).
(c) Danh sách thread (thread browser): *không đề xuất* — drawer đã có tab bar, game/team chỉ 1 thread.
(d) Refactor game sang `ChatMessageList` rồi dùng chung: **tách task riêng** (§3.2 bảng (c)) — không phải điều kiện của Phase 3.

**Q2 — Badge "chưa đọc" ở đâu?**
(a) *Đề xuất:* chỉ nút mở chat của game (nơi duy nhất có turn chạy nền khi bề mặt đóng).
(b) Thêm cả badge trên nút AI chat toàn cục cho team.
(c) Không làm badge, chỉ làm cursor (không có UI thì cursor vô dụng — không đề xuất).

**Q3 — Oracle cho UAT.** `~/.taskmate/telegram-bridge/secrets.json` **không tồn tại** trên máy này, nên không có nguồn credential nào tôi được phép dùng. Cần: tên profile Oracle (id/name trong `oracleConnections`) + xác nhận đường SSH đó đang sống. **Không** paste connection string vào planning/commit.

**Q4 — "two-way routing trên 3 shell" có bao gồm "click agent trong game → mở chat team trong drawer"?**
Đây là §6.3 của `task4-design.md` (đã hoãn, `chatScopeForAgent` `aiOfficeGameModel.ts:398-404` có 0 caller). *Đề xuất:* vẫn hoãn — nó là feature mới (drawer phải render turn do coordinator sở hữu), không phải Phase 3.

---

## 9. Thứ tự thi công + điều kiện dừng

**Thứ tự (chốt sau khi sếp trả lời §8):**

1. **P2-routing** (§2.2 T1/T2/T3) — chỉ test, không sửa `src`, xanh trước để chứng minh nền đúng.
2. **P2-leak** (§5.2 game `releaseView`) — 1 effect, kèm test.
3. **P1-durability** (§5.3 `checkpoint`) — drawer only; game để backlog.
4. **P1-cursor** (§4.3 `chatReadCursors`) — **trước hết** thêm `id` vào projection game (`AIOfficeGame.tsx:1020-1043`, 2 dòng) + test giữ `id`; rồi schema V34 + cascade + backup + SQLite, **một commit**, không bật badge trước khi có cursor.
5. **P3-badge** (§4.4).
6. **History view drawer+team** (`TranscriptSearchBar` trong `ChatMessageList`) — theo Q1a.
7. **History view game** (ô tìm per-channel) — dùng `id` đã thêm ở bước 4.
8. **UAT U1–U3** (§7) — sau cùng, trên archive sạch.

**Điều kiện dừng — báo coordinator, không tự mở rộng:**
- Nếu implement-worker thấy đường **hợp lệ** nào khiến drawer/game phải render turn do team coordinator sở hữu ⇒ dừng (mở lại `task4-design.md` §6.2/§6.3, đó là feature mới).
- Nếu nhận ra game **cần** bề mặt chat dùng chung (thay vì ô tìm riêng) để Phase 3 đạt yêu cầu ⇒ dừng, đó là task refactor renderer (§3.2 bảng (c)), không gộp vào wave này.
- Nếu vì Q1b mà phải sửa **quá 6 writer** `chatMessages` hoặc thấy writer thứ 10 ⇒ dừng, quay lại Q1a.
- Nếu restore backup làm **mất** cursor/seq của dữ liệu cũ theo cách không suy ra được ⇒ dừng (data safety).
- Nếu thêm consumer mới của `conversationRuntimeRegistry` ⇒ **phải** thêm vào `ALLOWED` (`tests/ai/turnOwner.structure.test.ts:38-48`) cùng commit, và ghi lý do — không nới allowlist im lặng.

### 9.1 Trạng thái thi công (cập nhật 2026-12-01)

Mốc: `111222d8..61ee65f9` trên nhánh `pre-v1.6-baseline` (bước 2 → bước 7 + vá). Các commit trước `111222d8` ghi riêng trong bảng.

| # | Bước | Trạng thái | Commit |
|---|---|---|---|
| 1 | P2-routing (chỉ test T1/T2/T3) | **XONG** (test-only, không sửa `src`) | `2c8e0619` |
| 2 | P2-leak — game `releaseView` | **XONG** (`gameModalViewAlias` + 5 case) | `111222d8` |
| 3 | P1-durability — `ChatTab.checkpoint` | **XONG** (`AIChatDrawer` + `tabStatuses`) | `15b7e635`, dọn ở `2cc963cb` |
| 4a | `id?` vào projection game | **XONG** | `540ab882` |
| 4b | Cursor đọc trong `settings` KV | **XONG** (không dùng bảng V34 — §11.1) | `deae3f34` |
| 5 | P3-badge + ghi vị trí đọc | **XONG** (`useGameChatUnread`, `Badge`) | `c0895a53` |
| 6 | `TranscriptSearchBar` drawer+team | **XONG** (Q1a, controlled) | `16e7fb14` |
| 7 | Ô tìm per-channel trong game | **XONG** (Q1b, tái dùng cùng component) | `6bc31fd3` |
| — | Tự rà diff, vá 3 lỗi + unhandled rejection | **XONG** | `6a0b4d0b`, `d717e8f0`, `97ac3458` |
| — | Comment deps cố ý của effect mở modal | **XONG** | `61ee65f9` |
| 8 | UAT U1–U3 | **CHƯA** — cần export sạch, đĩa hiện ~2.4 GiB | — |

**Ngoài kế hoạch, đã làm và đã đo:**
- `RefusedSendError`: đóng lỗ test còn hở (composer giữ nháp khi bị từ chối) — `60563c2d`, `54c1fb10`, `a2962fc8`; test `tests/ai/sendRefusalDraft.test.tsx`.
- Game trước đây **không có** nút mở kênh `broadcast` (chỉ badge 3D per-agent đi thẳng kênh directed) ⇒ bước 5 thêm nút "💬 Chat". Q2a không chỉ định nút nào tồn tại; nếu sếp muốn chỗ khác thì đổi dễ (~10 dòng).

**Vì sao 4b không dùng bảng V34** (§11.1 đã đo): `settings` đã round-trip backup (`isSafeBackupSetting`) và đã mirror SQLite (`SQLITE_LOCAL_TABLES`), nên cursor ở đó = 0 schema + 0 Rust allowlist. Giá phải trả: không cascade tự động ⇒ đã thêm 2 chỗ xoá tường minh (`clearGameChatThread`, `deleteTeam`) + test cho cả hai.

**8 ca test đỏ pre-existing** (đo lại trên export `git archive HEAD` thuần, cùng tên, cùng số):
`AIChatDrawerGroundedWiring > repeated clicks while the follow-up turn is pending`,
`AIChatDrawerIsolation > queues a send behind a parked approval`,
`knowledgeLinkTools` ×3,
`aiOfficeGameAssignment > 768: phase board chiếm side`,
`aiOfficeGameReviewFix > result card dùng class đúng`,
`referencedFilesPrompt > carries the SVG fallback`.
Không ca nào liên quan Phase 3; coordinator đã kiểm độc lập 4/8 ở baseline.

**Chạy trên archive sạch**, không trên working tree: `src/components/ui/form.tsx` vẫn là WIP của session khác (import `./native/classNames` + `./openidea/Input.module.css` không tồn tại). Recipe đo 92/92 ở `task4-design.md` §7.

---

## 10. Bảng verify gộp (chạy scoped, KHÔNG full suite)

| Bước | Lệnh |
|---|---|
| Routing (test) | `npx vitest run tests/services/ai/office/teamRunCoordinator.test.ts -t "send_message"` |
| Owner/structure | `npx vitest run tests/ai/turnOwner.structure.test.ts tests/ai/turnOwner.test.ts tests/ai/turnOwnerGuard.test.tsx` |
| DLP pin | `npx vitest run tests/services/ai/chatDlp.structure.test.ts tests/services/ai/teamDlpGate.test.ts` |
| Schema V34 | `npx vitest run tests/db/schemaV34Migration.test.ts` |
| Cursor | `npx vitest run tests/services/ai/chatReadCursor.test.ts src/components/ai/__tests__/aiOfficeGameReadCursor.test.tsx` |
| Cascade/clear game | `npx vitest run src/components/ai/__tests__/clearGameThread.test.ts src/components/ai/__tests__/aiOfficeGameFlowClear.test.ts` |
| Backup | `npx vitest run tests/services/backup/validateBackup.test.ts tests/services/backup/restoreBackup.test.ts` |
| SQLite | `npx vitest run tests/services/localSqlitePersistence.test.ts` |
| Lifecycle | `npx vitest run tests/ai/conversationRuntimeRegistry.test.ts tests/ai/chatTurnTeardown.test.tsx tests/hooks/useTeamRunTeardown.test.ts` |
| Lifecycle UI | `npx vitest run tests/components/ai/gameViewRelease.test.tsx tests/ai/chatTabCheckpoint.test.tsx` |
| History UI (Q1a, drawer+team) | `npx vitest run src/components/ai/__tests__/TranscriptSearchBar.test.tsx src/components/ai/__tests__/ChatMessageList.test.tsx tests/ai/AiChatWidget.test.tsx` |
| History UI (Q1a, game) | `npx vitest run src/components/ai/__tests__/aiOfficeGameChatSearch.test.ts` |
| Kiểu | `npx tsc --noEmit` (lỗi `form.tsx` là foreign, bỏ qua) |
| Lint | `npx eslint src/components/ai src/db/repositories src/services/ai` |
| UAT | `gateway-check.mjs` rồi `uat/p3-routing.mjs` |

Đỏ ở nhóm nào ⇒ dừng nhóm đó, **không** "sửa test cho xanh".

---

## 11. Rà trước thi công (Rev 2, implement-level)

Đo trên HEAD `3329ed9e` bằng grep. Mỗi mục nêu **cái gì sẽ vỡ** và **phải sửa ở đâu**.

### 11.1 `chatReadCursors` — khuôn `teamReadCursors` dùng được, nhưng **thiếu 4 dây** nếu chỉ thêm Dexie

Tiền lệ team đã đủ dây (đây là danh sách phải copy, không phải chỉ bảng):

| Dây | Team | Ghi chú cho game |
|---|---|---|
| Dexie schema | `schema.ts:165` | thêm `chatReadCursors` vào `SCHEMA_V34` |
| Table decl | `db/index.ts:122` | — |
| Model | `types/teamChat.ts:74-83` | mới `ChatReadCursor` |
| Backup type | `types/backup.ts:84,120` | **`BackupTableData` không có index signature** ⇒ thêm field vào type, nếu không `tsc` đỏ |
| Export/restore/validate | `exportBackup.ts:225,262,323,359` · `restoreBackup.ts:60,176,206,235,276,295,368` · `validateBackup.ts:282,566,580,923,958` | ~11 site |
| **SQLite mirror** | `localSqlitePersistence.ts:39` | **không có trong `SQLITE_DOMAIN_TABLES` ⇒ Dexie có cursor, Tauri reload mất** |
| **Rust allowlist** | `src-tauri/src/sqlite_persistence.rs:6-35` | thiếu `"chatReadCursors"` ⇒ native writer trả `SQLITE_INVALID_TABLE` (`:63-67`) **và** `tests/db/tableListParity.test.ts` đỏ (TS ⊆ Rust) |
| Cascade | `aiTeamRepo.ts:530,568` · `aiOfficeGameFlow.ts:102-106` (`filter(row => row.teamId===teamId).delete()`) | game keyed theo thread ⇒ xoá theo `threadId`, phải tra thread trước |
| Notification badge | `useTeamChatNotifications.ts:43` · `AiOfficeExplorer.tsx:44` | mirror cho game nếu muốn badge ngoài shell |

**Khác chỗ nào:** cursor team là `lastSeq` (số) vì `teamMessages` có `seq` (`types/teamChat.ts:47`); `chatMessages` **không có `seq`** (`schema.ts:65`). Vì vậy kiểm tra monotonic bằng "messageId nằm sau" bắt buộc **đọc lại thread** mỗi lần ghi ⇒ đúng cái chi phí §3.2 muốn tránh. Sửa: lưu thêm `lastReadAt` (= `createdAt` của row, có sẵn) và so `(createdAt, id)` — không cần scan.

**Đề nghị thẳng (rủi ro > giá trị):** nếu chỉ cần **badge**, không cần bảng mới. Dùng `settings` KV `game_chat_last_read:<threadId>` — `settings` **đã** trong `SQLITE_LOCAL_TABLES` (`localSqlitePersistence.ts:42`), **đã** round-trip backup tự động (`isSafeBackupSetting` `exportBackup.ts:52-65` cho qua), **không** đụng Rust, **không** bump schema. Đánh đổi: không index theo teamId ⇒ mồ côi khi `deleteTeam` (phải xoá tay ở `aiTeamRepo.ts:568` cạnh dòng team cursor) và không query được "mọi thread chưa đọc". Với 1 thread/team thì đánh đổi này rẻ hơn 9 dây trên. **Đề nghị: dùng settings KV; chỉ lên bảng riêng khi có >1 thread không-team cần cursor.**

### 11.2 Thêm `id` vào projection game — **không test nào khoá shape**, nhưng có 3 producer khác

Grep thật, kết quả:

- **Không có test nào render `AIOfficeGame`**: `grep "<AIOfficeGame"` chỉ ra `EditorArea.tsx:756` (production). Không test file nào import component này.
- `src/components/ai/__tests__/aiOfficeGameChat.test.ts:69` — `history: [] as Array<{role,text}>` là fixture của test khác, **không** phải projection; không assert `toEqual` trên row.
- `aiOfficeGameUx.test.ts:91-92,133` — chỉ `result.map(m => m.agentId)` / `.map(m => m.text)`; thêm trường không đỏ.
- **Không** có `toEqual`/`toStrictEqual` nào so cả row projection.

⇒ "~2 dòng" đúng về mặt test, **sai về mặt type**, vì có 3 producer khác cùng shape:

| Producer | Dòng | Có `id` không |
|---|---|---|
| `refreshGameHistory` (DB) | `AIOfficeGame.tsx:1020-1043` | thêm được |
| `attributeBroadcastReply` | `aiOfficeGameModel.ts:463-467` | **không có**, và 0 caller production (chỉ test) |
| `compactChatHistory` generic | `aiOfficeGameModel.ts:425` | ràng buộc `T extends {role,text,agentId?}` |

⇒ Nên khai báo **`id?: string` optional** (không phải required). Khi đó `attributeBroadcastReply` không phải sửa, `compactChatHistory` vẫn nhận, và code cursor chỉ cần bỏ qua row thiếu `id`. Nếu để required thì phải sửa cả `attributeBroadcastReply` + type ở `:354`/`:1020`.

Thêm: key React đang là `` `${channel}-${index}` `` (`:2806`) — đổi sang `message.id ?? index` là tuỳ chọn, giảm remount; không bắt buộc cho cursor.

### 11.3 `TranscriptSearchBar` trong `ChatMessageList` — **không vỡ test**, nhưng vỡ **scroll math**

Grep test khoá structure:

- `ChatMessageList.test.tsx:107-108` chỉ pin `[data-chat-message-id]` ở row (`.closest`), không pin root.
- `aiChatUiEnhancements.test.tsx:90` `container.firstChild` là **`ChatInputBar`** (một `it` riêng), không phải list.
- `standaloneAttachmentPersistence.test.tsx:140` render list rồi `getByText` — không cấu trúc.
- Không test nào pin `overflowY`/`scrollTop`/`scrollHeight` của list.

⇒ Test: **an toàn**. Rủi ro thật nằm ở code:

- **Root của `ChatMessageList` CHÍNH LÀ scroll container** (`:283-303`, `ref={containerRef}` + `overflowY:'auto'`), và `IntersectionObserver` dùng `root` đó để bắt `[data-chat-message-id]` (`:271`). Chèn input **vào trong** root ⇒ input thành "row" bị observe, `scrollTop` math lệch, và empty-state `margin:'auto'` (`:306`) căn giữa cả input.
- Vì vậy phải render search bar **ngoài** root ⇒ cần thêm wrapper. Cách rẻ nhất và không đụng cấu trúc list: đặt ở `AiChatWidget.tsx` ngay trước `<ChatMessageList>` (chỗ `{headerSlot}` `:487` đã là khuôn), rồi truyền state xuống list qua prop `searchQuery` optional. Cả drawer và team tự có, **0 thay đổi** `ChatMessageList` root.

### 11.4 Kết luận "nên hoãn gì"

| Bước | Đề nghị | Lý do |
|---|---|---|
| 1–3 (đã giao) | giữ | test-only + 1 effect + 1 field; rủi ro thấp |
| 4 cursor (bảng V34) | **hạ xuống settings KV** (§11.1) | 9 dây vs 0 dây cho cùng một badge; bảng riêng chỉ đáng khi >1 thread không-team |
| 4b `id` optional (§11.2) | làm cùng lúc, không phụ thuộc bảng | 2 dòng + type optional |
| 5 badge | giữ, sau 4b | — |
| 6 search drawer+team qua `AiChatWidget` (§11.3) | giữ, **không** đặt trong `ChatMessageList` root | tránh đụng scroll math |
| 7 search game | giữ | filter trên mảng đã có |

### 11.5 Revision log — Rev 3

| Nội dung |
|---|
| Thêm §11 rà implement-level sau khi deny/list Rev 2. Ba kết quả: (1) cursor game nên **hạ xuống settings KV** thay vì bảng V34 — `settings` đã round-trip backup + đã ở `SQLITE_LOCAL_TABLES`, tránh 9 dây gồm Rust allowlist; (2) thêm `id` vào projection game phải là **optional** vì `attributeBroadcastReply` (`aiOfficeGameModel.ts:463`) không có id và không nên sửa; không test nào khoá shape; (3) search bar **không** đặt trong root của `ChatMessageList` (root = scroll container + IntersectionObserver root, `:271`) ⇒ đặt ở `AiChatWidget` cạnh `{headerSlot}` `:487`. |

---

## 12. Checklist nghiệm thu (Rev 3)

Dùng khi implement-worker báo xong từng bước. Mỗi mục: **(A) phải đúng** — đọc code, không tin test xanh; **(B) mutation chứng minh** — sửa tạm để test đỏ, rồi revert; **(C) bẫy** — cái sẽ trông-đúng-mà-sai.

> Nguyên tắc: test xanh chỉ chứng minh *có* hành vi, không chứng minh *đúng* hành vi. Mutation ở (B) là thứ phân biệt hai cái đó.

### 12.1 Bước 1–2 — routing test (`employee→lead`, `employee→peer`) + cấu trúc

**(A) Phải đúng**

1. `T1` dùng `harness.employees[0].id` làm người gửi, `harness.lead.id` làm người nhận — **không** literal id. Employee gọi `executeToolFn('send_message', { to: [lead.id], content })` **trong script của `EMP_A_MODEL`** (`teamRunCoordinator.test.ts:307` `createHarness`, script map `:263`).
2. Assert **ba** thứ, không phải một: (i) log row `from=empA, to=[lead]` trong `teamMessages`; (ii) **chat row cùng `id`** trong `chatMessages` với `content` y hệt (dual-write, `teamRunCoordinator.ts:3502-3520`); (iii) lead thật sự chạy turn — script `LEAD_MODEL` được gọi **đúng 1 lần** và `options.messages.at(-1).content` chứa nội dung đó.
3. `T2` (peer): người gửi empA, nhận `harness.employees[1].id`; assert peer chạy turn **và** `LEAD_MODEL` **không** được gọi lần nào (đọc: empA phải *không* phải lead — `delegatedAgentIds` chỉ chặn lead, `:3493`).
4. `await waitForReady(harness.coordinator)` (`:259-260`, chờ `phase === 'ready'`) trước khi đọc DB — nếu không, test đọc giữa hai lượt và flake.
5. `T3` cấu trúc: `AIOfficeGame.tsx` không chứa `TeamRunCoordinator`/`coordinator.send`; `TeamWorkspace.tsx` không chứa `registry.submit`. Cả hai phải qua `stripComments` trước khi so (bài học `tests/ai/turnOwner.structure.test.ts:24-29`).

**(B) Mutation chứng minh**

| Sửa tạm | Test phải đỏ |
|---|---|
| `sendFromParticipant` → `return '{}'` trước `dualWriteTeamMessage` | T1, T2 |
| Xoá `claimLeadReply(logRow)` (`:3538`) | T1 (lead không bị đánh thức) |
| Đổi `to.includes(recipientId)` → bỏ qua lead | T1 |
| Thêm `import { … } from '…/conversationRuntimeRegistry'` vào 1 file `services/ai/office/` | T3 (e2) |

**(C) Bẫy**

- **Report ≠ `send_message`.** Employee→lead *đã có* đường report (`teamRunCoordinator.ts:1435-1460`) và đã có test (`reportReplyProjection.test.ts:141`). Nếu T1 xanh **mà không** gọi `send_message` trong script, nó đang chứng minh report, không chứng minh routing chat. Assert phải thấy `kind: 'chat'`, không phải `'report'`.
- **Lead tự trả lời chính mình.** `sendMessage` chặn `id === ctx.agentId` (`teamTools.ts:964-966`) — nếu test vô tình dùng cùng id, nó pass vì refusal chứ không vì routing.
- **Lead busy ⇒ `queued`, không `started`.** Nếu T1 await đúng lúc lead đang bận thì outcome là `queued`; phải `waitForReady` và assert outcome `started`, hoặc chấp nhận `queued` có drain sau. Assert outcome đúng cái mình định chứng minh.

### 12.2 Bước 2 (§5.2) — game `releaseView`

**(A) Phải đúng**

1. Effect release khi `chatOpen` → `false` **và** khi unmount, với `gameKey` tại thời điểm đó (không phải `gameKey` lúc mount — key đổi khi clear thread, `AIOfficeGame.tsx:382`).
2. **Không** gọi `registry.abort` trong effect đó (lifecycle rule: đóng surface chỉ release alias, `conversationRuntimeRegistry.ts:471-476`).
3. `subscribeUiSignal` (`:387`) vẫn còn — release view **không** được tháo subscription (chúng độc lập: `views` vs `signalListeners`, `:455-461`).

**(B) Mutation**

| Sửa tạm | Test phải đỏ |
|---|---|
| Đổi `releaseView` → `abort(gameKey,'user-stop')` | test "turn vẫn chạy sau khi đóng modal" |
| Bỏ `releaseView` khỏi effect | test `viewsOf(key)` không còn `'game-modal'` |

**(C) Bẫy**

- **`viewsOf` rỗng không có nghĩa đã release đúng.** `submit` (`:435`) và `retry` (`:433`) cũng `views.add`. Test phải assert **chính xác** `'game-modal'` không còn, không assert `length === 0`.
- **`peek(key)` vẫn trả runtime sau release** (`:425` trả `entry.runtime`), nên "entry còn sống" là đúng, không phải leak. Đừng dùng `peek` để chứng minh release.
- **`useSyncExternalStore` re-render sau release**: subscription còn sống thì listener vẫn chạy; test unmount phải `cleanup()` trước khi assert, nếu không danh sách `signalListeners` còn rác từ test trước.

### 12.3 Bước 3 (§5.3) — `checkpoint`

**(A) Phải đúng**

1. Ghi **trước** `registry.submit` (`AIChatDrawer.tsx:1849`) — không phải trong `.then`. Nếu ghi sau, app-exit giữa chừng để lại tab không có checkpoint ⇒ badge sai.
2. `requestId` phải là UUID hợp lệ: backup schema `z.strictObject({ requestId: uuidSchema, … })` (`backupSchemas.ts:251-256`). Dùng `clientTurnId` (`AIChatDrawer.tsx:1711` `crypto.randomUUID()`) — **không** dùng `chatMessages.id` hay `tabId`.
3. Xoá checkpoint khi outcome **terminal** — gồm cả `aborted`/`cancelled`, không chỉ `complete`. `.catch` hiện đã phân nhánh `RefusedSendError`/`isTurnAbortedError` (`:1866-1883`), checkpoint phải được xoá ở **mọi** nhánh, kể cả nhánh `return` sớm.
4. `tabStatuses` thêm nhánh fallback **sau** runtime, **trước** `'idle'`. Chỉ áp khi `!rt` — nếu áp cả khi có runtime, tab đang chạy sẽ hiện "gián đoạn".
   **ĐÍNH CHÍNH (2026-12-01, implement `15b7e635`):** bản đầu của mục này viết `tabRuntimes.get(t.id)?.status ?? (checkpoint ? 'interrupted' : 'idle')` — **SAI, badge sẽ không bao giờ hiện**. Remount seed mọi tab runtime thành `'idle'`, nên `??` không bao giờ chạy tới. Đúng phải là: checkpoint **thắng** `'idle'`, **thua** `processing`/`error`:
   ```ts
   const turnStatus = rt ? TURN_STATUS_TO_TAB[rt.getStatus()] : tabRuntimes.get(t.id)?.status;
   statuses[t.id] = turnStatus && turnStatus !== 'idle' ? turnStatus
     : (t.checkpoint?.status === 'interrupted' ? 'interrupted' : 'idle');
   ```
   Mutation: đổi về bản `??` ⇒ ca "remount thấy interrupted" đỏ.
5. `updateChatTab` ghi kèm `updatedAt` + bắn `notifyAIChatSync('tab_updated')` (`chatTabRepo.ts:170-174`) — và nó cũng update `chatThreads.updatedAt` cùng transaction (`:171`). **CHỐT (coordinator, 2026-12-01): dùng `updateChatTab`, không viết hàm ghi riêng.** Bằng chứng grep — không có hiệu ứng quan sát được:
   - Consumer duy nhất của `chatThreads` là đọc-một-row: `AIChatDrawer.tsx:934-935` (`.get` / `.where(scopeKey).first`), `AIOfficeGame.tsx:1130` (`.get`), `turnAdapter.ts:188,391` (`.get`), `aiOfficeGameFlow.ts:85-103` (đếm/delete), `cascadeRepo.ts:50-51,156` (delete). Không chỗ nào đọc `updatedAt` để quyết định gì.
   - Không UI nào sort theo `updatedAt`: `ChatTabBar` nhận `tabs` đã sắp bởi `listTabsByScope` → `.sortBy('order')` (`chatTabRepo.ts:73`) và `ordinaryTabs` → `a.order - b.order || createdAt` (`:20`).
   - `grep "orderBy('updatedAt')"` trên toàn `src` = **0 hit**.
   ⇒ Một đường ghi (`updateChatTab`) rẻ hơn hai. Trần ghi rõ: **nếu** sau này có thread browser sort theo `updatedAt`, chốt này phải xem lại.

**(B) Mutation**

| Sửa tạm | Test phải đỏ |
|---|---|
| Xoá `checkpoint:` khỏi `.then` terminal | test "remount sau app-exit thấy interrupted" |
| Ghi checkpoint bằng `tabId` thay `clientTurnId` | test backup validate (uuid) đỏ |
| Bỏ `!rt` khỏi nhánh fallback | test "tab đang chạy không hiện interrupted" |
| Đặt `checkpoint` **sau** `registry.submit` | test "abort ngay sau submit vẫn có checkpoint" |

**(C) Bẫy**

- **`ChatTab.status` đã là field chết** (model `types/models.ts:286-299`, backup `backupSchemas.ts:250`, nhưng **không ai ghi**: grep `status:` trong `chatTabRepo` = 0, `AIChatDrawer` chỉ ghi vào `tabRuntimes`, không vào DB). Đừng "tiện tay" ghi `status:'interrupted'` — hai field chết cạnh nhau khó phân biệt cái nào là nguồn. Chọn **một**: đề nghị `checkpoint.status` (đã có schema + đã round-trip backup).
- **Restore mang checkpoint cũ vào DB mới** (`restoreBackup.ts:392` `add(targetDb.chatTabs, tables.chatTabs)`). Nghĩa là import một backup có turn bị cắt ⇒ badge "gián đoạn" hiện ngay sau import. Đó là **đúng** (sự thật lịch sử), nhưng test import phải biết; nếu không sẽ tưởng là bug.
- **Checkpoint không resume được.** Không có nửa transcript assistant để nối. Bất kỳ code nào "tiếp tục turn" từ checkpoint là hiểu sai — nó chỉ để **báo**.
- **`turnStatusForPaint` đã có 'preparing'** (`tabTypes.ts:11-20`) và `TURN_STATUS_TO_TAB.aborted = 'idle'` (`AIChatDrawer.tsx:170`). Đừng map `aborted` → `interrupted` ở tầng này; Stop là hành vi người dùng, không phải gián đoạn.

### 12.4 Bước 4a — `id?: string` optional trong projection game

**(A)** Type ở `AIOfficeGame.tsx:354` **và** `:1020` phải cùng khai báo `id?: string`. `attributeBroadcastReply` (`aiOfficeGameModel.ts:463-467`) **không** sửa. `compactChatHistory` generic (`:425`) không đổi.
**(B)** Mutation: đổi `id?: string` → `id: string` ⇒ `tsc` phải đỏ ở `attributeBroadcastReply` call site / type. Đó là bằng chứng optional là bắt buộc.
**(C)** Bẫy: gán `id: row.id` cho nhánh **user** và **agent** cả hai — nếu chỉ gán một nhánh, cursor nhảy sai khi user gửi. Key React (`:2806`) đổi sang `message.id ?? index` là tuỳ chọn, không bắt buộc.

### 12.5 Bước 4b — settings KV cursor

**(A)** Key `game_chat_last_read:<threadId>`; value là `{ messageId, at }` hoặc `"<messageId>"` — chọn **một** và ghi trong code. So monotonic bằng `(createdAt, id)` của row trong thread (không scan cả bảng). Ghi trong transaction `rw` có `db.settings`.
**(B)** Mutation: bỏ so `(createdAt,id)` ⇒ advance lùi ⇒ test monotonic đỏ.
**(C)** Bẫy:
- **Cascade**: `clearGameChatThread` (`aiOfficeGameFlow.ts:77-94`) transaction chỉ có `[chatMessages, chatThreads]` — phải thêm `db.settings` vào mảng transaction **và** xoá key ở đó; `deleteTeam` (`aiTeamRepo.ts:520-540`) đã có `db.settings` trong transaction, chỉ cần thêm lệnh xoá. Quên ⇒ key mồ côi, và một team tạo lại trùng id sẽ "đã đọc" nhầm.
- **`isSafeBackupSetting`**: key đi qua được (không khớp hậu tố nhạy cảm) ⇒ cursor **có** vào backup. Đó là hành vi mong muốn; đừng thêm vào `UNSAFE_OR_EPHEMERAL_SETTING_KEYS` (`exportBackup.ts:12-40`) mà không nói.
- **`settings` là Local table trong SQLite** (`localSqlitePersistence.ts:42`), nên flush **có** chạy — nhưng chỉ khi đường ghi đi qua Dexie hook; nếu test gọi `db.settings.put` trực tiếp thì vẫn ổn, chỉ là không kiểm tra được mirror.

### 12.6 Bước 6–7 — `TranscriptSearchBar`

**(A)** Đặt ở `AiChatWidget.tsx` cạnh `{headerSlot}` (`:487`), **không** trong `ChatMessageList`. Truyền xuống list qua prop optional. Lọc trên `messages` prop; **không** gọi `getMessagesByThreadId` (`chatRepo.ts:190`). Game: filter `chatHistory[chatChannel]`; không tự đổi kênh.
**(B)** Mutation: chèn component vào trong root `ChatMessageList` (sau `:283`) ⇒ test scroll/`scrollIntoView` (`ChatMessageList.test.tsx:17-31`, `aiChatUiEnhancements.test.tsx:49-63`) phải đỏ hoặc hành vi scroll lệch. Nếu **không** đỏ thì test chưa đủ mạnh — ghi lại.
**(C)** Bẫy:
- **Root list là `IntersectionObserver` root** (`ChatMessageList.tsx:271`): thêm node con trong root khiến `querySelectorAll('[data-chat-message-id]')` không đổi, nhưng layout co lại ⇒ `reportAtBottom` (`:175-181`) đổi ngưỡng 48px. Test atBottom hiện có thể pass giả.
- **Game projection thiếu `id` cho row user** (nếu 12.4 chỉ gán agent) ⇒ search theo messageId hỏng im lặng.
- **High-light không được đổi `innerHTML`**: `renderSafeMarkdown` (`utils/markdown.ts`) đã sanitize; chèn `<mark>` bằng string là mở lại XSS. Dùng render prop/CSS, hoặc tách text node.

### 12.7 Checklist chung — chạy cho MỌI bước

| Kiểm | Cách |
|---|---|
| Không writer `chatMessages`/`teamMessages` mới | `npx vitest run tests/services/ai/chatDlp.structure.test.ts` — đỏ ⇒ writer mới chưa khai báo |
| Không consumer registry mới | `npx vitest run tests/ai/turnOwner.structure.test.ts` — đỏ ⇒ ALLOWED phải cập nhật cùng commit |
| Bảng SQLite ↔ Rust | `npx vitest run tests/db/tableListParity.test.ts` (chỉ khi bước đó chạm bảng domain) |
| `tsc` | `npx tsc --noEmit` — chỉ được có lỗi `src/components/ui/form.tsx` (foreign) |
| Không sửa test cho xanh | `git diff <commit>^ -- '*test*'` — mọi thay đổi test phải giải thích được bằng hành vi mới |

### 12.8 Điều kiện **trả lại** (không duyệt)

- Test xanh nhưng mutation (B) vẫn xanh ⇒ test vô nghĩa, trả lại.
- Assert dùng literal id thay `harness.*` ⇒ trả lại.
- Ghi cả `checkpoint` lẫn `ChatTab.status` ⇒ trả lại (hai nguồn).
- Search bar nằm trong root `ChatMessageList` ⇒ trả lại.
- Thêm bảng Dexie mà không đụng `localSqlitePersistence.ts` + `sqlite_persistence.rs` ⇒ trả lại ngay (Dexie/Tauri lệch, và `tableListParity` sẽ đỏ).

### 12.9 Revision log — Rev 4

| Nội dung |
|---|
| §12.3 (A)5 **chốt**: dùng `updateChatTab`, không viết hàm ghi riêng. Coordinator probe: không consumer nào đọc `chatThreads.updatedAt`, không UI nào sort theo nó (`listTabsByScope` → `.sortBy('order')` `chatTabRepo.ts:73`; `ordinaryTabs` → `order \|\| createdAt` `:20`), `grep "orderBy('updatedAt')"` = 0 hit. Tôi verify lại cả 3 bằng grep trước khi ghi. Trần: nếu có thread browser sort theo `updatedAt` thì xem lại. |
| §12.1 (C) report-vs-`send_message` được coordinator xác nhận là bẫy chính của bước 1 — giữ nguyên, không đổi. |
