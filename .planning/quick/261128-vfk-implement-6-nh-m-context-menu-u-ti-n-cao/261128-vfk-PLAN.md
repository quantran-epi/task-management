---
quick_id: 261128-vfk
slug: implement-6-nh-m-context-menu-u-ti-n-cao
date: 2026-11-28
status: ready
---

# Quick Task 261128-vfk: Context menu ưu tiên cao cho 6 thành phần

## Mục tiêu

Thêm right-click context menu cho 6 nơi: `ChangeRequestTable`, `DocListPane`, `DocumentSetDetail`, `SystemTable`, `NotificationItemRow`, `AttentionTodayList`. Menu gọi **handler có sẵn**, không nhân bản logic xóa/copy. Click trái giữ nguyên nghĩa cũ. Không dùng `rowSelection`.

Trace từ worker `task-management-ctxmenu` là nguồn sự thật — không research lại. Dùng `Dropdown trigger={['contextMenu']}` (wrap trực tiếp) HOẶC mẫu floating Dropdown của `TaskTable` (`src/components/tasks/TaskTable.tsx:357`, `:903-914`, `:931-953`) khi cần giữ row nguyên vẹn (SystemTable).

---

## Task 1: ChangeRequestTable + DocumentSetDetail (menu items có sẵn)

- **Files:** `src/components/changeRequests/ChangeRequestTable.tsx`, `src/workbench/DocumentSetDetail.tsx`
- **Action:**
  - `ChangeRequestTable.tsx`: giữ nguyên `getCRMenuItems(record)` (`:112-143`) và trigger click trên nút `MoreOutlined` (`:392-399`). Thêm context menu theo mẫu `TaskTable`: state `contextMenu:{record,x,y}|null`, `onRow={(record)=>({onContextMenu:(e)=>{e.preventDefault();setContextMenu({record,x:e.clientX,y:e.clientY})}})}` trên `<Table>` (`:407`), rồi render floating `<Dropdown open menu={{items:getCRMenuItems(contextMenu.record),onClick:()=>setContextMenu(null)}} onOpenChange={(open)=>{if(!open)setContextMenu(null)}}>` với span fixed 1×1 tại tọa độ (`:931-953`). `contextHolder` đã mount ở cột name (`:154`) — giữ nguyên, không mount lại.
  - `DocumentSetDetail.tsx`: `DocumentRowView` (`:123-191`) đã có `menuItems` (`:135-142`), `onMenuClick` có `domEvent.stopPropagation()` và gọi đúng `actions.onQuickEdit/onMoveUp/onMoveDown/onRename/onCopyPath/onRemove` (`:143-151`), handlers thật ở `rowActions` (`:744-751`). Thêm `'contextMenu'` vào `trigger` của Dropdown `:178` → `trigger={['click','contextMenu']}`. Giữ `onClick={(event)=>event.stopPropagation()}` trên Button `:185` và `onClick={()=>onSelect(row.id)}` trên row `:158`. **Không tạo handler mới, không sửa rowActions.**
- **Verify:** `npx vitest run tests/components/changeRequests/ChangeRequestTable.test.tsx tests/knowledge/DocumentSetPublishFlow.test.tsx tests/knowledge/NotesWorkspacePublishingIntegration.test.tsx --bail=1`; `npx tsc --noEmit`. Thêm test nhỏ: right-click dòng CR mở đúng 4 mục (AI chat / nhắc nhở / sửa / xóa) và click "Sửa CR" gọi `onEditChangeRequest`; right-click `doc-row-*` mở menu và click "Đổi tên" gọi đúng action, không gọi `onSelect`.
- **Done:** Right-click mỗi dòng mở đúng menu cũ; mọi item gọi handler có sẵn; click trái vẫn chọn CR/doc; Popconfirm/tác vụ xóa không đổi.

## Task 2: DocListPane + SystemTable (cần menu/wrapper mới)

- **Files:** `src/components/notes/DocListPane.tsx`, `src/components/systems/SystemTable.tsx`
- **Action:**
  - `DocListPane.tsx`: `getItemMenuItems(doc)` (`:115-166`) đã có ghim/bỏ ghim, chuyển thư mục, xóa/khôi phục với `onClick` tự xử lý. Wrap card root (`:363-385`) bằng `<Dropdown menu={{items:getItemMenuItems(doc)}} trigger={['contextMenu']}>`. **Không thêm `'contextMenu'` vào Dropdown nút `MoreOutlined` (`:424-439`)** — nút đó giữ trigger click riêng; menu item đã `stopPropagation`, giữ `onClick={()=>onSelectDoc(doc)}` trên card. Không đụng `DocFolderTree.tsx`.
  - `SystemTable.tsx`: chưa có Dropdown. Thêm `Dropdown` + `useTaskMateModal` vào import từ `../ui`. Định nghĩa `getRowMenuItems(record)` dùng đúng 3 callback props `onAddSubsystem/onEditSystem/onDeleteSystem` (`:29-31`): "Thêm subsystem" chỉ hiện khi `isLogicalParent(record)` → `onAddSubsystem(record.id)`, "Sửa hệ thống" → `onEditSystem(record)`, "Xóa hệ thống" → `modal.confirm(...)` rồi gọi chung 1 hàm `doDelete(record)`; extract `doDelete(record)=>onDeleteSystem(record)` dùng cho cả `Popconfirm.onConfirm` (`:326`) lẫn `onOk` của modal — **một đường xóa duy nhất, vẫn có xác nhận, không gọi trực tiếp từ menu**. Gắn context menu theo mẫu floating của `TaskTable`: state `contextMenu`, `onRow={(record)=>({onContextMenu:(e)=>{e.preventDefault();setContextMenu({record,x:e.clientX,y:e.clientY})}})}` trên `<Table>` (`:346`); render `<Dropdown open={true} menu={{items:getRowMenuItems(contextMenu.record),onClick:()=>setContextMenu(null)}} onOpenChange=...>` + span fixed. Render `contextHolder` từ `useTaskMateModal`. **Không wrap `<Table>`/`rowKey`** — tree `defaultExpandAllRows` (`:352`) phải giữ nguyên, right-click không được collapse row.
- **Verify:** `npx vitest run tests/components/HierarchyView.test.tsx tests/components/systems/SystemCatalogView.test.tsx tests/knowledge/NotesKnowledgePublishing.test.tsx --bail=1`; `npx tsc --noEmit`. Thêm test: right-click node cha hiện "Thêm subsystem"; click "Xóa hệ thống" bật xác nhận rồi mới gọi `onDeleteSystem`; right-click không làm collapse row đã mở; click card doc vẫn gọi `onSelectDoc`.
- **Done:** Context menu đúng 3 hành động hệ thống, xóa luôn qua xác nhận; ghim/chuyển thư mục/xóa doc dùng handler cũ; tree không collapse khi right-click.

## Task 3: NotificationItemRow + AttentionTodayList (menu theo loại + dùng chung hook task)

- **Files:** `src/components/notifications/NotificationItemRow.tsx`, `src/components/dashboard/AttentionTodayList.tsx`
- **Action:**
  - `NotificationItemRow.tsx`: import `Dropdown` từ `../ui`, `MenuProps` từ `antd`, `MoreOutlined` không cần thêm icon. Dùng `handleToggleDone` (`:24-34`, task), `handleCompleteReminder` (`:36-44`, reminder), `onItemClick` (mở chi tiết), `onDismiss` (`:115-128`). Xây `menuItems` theo loại: luôn có "Mở chi tiết" → `onItemClick(item)`; "Đánh dấu đã xong"/"Đã xong nhắc nhở" chỉ khi có task hoặc `category==='reminder'`, gọi handler tương ứng; "Bỏ qua" chỉ khi `item.canDismiss` → `onDismiss(item)`. Mỗi `onClick` gọi `e.stopPropagation()` (signature `MenuProps['onClick']` nhận `{key,domEvent}` → `domEvent.stopPropagation()`). Wrap root div (`:133-140`) bằng `<Dropdown menu={{items:menuItems}} trigger={['contextMenu']}>`. Click thường trên title (`:158`) vẫn `onItemClick`. **Không thêm mục dismiss cho capacity alert không có `canDismiss`.** Dùng chung ở `NotificationPanel.tsx:162-170` và popout Drawer — không sửa 2 file đó.
  - `AttentionTodayList.tsx`: import `useTaskMenuItems` từ `../../hooks/useTaskMenuItems` và `Dropdown` từ `../ui` (nếu chưa có). Gọi hook với `{db, onOpenDrawer:(id)=>onTaskClick(id)}` — tái dùng `getTaskMenuItems`, `reminderModal`, `modal`, `contextHolder`. Với mỗi `item.task`, tạo menu = `[{key:'open',label:'Mở chi tiết',onClick:(e)=>{e.domEvent.stopPropagation();onTaskClick(item.task.id)}}, {key:'toggle',label: task.status==='Done'?'Đánh dấu chưa xong':'Đánh dấu đã xong',onClick:(e)=>{e.domEvent.stopPropagation();void handleToggleDone(item.task)}}]` rồi nối `getTaskMenuItems(item.task)`. Wrap `<ListItem>` (`:99`) bằng `<Dropdown menu={{items,onClick:()=>...}} trigger={['contextMenu']}>`. Render `{reminderModal}` và `{contextHolder}` trong `<Card>` (bên cạnh nội dung hiện có). Checkbox `:110-114` vẫn gọi `handleToggleDone`; tên task `:116-135` vẫn gọi `onTaskClick`. Không truyền prop mới — dùng `onTaskClick` hiện có. **BLOCKED nếu cần callback mới: dừng và báo session 52, đừng tự thêm prop.** **KHÔNG đụng `DashboardView.tsx`.**
- **Verify:** `npx vitest run tests/components/notifications/NotificationDrawer.test.tsx tests/components/notifications/NotificationBell.test.tsx tests/components/AttentionTodayList.test.tsx --bail=1`; `npx tsc --noEmit`. Thêm test: right-click item task mở menu có "Mở chi tiết" → gọi `onItemClick`/`onTaskClick`, toggle → `updateTaskStatus`; reminder có "Đã xong nhắc nhở" và gọi `completeReminderAlert`; capacity alert không có mục "Bỏ qua" khi `canDismiss` sai.
- **Done:** Mỗi loại notification có đúng 3 mục tùy loại; toggle/dismiss dùng handler cũ; click trái vẫn mở chi tiết; attention list dùng chung task menu + mount modal/holder, không sửa DashboardView.

---

## Scope guard (BẮT BUỘC)

- Chỉ 6 file targets nêu trên. **KHÔNG đụng/sửa/stage/commit** `WeeklyCapacityForm.tsx`, `AnalyticsView.tsx`, `DashboardView.tsx` và tests tương ứng của worker gradient (đang có thay đổi chưa commit).
- Không dùng `rowSelection`; không nhân bản logic xóa/copy; Popconfirm/hàm confirm giữ xác nhận xóa.
- `TaskTable.tsx` giữ nguyên (chỉ dùng làm mẫu), nghĩa menu chỉ áp cho task bị click.
- Không push/merge/rebase/pull/reset/stash. Không chạy full vitest suite (>1 tiếng) — luôn scoped path như trên.
