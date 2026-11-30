# Task C — Drawer approval owner, queue send, badge runtime

Commit: `6a2e6d8c` · 2026-11-30

## Đã làm

`AIChatDrawer.tsx`:

- Registry: `useMemo(() => acquireSharedRegistry(db), [db])`; bỏ `globalTabTurnRegistry/globalDbInstance/globalTurnDepsForRegistry/createTabTurnRegistry`. Deps factory republish mỗi render vào `turnDepsRef`.
- C1: answer yes/no bằng text → `registry.getSnapshot()` tìm owner, `resolveApproval`, rồi patch `pendingConfirmation:null` cho **mọi** alias qua `registry.viewsOf(ownerKey)`; xoá `peek()` no-op.
- C2: xoá `preludeTabs/markPrelude/preludeTokenRef/preludeSeqRef/preludeIsPreludeStale/currentSendByTabRef`. Eager chỉ patch `error/lastSubmittedText/retryUserMessageId`. Preparer chạy trong slot: reset streaming/tool/status/pending, `TurnSlot.isCancelled()` checkpoint sau mỗi await, `TurnAbortedError`. Forward `{threadId, scopeKey, clientTurnId, ...}`; `refused` (thiếu API key) = `SendRefusedError` để không thành card lỗi chung.
- User row eager (`void userRowPromise.catch`), preparer `await` lấy id (A2c).
- Catch: `isTurnAbortedError` → im lặng; lỗi khác → `patchTurnError('request_failed')`.
- `handleRetry` → `registry.retry(key,{viewId})`; chỉ guard `peek` (chưa từng có lượt). Bỏ patch `processing`.
- C3: `tabStatuses[t.id] = TURN_STATUS_TO_TAB[registry.peek(key).getStatus()]` fallback tab store.
- Active tab: `useSyncExternalStore` trên `getViewState`; `preludeActive = phase==='preparing' || queuedCount>0` (không đổi signature `turnStatusForPaint`).
- Stop: `registry.abort(key,'user-stop')` + cancel tools + host abort; không tự reset status.

`AiChatWidget.tsx`: `AiChatTurnSnapshot.queuedCount?: number`; chip "Đang xếp hàng · N lượt".

Registry (theo reviewer note): `onToolEvent`/`onAwaitingApproval` cũng publish view state TRƯỚC host callback.

## Test

`AIChatDrawerIsolation` 14/14 (thêm: approval answer bằng text clear card mọi alias). `AIChatDrawerTabs` 5/5, `AIChatDrawerRetry` pass, `AiChatWidget` 16/17 (1 fail pre-existing ở HEAD).

## Vì sao `AIChatDrawer.test.tsx` / `AIChatDrawerGroundedWiring` không chạy

`src/components/ui/form.tsx` trong working tree (foreign WIP, mtime 20:50, không phải wave này) import `./native/classNames` + `./openidea/Input.module.css` — chỉ tồn tại trên `feature/intellij-workbench`. Mọi test kéo chuỗi UI barrel đều fail resolve. Bằng chứng: stash toàn bộ `src/components/ai` + `tests/ai` về HEAD ⇒ vẫn "no tests"; GroundedWiring 24 failed ở HEAD. Không sửa file ngoài scope.
