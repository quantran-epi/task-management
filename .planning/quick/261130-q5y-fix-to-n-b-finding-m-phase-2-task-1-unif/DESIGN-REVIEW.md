# DESIGN-REVIEW — Fix 8 finding mở Phase 2 Task 1

Reviewer: solution-architect-reviewer · Ngày 2026-11-30 · HEAD `545c5404` · Branch `pre-v1.6-baseline`
Đối tượng: `.planning/quick/261130-q5y-fix-to-n-b-finding-m-phase-2-task-1-unif/DESIGN.md` (353 dòng)
Phạm vi: rà thiết kế. KHÔNG sửa code, KHÔNG sửa DESIGN.md. Chỉ báo findings.

## Kết luận nhanh

- Coverage 8 finding: ĐỦ (mỗi finding có task — xem §A bên dưới).
- Nguyên tắc "một engine / registry owner duy nhất": đúng hướng, nhưng có 1 chỗ claim quá rộng (teamRunRegistry) — §MEDIUM-7.
- Có **3 HIGH**, **4 MEDIUM**, **4 LOW**. Fix phần HIGH trước khi cho implement.

---

## HIGH

### HIGH-1 — Task C2: pre-start `tabRuntimes.patch` xoá UI của lượt ĐANG chạy + ẩn card approval đang chờ

- **Vị trí**: DESIGN §3 C2 (dòng 194-208), đối chiếu code `AIChatDrawer.tsx:1472-1480`.
- **Vấn đề**: C2 bỏ guard `peek(...).isRunning()` để cho phép send-when-running đi vào queue. Nhưng khối patch ngay sau `tabRuntimes.initialize` vẫn chạy **vô điều kiện** trước prelude:
  ```ts
  tabRuntimes.patch(turnTabId, {
    error: null, pendingConfirmation: null, streamingText: '', toolEvents: [],
    lastSubmittedText: trimmed, retryUserMessageId: ...,
  });
  ```
  Khi lượt 1 đang streaming/đang chờ approval và user gửi lượt 2:
  1. `streamingText:''` + `toolEvents:[]` ⇒ UI (đọc `activeRuntime.streamingText`/`activeToolEvents`, dòng 2455-2515) **trắng giữa lúc đang stream**.
  2. `pendingConfirmation:null` ⇒ card approval **biến mất trong khi runtime vẫn park** (chỉ `resolveApproval` mới gỡ park).
  3. Nếu lượt 1 đang park approval và lượt 2 là câu hỏi mới (không phải yes/no): block approval-owner (1426) bỏ qua, prelude patch ẩn card, `submit` xếp lượt 2 **sau** lượt đang park ⇒ lượt 2 không bao giờ chạy (queue chỉ pump khi active settle) + card đã ẩn ⇒ dead-lock UI.
- **Đề xuất**: Chỉ reset UI khi tab **thực sự bắt đầu lượt mới**:
  - Bỏ `streamingText/toolEvents/pendingConfirmation` khỏi patch ở prelude; hoặc
  - Điều kiện hoá `if (!registry.peek(key)?.isRunning()) { …reset… }` và để runtime tự reset state qua `onStatus('preparing')` (registry đã làm trong §0).
  - Riêng send-khi-đang-awaiting-approval: hoặc chặn (khi có pendingApproval thì yêu cầu resolve trước), hoặc queue nhưng KHÔNG ẩn card. DESIGN phải nêu rõ.

### HIGH-2 — Task D1/D2: registry chỉ materialize runtime MỘT lần ⇒ deps per-turn (roster) đóng băng ở lần gửi đầu

- **Vị trí**: DESIGN §4 D1-D2 (dòng 235-265), code `aiOfficeGameChat.ts:146-160`, `conversationRuntimeRegistry.ts:76-87,134-136`.
- **Vấn đề**: D2 gọi `registry.submit(GAME_CHAT_KEY, req, () => prepared.deps)` mỗi lần gửi, nhưng `materialize` **trả runtime cũ nếu đã có** ⇒ `createDeps` của các lần gửi sau **bị bỏ qua**. `prepared.deps.runLoop` intercept `office_roster` bằng closure `context.roster` của **lần gửi đầu**. Roster/trạng thái agent đổi theo thời gian game ⇒ gửi lần 2+ trả `office_roster` **stale**. Tương tự mọi dữ liệu per-turn nhét vào deps thay vì request.
- **Đề xuất**: Dữ liệu đổi theo lượt (roster, history…) phải đi qua `request` hoặc qua một ref mutable mà deps đọc tại thời điểm chạy (vd `prepared.deps.runLoop` đọc `rosterRef.current`), KHÔNG nhét giá trị tĩnh vào deps. Thêm test: gửi 2 lượt, roster đổi giữa 2 lượt, `office_roster` lượt 2 phản ánh roster mới.

### HIGH-3 — Task A4: singleton làm `createTabTurnRegistry` mất tính cô lập ⇒ vỡ `tests/ai/tabTurnRegistry.test.ts` (file KHÔNG có trong verify §7)

- **Vị trí**: DESIGN §1 A4 (dòng 119-130), code `tabRuntimes.ts:19-46`, `tests/ai/tabTurnRegistry.test.ts` (88 dòng).
- **Vấn đề**: A4 đổi `createTabTurnRegistry` thành wrapper quanh `getSharedRuntimeRegistry()`. Nhưng `tests/ai/tabTurnRegistry.test.ts` gọi `createTabTurnRegistry(hangingDeps)` nhiều lần trong cùng file với **key trùng** (`thread-a`) và kỳ vọng mỗi registry sạch:
  - Test 2 start lượt treo trên `thread-a` (chưa kết thúc).
  - Test 3/4 tái dùng `thread-a` ⇒ nhận runtime đang `running` từ Test 2 ⇒ `expect(tabA.isRunning()).toBe(false)` **FAIL**.
  Singleton dùng chung giữa các `createTabTurnRegistry` khiến state rò giữa test. §7 verify list **không** có file này ⇒ gate không bắt được.
  Thêm: singleton bỏ logic `globalDbInstance !== db` (drawer 642) ⇒ nếu `db` đổi (swap sqlite/test), runtime giữ `deps.db` cũ; không có seam reset.
- **Đề xuất**: Chọn 1:
  - (a) Giữ `createTabTurnRegistry` tạo `createConversationRuntimeRegistry` độc lập (như HEAD) cho test/đa-instance; drawer dùng thẳng `getSharedRuntimeRegistry()`. Hoặc
  - (b) Thêm seam `resetSharedRuntimeRegistry()` (chỉ test/app-exit dùng) + cập nhật `tabTurnRegistry.test.ts` gọi reset trong `beforeEach`; và thêm file này vào §7 verify. Nêu rõ hành vi khi `db` đổi.

---

## MEDIUM

### MEDIUM-4 — Verify §7 + D3 dùng sai đường dẫn test game; source-assert cũ không được cập nhật

- **Vị trí**: DESIGN §4 D3 (dòng 269), §7 (dòng 329-331).
- **Vấn đề**:
  - Đường dẫn đúng là `src/components/ai/__tests__/aiOfficeGameChat.test.ts` và `.../aiOfficeGameFlowV3.test.ts`. DESIGN ghi `tests/ai/__tests__/...` (không tồn tại) ở cả D3 body lẫn §7 ⇒ `vitest run` báo no test / gate bỏ qua suite game.
  - `aiOfficeGameChat.test.ts:102-103` assert source chứa `'createGameChatTurn('` và `'chatApproval &&'`. D đổi sang `prepareGameChatTurn` + bỏ `chatApproval` state ⇒ **fail**; D3 không nói cập nhật mấy assert này.
- **Đề xuất**: Sửa path trong §7/D3 về `src/components/ai/__tests__/…`; bổ sung bước cập nhật assert source (thay `createGameChatTurn(`→`prepareGameChatTurn(`, bỏ `chatApproval &&`, thay bằng assert text State mới). Thêm cả 3 file source-assert `aiOfficeGameApprovalKey/Assignment/RightPanel.test.ts` vào danh sách chạy lại (chúng đọc `AIOfficeGame.tsx`).

### MEDIUM-5 — Stop khi có lượt đang QUEUE ⇒ submit reject `TURN_ABORTED` lọt vào catch của drawer, hiện lỗi sau khi user đã Dừng

- **Vị trí**: DESIGN §3 C2 (dòng 200-208), code `conversationRuntimeRegistry.ts:145-153` (`abort` reject queue), `AIChatDrawer.tsx:1938-1943`.
- **Vấn đề**: `registry.abort` reject mọi promise trong `queue` với `Error('TURN_ABORTED:…')`. Drawer `await submit(...)` (thay `runtime.start`) sẽ **reject**; catch chung (1938) gọi `patchTurnError('request_failed', …)` ⇒ hiện card lỗi **sau khi user bấm Dừng**. Lượt active thì `abort()` resolve `phase:'aborted'` (không reject) nên chỉ lượt queued bị.
- **Đề xuất**: Trong catch của send, nhận diện lỗi abort (`/TURN_ABORTED/` hoặc typed reason) → patch `status:'idle'`, không hiện lỗi. Thêm test: hang lượt 1, queue lượt 2, bấm Stop → không có message lỗi; lượt 2 không chạy.

### MEDIUM-6 — Task B: deps của `useChatTurn` bị đóng băng ở lần materialize ⇒ host callback stale (mất `depsRef` liveness)

- **Vị trí**: DESIGN §2 (dòng 150-155), code `useChatTurn.ts:70,84-156`, §0 (dòng 19-44).
- **Vấn đề**: `buildDeps()` chụp `depsRef.current` MỘT lần lúc materialize; wrapper §0 gọi `deps.onStatus?.(…)` với `deps` cố định. Hiện `useChatTurn` giữ liveness bằng `depsRef.current.onToolEvent?.(…)` mỗi lần. Sau khi đổi, nếu host truyền deps mới mỗi render (closure mới), runtime vẫn gọi bản cũ ⇒ stale. (Prod hiện chỉ có test dùng `useChatTurn`; drawer không dùng — nhưng hook là API công khai, cần đúng.)
- **Đề xuất**: `buildDeps()` trả deps mà **thân callback deref `depsRef.current`** tại thời điểm gọi (vd `onToolEvent: (e)=>depsRef.current.onToolEvent?.(e)`), không đóng băng object `deps`. Ghi rõ trong §2.

### MEDIUM-7 — Claim "không còn `createChatTurnRuntime` ngoài registry" đá nhau với `teamRunRegistry.ts`

- **Vị trí**: DESIGN §0 (dòng 8), §9 DoD (dòng 350).
- **Vấn đề**: `src/services/ai/office/teamRunRegistry.ts:38` tạo `createChatTurnRuntime` cho **từng agent team** (1 runtime/agent, hợp lệ cho batch song song). Nếu implement theo DoD "chỉ còn trong `conversationRuntimeRegistry.ts`", team run vi phạm literal và reviewer sẽ báo động nhầm; nếu giữ, DoD sai sự thật.
- **Đề xuất**: Scope lại claim: "không `createChatTurnRuntime` trong **host/shell** (drawer, game, useChatTurn); team-run registry (service) giữ nguyên, ngoài wave này". Ghi rõ để DoD kiểm được.

---

## LOW

### LOW-8 — A1 `Entry` thiếu field `viewStateCache` dù §8 bắt buộc cache để tránh loop `useSyncExternalStore`

- **Vị trí**: DESIGN §1 A1 (dòng 58-70), §8 (dòng 342).
- **Vấn đề**: §8 nói phải cache `getViewState` trong Entry; nhưng interface `Entry` ở A1 không có field cache, A3 không nói khởi tạo cache lúc tạo entry. Nếu implement đúng nguyên văn dễ trả object mới mỗi `getSnapshot()` ⇒ React infinite-loop.
- **Đề xuất**: Thêm `viewStateCache: ConversationViewState` vào `Entry`, khởi tạo khi tạo entry, rebuild trong `notify`; `getViewState` trả `entry.viewStateCache` ổn định.

### LOW-9 — Guard `preludeTabs` DROP send trong cửa sổ prelude (grounding/compaction có thể dài), không queue

- **Vị trí**: DESIGN §3 C2 (dòng 196).
- **Vấn đề**: Trong lúc lượt trước đang prelude (painted `preparing`), send mới bị `return` âm thầm ⇒ trái tinh thần capability 6 (queue-while-running). Không phải regression (HEAD cũng drop) nhưng DESIGN nên nêu rõ là chấp nhận, hoặc queue.
- **Đề xuất**: Ghi chú chấp nhận + lý do (1 prelude/tab), hoặc cho send thứ 2 vào queue thay vì drop.

### LOW-10 — E1 "nên đổi" còn mềm, chưa phải task

- **Vị trí**: DESIGN §5 E1 (dòng 290).
- **Vấn đề**: "nên đổi nó sang gọi `abortAllChatTurns('user-stop')`" là đề xuất, không phải task bắt buộc. Nếu bỏ, `aiTurnManager.abortAll` (ActiveAiTurnIndicator "Dừng tất cả") **không dừng game chat** (game không register với manager).
- **Đề xuất**: Chốt thành task cứng: ActiveAiTurnIndicator → `abortAllChatTurns('user-stop')` rồi dọn UI manager; thêm file vào §7.

### LOW-11 — `clearTranscript()` game xoá transcript TEAM THẬT, trong khi DESIGN mô tả game transcript "local only"

- **Vị trí**: DESIGN §4 (dòng 261, 345), code `AIOfficeGame.tsx:932-941` (`clearGameTeamTranscript(db, flowContext.teamId)`).
- **Vấn đề**: Nút "Clear" trong modal game gọi `clearGameTeamTranscript` xoá `chatMessages` + `teamMessages` của team thật (đã có confirm). Không do DESIGN gây ra, nhưng DESIGN nhiều lần nói "transcript local" dễ khiến hiểu nhầm là an toàn.
- **Đề xuất**: Ghi chú rõ hành vi hiện có (pre-existing, confirm-gated) để không bị coi là "local only / không đụng dữ liệu team".

---

## A. Đối chiếu 8 finding → task đóng (checklist 1)

| Finding | Task đóng | Đủ? |
|---|---|---|
| HIGH-1 (useChatTurn không qua registry, unmount abort) | §2 Task B (releaseView, getViewState) | ✅ (kèm MEDIUM-6) |
| HIGH-2 (approval owner clear sai view) | §3 C1 `viewsOf` + patch mọi alias | ✅ (kèm HIGH-1 pre-patch) |
| MEDIUM-3 (deps placeholder `{} as`) | §1 A1/A2 fail-fast + §9 DoD | ✅ |
| MEDIUM-4 (send khi đang chạy bị DROP) | §3 C2 submit + queue | ✅ (kèm HIGH-1, MEDIUM-5) |
| MEDIUM-5 (game modal mất state, không Stop) | §4 Task D | ✅ (kèm HIGH-2) |
| LOW-6 (badge lệch 2 alias) | §3 C3 peek→TURN_STATUS_TO_TAB | ✅ |
| LOW-7 (abortAll không call site app-exit) | §5 E1 useTeamRunTeardown | ✅ (kèm LOW-10) |
| LOW-8 (refusal copy chưa có trong game) | §5 E2 shared helper | ✅ |

Không thiếu finding nào.

## B. Vi phạm "một engine / registry owner duy nhất" (checklist 2)

- Đúng hướng tổng thể: A4 gom về `getSharedRuntimeRegistry()`; D bỏ `createChatTurnRuntime` khỏi game; B bỏ khỏi `useChatTurn`. Không tạo engine/runtime thứ hai cho 3 shell. ✅
- Hai điểm cần siết: (1) claim DoD quá rộng đụng `teamRunRegistry` — MEDIUM-7; (2) singleton không có seam reset theo `db` — HIGH-3.

## C. Checklist 3-9

3. **Wrap callbacks**: fan-out `notify` + viewStateCache-ở-Entry là đúng; rủi ro stale closure ở `useChatTurn` — MEDIUM-6; rủi ro infinite loop nếu thiếu cache — LOW-8. Drawer deps dùng ref module-stable nên không stale.
4. **Task B abort ngầm**: unmount/scope-change chỉ releaseView (đúng). Không còn abort ngầm trong `useChatTurn`. Drawer đã không abort khi unmount (1293-1297). ✅ (trừ deps stale MEDIUM-6).
5. **Task C double-submit**: prelude-token (`preludeTokenRef`) chặn double-submit cùng tick; queue chặn start chồng; `clientTurnId=crypto.randomUUID()` tại đầu `handleSendTurn` là nguồn ổn định per-send. ✅ — nhưng prelude-drop (LOW-9) và stop-reject (MEDIUM-5) cần xử.
6. **Task D không đụng team**: key `conversation:ai-office-game` tách biệt, `persistUserMessage:false`+`saveMessage` no-op ⇒ không ghi DB. Nhưng (a) deps stale roster — HIGH-2; (b) `clearTranscript` xoá team thật — LOW-11; (c) khôi phục status/tool sau đóng-mở: đạt nếu viewStateCache + `getViewState` đúng (LOW-8).
7. **Task E**: call site `useTeamRunTeardown` đúng seam (pagehide + Tauri onCloseRequested, đã mount `AppIntelliJ.tsx:49`); không abort khi đóng drawer. Refusal copy re-export giữ import `TeamWorkspace` (`APPROVAL_CONFLICT_COPY`, `hasApprovalConflict` — test hiện import từ TeamWorkspace, re-export giữ tương thích ✅). Soft task indicator — LOW-10.
8. **Thứ tự A→B/C/D→E**: đúng; E phụ thuộc `abortAllChatTurns` của A. Verify §7 **thiếu**: `tests/ai/tabTurnRegistry.test.ts` (HIGH-3), path game sai (MEDIUM-4), nên thêm 3 file source-assert game.
9. **Rủi ro §8 bỏ sót**: thiếu (a) pre-start patch xoá UI/ẩn approval (HIGH-1); (b) deps per-turn đóng băng (HIGH-2); (c) singleton vs test isolation + db reset (HIGH-3); (d) stop→queued reject hiện lỗi (MEDIUM-5); (e) game source-assert test paths (MEDIUM-4).

## D. Tổng hợp

- 3 HIGH, 4 MEDIUM, 4 LOW.
- Đề nghị: fix HIGH-1/2/3 (sửa DESIGN) trước khi giao implement; MEDIUM-4/5 bắt buộc cùng wave; MEDIUM-6/7 và LOW khi tiện.

---

# ROUND 2 — Rev 5 (re-review)

Reviewer: solution-architect-reviewer · Ngày 2026-11-30
Đối tượng: `DESIGN.md` Rev 5 (674 dòng) + `.workspace/solution-architect/design-review-response.md`.
Trace: đọc lại toàn bộ Rev 5 + code `conversationRuntimeRegistry.ts`, `chatTurnRuntime.ts`, `AIChatDrawer.tsx` (eager/preparer/Stop/retry), `AIOfficeGame.tsx`, `aiOfficeGameChat.ts`, `AiChatWidget.tsx` (turn snapshot), `useChatTurn.ts`, mount graph (workbench: drawer `RightToolWindow` + game `EditorArea` cùng sống; standalone `AIPopoutView`).

## Xác nhận đóng finding vòng 1

| Finding v1 | Đóng thực? | Ghi chú |
|---|---|---|
| HIGH-1 (pre-start patch) | ✅ THẬT | Eager chỉ patch `error/lastSubmittedText/retryUserMessageId` (§C2 346-363); reset dời vào `prepareTurn` đầu (369-376). Send khi park approval = queue + giữ card (401-405). Không còn xoá state lượt đang chạy. |
| HIGH-2 (deps đóng băng) | ✅ THẬT (còn 1 lỗ consumer — R2-HIGH-1) | `GameTurnHolder.current` set trong `prepare()` (§D1 508-519), `runLoop` đọc `holder.current` (496-506). Không còn roster trong closure deps. |
| HIGH-3 (singleton vỡ test) | ✅ THẬT (còn 1 lỗ adopt — R2-HIGH-2) | `createTabTurnRegistry` giữ độc lập (§A4 210-217); seam `install/getInstalled/ensureDefault/abortAll` (221-227). `tabTurnRegistry.test.ts` vào §7 (619). |
| MEDIUM-4 (path/assert game) | ✅ THẬT | §D3 555 + §7 624-628 dùng `src/components/ai/__tests__/`; assert đổi (558-559); 3 file source-assert vào §7. |
| MEDIUM-5 (Stop→queued reject) | ✅ THẬT | `TurnAbortedError` (160, 407-419); game cũng nuốt (543-545). |
| MEDIUM-6 (useChatTurn deps stale) | ✅ THẬT | `buildDeps` callback deref `depsRef.current` (275-291). |
| MEDIUM-7 (DoD teamRunRegistry) | ✅ THẬT | §0 25 + §9 655 nêu ngoại lệ tường minh. |
| LOW-8 (viewStateCache) | ✅ THẬT | Entry field (82) + `EMPTY_VIEW_STATE` (188) + `refreshRunning` (152-158). |
| LOW-9 (prelude drop) | ✅ THẬT | Bỏ chặn; send thứ hai vào queue (422, 435). |
| LOW-10 (indicator) | ✅ THẬT | `ActiveAiTurnIndicator.tsx:295` → `abortAllChatTurns('user-stop')` (580); file vào eslint + §7. |
| LOW-11 | ✅ Chấp nhận hợp lý | Ghi rõ §D2 553 + §8; rút claim "local only". |

Kết luận: 10/10 fix đều là sửa thật, không đổi chữ. Rev 5 còn để lộ **3 finding mới** do chính cơ chế mới (send slot + install seam + holder), cộng vài điểm test/§7.

## Findings mới

### R2-HIGH-1 — Task D: `parseOutcome`/abort clear `holder.current = null` quá sớm hoặc không chạy ⇒ lượt sau đọc context chết HOẶC clear khi lượt khác đang chạy

- **Vị trí**: DESIGN §4 D1 (508, 521), §D2 (542-545).
- **Vấn đề**: DESIGN nói "`parseOutcome` set `holder.current = null`" và "nhánh abort cũng phải `holder.current = null`". Nhưng theo đúng code path §D2:
  - `outcome = await registry.submit(...)` resolve **sau khi cả turn xong**; `parseOutcome` chạy trong `try`. Với nhánh `isTurnAbortedError`, code **không** gọi `parseOutcome` (nó nằm trong `try`, abort ném vào `catch`) ⇒ theo mô tả §D2 543-545 `holder.current` **không được clear** khi abort ⇒ rò context cũ sang lượt sau (đúng điều 521 lo nhưng §D2 không làm).
  - Ngược lại, nếu clear trong `parseOutcome` sau `submit`, lượt kế đã xếp queue có thể chạy `prepare()` set `holder.current` **trước** khi lượt trước kịp `parseOutcome`? Không — pump serialize (active settle xong mới pump lượt kế, `finally` chạy trước). Nhưng thứ tự trong `finally` của pump: `next.resolve(await runtime.start())` **rồi** `finally{active=false;pump}` — `resolve` là microtask, `parseOutcome` chạy ở caller **sau** khi pump đã có thể đã start lượt kế (pump gọi `runtime.start` đồng bộ trong async IIFE). Thực tế: lượt 2 `prepare()` set `holder.current=ctx2`; lượt 1 `parseOutcome` (microtask caller) chạy sau → set `null` ⇒ **xoá context của lượt 2 đang chạy** ⇒ `runLoop` lượt 2 ném `GAME_TURN_CONTEXT_MISSING`.
- **Đề xuất**: Clear holder trong **chính registry pump** (sau `runtime.start` của lượt đó, trước `pump` kế) qua hook `onTurnSettled`, HOẶC holder theo `clientTurnId` (`Map<clientTurnId, ctx>`, `runLoop` đọc đúng theo id trong options). Không clear từ consumer async. Nếu giữ parseOutcome: chỉ clear khi `holder.current` còn là context của chính lượt đó (compare identity). Ghi rõ nhánh abort clear ở đâu (không phải parseOutcome).

### R2-HIGH-2 — Task A4: `ensureDefaultViewRegistry` "adopt-vs-replace" gây orphan registry chứa turn đang chạy (game bấm Gửi trước khi drawer mount)

- **Vị trí**: DESIGN §1 A4 (244), §2 B (269), §4 D2 (530), mount graph.
- **Vấn đề**: Drawer và game **cùng sống** trong workbench (`RightToolWindow` + `EditorArea`). Thứ tự mount không đảm bảo drawer trước. Nếu game (hoặc `useChatTurn`) chạy trước khi drawer cài registry:
  1. Game gọi `getInstalledRuntimeRegistry() ?? ensureDefaultViewRegistry()` → cài registry A, `submit` turn vào A.
  2. Drawer mount sau → nhánh `642 if (!globalTabTurnRegistry || globalDbInstance !== db)` tạo registry B và `installSharedRuntimeRegistry(B)`.
  3. Turn game đang chạy trong A **bị bỏ rơi**: `abortAllChatTurns`/`getInstalledRuntimeRegistry` trỏ B, A không còn ai tham chiếu tới seam ⇒ app-exit không abort nó, badge/monitor đọc B không thấy A. Trái "một owner".
- **Đề xuất**: `ensureDefaultViewRegistry` không tạo mới khi đã có registry được cài; drawer **adopt** registry đang cài nếu `db` khớp (chỉ tạo mới khi `db` đổi, có abort A trước). Nói rõ "một registry sống" được đảm bảo bởi `install` chứ không bởi "ai mount trước". Thêm test: game-submit-trước-rồi-drawer-mount → vẫn 1 registry, turn game còn trong `getSnapshot()`.

### R2-MEDIUM-1 — Task C2: `sendsByTabRef` được đọc nhưng KHÔNG có chỗ ghi; `markPrelude` false chỉ cho "send mới nhất" nhưng nhiều send cùng tab đều queue ⇒ cờ prelude treo

- **Vị trí**: DESIGN §3 C2 (350-355, 434, 386-389).
- **Vấn đề**:
  - Pseudo-code eager (350-363) **không** `.set(.add(...))` vào `sendsByTabRef`; chỉ có `currentSendByTabRef.set(turnTabId, sendId)` (ghi đè theo tab) + `cancelledSendsRef.delete`. Nhưng Stop (429) đọc `sendsByTabRef.current.get(tab)` để huỷ "mọi send đang xếp". Nếu không ai add, Stop chỉ huỷ đúng **send mới nhất**; các send cũ hơn đang queued (active=send0, queued=send1, send2 mới nhất) — user Stop: `currentSendByTabRef`=send2 huỷ, `sendsByTabRef` rỗng ⇒ send0/send1 không bị đánh cancelled ⇒ prepapre của send1 nếu đã vào slot... (pump đã `registry.abort` reject queue nên OK), nhưng prelude **đang chạy song song** không xảy ra vì slot serialize. Rốt cuộc đây là mâu thuẫn tài liệu: Stop đọc map không bao giờ được nạp ⇒ dead code, và lý do tồn tại (huỷ mọi send) không được thực thi thật.
  - `markPrelude(tab,false)` trong `finally` chỉ chạy khi `currentSendByTabRef.get(tab)===sendId` — tức chỉ send mới nhất clear cờ. Nhưng 2 send cùng tab: send0 vào slot (preparer chạy), send1 queue. `currentSendByTabRef`=send1. send0 finally: không phải newest ⇒ **không** clear `markPrelude`. send1 preparer chạy sau mới clear. Trong khoảng đó cờ prelude true đúng (còn turn). OK. Nhưng nếu send0 là send duy nhất và concurrent send1 tới **sau khi send0 finally**: `currentSendByTabRef` đã `delete` (388) rồi send1 set lại — ổn. Vấn đề thật: `markPrelude(true)` gọi ở eager mỗi send nhưng `cancelledSendsRef`/`currentSendByTabRef` không cân bằng khi send bị abort trước khi vào slot? Cancel qua `cancelledSendsRef.add(sendId)`; preparer khi chạy thấy cancelled → throw → `finally` clear. OK.
  - **Rò chính**: `sendsByTabRef` thiếu chỗ add = Stop không huỷ "sends đang xếp" như tài liệu khẳng định (434, 429). Và nếu thêm add, thiếu chỗ remove (chỉ `cancelledSendsRef.delete`, không `sendsByTabRef.delete(sendId)` / xoá tab khi rỗng) ⇒ Map phình theo thời gian.
- **Đề xuất**: Thêm rõ trong pseudo-code: eager `.add(sendId)` vào `sendsByTabRef.get(tab)` (tạo Set nếu chưa có); `finally` của preparer `.delete(sendId)` + xoá tab key khi rỗng. Hoặc bỏ `sendsByTabRef` nếu `registry.abort` đã reject đủ queue (chứng minh: slot+queue đều bị `abort`/`cancelled` phủ) ⇒ đơn giản hơn. Chốt 1 hướng, đừng để dead reference.

### R2-MEDIUM-2 — Task C2: hai send nhanh cùng tab khi tab RẢNH — send0 vào slot, send1 queue; nhưng `markPrelude(true)` của send1 khiến UI `preparing` dù send0 đã `streaming` (turnStatusForPaint)

- **Vị trí**: DESIGN §3 C2 (355, 437 `turnStatusForPaint`), `tabTypes.ts:10-20`.
- **Vấn đề**: `markPrelude(turnTabId,true)` ở eager cho **mỗi** send. Send1 (queued) set prelude true. `turnStatusForPaint(runtimeStatus, running, preludeActive)` (giữ nguyên): preludeActive xét `!running && !ACTIVE.includes(status)`; khi send0 đang streaming, `running=true` ⇒ prelude không đè ⇒ OK. Khi send0 **vừa xong** (status complete, running=false) còn send1 queued chưa vào slot: `preludeActive && !running && !ACTIVE` ⇒ trả `'preparing'` — đúng (send1 sắp chạy). Nhưng DESIGN 437 nói "preludeActive chỉ khi `!running && queuedCount === 0` để không ghi đè banner queue" — đây là **thay đổi** `turnStatusForPaint` signature/hành vi, chưa phản ánh vào danh sách file (§3 Files chỉ có `AIChatDrawer.tsx`, `AIChatDrawerIsolation.test.tsx`) và chưa có test. Widget nhận `queuedCount` field mới (`AiChatTurnSnapshot`, `AiChatWidget.tsx:57-66`) — **cần sửa `AiChatWidget.tsx` + interface**, chưa nằm trong Files §3.
- **Đề xuất**: Bổ sung `AiChatWidget.tsx` (thêm `queuedCount?: number` vào `AiChatTurnSnapshot`) + `runtime/tabTypes.ts` (nếu đổi `turnStatusForPaint`) vào Files §C, và thêm test widget hiển thị chip "Đang xếp hàng". Hiện §C Files thiếu 2 file bắt buộc.

### R2-MEDIUM-3 — Task C2/A2b: `Entry.active` là `boolean`, KHÔNG giữ reference tới pending đang ở slot ⇒ `abort` không đánh dấu được lượt đang prelude; Stop có thể để turn chạy tiếp

- **Vị trí**: DESIGN §1 A1 Entry (75 `active: boolean`), §A2b pump (130-147, 162), §3 C2 (424-433).
- **Vấn đề**: `pump` `shift()` pending ra khỏi `queue` **rồi** mới `active=true` và `await next.prepare()`. Trong cửa sổ await (compaction/grounding dài), pending đó **không còn trong `queue`**. A2b (162) nói "`abort` set `cancelled` cho mọi pending" — nhưng pending đang active đã rời queue, và Entry **không lưu reference tới nó** (`active` chỉ là boolean). ⇒ `registry.abort(key)` **không** đánh dấu được lượt đang prelude. Turn đó chỉ dừng nếu preparer tự thấy `cancelledSendsRef.has(sendId)` phía host (§379). Nhưng `handleStopGeneration` chỉ add sendId của `currentSendByTabRef` (send mới nhất) + `sendsByTabRef` (rỗng vì thiếu add — R2-MEDIUM-1). Ca send0 đang prelude (active) + send1 mới tới ghi đè `currentSendByTabRef`: Stop lấy send1, **send0 active tiếp tục** tới `runtime.start` và chạy dù user đã Dừng.
- **Đề xuất**: (a) Entry lưu `activePending: PendingTurn | null`; `abort` set `cancelled` cho cả `activePending` lẫn queue — để registry tự đảm bảo, không phụ thuộc host ref. Hoặc (b) chắc chắn host huỷ **mọi** sendId của tab (đòi R2-MEDIUM-1 add/remove đúng) AND currentSendByTabRef không ghi đè làm mất send cũ. Test: send0 đang prelude (await treo), send1 vào queue, Stop ngay → **cả hai** không tới `runtime.start` (`runLoop` spy không gọi).

### R2-LOW-1 — §7 verify thiếu `AiChatWidget.test.tsx` + `AIChatDrawer.test.tsx`/`AIChatDrawerRetry.test.tsx` liên quan prelude+queue đổi hành vi

- **Vị trí**: §7 (618-630).
- **Vấn đề**: §C2 đổi luồng send (bỏ prelude guard, queue, retry guard `pendingCount>0`). `AIChatDrawerRetry.test.tsx` có case "retry while…" và "Two rapid sends" hành vi phụ thuộc guard mới; `AiChatWidget.test.tsx` nếu thêm `queuedCount`. Không thấy trong §7. (Retry test: check nó assert abort-on-something.)
- **Đề xuất**: Thêm `tests/ai/AiChatWidget.test.tsx`, `tests/ai/AIChatDrawerRetry.test.tsx`, `tests/ai/AIChatDrawer.test.tsx` vào §7 (hoặc lý do loại trừ rõ).

### R2-LOW-2 — §A4 `installSharedRuntimeRegistry` không có "1 registry sống" invariant bảo vệ; gọi 2 lần với 2 registry khác nhau im lặng bỏ registry cũ

- **Vị trí**: §A4 (221-227).
- **Vấn đề**: `installSharedRuntimeRegistry(r)` chỉ gán; nếu caller cài r2 khi r1 đang sống, r1 orphan im lặng (xem R2-HIGH-2). Không abort/throw.
- **Đề xuất**: `install` khi đã có registry khác ⇒ `abortAll('app-exit')` registry cũ trước, hoặc throw `RUNTIME_REGISTRY_ALREADY_INSTALLED` (fail-fast, khớp triết lý §0.5). Ghi rõ contract.

## E. Kết luận Round 2

- Xác nhận: 10/10 finding vòng 1 đóng **thật**; LOW-11 chấp nhận hợp lý.
- **KHÔNG sạch**: 2 HIGH mới + 3 MEDIUM mới + 2 LOW mới do cơ chế send-slot / install-seam / holder.
- Blocker trước implement: **R2-HIGH-1** (holder clear sai timing → lượt 2 crash), **R2-HIGH-2** (orphan registry game-trước-drawer), **R2-MEDIUM-1/3** (Stop không huỷ đủ send đang prelude). R2-MEDIUM-2 (thiếu file widget `AiChatWidget.tsx` + `tabTypes.ts`) chặn tsc.
- Đề nghị: architect sửa R2-HIGH-1/2 + R2-MEDIUM-1/2/3 trong Rev 6, rồi re-review vòng 3.

Toàn bộ R2: **2 HIGH / 3 MEDIUM / 2 LOW** — chưa đạt zero-finding.

---

# ROUND 3 — Rev 6 (re-review)

Reviewer: solution-architect-reviewer · Ngày 2026-11-30
Đối tượng: `DESIGN.md` Rev 6 (836 dòng).
Trace: đọc lại Rev 6 + code `AIChatDrawer.tsx` (eager/preparer/retry/Stop/registry init 642, 796), `AIOfficeGame.tsx` + mount graph (`EditorArea.tsx:756` — game render theo workbench tab, unmount khi đổi tab), `aiOfficeGameChat.ts`, `chatRepo.ts` (sort `createdAt`+id), `AiChatWidget.tsx` (`AiChatTurnSnapshot`), `turnStatusForPaint.ts` + test pin, `tabTurnRegistry.test.ts`.

## Xác nhận đóng 7/7 R2 finding

| R2 finding | Đóng thật? | Ghi chú |
|---|---|---|
| R2-HIGH-1 (holder clear sai timing) | ✅ (còn lỗ lifecycle mới — R3-HIGH-1) | Bỏ clear, overwrite-only (§D1 624-628). Pump serialize ⇒ holder không bị ghi đè giữa runLoop CÙNG vòng đời component. |
| R2-HIGH-2 (orphan registry game-trước-drawer) | ✅ THẬT | `acquireSharedRegistry(db)` adopt khi cùng db (§A4 303-306); acquire thuần đồng bộ ⇒ không interleave. |
| R2-MEDIUM-1 (sendsByTabRef đọc mà không ghi) | ✅ THẬT | Xoá hẳn; Stop = `registry.abort(key)` phủ active+queue (§C2 474-488). |
| R2-MEDIUM-2 (thiếu widget/tabTypes ⇒ chặn tsc) | ✅ THẬT | `AiChatWidget.tsx` vào Files §C; `tabTypes.ts` **không** đổi; turnStatusForPaint test vào §7 (735); caller tự gộp preludeActive (496-500) khớp test pin. |
| R2-MEDIUM-3 (Entry.active boolean) | ✅ THẬT | `activePending: PendingTurn` (§A1 107); `abort` set cờ; pump check `next.cancelled` đồng bộ ngay trước `runtime.start` (202-206) ⇒ Stop không lọt tới start. |
| R2-LOW-1 (§7 thiếu test) | ✅ | AIChatDrawer/AIChatDrawerRetry/AiChatWidget đã trong §7 (733-735). |
| R2-LOW-2 (install 2 registry) | ✅ | Không export install; chỉ `acquire`/`reset` (§A4 285). |

## Findings mới

### R3-HIGH-1 — Task D: `holderRef` là `useRef` trong component, nhưng registry entry sống qua unmount ⇒ game remount đọc holder CŨ, roster stale (HIGH-B hồi quy qua vòng đời component)

- **Vị trí**: §D2 (634 `const holderRef = useRef<GameTurnHolder>({ current: null })`), §A4 (308 createDeps lần 2 bị bỏ), §A3b (255 không evict), mount graph `EditorArea.tsx:756`.
- **Kịch bản race cụ thể (chuỗi sự kiện)**:
  1. Game mount lần 1, `holderRef = A`. User gửi tin: `prepareGameChatTurn(db, ctx1, A, id1)` → `prepared.deps` đóng closure **A**; `submit(GAME_CHAT_KEY, prepare, {createDeps: () => prepared.deps})` ⇒ entry materialize deps→A. Turn 1 chạy, `holder.set(ctx1)`.
  2. User đổi workbench tab ⇒ `AIOfficeGame` **unmount** (`EditorArea` bỏ case). Drawer/game gọi `releaseView`; entry **không** bị evict (§A3b) ⇒ deps→A vẫn sống, turn chạy nền tới xong.
  3. User quay lại tab game ⇒ `AIOfficeGame` **mount lần 2**, `holderRef = B` (`{current:null}`), instance mới.
  4. User gửi tin 2: `prepareGameChatTurn(db, ctx2, B, id2)` → `prepare()` `holder.set(ctx2)` set **B**. Nhưng `submit(..., {createDeps: () => prepared.deps})` bị **bỏ qua** vì entry đã materialize (§A4 308). `runLoop` thực thi là deps CŨ đọc **A** = ctx1 (roster lượt 1).
  5. ⇒ Lượt 2: prompt/systemMessages dựng từ ctx2 (đúng) nhưng tool `office_roster` trả **roster ctx1** (stale). Sai dữ liệu tool theo lượt — đúng bug HIGH-B ban đầu, chỉ đổi điều kiện kích hoạt sang remount.
- **Vì sao test §D3 hiện tại không bắt**: test "roster đổi giữa 2 lượt" dùng **cùng** component/holder ⇒ xanh. Chưa có test unmount-remount.
- **Đề xuất**: Holder phải sống **bằng hoặc lâu hơn** registry entry, không theo component:
  - (a) Module-level singleton trong `aiOfficeGameChat.ts`: `export const gameTurnHolder: GameTurnHolder = …` (một per `GAME_CHAT_KEY`); cả `createGameTurnDeps` lẫn `prepare()` dùng nó. Component không tự tạo holder. Hoặc
  - (b) Holder thuộc registry entry (registry sở hữu per-turn state) — sạch hơn về "registry owner duy nhất".
  - Thêm test D3: gửi lượt 1 → unmount component → remount → gửi lượt 2 roster mới ⇒ `office_roster` lượt 2 = roster mới, **không** stale.
  - Kèm nit: `useRef<GameTurnHolder>({ current: null })` sai kiểu vì `GameTurnHolder` yêu cầu `set()` mà object `{current:null}` không có — cần wrapper thật.

### R3-MEDIUM-1 — Task B/C: `retry()` đi thẳng `runtime.retry()`, KHÔNG qua registry queue ⇒ registry không serialize retry; submit đến sau trong lúc retry chạy sẽ reject `TURN_IN_PROGRESS` hiện lỗi

- **Vị trí**: §B (368 `retry() → runtime.retry()`), §C (525 guard `phase!=='idle'||queuedCount>0`), code `AIChatDrawer.tsx:2217 turnRuntime.retry()`, pump §A2b (192-218).
- **Kịch bản**:
  1. Lượt trước lỗi, `phase='idle'`, `queuedCount=0`. User bấm "Thử lại" → guard cho qua → `turnRuntime.retry()` → `runtime.start(lastRequest)` chạy (running=true). Retry **không** tạo `activePending`, **không** vào queue ⇒ pump không biết đang bận.
  2. Trong lúc retry chạy, user gõ tin mới, bấm Gửi → `submit` → `enqueue` push queue → `pump`: `entry.activePending === null` (retry vô hình) và `queue.length===1` ⇒ pump shift, set `activePending`, gọi `entry.runtime.start()` **trong khi runtime đang running** ⇒ `start()` throw `TURN_IN_PROGRESS` (chatTurnRuntime.ts:336) ⇒ pump reject với lỗi **không phải** `TurnAbortedError` ⇒ catch §C2 rơi nhánh lỗi ⇒ hiện `inline-api-error-card` "Không thể hoàn tất phản hồi AI" dù user chỉ gửi tin bình thường.
- **Đề xuất**: registry sở hữu retry — thêm `registry.retry(key)` enqueue một PendingTurn kiểu retry (prepare trả `runtime`'s last request) để pump serialize chung. `handleRetry`/`useChatTurn.retry` gọi `registry.retry(key)` thay vì `runtime.retry()` trực tiếp. Test: retry đang chạy + submit mới ⇒ tin mới vào queue, chạy sau retry, không error card.

### R3-MEDIUM-2 — Task A4/C: `acquireSharedRegistry(db)` đặt trong thân render drawer; db swap gọi `abortAll('app-exit')` → `notify` → listener → `setState` giữa lúc render (React warning / có thể loop dưới StrictMode)

- **Vị trí**: §A4 (287-292 "`const registry = acquireSharedRegistry(db)`" ở vị trí `AIChatDrawer.tsx:642` = thân component), code 642 hiện tại, §A1 `notify` (150 `entry.listeners.forEach`).
- **Vấn đề**: HEAD (line 642) đặt init registry trong render body — chấp nhận được vì tạo registry là idempotent, không side effect quan sát được. Rev 6 **thêm** nhánh db-swap `abortAll('app-exit')` ngay trong acquire. Khi `db` prop đổi giữa hai lần render:
  1. Render thấy `acquireSharedRegistry(newDb)` → registry cũ khác db → `abortAll('app-exit')` chạy **đồng bộ trong render**.
  2. `abortAll` → mỗi entry `runtime.abort()` → publish `'aborted'` → `deps.onStatus` (drawer deps) → `patch tabRuntimes` + `setTurnRevision` → `setState` **trong lúc đang render** ⇒ React cảnh báo "Cannot update a component while rendering"; dưới StrictMode (double render) càng dễ.
  - Kích hoạt chủ yếu ở test (mỗi test seed `db` mới) và sqlite restart; hiếm ở prod nhưng là anti-pattern React rõ ràng.
- **Đề xuất**: Không gọi `acquire` (nhất là nhánh abort) trong render. Đưa vào `useMemo(() => acquireSharedRegistry(db), [db])` cho phần tạo/adopt, và tách nhánh db-swap abort sang `useEffect`/module helper (abort cũ **trước** khi switch, ngoài render). Hoặc acquire ở module scope như HEAD nhưng chuyển abortAll ra khỏi đường render. Ghi rõ contract "acquire không có side effect React-observable".

### R3-LOW-1 — Eager double-save + `getMessagesByThreadId` sort theo `createdAt` rồi `id` (UUID) ⇒ hai tin gửi trong cùng millisecond có thể hiển thị ngược thứ tự

- **Vị trí**: §A2c (231 eager save không await), `chatRepo.ts:142-146` (sort `createdAt`, tie-break `id.localeCompare`).
- **Vấn đề**: Hai send nhanh liên tiếp khởi động hai `saveMessage` độc lập; `createdAt = Date.now()` có thể trùng ms; tie-break bằng UUID v4 ngẫu nhiên ⇒ row B có thể sort trước row A ⇒ transcript hiển thị ngược dù queue chạy đúng thứ tự bấm. Không phải lỗi logic turn, nhưng phá test "queued message shows immediately"/"two rapid sends" nếu assert thứ tự hiển thị.
- **Đề xuất**: Ghi nhận; test assert thứ tự theo **turn order** (streamSignals) chứ không theo thứ tự render transcript, hoặc eager save chèn `seq` đơn điệu (ngoài scope — chỉ note).

### R3-LOW-2 — `acquireSharedRegistry` db-swap abort registry cũ nhưng KHÔNG `await drainPersistence` ⇒ assistant row đang persist vào db cũ có thể mất (rộng hơn app-exit pagehide)

- **Vị trí**: §A4 (275 abortAll + tạo mới), §8 (766-768).
- **Vấn đề**: `abortAll` gọi `runtime.abort()` (đồng bộ, không await `pendingSave`). Registry cũ bị thay ngay ⇒ `pendingSave` (assistant row → old db) không ai chờ; nếu db cũ là sqlite đang đóng thì row có thể mất. Tương tự app-exit nhưng db-swap xảy ra **trong phiên** (không phải unload) nên có thể await được.
- **Đề xuất**: Chấp nhận như app-exit (ghi §8) HOẶC trong `acquire` nhánh db-swap: `await` drain của registry cũ trước khi thay (acquire thành async) — nhưng đổi signature; nếu giữ sync thì ghi rõ đánh đổi. Không chặn.

## F. Kết luận Round 3

- Xác nhận: **7/7 R2 finding đóng thật**. Cơ chế gom-state-về-registry (phase/queuedCount/activePending/slot cancel) đúng và gỡ được R2-MEDIUM-1/3.
- **KHÔNG sạch**: 1 HIGH mới + 2 MEDIUM mới + 2 LOW mới — nhưng đều hẹp, fix nhỏ:
  - **R3-HIGH-1** (holder phải module/registry-scoped, không per-component) — **blocker**, kịch bản remount rõ ở trên.
  - **R3-MEDIUM-1** (retry phải qua registry queue) — nên fix cùng wave, tránh error card sai.
  - **R3-MEDIUM-2** (acquire abort trong render → setState-during-render) — nên fix (useMemo + effect).
  - LOW-1/LOW-2 ghi nhận.

Round 3: **1 HIGH / 2 MEDIUM / 2 LOW** — chưa zero. Rev 7 sửa R3-HIGH-1 + R3-MEDIUM-1/2 rồi re-review vòng 4.

---

# ROUND 4 — Rev 7 (re-review)

Reviewer: solution-architect-reviewer · Ngày 2026-11-30
Đối tượng: `DESIGN.md` Rev 7 (954 dòng).
Trace: Rev 7 + code `AIChatDrawer.tsx:642` (registry init), `EditorArea.tsx:756,986-998` (game render theo activeTab, một instance), `AIChatDrawer:2455-2472` (turn object hiện tại), `AiChatWidget.tsx:57-66` (`AiChatTurnSnapshot`), `AppIntelliJ/AIPopoutView/chatWindowDb` (db theo route), `chatTurnRuntime.ts` (start/abort/retry semantics).

## Xác nhận đóng 5/5 R3 finding

| R3 finding | Đóng thật? | Ghi chú |
|---|---|---|
| R3-HIGH-1 (holder per-component ⇒ remount stale) | ✅ THẬT | `gameTurnHolder` module-scoped IIFE (§D1 657-660); component bỏ holderRef (§D2 718); invariant grep + §9. Không còn path bind holder sau unmount. |
| R3-MEDIUM-1 (retry ra ngoài queue) | ✅ THẬT | `registry.retry(key)` enqueue `{kind:'retry'}` (§A2 190-208); pump serialize nhánh retry (§A2b 227-232); `retryInFlight` dedupe; `handleRetry` bỏ guard phase (§C2 603); `useChatTurn.retry` qua registry (§B 446). |
| R3-MEDIUM-2 (acquire abort trong render) | ✅ THẬT | acquire thuần sync, retire trên chuỗi `retiring` microtask (§A4 330-351); drawer `useMemo([db])` (366). |
| R3-LOW-1 (2 tin cùng ms đảo thứ tự) | ✅ Ghi nhận đúng | §8 861; test assert theo turn order. |
| R3-LOW-2 (db-swap mất assistant row) | ✅ Chấp nhận có ghi chú | `drainAllPersistence` nền + `awaitRetiredRegistries` (A4, §8). |

## Trace độc lập 5 ca then chốt §10

1. **Holder serialize (Q1).** runLoop chạy bên trong `runtime.start()` của lượt N. `chatTurnRuntime.start` await `deps.runLoop(...)` tới khi loop trả về, và loop await từng `dispatchToolCall` ⇒ khi `start` resolve, **không** còn tool call nào của N đọc holder. pump chỉ `prepare()` N+1 sau `finally` (N settled) ⇒ holder bị overwrite **sau** N xong. **Bất biến đúng**: N+1 không ghi đè holder khi N còn trong runLoop. ✔
2. **Retry dedupe + Stop-rồi-Retry (Q2).** `abort` null `retryInFlight` (A1 174) → click Retry tạo pending mới; pending retry cũ (đã cancelled) bị pump reject; `.finally` cũ check identity `entry.retryInFlight === oldPromise` → false (đã là new) ⇒ không xoá nhầm. Đúng **1** lượt retry chạy. ✔ (Double-click khi đang render: lần 2 thấy `retryInFlight` khác null → trả cùng promise.) ✔
3. **Acquire adopt StrictMode (Q3).** Double-render cùng `db` → lần 2 nhánh adopt, không retire. Retire chỉ khi `db` prop đổi thật. ✔
4. **Retire chained 2 lần db-swap liên tiếp.** `retiring = retiring.then(...)` tuần tự ⇒ registry 1 retire xong mới tới 2, không abort chồng; `getInstalled()` trỏ registry mới ngay (set sync trước khi chuỗi chạy). ✔
5. **Game một instance.** `EditorArea` render `renderViewContent(activeTab)` — chỉ 1 tab active ⇒ 1 `AIOfficeGame`; game không nằm trong `AIPopoutView`/`AiOfficeView`. Không có 2 game cùng lúc trong 1 JS context. ✔

⇒ 5 ca trace lại **khớp** mô tả architect. Không có HIGH/BLOCKER mới.

## Findings mới (đều hẹp)

### R4-MEDIUM-1 — `getInstalledRuntimeRegistry() ?? acquireSharedRegistry(db)` bỏ qua kiểm tra db ⇒ vi phạm chính bất biến "acquire adopt/abort theo db"

- **Vị trí**: §A4 (375), §B (413), §D2 (719 use implicit), code route db: `AIPopoutView` dùng `chatWindowDb`, main dùng `defaultDb` (`AppIntelliJ.tsx:67`).
- **Vấn đề**: `acquireSharedRegistry(db)` mới là chỗ check db-mismatch (adopt cùng db / retire+replace khác db). Nhưng game & `useChatTurn` gọi `getInstalled() ?? acquire(db)` — khi **đã có** registry được cài cho db KHÁC, `getInstalled()` trả nó (short-circuit), `acquire` **không được gọi** ⇒ dùng registry sai db, không abort. Đây là dạng thu hẹp của R2-HIGH-2 lọt qua vì short-circuit. Thực tế prod hiện khó trúng (game chỉ ở EditorArea=defaultDb; `useChatTurn` chưa có caller prod), nhưng nó **vô hiệu hoá** invariant đã tuyên bố, và `acquire(db)` đã tự idempotent/adopt nên `getInstalled() ??` là **thừa**.
- **Đề xuất**: Mọi call site (drawer/game/useChatTurn) gọi thẳng `acquireSharedRegistry(db)`; xoá tiền tố `getInstalled() ??`. `acquire` đã sync + an toàn render (retire nền). Test: cài registry dbA, rồi `acquireSharedRegistry(dbB)` từ game path → trả registry mới cho dbB, dbA bị retire.

### R4-LOW-1 — Test "R3-HIGH-1 unmount→remount" không thực sự unmount/remount component

- **Vị trí**: §D3 (759).
- **Vấn đề**: Test gọi `prepareGameChatTurn(db, ctx, clientTurnId)` (API đã bỏ tham số holder) + `releaseView` rồi submit lại — **không** mount/unmount `AIOfficeGame`. Vì API đã xoá holder param, test **không thể** tái hiện bug per-component kể cả nếu ai đó hồi quy. Guard thật là invariant grep (§D2 740). Test đang đặt tên sai kỳ vọng.
- **Đề xuất**: Hoặc đổi tên test cho đúng ("hai lượt liên tiếp cùng registry dùng roster mỗi lượt"), hoặc thêm test thật sự mount/unmount component (rồi gửi lượt 2) — hoặc unit test khẳng định hai lần gọi `createGameTurnDeps(db)` chia sẻ cùng `gameTurnHolder` (import `gameTurnHolder`, set ở dep A, đọc thấy ở dep B).

### R4-LOW-2 — Hai nguồn deps cho game: D1 trả `deps` nhưng D2 bỏ qua, D3 lại dùng `prepared.deps`

- **Vị trí**: §D1 (670 `deps: ChatTurnRuntimeDeps`), §D2 (727 `createDeps: () => createGameTurnDeps(db)`), §D3 (751 `createDeps: () => prepared.deps`).
- **Vấn đề**: `prepareGameChatTurn` vẫn trả `deps`, code prod (D2) **không** dùng mà gọi `createGameTurnDeps(db)` mới; test (D3) lại dùng `prepared.deps`. Cả hai tương đương (đều đọc module holder) nhưng hai đường = bẫy cho implementer (dễ tưởng `prepared.deps` là bắt buộc). 
- **Đề xuất**: Chốt **một** nguồn — bỏ `deps` khỏi return của `prepareGameChatTurn` (chỉ `{prepare, parseOutcome}`); D2/D3 đều `createDeps: () => createGameTurnDeps(db)`.

### R4-LOW-3 — (note, không chặn) Abort giữa runLoop: tool call muộn của lượt N có thể đọc holder N+1

- **Vị trí**: §D1 (711 khẳng định "lượt bị abort trước runtime.start không gọi runLoop").
- **Vấn đề**: Khẳng định đúng cho abort **trước** start. Abort **giữa** runLoop (advisory) có thể để một tool callback của N chạy sau khi N "settle" và pump đã `prepare()` N+1 (holder=N+1) ⇒ tool `office_roster` của N trả roster N+1. Vô hại: N đã aborted, kết quả bị bỏ; N+1 đọc đúng ctx của nó. Chỉ ghi nhận để không hiểu sai phạm vi bất biến.

## G. Kết luận Round 4

- 5/5 R3 finding đóng **thật**; 5 ca race then chốt trace lại đều khớp.
- **Không còn HIGH/BLOCKER.** Chỉ còn **1 MEDIUM hẹp** (R4-MEDIUM-1, fix 1 dòng `acquire(db)` thay `getInstalled() ?? acquire(db)`) + 2 LOW tài liệu/test.

**KHUYẾN NGHỊ: approve implement.** R4-MEDIUM-1 nên fix ngay trong Task A/B/D (một chỗ, rủi ro thấp) và **biến các bất biến sau thành test/grep trong §7/§9**:
1. `grep -rn "getInstalledRuntimeRegistry() ??" src` phải rỗng (mọi chỗ dùng `acquireSharedRegistry(db)`).
2. `grep -rn "GameTurnHolder" src | grep -v aiOfficeGameChat.ts` rỗng.
3. Test: cài registry dbA → `acquireSharedRegistry(dbB)` trả instance mới, dbA retire.
4. (tuỳ chọn) unit test hai `createGameTurnDeps` chia sẻ module holder.

Round 4: **0 HIGH / 1 MEDIUM (hẹp) / 3 LOW (tài liệu)** — không BLOCKER; chỉ còn hẹp, khuyến nghị approve implement + biến thành invariant/test.
