# Task E — app-exit abortAll + shared approval refusal

Commit: `ac40083a` · 2026-11-30

## Đã làm

- `src/hooks/useTeamRunTeardown.ts`: teardown gọi `abortAllChatTurns('app-exit')` trước `disposeAllRuns('app-exit')` (pagehide + Tauri onCloseRequested).
- `src/components/ai/ActiveAiTurnIndicator.tsx`: "Dừng tất cả" → `abortAllChatTurns('user-stop')` rồi `aiTurnManager.abortAll()` (game chat không đăng ký với manager).
- `src/components/ai/runtime/approvalConflict.ts` (mới): `APPROVAL_ALREADY_PENDING_CODE`, `APPROVAL_CONFLICT_COPY`, `isApprovalAlreadyPending(value)` — chỉ nhận string JSON có `cancelled:true` + code.
- `TeamWorkspace.tsx`: `hasApprovalConflict` dùng helper; re-export `APPROVAL_CONFLICT_COPY` (giữ import cũ của test).
- `AIOfficeGame.tsx`: dùng `isApprovalAlreadyPending` + `APPROVAL_CONFLICT_COPY` (alert inline).

## Test

- `tests/ai/approvalConflict.test.ts`: 3 case (nhận đúng shape, từ chối non-JSON/non-string, một copy dùng chung cho TeamWorkspace + game — source-assert).
- `tests/ai/chatTurnTeardown.test.tsx`: pagehide ⇒ `abortAllChatTurns('app-exit')` + `disposeAllRuns('app-exit')`; unmount gỡ listener.
- Indicator menu-entry không test được ở đây vì `ActiveAiTurnIndicator.test.tsx` kéo UI barrel (form.tsx hỏng import, foreign WIP).
