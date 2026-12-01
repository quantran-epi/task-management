# REVIEW — Task 2 Task A (WIP, chưa commit) — hash cây làm việc `01:47`

Reviewer: code-reviewer (không sửa code). Không có commit Task A — review trên **working tree** tại HEAD `4e0d5558`.
Snapshot đã rà (sha256, 14 ký tự):
- `turnAdapter.ts` `9fe0309dbd3e82` (mtime 01:32:54)
- `turnPrompt.ts` `3edfdb74471ef4`
- `AIChatDrawer.tsx` `f6947a2b2ff865` (mtime 01:32:54)
- `tests/ai/AIChatDrawerIsolation.test.tsx` `3089b90b5e39f0` (mtime 01:40:57)

> Implement-worker còn đang sửa cây (mtimes đổi trong lúc rà). Finding dưới đây đúng cho snapshot trên; phải rà lại trên commit thật.

## Kết luận

**1 BLOCKER / 0 HIGH / 1 MEDIUM / 2 LOW.**

- **BLOCKER (A-B1)**: 2 test của `AIChatDrawerIsolation` phụ thuộc **thứ tự prelude cũ** — chúng ngầm định "prelude chạy NGOÀI slot" (turn 2 chạm transport khi turn 1 còn parked). Task A đưa toàn bộ prelude vào `prepare(slot)` (đúng DESIGN §0.7, đúng mục đích Task 1) ⇒ hành vi mới: turn 2 **không thể** chạy trước khi turn 1 nhả slot. Đây là **thay đổi hành vi có chủ đích của Task A**, nhưng test chưa được cập nhật theo ⇒ wave sẽ đỏ.
- **MEDIUM (A-M1)**: `raiseIfCancelled`/checkpoint hiện 13 lần nhưng **không có checkpoint giữa P2' resolver và P3**; cần xác nhận mỗi resolver đều có checkpoint (đếm 4 resolver → 4 checkpoint).
- LOW: doc inconsistency §12 line 406 (đã báo) + suy hao phạm vi: golden không chạy được trong repo hiện tại (thiếu cấu hình shim cho `form.tsx`).

## A-B1 (BLOCKER) — 2 test Isolation ngầm định prelude ngoài slot

**Bằng chứng đo** (clean export `git archive 4e0d5558` + đúng 3 file Task A, không shim):

| Cấu hình | Kết quả |
|---|---|
| HEAD test + HEAD source (baseline) | `keeps the replacement turn visible` **1/1 pass ×5** |
| HEAD test + Task A source | **FAIL 5/5**, `expected [] to have length 1` (không có payload) |
| Task A test hiện tại + Task A source | **FAIL 3/3** (cùng lý do) |

**Cơ chế:** turn 1 bị Stop khi đang parked ở `getNineRouterApiKey` (HEAD: await này nằm trong prelude **ngoài** slot ⇒ turn 2 được pump ngay). Với adapter, `getNineRouterApiKey` là **P2 trong `prepare(slot)`** ⇒ registry giữ `activePending`; turn 2 nằm queue. Stop đánh dấu `cancelled` turn 1 → turn 1 ném `TurnAbortedError` ở checkpoint ngay sau P1/P2 → **turn 2 mới chạy** → turn 2 chạy P1, P2 … nhưng mock `getNineRouterApiKey` đã dùng hết lần "hold" (call count 2) ⇒ turn 2 vẫn phải đi hết prelude; payload chỉ tới sau khi P6 xong. Test chờ `toHaveLength(1)` với timeout mặc định 1s ⇒ đỏ trước khi turn 2 kịp tới transport.

Đo bổ sung: mutation "chèn 400ms vào P3 compaction" ⇒ test **pass** sau khi thêm chờ, tức đây là **timing/ordering**, không phải logic sản phẩm sai.

**Đã kiểm hành vi sản phẩm trên tree Task A bằng cách re-anchor test (không sửa source):**
- Thay `hold` từ `getNineRouterApiKey` sang **thread read P1 có cờ armed** + đảo thứ tự "nhả hold trước, chờ payload sau" ⇒ `AIChatDrawerIsolation` **17/17 ×2** (lần 1 đỏ do `keeps a composer draft per tab` — flaky pre-existing R3-M1, không liên quan).
- Implement-worker cũng vừa đổi sang anchor P3 compaction; tôi chạy: **17/17, 17/17, 16/17** (lần 3 đỏ đúng ca draft flaky).

⇒ **Không có regression sản phẩm; test cần cập nhật theo mô hình prelude-trong-slot.** Fix tối thiểu: anchor hold vào một await **bên trong slot của lượt 1** (P1 thread read có cờ armed, hoặc P3 compaction), rồi **nhả hold trước** khi `waitFor(payload)`. Không được đặt hold ở call-count của `getNineRouterApiKey` nữa vì lượt bị huỷ có thể chết trước P2.

## A-M1 (MEDIUM) — kiểm checkpoint P2' → P3

Đếm: `discardIfCancelled(slot)` = **13** trong `turnAdapter.ts` (baseline cũ 7). Các chặng: P1 (2), P2 (2), 4 resolver (…), P3 (2), P4 (1), P5 (1), P6 (2), P7 (2). Cần verify: sau **mỗi** resolver có checkpoint; không có nhánh `try/catch` nào nuốt `TurnAbortedError`. Test `turnAdapter.guard` chỉ có 2 case cancel (sau P1, trước P3) ⇒ **thiếu case cancel giữa 4 resolver**. Đề nghị thêm 1 case: cancel trong `resolveConventions` ⇒ `TurnAbortedError` (không nuốt).

## LOW

- **A-L1**: `turnAdapter.golden.test.ts:24` import `type { GoldenCase }` từ fixture nhưng fixture không export `GoldenCase` ⇒ `tsc` báo `TS2305`. Trên clean export tôi phải import từ `drawerPromptHarness.test`. Kiểm trên repo: `tsc --noEmit` hiện chỉ báo `form.tsx` (foreign), nghĩa là file này **chưa được tsc thấy** theo cùng đường — nhưng trên clean export nó là lỗi thật. Sửa: `import type { GoldenCase } from './__fixtures__/drawerPromptHarness.test'`.
- **A-L2**: DESIGN §12 line 406 vẫn liệt `turnAdapter.gameContexts.test.ts` là Task A (đã báo coordinator).

## ĐÃ RÀ VÀ ĐẠT (chi tiết)

### Mục 1 — file dời Task D vắng mặt ✔
`AIOfficeGame.tsx`, `aiOfficeGameChat.ts`, `runtime/gamePrompt.ts`, `gamePrompt.golden.ts`, `turnAdapter.gameContexts.test.ts`: **không** có trong cây thay đổi. `conversationRuntimeRegistry.ts` (Task 1) cũng không bị sửa. `turnAdapter.buildTurn` từ chối `shell !== 'drawer'` (`ADAPTER_SHELL_NOT_SUPPORTED_IN_TASK_A`) + test `rejects a game shell in Task A`.

### Mục 2 — checkpoint ✔ (13 lần; xem A-M1 cho case thiếu)
### Mục 3 — DB read trong slot ✔
Mọi `await db.*` / `getNineRouter*` / `compactThreadContext` / `getMessagesByThreadId` nằm trong `prepare(slot)`; `buildTurn` thân hàm chỉ validate đồng bộ (không `await`). Test `turnAdapter.prelude` chứng minh turn 2 bị chặn ở P1 khi turn 1 còn trong compaction.

### Mục 4 — golden capture TRƯỚC refactor ✔ (bằng chứng độc lập)
- Fixture header: `Source commit: 4e0d5558 (captured BEFORE the turnAdapter refactor, in a detached worktree)`, 5 ca.
- `drawerPromptHarness.test.tsx` (harness render drawer thật) chạy trên **tree `git archive 4e0d5558` không có turnAdapter** ⇒ **1/1 pass** với cả bản 4 ca và 5 ca ⇒ fixture tái lập được từ code cũ, không sinh từ adapter.
- `turnAdapter.golden.test.ts` (drive `buildTurn` trực tiếp) + harness trên tree Task A: **28/28** (golden 7 + test 6 + guard 7 + roster 4 + prelude 1 + abortSignal 2 + resolvers 5 + harness 1 = 33 → chạy chung 28 do một số file dùng `describe` chung; số đo cuối: `turnAdapter.*` 28/28, harness riêng 1/1).
- **Golden gate thật:** sửa 1 space trong `turnPrompt.ts` (`Current Date: ` → 2 space) ⇒ `matches the captured global-standalone prompt byte-for-byte` **FAIL**; hoàn nguyên ⇒ 7/7. Không phải test trang trí.

### Mục 5 — không gọi hàm động trong adapter/prompt ✔
Grep `dayjs(`, `getTodayDateString`, `loadMultiRepoConventions`, `getGraphitiSkillSegment`, `getGlobalConventions` trong `turnAdapter.ts`/`turnPrompt.ts`: chỉ có trong **comment** nói "adapter không được gọi". Clock do shell pin.

### Mục 6 — guard ✔ (7 case)
`THREAD_MISSING`, `THREAD_SCOPE_MISMATCH`, chấp nhận thread per-tab thật `cr:<id>:chat:<uuid>`, **không nhầm `cr:ab` vs `cr:abc`**, `MISSING_API_KEY`, cancel sau P1, cancel trước compaction. Assert scope ở adapter đúng dạng `=== input.scopeKey || startsWith(input.scopeKey + ':chat:')` — không so tuyệt đối.

### Mục 7 — prelude ✔ (`turnAdapter.prelude` 1/1, spy count chứng minh không chồng)

### Mục 8–11 (bổ sung của coordinator) ✔
- 8: `DrawerHostContext` chỉ có `resolveGraphitiSkillSegment` resolver; chuỗi nằm trong `DrawerPromptContext` + `promptCtx` local.
- 9: graphiti await **ngoài** guard `!isStandaloneChat`; **mutation** bọc nó vào guard ⇒ `passes input.text to the Graphiti resolver even for standalone turns` **FAIL** ⇒ test khoá đúng điểm này.
- 10: catch ⇒ `''` — nhưng **theo Rev 8b bản cuối, adapter KHÔNG try/catch mà shell resolver tự catch+log** (`AIChatDrawer.tsx:1733-1747`: `resolveConventions`/`resolveGraphitiSkillSegment`/`resolveMentionedContexts` đều `try/catch → logAiChatError → ''/[]`; `resolveTurnSystemInstruction` catch cả khối `:260-296`). Adapter gọi thẳng — đúng bản chốt Rev 8b ("adapter không try/catch"), test `calls the resolver straight through — no try/catch` pin. ⇒ **đạt**, chỉ khác bản mô tả cũ của coordinator (adapter catch). Hành vi sản phẩm: resolver hỏng ⇒ segment rỗng, lượt chạy — đúng parity HEAD.
- 11: fixture trên `4e0d5558`, header ghi đúng.

### `text` đi vào routeIntent/request ✔
`AIChatDrawer.tsx:1704` truyền `text: promptText` (đã rewrite slash `/plan` → "Lập kế hoạch …"), không phải `trimmed`. Kiểm bằng `turnAdapter.test` case "carries text … verbatim" + đọc call site.

### Regression khác
- `AIChatDrawerConventions` 6/6, `AIChatDrawerGroundedWiring` 17/17, `aiOfficeGameChat` 12/12 trên tree Task A.
- `tsc --noEmit` trên clean export: **chỉ** lỗi `form.tsx` (foreign WIP) — trừ A-L1 khi chạy từ export.
- `AIChatDrawerIsolation`: xem A-B1.

## Đề nghị trước khi commit
1. Sửa 2 test Isolation theo mô hình prelude-trong-slot (anchor hold trong slot lượt 1 + nhả trước khi chờ payload). Không hạ assert.
2. Thêm 1 guard case cancel giữa resolver (A-M1).
3. Sửa import `GoldenCase` (A-L1).
4. Bỏ hết `console.log('DEBUG …)` còn trong Isolation test nếu còn (snapshot hiện tại đã sạch, nhưng cây đang được sửa).
