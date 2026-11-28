---
phase: 261128-om1
plan: 01
status: complete
subsystem: ui
tags: [theme, palette, tokens, antd, css-variables, tauri, wcag, react]

requires:
  - phase: 49-design-system-foundation
    provides: "locked light/dark hex tokens and 49-UI-SPEC contrast contract"
provides:
  - "PaletteId enum and 4 palettes derived from locked accent by hue rotation with luminance matching"
  - "Parallel palette broadcast channel: storage, local event, 4 Tauri popouts, strict payload validation"
  - "Shared palette subscription in useThemeMode and live palette application in AntdThemeAdapter/TitleBar"
affects: [design-system, workbench-theme, popouts]

tech-stack:
  added: []
  patterns:
    - "classic palette returns locked token objects by identity; variants override only accent family"
    - "One shared IPC listener per channel for all mounted consumers"

key-files:
  created:
    - .planning/quick/261128-om1-dynamic-color-palette-theme-switch/261128-om1-SUMMARY.md
  modified:
    - src/styles/tokens.ts
    - src/workbench/themeBroadcast.ts
    - src/hooks/useThemeMode.ts
    - src/workbench/AntdThemeAdapter.tsx
    - src/workbench/TitleBar.tsx
    - src/components/ui/__tests__/tokens.test.ts
    - src/hooks/__tests__/themeBroadcast.test.ts
    - src/workbench/__tests__/AntdThemeAdapter.test.tsx

key-decisions:
  - "Palette variants are hue rotations of the locked hex with binary-searched luminance matching; no new hex is invented and status/metrics/info tokens stay untouched"
  - "Palette transport is a separate channel from theme mode so existing mode payloads and precedence remain byte-identical"
  - "Tauri mocks in tests key handlers by event name because mode and palette now register two distinct listeners"

patterns-established:
  - "getPaletteTokens(mode, palette) is the single source for both ConfigProvider and CSS variables"
  - "Every cross-window payload passes strict enum-shape validation before reaching React state or DOM"

requirements-completed: []

duration: ~10min
completed: 2026-11-28
---

# Quick Task 261128-om1: Dynamic Color Palette Theme Switch Summary

**Bốn bảng màu suy từ accent khoá bằng quay hue + khớp luminance, đổi realtime ở TitleBar, đồng bộ wrapper/root/AntD/4 popout mà không đổi một hex gốc nào.**

## Performance

- **Duration:** ~10 min
- **Started:** 2026-11-28T10:48:48Z
- **Completed:** 2026-11-28T10:58:57Z
- **Tasks:** 3/3 (Task 3 human checkpoint executed autonomously per coordinator pre-authorization)
- **Files modified:** 8 source/test files + quick-task artifacts

## Accomplishments

- `tokens.ts`: `PaletteId`, `PALETTE_IDS`, `PALETTE_META`, `isValidPaletteId`, `getPaletteTokens`, `getAntdTheme(mode, palette)`, `applyCssVariables(mode, target, palette)`. `classic` trả object gốc theo identity — mọi gate parity 49-UI-SPEC vẫn xanh.
- `themeBroadcast.ts`: kênh palette song song (`taskmate:theme-palette`, `taskmate:theme-palette-local`, `taskmate_palette`) với `isValidPalettePayload`, `broadcastThemePalette`, `subscribeToThemePalette`, emitTo đúng 4 popout.
- `useThemeMode`: giữ nguyên `{mode,setMode,toggle}`, thêm `{palette,setPalette}`; 1 shared subscription cho mỗi kênh, bỏ payload giả mạo; storage tampered rơi về classic.
- `AntdThemeAdapter`: `data-palette`, CSS var trên wrapper + document root, AntD token theo palette; `TitleBar`: Dropdown 4 mục tiếng Việt cạnh theme toggle, `data-testid='palette-switch'`, aria-label/tooltip tiếng Việt.

## Task Commits

1. **Task 1: Palette core + kênh broadcast, test contract trước** — `269123de` (feat)
2. **Task 2: Nối hook + adapter + control TitleBar, test adapter** — `98b3ea44` (feat)
3. **Task 3: Chrome thật** — không có commit source; artifacts nằm ở commit docs cuối cùng

## Files Created/Modified

- `src/styles/tokens.ts` — palette derivation, hue/luminance helpers, palette-aware getters
- `src/workbench/themeBroadcast.ts` — palette event channel with strict validation
- `src/hooks/useThemeMode.ts` — palette state + shared subscription
- `src/workbench/AntdThemeAdapter.tsx` — palette applied to DOM/AntD
- `src/workbench/TitleBar.tsx` — Vietnamese palette Dropdown
- `src/components/ui/__tests__/tokens.test.ts` — derivation, luminance, WCAG AA, applyCssVariables gates
- `src/hooks/__tests__/themeBroadcast.test.ts` — payload validation, emitTo 4 labels, tamper rejection
- `src/workbench/__tests__/AntdThemeAdapter.test.tsx` — live palette switch, Tauri delivery, tampered storage fallback
- `.planning/quick/261128-om1-dynamic-color-palette-theme-switch/261128-om1-SUMMARY.md` — this summary
- `.planning/quick/261128-om1-dynamic-color-palette-theme-switch/uat-*.png` — 9 Chrome screenshots (4 palettes × 2 modes + modal)

## Decisions Made

- Không thêm dependency, không đổi `workbench-tokens.css`, `antdTheme.ts`, `tokens.contract.ts`, Settings/schema/DB, bridge scripts hay package.json.
- `getPaletteTokens` trả `as PaletteTokens` để spread hex động qua được literal type của token object khoá; runtime không đổi.
- Mock Tauri trong test lưu handler theo event name; assert shared subscription là 1 listener cho mỗi kênh (2 tổng).

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Init-cycle giữa tokens.ts và tokens.contract.ts khi chạy test đơn lẻ**
- **Found during:** Task 1 GREEN
- **Issue:** `themeBroadcast.test.ts` import tokens → antdTheme → tokens.contract → tokens gây `sharedTokens undefined`
- **Fix:** Thêm import guard `../../components/ui/tokens.contract` đầu file (cùng cơ chế đã có trong `tokens.test.ts`)
- **Files modified:** `src/hooks/__tests__/themeBroadcast.test.ts`, `src/workbench/__tests__/AntdThemeAdapter.test.tsx`
- **Verification:** 3 file test scoped đều xanh
- **Committed in:** `98b3ea44`

**2. [Rule 1 - Bug] Mock Tauri dùng 1 handler chung cho 2 kênh**
- **Found during:** Task 2 GREEN
- **Issue:** Palette listener đăng ký sau làm handler trỏ sang kênh palette, test mode cũ gọi nhầm
- **Fix:** Mock lưu `Map<eventName, handler>`; mọi call site truyền tên event
- **Files modified:** 2 file test ở mục 1
- **Verification:** 36/36 scoped tests xanh
- **Committed in:** `98b3ea44`

**3. [Rule 1 - Bug] Type literal của token khoá chặn hex động**
- **Found during:** Task 2 typecheck
- **Issue:** TS2322 khi gán hex suy ra vào field `as const` của token object
- **Fix:** Cast tường minh `as PaletteTokens` ở return của `getPaletteTokens`
- **Files modified:** `src/styles/tokens.ts`
- **Verification:** `npx tsc --noEmit` sạch
- **Committed in:** `98b3ea44`

**Tổng deviations:** 3 auto-fix (1 Rule 3, 2 Rule 1). Không mở rộng scope.

## Issues Encountered

- Chrome UAT lần đầu fail ở 3 assert của script (không phải app): kỳ vọng accent light cứng trong lúc mode dark, selector `.ant-modal-content` không tồn tại trong AntD 6, và bộ lọc warning AntD chưa khớp format `Warning: [antd: ...]`. Đã sửa script scratchpad; lần cuối 21/21 pass.
- Cảnh báo AntD deprecated (`overlayStyle`, `destroyOnClose`, `popupClassName`) là pre-existing từ `src/components/ui/`, nằm ngoài scope task — không sửa.
- Popout sync không test được trong Chrome (Tauri-only); đã ghi rõ optional, channel được test bằng mock emitTo 4 label ở vitest.

## Verification Results

| Check | Result |
|-------|--------|
| `npx vitest run` 3 file scoped (`--bail=1`) | 36/36 passed |
| `npx tsc --noEmit` | clean |
| `npx eslint` 8 file | clean |
| `git diff` review | chỉ 8 file plan + artifacts; classic byte-identical; mode channel không đổi |
| Chrome thật (21/21) | 4 palette × 2 mode đổi realtime, contrast AA, reload giữ lựa chọn, tampered chặn, portal/modal inherit |

### Chrome UAT chi tiết

- Mọi palette: `data-palette` đúng, `data-theme` theo mode, `--accent` wrapper = root = computed portal, `colorScheme` đúng, `taskmate_palette` lưu enum hợp lệ.
- WCAG AA (ngưỡng 4.5:1, kể cả accent text 9–11px trên `--accent-soft`) — gate test xanh cho 4 palette × 2 mode.
- Review fix: `--accent-soft` đổi sang quay hue có khớp luminance; cặp thấp nhất trước fix là 3.16 (dark forest) nay đạt ≥ 4.5. Classic giữ nguyên byte-for-byte.
- Reload giữ `violet`; `taskmate_palette='neon<script>'` → `classic`, không có chuỗi tampered trong DOM.
- Modal portal lấy `--accent = #ce77ff` trùng wrapper. Không còn tiến trình Chrome sau UAT.
- Ảnh: `uat-{classic,ocean,forest,violet}-{light,dark}.png` và `uat-modal-violet-light.png`.

### Review fix + outer gradient

- `--accent-soft` giờ quay hue **có khớp luminance** (bỏ chế độ giữ S/L cũ). Gate test nâng từ 3:1 lên 4.5:1 cho accent text 9–11px. Thấp nhất đo lại: 4.563 (light ocean), 4.741 (dark ocean) — classic byte-identical.
- Outer layout có `--app-gradient` suy từ `var(--accent)` + `var(--bg-frame)` (8% accent, radial góc trên trái), áp qua `.taskmate-workbench-theme`; đổi realtime cùng palette/mode, không inline style, island surface giữ opaque nên readability không đổi.
- Chrome verify 8 tổ hợp palette × mode: `--accent`, `--accent-soft`, gradient computed trên wrapper đều đổi đúng; screenshots `uat-gradient-{ocean-light,violet-dark}.png`; browser đã đóng.

## User Setup Required

None.

## Next Phase Readiness

Palette switch sẵn sàng dùng; không blocker. Popout live verification cần chạy trong Tauri desktop khi có môi trường phù hợp (đã có automated coverage cho emitTo 4 label).

## Self-Check: PASSED

- SUMMARY file present, both task commits present in git history, 9 Chrome screenshots on disk.

---
*Quick task: 261128-om1*
*Completed: 2026-11-28*
