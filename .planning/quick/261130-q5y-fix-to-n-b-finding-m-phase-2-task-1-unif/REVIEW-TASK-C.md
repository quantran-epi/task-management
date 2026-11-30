# REVIEW — Task C (drawer qua registry: approval owner, queue, badge)

Ngày: 2026-11-30 · Commit `6a2e6d8c` (6 file, +328/−209) · Reviewer: code-reviewer (không sửa code)
Đối chiếu: DESIGN §C1/C2/C3, §A2b/A2c, reviewer note notify-order (Round 2 Task B).

Verify đã chạy tại commit:
- `vitest run tests/ai/AIChatDrawerIsolation.test.tsx` → **14/14 pass**.
- `vitest run tests/ai/conversationRuntimeRegistry.test.ts` → **25/25 pass**.
- `vitest run tests/ai/AiChatWidget.test.tsx` → **KHÔNG chạy được**: `src/components/ui/form.tsx` (foreign WIP) import `./openidea/Input.module.css` thiếu ⇒ vite resolve fail. Không phải regression wave (file này không thuộc commit C; bản commit `6a2e6d8c:form.tsx` còn nguyên import gốc).
- `tsc --noEmit` → chỉ 1 lỗi, cùng nguyên nhân `form.tsx(26,28)`.
- Scoped eslint 3 file C → sạch.
- Grep sạch: `preludeTabs`, `markPrelude`, `preludeTokenRef`, `preludeSeqRef`, `preludeIsStale`, `sendsByTabRef`, `cancelledSendsRef`, `currentSendByTabRef`, `globalTabTurnRegistry`, `globalDbInstance` → 0 hit trong `src` + `tests`.
- Không còn `.start(`/`.retry(` trực tiếp trong drawer (chỉ `registry.submit`/`registry.retry`).

## Kết luận

**0 BLOCKER / 1 HIGH / 2 MEDIUM / 4 LOW.** Cơ chế queue quay đúng §C2, xoá bookkeeping prelude sạch, badge đọc runtime. HIGH là hệ quả **mới** của việc registry giờ dùng chung giữa drawer + game (Task A) rồi C1 tìm approval owner trên **toàn registry**.

---

## HIGH

### C-H1 — Text "có/không" trả lời card của **conversation khác** (kể cả game modal) — duyệt mutation user không nhìn thấy

`src/components/ai/AIChatDrawer.tsx:1435-1456`

```ts
const approvalOwner = Object.entries(registry.getSnapshot()).find(
  ([, runtime]) => runtime.getStatus() === 'awaiting-approval'
);
…
const [ownerKey, ownerRuntime] = approvalOwner;
ownerRuntime.resolveApproval(approve);
```

`registry` là `acquireSharedRegistry(db)` — **một registry cho cả app**: drawer tabs + `useChatTurn` scopes + **game modal** (`GAME_CHAT_KEY`). `getSnapshot()` trả mọi entry có runtime. `find` lấy entry **đầu tiên** đang `awaiting-approval` theo thứ tự insert Map, không lọc theo shell/scope/active tab.

**Kịch bản fail:**
1. Game modal mở, một lượt game park card `create_task` (`awaiting-approval`); user đóng modal (turn chạy nền).
2. User mở drawer ở scope khác, gõ "có" cho một câu hỏi thường (hoặc để xác nhận một card khác trong tab đang xem).
3. `approvalOwner` = entry game (insert trước) ⇒ `resolveApproval(true)` ⇒ **mutation của game được apply** dù user chưa từng thấy card game.

Hệ quả: thay đổi dữ liệu không có consent nhìn thấy được — đúng lớp lỗi wave này phải chặn (C1 sinh ra để "duyệt đúng view", nhưng phạm vi owner nay rộng hơn drawer).

**Cách sửa (chọn 1, tối thiểu):**
```ts
// Chỉ xét conversation mà drawer này đang sở hữu alias (drawerViewIdsRef),
// ưu tiên activeKey trước:
const candidates = Object.keys(registry.getSnapshot())
  .filter((key) => [...drawerViewIdsRef.current].some((id) => conversationKeyForTab(id) === key));
```
hoặc ưu tiên `activeKey` nếu nó đang awaiting, chỉ fallback các tab khác của drawer; **không** bao giờ duyệt key không có alias trong drawer. Thêm test: game park card + drawer gõ "có" ⇒ game runtime vẫn `awaiting-approval`, không mutation.

---

## MEDIUM

### C-M1 — Subscription view-state mới khiến drawer re-render **mỗi delta** (mất coalesce 50ms)

`src/components/ai/AIChatDrawer.tsx:1294-1303`

```ts
const activeViewState = useSyncExternalStore(
  useCallback((cb) => registry.subscribeView(activeKey, activeRuntimeTabId, cb), […]),
  () => registry.getViewState(activeKey) ?? EMPTY_VIEW_STATE,
  () => EMPTY_VIEW_STATE,
);
```

`notify` dựng cache mới mỗi khi `streamingText` đổi ⇒ mỗi token một snapshot mới ⇒ drawer (component ~2700 dòng) re-render mỗi token, **cộng thêm** re-render đã coalesce 50ms qua `useTabRuntimes`. Trước C, drawer không subscribe registry view-state; streaming text đi qua tab store (coalesced).

`activeViewState` chỉ được dùng cho `running`, `phase`, `queuedCount` (`:2472-2484`); `streamingText`/`streamingStatusLabel` lấy từ `activeRuntime` (tab store). Nên re-render theo text là thừa.

**Kịch bản fail:** stream dài (vài nghìn token) → mỗi delta: notify (registry) → setState React (danh sách message + composer + tabs + scene tree) → jank gõ phím/bơm tin nhắn. Trước wave: 20 render/s; nay có thể 100+/s.

**Cách sửa:** tách store nhỏ cho view state: `subscribeViewState(key, viewId, selector)` hoặc chỉ rebuild cache khi `status/phase/queuedCount/pendingApproval` đổi (fallback text vẫn đọc từ tab store), và expose `streamingText` nhánh riêng. Một biến thể rẻ hơn: trong `notify`, so sánh các field "ui-signal" trước, đánh dấu `textOnly` và không gọi listener (listener dùng cho badge/phase).

### C-M2 — Thiếu test drawer-level cho các ca chính §C yêu cầu

`tests/ai/AIChatDrawerIsolation.test.tsx` có 14 test; commit C chỉ thêm 1 ("approval answered by text…"). DESIGN §C-test liệt kê 7 ca; không có:
- "send while streaming is queued, not dropped" (drawer level): lượt 2 vào queue, `streamSignals.length === 2` sau release.
- "queued message shows immediately" (user row lượt 2 hiện ngay, không nhân đôi).
- "send while awaiting approval không ẩn card" (card còn hiện, chip xếp hàng hiện, resolve → lượt 2 chạy).
- "two rapid sends on an idle tab both run" (cả hai tới `runLoop`, mỗi tin 1 user row).
- "stop mid-prelude of the only send" có bản cũ tương đương (`cancels a turn stopped inside the send prelude`), tạm đủ.

Registry-level test khoá queue đúng, nhưng **không** khoá hợp đồng drawer (vd test mới C-H1 sẽ không bắt được nếu thiếu test cross-conversation). Đây là gap hợp đồng, không phải test yếu.

**Ví dụ tối thiểu cho ca 3** (dễ sinh lỗi nhất — từng gây dead-lock §8):
```ts
hangStream(); submit('Tạo task');            // park approval
submit('Lượt hai');                          // phải queue, không ẩn card
expect(screen.getByTestId('ai-mutation-approval')).toBeInTheDocument();
expect(screen.getByText('Đang xếp hàng · 1 lượt')).toBeInTheDocument();
// resolve card → lượt 2 chạy
```

---

## LOW

### C-L1 — `persistUserMessage:false` (khoá kép A2c) không truyền trong request drawer
`AIChatDrawer.tsx:1915-1930` trả request có `retryUserMessageId` nhưng **không** `persistUserMessage:false`. Engine chỉ skip save khi `retryUserMessageId` **match được row** (`chatTurnRuntime.ts:390-399`); nếu user xoá row giữa prepare và start (hoặc row bị purge), engine ghi **thêm** row user thứ hai cùng content. DESIGN §A2c yêu cầu khoá kép. Sửa 1 dòng: thêm `persistUserMessage: false` vào request (`game` đã làm).

### C-L2 — `confirmationResolver` là dead field
`src/components/ai/runtime/tabTypes.ts:72` — không còn nơi nào **gán** (grep chỉ thấy 5 chỗ set `undefined` trong drawer). Đọc/giải phóng (`handleConfirmAction`, `handleStopGeneration`, `handleClearContext`) vô hại nhưng là tàn dư. Xoá field + 5 chỗ patch khi tiện (không bắt buộc trong wave).

### C-L3 — `handleConfirmAction` dùng `activeTabId` thay `activeRuntimeTabId`
`AIChatDrawer.tsx:1272-1278` — khi durable tabs đang hydrate, `activeTabId` có thể là placeholder `'default'` còn turn thuộc `turnTabIdRef`; bấm nút "Chấp thuận/Từ chối" trên card khi đó resolve/clear nhầm tab. Ca hẹp (card render từ `activeRuntime` = provisional tab, nhưng `activeTabId` chưa đồng bộ). Sửa: dùng `runtimeTabId`/`activeRuntimeTabId` như các handler khác.

### C-L4 — test mới "every alias" chưa thật sự có 2 alias
`AIChatDrawerIsolation.test.tsx:451-483` — chỉ mở 1 tab; assert card biến mất đúng, nhưng "mọi alias" chưa được kích hoạt (không mở 2 view cùng key). Tên test hứa hơn hành vi test. Bổ sung: render 2 drawer cùng `db` cùng tab, hoặc tạo view alias thứ hai qua registry; hoặc đổi tên test về "approval answered by text clears the card". (Produce 2 alias trong cùng drawer khó vì mỗi tab một key.)

---

## Đã kiểm và ĐẠT

- **C2 xoá bookkeeping**: grep 10 symbol cũ = 0 hit; `pump` serialize thay guard `isRunning()`; gửi khi bận = queue (không drop).
- **Preparer**: `raiseIfCancelled()` ở các checkpoint (sau save-id, sau config, sau compaction, sau history, trước start); Stop giữa prelude ⇒ `TurnAbortedError` (A-M1 đã đóng) ⇒ catch `isTurnAbortedError` return, **không** card lỗi; `SendRefusedError` (thiếu API key) tự paint card riêng rồi return — đúng tách biệt.
- **Eager user row**: khởi động trước `submit` (đồng bộ) ⇒ thứ tự transcript = thứ tự bấm; `.catch(()=>{})` chặn unhandled khi lượt bị Stop trước slot; row còn lại khi Stop trước slot là đánh đổi A2c đã ghi (không phải regression so HEAD).
- **C1 alias clear**: `viewsOf(ownerKey)` + patch `pendingConfirmation:null` cho mọi alias (đúng ca "ghost card" cũ); `peek` no-op đã xoá.
- **Badge C3**: `peek(key).getStatus()` map `TURN_STATUS_TO_TAB`; fallback tab store khi chưa materialize; memo deps có `turnRevision` ⇒ status đổi trong `onStatus` (và khi resolve card) đều tính lại.
- **Notify order** (reviewer note Round 2): `onToolEvent`/`onAwaitingApproval` giờ state+notify trước `deps` — test registry `tool events and approvals are published before the host callback runs` pin đúng; không double-notify (deps callback không gọi `notify`).
- **Widget chip**: `!pendingApproval && queuedCount > 0` (không đè card approval, không hiện khi 0); Tag nhỏ, nằm trong hàng flex `flexShrink:0` của header — layout hẹp đã có `compact` đo host; không tràn.
