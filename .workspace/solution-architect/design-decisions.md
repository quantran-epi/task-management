# solution-architect — quyết định thiết kế (quick 261130-q5y)

Cập nhật: 2026-11-30 · Chi tiết đầy đủ ở `.planning/quick/261130-q5y-fix-to-n-b-finding-m-phase-2-task-1-unif/DESIGN.md`

## Quyết định đã chốt + lý do

1. **Registry wrap callbacks engine** (thay vì host truyền closure) — vì runtime sống lâu hơn view; nếu không wrap, view remount không thấy state và closure cũ bị stale. Fix gốc cho HIGH-1 + MEDIUM-5, không phải vá.
2. **Registry giữ view state snapshot** (`status/streamingText/toolEvents/pendingApproval`) + `subscribeView`/`getViewState` + `viewsOf(key)` — một nguồn sự thật cho: badge (LOW-6), game modal reopen (MEDIUM-5), clear card theo mọi alias (HIGH-2).
3. **Fail-fast `RUNTIME_DEPS_UNRESOLVED`**, entry lazy `runtime: ChatTurnRuntime | null`, `submit(key, request, createDeps?, viewId?)` — bỏ vĩnh viễn `{} as ChatTurnRuntimeDeps` (MEDIUM-3). `submit` materialize trước khi vào queue để crash ở call site.
4. **Singleton** `getSharedRuntimeRegistry()` + `setSharedDepsFactory` + `abortAllChatTurns` — thay registry module-level trong drawer; `createTabTurnRegistry` thành wrapper mỏng giữ API. Một owner abort (LOW-7).
5. **Unmount/close = releaseView, không bao giờ abort** — kể cả `useChatTurn` `background:false` (HIGH-1). Chỉ Stop người dùng / app-exit abort.
6. **Drawer giữ 1 prelude/tab** (drop guard `isRunning()`, route `registry.submit` + `clientTurnId`) — MEDIUM-4. Queue FIFO đã có sẵn trong registry, đang chết.
7. **Game conversation id cố định** `ai-office-game` (không theo modal lifecycle) + `prepareGameChatTurn` trả `{request, deps, parseOutcome}` — bỏ `createGameChatTurn` tạo runtime mỗi lần gửi (MEDIUM-5).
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

## Rủi ro

- Baseline: 3 test `useChatTurn.test.tsx` fail ở HEAD: 2 assert abort-on-unmount (đổi theo contract mới), 1 `pendingApproval` thiếu `conversationId` (pre-existing). `AIChatDrawerRetry.test.tsx:176` fail pre-existing, ngoài scope.
- `useSyncExternalStore` snapshot phải cache trong Entry để tránh loop.
- `AIChatDrawerGroundedWiring.test.tsx` case 2 ("unmount still aborts") = host prelude controller, KHÔNG phải runtime ⇒ giữ nguyên.
- Test isolation 2 tab = 2 conversation khác nhau ⇒ queue không chéo tab; chạy lại sau C.

## Verify

`npx tsc --noEmit`; eslint scoped; vitest scoped danh sách DESIGN §7; `git diff --check`. Không `npm test` full. Không push.
