---
phase: 261129-bi4
plan: 01
type: execute
status: complete
date: 2026-11-29
subsystem: ui
tags: [react, antd, segmented, standalone-chat, theme, accessibility, chrome-cdp]
requires:
  - phase: quick-261129-21a
    provides: "Shell standalone AI Chat / Văn phòng AI, công tắc Segmented, chatWindowDb thật"
provides:
  - "Chrome bar standalone đồng nhất với ChatHeader (34px, --bg-elev, --border)"
  - "Theme toggle + settings gear dùng chung hook/state, reachable khi đang ở Văn phòng AI"
  - "Regression scoped 10/10 cho F-01..F-06, ảnh Chrome before/after 6 tổ hợp"
affects: [standalone AI chat, UI consistency, accessibility review]
tech-stack:
  added: []
  patterns:
    - "Shell-owned chrome controls dùng chung useThemeMode/setSettingsOpen, không broadcast riêng"
    - "Segmented có name cố định để radio group ổn định trong test và DOM"
key-files:
  created:
    - ".planning/quick/261129-bi4-review-v-fix-to-n-b-finding-ai-chat-v-n-/261129-bi4-SUMMARY.md"
    - ".planning/quick/261129-bi4-review-v-fix-to-n-b-finding-ai-chat-v-n-/bi4-*.png (8 ảnh)"
  modified:
    - "src/views/AIPopoutView.tsx"
    - "tests/phase51/AIPopoutView.standalone.test.tsx"
    - ".planning/STATE.md"
key-decisions:
  - "Bar switch dùng CSS vars y hệt ChatHeader: height 34, --bg-elev, --border, boxSizing border-box"
  - "Office panel vẫn unmount chủ ý để tránh portal drawer antd đè lên chat (rationale F-05)"
  - "Theme/gear office chỉ mount khi panel === 'office' trong standalone, dùng chung useThemeMode() và setSettingsOpen"
  - "Giữ test mocks/beforeEach cũ; thêm emitTo mock và lifecycle đóng drawer/unmount trước khi close DB"
patterns-established:
  - "Chrome-equivalent controls: shell bar share chrome token thay vì tự tạo style mới"
  - "Test lifecycle: đóng modal + unmount xong mới close/delete Dexie DB để tránh DatabaseClosedError"
requirements-completed: []
duration: ~19min
completed: 2026-11-29
---

# Quick Task 261129-bi4: Review và fix 6 finding standalone AI chat

**Đồng nhất chrome bar standalone với ChatHeader, đưa theme/settings vào Văn phòng AI, khóa 6 finding bằng scoped test và Chrome before/after.**

## Performance

- **Duration:** ~19 min
- **Started:** 2026-11-29T01:23:59Z
- **Completed:** 2026-11-29T01:42:00Z
- **Tasks:** 3 (RED / GREEN / self-review + UAT)
- **Files modified:** 2 source/test + 1 SUMMARY + 1 STATE + 8 screenshots + UAT scripts

## Bảng finding → fix → evidence

| ID | Finding | Fix tại owner | Evidence |
|----|---------|---------------|----------|
| F-01 | Bar switch cao 38px, border `token.colorBorderSecondary`, nền thừa kế — lệch chat header 34px | `AIPopoutView.tsx`: `height: 34`, `background: var(--bg-elev, #f7f8fa)`, `borderBottom: 1px solid var(--border, #e9eaee)`, `boxSizing: 'border-box'`, padding `0 10px` | Test source-level bar block; Chrome CDP `barHeight === 34`, `barBg === headerBg` ở 6/6 tổ hợp |
| F-02 | Segmented `width:100%, maxWidth:320` thiếu `minWidth:0`, dễ overflow cửa sổ hẹp | Wrapper `flex:1, minWidth:0`; Segmented `width:'min(100%, 320px)', minWidth:0`; root `overflow:hidden` giữ nguyên | Test source-level; Chrome 375/768/1280 `scrollWidth === clientWidth` 6/6 |
| F-03 | Theme/gear chỉ có trong ChatHeader, bị `display:none` khi panel office | 2 IconButton trên bar với testid/aria-label riêng, `useThemeMode()` + `setSettingsOpen` dùng chung; chỉ mount khi `standaloneChat && panel==='office'` (bar đã chỉ render standalone nên code là `panel === 'office'`) | Test render click theme đổi `taskmate_theme`, click gear mở "AI Settings · tất cả"; Chrome CDP toggle đổi `data-theme`, gear mở modal |
| F-04 | Cần chứng minh radiogroup thật, aria-checked đúng, activation keyboard-equivalent | Giữ Antd `Segmented`, thêm `name="chat-standalone-panel"` để radio group ổn định; aria-label giữ nguyên | Test `getByRole('radio', {name})`, `toBeChecked()` trước/sau activation bằng click input radio (tương đương activation bàn phím) |
| F-05 | Chat mount xuyên suốt; office mount lại mỗi lần chuyển | Giữ nguyên chat wrapper `display` (không conditional mount); office mount/unmount chủ ý | Test nháp sống sau chuyển panel; Chrome composer value `"nháp sống bi4"`; roster thật `Lan Văn Phòng` từ `chatWindowDb`; empty state "Chưa có nhân viên AI nào" khi DB trống |
| F-06 | Không tạo policy/gate/listener/geometry mới cho standalone | Không đụng policy, gate, parent listener, geometry; docked popout giữ nguyên | 7 test cũ xanh; source assertions `standaloneChat && (` absent, `? 'unmanaged'` present, `devicePolicy={standaloneChat ? undefined : devicePolicy}` present |

## Rationale F-05

Office panel cố tình unmount khi quay lại chat. Chat wrapper chỉ đổi `display`, nên nháp/thread không mất. Nếu giữ office mount, portal drawer/modal của Antd trong `AiOfficeView` có thể hiện đè lên chat dù panel office đang ẩn. Roster vẫn do `AiOfficeView db={activeDb}` + repo sở hữu; shell không đọc/ghi DB trực tiếp. Empty/error state do `AiOfficeView`/`deleteFailureMessage` sở hữu, đã có test riêng — task này verify no-regression, không sửa owner.

## Verification

Lệnh đã chạy:

- `npx vitest run tests/phase51/AIPopoutView.standalone.test.tsx --bail=1` → **10/10 passed** (RED: 3 fail đúng chỗ; GREEN: 10 xanh, không unhandled rejection).
- `npx tsc --noEmit` → **1 lỗi pre-existing ngoài scope** tại `src/components/ai/__tests__/aiOfficeGameModel.test.ts(98,29): TS2339 Property 'teamId' does not exist on type 'GameAgentActive'` (từ commit song song 261129-bva); scope này không sinh lỗi.
- `npx eslint src/views/AIPopoutView.tsx` → sạch; `npx eslint tests/phase51/AIPopoutView.standalone.test.tsx` → bị ignore bởi ESLint config hiện tại (warning, pre-existing như quick 21a).
- `npm run build:chat` → build OK; `vite preview --config vite.chat.config.ts --port 5199` phục vụ bundle đã rebuild (dev server cũ đã thoát trước khi chạy UAT).
- Chrome 158 headless qua CDP `http://127.0.0.1:9333`, profile `taskmate-aichat-uat-profile`, seed đúng 1 employee + 1 skill trong `TaskMateChatWindowDB`, navigate `#/ai-popout`.
- Mỗi tổ hợp 1280/768/375 × light/dark assert: `scrollWidth === clientWidth`, bar `offsetHeight === 34`, `barBg === headerBg`, office có toggle + gear + roster thật, toggle đổi `data-theme`, gear mở modal, nháp sống sau chuyển panel → **6/6 PASS**.
- Console: 18 lần `Failed to load resource: net::ERR_CONNECTION_REFUSED` từ `http://localhost:20128/v1/models` (NineRouter local endpoint không chạy trong UAT) — không phải JS error do diff này sinh ra; không có `pageerror`.

## Ảnh before/after

- Before (có sẵn): `before-chat-1280-light/dark.png`, `before-office-1280-light/dark.png`, `before-chat-768-light/dark.png`, `before-office-768-light/dark.png`, `before-chat-375-light/dark.png`, `before-office-375-light/dark.png`.
- After (8 ảnh mới): `bi4-chat-1280-light.png`, `bi4-chat-1280-dark.png`, `bi4-office-1280-light.png`, `bi4-office-1280-dark.png`, `bi4-office-768-light.png`, `bi4-office-768-dark.png`, `bi4-office-375-light.png`, `bi4-office-375-dark.png`.
- Script UAT dùng để chụp/assert nằm trong `uat-scripts/` (không phải source app).

## Task Commits

1. **Task 1: RED — khóa finding F-01..F-06 bằng scoped test** — `83159035` (test)
2. **Task 2: GREEN — sửa shell bar và dùng chung theme/settings cho mọi panel** — `cbc3c6b6` (feat)
3. **Task 3: Self-review + Chrome UAT + SUMMARY/STATE** — commit docs riêng trong `.planning/quick/261129-bi4-review-v-fix-to-n-b-finding-ai-chat-v-n-/`.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Import path trong plan không tồn tại**
- **Found during:** Task 2
- **Issue:** Plan ghi `../ui` nhưng repo chỉ có `../components/ui`.
- **Fix:** Dùng `../components/ui` và `../components/ui/icon` y hệt `ChatHeader.tsx`.
- **Files modified:** `src/views/AIPopoutView.tsx`
- **Committed in:** `cbc3c6b6`

**2. [Rule 3 - Blocking] Radio group checked sai trong test env**
- **Found during:** Task 2
- **Issue:** Antd Segmented dùng id `test-id` chung cho 2 radio khi `NODE_ENV=test`, nên `getByRole('radio')` không phân biệt checked state.
- **Fix:** Thêm `name="chat-standalone-panel"` trên Segmented — group name ổn định trong DOM thật lẫn test.
- **Files modified:** `src/views/AIPopoutView.tsx`
- **Committed in:** `cbc3c6b6`

**3. [Rule 1 - Bug] DatabaseClosedError sau khi mở settings drawer**
- **Found during:** Task 2
- **Issue:** `AISettingsDrawerBody` có live query trên DB; test đóng DB ngay sau khi render drawer gây unhandled rejection.
- **Fix:** Đóng modal bằng `aria-label="Đóng Cài đặt AI"`, chờ microtask, rồi `view.unmount()` → chờ tick → `db.close()` → `delete`. Giữ nguyên assertion chính (theme đổi, gear mở modal, nháp sống).
- **Files modified:** `tests/phase51/AIPopoutView.standalone.test.tsx`
- **Committed in:** `cbc3c6b6`

**4. [Rule 3 - Blocking] Dev server đã thoát trước khi UAT**
- **Found during:** Task 3
- **Issue:** Port 5199 không còn listener; Chrome page cũ vẫn mở nhưng tải bundle stale.
- **Fix:** `npm run build:chat` rồi `vite preview --config vite.chat.config.ts --port 5199 --strictPort` (không khởi động lại dev server/Chrome theo constraint; dùng bundle build để phục vụ source mới). Không đụng file worker switch-bg.
- **Files modified:** không đổi source; chỉ tiến trình serve.
- **Verification:** Chrome reload lấy `index-hnVSv3gY.js` chứa marker `chat-standalone-office-theme-toggle`, UAT 6/6 PASS.

**Total deviations:** 4 auto-fixed (3 Rule 3, 1 Rule 1). Không scope creep; mọi fix nằm trong Task 2/3 hoặc hạ tầng UAT.

## Issues Encountered

- Chrome CDP click vào hidden radio input bị Playwright từ chối (visible=false) — đổi sang click label Segmented testid, vẫn giữ assertion radio checked trong scoped test.
- Seed employee chạy nhiều lần tạo duplicate row — script UAT clear `aiEmployees`/`aiSkills` trước khi seed đúng 1 employee + 1 skill; ảnh after phản ánh roster thật 1 row.
- Disk gần đầy (119 MiB) trong lúc chạy verify — chỉ xóa log tạm `/tmp/bi4-*` do task này tạo, không đụng file/profile của worker khác.

## User Setup Required

None.

## Next Phase Readiness

Standalone AI chat shell đã nhất quán 6 trục review; sẵn sàng cho verification tổng hợp. Lỗi tsc pre-existing từ quick 261129-bva thuộc worker khác, không thuộc scope này.

---
*Phase: 261129-bi4*
*Completed: 2026-11-29*
