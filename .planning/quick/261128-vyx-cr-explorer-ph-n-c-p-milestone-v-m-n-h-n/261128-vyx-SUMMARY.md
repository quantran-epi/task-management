# Quick 261128-vyx — CR Explorer milestone hierarchy + detail view

- Commit: `c20d21d6` (không push)
- Tree: `CR → milestone → task`, bucket "Chưa gán mốc", key `cr:`/`task:`/`milestone:`, context menu "Xem chi tiết mốc" + rename/delete.
- Tab/detail: `cr_milestone_detail`, `src/views/CrMilestoneDetailView.tsx` (CR link, target date, stats, task table, `EntityNotesSection entityType="crMilestone"`).
- Redesign section "Mốc triển khai" trong `ChangeRequestDetailView` + `cr-detail.css`, giữ testid/hooks/schema.
- Test scoped: 2 files / 4 tests passed. `tsc` sạch lúc commit; hiện repo có 2 lỗi tsc từ worker `web` đang làm dở (`CommandPaletteModal.tsx`), ngoài scope.
- Ảnh Chrome thật (seed IndexedDB): `vyx-tree-dark-1600.png`, `vyx-milestone-detail-dark-1600.png`, `vyx-milestone-section-before-dark.png`, `vyx-milestone-section-after-dark.png`, `vyx-milestone-section-light-mobile.png`.
