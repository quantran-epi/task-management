# Task E — app-exit + refusal copy (`ac40083a`)

Bản đầy đủ: `.planning/quick/261130-q5y-fix-to-n-b-finding-m-phase-2-task-1-unif/REVIEW-TASK-E.md`

## Kết luận

0 BLOCKER / 0 HIGH / 1 MEDIUM / 3 LOW. Teardown thứ tự đúng, helper share đúng.

## MEDIUM

- **E-M1** `src/components/ai/ActiveAiTurnIndicator.tsx:295-302` — "Dừng tất cả" = `abortAllChatTurns('user-stop')` + `aiTurnManager.abortAll()`. Team run (`teamRunCoordinator.registerTeamTurn/registerAgentTurn`) chỉ có trong `aiTurnManager`, **không** đăng ký conversation với registry ⇒ registry bỏ sót team; team hiện đúng chỉ nhờ manager. Comment "must go through it first" dễ hiểu nhầm đã phủ team. Fix: ghi rõ invariant (hoặc test tài liệu hoá "team ⇒ manager, chat ⇒ registry"); team đăng ký registry ngoài wave.

## LOW

- E-L1 `useTeamRunTeardown.ts:23-28` — pagehide không await `drainAllPersistence` (chấp nhận §8).
- E-L2 `TeamWorkspace.tsx:107` — `export { APPROVAL_CONFLICT_COPY }` re-export đúng, giữ import test cũ.
- E-L3 `AIOfficeGame.tsx:1003` — `conflictNotice` chỉ clear khi `phase==='preparing'`; Stop rất sớm có thể để banner còn.

## Đạt

`abortAllChatTurns('app-exit')` **trước** `disposeAllRuns`; pagehide + Tauri close; unmount gỡ listener (test); không đóng drawer. `isApprovalAlreadyPending` chỉ structured `cancelled:true`+fixed code, non-JSON/empty/object → false; TeamWorkspace dùng helper (không nới lỏng); game dùng trong `onToolEvent`. Test 3/3 + 2/2 assert thật.

Verify: 5/5 pass, eslint sạch. `ActiveAiTurnIndicator`/`TeamWorkspaceApprovalConflict` test không chạy được do `form.tsx` foreign WIP (không phải wave).

## Round 2 (`e7213ef3`)

- **E-M1 ĐÓNG (hướng invariant)**: handler `ActiveAiTurnIndicator.tsx:292-310` có comment đúng + đủ — nêu rõ registry phủ drawer/game/useChatTurn, manager phủ team runs (teamRunRegistry tạo engine riêng), và chỉ thừa khi team vào registry (Task 2, ngoài wave). Không còn dễ hiểu nhầm.
- Thêm: `modal.confirm` (M3), item-level `onClick` (M2), `contextHolder`.
- Còn LOW **R2-L1**: chưa test spy 2 owner sau `onOk` (indicator test hiện bị chặn bởi form.tsx).
