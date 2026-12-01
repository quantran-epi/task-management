# Task 2 — ghi chú chuẩn bị (baseline trên `e211f5c4`)

Chưa bắt đầu rà (Task 2 chưa có commit). Đây là baseline để so khi `turnAdapter.ts`/`turnPrompt.ts` land.

## 1. R2-B1 — prelude DB read phải nằm trong `prepare(slot)`

Baseline hiện tại (drawer `AIChatDrawer.tsx:1589-1955`): mọi `await` DB/config **đã** nằm trong `prepareTurn`, với `raiseIfCancelled()` giữa các chặng:
`userRowPromise` → `getNineRouterApiKey`/`getNineRouterConfig` → `compactThreadContext` → `getMessagesByThreadId` → `routeIntent` → `getGlobalConventions` → `getTask/getChangeRequest/getSystem/notes` → `debugTurnRef` → `return request`.

Rủi ro khi tách: `turnAdapter` dựng request ở thân hàm (ngoài slot) ⇒ Stop không huỷ được, và `activePending` không giữ reference ⇒ race Task 1 tái phát. Khi rà: **mọi `await` DB phải nằm giữa `prepareTurn` và `return`**, và phải có `raiseIfCancelled()` (hoặc `slot.isCancelled()`) ngay trước `return`.

Đếm hiện tại: 7 lần `raiseIfCancelled()` trong `prepareTurn`. Nếu adapter gom lại mà số checkpoint giảm ⇒ soi kỹ chặng bị mất.

## 2. R4-H1 — assert scope

- Drawer threads: `chatTabRepo.ts:51,122,194` sinh `${scopeKey}:chat:${id}`; scope gốc `buildScopeKey(type, id)` (`chatRepo.ts:42-47`) = `global` | `${type}:${entityId}`.
  ⇒ điều kiện đúng: `tab.scopeKey === input.scopeKey || tab.scopeKey.startsWith(input.scopeKey + ':chat:')`.
  **Cấm** `tab.scopeKey === input.scopeKey` tuyệt đối — sẽ loại mọi thread có hậu tố `:chat:`.
- Game: **hiện tại KHÔNG có key `game:<teamId>`**. Game dùng `conversationKeyOf({conversationId:'ai-office-game'})` → `conversation:ai-office-game` (`aiOfficeGameChat.ts:95-98`), thread `ai-office-game`, `scopeKey: 'ai-office-game'`. Nếu Task 2 DESIGN muốn `game:<teamId>` thì đó là **đổi mới**, phải có trong DESIGN và migration cho entry đang chạy — nhắc architect, đừng coi là hiện trạng.
- `conversationKeyOf` luôn thêm tiền tố `conversation:` (`conversationRuntimeRegistry.ts:16-23`) ⇒ so sánh key phải so **sau** cùng một hàm dựng, không so chuỗi thô từ hai nguồn.

## 3. Golden prompt — capture TRƯỚC refactor

Tổ hợp cần capture (raw string, byte-for-byte):
- Drawer: (a) task scope, (b) cr/system scope, (c) document scope, (d) standalone (không global conventions, `STANDALONE_ANALYSIS_PROMPT_SEGMENT` `AIChatDrawer.tsx:262`).
  Biến thể phụ đang ảnh hưởng nội dung: `globalConvText` chỉ đọc khi `!isStandaloneChat` (`:1666`), conventions segment (`buildConventionsSegment`), `ANALYSIS_PROMPT_SEGMENT` (`:251`), `referencedFilesBlock`, `graphitiSkillSegment`.
- Game: (e) `channel === 'broadcast'`, (f) channel thường + có leader/không leader (`aiOfficeGameChat.ts:211-221`).

Cách capture đề nghị: snapshot `systemMessages` (mảng `{role:'content'}`) chứ không chỉ nối chuỗi — refactor có thể đổi cách nối mà vẫn đúng.

## 4. Chưa có (để tránh rà nhầm)
`src/components/ai/runtime/turnAdapter.ts` và `turnPrompt.ts` **chưa tồn tại** trên `e211f5c4`. Baseline trên là code hiện tại của drawer/game — dùng để diff khi Task 2 land.

## 5. Đã thống nhất với coordinator (Rev 6, hướng A)

Lỗ hổng thứ tự DESIGN Rev 5: P1 đòi thread tồn tại + assert `game:<teamId>`, nhưng thread game chỉ tạo ở §5.2 (Task D). Coordinator giao architect chốt Rev 6 theo hướng A — **Task A chỉ drawer; game port sang adapter trong cùng commit Task D**.

Rev 6 đã land trong `3e8d1cd8` (Task 1 accepted/pushed), doc: `.planning/quick/261201-t2a-unified-engine-task2-adapter-tool-parity/DESIGN.md`. ARCHITECT xác nhận **nguyên nhân gốc** thay vì chỉ đổi lịch: thread game `'ai-office-game'` không phải UUID, `saveMessage` no-op, `scopeType:'game'` chưa có trong enum backup (`backupSchemas.ts:184`) ⇒ nếu tạo thread `'game'` ở Task A thì export/validate của app tự vỡ. Task D làm trọn gói.

Khi có Rev 6 + commit đầu, rà đúng 2 điểm:
- (a) Task A **không** chạm `AIOfficeGame.tsx` / `aiOfficeGameChat.ts` (diff phải rỗng cho 2 file này).
- (b) Mọi assert scope so **sau cùng một hàm dựng chuỗi** (`conversationKeyOf` / `buildScopeKey`), không so raw từ hai nguồn.

Giữ 2 chuẩn đã chốt: đếm `raiseIfCancelled()` (baseline 7) trước/sau; golden capture `systemMessages` dạng mảng `{role,content}`.

Bổ sung từ Rev 6 (rà kèm, ngoài 4 mục gốc):
- P1 phải assert **per-tab** `thread.scopeKey === input.scopeKey || thread.scopeKey.startsWith(input.scopeKey + ':chat:')`; cấm literal bằng-nhau.
- Rev 5 bỏ `TurnSlot.signal` ⇒ Task A **không** sửa `conversationRuntimeRegistry.ts`; chỉ P3 compaction nhận `input.signal`. Diff chạm file đó ⇒ finding.
- Dead grounded surface được phép xoá chỉ `executeGroundedTurn` + `setGroundedTurnTestHooks` + nhánh `routedScopeByTab`/`clarifyByTab`; **render path** `GroundedAnswerCard`/`EvidenceOnlyCard`/`SeedEntityCard` + synthesize handler phải KEEP (đã có test pin ở `AIChatDrawerGroundedWiring`).
- Allowlist "một cửa ghi" = **9 writer / 14 entry**; test fail nếu xuất hiện writer thứ 10 chưa khai.

### Task A Files theo §2 (Rev 6)
Mới: `runtime/turnAdapter.ts`, `runtime/turnPrompt.ts`; sửa `AIChatDrawer.tsx`. Test mới: `turnAdapter.{golden,test,guard,roster,prelude,abortSignal}.test.ts`, `__fixtures__/drawerPrompt.golden.ts` + `capture-drawer-prompt.mjs`.
**Vắng mặt bắt buộc**: `AIOfficeGame.tsx`, `aiOfficeGameChat.ts`, `runtime/gamePrompt.ts`, `gamePrompt.golden.ts`, `turnAdapter.gameContexts.test.ts` — có trong diff Task A ⇒ BLOCKER (dời Task D theo Rev 6).
Lưu ý §12 line 406 ghi `turnAdapter.gameContexts.test.ts … (mới, Task A)` — mâu thuẫn với Rev 6; khi rà chỉ cần file vắng mặt, đây là doc inconsistency LOW.

### Mốc rà Task A (checklist chạy được)
1. `git diff --stat <TaskA>^..<TaskA>` → không chứa 5 file ở trên.
2. `grep -c raiseIfCancelled src/components/ai/runtime/turnAdapter.ts` ≥ 7 checkpoint (P1–P7 mỗi bước §1 line 130 nói "sau mỗi bước P1–P7").
3. Mọi `await` DB trong drawer path: `grep -n "await " src/components/ai/runtime/turnAdapter.ts` — không có `db.`/`getNineRouter`/`compactThreadContext` **ngoài** thân `prepare(slot)`.
4. Golden: chạy `tests/ai/turnAdapter.golden.test.ts` trên source **trước** Task A (`git archive`), fixture phải khớp ⇒ fixture capture thật, không capture từ code mới.
5. `git diff` không chứa `dayjs(`/`getTodayDateString`/`loadMultiRepoConventions`/`getGraphitiSkillSegment` trong `turnAdapter.ts`/`turnPrompt.ts` (R2-H1).
6. Guard test: `THREAD_MISSING`, `THREAD_SCOPE_MISMATCH`, apiKey thiếu, `slot.isCancelled()` mỗi bước.
7. Prelude test: turn2 không chạy prelude khi turn1 còn treo (spy count).
8. `DrawerHostContext` **không** có field chuỗi `graphitiSkillSegment` — chỉ resolver; chuỗi ở `DrawerPromptContext` + biến local `promptCtx`.
9. `resolveGraphitiSkillSegment` được await **ngoài** `if (!isStandaloneChat)` (HEAD gọi cả standalone; bọc trong guard ⇒ golden `global-standalone` đổi ⇒ finding).
10. Resolver graphiti catch ⇒ `''`, không throw (HEAD cố ý chịu lỗi rules load; throw ⇒ lượt hỏng vì Graphiti config sai ⇒ HIGH).
11. Golden fixture phải capture trên `git archive 4e0d5558` và header fixture ghi `Source commit: 4e0d5558`.

## 6. Rà WIP Task A (HEAD `4e0d5558`, files untracked)

Trạng thái: `runtime/turnAdapter.ts` 14.9K, `runtime/turnPrompt.ts` 9.7K, `tests/ai/__fixtures__/` (2 file); **`AIChatDrawer.tsx` byte-identical với `4e0d5558`** (chưa refactor), `aiOfficeGameChat.ts` identical. Test `turnAdapter.*.test.ts` chưa có.

### Điểm 8–11 — ĐẠT trên WIP

| # | Kiểm | Kết quả |
|---|---|---|
| 8 | `DrawerHostContext` không có field chuỗi | ✔ chỉ có `resolveGraphitiSkillSegment: (text) => Promise<string>`; chuỗi ở `DrawerPromptContext` (`turnPrompt.ts:41`) + local `promptCtx` (`turnAdapter.ts:173,177`) |
| 9 | await **ngoài** guard standalone | ✔ block `:207-213` nằm sau `}` đóng guard (`:205`). Kiểm chéo HEAD: pre-task `getGraphitiSkillSegment` `AIChatDrawer.tsx:1839`, guard `mentionedContexts` đóng `:1807` ⇒ cũng ngoài guard |
| 10 | catch ⇒ `''`, không throw | ✔ `:210-212`; khớp HEAD `:1838-1842` (catch → log, segment `''`) |
| 11 | Fixture trên `4e0d5558` + header | ✔ header `Source commit: 4e0d5558 (captured BEFORE the turnAdapter refactor)`; object `sourceCommit: "4e0d5558"` |

**Bằng chứng không "capture từ code mới":** chạy `drawerPromptHarness.test.tsx` (từ WIP) trên tree `git archive 4e0d5558` (không có `turnAdapter.ts`) → **1/1 pass**. Harness import `AIChatDrawer` cũ; nếu fixture sinh từ adapter mới thì không khớp.

### Chưa chứng minh được (chờ commit)
- `turnAdapter.golden.test.ts` chưa tồn tại ⇒ mục 4 chưa chạy được ở dạng "test mới đọc fixture trên tree cũ".
- `AIChatDrawer.tsx` chưa refactor ⇒ mục 1–3, 5–7 chưa áp.

### Finding sớm trên WIP (chưa verdict — file chưa commit, implement còn đang sửa)

**W-A1 (MEDIUM→HIGH nếu ship nguyên) — adapter tự throw, trái Rev 8b.**
`turnAdapter.ts:216-221` throw `HostContextResolveError('systemInstruction')`, `:242-249` throw `('mentionedContexts')`; `:224-229` gọi `resolveConventions` **không có try/catch nào**. DESIGN Rev 8b (§12 item 8, dòng 11): "**cả 4 nuốt lỗi** (catch→log), bỏ fail-fast `HOST_CONTEXT_RESOLVE_FAILED` để giữ parity HEAD". HEAD nuốt thật: `AIChatDrawer.tsx:1687-1745` catch cả khối systemInstruction, `:1756-1801` catch từng entity, `:1864-1882` catch conventions.
- Nếu shell resolver **có** try/catch riêng ⇒ throw ở adapter là dead code (không sai hành vi), nhưng conventions mất guard kép ⇒ một resolver quên catch là lượt chết, trong khi HEAD chỉ thiếu segment.
- Nếu shell resolver **không** catch ⇒ đổi hành vi: lỗi đọc grounding giết lượt (HEAD vẫn chạy).
- Cần: hoặc adapter giữ `catch → ''/[]` cho cả 3 (systemInstruction/mentioned/conventions) đúng Rev 8b, hoặc commit kèm bằng chứng shell resolver tự nuốt. Test pin: resolver reject ⇒ turn vẫn `complete`, prompt thiếu segment.

**W-A2 (chờ shell — sẽ chốt sau refactor) — text đi vào `routeIntent`/request.**
Adapter dùng `input.text` cho `routeIntent` (`:287`) và `text:` của request (`:364`). HEAD dùng `promptText` = `effectivePrompt` (`AIChatDrawer.tsx:1535`), tức đã rewrite slash-command (`/plan …` → "Lập kế hoạch …"). Nếu shell truyền chuỗi thô vào `input.text`, slash alias mất tác dụng. Kiểm khi drawer refactor: shell phải truyền **effective prompt**, không phải `trimmed`.

**Đã đối chiếu, không phải finding:** `hasRemoteTarget` `scope.type==='remote' && currentRemoteTarget` ≡ HEAD `isRemoteScope && currentRemoteTarget` (vì `currentRemoteTarget` chỉ tồn tại khi `isRemoteScope`); P6 `getMcpServers` không guard giống HEAD `:1815`; ordering grounding→mentions→referencedFiles khớp HEAD `:1803-1812`; standalone bỏ 2 resolver đầu + vẫn chạy graphiti khớp HEAD.


