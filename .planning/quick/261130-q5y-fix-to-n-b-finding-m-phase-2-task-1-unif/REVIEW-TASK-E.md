# REVIEW — Task E (app-exit abortAll + refusal copy dùng chung)

Ngày: 2026-11-30 · Commit `ac40083a` (5 file, +96/−14) · Reviewer: code-reviewer (không sửa code)
Đối chiếu: DESIGN §E1/E2/E3, §9 DoD.

Verify đã chạy tại commit:
- `vitest run tests/ai/approvalConflict.test.ts tests/ai/chatTurnTeardown.test.tsx` → **5/5 pass** (3 approvalConflict + 2 teardown).
- Scoped eslint 5 file E → sạch.
- `tsc --noEmit` → chỉ lỗi `src/components/ui/form.tsx` (foreign WIP, không thuộc E).
- `TeamWorkspaceApprovalConflict.test.tsx` + `ActiveAiTurnIndicator.test.tsx` **không chạy được** vì `form.tsx` (không phải regression wave); đã đọc code thay thế.

## Kết luận

**0 BLOCKER / 0 HIGH / 1 MEDIUM / 3 LOW.** Thứ tự teardown đúng, helper dùng chung đúng (không nới lỏng "chỉ đọc structured payload"), re-export giữ import cũ. MEDIUM là hệ quả của §E1: chưa ai đăng ký team-run turn với registry nên "Dừng tất cả" vẫn không đi qua registry cho team → nếu chỉ dựa registry thì bỏ sót.

---

## MEDIUM

### E-M1 — "Dừng tất cả" chưa abort **team runs đang chạy** (chỉ `aiTurnManager.abortAll()`)

`src/components/ai/ActiveAiTurnIndicator.tsx:295-302`

```ts
abortAllChatTurns('user-stop');   // registry: drawer tabs + game + useChatTurn
aiTurnManager.abortAll();         // team runs + drawer tabs
```

Suy luận thiết kế §E1: "game chat không đăng ký với aiTurnManager, nên phải qua registry". Nhưng chiều ngược lại **cũng đúng**: team run (`teamRunCoordinator.registerTeamTurn`, `:2437` + `registerAgentTurn` `:2448`) chỉ có mặt trong `aiTurnManager` — nó dùng `createChatTurnRuntime` **riêng** (`teamRunRegistry.ts:38`, ngoài wave §0) và **không** đăng ký conversation với registry. Vậy:

- `abortAllChatTurns` **không** chạm team.
- `aiTurnManager.abortAll()` abort turn được `registerTurn` khai báo.

Hệ quả hiện tại: team **vẫn** bị abort qua `aiTurnManager`, nên hành vi đúng — nhưng chỉ nhờ manager. Nếu sau này `aiTurnManager` bị gỡ/bỏ nhánh team (đạt mục tiêu "một owner") thì team bị bỏ sót im lặng. Đồng thời **indicator single-capsule** (một turn) với turn là team có nhánh riêng `Popconfirm` → `aiTurnManager.abortTurn(turn.id)` (không đi registry) — đúng vì team không có trong registry; nhưng comment `:298` nói "must go through it first" dễ khiến người sau tưởng đã phủ team.

**Cách sửa (1 trong 2):**
1. Ghi rõ trong comment + docs §E1 rằng team run được phủ bởi `aiTurnManager` **cho tới** khi team đăng ký conversation vào registry (việc của Task 2/nằm ngoài wave) — không nới code.
2. Hoặc `abortAllChatTurns` không cần làm gì thêm, nhưng đổi tên/thêm assert trong test: spy cả hai, tài liệu hoá "team ⇒ manager, chat ⇒ registry".

Đề nghị (1) vì team registry ngoài scope wave. Không phải bug hiện tại; là invariant dễ vỡ.

---

## LOW

### E-L1 — Teardown không abort khi `disposeAllRuns` promise treo; `abortAllChatTurns` chạy trước — đúng — nhưng không chờ drain
`src/hooks/useTeamRunTeardown.ts:23-28` — `abortAllChatTurns('app-exit')` là sync fire-and-forget rồi `disposeAllRuns` có catch. Registry abort là sync; `drainAllPersistence` **không** được await ⇒ assistant row đang ghi có thể mất khi `pagehide`. DESIGN §8 đã ghi "best-effort như app-exit hiện tại, pagehide không await" ⇒ đúng chủ đích. Ghi nhận, không finding mới.

### E-L2 — `APPROVAL_CONFLICT_COPY` giờ là `export { APPROVAL_CONFLICT_COPY }` (re-export) — đúng, nhưng import type ở test cũ
`src/components/ai/office/TeamWorkspace.tsx:107` — `export { APPROVAL_CONFLICT_COPY };` re-export từ `runtime/approvalConflict` (import ở `:43`). `TeamWorkspaceApprovalConflict.test.tsx:70` import từ TeamWorkspace ⇒ vẫn chạy (không chạy được do form.tsx, không phải lỗi này). Đúng yêu cầu §E2.

### E-L3 — Game `conflictNotice` chỉ set, không clear khi dispatch lỗi khác
`AIOfficeGame.tsx:1003` set `true` khi `isApprovalAlreadyPending(event.result)`; clear khi `viewState.phase === 'preparing'` (`:949-951`). Nếu lượt bị Stop **trước** khi phase từng `'preparing'` (Stop ngay), banner cũ có thể còn — hẹp; chấp nhận (đã có trong set of low).

---

## Đã kiểm và ĐẠT

1. **Thứ tự teardown**: `abortAllChatTurns('app-exit')` **trước** `disposeAllRuns('app-exit')` (`useTeamRunTeardown.ts:23-28`); teardown gắn `pagehide` + Tauri `onCloseRequested`; unmount gỡ cả hai (test "unmount removes the pagehide listener"). Chỉ app exit (pagehide / close), **không** đóng drawer — không path nào từ `closeChatModal` (game) hay unmount drawer gọi teardown.
2. **"Dừng tất cả"**: `abortAllChatTurns('user-stop')` + `aiTurnManager.abortAll()` — không bỏ sót store **hiện có** (team qua manager); không abort team ngoài ý (nút này nghĩa là dừng hết, đúng). Xem E-M1 cho invariant.
3. **approvalConflict**: `isApprovalAlreadyPending` chỉ chấp nhận `string` JSON có `cancelled === true` **và** `code === APPROVAL_ALREADY_PENDING_CODE`; non-JSON/empty/non-string/object → `false` (test "never trusts non-JSON…" + test "detects only …" đủ 6 phủ định). TeamWorkspace `hasApprovalConflict` dùng helper (thay parse inline cũ — không nới lỏng). Game dùng trong `onToolEvent` (`AIOfficeGame.tsx:1001-1005`) ⇒ nhận tool result `cancellationResult` do engine phát `JSON.stringify({cancelled:true, code:'APPROVAL_ALREADY_PENDING', …})` (`chatTurnRuntime.ts:549-556, 594-600`) ⇒ parse đúng; non-JSON không throw.
4. **Re-export**: `TeamWorkspace` re-export giữ import cũ (`ApprovalConflict.test.tsx:70` không đổi); test `keeps one copy for both…` assert source chứa `export { APPROVAL_CONFLICT_COPY }` và **không** còn literal copy (chống trôi copy). Game dùng `APPROVAL_CONFLICT_COPY` trong Alert.
5. **Test thật**: `approvalConflict` 3/3 khẳng định cả 6 false-positive + object input; `chatTurnTeardown` 2/2 spy `abortAllChatTurns('app-exit')` + `disposeAllRuns('app-exit')` đúng thứ tự gắn vào pagehide, và unmount gỡ listener (assert `not.toHaveBeenCalled`).
