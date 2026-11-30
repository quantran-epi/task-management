# solution-architect — quyết định thiết kế (quick 261130-q5y)

Cập nhật: 2026-11-30 · Chi tiết đầy đủ ở `.planning/quick/261130-q5y-fix-to-n-b-finding-m-phase-2-task-1-unif/DESIGN.md`

## Quyết định đã chốt + lý do

1. **Registry wrap callbacks engine** (thay vì host truyền closure) — vì runtime sống lâu hơn view; nếu không wrap, view remount không thấy state và closure cũ bị stale. Fix gốc cho HIGH-1 + MEDIUM-5, không phải vá.
2. **Registry giữ view state snapshot** (`status/streamingText/toolEvents/pendingApproval`) + `subscribeView`/`getViewState` + `viewsOf(key)` — một nguồn sự thật cho: badge (LOW-6), game modal reopen (MEDIUM-5), clear card theo mọi alias (HIGH-2).
3. **Fail-fast `RUNTIME_DEPS_UNRESOLVED`**, entry lazy `runtime: ChatTurnRuntime | null`, `submit(key, preparer, { createDeps, viewId, clientTurnId })` — bỏ vĩnh viễn `{} as ChatTurnRuntimeDeps` (MEDIUM-3). `submit` materialize trước khi vào queue để crash ở call site. Mọi method null-safe (`abort`→`runtime?.abort()`, `getSnapshot` lọc `runtime !== null`).
3b. **Preparer lazy chạy trong slot queue, huỷ qua `TurnSlot`** (Rev 6): hai prelude cùng thread chồng nhau sẽ phá compaction/history/user-row. Nên `submit` nhận `(slot) => Promise<ChatTurnRequest>`; prelude chạy khi có slot. `abort(key)` set `activePending.cancelled` + queue + runtime; preparer hỏi `slot.isCancelled()` tại checkpoint ⇒ không có token/send-id ở host.
3c. **Cache `viewStateCache`** trong entry, rebuild trong `notify` — `useSyncExternalStore` gọi snapshot mỗi render, object mới mỗi lần ⇒ loop.
3d. **Entry không evict** khi `views` rỗng (requirement 8: background sống qua tắt tab). Chỉ `abortAll`/app-exit xoá. Ghi `ponytail:` ở `releaseView` nêu ngưỡng memory nếu sau này cần.
3e. **Deps entry không stale**: drawer factory dựng deps qua ref (`runDrawerTurnLoopRef`, `policyStateRef`, `tabRuntimesRef`) nên closure cũ vẫn đọc giá trị mới; registry factory chỉ áp cho entry chưa materialize; deps đã materialize phải tự deref ref (Rev 4, MEDIUM-6).
4. **Một đường acquire registry** (Rev 6, thay Rev 4): `createTabTurnRegistry` vẫn tạo registry độc lập (test isolation giữ nguyên). Registry sống cài qua **`acquireSharedRegistry(db)`** duy nhất: chưa có → tạo; cùng db → adopt; khác db → `abortAll('app-exit')` + tạo mới. Không nhận factory (mỗi call site truyền `createDeps`). `installSharedRuntimeRegistry`/`ensureDefaultViewRegistry` bị **xoá**. `resetSharedRegistry` chỉ cho test/teardown.
5. **Unmount/close = releaseView, không bao giờ abort** — kể cả `useChatTurn` `background:false` (HIGH-1). Chỉ Stop người dùng / app-exit abort.
6. **Drawer route mọi send qua `registry.submit` + `clientTurnId`** (MEDIUM-4); không guard `isRunning`, không prelude-token ở host. UI bày trạng thái qua `viewState.phase`/`queuedCount` (Rev 6).
7. **Game conversation id cố định** `ai-office-game` + `prepareGameChatTurn` trả `{prepare, deps, parseOutcome}`; per-turn data qua `GameTurnHolder` **overwrite-only** (`set(ctx)`, không clear — Rev 6, R2-HIGH-1); `runLoop` đọc `holder.current` lúc chạy. Bỏ `createGameChatTurn` tạo runtime mỗi lần gửi.
8. **App-exit seam duy nhất = `useTeamRunTeardown`** (đã mount `AppIntelliJ.tsx:49`, pagehide + Tauri onCloseRequested) — thêm `abortAllChatTurns('app-exit')`, không tạo hook/file mới (LOW-7).
9. **`runtime/approvalConflict.ts` dùng chung** cho `APPROVAL_ALREADY_PENDING` — TeamWorkspace re-export để không phá import; game dùng trong deps `onToolEvent` (LOW-8).

## File/dòng đã đọc và chạm

- `src/components/ai/runtime/conversationRuntimeRegistry.ts` (163 dòng) — A.
- `src/components/ai/runtime/tabRuntimes.ts` — A.
- `src/components/ai/runtime/useChatTurn.ts` — B: bỏ 2 Map global (53-55), unmount 190-194, `start` 196-214, `abort` 230-235, deps factory 84-150.
- `src/components/ai/AIChatDrawer.tsx` — C: approval 1426-1443, guard 1461-1471, `runtime.start` 1899, badge 1245-1251, retry ~2211; factory 642-796.
- `src/components/ai/aiOfficeGameChat.ts` — D: tách `prepareGameChatTurn`.
- `src/components/ai/AIOfficeGame.tsx` — D: state 345-348, send 943-992, close 650-661, UI 2646-2720.
- `src/hooks/useTeamRunTeardown.ts` — E.
- `src/components/ai/office/TeamWorkspace.tsx:106-125` — E.
- Tests: conversationRuntimeRegistry, useChatTurn, AIChatDrawerIsolation, aiOfficeGameChat, mới approvalConflict + chatTurnTeardown.

## Thứ tự task

A → (B → C) | (D) | (E sau A). 5 commit atomic: A, B, C, D, E.

## Rev 9 — chốt M-1 + E-M1

1. **M-1: composer disable khi stream là đúng** — giữ `ChatInputBar` `isStreaming`; queue từ UI chỉ qua approval-park, retry, game chat. Sửa test §C#1 thành cấp handler, bỏ claim UI. Hệ quả UX ghi rõ.
2. **E-M1: 2 owner là đủ** — registry + `aiTurnManager`/coordinator, tách rời; mọi `registerTurn` tiêm `abort` trỏ owner thật; hai `abortAll` idempotent, độc lập thứ tự. Grep 3 file trong §9.

## Rev 8 — round 4 (0 HIGH, APPROVE IMPLEMENT)

1. **Gọi thẳng `acquireSharedRegistry(db)`** ở mọi call site, bỏ short-circuit `getInstalled() ?? …` (R4-MEDIUM-1). `acquire` adopt khi cùng db ⇒ hai đường vốn trùng ngữ nghĩa; giữ một đường để test được. `getInstalled` chỉ còn để đọc.
2. **Một nguồn deps game = `prepared.deps`**; `createGameTurnDeps` không export (R4-LOW-2).
3. **Test holder đổi thành 2 deps chung module holder** (A→B→A roster), không giả "unmount→remount" ở unit level (R4-LOW-1).
4. **Abort giữa `runLoop` vô hại** — ghi chú, không sửa (R4-LOW-3).

## Rev 7 — round 3

1. **Holder module-scoped**: `gameTurnHolder` khai một lần trong `aiOfficeGameChat.ts`, không factory, không prop. Vì registry entry sống qua unmount, holder phải sống cùng cấp — không thể per-component (R3-HIGH-1).
2. **`registry.retry(key)`**: retry là `PendingTurn{kind:'retry'}` trong queue; pump serialize. Bỏ guard phase ở `handleRetry` (chỉ `peek`-guard). `entry.retryInFlight` dedupe double-click; `abort` clear cờ. Mọi đường tới `runtime.start`/`runtime.retry` đều qua pump (R3-MEDIUM-1).
3. **`acquireSharedRegistry` thuần đồng bộ**: db-swap cài mới ngay, retire cũ trên microtask (`abortAll` + `drainAllPersistence`); `awaitRetiredRegistries()` cho test. Không setState trong render (R3-MEDIUM-2). Drawer dùng `useMemo([db])`.
4. **LOW-1 ghi nhận** (sort ms + UUID pre-existing; test assert theo turn order). **LOW-2 chấp nhận** (drain nền, không block render).

Tự kiểm Rev 7 ở DESIGN §10 áp dụng cho cả 3 cơ chế (holder/retry/retire): 14 ca race đã trace, không còn path nào bind state cũ.

## Rev 6 — round 2 (nguồn sự thật duy nhất)

Rev 5 hỏng vì thêm state host (`cancelledSendsRef`, `sendsByTabRef`, `currentSendByTabRef`) để chống orphan, rồi Stop/abort không phủ hết. Rev 6 xoá toàn bộ và đưa mọi chuyện về registry:

1. **`TurnSlot.isCancelled()`** truyền vào preparer; `abort(key)` set `activePending.cancelled` + queue. Preparer check tại mỗi checkpoint. Không còn token/send-id ở host.
2. **`Entry.activePending: PendingTurn | null`** — reference tới lượt đang giữ slot. `phase` suy ra: running > preparing > queued > idle, tính trong `notify`.
3. **`ConversationViewState.phase` + `queuedCount`** — widget đọc trực tiếp; `turnStatusForPaint(status, phase, queuedCount)`; `pendingCount()` bị xoá (lặp nguồn).
4. **`acquireSharedRegistry(db)`** — hợp nhất install/adopt; cùng db → adopt, khác db → abort + tạo mới; không nhận factory ⇒ adopt không tranh chấp deps. `installSharedRuntimeRegistry` và `ensureDefaultViewRegistry` bị xoá khỏi API public (R2-LOW-2).
5. **Game holder** — `set(ctx)` overwrite-only, không có chỗ nào `null`. `runLoop` chỉ chạy bên trong `runtime.start` của lượt đã `prepare()` ⇒ context luôn khớp.
6. **`notify` idempotent** — so sánh field với cache, early-return khi không đổi ⇒ `useSyncExternalStore` không re-render/loop.

Race tự kiểm (§10 DESIGN): pump không await giữa `cancelled` check và `runtime.start`; unmount không huỷ prelude (bỏ `mountedRef` bail — trái requirement 8); Stop giữa prelude mạng dài huỷ qua `hostSignal`; `acquire` chỉ gọi trong callback, không trong render.

## Rev 5 tự phát hiện

Prelude-token **theo tab** (mỗi send ghi đè) ⇒ 2 send nhanh cùng tab: send 1 thấy "stale", bỏ lượt, nhưng user row đã ghi eager ⇒ orphan trong transcript. Sửa: `sendId` cấp eager (không ghi đè), `cancelledSendsRef` (Set<number>), `sendsByTabRef` (Map<tabId, Set<number>>); `preludeIsStale()` = `cancelledSendsRef.has(sendId)`; Stop add mọi send của tab rồi `registry.abort`. Test 6 "two rapid sends".

## Rev 4 sửa theo review (tóm tắt)

Xem [design-review-response.md](design-review-response.md). Điểm chốt: eager patch chỉ field lượt mới (không xoá streaming/tool/pending); send khi park approval = queue + giữ card; `TurnAbortedError`; deps `useChatTurn` deref ref; DoD scope host/shell; LOW-11 chấp nhận.

## Rủi ro

- Baseline: 3 test `useChatTurn.test.tsx` fail ở HEAD: 2 assert abort-on-unmount (đổi theo contract mới), 1 `pendingApproval` thiếu `conversationId` (pre-existing). `AIChatDrawerRetry.test.tsx:176` fail pre-existing, ngoài scope.
- `useSyncExternalStore` snapshot phải cache trong Entry để tránh loop (3c).
- Prelude-vs-turn race nếu bỏ guard mà không có preparer lazy (3b) — test assert thứ tự stream.
- Entry chưa materialize bị `abort`/`getSnapshot` ⇒ crash null (3, null-safe).
- `AIChatDrawerGroundedWiring.test.tsx` case 2 ("unmount still aborts") = host prelude controller, KHÔNG phải runtime ⇒ giữ nguyên.
- Test isolation 2 tab = 2 conversation khác nhau ⇒ queue không chéo tab; chạy lại sau C.

## Verify

`npx tsc --noEmit`; eslint scoped; vitest scoped danh sách DESIGN §7; `git diff --check`. Không `npm test` full. Không push.
