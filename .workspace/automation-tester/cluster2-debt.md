# Cluster 2 debt — `tests/components` (trừ `tests/components/settings/**`)

- Rev export: **`beba714c`** (`98df5a27` chỉ khác 10 file `settings/*` + docs ⇒ không ảnh hưởng cụm này)
- Lệnh: `npx vitest run tests/components --exclude 'tests/components/settings/**'`
  (vitest v5 bỏ qua `--exclude` CLI cho path đã nằm trong include ⇒ file `settings/` vẫn chạy; đã tách số riêng ở dưới)
- Thời gian: ~14 phút, 91 file.

## Số liệu

| phạm vi | pass | fail | tổng |
|---|---|---|---|
| `tests/components` **ngoài** `settings/` (đúng yêu cầu) | **466** | **25** | 491 |
| `tests/components/settings/*` (ngoài phạm vi — Task 3.7 đang sửa) | 78 | 11 | 89 |
| tổng lần chạy | 543 | 36 | 580 |

## Danh sách fail (ngoài `settings/`)

| file > case | loại |
|---|---|
| `tasks/TaskTable` > renders default columns and task rows | (a) stale test |
| `tasks/TaskTable` > renders the Mốc column after CR with milestones | (a) stale test |
| `tasks/TaskTable` > keeps the Mốc column when stored column config … | (a) stale test |
| `tasks/TaskTable` > opens column customization popover … | (a) stale test |
| `tasks/TaskTable` > toggles column visibility and persists prefs | (a) stale test |
| `InlineControls` > renders current status and updates status on dropdown | (b) harness |
| `InlineControls` > displays reminder if switched to In Progress | (b) harness |
| `InlineControls` > renders progress and updates on slider | (b) harness |
| `TaskDrawerWorkSessions` > renders Work Sessions tab and displays logs | (b) harness |
| `TaskDrawerWorkSessions` > renders Empty state when no sessions | (b) harness |
| `TaskDrawerWorkSessions` > opens ManualWorkSessionModal | (b) harness |
| `QuickAddBar` > parses duration syntax and creates Open task on Enter | (b) harness |
| `QuickAddBar` > creates the task with an optional systemId | (b) harness |
| `common/QuickReminderModal` > renders modal and submits new reminder (task) | (b) harness |
| `common/QuickReminderModal` > submits new reminder for a Change Request | (b) harness |
| `AllocationModal` > submits allocation via upsertAllocation + onSuccess | (b) harness |
| `FeasibilityModal` > CALC-06/D-08/D-16: clicking Apply Allocation | (b) harness |
| `TaskDrawer` > updates estimate using quick preset button | (b) harness (timeout 90s) |
| `ai/office/TeamWorkspaceSteer` > dispatches a submit during a live phase | (a) stale test |
| `ai/office/TeamWorkspaceSteer` > retry from the API-error card dispatches … | (a) stale test |
| `TaskDrawerAndQuickAdd` > QuickAddBar defaults workType to code … | (b) harness |
| `DayColumnHeader` > renders with uniform minHeight 142px | (a) stale test |
| `changeRequests/ChangeRequestsView` > CRExplorer renders CR items with target subsystem | (a) stale test |
| `tasks/CreateJiraIssueModal` > submits issue creation with ADF description | (b) harness (thiếu `<App>`) |
| `ai/office/TeamWorkspaceActivityRail` > uses a numeric px min limit | (a) stale test |

**(c) bug app thật: 0.**

## Bằng chứng phân loại

- **(b) harness — thiếu `<App>` holder**: 7 file render component dùng `useMessage()` mà không bọc `ThemeAppHolder`. Probe: ngoài holder `message = {}` ⇒ `message.success is not a function` ⇒ nhánh `catch` ăn lỗi ⇒ callback 0 call. Trong holder `message.success` là function.
- **(b) harness — QuickAddBar**: probe A/B, **cùng fixture** (CR row có trong DB, `changeRequests.bulkAdd` đã await): không holder ⇒ `cb=0, tasks=1`; có holder ⇒ `cb=1, tasks=1`. Tức task **vẫn được tạo**, chỉ `onTaskCreated` không chạy vì `message.success(...)` ném ngay trước nó (`QuickAddBar.tsx:90` trước `:91`). ⇒ thuần thiếu `<App>`, không phải seed, không phải bug app.
- **(a) stale — TaskTable**: cột nay tên `Tên tác vụ · CR · Mốc`; nút cột là `aria-label="Cột hiển thị"` trên `SettingOutlined`, không có text bấm được.
- **(a) stale — DayColumnHeader / ActivityRail**: `min-height: 142px` và `min={260}` nay ở CSS class / prop số, test vẫn đọc inline style hoặc regex `defaultSize="28%"`.
- **(a) stale — CRExplorer/ChangeRequestsView**: task nằm dưới node mốc; `SC-AUTH-API` không còn render ở cấp CR.
- **(a) stale — TeamWorkspaceSteer**: callback nay gọi 2 tham số `(text, [])`, test so `toHaveBeenCalledWith('…')`.

## Ghi chú `settings/` (ngoài phạm vi, chỉ để tham khảo)

11 fail rải ở `BackupExportCard` 1, `BudgetWarnThresholdCard` 2, `ConfigProfileExportButton` 2, `ConfigProfileImportCard` 1, `GitHubSyncCard` 1, `JiraConfigCard` 1, `NotificationSettingsCard` 1, `StoragePersistenceCard` 2 — phần lớn là cùng dạng thiếu `<App>`/mock tauri. `98df5a27` ("give settings tests the `<App>` holder and honest antd/tauri mocks") là commit đang sửa đúng nhóm này.
