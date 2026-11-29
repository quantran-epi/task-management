# Worker B — Trace hiệu năng TaskMate bằng Chrome thật (chỉ investigate)

- Ngày: 2026-11-28
- Phạm vi: trace tĩnh + đo Chrome/DevTools thật trên dev server `http://localhost:5173/task-management/`. **Không sửa source, không commit, không chạy full vitest suite.**
- Môi trường đo: Google Chrome channel (headless), Vite dev (`React.StrictMode`, React DEV), profile browser riêng mỗi lần chạy, CDP `Profiler` sampling 1ms, `PerformanceObserver(longtask)`. DB ban đầu gần rỗng: `capacityRules=7`, `settings=2`, `tasks=0`, `changeRequests=0`, `workSessions=0`.
- Kết luận ngắn: **không có bằng chứng re-render storm liên tục lúc idle**. Chi phí tập trung ở (1) boot dev cực nặng do 239 module JS, (2) render/long-task trong ~6s đầu sau load, (3) fan-out `useLiveQuery` theo mutation/array identity, (4) notification cos vẫn có liveQuery settings + interval 10s, (5) Docs autosave anti-pattern đúng như Worker A nêu. Không đo được lag gõ Tasks với 300–500 task vì seed synthetic bị filter UI loại; đã ghi rõ dưới đây, không suy diễn số giả.

## 1. Boot và idle — số đo thực

| Kịch bản | Kết quả | Cách đo |
|---|---|---|
| Boot dev, networkidle | `domContentLoaded ≈ 1020ms`, `load ≈ 1023ms`, **250 resources / 239 JS module / ~18MB transfer JS**, tổng ~18.4MB | `performance.getEntriesByType('navigation'|'resource')` |
| Idle 8s sau boot (CPU profile) | **7996ms `(idle)`**, 331ms `(program)` — không có hàm JS nào chiếm đáng kể | CDP `Profiler.start/stop`, self-time theo sample |
| Long task trong 5.5s đầu | `349ms @729`, `329ms @1082`, `52ms @1449`, `67ms @1570`, `124ms @3607` (self) | `PerformanceObserver({entryTypes:['longtask']})` |

**Đọc kết quả:** sau khi boot xong, app không tự render lại mỗi giây. Đây là bằng chứng thực chấp nhận các fix `7e7ec764` (tách tick, gom notification). Các long task chỉ dồn lúc mount/provider hydrate. Dev-mode có StrictMode + 239 module nên **không dùng số 18MB/1s làm số production**; cần đo lại build Tauri/prod nếu muốn con số deploy.

Lưu ý console có cảnh báo lặp: `Encountered two children with the same key ... modal-holder`, cộng các deprecation của Ant Design (`overlayStyle`, `destroyOnClose`, `popupClassName`). Không phải nguyên nhân lag đã đo, nhưng là noise trên mỗi render holder.

## 2. Click giữa các tab chính — measured

Thao tác click button (`Open Tasks`, `Open Capacity Planner`, `Open Dashboard`, `Alt+4: Notifications`) trong DB gần rỗng, chờ 1500ms giữa mỗi bước:

| Thao tác | Thời gian `click()` | Long task cùng khoảng | CPU self-time nổi bật |
|---|---:|---|---|
| Mở Tasks | 1663ms (bao gồm `waitForTimeout(1500)`) | 92ms @3485, 94ms @4019 | `createElement` 187ms, `jsxDEV` 123ms |
| Mở Planner | 1777ms (có 1500ms wait) | 214ms @5659 | (cùng đợt) |
| Mở Dashboard | 1706ms (có 1500ms wait) | 151ms @7444 | (cùng đợt) |
| Mở Notifications panel | 1668ms (có 1500ms wait) | 129ms @9145 | (cùng đợt) |

Đo riêng không có wait, `click()` trả về trong **165–272ms** cho 3 tab; DOM response ngay sau click (`body.innerText.length`, count card) trong 2–5ms. Nghĩa là phần lớn "1663ms" ở bảng trên là do script cố ý wait, không phải click block. Tuy nhiên long task 92–214ms vẫn có thật trong lúc React mount view, chủ yếu `exports.createElement`/`exports.jsxDEV` (React DEV) chứ không phải một hàm domain cụ thể.

**Kết luận:** trong DB rỗng, chuyển tab không bị block bởi tính toán domain nặng. Nếu sếp cảm nhận chậm khi chuyển tab, nguyên nhân nhiều khả năng là dev build hoặc dữ liệu lớn (xem các finding dưới), không phải switch logic trong `EditorArea`.

## 3. Notification aggregate — đã gom, nhưng cos vẫn chạy

Bằng chứng mã nguồn + đo:

- `src/hooks/useNotifications.ts:141-200`: 1 `SharedNotificationStore` theo db instance, 1 clock 60s, 1 `liveQuery`, refcount; 3 caller (`AppIntelliJ.tsx:45`, `WorkbenchLayout.tsx:111`, `NotificationPanel.tsx:18`) dùng chung snapshot. Đây là trạng thái **đã fix**, không còn là finding.
- `src/hooks/useDesktopNotification.ts:51-76`: vẫn có `useLiveQuery` riêng đọc `browserNotificationsEnabled` + `notification_settings`.
- `src/hooks/useDesktopNotification.ts:192-196`: vẫn `setInterval(checkAndDispatchAlerts, 10000)`; callback phụ thuộc `notifications.items/categoryCounts` (`:175-184`) nên snapshot mới làm interval cleanup/re-setup.
- `src/hooks/useTimerAlertMonitor.ts:39-121, 121`: liveQuery riêng đọc tasks, allocations, workSessions, settings mỗi khi `activeTimers` đổi; effect chạy mỗi tick 1s (`:182`).

**Ước tính chi phí evaluator (đo trực tiếp trong browser bằng `evaluateNotifications`) không phải là nút thắt:**

| Số task | Alert sinh ra | Thời gian evaluator |
|---:|---:|---:|
| 100 | 77 | 1.1ms |
| 500 | 384 | 2.4ms |
| 2000 | 1534 | 7.2ms |
| 5000 | 3834 | 15.2ms |

(Dùng settings mặc định, 20 CR, không allocation/session; gọi warmup trước khi đo.)

**Hệ quả:** nếu vẫn thấy notification chậm, đừng tối ưu `evaluateNotifications`; nhìn vào IDB round-trip của cos (`useDesktopNotification`, `useTimerAlertMonitor`) và permission IPC mỗi 10s. Đây là điểm khác với Worker A: Worker A xếp finding này "TRUNG BÌNH"; trace xác nhận bản chất là IDB/IPC lặp, **không phải CPU evaluator**.

## 4. Task list — fan-out theo `tasks` identity; measurement có giới hạn

Bằng chứng tĩnh:

- `src/views/TasksView.tsx:63`: `useLiveQuery(() => db.tasks.toArray(), [db])`.
- `src/components/tasks/TaskTable.tsx:256-276`: 2 liveQuery con phụ thuộc `[effectiveDb, tasks]`, mỗi lần `tasks` array mới thì re-run:
  - `db.workSessions.where('taskId').anyOf(taskIds).toArray()`
  - `db.notes.where('entityId').anyOf(taskIds).toArray()` + `.filter(...)`
- `src/hooks/useTaskFilters.ts:142-167`: `filteredTasks` recompute `filterTasks` + `sortTasks` trên toàn bộ task; `src/components/tasks/TaskTable.tsx:363,828` dựng columns/activeColumns mới mỗi render rồi truyền AntD Table; `dataSource={tasks}` (`:880`), pagination 10 dòng/page (`:883`).
- `src/hooks/useTaskFilters.ts:68-75`: search debounce 200ms đúng; `fill()` lần đầu 119ms, các lần sau 23–65ms trên DB rỗng. Không có bằng chứng search input tự lag.

**Giới hạn measurement (ghi rõ để không hiểu nhầm):** tôi seed synthetic 200/300/500/1500 task qua IDB, nhưng UI vẫn hiển thị `Hiển thị 0 tác vụ` dù `db.tasks.count()` đúng. Lý do: seed thiếu các field bắt buộc của schema hiện tại (CR/target/system), bị pipeline lọc/rehydrate loại. Tôi **khônginject vào source** và không ép store bằng API nội bộ, nên không có số latency tin cậy cho 500 task thật. Không dùng các con số `fill=23–119ms` từ bộ seed hỏng làm kết luận hiệu năng task-list.

**Điều có thể khẳng định:**结构上 fan-out là thật (mỗi task mutation → 3 liveQuery + filter/sort O(N) + columns rebuild). Để đo thật cần seed qua UI/repository hợp lệ, ví dụ tạo CR + subsystem rồi bulk task bằng `createTask` repo hoặc import backup hợp lệ. Đây là bước tiếp theo, không làm trong task investigate này.

## 5. Docs — nghiêng về xác nhận Worker A dù chưa đo autosave trực tiếp

Worker A dự báo Docs autosave tốn kém; trace tĩnh của tôi đồng ý và bổ sung cơ chế re-post toàn corpus:

- `src/views/NotesView.tsx:178-187`: `useLiveQuery(() => db.notes.toArray())` rồi sort toàn bộ.
- `src/views/NotesView.tsx:211`: `loadSearchNotes = useCallback(async () => db.notes.toArray(), [db])`; `src/hooks/useDocWorkerSearch.ts:37-75`: effect phụ thuộc `[notes, query, loadSearchNotes]` → **mỗi `notes` array mới postMessage toàn bộ `{id,title,tags,body}` của mọi note**, kể cả query không đổi. Worker `src/workers/docSearchWorker.ts:16-28` chạy tuần tự `matchesDocSearch` trên toàn corpus.
- `src/components/notes/DocFolderTree.tsx:171` và `src/components/notes/DocListPane.tsx:55` đều gọi hook trên; `src/workbench/toolwindows/DocsExplorer.tsx:47,69-86` còn gọi `getDocumentPublishStatuses` mỗi `allNotes` đổi (Worker A đã chỉ ra `computeSha256` + N query IDB).
- `src/components/notes/DocEditorPane.tsx:191-205` autosave 500ms → `updateNote` → notes mutation → toàn bộ chuỗi trên chạy lại.

**Chưa đo được:** thời gian autosave thực theo số docs. Lý do cùng giới hạn profile browser riêng: seed docs qua raw IDB không đủ field để UI mount đúng. Không viết số ước lượng vào đây; Worker A đã có ước lượng O(N_docs × N_sets). Xếp hướng này **CAO nhưng cần đo xác nhận bằng UI thật** trước khi sửa.

## 6. Polling nền có thật

- `src/views/TelegramMonitorView.tsx:95-113`: interval 3000ms, mỗi lần dynamic `import('@tauri-apps/api/core')` + `invoke('standalone_access_list')`, rồi ghi `recordStandaloneAccessRequest` cho mỗi pending record. Chỉ mount khi tab Telegram mở, nhưng chạy liên tục trong lúc đó.
- `src/services/telegram/standaloneAccessService.ts:112`: interval 2000ms khi `pollStandaloneAccess` active.
- `src/hooks/useGitHubAutoSync.ts:116-148,288-290`: interval 60s nhưng **mỗi lần gọi đọc 11 settings key**; guard `!token || !passphrase` (`:117`) chặn sớm, nên chi phí IDB chỉ phát sinh khi có token+passphrase. Không phải nguyên nhân idle trong profile đo (không có token).
- `src/components/ai/ActiveAiTurnIndicator.tsx:34-40`, `src/components/ai/office/AgentActivityPanel.tsx:340`: ticker 1s chỉ mount/chạy khi turn active/panel mở; không phải nguồn lag thường trực.
- `src/hooks/useTimerTick.ts:85-103`: ticker 1s refcount, chỉ chạy khi có timer running; đã tách khỏi provider.

## 7. So sánh với Worker A — điểm đồng ý / khác biệt

| Finding | Worker A | Worker B (trace Chrome) |
|---|---|---|
| Tick 1s | Đã fix, không còn nóng | **Xác nhận**: idle 8s CPU ~100% idle, không có self-time JS đáng kể |
| Notification aggregate | Đã gom 3 mount | **Xác nhận** mã đã gom; cos 10s + settings liveQuery còn lại |
| `evaluateNotifications` CPU | Chưa đo | **Đo**: 15.2ms ở 5000 task → loại khỏi danh sách nút thắt CPU |
| AIChatContext value không memo | CAO, nghi ngờ re-render toàn cây | **Không đo được trong scope này**; long task lúc mount chủ yếu `createElement/jsxDEV` React DEV. Cần React Profiler có AI chat mở để xác nhận |
| Docs autosave | CAO, ước lượng O(N×sets) | **Đồng ý cơ chế**, bổ sung `useDocWorkerSearch` postMessage toàn corpus khi notes array đổi; chưa đo autosave thật |
| TaskTable fan-out | TRUNG BÌNH | **Đồng ý cấu trúc**; chưa có số latency task thật do seed synthetic bị filter |
| Boot dev | Không nêu | **Mới**: 239 JS module / ~18MB transfer ở dev mode; production/Tauri cần đo riêng |

## 8. Khuyến nghị cho điều phối (không tự sửa)

1. **Đo production trước khi kết luận boot chậm.** Chạy cùng script resource timing trên build Tauri/prod; nếu vẫn >5MB/1s thì mới tối ưu bundle. Dev-mode 239 module là bình thường cho Vite.
2. **Đo Docs autosave bằng UI thật** (tạo doc qua app, 50/200/500 docs, gõ liên tục, đếm `IDBRequest` + long task + worker postMessage size). Đây là ứng viên cao nhất nhưng Worker B chưa có số thời gian.
3. **Gom notification cos** (`useDesktopNotification` settings + interval) vào snapshot store đã có, hoặc ít nhất bỏ interval 10s và chạy theo snapshot change + permission change. CPU evaluator không phải vấn đề.
4. **Đo React Profiler cho AIChatContext** trước khi sửa `useMemo`; trace mount cho thấy React element creation đáng kể nhưng chưa cô lập đúng provider.
5. **Seed task hợp lệ qua repository/UI** rồi đo lại task filter/typing. Không dùng kết quả seed raw IDB ở trên làm baseline.

## 9. Phạm vi & tuân thủ

- Không đụng source ngoài `.planning/quick/261128-perf-trace/telegram-perf-b.md`; không commit; không chạy full suite.
- Các script đo tạm nằm ở `/tmp`, copy vào repo root chỉ trong lúc chạy rồi xoá ngay; `git status` không có file script dư.
- Số trong báo cáo là số đo Chrome thật hoặc số đếm từ mã nguồn. Phần nào không đo được (Docs autosave, task 500) được ghi rõ là chưa đo, không suy diễn thành con số.
