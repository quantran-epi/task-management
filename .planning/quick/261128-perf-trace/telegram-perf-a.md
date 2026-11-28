# Worker A — Trace hiệu năng TaskMate (chỉ điều tra, không sửa code)

- Ngày: 2026-11-28
- Phạm vi: static trace + đối chiếu lịch sử commit + benchmark có sẵn trong repo. **Không chạy Chrome, không đo profiler trực tiếp, không sửa source, không commit.**
- Kết luận ngắn: các fix lớn (tách tick khỏi `TimerContext`, gom `useNotifications`) đã vào `7e7ec764`. Chậm còn lại không nằm ở đồng hồ 1s; nằm ở **fan-out liveQuery trên mọi mutation**, **docs autosave làm chạy lại cả pipeline docs**, và **đọc settings riêng lẻ trên 10s interval**. Chi tiết dưới đây là giả thuyết có bằng chứng mã nguồn, kèm cách đo để xác nhận.

## 1. Bức tranh hiện trạng (đã fix gì, còn gì)

| Thành phần | Hiện trạng | Bằng chứng |
|---|---|---|
| Tick timer 1s | Module store riêng, chỉ hook nào gọi `useTimerTick()` mới render | `src/hooks/useTimerTick.ts:1-31`; `src/context/TimerContext.tsx:45-56` |
| Tick consumer | Chỉ 2: `useDayInsight` và `useTimerAlertMonitor`; StatusBar/TaskTable **không** subscribe tick | `rg useTimerTick()` → `src/hooks/useDayInsight.ts:46`, `src/hooks/useTimerAlertMonitor.ts:31`; `src/components/timer/ActiveTimerWidget.tsx:99` đọc thời gian theo request render, không subscribe |
| Notification aggregate | 1 store chia sẻ theo db instance, 1 clock 60s, 1 `liveQuery` 8 nguồn, refcount teardown | `src/hooks/useNotifications.ts:141-200,235-239`; 3 caller `AppIntelliJ.tsx:45`, `WorkbenchLayout.tsx:111`, `NotificationPanel.tsx:18` dùng chung snapshot |
| Notification cos | **Vẫn còn 1 liveQuery riêng + interval 10s** trong `useDesktopNotification`, dù đã nhận notification state qua props | `src/hooks/useDesktopNotification.ts:51-76,192-196` |
| Widget ticker AI | 1s local setState trong `ActiveAiTurnIndicator`, nhưng component mount trong StatusBar (luôn hiện diện) | `src/components/ai/ActiveAiTurnIndicator.tsx:34-40`; mount `src/workbench/StatusBar.tsx` |
| Shell | ~71 file có `useLiveQuery`, nhiều full-table scan; EditorArea chỉ mount tab active (không phải ẩn tab gây lag) | `rg -l useLiveQuery src` (không tính test); `src/workbench/EditorArea.tsx:975-990` |

Lưu ý lịch sử: `7e7ec764` (15:02 28/11) là commit perf gần nhất, sửa đúng 5 file runtime ở bảng trên. Báo cáo này xét phần còn lại sau commit đó.

## 2. Finding 1 (CAO) — Docs autosave đốt cả pipeline docs trên cùng một tab

**Điều kiện tái hiện:** mở tab Docs, gõ hoặc paste vào editor; autosave sau 500ms.

**Chuỗi nhân-quả (có mã nguồn):**

1. `src/components/notes/DocEditorPane.tsx:191-205`: mỗi lần gõ đặt lại timer 500ms rồi `onUpdateDoc` → `updateNote` (`src/views/NotesView.tsx:555`).
2. Một `notes` write làm **mọi** `useLiveQuery` đọc `db.notes.toArray()` re-run. Trong cùng cây đang mount có ít nhất:
   - `src/views/NotesView.tsx:178-215` (đọc `notes` + publish status + `loadSearchNotes`)
   - `src/components/notes/DocFolderTree.tsx:171` (search)
   - `src/components/notes/DocListPane.tsx:55` (search)
   - `src/workbench/toolwindows/DocsExplorer.tsx:47,86` (left tool window, mount khi active)
   - `src/hooks/useNotifications.ts:63` (notification aggregate đọc full `tasks`, không đọc notes → không dính; nhưng vẫn dính với task mutation)
3. Mỗi lần `allNotes` đổi, `src/workbench/toolwindows/DocsExplorer.tsx:69-84` gọi lại `getDocumentPublishStatuses(docIds, db)`. Hàm này (`src/db/repositories/documentSetRepo.ts:289-370`):
   - `db.documentSets.toArray()` + `publishAttempts.where('status')...toArray()`
   - với **mỗi** doc: `db.notes.get(docId)`, lọc `containingSets` bằng `Array.includes` trên toàn bộ sets, rồi `computeSha256(normalizeMarkdownForHash(note.body))`, rồi 1 query `publishedDocuments.get([setId, docId])` **cho mỗi set chứa doc đó**.
   → Độ phức tạp ~ `O(N_docs × (1 + N_sets_containing))` IDB round-trip + N_docs hash SHA-256, chạy trên **mỗi autosave**.
4. `src/hooks/useDocWorkerSearch.ts:37-75`: effect phụ thuộc `[notes, query, loadSearchNotes]`, nên mỗi `notes` array mới (dù query không đổi) postMessage **toàn bộ** `{id,title,tags,body}` của mọi note tới worker. Worker (`src/workers/docSearchWorker.ts:16-28`) chạy `matchesDocSearch` tuần tự trên toàn corpus.
5. `src/views/NotesView.tsx:211` `loadSearchNotes = () => db.notes.toArray()` — bản chất worker search nhận cả document body dù chỉ cần match ids.

**Ước lượng chưa đo:** với 500 docs / 5 sets, mỗi autosave gây ~500 `notes.get` + ~500 SHA-256 + ~N query publishedDocuments + vài MB structured-clone vào worker. Đây là nguồn lag gõ Docs có khả năng cao nhất. Repo đã có cảnh báo ngưỡng 10k docs ở `docs/DOCS_SEARCH_SCALE_SCENARIO.md:1-12` (cold boot >2–3s, RAM worker >80–120MB).

**Cách đo xác nhận (không làm trong task này):** Performance trace trong Chrome lúc gõ 100 ký tự vào DocEditorPane; đếm `IDBRequest` và thời gian `computeSha256`; so sánh trước/sau khi tạm comment effect publish-status ở `DocsExplorer.tsx:69`.

## 3. Finding 2 (CAO) — `AIChatContext` value không memo gây re-render toàn cây shell

**Điều kiện:** AI chat mở (hoặc bất kỳ drawer nào gọi `registerActiveItem`), rồi focus/blur, đổi scope, hoặc có bất kỳ state update trong provider (`pendingPrompt`, `pendingDraft`, `isOpen`, `focusRequest`).

**Bằng chứng:** `src/context/AIChatContext.tsx:141-160`: `value` object được tạo **mới mỗi render**, dù phần lớn callback đã `useCallback`. Mọi consumer (`13 file`, trong đó có `WorkbenchLayout.tsx:184`, `RightToolWindow.tsx:26`, `InlineAISelectionBar.tsx:74`, `ActiveAiTurnIndicator.tsx:30`, `DocEditorPane.tsx:146`, `AIChatDrawer.tsx:307-313`) re-render theo. `registerActiveItem` (`AIChatContext.tsx:126-139`) gọi `setRegistrationTick` cả khi mount lẫn unmount của drawer/modal → mỗi lần mở/đóng drawer là một làn sóng re-render qua context.

**Hệ quả cụ thể:** `DocEditorPane` (nặng: preview markdown, backlinks, gutter) là consumer của `useAIChat`; mở drawer AI từDocs hoặc đóng drawer có thể kéo re-render editor đang gõ.

**Cách đo:** React Profiler quanh `AIChatProvider`; đếm commit khi `openChat()`/đóng drawer; so sánh với `value` bọc `useMemo`.

## 4. Finding 3 (TRUNG BÌNH) — `useDesktopNotification` vẫn giữ liveQuery settings + interval 10s

**Bằng chứng:** `src/hooks/useDesktopNotification.ts:51-76` chạy `useLiveQuery` đọc 2 settings key; `:192-196` đặt `setInterval(checkAndDispatchAlerts, 10000)`; dependency của `checkAndDispatchAlerts` (`:175-184`) gồm `notifications.items/categoryCounts/...` — snapshot mới từ shared store (clock 60s hoặc bất kỳ task/CR/allocation/session write) làm callback đổi → effect cleanup/re-setup interval.

Ngoài chi phí IDB nhỏ, mỗi 10s lại gọi `isNotificationPermissionGranted()` (Tauri: IPC qua `src/utils/desktopNotification.ts:38-46`) rồi lặp qua `notifications.items`. Finding 2 trong plan `261128-kos` chỉ gom aggregate, không gom hook này. Đây là tàn dư có thể gom vào notification store (settings + alert snapshot cùng một nguồn) hoặc ít nhất bỏ interval và chỉ chạy khi snapshot/permission đổi.

## 5. Finding 4 (TRUNG BÌNH) — Task list: `tasks` array mới nhân 3 liveQuery con

**Điều kiện:** tab Tasks đang mở; bất kỳ write vào `tasks` (kể cả đổi 1 task).

**Chuỗi:** `src/views/TasksView.tsx:63` `useLiveQuery(() => db.tasks.toArray())` → `TaskTable` nhận `tasks` props → `TaskTable.tsx:256-269` có 2 liveQuery phụ thuộc `[effectiveDb, tasks]`, mỗi lần `tasks` đổi là re-run:
- `workSessions.where('taskId').anyOf(taskIds).toArray()`
- `notes.where('entityId').anyOf(taskIds).toArray()` + filter

`src/hooks/useTaskFilters.ts:116-142` cũng có 2 liveQuery range (chỉ chạy khi có filter date). Mọi `filteredTasks` recompute (`useTaskFilters.ts:150-176`) chạy `filterTasks` + `sortTasks` trên toàn tasks. Với task count lớn đây là chi phí O(N) mỗi mutation, cộng thêm structured clone của 3 liveQuery.

**Ghi nhận tích cực:** `TaskTable.tsx:230-239` chỉ đo sticky header bằng `ResizeObserver`, `measure()` chạy 1 lần lúc mount — **không phải** nguyên nhân re-render liên tục; bỏ qua hướng này.

## 6. Finding 5 (THẤP) — Các full-table scan nền không đổi theo tab active

- `src/components/notes/QuickNotesPanel.tsx:37-50`: `entityNames` đọc 4 bảng (`changeRequests`, `tasks`, `systems`, `crMilestones`) bằng `toArray()`, mount trong right panel (`RightToolWindow.tsx:144`). Vì `rightActiveId` mặc định `null` (`layoutStore.ts:126`) nên panel thường không mount; nhưng khi mở quick notes thì query này chạy và re-run trên mọi mutation của 4 bảng đó.
- `src/workbench/StatusBar.tsx:99-110` + `:153-161`: 2 liveQuery (sync settings, active timer task name) chạy suốt phiên. `StatusBar` cũng chứa `ActiveAiTurnIndicator` với ticker 1s riêng (`ActiveAiTurnIndicator.tsx:34-40`) — nhưng ticker **chỉ chạy khi có AI turn đang active** (early return `:37-39`), nên không phải nguồn lag thường trực.
- `src/components/ai/ChatInputBar.tsx:172-178`: 4 liveQuery gated đúng bằng cờ `taskMentionSearchActive`/`crMentionSearchActive`/`documentMentionSearchActive`. Chạy đúng lúc gõ `@`/`#`; riêng `@doc` gọi `db.notes.filter(...).toArray()` full scan — dính Finding 1 khi corpus lớn.

## 7. Path đo lường hiện có trong repo (không có UI profiler tự động)

- `scripts/run-benchmark.ts` + `tests/ai/*`: benchmark **AI grounded-assistant**, không đo render/UI.
- `e2e/utility-editor-lag.spec.ts`: E2E lag duy nhất, phạm vi Utility tools.
- `.planning/debug/utility-editor-lag-format.md`: precedent đo bằng `PerformanceObserver` trong Chrome — trước 6780 component renders / 113 ký tự, sau 219; modal mở 65ms. Đây là methodology nên dùng lại cho Docs/Tasks, không tin threshold E2E đơn thuần.
- Không tìm thấy `performance.mark/measure` hay React Profiler instrumentation trong runtime (`rg performance.now src` chỉ thấy `sshFsToolService.ts` đo SSH command).

## 8. Xếp hướng điều tra tiếp theo (không sửa trong task này)

1. **Docs autosave** (Finding 1): tách `notes` metadata query khỏi body; cache/incremental publish status thay vì hash lại mọi doc; `useDocWorkerSearch` chỉ postMessage khi `query` đổi (`notesRef` thay vì `notes` dependency). Đây là ROI cao nhất.
2. **AIChat context** (Finding 2): `useMemo` value + tách stable `activeScope`/registration ra store riêng; đo số commit trước/sau.
3. **Notification dư** (Finding 3): gom settings vào shared notification store, bỏ interval 10s.
4. **TaskTable fan-out** (Finding 4): gom 2 liveQuery con thành 1 query có cache theo id set, hoặc chỉ query khi row visible/page thay đổi.
5. **QuickNotes/StatusBar** (Finding 5): chỉ đẹp khi đã đo; không sửa trước.

## 9. Phạm vi & tuân thủ

- Không đụng source, không chạy suite đầy đủ (theo rule “test scope focus only”), không commit.
- Chỉ ghi file báo cáo này trong `.planning/quick/261128-perf-trace/`.
- Mọi con số trong báo cáo là **số cấu trúc/đếm được từ mã nguồn** (số query, số consumer, số file liveQuery, số dòng), không phải số đo thời gian thực. Không có Chrome trace trong task này; phần ước lượng ở Finding 1 được ghi rõ là ước lượng.
