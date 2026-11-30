# REVIEW — Round 3 (`a4b0e437`)

Ngày: 2026-11-30 · Reviewer: code-reviewer (không sửa code)
Phạm vi: re-verify R2-H1, R2-M2, R2-M1, UIUX R2-M1/R2-L2, M-1 (bỏ test), E-M1 line refs, regression signal.

## Cách verify (không đụng cây bẩn)

- `git archive a4b0e437` → `/tmp/rev-r3` + symlink `node_modules` (cây sạch, `form.tsx` bản commit không có 2 import lạ).
- Baseline so sánh: `git archive 1deefe17` → `/tmp/rev-r2`; pre-wave `0b1de16e` → `/tmp/rev-b0`.
- Cấu hình tạm ngoài repo (`/tmp/rev-r*/vitest.rev*.config.mts`) — chỉ khai `fs.allow` cho symlink; **không** stub module nào. Nhờ vậy so sánh được "có shim / không shim".
- Chạy: core 4 suite tại HEAD repo → 44/44. Clean export `/tmp/rev-r3`: `aiOfficeGameChat` + `conversationRuntimeRegistry` → 39/39; `AIChatDrawerIsolation` 17/17 (cho 5/6 lần).

## Kết luận

**0 BLOCKER / 0 HIGH / 1 MEDIUM / 3 LOW.**

R2-H1, R2-M2, R2-M1, UIUX R2-M1, UIUX R2-L2, M-1, E-M1 refs: **đóng, đã kiểm độc lập**. MEDIUM duy nhất là test flaky **pre-existing** (không do wave) — nhưng nó làm mất khả năng verify ổn định nên phải xử lý trước khi đóng wave.

---

## MEDIUM

### R3-M1 — Test `keeps a composer draft per tab across tab switches` flaky (pre-existing, đã chứng minh bằng state diff)

`tests/ai/AIChatDrawerIsolation.test.tsx:233-252`

**Bằng chứng 1 — code draft không đổi suốt wave** (`git archive` cả hai commit, so file nguyên bản):
- `diff <(git show 545c5404:…AIChatDrawer.tsx | sed -n '838,875p') <(HEAD | sed -n '843,880p')` → **0 khác biệt** (toàn bộ seed effect `draftCarryRef`/`unseededDraft`/`handoffDraft`).
- Mọi dòng chứa `draft` trong cả file → `diff` = **0**. Composer props (`:2557-2562`), discard (`:2605`) y hệt.
- File phụ: `useTabRuntimes.ts` 0 diff; `tabTypes.ts` chỉ xoá `confirmationResolver` (không liên quan); `ChatInputBar.tsx` 0 diff.

**Bằng chứng 2 — test body y hệt:** pre-wave `:217-237` vs HEAD `:233-253` → `diff` = 0 (cùng assert tức thời, không `waitFor`).

**Bằng chứng 3 — đo flaky trên chính pre-wave 12 lần:**

| Source | Fail / 12 |
|---|---|
| `545c5404` (pre-wave) | **2/12** (cùng test, cùng dòng assert) |
| `a4b0e437` (HEAD) | **2/12** |

Nguyên nhân: nhịp effect `draftCarryRef` phụ thuộc `useLiveQuery` resolve; `openTab` chỉ `waitFor` `aria-selected`, không chờ composer re-seed.

**Phân loại: flaky test pre-existing (KHÔNG phải regression logic).** Fix test-only: `await waitFor(() => expect(input.value).toBe(''))`. Không phải BLOCKER.

---

## LOW

### R3-L1 — Game deps đóng băng hook `onToolEvent` ở turn đầu tiên (latent)

`aiOfficeGameChat.ts:197` + `conversationRuntimeRegistry.ts:305` — deps materialize **một lần/entry**; `createDeps: () => prepared.deps` của lượt 2+ bị bỏ qua. Nghĩa là `forward = options.onToolEvent` của **lượt đầu** được giữ vĩnh viễn cho conversation game. Hiện an toàn vì hook duy nhất là `() => setConflictNotice(true)` (setState ổn định qua render). Nhưng nếu sau này hook đọc props/per-turn state (vd channel hiện tại), nó sẽ stale đúng lớp MEDIUM-6. Ghi nhận; nếu thêm hook, dựng qua ref như `useChatTurn` `buildDeps`.

### R3-L2 — Shim `/tmp/vitest-shim` không che lỗi, nhưng nằm ngoài repo

Đã kiểm bằng cách chạy **không shim** trên clean export: `AiChatWidget` 1 fail, `ActiveAiTurnIndicator` 1 fail — **giống hệt** khi chạy có shim. Tức 2 failure đó là pre-existing (test assert `toHaveBeenCalledWith(true)` trong khi code gọi `(true, turn.approvalAgentId)` → `(true, undefined)`; có cả ở `0b1de16e`). Shim chỉ thay `classNames` (join) + CSS module proxy — không test nào assert class/style cho 2 suite này, nên shim **không** tạo pass giả. Tuy vậy shim untracked ⇒ CI/người khác không có; đề nghị: (a) sửa `form.tsx` khi WIP foreign merge, hoặc (b) commit shim như config test tạm có chú thích, tránh "pass máy tôi".

### R3-L3 — Hai failure pre-existing của `AiChatWidget`/`ActiveAiTurnIndicator` (test debt)

- `tests/ai/AiChatWidget.test.tsx:292` assert `toHaveBeenCalledWith(true)`; code `onResolveApproval(true, turn.approvalAgentId)` ⇒ nhận `(true, undefined)`.
- `tests/ai/ActiveAiTurnIndicator.test.tsx` (BudgetTopUpModal) — cùng loại lệch signature/UI.

Có ở pre-wave `0b1de16e` ⇒ ngoài wave; nên sửa assert (thêm `undefined` hoặc `expect.objectContaining`) để 2 suite xanh thật, thay vì chỉ dựa vào "chặn bởi form.tsx".

---

## Đã kiểm và ĐẠT (chi tiết theo câu hỏi coordinator)

### 1. R2-H1 — ĐÓNG
`createGameTurnDeps(db, forward?)` (`aiOfficeGameChat.ts:140-160`): `onToolEvent` nạp `gameRunningToolIds` **rồi** `forward?.(event)`; `prepareGameChatTurn` gọi `createGameTurnDeps(db, options.onToolEvent)` (`:197`), **không còn spread ghi đè**. Grep toàn repo: chỗ duy nhất truyền option là `AIOfficeGame.tsx:1023-1026` + test mới — không path nào khác override.

**Test thật, không xanh giả**: chạy test mới trên source **chưa fix** (`/tmp/rev-r2`, chỉ thay file test) → fail đúng lý do `expected "vi.fn()" to be called with [ 'call-oracle-1' ], Number of calls: 0`. Trên HEAD pass. Test cũng assert `forwarded` được gọi (compose, không replace).

### 2. R2-M2 — ĐÓNG
`AIChatDrawer.tsx:1445-1448`: `drawerKeys = durableTabsRef.current ∪ drawerViewIdsRef.current`.
- Game key bị loại chắc: `durableTabs` = `listTabsByScope(scopeKey)` (`chatTabRepo.ts:72-74`); game key là `conversation:ai-office-game`, không bao giờ là tab của scope. Không path nào thêm game key.
- Card của team: team run dùng `teamRunRegistry` engine riêng (`teamRunRegistry.ts:38`), **không** đăng ký conversation vào shared registry ⇒ không thể `awaiting-approval` trong registry ⇒ không thể bị "nhận". Cùng lắm drawer scope `team:` có tab của chính nó — đó là card của chính nó, đúng.
- Test `still owns a parked card after a remount` pass trên HEAD; chạy trên source **chưa fix** (`/tmp/rev-r2b`) → fail (`expected <div> to be null` — card còn) ⇒ test bắt đúng bug.

### 3. R2-M1 — ĐÓNG
- `ConversationUiSignal` thêm `toolEvents` (`conversationRuntimeRegistry.ts:70-76`), so identity trong `notify` (`:214`), rebuild kèm (`:224`). Không có `streamingText` trong signal; shape test 6 field + `not.toHaveProperty('streamingText')` (`tests/ai/conversationRuntimeRegistry.test.ts:307-315`).
- Game: `subscribeUiSignal`/`getUiSignal` + `EMPTY_UI_SIGNAL` (`AIOfficeGame.tsx:362-369`); grep `getViewState`/`EMPTY_VIEW_STATE` trong game = **0**; test source-assert `not.toContain('getViewState(GAME_CHAT_KEY)')` + `not.toContain('EMPTY_VIEW_STATE')`.
- Không loop: `getUiSignal` trả `signalCache` ref ổn định; server snapshot `EMPTY_UI_SIGNAL` hằng const.

### 4. UIUX R2-M1/R2-L2 — ĐÓNG
- Tag row: `flexWrap: 'wrap'`, `justifyContent: 'flex-end'`, `gap: var(--gap-4)`, bỏ `role="status"` khỏi hàng tag (`AiChatWidget.tsx:355-370`); chip rút gọn `+N` **chỉ khi** có `pendingApproval` (`:381-383`); khi không có card vẫn in đủ `Đang xếp hàng · N lượt` (nhánh else giữ nguyên).
- Live region duy nhất: `data-testid="ai-turn-status-live"` (`:395-412`) gộp "Đang chờ phê duyệt — tin sẽ gửi sau khi bạn xử lý card — N lượt đang xếp hàng". Test: `getAllByRole('status')` = 1 + `textContent` chứa cả 2 mảnh ⇒ không mất nội dung announce.

### 5. M-1 — ĐÓNG
Test `blocks a second send while streaming` đã xoá (`git diff` cho thấy -35 dòng). Grep không còn assert nào kỳ vọng gửi được khi streaming (`queryByRole('button', {name:'Gửi'})` không còn ở nhánh đó). Comment mới ở `AIChatDrawer.tsx:1420-1426` nêu đúng 3 cửa queue (approval-park, retry, game chat) và ghi rõ composer bị disable khi stream là **chủ đích** — khớp code (`ChatInputBar.tsx:793,273`).

### 6. E-M1 line refs — ĐÚNG
- `AIChatDrawer.tsx:705-707` → `abort: () => { abortHostTurn(tabId); registry.abort(conversationKeyForTab(tabId), 'user-stop'); }` ✓
- `useChatTurn.ts:111` → `abort: () => registryRef.current.abort(key, 'user-stop')` ✓
- `teamRunCoordinator.ts:2443` → `abort: () => abortAll()` ✓; `:2454` → `abort: () => stopAgent(agentId)` ✓
- Comment 2-owner ở `ActiveAiTurnIndicator.tsx:302-310` ghi đúng và đủ (registry vs aiTurnManager, điều kiện team vào registry).

### 7. Regression: signal thêm `toolEvents`
Mỗi tool event (call + result) ⇒ 1 lần rebuild signal + notify `signalListeners`; **không** phát theo token (token chỉ chạm `viewStateCache`/`viewListeners`). Drawer + game mỗi tool event re-render 2 lần — chấp nhận (tool event thưa so với token). `useChatTurn` vẫn dùng `subscribeView` (cần text) — không bị ảnh hưởng.

## Đề xuất

1. Sửa **R3-M1** (waitFor trong test draft) — test-only, 1 dòng; để tái lập verify ổn định.
2. **R3-L3**: sửa 2 assert pre-existing để suite xanh thật (đừng quy hết cho `form.tsx`).
3. R3-L2: quyết định shim (commit kèm chú thích hoặc bỏ khi form.tsx merge).
4. R3-L1: ghi chú latent vào DESIGN §D1; chỉ hành động khi thêm hook per-turn.
5. Không còn gì chặn merge trong wave. D-M1/R2-H1 giờ đóng **thật** (đã chứng minh test fail trên code cũ).
