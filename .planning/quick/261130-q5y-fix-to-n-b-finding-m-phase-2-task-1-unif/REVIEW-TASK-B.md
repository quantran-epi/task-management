# REVIEW — Task B (useChatTurn qua registry)

Ngày: 2026-11-30 · Commit `436e26ab` (2 file, +219/−168) · Reviewer: code-reviewer (không sửa code)
Đối chiếu: DESIGN §B (incl. MEDIUM-6 deref ref), §A3c, R3-MEDIUM-1.
Verify đã chạy: `vitest run tests/ai/useChatTurn.test.tsx` → **10/10 pass**; scoped eslint sạch; `tsc` file này sạch (17 lỗi `tsc` còn lại đều ở `AIChatDrawer.tsx` — WIP Task C trong working tree, không phải Task B).

## Kết luận

**0 BLOCKER / 0 HIGH / 2 MEDIUM / 4 LOW.** Kiến trúc đúng §B: registry là owner, view alias qua `useId()`, unmount/scope-change chỉ `releaseView`, `submit`/`retry` đều vào queue, `TurnAbortedError` nuốt đúng chỗ. Hai MEDIUM đều nằm ở **deps deref chưa đủ** (vi phạm nguyên văn danh sách MEDIUM-6) và **đọc view state cũ trong `onDelta` background**.

## MEDIUM

### B-M1 — `onAbort` / `onFileGenerated` / `onUsage` KHÔNG deref ref ⇒ đóng băng closure lúc materialize

`src/components/ai/runtime/useChatTurn.ts:88-133`

```ts
return {
  ...live(),                       // ← chụp onAbort/onFileGenerated/onUsage tại materialize
  runLoop: (options) => live().runLoop(options),
  …
  onCompleted: (message) => { … },
  onError: (error) => { … },
};
```

DESIGN §B (MEDIUM-6) liệt kê rõ 9 callback deref, gồm `onAbort: () => depsRef.current.onAbort?.()`; `deps` còn `onFileGenerated`, `onUsage` (đọc ở `chatTurnRuntime.ts:496,521`). Ba callback này rơi vào `...live()` ⇒ chốt ở render đầu và không bao giờ đổi.

**Kịch bản fail:** host dùng hook (như test đã chứng minh hook nhận deps mới mỗi render — đúng use case "drawer dựng callback inline") render lại với `onFileGenerated` bind tab khác, rồi engine phát file ⇒ gọi closure tab cũ ⇒ file gắn sai tab. `onAbort` tương tự: `cancelRunningToolsForTab` chốt tab cũ ⇒ Stop không huỷ tool của tab đang chạy. Hôm nay chưa có host `src` nào dùng hook (chỉ drawer import `stageLabelFor`), nên **latent** — nhưng chính MEDIUM-6 sinh ra để chặn đúng lớp này.

**Cách sửa:**
```ts
onAbort: () => live().onAbort?.(),
onFileGenerated: (file) => live().onFileGenerated?.(file),
onUsage: (usage) => live().onUsage?.(usage),
```
(tốt hơn: bỏ hẳn `...live()` và liệt kê từng field — spread là nguồn của chính lỗi này.)

### B-M2 — `onDelta` background đọc `getViewState().streamingText` trước `notify` ⇒ trễ 1 delta (và mất chunk cuối)

`src/components/ai/runtime/useChatTurn.ts:115-121`

```ts
onDelta: (delta) => {
  if (!background) return;
  void delta;
  aiTurnManager.updateTurn(scopeKey, {
    streamingText: registryRef.current.getViewState(key)?.streamingText ?? '',
  });
},
```

Thứ tự trong wrapper (`conversationRuntimeRegistry.ts:224-228`, Task A): `entry.streamingText += text; deps.onDelta?.(text); notify(entry);` ⇒ lúc `deps.onDelta` chạy, `viewStateCache` **chưa** cập nhật. `getViewState` trả giá trị trước delta hiện tại.

**Kịch bản fail:** background turn stream "Xin " rồi "chào": manager hiển thị `''` sau delta 1, `'Xin '` sau delta 2; nếu delta cuối là chunk duy nhất còn lại thì manager dừng ở text thiếu chunk cuối (cho tới publish status kế). HEAD cộng `prev + text` nên không lỗi này ⇒ **regression** ở background mode.

**Cách sửa (chọn 1):**
1. Đổi thứ tự trong Task A (`conversationRuntimeRegistry.ts:224-228`): `entry.streamingText += text; notify(entry); deps.onDelta?.(text);` — host luôn thấy state mới; hoặc
2. Trong hook giữ accumulator: `streamingRef.current += delta` (reset khi `onStatus('preparing')`) rồi `updateTurn({ streamingText: streamingRef.current })`.

Cách 1 đúng hơn (một nguồn), áp tương tự cho `onToolEvent`/`onAwaitingApproval` nếu host đọc state trong callback.

## LOW

### B-L1 — `start()` background: préparer lỗi ⇒ aiTurnManager kẹt `'preparing'` (indicator quay vĩnh viễn)
`useChatTurn.ts:157-174` — `registerTurn('preparing')` trước `submit`; nếu `submit` reject bằng lỗi **thật** (preparer throw — ví dụ save/user-row, fetch config), rethrow ra ngoài, không `finishTurn(scopeKey,'error')`. Engine chỉ publish status sau `runtime.start`; lỗi trước đó không có tín hiệu ⇒ capsule "Đang phản hồi" quay mãi. Sửa: `else { if (background) aiTurnManager.finishTurn(scopeKey,'error'); throw error; }` (hoặc `finally` khi outcome không active).

### B-L2 — test MEDIUM-6 chỉ phủ `onToolEvent`; không có test cho lỗi thật không bị nuốt
`tests/ai/useChatTurn.test.tsx:260-283` — đúng hướng (rerender → spy mới được gọi) nhưng không khoá `onAbort`/`onFileGenerated`/`onUsage` (B-M1 sẽ lọt). Thiếu: `start()` reject lỗi thật ⇒ promise reject (không trả `ABORTED_OUTCOME`); và double-click `start` cùng `request.clientTurnId` ⇒ 1 lượt (hiện chỉ test dedupe ở tầng registry).

### B-L3 — `onStatus` background `registerTurn({ streamingText: '' })` xoá text đã stream ở mỗi status publish
`useChatTurn.ts:99-114` — mỗi chuyển trạng thái (tool→streaming→synthesizing) đăng ký lại với `streamingText: ''`; `registerTurn` dùng `turn.streamingText ?? live?.streamingText` ⇒ `''` thắng ⇒ text trong manager bị wipe giữa chừng. Cùng hành vi ở HEAD (pre-existing), không phải regression Task B — ghi nhận để không đổ lỗi Task C.

### B-L4 — entry/runtime materialize ngay trong render dù chưa có lượt
`useChatTurn.ts:135-138` — `useMemo(() => registry.get(...))` tạo entry + runtime ở mount; DESIGN A3 tách `subscribeView` (không materialize) khỏi `get`. Hệ quả: deps lần mount đầu được "chốt" nhưng nhờ deref ref nên vô hại; chỉ là side-effect trong render (idempotent nên StrictMode an toàn). Không cần sửa — nêu để người sau không tưởng bug.

---

## Đã kiểm và ĐẠT

- `useId()` làm viewId: ổn định qua re-render (React contract), reset khi remount là đúng (alias mới, entry cũ sống).
- `releaseView` đúng cặp `[registry,key,viewId]` trong cleanup; scope change đổi `key` ⇒ cleanup chạy với key cũ. Test "releases the old view alias on scope change without aborting" chứng minh (`abortSpy` không gọi, `peek(KEY)` còn runtime).
- Unmount không abort (background false) — test thật, assert `isRunning()` vẫn true + `phase==='running'`. Không còn path abort ngầm nào trong hook: `abort()` chỉ từ user; `aiTurnManager.abortTurn` chỉ trong `abort()`.
- `useSyncExternalStore`: `getSnapshot` trả `getViewState ?? EMPTY_VIEW_STATE` (ref hằng), subscribe `useCallback([registry,key,viewId])` ⇒ không loop, không miss (registry fan-out listener per entry).
- `clientTurnId`: `request.clientTurnId ?? randomUUID()` mỗi lần `start` — đúng DESIGN; dedupe chỉ khi cùng id (registry test khoá), không dedupe 2 lần gọi khác id.
- `TurnAbortedError` nuốt → `ABORTED_OUTCOME` cả ở `start` lẫn `retry`; lỗi khác rethrow (nhánh đúng; xem B-L2 thiếu test).
- `retry()` qua `registry.retry(key,{viewId})` — vào queue, serialize với submit; `NO_TURN_TO_RETRY` propagate nguyên vẹn (hook rethrow vì không phải TurnAbortedError).
- `stageLabelFor` vẫn export và AIChatDrawer vẫn import được; import type `ChatTurnOutcome`/`ChatTurnRuntime` đúng, `tsc` file sạch.
- Xoá sạch `globalScopeTurnRuntimes`, `globalConversationRuntimes`, `useState` bookkeeping — grep rỗng.

## Đề xuất cho coordinator

Sửa B-M1 (3 dòng deref) + B-M2 (đổi thứ tự `notify` trước `deps.onDelta` trong Task A — một chỗ, lợi cả 3 shell). B-L1 nên gộp luôn khi sửa `start` catch vì Task C/D sẽ dựa vào manager không kẹt. Test A-L6 + B-L2 nên thêm trước khi đóng wave.

---

# Round 2 — re-verify trên `d822a6a5`

Verify đã chạy tại commit: 38/38 (3 file), `tsc` sạch, eslint sạch.

## B-M1 — ĐÓNG THẬT

`src/components/ai/runtime/useChatTurn.ts:126-128`:
```ts
onAbort: () => live().onAbort?.(),
onFileGenerated: (file) => live().onFileGenerated?.(file),
onUsage: (usage) => live().onUsage?.(usage),
```
Cả 3 deref `depsRef.current` tại thời điểm gọi. `...live()` ở đầu object vẫn chụp giá trị cũ, nhưng 3 key này bị override bởi literal sau ⇒ không còn capture. Danh sách deref MEDIUM-6 giờ đủ 9 callback (runLoop/saveMessage/describeMutation/preparePatch/enforceRequest/onStatus/onDelta/onToolEvent/onAwaitingApproval + onCompleted/onError/onAbort/onFileGenerated/onUsage).

*Lưu ý test:* chưa có test khoá riêng 3 callback này (B-L2 vẫn mở) — nhưng đây là fix cơ học kiểm được bằng đọc code; test MEDIUM-6 hiện chỉ phủ `onToolEvent`. Không chặn.

## B-M2 — ĐÓNG THẬT

`conversationRuntimeRegistry.ts:225-231`:
```ts
entry.streamingText += text;
notify(entry);        // ← cache + listeners trước
deps.onDelta?.(text);
```
Test mới `:205` "the newest delta is visible to a host callback that reads view state": host `onDelta` đọc `getViewState().streamingText`; assert `seen === ['one', 'one two']` — chunk hiện tại đã publish trước callback ⇒ không trễ, không mất chunk cuối.

## Rà regression do đảo thứ tự (theo yêu cầu coordinator)

- **Double notify?** Không. `notify` trước `deps.onDelta`; `deps.onDelta` (host) không gọi lại `notify` (host chỉ patch store/manager của nó, không đụng entry). Một `onDelta` = đúng 1 `notify`.
- **Viewer thấy state cũ giữa chừng?** Không — ngược lại: listener giờ chạy trước host callback, nên mọi subscriber thấy text mới sớm hơn 1 bước so trước.
- **Drawer `setTurnRevision` có đổi hành vi?** Không đổi: `setTurnRevision` nằm trong `deps.onStatus` (drawer), không trong `onDelta`. `onDelta` của drawer patch `tabRuntimes` (store riêng của nó) — độc lập với `notify` registry, thứ tự registry-notify-trước không ảnh hưởng. Không có double-render mới vì `notify` idempotent theo cache.
- **`onToolEvent`/`onAwaitingApproval` vẫn `deps` trước `notify`** (`:233-241`) — không đảo. Chấp nhận được: chỉ `onDelta` có host đọc registry-state trong callback (background `useChatTurn`); tool/approval host patch store riêng. Nếu Task C drawer đọc `getViewState().pendingApproval` trong `onAwaitingApproval` thì nên đảo luôn — **chưa thấy**, ghi để Task C kiểm.

## Còn mở (LOW, không chặn)

- B-L1 (background `start` lỗi thật ⇒ manager kẹt `preparing`) — chưa sửa, commit này không đụng `start`.
- B-L2 (test thiếu cho `onAbort`/`onFileGenerated`/`onUsage`, lỗi-thật-không-nuốt, double-start dedupe) — chưa thêm.
- B-L3 (streamingText wipe ở `registerTurn`) — pre-existing, chưa đổi.

## Kết luận Round 2

3 MEDIUM (A-M1, B-M1, B-M2) + A-L6 **đóng thật, verify bằng code + test**. 2 guard thêm trong fix (`abortEntry` release slot, `pump` finally identity guard) đúng và cần thiết cho ca Stop-rồi-Send-ngay; đã rà, không race mới, không double-notify. Không HIGH/BLOCKER mới. LOW còn mở giữ nguyên (không chặn Task C/D).
