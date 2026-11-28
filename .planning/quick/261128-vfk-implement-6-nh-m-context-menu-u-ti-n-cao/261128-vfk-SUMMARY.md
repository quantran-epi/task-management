# Quick Task 261128-vfk Summary

**Trạng thái:** Complete (3/3 task)

## Mục tiêu

Thêm right-click context menu cho 6 thành phần: `ChangeRequestTable`, `DocumentSetDetail` (doc rows), `DocListPane`, `SystemTable`, `NotificationItemRow`, `AttentionTodayList`. Mọi menu item gọi handler có sẵn; click trái giữ nguyên; không dùng `rowSelection`; không nhân bản logic xóa/copy; xóa luôn có xác nhận.

## Commits

| Task | Commit | Nội dung |
|------|--------|----------|
| 1 | `aed6444d` | CR table + doc-set rows context menu |
| 2 | `9c75f247` | Doc list + system tree context menu |
| 3 | `69cfac3b` | Notification rows + attention list context menu |
| Fix | `a0c8e0a3` | Self-review: reminder có task payload dùng "Đã xong nhắc nhở" |

Ghi chú: commit `75dd087b docs(telegram-bridge)` của worker khác nằm giữa task 2 và task 3 trên cùng branch; 3 commit của task này vẫn contiguous theo thứ tự task.

## Chi tiết

- **ChangeRequestTable.tsx**: state `contextMenu`, `onRow.onContextMenu`, floating `Dropdown` (mẫu `TaskTable`) dùng lại `getCRMenuItems`; `contextHolder` giữ nguyên tại cột name.
- **DocumentSetDetail.tsx**: `DocumentRowView` wrap bằng `Dropdown trigger={['contextMenu']}` dùng chung `menuItems`/`onMenuClick`; không đổi `rowActions`.
- **DocListPane.tsx**: card wrap bằng `Dropdown trigger={['contextMenu']}` dùng `getItemMenuItems`; nút `MoreOutlined` giữ trigger click riêng.
- **SystemTable.tsx**: import `Dropdown`/`useTaskMateModal`, `getRowMenuItems` gọi 3 callback props; extract `doDelete` dùng chung cho `Popconfirm` và modal confirm; floating Dropdown không wrap `<Table>` nên tree `defaultExpandAllRows` không collapse.
- **NotificationItemRow.tsx**: menu theo loại — "Mở chi tiết" luôn có; ưu tiên `category==='reminder'` → "Đã xong nhắc nhở" (reminder luôn có task payload), rồi `item.task` → toggle, rồi `canDismiss` → "Bỏ qua". Mọi onClick gọi `domEvent.stopPropagation()`.
- **AttentionTodayList.tsx**: dùng `useTaskMenuItems({db, onOpenDrawer:(id)=>onTaskClick(id)})`; menu = open + toggle + `getTaskMenuItems`; mount `reminderModal` và `contextHolder` trong `<Card>`. Không thêm prop, không đụng `DashboardView.tsx`.

## Files đã sửa

Source:
- `src/components/changeRequests/ChangeRequestTable.tsx`
- `src/workbench/DocumentSetDetail.tsx`
- `src/components/notes/DocListPane.tsx`
- `src/components/systems/SystemTable.tsx`
- `src/components/notifications/NotificationItemRow.tsx`
- `src/components/dashboard/AttentionTodayList.tsx`

Tests:
- `tests/components/changeRequests/ChangeRequestTable.test.tsx`
- `tests/knowledge/DocumentSetPublishFlow.test.tsx`
- `tests/knowledge/NotesKnowledgePublishing.test.tsx`
- `tests/components/systems/SystemCatalogView.test.tsx`
- `tests/components/AttentionTodayList.test.tsx`
- `tests/components/notifications/NotificationItemRowContextMenu.test.tsx` (mới)

## Verification

- `npx tsc --noEmit`: clean.
- Task 1: `ChangeRequestTable.test.tsx` pass (5/5); `DocumentSetPublishFlow.test.tsx` — test context-menu mới pass; 1 test **có sẵn fail** (`adds, removes, and reorders members...`, tìm `data-testid="member-doc-b"` — testid đã bị xóa từ commit `3f59d7c9`, không liên quan thay đổi này); `NotesWorkspacePublishingIntegration.test.tsx` — 1 test **có sẵn fail** (`message.error is not a function` trong `handlePreviewDocumentSet`), không sửa file peer.
- Task 2: `SystemCatalogView.test.tsx` pass (10/10), `HierarchyView.test.tsx` pass; `NotesKnowledgePublishing.test.tsx` — test context-menu mới pass; 1 test **có sẵn fail** (`places list badge...` tìm text popover 'Bộ tài liệu xuất bản'), không sửa file peer.
- Task 3: 4 file scoped pass (18/18).

Không chạy full vitest suite (quy tắc dự án). Không đụng `WeeklyCapacityForm.tsx`, `AnalyticsView.tsx`, `DashboardView.tsx`, `TaskTable.tsx`.

## Deviations

- Rule 1 (bug có sẵn, không sửa): ba test fail có sẵn ở các file test scoped như ghi ở trên — đều nằm ngoài 6 file source target và đã tồn tại trước task này.
- Không có BLOCKED: `AttentionTodayList` dùng được `onTaskClick` hiện có, không cần prop mới.
