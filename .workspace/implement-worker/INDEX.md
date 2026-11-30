# implement-worker — INDEX

Cập nhật: 2026-11-30 · Branch `pre-v1.6-baseline` · Coordinator: `task-management-67`

## Mục tiêu hiện tại

Implement 5 task A→E theo `DESIGN.md` Rev 8 (fix 8 finding Phase 2 Task 1).

## Trạng thái

| Task | Trạng thái | Commit |
|---|---|---|
| A — registry hardening | ✅ xong, verify sạch | `e812ded7` |
| B — `useChatTurn` qua registry | ⏳ đang làm | — |
| C — drawer approval/queue/badge | ⏳ chưa | — |
| D — game modal registry | ⏳ chưa | — |
| E — app-exit abortAll + shared refusal copy | ⏳ chưa | — |

## Findings còn mở

- `tests/ai/AIChatDrawerRetry.test.tsx:176` pre-existing fail ở HEAD — ngoài scope wave, ghi nhận.

## Mục lục file chi tiết

| File | Nội dung | Cập nhật |
|---|---|---|
| `task-a-registry.md` | Registry một-nguồn, acquire/adopt, fail-fast deps + 26 test | 2026-11-30 |
| `task-b-usechatturn.md` | `useChatTurn` dùng registry, unmount releaseView | — |
| `task-c-drawer.md` | Drawer approval owner, queue submit, badge runtime | — |
| `task-d-game.md` | Game chat qua registry, holder module-scoped, Stop | — |
| `task-e-teardown.md` | app-exit abortAll + shared APPROVAL_ALREADY_PENDING | — |

## Bước tiếp theo

Task B: `useChatTurn` từ registry; unmount chỉ `releaseView`; `start` route `submit` + `clientTurnId`; deps deref `depsRef.current`.
