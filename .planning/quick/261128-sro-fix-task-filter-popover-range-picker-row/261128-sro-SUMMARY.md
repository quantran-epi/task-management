---
phase: 261128-sro
plan: 01
subsystem: tasks-filter-bar
tags: [tasklist, popover, antd-grid, regression-test]
requires: []
provides:
  - "Popover Bộ lọc nâng cao: 3 DateRangePicker mỗi cái 1 dòng full width, 4 select giữ grid 2 cột"
affects:
  - "src/components/tasks/TaskFilterBar.tsx"
  - "src/components/tasks/__tests__/TaskFilterBar.test.tsx"
tech_stack:
  added: []
  patterns: ["Ant Design Col span=24 cho full-width", "Col xs=24 sm=12 cho select grid", "TDD RED/GREEN"]
key_files:
  created:
    - "src/components/tasks/__tests__/TaskFilterBar.test.tsx"
  modified:
    - "src/components/tasks/TaskFilterBar.tsx"
decisions:
  - "Sửa tại owner render (Col props), không vá CSS tasklist-workspace.css"
  - "Giữ nguyên mọi value/onChange/aria-label/placeholder/format; chỉ đổi cấu trúc grid và overlay maxHeight"
metrics:
  duration: "5m"
  completed: "2026-11-28"
---

# Quick 261128-sro: Sửa popover bộ lọc nâng cao — date range picker mỗi cái một dòng Summary

Ba `DateRangePicker` (kế hoạch thực hiện, ngày có worklog, hạn chót) trước đây chia chung `Row` với 4 select qua `Col lg={6}` (~140px), làm ô `YYYY-MM-DD ~ YYYY-MM-DD` bị ép. Giờ mỗi picker nằm riêng `Col span={24}` full chiều ngang popover; 4 select giữ `Col xs={24} sm={12}`; overlay cao `min(80vh, 620px)` để không cắt dòng cuối. Handler lọc, placeholder, format, `allowClear` và 7 aria-label giữ nguyên.

## Changes

### Task 1 — Đổi grid popover + test regression
- `src/components/tasks/TaskFilterBar.tsx`: 3 `Col` date range `xs={24} sm={12} lg={6}` → `span={24}`; 4 `Col` select `xs={24} sm={12} lg={6}` → `xs={24} sm={12}`; `overlayStyle.maxHeight` `min(70vh, 520px)` → `min(80vh, 620px)`. `maxWidth`, `overflowY`, `widthScale`, `placement`, `trigger`, `getPopupContainer` không đổi.
- `src/components/tasks/__tests__/TaskFilterBar.test.tsx` (mới): mở popover, assert 3 `.ant-picker-range` nằm ở 3 `.ant-col-24` khác nhau trong cùng 1 `.ant-row`, 4 select giữ `.ant-col-sm-12` (không `ant-col-lg-6`), 3 aria-label date picker còn truy được, `onFilterChange` không gọi khi chỉ mở popover.

## Verification

- RED: `npx vitest run src/components/tasks/__tests__/TaskFilterBar.test.tsx --bail=1` — failed đúng kỳ vọng (`ant-col-24` chưa có). Commit `460823c2`.
- GREEN: cùng lệnh — 1 file / 1 test passed. Commit `fb1972d6`.
- `npx tsc --noEmit` — exit 0.
- `npx eslint src/components/tasks/TaskFilterBar.tsx src/components/tasks/__tests__/TaskFilterBar.test.tsx` — exit 0.
- `git diff`: đúng 8 dòng (7 `Col` + 1 `maxHeight`); không đụng CSS, không file worker khác, không dependency mới.
- Chrome light/dark 1280/768 do orchestrator xác nhận sau khi executor xong.

## Commits

- `460823c2` — `test(261128-sro): add failing test for advanced filter grid`
- `fb1972d6` — `feat(261128-sro): give each advanced date range picker a full-width row`

## Deviations from Plan

None — plan thực hiện đúng. Test dùng `advanced.querySelector([aria-label=...])` thay vì `screen.getByLabelText` cho 3 date picker vì AntD gắn cùng aria-label trên trigger lẫn input; vẫn assert đúng nhãn trong DOM popover.

## Known Stubs

None.

## Threat Flags

None — không có endpoint, auth path, file access hay schema change mới; handler `onChange` giữ nguyên định dạng `YYYY-MM-DD`, không `dangerouslySetInnerHTML`.

## Self-Check

- Files tồn tại: `src/components/tasks/TaskFilterBar.tsx`, `src/components/tasks/__tests__/TaskFilterBar.test.tsx` — FOUND.
- Commits tồn tại: `460823c2`, `fb1972d6` — FOUND.
- Chỉ 2 file `files_modified` được commit; STATE.md và artifact worker khác không đụng.
