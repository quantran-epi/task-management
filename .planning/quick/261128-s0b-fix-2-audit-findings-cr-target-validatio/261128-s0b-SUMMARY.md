---
phase: 261128-s0b
plan: 01
type: execute
subsystem: change-requests + planner
tags: [cr, d-25, validation, responsive, planner]
requires: []
provides:
  - CR target rule dùng chung giữa form và repo, modal giữ input khi save fail
  - Planner grid/header responsive ổn định ở 375/768/1280
affects: [ChangeRequestModal, TargetSystemsSelector, ChangeRequestsView, CRExplorer, planner-surface.css]
tech-stack:
  added: []
  patterns: [pure helper buildTargetTreeData, async Form validator gọi repo rule]
key-files:
  created:
    - src/components/changeRequests/__tests__/crTargetValidation.test.tsx
  modified:
    - src/db/repositories/changeRequestRepo.ts
    - src/components/changeRequests/TargetSystemsSelector.tsx
    - src/components/changeRequests/ChangeRequestModal.tsx
    - src/views/ChangeRequestsView.tsx
    - src/workbench/toolwindows/CRExplorer.tsx
    - src/components/planner/planner-surface.css
    - src/components/planner/__tests__/plannerDarkSurface.test.ts
decisions:
  - D-25 giữ nguyên: repo vẫn reject LOGICAL_GROUP bằng 'Chỉ được gắn subsystem vào CR'
  - Form validator gọi assertTargetsAreSubsystems từ repo, không copy rule
  - Parent và node tổng hợp __orphaned__ có checkable:false/selectable:false
  - onSave handler của view/explorer rethrow để modal hiện err.message và ở lại
  - Planner chỉ đổi CSS tại owner, không đổi JSX hay token màu
metrics:
  duration: ~5 phút
  completed: 2026-11-28
---

# Quick 261128-s0b: Fix 2 audit findings — CR target validation & Planner responsive

Sửa 2 finding audit tại owner: CR modal từng cho check node LOGICAL_GROUP rồi repo từ chối, view nuốt lỗi và đóng modal làm mất input; planner grid cắt card ngày cuối và ép cắt text header ở dải hẹp.

## Việc đã làm

### Task 1 — Đồng bộ D-25 form↔repo, giữ input khi lưu thất bại (`aa9f05a2`, `68d06d82`)
- Export `assertTargetsAreSubsystems` trong `changeRequestRepo.ts`; logic và thông điệp giữ nguyên.
- Tách `buildTargetTreeData(allSystems, preselectedIds, typeLookup)` thành pure helper exported; parent LOGICAL_GROUP và `__orphaned__` có `checkable: false` + `selectable: false`; subsystem giữ `selectable: true`.
- FormItem `targets` thêm async validator gọi thẳng hàm repo, reject bằng `err.message`.
- Bỏ `try/catch` nuốt lỗi trong `ChangeRequestsView.handleSaveCR` và `CRExplorer.onSave`; success message giữ nguyên; lỗi lan tới `ChangeRequestModal.handleOk` → `message.error(err.message)`, modal không đóng.
- Test mới `crTargetValidation.test.tsx`: repo reject parent/accept subsystem, tree metadata, modal giữ input + hiện đúng lỗi khi `onSave` reject.

### Task 2 — Planner responsive tại CSS owner (`fff15f7f`)
- `.tm-planner-grid`: `min-width: 0`, `width: 100%`, giữ `repeat(7, minmax(230px, 1fr))`, `overflow-x: auto`, `min-height: 520px`.
- `.tm-planner-grid--mobile`: `min-height: 0`; day `min-width: 0; height: auto`; body `min-height: 0`; empty `padding: 12px 8px`.
- Header: `[aria-label^="Sửa công suất"]` và `.tm-planner-day-header__balance` có `white-space: normal; overflow-wrap: anywhere`.
- `plannerDarkSurface.test.ts` bổ sung 3 contract test cho layout; giữ nguyên test dark-surface cũ.

## Verification
- `npx vitest run src/components/changeRequests/__tests__/crTargetValidation.test.tsx src/components/planner/__tests__/plannerDarkSurface.test.ts --bail=1` — 2 files, 17 tests pass.
- `npx tsc --noEmit` — clean (sau fix `parentId` trong fixture test, commit `68d06d82`).
- `npm run lint -- --no-cache` — clean. `npx eslint <7 changed files>` — clean.
- Không chạy full Vitest suite (rule dự án: >1 giờ).

## Deviations from Plan
### Auto-fixed Issues
**1. [Rule 1 - Bug] Test fixture thiếu `parentId` bắt buộc**
- Found during: verification sau Task 2
- Issue: `createSystem` require `parentId`; 3 call trong test mới gây TS2741 dù vitest vẫn xanh
- Fix: thêm `parentId: null` vào cả 3 fixture
- Files: `src/components/changeRequests/__tests__/crTargetValidation.test.tsx`
- Commit: `68d06d82`

**2. [Rule 3 - Blocking] Tạo thư mục `__tests__` cho CR components**
- Plan ghi file test tại `src/components/changeRequests/__tests__/` nhưng thư mục chưa tồn tại; `Write` tạo cả file lẫn thư mục, không đổi phạm vi.

Không có thay đổi kiến trúc, không auth gate, không dependency mới.

## Threat surface
Không có surface mới ngoài threat model. Cả 5 mitigation T-s0b-01..04 đã áp dụng; T-s0b-SC giữ nguyên (không cài package).

## Stubs
Không có stub/hardcoded placeholder mới.

## Caveats
- Chưa verify Chrome 1280/768/375 light+dark; theo plan, orchestrator đảm nhận bước UAT browser.
- `aria-label^="Sửa công suất"` selector trong CSS bám vào markup `DayColumnHeader.tsx` hiện tại; nếu đổi aria-label sau này thì cần cập nhật CSS contract test.
- Các file modified/untracked của worker khác (AI/docmedia/backupSchemas/STATE.md/screenshots) không bị đụng vào; 3 commit chỉ chứa đúng 8 file trong `files_modified`.

## Self-Check
- Commit `aa9f05a2`, `fff15f7f`, `68d06d82` tồn tại trên `pre-v1.6-baseline`.
- `git diff HEAD~3 HEAD` chỉ liệt kê 8 file in-scope.
- `tsc`, lint, 17 scoped tests đều pass.
