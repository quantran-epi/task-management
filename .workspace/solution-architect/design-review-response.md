# DESIGN-REVIEW response — quick 261130-q5y

Ngày: 2026-11-30 · Reviewer: solution-architect-reviewer · Responder: solution-architect
DESIGN.md: Revision 4 (đọc lại toàn bộ, không chỉ vá cục bộ)
Review gốc: `.planning/quick/261130-q5y-fix-to-n-b-finding-m-phase-2-task-1-unif/DESIGN-REVIEW.md`

## Kết luận

11/11 review finding đã xử lý: 10 sửa, 1 chấp nhận có lý do (LOW-11, pre-existing).

## HIGH

### HIGH-1 — pre-start patch xoá UI lượt đang chạy / ẩn card approval / dead-lock ✅ ĐÃ SỬA
- **Sửa**: `handleSendTurn` tách 2 pha trong DESIGN §C2.
  - **Eager** chỉ patch: `error:null`, `lastSubmittedText`, `retryUserMessageId:null`. Tuyệt đối **không** `streamingText`/`toolEvents`/`status`/`pendingConfirmation`.
  - **Reset** (`streamingText:''`, `toolEvents:[]`, `streamingStatus:'preparing'`) dời vào đầu `prepareTurn` — chỉ chạy khi entry đã được cấp slot, tức lượt trước đã settle.
- **Dead-lock ca 3**: chọn *queue, giữ card*. `pendingConfirmation` không bị eager clear ⇒ card còn render; lượt mới xếp sau, chạy sau khi user resolve (active settle → pump). Thêm copy phụ khi có `pendingApproval` + `queuedCount > 0`.
- **Test**: DESIGN §C2 test 1 (text lượt 1 không bị xoá khi queue lượt 2) + test 4 (send khi park approval: card còn hiện, chip xếp hàng, resolve thì lượt 2 chạy, không dead-lock).

### HIGH-2 — deps per-turn đóng băng (roster stale) ✅ ĐÃ SỬA
- **Nguyên nhân gốc**: `materialize` trả runtime cũ ⇒ `createDeps` lần gửi sau bị bỏ; roster nằm trong closure `runLoop`.
- **Sửa**: thêm `GameTurnHolder { current: GameTurnContext | null }`. `createGameTurnDeps(db, holder)` dựng **một lần**, `runLoop` đọc `holder.current` tại thời điểm chạy. `holder.current` chỉ set trong `prepared.prepare()` (chạy trong slot), clear khi `parseOutcome`/abort.
- **Test**: "roster đổi giữa 2 lượt ⇒ office_roster lượt 2 = roster mới" (DESIGN §D3).

### HIGH-3 — singleton làm mất cô lập test + mất seam reset db ✅ ĐÃ SỬA
- **Bỏ hoàn toàn singleton ngầm.** `createTabTurnRegistry(createDeps)` giữ nguyên như HEAD ⇒ mỗi lần gọi trả registry **độc lập**; `tests/ai/tabTurnRegistry.test.ts` (4 `createTabTurnRegistry`, key `thread-a` trùng) xanh không đổi.
- **Seam tường minh**: `installSharedRuntimeRegistry(registry|null)`, `getInstalledRuntimeRegistry()`, `abortAllChatTurns(reason)`. Drawer cài registry nó tạo (sẵn logic `globalDbInstance !== db`); khi db đổi → `abortAll('app-exit')` + uninstall + cài mới.
- `useChatTurn` và game modal dùng `getInstalledRuntimeRegistry() ?? ensureDefaultViewRegistry()`; drawer cài registry nó tạo ⇒ khi cả hai cùng sống vẫn đúng **một** owner. Không có singleton ngầm (factory `createDeps` là optional), không rò state giữa test.
- **§7 verify bổ sung**: `tests/ai/tabTurnRegistry.test.ts`.

## MEDIUM

### MEDIUM-4 — path test game sai + source-assert cũ ✅ ĐÃ SỬA
- Path đúng `src/components/ai/__tests__/` trong DESIGN §D3, §7, và E2 verify.
- Cập nhật assert trong `aiOfficeGameChat.test.ts`: `createGameChatTurn(` → `prepareGameChatTurn(`; bỏ `chatApproval &&`; thêm assert mới `getViewState(GAME_CHAT_KEY)` / `registry.abort(GAME_CHAT_KEY`.
- **§7 thêm 3 file source-assert**: `aiOfficeGameApprovalKey.test.ts`, `aiOfficeGameAssignment.test.ts`, `aiOfficeGameRightPanel.test.ts`.

### MEDIUM-5 — Stop lượt queued lọt catch, hiện lỗi ✅ ĐÃ SỬA
- Thêm `TurnAbortedError` + `isTurnAbortedError` trong registry. Catch của send + game phân loại: abort → `status:'idle'`, không `patchTurnError`. Test "stop during queued prelude": không có `inline-api-error-card`, `pendingCount === 0`.

### MEDIUM-6 — `useChatTurn` deps stale khi host truyền deps mới ✅ ĐÃ SỬA
- `buildDeps()` trả callback **deref `depsRef.current` tại thời điểm gọi**, không đóng băng object. Ví dụ `runLoop: (o) => depsRef.current.runLoop(o)`, `onToolEvent: (e) => depsRef.current.onToolEvent?.(e)`. Giữ liveness như HEAD. Test: render lại với `onToolEvent` spy mới, chạy turn, assert spy mới được gọi.

### MEDIUM-7 — DoD claim đá `teamRunRegistry.ts` ✅ ĐÃ SỬA
- Nguyên tắc §0 nêu ro: `createChatTurnRuntime` là engine duy nhất **cho 3 shell (drawer/team-chat UI/game)**.
- DoD §9 scoped rõ: "không còn `createChatTurnRuntime` trong **host/shell** (`useChatTurn.ts`, `AIChatDrawer.tsx`, `AIOfficeGame.tsx`, `aiOfficeGameChat.ts`)".
- §0 ghi ngoại lệ tường minh: `teamRunRegistry.ts:38` (1 runtime/agent cho batch) giữ nguyên, ngoài wave.

## LOW

### LOW-8 — `Entry` thiếu `viewStateCache` ✅ ĐÃ SỬA
- Thêm `viewStateCache: ConversationViewState` vào `Entry`, khởi tạo `idle` khi tạo entry, rebuild trong `notify()` **và** `pump()` (qua `refreshRunning` khi slot bắt đầu/kết thúc). `getViewState` trả `entry.viewStateCache` (stable ref). Thêm `EMPTY_VIEW_STATE` const module-level cho fallback `useSyncExternalStore`. Test §A5: cùng reference tới `notify`.

### LOW-9 — prelude drop send ✅ ĐÃ SỬA
- Bỏ chặn theo `preludeTabs`. Gửi trong cửa sổ prelude → `submit` xếp queue thay drop. `preludeTabs` chỉ còn cờ UI (markPrelude eager). Test §C2 test 1.

### LOW-10 — E1 "nên đổi" mềm ✅ ĐÃ SỬA (hard task)
- `ActiveAiTurnIndicator.tsx:311` chuyển: `aiTurnManager.abortAll()` → `abortAllChatTurns('user-stop'); aiTurnManager.abortAll();`. Lý do: game chat không đăng ký với manager; registry là owner thật nên "Dừng tất cả" phải đi qua `abortAllChatTurns`.
- Thêm file `ActiveAiTurnIndicator.tsx` vào eslint list + `ActiveAiTurnIndicator.test.tsx` vào §7.

### LOW-11 — `clearTranscript` xoá team thật ⚠️ CHẤP NHẬN (ghi rõ)
- **Lý do**: pre-existing (`AIOfficeGame.tsx:932-941`, gọi `clearGameTeamTranscript(db, flowContext.teamId)`, confirm-gated). Không do wave Phase 2 Task 1 gây ra, không thuộc 8 finding gốc. Sửa đổi hành vi này là thay đổi scope/policy (game transcript có persist team thật từ task khác), cần quyết định riêng + UAT.
- **Hành động**: DESIGN §D2 + §8 rút lại claim "transcript local only / không đụng dữ liệu team". Ghi rõ `clearTranscript` xoá `chatMessages` + `teamMessages` của team thật, có confirm. Không sửa code trong wave này.
- **Theo dõi**: nếu muốn giữ "game transcript local only", cần một quick riêng tách `clearTranscript` khỏi `clearGameTeamTranscript` và có confirm copy chính xác hơn.

## Sai lệch doc → sửa luôn

Ngoài 11 finding: sửa `submit` signature trong A2 body đã đồng bộ options object (bản trước còn snippet positional); `prepareGameChatTurn` trả `{ prepare, deps, parseOutcome }` (trước trả `{ request }` sau khi bị `clientTurnId` closure) để request không bị freeze; thêm `lastUserText` vào `GameTurnContext`; thêm `refreshRunning` cho `viewStateCache` để `running` phản ánh slot (A2b).

## Chốt sau APPROVE — Rev 9 (M-1, E-M1)

### M-1 — gửi tin khi AI đang stream: chốt **(a) UI không cho gửi** ✅
- Kiểm code thật: `ChatInputBar.tsx:216,250,273,793` khoá textarea + Enter khi `isStreaming`; `AiChatWidget` truyền `isStreaming={isTurnActive}` với `ACTIVE_STAGES = preparing|tool|streaming|synthesizing`. Đây là guard HEAD, không phải bug của wave.
- **Quyết định**: giữ nguyên. Queue ở registry vẫn là cơ chế đúng và vẫn được test, nhưng đường UI vào queue chỉ còn: **approval-park** (`awaiting-approval` không thuộc `ACTIVE_STAGES` ⇒ composer mở), **retry**, **game chat** (nút Gửi chỉ disable khi draft rỗng ⇒ gửi khi chạy là hợp lệ).
- **Hệ quả UX (chấp nhận)**: không gõ thêm được tin thứ 2 khi AI đang trả lời ở drawer. Đổi lại không có prelude chồng nhau, không có tin xếp hàng vô hình. Muốn mở lại sau: tách "khoá Enter" khỏi "khoá textarea" + UAT riêng — ngoài wave.
- **Sửa DESIGN**: §C-test#1 đổi thành test **cấp handler** (gọi `handleSendTurn` trực tiếp khi lượt 1 đang chạy); bỏ claim "UI gửi khi streaming". Test #2 chuyển hẳn sang đường approval-park.
- DESIGN §C2, §9.

### E-M1 — invariant 2 owner ở "Dừng tất cả" ✅ ĐỦ, bổ sung grep
- Sau E1 có đúng hai owner turn: **registry** (drawer/game/useChatTurn) và **`aiTurnManager` + `teamRunCoordinator`** (team run). Không có owner thứ ba vì mọi `aiTurnManager.registerTurn` (3 file: `AIChatDrawer.tsx:694`, `useChatTurn.ts:104`, `teamRunCoordinator.ts:2437/2448`) đều tiêm closure `abort` trỏ về owner thật.
- Hai lời gọi idempotent và độc lập thứ tự (abort lần hai = no-op; `abortAll` manager cũng idempotent) ⇒ chèn `abortAllChatTurns` không sinh double-abort/persist/finishTurn.
- Tái phát chỉ khi thêm host turn không-qua-registry và không đăng ký manager. Chốt ở §9 DoD; Task 2 thu về một owner rồi xoá `aiTurnManager.abortAll()` khỏi indicator.
- DESIGN §E1, §9, §10.

## Round 4 — Rev 8 (0 HIGH; APPROVE IMPLEMENT)

### R4-MEDIUM-1 — short-circuit `getInstalled() ?? acquire(db)` ở call site ✅ ĐÃ SỬA
- **Bỏ hẳn** short-circuit. `acquireSharedRegistry(db)` đã idempotent (cùng db → adopt) nên hai đường thừa nhau, chỉ một đường được test.
- Call site: `AIChatDrawer` `useMemo(() => acquireSharedRegistry(db), [db])`; `useChatTurn` gọi thẳng với `depsRef.current.db`; `sendGameChat` gọi thẳng. `getInstalledRuntimeRegistry()` chỉ còn để **đọc** (badge/debug/test), không dùng để quyết định cài.
- Invariant: `grep -rn "getInstalledRuntimeRegistry() ??" src` → rỗng.
- DESIGN §A4 (bảng call-site), §B, §D2, §9.

### R4-LOW-1 — test "unmount→remount" không trung thực ✅ ĐÃ SỬA (đổi cách test)
- Unit test game-chat không mount component ⇒ "unmount→remount" là mô tả sai. Đổi thành **2 bộ deps chia sẻ cùng module holder**: `depsA/depsB` dựng ở hai thời điểm, chạy lần lượt A→B→A, `office_roster` phải theo lần `set` gần nhất ⇒ chứng minh holder module-scoped không stale. Ca `releaseView` không abort vẫn giữ (ở test khác trong file) nhưng không mang tên "unmount→remount".
- DESIGN §D3, §8.

### R4-LOW-2 — hai nguồn deps game ✅ ĐÃ SỬA
- Chốt **một** nguồn: `prepared.deps`. `submit`'s `createDeps: () => prepared.deps`. `createGameTurnDeps` **không export** (chỉ `prepareGameChatTurn` dùng nội bộ). Invariant grep `createGameTurnDeps` ngoài `aiOfficeGameChat.ts` → rỗng.
- DESIGN §D1, §D2, §9.

### R4-LOW-3 — abort giữa `runLoop` ⚠️ GHI CHÚ, KHÔNG SỬA
- Holder đã `set(ctx)` trước `runtime.start`; pump serialize nên không ai ghi đè trong lúc `runLoop` chạy ⇒ abort giữa chừng vẫn đọc đúng ctx của lượt đó. Không có nhánh nào cần ctx khác sau abort. Ghi chú tại §D1.

### Tự kiểm Rev 8
Bảng 6 ca ở DESIGN §10 "Tự kiểm Rev 8": gọi thẳng `acquire` không đổi hành vi adopt; `prepared.deps` chỉ dùng khi entry chưa materialize (§A3c), còn `runLoop` đọc holder lúc chạy nên không stale; bỏ test unmount không mất coverage vì component không giữ state (invariant grep); `createGameTurnDeps` đổi visibility không phá test cũ (grep bắt).

## Round 3 — Rev 7

### R3-HIGH-1 — holder per-component ⇒ remount đọc holder cũ, roster stale ✅ ĐÃ SỬA
- **Nguyên nhân**: registry entry sống qua unmount (§A3b), nhưng `holderRef` chết theo component. Mount lần 2 tạo holder B trong khi deps cũ vẫn đóng holder A ⇒ `office_roster` lượt 2 trả roster lượt 1.
- **Sửa**: `gameTurnHolder` khai báo **một lần ở module scope** `aiOfficeGameChat.ts` (1 per `GAME_CHAT_KEY`); `createGameTurnDeps(db)` và `prepare()` cùng đọc holder đó. `AIOfficeGame.tsx` không còn `useRef` holder. Invariant kiểm bằng grep (`GameTurnHolder` ngoài `aiOfficeGameChat.ts` phải rỗng).
- Test: gửi lượt 1 (roster A) → `releaseView('game-modal')` (mô phỏng unmount) → gửi lượt 2 (roster B) cùng key ⇒ `office_roster` = B.
- DESIGN §D1, §D2, §D3, §9.

### R3-MEDIUM-1 — retry ngoài queue ⇒ submit sau ăn `TURN_IN_PROGRESS` + error card sai ✅ ĐÃ SỬA
- **Sửa**: `registry.retry(key, { viewId })` enqueue `PendingTurn{ kind:'retry' }`; pump serialize như lượt thường. `handleRetry`/`useChatTurn.retry` gọi `registry.retry`, **bỏ** guard phase (bận thì xếp sau). `runtime.retry()` `NO_TURN_TO_RETRY` propagate nguyên vẹn.
- **Dedupe retry**: `entry.retryInFlight` — double-click Retry trả cùng promise ⇒ `runtime.retry` chạy 1 lần; `abort(key)` clear cờ để Stop rồi Retry lại được. `handleRetry` guard bằng `peek(key)` (không ensure, không tạo entry rỗng).
- Test: retry đang chạy + submit mới ⇒ submit vào queue, không `inline-api-error-card`; `retry(key)` × 2 không await ⇒ `runtime.retry` 1 lần.
- DESIGN §A2, §A2b, §B, §C2, §D3.

### R3-MEDIUM-2 — acquire abort trong render ⇒ setState-during-render ✅ ĐÃ SỬA
- **Sửa**: `acquireSharedRegistry` **thuần đồng bộ, không phát callback nào**. db-swap cài registry mới ngay, registry cũ retire trên chuỗi microtask (`abortAll('app-exit')` + `drainAllPersistence`); `awaitRetiredRegistries()` cho test/teardown. StrictMode double-render cùng db ⇒ adopt, không retire.
- Test: `acquire(dbB)` trả instance mới **trong khi** spy abort của registry cũ chưa được gọi; `await awaitRetiredRegistries()` rồi mới assert abort + drain.
- Drawer: `const registry = useMemo(() => acquireSharedRegistry(db), [db])`.
- DESIGN §A4, §A5.

### R3-LOW-1 — hai tin cùng ms đảo thứ tự transcript ⚠️ GHI NHẬN, KHÔNG SỬA
- **Lý do**: `getMessagesByThreadId` sort `createdAt` (ms) rồi tie-break `id.localeCompare` (`chatRepo.ts:142-146`), UUID v4 ngẫu nhiên ⇒ hai row cùng ms có thể sort ngược. Đây là hành vi **pre-existing** của repo, ngoài phạm vi 8 finding.
- **Hành động**: test "two rapid sends"/"queued message shows immediately" assert thứ tự theo **turn order** (`streamSignals`), không theo thứ tự render transcript. Muốn sửa tận gốc cần thêm `seq` đơn điệu vào schema — quick riêng.
- DESIGN §8.

### R3-LOW-2 — db-swap không chờ drain ⇒ có thể mất assistant row ⚠️ CHẤP NHẬN CÓ CHỦ ĐÍCH
- **Sửa một phần**: registry cũ giờ có `drainAllPersistence()`, chạy trong retire nền; `awaitRetiredRegistries()` cho test/teardown.
- **Không** làm acquire async/block render: render không được await; row vào db cũ vẫn là best-effort như app-exit `pagehide`. Ghi rõ đánh đổi §8.
- DESIGN §A4, §8.

### Tự kiểm Rev 7 (14 race của chính fix mới — 3 ca `retryInFlight` + `peek` bổ sung khi rà lại lần cuối)
Ghi ở DESIGN §10 "Tự kiểm Rev 7": holder module-scoped không ghi đè giữa hai lượt (pump serialize); `kind:'retry'` chưa materialize/no lastRequest/Stop đều có hành vi xác định; retire chain tuần tự với 2 lần db-swap; `getInstalled` không bao giờ trả registry đã retire; `drainPersistence` không chờ provider; eager user row không trùng khi retry; **double-click Retry chỉ 1 lượt** (`retryInFlight`); **Stop rồi Retry không kẹt cờ**; `peek` không tạo entry rỗng.

## Round 2 — Rev 6

### R2-HIGH-1 — holder clear sai timing ⇒ lượt 2 crash `GAME_TURN_CONTEXT_MISSING` ✅ ĐÃ SỬA
- **Nguyên nhân**: `submit`'s `resolve` chạy ở microtask caller; pump `finally` có thể đã chạy `prepare()` lượt 2 (set holder ctx2) trước `parseOutcome` lượt 1 ⇒ clear xoá ctx2. Abort path không gọi `parseOutcome` ⇒ clear ở đó là dead code.
- **Sửa**: holder **overwrite-only** (`readonly current` + `set(ctx)`), không có chỗ nào set `null`. An toàn vì `runLoop` chỉ chạy bên trong `runtime.start` của lượt đã `prepare()` (đã set ctx mới); lượt abort trước `start` không gọi `runLoop`. Test: lượt 1 xong → lượt 2 ngay (roster mới); lượt 1 abort rồi lượt 2.
- DESIGN §D1, §D3.

### R2-HIGH-2 — game submit trước drawer ⇒ orphan registry ✅ ĐÃ SỬA
- **Sửa**: bỏ `ensureDefaultViewRegistry` + `installSharedRuntimeRegistry`. Một hàm duy nhất `acquireSharedRegistry(db)`:
  - chưa có → tạo + cài;
  - có + cùng db → **ADOPT** (trả nguyên instance, không tạo, không abort);
  - có + khác db → `abortAll('app-exit')` cũ, tạo mới.
- **Không nhận factory**: mỗi `get/submit` truyền `createDeps` riêng ⇒ adopt không tranh chấp "factory của ai thắng".
- Drawer, game, `useChatTurn` đều `getInstalled() ?? acquireSharedRegistry(db)`.
- **R2-LOW-2 cùng đóng**: `install` không export ⇒ bất biến "một registry sống" chỉ thực thi ở một chỗ; không thể cài 2 registry im lặng.
- Test: hai lần `acquire(db)` → cùng instance; `acquire(dbB)` → abort cũ (spy); adopt không giẫm deps.
- DESIGN §A4, §A5, §B, §D2, §D3.

### R2-MEDIUM-1 — `sendsByTabRef` đọc mà không ghi ✅ ĐÃ SỬA (xoá)
- **Sửa**: xoá `sendsByTabRef`, `cancelledSendsRef`, `currentSendByTabRef`, `sendId`, `preludeTokenRef`, `preludeSeqRef`, `preludeTabs`. Stop chỉ gọi `registry.abort(key)` — nó phủ `activePending` + queue + runtime. Không còn bookkeeping để lệch hay phình.
- DESIGN §C2 nguyên tắc 2.

### R2-MEDIUM-3 — `Entry.active` boolean không giữ pending ✅ ĐÃ SỬA
- **Sửa**: `activePending: PendingTurn | null`; `pump` gán reference; `abort` set `activePending.cancelled = true` ⇒ ca send0 đang prepare (await treo) + send1 queued + Stop: cả hai không tới `runtime.start`.
- Preparer nhận `TurnSlot` (`isCancelled()`) — huỷ nhìn thấy được ngay cả trong `await` dài.
- Test: A5 "preparer cancel giữa await" (runLoop 0 lần) + C2 test 3/7 tầng drawer.
- DESIGN §A1, §A2b, §C2.

### R2-MEDIUM-2 — thiếu `AiChatWidget.tsx`/`tabTypes.ts` (chặn tsc) ✅ ĐÃ SỬA
- **Sửa**: §C Files thêm `src/components/ai/AiChatWidget.tsx` (`AiChatTurnSnapshot` thêm `queuedCount?: number`), chip "Đang xếp hàng · N lượt" + copy khi card pending; §7 thêm `AiChatWidget.test.tsx` + `turnStatusForPaint.test.ts`.
- **Không đổi `tabTypes.ts`**: `turnStatusForPaint(status, running, preludeActive)` giữ nguyên signature (đang được `tests/ai/turnStatusForPaint.test.ts` pin 8 case); drawer tự gộp `preludeActive = phase==='preparing' || queuedCount>0`. Ít xâm lấn hơn đề xuất gốc của review, cùng kết quả.
- DESIGN §C2, §7.

### R2-LOW-1 — §7 thiếu test liên quan ✅ ĐÃ SỬA
- Thêm `tests/ai/AiChatWidget.test.tsx`, `tests/ai/AIChatDrawer.test.tsx`, `tests/ai/AIChatDrawerRetry.test.tsx`; ghi rõ `AIChatDrawerRetry.test.tsx:176` fail pre-existing ở HEAD, không chặn.

### R2-LOW-2 — `install` không bảo vệ bất biến ✅ ĐÃ SỬA
- `installSharedRuntimeRegistry` không export; chỉ `acquireSharedRegistry` + `resetSharedRegistry` (test/teardown). Xem R2-HIGH-2.

### Tự rà Rev 6

Kiểm thêm race do Rev 6 sinh ra (bảng §10 "Tự rà Rev 6" trong DESIGN): pump check→start không có await; `notify` idempotent (early-return khi mọi field bằng cache) ⇒ không loop; `activePending.cancelled` không bị `finally` ghi đè; unmount không huỷ prelude (bỏ `mountedRef` bail — trái requirement 8); Stop giữa prelude chờ network huỷ qua `hostSignal`; `acquire` không gọi trong render.

## Rev 5 — tự rà sau khi đóng review

Phát hiện thêm 1 lỗi thật trong bản Rev 4 (không nằm trong review): prelude-token **theo tab**, mỗi send ghi đè ⇒ hai send nhanh cùng tab thì send 1 thấy "stale" khi send 2 tới, bỏ lượt — nhưng user row của send 1 đã ghi eager ⇒ transcript có tin không bao giờ được trả lời (orphan). Đã đổi sang `sendId` cấp eager + `cancelledSendsRef` (Set) + `sendsByTabRef` (Map<tab, Set<sendId>>); Stop huỷ đủ mọi send của tab; thêm test "two rapid sends on an idle tab both run". DESIGN §C2 + Rev 5 row.

## Verify không đổi

`npx tsc --noEmit`; `npx eslint <scoped>`; `npx vitest run <scoped>`; `git diff --check`.
Wave này KHÔNG push (coordinator push).

## Sẵn sàng implement

DESIGN Rev 4 + file này. Coordinator giao implement-worker từ Task A.
