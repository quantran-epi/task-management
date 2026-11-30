# implement-worker — INDEX

Cập nhật: 2026-11-30 · Branch `pre-v1.6-baseline` · Coordinator: `task-management-67`

## Mục tiêu hiện tại

Implement 5 task A→E theo `DESIGN.md` Rev 8 (fix 8 finding Phase 2 Task 1).

## Trạng thái

| Task | Trạng thái | Commit |
|---|---|---|
| A — registry hardening | ✅ verify sạch | `e812ded7` (+ fix review `d822a6a5`) |
| B — `useChatTurn` qua registry | ✅ verify sạch | `436e26ab` (+ `d822a6a5`) |
| C — drawer approval/queue/badge | ✅ verify sạch | `6a2e6d8c` |
| D — game modal registry | ✅ verify sạch | `d0519911` |
| E — app-exit abortAll + shared refusal | ✅ verify sạch | `ac40083a` |
| docs | ✅ | `b70d27bf` |

## Kết quả verify (scoped)

- `tests/ai/conversationRuntimeRegistry.test.ts` 25/25
- `tests/ai/tabTurnRegistry.test.ts` + `tests/ai/useChatTurn.test.tsx` 10/10
- `src/components/ai/__tests__/aiOfficeGameChat.test.ts` 10/10
- `tests/ai/AIChatDrawerIsolation.test.tsx` 14/14 · `AIChatDrawerTabs` 5/5 · `AIChatDrawerRetry` pass
- `tests/ai/AiChatWidget.test.tsx` 16/17
- `tests/ai/approvalConflict.test.ts` 3/3 · `tests/ai/chatTurnTeardown.test.tsx` 2/2
- `npx tsc --noEmit`: sạch trừ `src/components/ui/form.tsx` (foreign WIP)
- scoped eslint §7: sạch · `git diff --check`: sạch

## Findings còn mở

- **Môi trường test hỏng do file ngoài scope**: `src/components/ui/form.tsx` (mtime 20:50, WIP của session khác) import `./native/classNames` + `./openidea/Input.module.css` — chỉ có trên `feature/intellij-workbench`. Mọi test kéo chuỗi UI barrel fail resolve import: `AIChatDrawer.test.tsx`, `AIChatDrawerGroundedWiring`, `ActiveAiTurnIndicator`, `TeamWorkspaceApprovalConflict`. Đã chứng minh fail cả khi stash wave về HEAD. KHÔNG sửa (ngoài scope wave).
- `AiChatWidget.test.tsx` "renders exactly one approval control set…" fail cả ở HEAD (expects `toHaveBeenCalledWith(true)` nhưng call là `(true, undefined)`); `AIChatDrawerRetry.test.tsx:176` và `aiOfficeGameFlowV3` source-assert `correlation?.assignmentId` cũng pre-existing.

## Mục lục file chi tiết

| File | Nội dung |
|---|---|
| `task-a-registry.md` | Registry một-nguồn, acquire/adopt, fail-fast deps |
| `task-b-usechatturn.md` | `useChatTurn` registry, unmount releaseView, deps deref |
| `task-c-drawer.md` | Drawer approval owner, queue send, badge runtime |
| `task-d-game.md` | Game chat registry, holder module-scoped, Stop |
| `task-e-teardown.md` | app-exit abortAll + shared APPROVAL_ALREADY_PENDING |

## Bước tiếp theo

Wave A–E xong, chờ reviewer/UAT của coordinator. Trước khi chạy full §7 verify cần giải quyết/xác nhận file `ui/form.tsx` ngoài scope.
