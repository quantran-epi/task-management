---
phase: quick-261128-web
plan: 01
subsystem: components/palette
tags: [virtualization, command-palette, antd, tdd]
requires: []
provides: [virtualized-palette-results]
affects: [src/components/palette/CommandPaletteModal.tsx]
tech-stack:
  added: []
  patterns: [VirtualizedList windowed results, TDD RED->GREEN]
key-files:
  created:
    - src/components/palette/__tests__/CommandPaletteModal.test.tsx
  modified:
    - src/components/palette/CommandPaletteModal.tsx
decisions:
  - Giữ List cho cheatsheet 6 entry cố định; chỉ results chuyển sang VirtualizedList.
  - Bỏ outer div maxHeight/overflow vì VirtualizedList đã quản lý height=380.
  - scrollToIndex={selectedIndex} giữ keyboard selection khớp cửa sổ ảo.
duration: ~12min
completed: 2026-11-28
---

# Quick 261128-web: Virtualize CommandPaletteModal search results Summary

Thay `List dataSource={filteredItems}` bằng `VirtualizedList` (height 380, estimateSize 56), giữ nguyên SearchInput, prefix filter, cheatsheet, Empty, Arrow/Enter, hover selection, category tag và Ant Design. Không đụng logic search/state/Tauri/file worker.

## Commits

| Task | Commit | Nội dung |
|------|--------|----------|
| 1 | d116b3de | `test(quick-261128-web)`: RED regression cho virtualized palette results |
| 2 | 2b5cf9f2 | `feat(quick-261128-web)`: swap results sang VirtualizedList + fix test |

## Verification

- `npx vitest run src/components/palette/__tests__/CommandPaletteModal.test.tsx --bail=1`: 4/4 pass (chạy 3 lần liên tiếp, ổn định).
- RED xác nhận ở Task 1: 1 fail đúng assertion listbox/virtualization, 3 test hành vi còn lại pass.
- `npx vitest run tests/components/palette/CommandPaletteModal.test.tsx src/workbench/search/__tests__/SearchEverywhereModal.test.tsx --bail=1`: 18/18 pass.
- `npx tsc --noEmit`: exit 0, không lỗi.
- Chrome thật (Playwright `channel: 'chrome'`, headless, profile riêng `/tmp/palette-uat-chrome-profile`, harness Vite port 5199): seed 60 task, query `@ palettematch` → DOM chỉ 12 row ảo, spacer 3360px = 60×56; ArrowDown/Enter mở đúng task index 1; prefix `@` không lọt item "Tạo công việc"; empty state hiển thị đúng; pageerror = []. Đã đóng hẳn browser + dev server.
- Evidence: `web-results-light-1280.png`, `web-results-dark-1280.png`, `web-empty-dark-1280.png` trong thư mục quick này.
- `git status --short`: file worker ngoài scope không bị stage/commit bởi task này; không push.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Test empty-state sai giả định**
- **Found during:** Task 2 (sau khi GREEN)
- **Issue:** Query global luôn tạo item "Tạo công việc", nên "Không tìm thấy kết quả phù hợp" không bao giờ xuất hiện với query thường.
- **Fix:** Dùng `@ khong-co-task-nao-ca` để đi vào nhánh prefix task rỗng.
- **Files modified:** `src/components/palette/__tests__/CommandPaletteModal.test.tsx`
- **Commit:** 2b5cf9f2

**2. [Rule 1 - Bug] Test flip do primary key ngẫu nhiên**
- **Found during:** Task 2
- **Issue:** `db.tasks.toArray()` sort theo UUID random nên "tác vụ 39" đôi khi nằm trong cửa sổ ảo đầu tiên; `TaskStatus 'Todo'` cũng không hợp lệ.
- **Fix:** ID tăng dần xác định, status `'Open'`, bỏ import `generateId`.
- **Files modified:** `src/components/palette/__tests__/CommandPaletteModal.test.tsx`
- **Commit:** 2b5cf9f2

## Known Stubs

None.

## Threat Flags

None — không có endpoint/auth/file access/schema mới.
