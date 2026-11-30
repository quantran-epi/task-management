# Review round C/D/E + UIUX — chi tiết (commit `e7213ef3`)

## Code review

| Finding | Đóng bằng | Test |
|---|---|---|
| C-H1 approval owner toàn registry | `approvalOwnerKey` chỉ xét key có alias trong `drawerViewIdsRef`, ưu tiên visible tab | `never resolves a card parked by another surface on the shared registry` |
| C-M1 re-render mỗi token | `subscribeUiSignal`/`getUiSignal` (status/phase/running/queuedCount/pendingApproval, không có text), cache riêng | registry `the UI signal ignores streaming text but fires on status/queue changes` |
| C-M2 thiếu test drawer | thêm 2 ca: parked-approval queue + row vẽ 1 lần; streaming thì composer từ chối send (không drop) | `AIChatDrawerIsolation` |
| C-L1 `persistUserMessage:false` | đã có từ vòng trước (request retry) | — |
| C-L2 `confirmationResolver` dead | xoá field khỏi `tabTypes.ts` + 7 chỗ patch/call trong drawer | tsc |
| C-L3 `handleConfirmAction` dùng `activeTabId` | dùng `activeRuntimeTabIdRef.current` | — |
| D-M1 game Stop không cancel tool | `gameRunningToolIds` index theo `onToolEvent.phase`, `onAbort` → `cancelToolCall(id)` | `Stop huỷ tool đang chạy theo call id thật (D-M1)` |
| D-L1 chatError sống qua lượt sau | effect reset khi `viewState.phase === 'preparing'` (cùng chỗ reset conflictNotice) | — |
| E-M1 team run chỉ trong aiTurnManager | ghi invariant 2-owner ngay tại handler; team vào registry là Task 2 (ngoài wave) | — |

## UIUX review

| Finding | Đóng bằng |
|---|---|
| B1 `--warning-bg` không tồn tại (contrast 1.03:1) | `background: color-mix(in srgb, var(--warning) 14%, var(--bg-island))`, text `--fg-strong`, tool name `--fg-strong` + mono, font-size token |
| H1 chip bị ẩn khi park approval | bỏ `!turn.pendingApproval &&`; +test widget |
| H2 game không vẽ status/tool | `chatLiveLabel` từ `viewState.status/toolEvents/queuedCount`, `<p role="status" aria-live="polite">` |
| H3 copy parked+queued | drawer widget (dòng dưới header) + game composer hint |
| M1 `__chat-stop` không style | rule mới: viền + chữ `--danger`, đậm; title nêu hậu quả |
| M2 abort-all không bấm được bằng phím | handler chuyển sang `onClick` của Menu item |
| M3 abort-all không confirm | `modal.confirm` (title/content/okText, okButtonProps danger) + `contextHolder` |
| M4 thiếu aria | `MutationApprovalCard` `role="alert" aria-live="assertive"`; cụm tag + chip queue `role="status" aria-live="polite"` (widget + game) |
| M5 `#c0443f` hardcode, copy conflict khác kiểu | `.ai-office-game__status.blocked` → `var(--danger)`; game conflict dùng `Alert type="warning"` như TeamWorkspace |
| L3 `variant="primary"` lẫn `type="primary"` | thống nhất `type="primary"` trong panel game |
| L1/L2/L4 | L2 nâng lên `--font-size-xs`; L1/L4 ghi nhận (desktop Tauri / Task 2) |

## Ghi chú môi trường

`src/components/ui/form.tsx` vẫn là WIP của session khác (import `./native/classNames` không tồn tại
trên branch). Không đụng. Test cần UI barrel phải stash file này khi chạy; sha1 giữ nguyên
`88b24935188ff465722f87457ced8c79d51769f0` trước/sau.

Trong lúc chạy verify có một `git stash pop` của stash cũ (`autonomous: preserve pre-v1.6 baseline
working changes`) gây conflict ở 5 file UI (`button/input/ui-tokens.css/useThemeMode/controls.test`).
Đã `git reset` + `git checkout HEAD --` các file đó; stash cũ còn nguyên trong `git stash list`.
