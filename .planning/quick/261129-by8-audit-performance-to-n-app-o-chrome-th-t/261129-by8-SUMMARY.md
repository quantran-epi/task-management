# Quick 261129-by8 — Audit performance toàn app

Trạng thái: complete (đo Chrome thật + 2 fix có RED test/scoped verify).

Phạm vi loại trừ: `game-code`, `standalone-review`/AIPopoutView, `.planning/sketches/022`.

## Evidence đo được

Chrome 158, Vite dev `127.0.0.1:5183/task-management/`, seed qua repository functions (`createTask`, `createNote`, `createChangeRequest`), CDP Profiler/PerformanceObserver + React DevTools hook + IDB method counters.

- Boot: FCP 2592ms, DOMContentLoaded 1583ms, 7 long tasks tổng 1925ms; top CPU self-time antd.js 268.5ms, React.createElement 228.6ms, jsxDEV 86.2ms. Idle 8s: 9998ms `(idle)`/10.3s — không có idle storm.
- AIChatContext: provider + WorkbenchLayout + InlineAISelectionBar + TaskDrawer + CRExplorer + ActiveAiTurnIndicator mỗi cái +19 render khi mở chat;ỗi registerActiveItem/unmount gây tick render. Fix commit e7abb935.
- Notifications: evaluator 1.4ms/500 task → không phải CPU bottleneck. Idle 30s: 0 IDB request; 65s: 3 `settings.get` (clock tick) → polling 10s đã sạch từ 50e78866. Không fix thêm.
- Docs: 60 docs, gõ vào editor → notes 3 + settings 13 request; workerMessages 0; publish recompute sau 1 autosave đọc 60 `notes.get` + 1 `documentSets`. Fix bulkGet commit bdc928e7.
- Tasks: 500 task, 5 lần gõ search → 326–544ms mỗi lần (chủ yếu AntD dev render). CPU profile: React.createElement 144ms, antd anonymous 100ms, filter+sort thực tế chỉ 0.72ms/400 tasks. Không có regression rõ ràng để fix trong phạm vi dev-mode.
- Timer: 2 timer chạy 10s idle → 0 IDB request; nhưng AppIntelliJ/TimerProvider/WorkbenchLayout +10 render/10s do tick store. Không đổi logic alert (rủi ro regression cao hơn lợi ích).
- Publish cache cold/warm: 300 docs cold 15ms → 11ms sau bulkGet; warm 0ms (cache nguyên vẹn).

## Finding đã fix

| # | Finding | Root cause | Fix | Evidence before → after | Commit |
|---|---|---|---|---|---|
| 1 | AIChatContext value tạo mới mỗi render | `value` literal, registrationTick dùng cho activeScope nhưng invalidate mọi consumer | useMemo + chỉ phụ thuộc tick khi không có customScope | 19 consumer render/register → 0 (RED test identity ổn định); Chrome toggle measured | e7abb935 |
| 2 | Publish status recompute N `notes.get` | `getDocumentPublishStatuses` lấy từng body trong Promise.all | 1 `notes.bulkGet` + Map | 60 get → 0 (1 bulkGet); 300 docs cold 15ms → 11ms | bdc928e7 |

## Finding KHÔNG fix (có đo, lý do)

- Boot long tasks / FCP 2592ms: dev-mode React DEV + antd element creation; production build không đo được trong phiên này do seeding repo không dùng được trên build tĩnh. Không đổi bundle khi chưa có số prod.
- Task search 500 task: 326–544ms/lần nhưng CPU nằm ở render AntD dev; filter+sort chỉ 0.72ms. Không đụng TaskTable virtualization/collections khi chưa có production evidence.
- useTimerAlertMonitor tick 1Hz: +10 render/10s; IDB churn 0. Alert semantics nhạy cảm (failure modes), không fix trong audit này.
- QuickNotes/StatusBar/AIOfficeGame/Telegram polling: nằm ngoài scenario đo được/tránh worker file; không có bằng chứng đủ để sửa.

## Verification

- RED tests: `tests/ai/AIChatContextRender.test.tsx`, `tests/knowledge/documentSetBulkGet.test.ts` (đều đỏ trước, xanh sau).
- Scoped vitest: AIChatContextRender pass; AIChatDrawerToolbox/FooterIndicatorFocus/InlineAISelectionBar pass (2 unhandled `appMessage.error/info` có sẵn từ AIChatDrawer); ActiveAiTurnIndicator có 1 fail BudgetTopUpModal — confirmed fail cả trên baseline trước khi sửa.
- tsc: `npx tsc --noEmit` có 2 lỗi từ `src/components/ai/AIOfficeGame.tsx:525` (file untracked của worker game-code) — đã báo peer; không phải lỗi từ 2 fix trên.
