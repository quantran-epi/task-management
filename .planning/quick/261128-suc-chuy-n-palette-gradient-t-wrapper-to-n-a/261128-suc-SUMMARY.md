# Quick 261128-suc — Gradient palette chuyển từ wrapper sang TitleBar/Stripe

**Trạng thái:** Task 1 hoàn tất (TDD RED→GREEN). Task 2 đang chờ người verify Chrome — KHÔNG tự đánh dấu approved.

## Thay đổi

- `src/styles/workbench-tokens.css`: xoá `--app-gradient` và rule nền `.taskmate-workbench-theme`; thêm `--chrome-gradient` trong `:root` (`linear-gradient(135deg, color-mix(in srgb, var(--accent) 7%, transparent), transparent 60%), var(--bg-frame)`) và 1 rule `.workbench-titlebar, .workbench-stripe { background: var(--chrome-gradient); }`. `.workbench-root` overflow và `.workbench-islands-frame` gradient giữ nguyên.
- `src/workbench/TitleBar.tsx`: `<header className="workbench-titlebar">`, bỏ `background: 'transparent'` khỏi `dragStyle`.
- `src/workbench/toolwindows/Stripe.tsx`: `<aside className="workbench-stripe">`, bỏ `background: 'transparent'` khỏi inline style.
- `src/components/ui/__tests__/tokens.test.ts`: thay gate cũ bằng gate cấm `--app-gradient`/wrapper background, bắt `--chrome-gradient` suy từ `var(--accent)` + `var(--bg-frame)`, bắt 2 class tiêu thụ biến, bắt 2 component có class và không inline background. Gate zero-hex, metrics/status giữ nguyên.

## Kiểm tra đã chạy

- RED: scoped vitest đỏ đúng tại `expect(code).not.toMatch(/--app-gradient\s*:/)` (commit `9ba64203`).
- GREEN: `npx vitest run src/components/ui/__tests__/tokens.test.ts src/components/ui/__tests__/uiTokens.test.ts src/workbench/search/find/__tests__/visualTokens.test.tsx --bail=1` — 18 tests passed trong 2 file target; `visualTokens.test.tsx` vẫn lỗi import-cycle `Cannot destructure property 'controlHeight' of 'sharedTokens' as it is undefined` với 0 test collected. Lỗi này tái hiện nguyên vẹn tại HEAD baseline (archive sạch + node_modules) → lỗi có sẵn, ngoài phạm vi 4 file, không sửa.
- `npx tsc --noEmit`: sạch.
- `npx eslint src/workbench/TitleBar.tsx src/workbench/toolwindows/Stripe.tsx src/components/ui/__tests__/tokens.test.ts`: sạch.
- `git diff` self-review: đúng 3 hunk nguồn (test đã commit riêng); không hex/status/metric/overflow mới.

## Commits

- `9ba64203` — `test(261128-suc): add failing gate for chrome-only palette gradient`
- `00e30509` — `fix(261128-suc): move palette gradient from app wrapper to TitleBar and Stripes`

## Chờ verify (Task 2)

Người verify chạy `npm run dev`, Chrome thật: 4 palette × 2 mode tại TitleBar/3 Stripe, computed style wrapper `backgroundImage: none`, titlebar/stripe chứa `linear-gradient` đổi theo palette, page dài không overflow lạ; chụp ít nhất 1 ảnh light + 1 dark; đóng browser. Xem chi tiết trong PLAN.md Task 2. Resume signal: `approved`.

## Deviations

- `visualTokens.test.tsx` trong lệnh verify của plan có lỗi import-cycle có sẵn tại HEAD (xác nhận bằng baseline archive), không phải do diff này. Không sửa theo scope boundary.
- TDD tách 2 commit `test(...)` RED + `fix(...)` GREEN; message GREEN đúng như constraint orchestrator yêu cầu.
- Chưa tự chạy Chrome UAT do task 2 là checkpoint của con người.
