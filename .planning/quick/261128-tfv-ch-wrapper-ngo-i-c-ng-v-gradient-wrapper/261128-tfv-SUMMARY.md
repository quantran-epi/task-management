# Quick 261128-tfv Summary: Chỉ wrapper ngoài cùng vẽ gradient, wrapper lồng transparent

## One-liner

Rule descendant `.taskmate-workbench-theme .taskmate-workbench-theme { background: transparent; }` triệt tiêu gradient chồng trên các wrapper theme lồng (`AppIntelliJ` → `WorkbenchLayout` → `EditorArea`), giữ nguyên gradient palette-driven trên wrapper gốc.

## Execution

### Task 1 — Gate RED → CSS GREEN (hoàn thành)

- RED: thêm `nestedBlock` assertions vào test `detects palette drift in the adapter and duplicate palette literals in CSS` (`src/components/ui/__tests__/tokens.test.ts:95-98`). Chạy scoped test thấy FAIL đúng chỗ `expect(nestedBlock).toMatch(/background:\s*transparent/)` (nhận `''`).
- GREEN: thêm comment 2 dòng + rule một dòng ngay SAU khối `.taskmate-workbench-theme` gốc (`src/styles/workbench-tokens.css:24-26`). Khối gốc giữ nguyên `var(--app-gradient)`, `local`, `100% 100%`, `min-height: 100%`.
- Scoped test: `npx vitest run src/components/ui/__tests__/tokens.test.ts --bail=1` → 15/15 pass. Mọi assertion zero-hex / palette parity / contrast / frame-titlebar-stripe / dragStyle / asideStyle giữ nguyên.
- `grep -Fq '.taskmate-workbench-theme .taskmate-workbench-theme { background: transparent; }'` → pass.

### Task 2 — Harness Chrome computed gradient count (hoàn thành code; chờ orchestrator UAT)

- Tạo mới `.planning/quick/261128-tfv-ch-wrapper-ngo-i-c-ng-v-gradient-wrapper/uat-gradient-count-261128-tfv.cjs`.
- `require` Playwright từ `node_modules` tuyệt đối của repo, `chromium.launch` Chrome hệ thống headless, viewport 1440×900, `goto http://localhost:5173/` networkidle, `waitForSelector('.taskmate-workbench-theme')`, thu `pageerror` vào `errors`.
- Giữ cơ chế đổi mode/palette của t09 (nút `Chuyển đổi giao diện sáng/tối`, `Đổi bảng màu giao diện`, 4 menuitem `Mặc định`/`Biển`/`Rừng`/`Tím`, delay 120ms).
- `read(mode, palette)` trả `{ wantMode, wantPalette, wrapperCount, gradientCount, outerGradient, accent, perWrapper[] }` — đếm `getComputedStyle(el).backgroundImage.includes('gradient')` trên MỌI wrapper.
- Assert mỗi tổ hợp: `gradientCount === 1`, `outerGradient === true`, `wrapperCount >= 2`, `accent !== ''`. Screenshot `tfv-light.png` / `tfv-dark.png` sau mỗi vòng 4 palette. `console.log(JSON.stringify({ results, errors }, null, 2))`; `errors.length > 0` → `process.exit(1)`.
- `node --check` → exit 0. Không chạy harness; orchestrator chạy Chrome thật + đối chiếu JSON/screenshot.

## Files

| File | Thay đổi |
|------|----------|
| `src/styles/workbench-tokens.css` | +3: comment + rule descendant nested transparent |
| `src/components/ui/__tests__/tokens.test.ts` | +5: gate `nestedBlock` (transparent, không `var(--app-gradient)`) |
| `.planning/quick/261128-tfv-ch-wrapper-ngo-i-c-ng-v-gradient-wrapper/uat-gradient-count-261128-tfv.cjs` | mới: harness Chrome 4 palette × 2 mode |

## Verification

- `npx vitest run src/components/ui/__tests__/tokens.test.ts --bail=1` → 15/15 pass (RED→GREEN xác nhận).
- `node --check uat-gradient-count-261128-tfv.cjs` → exit 0.
- `grep -Fq` rule CSS → pass.
- Self-review `git diff` 1 lần: chỉ 2 file source plan-owned. `src/utils/documentImageResolver.ts` modified sẵn từ snapshot — out of scope, không đụng. Harness là file mới chưa tracked.
- Không chạy full vitest suite; không chạy Chrome; không commit (theo constraints).

## Deviations

None — plan executed exactly as written. Không có Rule 1-4, không có auth gate.

## Known Stubs

None.

## Threat Flags

None — threat register T-tfv-01/T-tfv-02 được giữ nguyên: rule gốc không đổi, nested chỉ `transparent`, harness đếm computed style thay vì tin class/style attribute.

## Chờ orchestrator

Chạy `npm run dev -- --port 5173`, rồi `node .planning/quick/261128-tfv-ch-wrapper-ngo-i-c-ng-v-gradient-wrapper/uat-gradient-count-261128-tfv.cjs`; mong 8/8 tổ hợp `gradientCount === 1`, `outerGradient === true`, `wrapperCount >= 2`, `errors` rỗng, có 2 screenshot. Sau đó commit toàn bộ changeset.
