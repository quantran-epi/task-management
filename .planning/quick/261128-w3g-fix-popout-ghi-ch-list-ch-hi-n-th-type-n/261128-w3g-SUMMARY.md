---
phase: quick-261128-w3g
plan: 01
subsystem: notes-popout
tags: [notes, popout, virtualized-list, regression]
requires: []
provides: [notes-popout-quick-note-only, popout-virtual-list]
affects: [src/views/NotesPopoutView.tsx, src/views/__tests__/NotesPopoutView.test.tsx]
tech-stack:
  added: []
  patterns: [query-scoped predicate, VirtualizedList]
key-files:
  created: [src/views/__tests__/NotesPopoutView.test.tsx]
  modified: [src/views/NotesPopoutView.tsx]
decisions:
  - "Lọc type/deletedAt tại useLiveQuery (trước sort và trước entity/search filter) để document có cùng entityId không thể lọt vào popout."
  - "VirtualizedList thay map toàn bộ; card JSX, handler, aria và tooltip giữ nguyên, chỉ bỏ key note.id và thêm marginBottom cho gap."
metrics:
  duration: ~9 phút
  completed: 2026-11-28
---

# Quick 261128-w3g: Notes popout chỉ liệt kê quick_note qua VirtualizedList — Summary

Popout ghi chú trước đây map mọi `db.notes.toArray()` nên document/folder/diagram (kể cả xoá mềm) lọt vào danh sách. Predicate `type === 'quick_note' && !deletedAt` giờ chạy ngay tại query, trước sort pinned-first/updatedAt-desc và trước entity/search filter. List render bằng `VirtualizedList` có sẵn (`estimateSize=150`, `height="100%"`, `overscan=4`, 25-row fallback trong jsdom). Search, entity filter, empty state, keyboard, pin/edit/delete, testid/schema không đổi.

## Tasks completed

| Task | Name | Commit | Files |
| --- | --- | --- | --- |
| 1 | Regression test RED | 598d7537 | src/views/__tests__/NotesPopoutView.test.tsx |
| 2 | Query predicate + VirtualizedList | 74dd0166 | src/views/NotesPopoutView.tsx, test file |
| 3 | Self-review + scoped test + tsc + Chrome UAT | (không commit riêng — code nằm trong 2 commit trên) | evidence PNG trong thư mục quick |

## Verification

- RED: `npx vitest run src/views/__tests__/NotesPopoutView.test.tsx --bail=1` — 1 failed (document lọt list), 4 passed.
- GREEN: cùng lệnh — 5/5 passed.
- Task 3: `npx vitest run src/views/__tests__/NotesPopoutView.test.tsx src/workbench/__tests__/QuickNotesPanel.test.tsx --bail=1` — 2 files, 20/20 passed.
- `npx tsc --noEmit` — chỉ 2 lỗi pre-existing trong `src/workbench/__tests__/CRExplorerMilestones.test.tsx` (file untracked của worker khác, ngoài scope; CR type cast thiếu createdAt/updatedAt). Không có lỗi trong 2 file của quick task này.
- Chrome thật (`channel: 'chrome'` headless, userDataDir `/tmp/w3g-chrome-profile`, dev server riêng đã đóng): seed 2 quick_note + 2 document + 1 folder + 1 diagram + 1 quick_note deletedAt. Kết quả: list 2 quick_note; search chung trả 2 quick_note; search "Document" → empty state "Không tìm thấy ghi chú phù hợp"; entity filter giữ đúng 1 quick_note cùng entity, document cùng entity bị loại; virtual DOM chỉ 2 row; không pageerror. Ảnh: `w3g-light.png`, `w3g-dark.png`, `w3g-filter-light.png`.
- `git status` sau commit: 4 file worker/milestone người khác vẫn modified; commit của worker svgfix (18a80421) không bị đụng. Không push.

## Deviations from Plan

### Auto-fixed Issues

None — plan executed as written. Hai điều chỉnh nhỏ trong test:
- Thay `getByTooltipTitle` (không phải Testing Library API) bằng query `card.querySelectorAll('button').length === 3`, vì AntD 6 không set `title` attribute ngay trong jsdom; tooltip JSX production giữ nguyên.
- Prettier không có sẵn trong node_modules; không cài package mới (theo threat model T-w3g-SC). Format thủ công, tsc/vitest pass.

## Known Stubs

None.

## Threat Flags

None — mitigation T-w3g-01 nằm đúng tại query; T-w3g-02/SC accept theo plan.
