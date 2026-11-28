---
phase: quick
plan: 261128-udz
subsystem: settings-dashboard-analytics
tags: [sketch-019, sketch-020, sketch-021, chip-grid, command-center, insight-first, svg-charts, chrome-uat]
requires: []
provides:
  - SKETCH-019 chip grid 7 giá trị trong WeeklyCapacityForm
  - SKETCH-020 Dashboard command center 4 KPI + focus queue + gauge + mini-bar
  - SKETCH-021 Analytics insight-first + 7 chart bật/tắt độc lập
  - UDZ-UAT harness Chrome thật 3 màn × 3 viewport × 2 mode
affects: []
tech_stack:
  added: []
  patterns:
    - CSS Grid thuần cho chip 7→4 cột; SVG thuần + token CSS cho chart, không dependency chart
    - Pure derivation functions trong src/utils/analyticsInsights.ts, fallback "Chưa có dữ liệu"
key_files:
  created:
    - src/styles/weekly-capacity.css
    - src/components/dashboard/CommandCenter.tsx
    - src/styles/dashboard-command-center.css
    - src/utils/analyticsInsights.ts
    - src/components/analytics/AnalyticsInsights.tsx
    - src/styles/analytics-insights.css
    - .planning/quick/261128-udz-implement-019-020-021-sketches-cho-setti/udz-uat-chrome.mjs
  modified:
    - src/components/settings/WeeklyCapacityForm.tsx
    - tests/components/CapacitySettings.test.tsx
    - src/views/DashboardView.tsx
    - src/views/AnalyticsView.tsx
    - tests/views/AnalyticsView.test.tsx
decisions:
  - PRESET_HOURS = [0,2,4,6,8,10,12]; chip dùng AntD Button size=small, class "on" khi hours===h && minutes===0.
  - 375px chip grid gói có chủ đích 4+3 qua @media (max-width:599px), không wrap ragged.
  - CommandCenter chỉ đọc số liệu từ useDashboardForecast; giữ WorkloadForecast (forecast-grid / mini-day-card-* / overload-chip-*) và TaskDrawer.
  - 7 chart mặc định BẬT CẢ 7 theo override "thừa hơn thiếu"; mỗi chart có .why-note ngay dưới tiêu đề; chart 7 là 2 thanh ngang "Tập trung / Bị ngắt".
  - Task.completedAt không có trong model (dùng actualEndDate); derivation đọc cả hai qua taskCompletedAt, thiếu thì bỏ qua + ghi chú, không vẽ 0 giả.
  - UAT đo overflow trên .workbench-root; documentElement overflow 797px tại 375px là pre-existing shell (coordinator xác nhận), không sửa ngoài scope.
metrics:
  duration: ~10 phút
  completed: 2026-11-28
---

# Quick 261128-udz: Implement sketch 019/020/021 cho Settings, Dashboard, Analytics

Tất cả 4 task autonomous đã thực hiện trên `pre-v1.6-baseline`. Không commit (orchestrator commit sau Chrome UAT). Không push, không đổi branch/worktree.

## Override quyết định (bắt buộc ghi rõ)

**Telegram 951666404 + 951666405** (điều phối viên xác nhận): "Làm hết đi, thừa hơn thiếu".

Override này **cố ý ghi đè dòng "mockup throwaway — KHÔNG sửa `src/`" trong README của cả 3 sketch**:
- `.planning/sketches/019-weekly-capacity-settings-quick-pick/README.md`
- `.planning/sketches/020-dashboard-redesign/README.md`
- `.planning/sketches/021-analytics-redesign/README.md`

Phạm vi bị override: cho phép đưa mockup vào `src/` thật (7 file nguồn + 2 file test). Không phải scope reduction. Hệ quả cụ thể của override: mặc định bật cả 7 chart Analytics thay vì chỉ 4.

## Task 1 — SKETCH-019 chip grid

- `WeeklyCapacityForm`: `PRESET_HOURS = [0,2,4,6,8,10,12]`; thay 3 nút cũ bằng grid 7 chip có `role="group"`, giữ nguyên `data-testid`, aria-label `Set <ngày> to Nh` (kể cả 0h/4h/8h), 2 `InputNumber`, `handlePreset`, `updateCapacityRule(dayOfWeek, minutes, db)`.
- `weekly-capacity.css`: 7 cột → 4 cột tại ≤599px; token `--font-mono`, `--font-size-xs`, `--accent`; active chip dùng `color-mix(in srgb, var(--accent) 12%, transparent)`.
- Test mới: 7 chip/ngày với đủ aria-label; chip 12h → `workMinutes === 720`, tổng tuần 40h→44h, chip có class `on`.

## Task 2 — SKETCH-020 command center

- `CommandCenter.tsx`: 4 KPI (cần xử lý, giờ đã phân bổ, tiến độ tuần, mốc sắp tới), focus queue 5 task với lý do giữ nguyên "Quá hạn N ngày" / "Đến hạn hôm nay" / "Đã lên lịch hôm nay", gauge SVG, mini-bar 7 ngày.
- Giữ `today-summary-card`, `attention-today-card`, `attention-list-body`, `open-today-planner-btn`, `rest-day-alert`, `clear-schedule-alert`, `command-mini-day-*`. Không dùng `mini-day-card-*`.
- `DashboardView`: giữ `PageHeader`, `useDashboardForecast`, `WorkloadForecast` (`forecast-grid`), `onNavigate('planner', {date})`, `TaskDrawer`.
- CSS: KPI 4→2 cột và layout 2 cột→1 cột tại ≤767px; toàn bộ màu dùng `var(--*)`.

## Task 3 — SKETCH-021 insight-first + 7 chart

- `analyticsInsights.ts`: 7 pure function + `biasFromAccuracy`. Thiếu field → bỏ qua bản ghi, `skipped`/`reason` đi kèm; `getCapacityUtilization` 28 ô; `getTaskAgeBuckets` 3 bucket + status cho >7 ngày; `getCategorySplit` đếm `unknownCount`; `getEstimationBias` fallback workType; `getFocusSplit` trả "Chưa có dữ liệu phân loại" khi không có tín hiệu.
- `AnalyticsInsights.tsx`: hero (variance / accuracy / tổng thực tế / ngày vượt capacity) + 7 chip `aria-pressed` + "Bật tất cả"/"Tắt tất cả", mặc định bật cả 7. Chart SVG `role="img"` + `<title>`; legend chỉ khi ≥2 series; mỗi card có `<p className="why-note">` dưới tiêu đề. Chart 7 là 2 thanh ngang "Tập trung"/"Bị ngắt", không stacked area.
- `analytics-insights.css`: palette `--cat-1..4` light/dark (`[n='dark']`), `--bias-under/--bias-over`, ramp sequential 1 hue, đỏ chỉ trạng thái.
- `AnalyticsView`: giữ `useState<AnalyticsPeriod>('7d')`, 2 liveQuery (+ capacityRules), nhánh `<Spin>`, `RadioGroup` 7/14/30/all, `data-testid="analytics-view"`; thay 3 Row chart bằng `<AnalyticsInsights>`; không xoá/sửa 4 component chart cũ.

## Task 4 — UDZ-UAT harness

- `udz-uat-chrome.mjs`: `chromium.launch({ channel: 'chrome' })`, seed qua instance Dexie của app (1 CR, 7 capacityRules, 6 tasks, 1 allocation 810 phút hôm nay, 14 workSessions trong 7 ngày có/không tags), profile Chrome tạm do Playwright tạo — không đụng DB thật.
- Seed qua Dexie thay vì raw IDB: raw IDB ở native version 310 tạo store thiếu index `&dayOfWeek`, làm Dexie từ chối mở DB sau reload. Harness dùng `import('/task-management/src/db/index.ts')` và `db.transaction('rw', ...)`.
- Điều hướng bằng nút UI thật (`Settings`, `Open Dashboard`, `Open Analytics`) vì hash `#/settings|#/dashboard|#/analytics` không mở tab trong workbench.
- Ma trận 3 màn × 375/768/1280 × light/dark = 18 tổ hợp; toggle theme bằng nút app có sẵn `Chuyển đổi giao diện sáng/tối`. Mỗi tổ hợp assert overflow trên content wrapper, chip 7/49 (375px hàng đầu 4), 4 KPI, 7 chart + 7 note, 2 thanh focus hoặc fallback "Chưa có dữ liệu phân loại", không title bị cắt trừ ellipsis có chủ đích; chụp 18 PNG `udz-<screen>-<width>-<mode>.png`.
- **Pre-existing:** titlebar shell rộng 1003px và `max-width:1000px` wrapper của Settings không co được ở 375px. Harness ghi `preExistingDocOverflow` và đo pass/fail trên content wrapper của view đang mở; không sửa file ngoài scope.
- `node --check` harness: PASS. Orchestrator chạy Chrome UAT thật: **18/18 pass, 0 pageerror**.

## Test results

| Lệnh | Kết quả |
|------|---------|
| `npx vitest run tests/components/CapacitySettings.test.tsx` | 9/9 pass |
| `npx vitest run tests/views/DashboardView.test.tsx tests/hooks/useDashboardForecast.test.ts` | 8/8 pass |
| `npx vitest run tests/views/AnalyticsView.test.tsx tests/utils/analytics.test.ts` | 12/12 pass |
| `npx vitest run <4 file scoped> --bail=1` | 25/25 pass, exit 0 |
| `npx tsc --noEmit` | clean |
| `npx eslint <6 file TS/TSX đã sửa>` | clean (0 error) |
| `node --check udz-uat-chrome.mjs` | pass |

Không chạy full vitest suite (quy tắc dự án: >1 tiếng).

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Test harness `useMessage()` không có App context**
- **Found during:** Task 1 verification
- **Issue:** `OverridesTable` gọi `message.error` từ `useMessage()` (AntD `App.useApp()`), nhưng test render không bọc `ThemeAppHolder` → unhandled rejection dù assertion pass. Lỗi có sẵn ở baseline (đã xác nhận bằng chạy test file gốc), không do chip grid gây ra.
- **Fix:** Bọc riêng render `<OverridesTable>` trong `ThemeAppHolder` trong `tests/components/CapacitySettings.test.tsx`; không đụng production code hay file ngoài plan.
- **Files modified:** `tests/components/CapacitySettings.test.tsx`
- **Commit:** chưa commit (theo chỉ dẫn orchestrator)

**2. [Rule 1 - Bug] `type="button"` và `className={... : undefined}` vi phạm UI wrapper type / exactOptionalPropertyTypes**
- **Found during:** Task 1 typecheck
- **Issue:** Wrapper `Button` của `src/components/ui` chỉ nhận `'dashed'|'default'|'link'|'primary'|'text'`; `exactOptionalPropertyTypes` từ chối `string | undefined`.
- **Fix:** Bỏ prop `type` (AntD Button mặc định type button); dùng `''` thay `undefined` cho class inactive.
- **Files modified:** `src/components/settings/WeeklyCapacityForm.tsx`

**3. [Rule 1 - Bug] `Task` model không có `completedAt` như context plan mô tả**
- **Found during:** Task 3 typecheck
- **Issue:** `src/types/models.ts` dùng `actualEndDate?`; plan context ghi `completedAt?`. Derivation phải xử lý cả hai dạng dữ liệu cũ.
- **Fix:** Helper `taskCompletedAt(task)` đọc `completedAt` (legacy) rồi fallback `actualEndDate`, không đổi model/schema.
- **Files modified:** `src/utils/analyticsInsights.ts`

### Auth gates

Không có.

## Known Stubs

Không có stub dữ liệu trong production code; mọi chart fallback hiển thị "Chưa có dữ liệu" khi thiếu field. Dữ liệu seed trong harness UAT là cố ý và chỉ tồn tại trong Chrome profile tạm.

## Threat Flags

Không có bề mặt mới ngoài `<threat_model>`: không endpoint, không auth path, không schema change; SVG label render qua JSX (auto-escape), số liệu clamp trước khi đưa vào attribute.

## Self-Review

- `git diff --stat`: đúng 5 file đã tracking trong `files_modified`; 7 file mới untracked (cũng nằm trong `files_modified`).
- Không đổi: `package.json`, bridge scripts, `src/utils/documentImageResolver.ts`, `src/styles/tokens.ts`, `themeBroadcast`, `useThemeMode`, `AntdThemeAdapter`.
- Không dependency mới, không branch/worktree, không fetch/push, không commit.
