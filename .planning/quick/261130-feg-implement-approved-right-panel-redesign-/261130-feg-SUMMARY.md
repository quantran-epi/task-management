---
quick_id: 261130-feg
title: Implement approved right-panel redesign
status: complete
date: 2026-11-30
---

# 261130-feg — Right-panel redesign

## Outcome

Aside Văn phòng AI theo sketch 023: header `Việc` + chip đếm, đúng một nút `Giao cho Leader`, danh sách compact 56px với avatar/tag trạng thái tiếng Việt, và detail mở ngay trong cùng aside với 4 block: `Đang chạy`, `Kết quả`, `Tất cả việc`, `Lịch sử hội thoại tạm thời`.

## Files changed

- `src/components/ai/AIOfficeGame.tsx`
- `src/components/ai/aiOfficeGame.css`
- `src/components/ai/__tests__/aiOfficeGameRightPanel.test.ts`
- `src/components/ai/__tests__/aiOfficeGameFlowV3.test.ts`
- `src/components/ai/__tests__/aiOfficeGameAssignment.test.ts`

## Review fixes folded in

- Bỏ setState trong render khi `detailAgentId` rơi khỏi roster: derive `detailAgent`, render fallback/list, dọn state trong `useEffect`.
- `aria-describedby="delegate-guard"` nằm trên disabled button, không còn trên span wrapper.
- Escape ưu tiên palette, rồi NeedInput field trong chat, rồi chat, rồi detail; focus row được khôi phục qua `pendingRowFocusRef` sau commit (fix stale DOM).
- Nhãn lịch sử đổi thành `Lịch sử hội thoại tạm thời` để phản ánh đúng dữ liệu mô phỏng local; tag tiếng Việt `Cần input` / `Đang chạy` / `Rảnh`.
- Xoá state/JSX onboard không còn reachable, xoá CSS chết banner/phase/mission/count/flow-hud/flow-chip/onboard.
- `openAssignmentConfirm(targetId, draftId?)` nhận draftId rõ ràng để onDrop không đọc stale state.
- Idle count clamp `Math.max(0, ...)`.

## Design decision — secondary surfaces

- Stage chỉ giữ canvas + camera; bỏ flow-hud, 2 chip `Cần phản hồi`, help popover, nút ⌘K. Không còn hai chip trùng nhãn; approval/plan và NeedInput không chiếm stage.
- Approval/plan và NeedInput reply chuyển vào hộp hội thoại (modal) — nơi đã có approval, composer và clear — vẫn giữ `resolveApproval`, `resolvePlan`, `replyNeedInput`, `needInputSendingRef`, `needInputReply`.
- Assignment composer/draft/target chuyển vào `<details className="ai-office-game__chat-utils">` trong hộp hội thoại; detail giữ đúng 4 block theo mockup, không còn form giao việc.
- Clear transcript chỉ còn nút Clear 2 bước trong hộp hội thoại; palette vẫn mở bằng ⌘K. Menu ⋯ và confirm state portal của AntD bị bỏ, hết lỗi confirmClear kẹt.
- `?` help chuyển thành summary `Hướng dẫn · Giao việc · ⌘K` trong hộp hội thoại.
- Vẫn chạm A+ v2: không sửa file/plan của quick task đó.

## Verification

- `npx tsc --noEmit -p tsconfig.json` — clean.
- `npx vitest run src/components/ai/__tests__/aiOfficeGameRightPanel.test.ts src/components/ai/__tests__/aiOfficeGameFlowV3.test.ts src/components/ai/__tests__/aiOfficeGameAssignment.test.ts src/components/ai/__tests__/aiOfficeGameUx.test.ts src/components/ai/__tests__/aiOfficeGameNeedInput.test.ts src/components/ai/__tests__/aiOfficeGameChat.test.ts src/components/ai/__tests__/aiOfficeGameFinish.test.ts --bail=1` — 7 files, 45 tests passed.
- `npx eslint src/components/ai/AIOfficeGame.tsx src/components/ai/__tests__/aiOfficeGameRightPanel.test.ts src/components/ai/__tests__/aiOfficeGameFlowV3.test.ts src/components/ai/__tests__/aiOfficeGameAssignment.test.ts` — clean.
- `npm run lint -- --quiet` — vẫn có 1 lỗi pre-existing ngoài scope: `src/components/palette/__tests__/CommandPaletteModal.test.tsx` import trực tiếp `antd`. Không sửa.
- Real app Chrome qua Vite `http://localhost:5187/task-management/`, seed 1 lead + 2 employees, chụp 1280/768/375 × light/dark. Kết quả: right aside 321px desktop, 1 nút Giao, 3 rows, detail 4 block, focus heading khi mở, Escape trả focus row, `flow-hud`/stage chips = 0, canvas = 1, overflow ngang = 0, pageerror = [] ở mọi context. Evidence PNG: `feg-023-{1280,768,375}-{light,dark}-{list,detail}.png`.

## Known limitations

- Approval/plan chưa tái hiện runtime trong UAT (không có coordinator pending trong phiên local); chỉ có source-contract test cho handlers.
- Ở 768/375 workbench center pane ép chiều ngang nên aside đo 493px/178px thay vì 320px/full-width của mockup độc lập; không có overflow ngang, ưu tiên component behavior over container width.
- `Lịch sử hội thoại tạm thời` là local simulation, không phải transcript daemon.
