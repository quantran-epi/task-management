# REVIEW — Round 2 fix (`e7213ef3` + `1deefe17`)

Ngày: 2026-11-30 · Reviewer: code-reviewer (không sửa code)
Phạm vi: re-verify 7 finding đã báo ở Round 1 (C-H1, C-M1, C-M2, C-L2, C-L3, D-M1, E-M1) + UIUX blockers (`UIUX-REVIEW.md` B1/H1/H2/H3/M1–M5/L3) + regression mới.

Verify đã chạy tại HEAD (`1deefe17`, chứa `e7213ef3`):
- `vitest run src/components/ai/__tests__/aiOfficeGameChat.test.ts tests/ai/conversationRuntimeRegistry.test.ts tests/ai/approvalConflict.test.ts tests/ai/chatTurnTeardown.test.tsx` → **44/44 pass**.
- `tests/ai/AIChatDrawerIsolation.test.tsx`, `AiChatWidget.test.tsx`, `ActiveAiTurnIndicator.test.tsx`, `TeamWorkspaceApprovalConflict.test.tsx` **không chạy được** vì `src/components/ui/form.tsx` (foreign WIP, uncommitted, import `./openidea/Input.module.css` + `./native/classNames` không tồn tại). Bản commit của `form.tsx` sạch ⇒ không phải regression wave. Đã đọc code thay thế; thử chạy trong worktree UAT sạch cũng fail vì sandbox chặn `pdfjs-dist` — không phải lỗi code.
- `tsc --noEmit` → chỉ lỗi `form.tsx`. Scoped eslint 8 file → sạch.
- Grep: `confirmationResolver` → 0 hit (đã xoá cả `tabTypes.ts`); `--warning-bg` → chỉ còn trong test-assert và `UtilityToolPanel.tsx` (file khác, ngoài wave); `variant="` trong `AIOfficeGame.tsx` → 0.

## Kết luận Round 2

**0 BLOCKER / 1 HIGH / 2 MEDIUM / 4 LOW.**

Đóng thật: **C-H1, C-M1, C-M2 (một phần), C-L1, C-L2, C-L3, E-M1, B1, H1, H2, H3, M1, M2, M3, M4, M5, L3.**

**D-M1 chưa đóng trong production** — xem HIGH dưới. Đây là lỗi composition, test mới không bắt được.

---

## HIGH

### R2-H1 — `D-M1` vô hiệu ở call site thật: `options.onToolEvent` ghi đè bộ đếm call id

`src/components/ai/aiOfficeGameChat.ts:190-193`

```ts
const deps: ChatTurnRuntimeDeps = {
  ...createGameTurnDeps(db),
  ...(options.onToolEvent ? { onToolEvent: options.onToolEvent } : {}),   // ← ghi đè
};
```

`createGameTurnDeps` đặt `onToolEvent` để nạp `gameRunningToolIds` (`:148-151`). Nhưng `prepareGameChatTurn` spread `options.onToolEvent` **sau** ⇒ ghi đè. Call site duy nhất trong production luôn truyền option:

`src/components/ai/AIOfficeGame.tsx:1020-1024`
```ts
const prepared = prepareGameChatTurn(db, context, clientTurnId, {
  onToolEvent: (event) => { if (isApprovalAlreadyPending(event.result)) setConflictNotice(true); },
});
```

⇒ Trong app thật `gameRunningToolIds` **không bao giờ** được nạp ⇒ `deps.onAbort` thấy `size === 0` và `return` sớm (`:154`) ⇒ **Stop game vẫn không `cancelToolCall`**. Đúng lỗi D-M1 cũ, chỉ là giờ khó thấy hơn.

**Vì sao test không bắt:** `Stop huỷ tool đang chạy theo call id thật (D-M1)` (`aiOfficeGameChat.test.ts:181-216`) gọi `prepareGameChatTurn(db, ctx, 'abort-1')` **không** truyền `options` ⇒ chỉ chứng minh nhánh không có option. Production luôn có option.

**Cách sửa (compose, không override):**
```ts
const trackTools = (event: ChatTurnToolEvent): void => {
  if (event.phase === 'call') gameRunningToolIds.add(event.id);
  else gameRunningToolIds.delete(event.id);
  options.onToolEvent?.(event);
};
const deps = { ...createGameTurnDeps(db), onToolEvent: trackTools };
```
(bỏ `onToolEvent` khỏi `createGameTurnDeps` hoặc giữ làm default, miễn compose). Test: gọi `prepareGameChatTurn(..., { onToolEvent: spy })` rồi abort ⇒ `cancelToolCall` gọi đúng id **và** spy gọi — ca mirror đúng production.

---

## MEDIUM

### R2-M1 — Game modal vẫn re-render **mỗi token** (C-M1 chỉ sửa drawer)

`src/components/ai/AIOfficeGame.tsx:359-366`

```ts
const viewState = useSyncExternalStore(
  useCallback((cb) => registry.subscribeView(GAME_CHAT_KEY, 'game-modal', cb), [registry]),
  () => registry.getViewState(GAME_CHAT_KEY) ?? EMPTY_VIEW_STATE,
  () => EMPTY_VIEW_STATE
);
```

`subscribeView` bắn trên mọi delta (đúng như C-M1 mô tả cho drawer). `AIOfficeGame` là component three.js rất lớn (~2800 dòng, chứa scene/roster/assignments); mỗi token ⇒ re-render toàn bộ. `chatLiveLabel` chỉ cần `status`/`toolEvents`/`queuedCount`/`pendingApproval` — không cần `streamingText`. Cùng lý do C-M1, cùng cách sửa.

**Kịch bản fail:** game chat stream 2–3k token trong khi modal mở ⇒ re-render mỗi token, cộng repaint scene canvas (React re-render không destroy canvas nhưng mọi memo trong cây bị soát) ⇒ lag gõ, giật 3D. Drawer đã được sửa đúng, game thì không ⇒ không nhất quán.

**Cách sửa:** `subscribeUiSignal`/`getUiSignal` cho phần status; giữ một subscription `subscribeView` **chỉ khi cần toolEvents** — nhưng `toolEvents` cũng đổi theo sự kiện tool, không theo token; tốt nhất thêm `toolEvents` vào `ConversationUiSignal` (mảng ref mới chỉ khi có event) rồi bỏ hẳn `subscribeView` trong game. Hoặc đơn giản: `useSyncExternalStore(subscribeUiSignal, getUiSignal)` + đọc `toolEvents` qua `registry.getViewState(GAME_CHAT_KEY)?.toolEvents` trong cùng snapshot signal — nhưng phải đảm bảo signal phát khi toolEvents đổi.

### R2-M2 — Sau khi drawer remount, gõ "có" **không** resolve card đang park (`drawerViewIdsRef` rỗng)

`src/components/ai/AIChatDrawer.tsx:1436-1454`

```ts
const drawerKeys = new Set([...drawerViewIdsRef.current].map((tabId) => conversationKeyForTab(tabId)));
…
const approvalOwnerKey = [visibleKey, ...drawerKeys].find(
  (key, index, all) => all.indexOf(key) === index && drawerKeys.has(key) && awaitingKey(key)
);
```

`drawerViewIdsRef` chỉ được nạp **trong `handleSendTurn`** (`:1483`) và bị `clear()` khi scope đổi/unmount (`:1322`). Mount lại drawer (đóng/mở tool window, popout, hoặc đổi scope rồi quay lại) khi một lượt đang park card ⇒ set rỗng ⇒ `drawerKeys.has(visibleKey)` false cho mọi key ⇒ không owner nào ⇒ chuỗi "có" rơi xuống nhánh **gửi tin mới**:

**Kịch bản fail:** (1) gửi tin ⇒ card park; (2) đóng drawer (turn chạy nền); (3) mở lại drawer cùng scope (durable tab còn, card vẫn render vì đọc từ registry/tab store); (4) gõ "có" ⇒ `drawerViewIdsRef` rỗng ⇒ không resolve ⇒ user row "có" được ghi vào transcript và lượt "có" xếp hàng sau card ⇒ card vẫn park, transcript rác, model trả lời câu "có" thay vì chạy tool. HEAD cũ (`getSnapshot()` toàn registry) không có lỗi này.

**Cách sửa:** nguồn alias phải là thứ sống qua remount, ví dụ `registry.viewsOf(visibleKey)` (subscribe trong render đã `ensure` alias) hoặc `durableTabs.map(t => conversationKeyForTab(t.id))` (drawer sở hữu toàn bộ tab của scope) — thay vì ref chỉ nạp lúc send. Gợi ý:
```ts
const drawerKeys = new Set(durableTabs.map((t) => conversationKeyForTab(t.id)));
```
(vẫn chặn game key vì game key không nằm trong `durableTabs`). Thêm test: mount → park card → unmount → remount → gõ "có" ⇒ card cleared.

---

## LOW

### R2-L1 — Handler "Dừng tất cả" hai-owner chưa có test
`src/components/ai/ActiveAiTurnIndicator.tsx:291-310` — `modal.confirm` + `abortAllChatTurns('user-stop')` + `aiTurnManager.abortAll()`. `ActiveAiTurnIndicator.test.tsx` chỉ có test cũ (không chạy được hiện tại do `form.tsx`) và **không** ca nào assert hai lời gọi. E-M1 chấp nhận "invariant ghi ở handler" — comment mới (`:299-306`) ghi đúng và đủ (nêu rõ khi team vào registry thì manager thừa). Đề nghị 1 test nhỏ spy 2 hàm sau `onOk`.

### R2-L2 — DESIGN §C "send khi streaming ⇒ queue" không đạt được từ UI (spec drift được test hợp thức hoá)
`tests/ai/AIChatDrawerIsolation.test.tsx:568-604` tên "blocks a second send while streaming instead of dropping it (C-M2)" — hành vi thực tế: composer `disabled={disabled || isStreaming}` (`ChatInputBar.tsx:793` + `AiChatWidget.tsx:571`) nên **không gõ/gửi được** khi streaming; chỉ queue được khi park approval (status `awaiting-approval` không nằm trong `ACTIVE_STAGES`). Không phải bug, nhưng DESIGN §C-test #1 ("send while streaming is queued, not dropped") mô tả hành vi không tồn tại. Đề nghị sửa DESIGN cho khớp code (hoặc nếu muốn queue thật thì mở composer khi streaming — quyết định sản phẩm).

### R2-L3 — Chỉ có turn game chạy ⇒ indicator không render ⇒ không có "Dừng tất cả" (L4 UIUX, chưa đổi)
`ActiveAiTurnIndicator.tsx:44-46` trả `null` khi `activeTurns.length === 0`; game không đăng ký `aiTurnManager` ⇒ khi chỉ game chạy, không có menu. Đã ghi nhận ở Round 1; vẫn đúng. Không chặn (Stop trong modal có).

### R2-L4 — Biểu thức dedupe trong `approvalOwnerKey` thừa
`AIChatDrawer.tsx:1442-1444` — `[visibleKey, ...drawerKeys].find((key, index, all) => all.indexOf(key) === index && drawerKeys.has(key) && awaitingKey(key))`. `drawerKeys` là Set nên phần tử duy nhất; `indexOf` chỉ để chống `visibleKey` trùng — có thể viết gọn `[visibleKey, ...drawerKeys].find((key) => drawerKeys.has(key) && awaitingKey(key))` (trùng key vẫn đúng). Cosmetic.

---

## UIUX — đối chiếu từng mục

| Finding | Trạng thái | Bằng chứng |
|---|---|---|
| **B1** `--warning-bg` không tồn tại, dark 1.03:1 | **ĐÓNG** | `aiOfficeGame.css:547` dùng `color-mix(in srgb, var(--warning) 14%, var(--bg-island))` + `color: var(--fg-strong)`; grep `--warning-bg` chỉ còn test-assert + `UtilityToolPanel.tsx` (ngoài wave). Tokens xác nhận tồn tại: `--warning` (`tokens.ts:311/393`), `--bg-island` (`262/344`), `--fg-strong` (`278/360`). Test pin `css` không chứa `--warning-bg`/`#fffbe6` (`aiOfficeGameChat.test.ts:252-259`). |
| **H1** chip ẩn khi park approval | **ĐÓNG** | `AiChatWidget.tsx:371` — `(turn.queuedCount ?? 0) > 0` không còn `!turn.pendingApproval`; test mới `keeps the queue chip and explains the parked send…`. |
| **H2** game không vẽ status/tool | **ĐÓNG** | `AIOfficeGame.tsx:369-384` `chatLiveLabel` (tool/stream/preparing/synthesizing/error/queue) render `role="status" aria-live="polite"` tại `:2696-2700`. |
| **H3** copy "tin sẽ gửi sau…" | **ĐÓNG** | `AiChatWidget.tsx:385-395` (drawer) + `AIOfficeGame.tsx:2775-2778` (game), cùng câu. |
| **M1** `.ai-office-game__chat-stop` không có CSS | **ĐÓNG** | `aiOfficeGame.css:556-560` border/color `--danger` + `font-weight:700`; test pin selector. |
| **M2** keyboard không bấm được "Dừng tất cả" | **ĐÓNG** | `ActiveAiTurnIndicator.tsx:292-310` — `onClick` ở **item level** (menu gọi được khi Enter), không còn handler trên `div`. |
| **M3** không confirm | **ĐÓNG** | `modal.confirm({ title, content, okText:'Dừng tất cả', okButtonProps:{danger:true} })` + `contextHolder` render. |
| **M4** SR không được báo | **ĐÓNG** | `MutationApprovalCard.tsx:28-29` `role="alert" aria-live="assertive"`; `AiChatWidget.tsx:355-358` container `role="status" aria-live="polite"`; game queue chip `role="status"` (`:2788`). |
| **M5** `#c0443f` hardcode + `<p>` vs `<Alert>` | **ĐÓNG** | `aiOfficeGame.css:327` → `var(--danger)` (`tokens.ts:312/394` tồn tại); `conflictNotice` giờ `<Alert type="warning" showIcon>` (`AIOfficeGame.tsx:2702`) khớp TeamWorkspace. |
| **L3** trộn `variant=`/`type=` | **ĐÓNG** | grep `variant="` trong `AIOfficeGame.tsx` → 0. |
| **L1** 375px vỡ | **Cải thiện** | `.ai-office-game__chat-actions` thêm `flex-wrap: wrap` — giảm tràn; không chụp lại được trong phiên này (không build UI), chưa kết luận dứt điểm. |
| **L2** cỡ chữ | **ĐÓNG** | card `--font-size-small`, nhãn `--font-size-xs`, hint `--font-size-xs`; token tồn tại (`tokens.ts:211-212`). |

## Regression rà riêng (theo yêu cầu)

- **Listener set riêng rò rỉ?** `signalListeners` là `Set` per-entry, `unsubscribe` xoá đúng listener (`registry:450-456`); test `1deefe17` "unsubscribed UI-signal listeners stop firing, and the signal never carries text" pin cả unsubscribe + shape 5 field. Entry không evict (chủ đích §A3b). Alias `viewId` do `ensure()` thêm vào `views` không bị xoá khi chỉ unsubscribe — tồn tại từ trước, không phải regression mới.
- **`notify` không loop / không double?** View-state early-return trước signal block; signal so 4 field (status/phase/queuedCount/pendingApproval). Khi cache khởi tạo `EMPTY_UI_SIGNAL` và entry idle ⇒ khớp ⇒ không phát giả. `useSyncExternalStore` getSnapshot trả `signalCache` ref ổn định; server snapshot `EMPTY_UI_SIGNAL` hằng. Không miss chuyển trạng thái (status/phase/queue/approval đều trong signal).
- **Drawer còn re-render mỗi token?** Không: `streamingText` chỉ đọc từ tab store (coalesce 50ms) tại `:2480`; `activeUiSignal` không chứa text. Đạt.
- **`toolEvents` trong drawer** vẫn từ tab store (`activeToolEvents`) — cập nhật qua `deps.onToolEvent` patch, coalesce 50ms. Không phụ thuộc signal. Đạt.

## Đề xuất cho coordinator

1. Sửa **R2-H1** trước khi accept (compose `onToolEvent`, kèm test mirror production) — nếu không, D-M1 coi như chưa fix.
2. **R2-M2** (typed approval sau remount) nên sửa cùng lượt — nguồn alias từ `durableTabs` / `viewsOf`; có test remount.
3. **R2-M1** (game per-token render) xếp vào vòng polish kế tiếp; nhỏ nhưng cùng loại C-M1 đã sửa cho drawer.
4. R2-L2: sửa DESIGN §C-test #1 cho khớp (hoặc quyết định mở composer khi streaming).
5. Các UIUX blocker/high/medium đều đóng đúng; L1 chỉ cải thiện một phần (desktop là target).
