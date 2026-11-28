---
phase: quick
plan: 261128-udz
type: execute
wave: 1
depends_on: []
files_modified:
  - src/components/settings/WeeklyCapacityForm.tsx
  - src/styles/weekly-capacity.css
  - tests/components/CapacitySettings.test.tsx
  - src/views/DashboardView.tsx
  - src/components/dashboard/CommandCenter.tsx
  - src/styles/dashboard-command-center.css
  - src/views/AnalyticsView.tsx
  - src/components/analytics/AnalyticsInsights.tsx
  - src/utils/analyticsInsights.ts
  - src/styles/analytics-insights.css
  - tests/views/AnalyticsView.test.tsx
  - .planning/quick/261128-udz-implement-019-020-021-sketches-cho-setti/udz-uat-chrome.mjs
autonomous: true
requirements:
  - SKETCH-019
  - SKETCH-020
  - SKETCH-021
  - UDZ-UAT
must_haves:
  truths:
    - "Settings: mỗi ngày có 7 chip [0,2,4,6,8,10,12h] thẳng hàng; 375px gói có chủ đích 4+3, không wrap ragged; tổng hàng tuần cập nhật ngay"
    - "Dashboard: một màn command center có 4 KPI + focus queue 5 task + capacity gauge + mini-bar 7 ngày; vẫn mở TaskDrawer và điều hướng Planner theo ngày"
    - "Analytics: hero insight-first + đủ 7 chart bật/tắt độc lập, mỗi chart có ghi chú giải thích ngắn đặt dưới tiêu đề (không chỉ tooltip)"
    - "Chart 7 là 2 thanh ngang 'Tập trung / Bị ngắt', không phải stacked area"
    - "Khi thiếu completedAt/category/cohort thì bỏ qua bản ghi và ghi chú, không crash và không vẽ số 0 giả"
    - "Giữ nguyên data-testid/hook/schema hiện có; không thêm dependency hay thay đổi DB schema; scoped test + tsc + ESLint xanh; Chrome thật 3 màn × 375/768/1280 × light/dark có ảnh chụp"
  artifacts:
    - path: "src/components/settings/WeeklyCapacityForm.tsx"
      provides: "Chip grid 7 giá trị giữ InputNumber giờ/phút, testid và aria-label cũ"
      contains: "weekly-capacity-chips"
    - path: "src/styles/weekly-capacity.css"
      provides: "7 cột → 4 cột tại ≤599px cho chip quick-pick"
    - path: "src/components/dashboard/CommandCenter.tsx"
      provides: "4 KPI, focus queue, capacity gauge, mini-bar 7 ngày"
      contains: "attention-today-card"
    - path: "src/views/DashboardView.tsx"
      provides: "Command center + WorkloadForecast + TaskDrawer, giữ useDashboardForecast/onDateClick/horizon"
    - path: "src/components/analytics/AnalyticsInsights.tsx"
      provides: "Hero + 7 chart card có chip bật/tắt và note giải thích"
      contains: "Tập trung"
    - path: "src/utils/analyticsInsights.ts"
      provides: "Pure derivation cho 7 chart với fallback an toàn cho field tùy chọn"
    - path: ".planning/quick/261128-udz-implement-019-020-021-sketches-cho-setti/udz-uat-chrome.mjs"
      provides: "Harness Playwright Chrome thật: seed IndexedDB, quét 3 màn × 3 viewport × 2 mode, chụp ảnh"
  key_links:
    - from: "src/components/settings/WeeklyCapacityForm.tsx"
      to: "src/db/repositories/capacityRepo.ts"
      via: "updateCapacityRule(dayOfWeek, minutes, db) giữ nguyên chữ ký"
      pattern: "updateCapacityRule"
    - from: "src/views/DashboardView.tsx"
      to: "src/hooks/useDashboardForecast.ts"
      via: "forecast.attentionTasks / todayMetrics / horizonDays / horizon / setHorizon"
      pattern: "useDashboardForecast"
    - from: "src/views/AnalyticsView.tsx"
      to: "src/components/analytics/AnalyticsInsights.tsx"
      via: "truyền period, tasks, filteredSessions, accuracySummary, workTypeData, heatmapData"
      pattern: "AnalyticsInsights"
    - from: "src/utils/analyticsInsights.ts"
      to: "src/components/analytics/AnalyticsInsights.tsx"
      via: "mọi số liệu chart đi qua pure function có fallback, không đọc DB trực tiếp"
      pattern: "getDailyEstimateActual|getCapacityUtilization|getWeeklyVelocity|getTaskAgeBuckets|getCategorySplit"
---

# 261128-udz: Implement sketch 019/020/021 cho Settings, Dashboard, Analytics

## Vấn đề

Ba sketch 019/020/021 đã chọn winner Variant A (019 chip grid, 020 command center, 021 insight-first + 7 chart từ D) nhưng mới chỉ là HTML mockup. Cần đưa vào `src/` thật, giữ nguyên contract dữ liệu và testid hiện có.

**Override quyết định (Telegram 951666404 + 951666405, điều phối viên xác nhận):** "Làm hết đi, thừa hơn thiếu". Đây là override có chủ đích dòng "mockup throwaway — KHÔNG sửa `src/`" trong cả 3 README sketch. Executor PHẢI ghi rõ override này vào `261128-udz-SUMMARY.md` (kèm số Telegram và phạm vi bị override); orchestrator ghi vào `STATE.md`. Không được hiểu là scope reduction.

**Ràng buộc cứng:**
- Không đổi DB schema, không thêm field bắt buộc, không đổi `capacityRules` / `updateCapacityRule`, không đổi hook `useDashboardForecast`, không bỏ `TaskDrawer`, không đổi `RadioGroup` period hay `data-testid="analytics-view"`, `data-testid="weekly-total"`, `data-testid="weekday-row-${dayOfWeek}"`.
- Không thêm dependency hay thư viện chart — SVG/CSS thuần + Ant Design có sẵn.
- Không đụng: bridge scripts, `src/utils/documentImageResolver.ts` (worker khác đang sửa), `src/styles/tokens.ts`, `themeBroadcast`, `useThemeMode`, `AntdThemeAdapter`, `package.json`, branch/worktree, fetch/push.
- Không chạy full vitest suite (>1 tiếng). Chỉ scoped test path bên dưới.
- Commit do orchestrator thực hiện; executor không push.

## Context

@/Users/tranducquan/Working/Personal/task-management/CLAUDE.md
@.planning/STATE.md
@.planning/sketches/019-weekly-capacity-settings-quick-pick/README.md
@.planning/sketches/019-weekly-capacity-settings-quick-pick/index.html
@.planning/sketches/020-dashboard-redesign/README.md
@.planning/sketches/020-dashboard-redesign/index.html
@.planning/sketches/021-analytics-redesign/README.md
@.planning/sketches/021-analytics-redesign/index.html
@src/components/settings/WeeklyCapacityForm.tsx
@src/views/DashboardView.tsx
@src/views/AnalyticsView.tsx
@src/hooks/useDashboardForecast.ts
@src/db/repositories/capacityRepo.ts
@tests/components/CapacitySettings.test.tsx
@tests/views/DashboardView.test.tsx
@tests/views/AnalyticsView.test.tsx

<execution_context>
@$HOME/.claude/gsd-core/workflows/execute-plan.md
@$HOME/.claude/gsd-core/templates/summary.md
</execution_context>

<context>
Palette categorical đã validate: light `#2f62d8 → #13c2c2 → #7a52c7 → #2f9e6e`, dark `#5b8def → #17a5a5 → #8964d4 → #3fb389`. Đỏ chỉ báo status/quá tải, không dùng làm series. App dark mode dùng selector `:root[n='dark']` (xem `src/styles/markdown.css`) — tái dùng selector đó, KHÔNG sửa theme files.
`Task` có `createdAt` bắt buộc, `completedAt?`, `workType?`, `milestoneId?`; `WorkSession` có `date`, `startTime`, `durationMinutes`, `tags?`, KHÔNG có `category`/`cohort` bắt buộc. Mọi derivation phải xử lý thiếu field bằng cách bỏ qua bản ghi + ghi chú, không vẽ 0 giả.
Dexie DB name: `PersonalTaskPlannerDB`. Vite dev server: `127.0.0.1:5173`.
</context>

<tasks>

<task type="auto">
  <name>Task 1 (SKETCH-019): Chip grid 7 giá trị trong WeeklyCapacityForm</name>
  <files>src/components/settings/WeeklyCapacityForm.tsx, src/styles/weekly-capacity.css, tests/components/CapacitySettings.test.tsx</files>
  <action>
    Trong `src/components/settings/WeeklyCapacityForm.tsx`: định nghĩa `const PRESET_HOURS = [0, 2, 4, 6, 8, 10, 12]`. Thay `<Col xs={10} sm={8}><Space>` chứa 3 nút `0h/4h/8h` bằng `<Col xs={24} sm={10}><div className="weekly-capacity-chips" role="group" aria-label={\`Chọn nhanh giờ ${day.label}\`}>` chứa `PRESET_HOURS.map` → AntD `Button type="button" size="small"`, `aria-label={\`Set ${day.label} to ${h}h\`}`, `onClick={() => handlePreset(day.dayOfWeek, h)}`, class `on` khi `hours === h && minutes === 0`. Giữ nguyên hai `InputNumber` giờ/phút, `handleUpdate`, `handlePreset`, `totalWeeklyMinutes`, `data-testid="weekly-total"`, `data-testid={\`weekday-row-${day.dayOfWeek}\`}` và chữ ký `updateCapacityRule(dayOfWeek, minutes, db)`. Không đụng schema hay repository.

    Tạo `src/styles/weekly-capacity.css` và import từ component: `.weekly-capacity-chips { display:grid; grid-template-columns:repeat(7,minmax(0,1fr)); gap:4px; min-width:0 }`, mỗi chip `min-width:0; white-space:nowrap; font-family:var(--font-mono); font-size:var(--text-xs)`, trạng thái `on` dùng `color-mix(in srgb, var(--color-primary) 12%, transparent)` + `border-color/color: var(--color-primary)` để đọc được cả light lẫn dark. `@media (max-width:599px)` đổi thành `repeat(4,minmax(0,1fr))` → 4 chip hàng 1 + 3 chip hàng 2 có chủ đích. Không sửa `src/styles/tokens.ts`.

    Trong `tests/components/CapacitySettings.test.tsx`: giữ nguyên 3 test cũ (đặc biệt `Set Thứ Hai to 0h`, `Set Thứ Bảy to 4h`, tổng 40h). Thêm test: mỗi `weekday-row-*` có đúng 7 button có aria-label `Set <ngày> to 0h/2h/4h/6h/8h/10h/12h`; bấm `Set Thứ Hai to 12h` → `capacityRules` ngày 1 có `workMinutes === 720` và `weekly-total` tăng 4h; chip tương ứng có class `on`.
  </action>
  <verify>
    <automated>npx vitest run tests/components/CapacitySettings.test.tsx --bail=1 && npx tsc --noEmit && npx eslint src/components/settings/WeeklyCapacityForm.tsx tests/components/CapacitySettings.test.tsx && grep -q 'PRESET_HOURS' src/components/settings/WeeklyCapacityForm.tsx && grep -q 'repeat(4,minmax(0,1fr))' src/styles/weekly-capacity.css</automated>
  </verify>
  <done>7 chip thẳng hàng ở ≥600px, 4+3 ở 375px; mọi aria-label cũ giữ nguyên; bấm chip cập nhật CapacityRule và tổng tuần; scoped test + tsc + ESLint xanh.</done>
</task>

<task type="auto">
  <name>Task 2 (SKETCH-020): Dashboard command center 4 KPI + focus queue + gauge + mini-bar</name>
  <files>src/views/DashboardView.tsx, src/components/dashboard/CommandCenter.tsx, src/styles/dashboard-command-center.css</files>
  <action>
    Tạo `src/components/dashboard/CommandCenter.tsx` (nhận `forecast: DashboardForecastState`, `scheduledCount`, `onTaskClick`, `onDateClick`, `onOpenPlanner`, `db`) và `src/styles/dashboard-command-center.css`; import CSS từ component. Render, chỉ dùng số liệu từ `forecast` (không query DB mới):
    1. Hàng 4 KPI: cần xử lý (`attentionTasks.length`), giờ đã phân bổ hôm nay (`todayMetrics.activeAllocatedMinutes / 60`), tiến độ tuần (tỷ lệ `activeAllocatedMinutes` / `effectiveCapacityMinutes` trên `horizonDays`), mốc sắp tới (task trong `attentionTasks` có `deadline` gần nhất; nếu không có thì ghi "Không có mốc"). KPI quá tải dùng class `alert` với `var(--color-danger)`.
    2. Focus queue 5 task đầu `attentionTasks`: tên task, tag lý do giữ nguyên chuỗi "Quá hạn N ngày" / "Đến hạn hôm nay" / "Đã lên lịch hôm nay", giờ ước tính, nút "Plan" gọi `onDateClick(forecast.todayDate)`. Bấm tên task gọi `onTaskClick(task.id)`. Bọc queue bằng `data-testid="attention-today-card"` và `data-testid="attention-list-body"` để giữ test cũ.
    3. Capacity gauge SVG: `stroke-dasharray` tính từ `todayMetrics.activeAllocatedMinutes / effectiveCapacityMinutes`, đổi sang màu danger khi `netBalanceMinutes < 0`; center hiện "13.5h / 8h" dạng `giờ đã gán / capacity`; ghi chú vượt `+Xh`. Bọc bằng `data-testid="today-summary-card"`; giữ nguyên `data-testid="open-today-planner-btn"` (gọi `onOpenPlanner`) và các testid `rest-day-alert` / `clear-schedule-alert` với điều kiện cũ — đọc `src/components/dashboard/TodaySummaryCard.tsx` một lần để đối chiếu điều kiện trước khi viết.
    4. Mini-bar 7 ngày từ `forecast.horizonDays.slice(0,7)`: chiều cao theo `activeAllocatedMinutes`, class `over` khi `isOverloaded`, bấm gọi `onDateClick(day.date)`, testid `command-mini-day-${day.date}` (KHÔNG dùng `mini-day-card-*` để tránh trùng với `WorkloadForecast`).
    CSS: KPI `repeat(4,minmax(0,1fr))` → `repeat(2,...)` ở ≤767px; layout chính `minmax(0,2fr) minmax(280px,1fr)` → 1 cột ở ≤767px; mọi màu dùng `var(--color-*)` có sẵn.

    Trong `src/views/DashboardView.tsx`: thay 2 card tầng trên bằng `<CommandCenter forecast={forecast} scheduledCount={scheduledTodayCount} onTaskClick={setDrawerTaskId} onDateClick={handleDateClick} onOpenPlanner={() => handleDateClick(forecast.todayDate)} db={db} />`. Giữ nguyên `PageHeader`, `WorkloadForecast` với `horizon/horizonDays/overloadedDays/onHorizonChange/onDateClick` (đây là nơi giữ `forecast-grid`, `mini-day-card-*`, `overload-chip-*`), và `TaskDrawer`. Không đổi `useDashboardForecast`, không đổi `onNavigate('planner', { date })`.
  </action>
  <verify>
    <automated>npx vitest run tests/views/DashboardView.test.tsx tests/hooks/useDashboardForecast.test.ts --bail=1 && npx tsc --noEmit && npx eslint src/views/DashboardView.tsx src/components/dashboard/CommandCenter.tsx && grep -q 'useDashboardForecast' src/views/DashboardView.tsx && grep -q 'forecast-grid' src/views/DashboardView.tsx && grep -q 'TaskDrawer' src/views/DashboardView.tsx</automated>
  </verify>
  <done>Command center có 4 KPI + focus queue 5 task + gauge + mini-bar 7 ngày; mọi testid/hook/điều hướng/task drawer cũ còn nguyên; 375px xếp 2 cột KPI và 1 cột layout; scoped test + tsc + ESLint xanh.</done>
</task>

<task type="auto">
  <name>Task 3 (SKETCH-021): Insight-first + đủ 7 chart có note, chart 7 = 2 thanh ngang</name>
  <files>src/views/AnalyticsView.tsx, src/utils/analyticsInsights.ts, src/components/analytics/AnalyticsInsights.tsx, src/styles/analytics-insights.css, tests/views/AnalyticsView.test.tsx</files>
  <action>
    Tạo `src/utils/analyticsInsights.ts` gồm pure function, không đọc DB: `getDailyEstimateActual(tasks, sessions)` (tổng ước/thực theo ngày + rolling accuracy 7 ngày); `getCapacityUtilization(sessions, rules, weeks=4)` (28×7, giờ/ngày); `getWeeklyVelocity(sessions, weeklyTargetMinutes)` (tổng actualMinutes theo tuần + mục tiêu); `getTaskAgeBuckets(tasks, referenceDate)` (0–3 / 4–7 / >7 ngày theo `createdAt`; task `completedAt` chỉ dùng khi có, nếu thiếu thì đưa vào `skipped` kèm reason, không gán 0); `getCategorySplit(sessions, tasks)` (`focusMinutes` / `interruptedMinutes` từ `tags`/`workType` chứa `meeting|review| họp`, mọi bản ghi không phân loại được nằm trong `unknownCount`); `biasFromAccuracy(accuracySummary)`. Mỗi function trả về mảng rỗng hoặc `{ items: [], skipped: N }` khi thiếu dữ liệu — component phải hiển thị "Chưa có dữ liệu" thay vì vẽ số 0.

    Tạo `src/components/analytics/AnalyticsInsights.tsx` + `src/styles/analytics-insights.css`: hero insight-first lấy `overallVariancePercent` / `overallAccuracyPercent` / số ngày vượt capacity từ accuracySummary + sessions, kèm 3 insight card. Dòng chip bật/tắt 7 option độc lập (`aria-pressed`), nút "Bật tất cả"/"Tắt tất cả"; mặc định BẬT CẢ 7 theo override "thừa hơn thiếu" (người dùng có thể tắt xuống còn 4). Grid `repeat(2,minmax(0,1fr))` → 1 cột ở ≤767px; SVG `role="img" aria-label` + `<title>` cho tooltip; legend hiện khi ≥2 series; mỗi chart có `<p className="why-note">` ngay dưới tiêu đề/phụ đề (KHÔNG chỉ nằm trong tooltip). Nội dung 7 chart:
    1. Ước tính vs Thực tế theo ngày + rolling accuracy 7 ngày — đường liền = ước, đứt = thực, xanh = accuracy.
    2. Capacity utilization heatmap 4 tuần × 7 ngày — sequential 1 hue, không rainbow.
    3. Velocity vs target theo tuần — target là đường gạch đứt có label số giờ lấy từ `capacityRules` (không hardcode 64h khi data khác).
    4. Task age / overdue aging — stacked bar 0–3 / 4–7 / >7 ngày, bucket >7 dùng màu status + icon/label.
    5. Work type mix — donut + legend số giờ và %.
    6. Estimation bias theo cohort — diverging bar, trục 0 rõ, dương = underestimate (tím), âm = overestimate (xanh), cohort lấy từ `workType`/`crId`/`milestoneId` có sẵn; nếu không có thì ghi chú và dùng workType.
    7. Focus vs Meeting/Review — **2 thanh ngang "Tập trung" / "Bị ngắt"**, không dùng stacked area; note giải thích "giờ làm việc cao nhưng focus thấp là tín hiệu bị ngắt". Khi `unknownCount > classifiedCount` hoặc không có tín hiệu phân loại thì hiện ghi chú "Chưa có dữ liệu phân loại" thay vì vẽ thanh 0.
    Palette trong CSS: `--cat-1..4` light `#2f62d8,#13c2c2,#7a52c7,#2f9e6e`; `:root[n='dark']` `#5b8def,#17a5a5,#8964d4,#3fb389`; `--bias-under = --cat-3`, `--bias-over = --cat-2`; đỏ chỉ cho status/quá tải.

    Trong `src/views/AnalyticsView.tsx`: giữ `useState<AnalyticsPeriod>('7d')`, 2 `useLiveQuery`, nhánh `<Spin>` khi chưa có data, `PageHeader` với `RadioGroup` 7/14/30/all nguyên vẹn và `data-testid="analytics-view"`. Thay 3 `<Row>` chart cũ bằng `<AnalyticsInsights period={period} tasks={tasks} sessions={filteredSessions} accuracySummary={accuracySummary} workTypeData={workTypeData} />`. Không xoá/sửa 4 file chart component cũ (để dư, không ảnh hưởng runtime).

    Trong `tests/views/AnalyticsView.test.tsx`: thay assertion 4 tiêu đề chart cũ bằng: hero insight, đúng 7 `[data-opt]` chart card, mỗi card có `.why-note` text, chip toggle ẩn đúng 1 card, đổi period cập nhật hero, và ca seed task thiếu `completedAt` + session thiếu `category/tags` → không crash, không render số 0 giả cho chart 4/7. Giữ mock `@ant-design/plots` hiện có dù không còn dùng.
  </action>
  <verify>
    <automated>npx vitest run tests/views/AnalyticsView.test.tsx tests/utils/analytics.test.ts --bail=1 && npx tsc --noEmit && npx eslint src/views/AnalyticsView.tsx src/components/analytics/AnalyticsInsights.tsx src/utils/analyticsInsights.ts tests/views/AnalyticsView.test.tsx && grep -q 'data-testid="analytics-view"' src/views/AnalyticsView.tsx && grep -q 'Tập trung' src/components/analytics/AnalyticsInsights.tsx && ! grep -q 'recharts\|chart.js\|@ant-design/plots' src/components/analytics/AnalyticsInsights.tsx</automated>
  </verify>
  <done>7 chart bật/tắt độc lập, mặc định bật cả 7, mỗi chart có note dưới tiêu đề; chart 7 là 2 thanh ngang; fallback thiếu field không crash/không số 0 giả; period + analytics-view testid giữ nguyên; scoped test + tsc + ESLint xanh.</done>
</task>

<task type="auto">
  <name>Task 4 (UDZ-UAT): Self-review, scoped test, Chrome thật 3 màn × 3 viewport × 2 mode</name>
  <files>.planning/quick/261128-udz-implement-019-020-021-sketches-cho-setti/udz-uat-chrome.mjs</files>
  <action>
    Viết harness `.planning/quick/261128-udz-implement-019-020-021-sketches-cho-setti/udz-uat-chrome.mjs` dùng Playwright đã có sẵn (`chromium.launch({ channel: 'chrome' })` — Chrome thật, không jsdom). Chạy `npm run dev -- --host 127.0.0.1` (port 5173). Trong page context, seed `PersonalTaskPlannerDB` qua `indexedDB.open` và put trực tiếp vào object store: 1 `changeRequests`, 7 `capacityRules` (T2–T6 480m, T7 120m, CN 0), 5–8 `tasks` có `crId`, `workType`, một số có `completedAt` và một số thiếu, `plannedAllocations` cho hôm nay tổng 810m (13.5h), ~14 `workSessions` trải 4 tuần có `tags`/`workType` và một số thiếu. Không thêm package, không đụng DB thật của user (dùng profile Chrome riêng do Playwright tạo).

    Quét ma trận: 3 màn (Settings/WeeklyCapacityForm, Dashboard, Analytics) × 375/768/1280 × light/dark. Đổi light/dark bằng control có sẵn trên app (đọc cách toggle trong source, KHÔNG sửa `themeBroadcast`, `useThemeMode`, `AntdThemeAdapter`, `src/styles/tokens.ts`). Với mỗi tổ hợp assert: không có horizontal overflow (`document.documentElement.scrollWidth <= innerWidth + 1`), chip/title/KPI/chart không bị cắt, gauge và mini-bar không tràn, 7 chart card hiện đủ và note đọc được. Riêng 375px assert chip grid có 4 chip hàng đầu. Chụp ảnh tối thiểu 3 tệp (mỗi màn 1 ảnh, light và dark) lưu trong thư mục quick này; khuyến khích đủ 18 ảnh.

    Self-review trước khi bàn giao: `git diff --stat` phải chỉ chứa các file trong frontmatter `files_modified`; xác nhận KHÔNG đổi `package.json`, bridge scripts, `src/utils/documentImageResolver.ts`, `src/styles/tokens.ts`, theme files; KHÔNG có dependency mới; KHÔNG branch/worktree/fetch/push. Ghi vào `261128-udz-SUMMARY.md`: override Telegram 951666404/951666405 đã override dòng "mockup throwaway — KHÔNG sửa `src/`" của cả 3 README, kèm danh sách file src đã sửa và kết quả ma trận Chrome.
  </action>
  <verify>
    <automated>npx vitest run tests/components/CapacitySettings.test.tsx tests/views/DashboardView.test.tsx tests/views/AnalyticsView.test.tsx tests/utils/analytics.test.ts --bail=1 && npx tsc --noEmit && npx eslint src/components/settings/WeeklyCapacityForm.tsx src/views/DashboardView.tsx src/views/AnalyticsView.tsx src/components/dashboard/CommandCenter.tsx src/components/analytics/AnalyticsInsights.tsx src/utils/analyticsInsights.ts && node .planning/quick/261128-udz-implement-019-020-021-sketches-cho-setti/udz-uat-chrome.mjs</automated>
  </verify>
  <done>Scoped vitest + tsc + ESLint xanh (không chạy full suite); Chrome thật pass 18 tổ hợp không overflow; có ảnh chụp ≥3 màn; self-review sạch file cấm; SUMMARY ghi rõ override; orchestrator commit, không push.</done>
</task>

</tasks>

<threat_model>
## Trust Boundaries

| Boundary | Description |
|----------|-------------|
| Capacity chip input → `capacityRules` | Giờ do user bấm đi qua `updateCapacityRule`, bị clamp 0–1440 phút trong repository. |
| IndexedDB task/session → chart SVG | Dữ liệu cũ có thể thiếu `completedAt`/`category`/`cohort`/`workType`; mọi text đưa vào SVG phải escape qua React, không dùng `innerHTML`. |
| Chrome harness seed → DB cục bộ | Chỉ profile Chrome tạm do Playwright tạo; không đụng DB thật, không gửi dữ liệu ra ngoài. |

## STRIDE Threat Register

| Threat ID | Category | Component | Disposition | Mitigation Plan |
|-----------|----------|-----------|-------------|-----------------|
| T-udz-01 | T (Tampering) | `WeeklyCapacityForm` preset | mitigate | Chỉ gọi `updateCapacityRule(dayOfWeek, presetMinutes, db)` với preset cố định từ `PRESET_HOURS`; không nhận giờ từ URL/props; repository clamp vùng hợp lệ. |
| T-udz-02 | T (Tampering) | `AnalyticsInsights` SVG labels | mitigate | Mọi nhãn task/cohort render qua React JSX (auto-escape), không nối chuỗi vào `dangerouslySetInnerHTML`; attribute SVG dùng giá trị số đã clamp. |
| T-udz-03 | I (Information disclosure) | Chart note / insight hero | accept | Chỉ hiển thị số tổng hợp đã có trong app cho chính user đó; không thêm field mới, không log nội dung task ra console. |
| T-udz-04 | D (Denial of service) | 7 chart đồng thời | mitigate | Mỗi chart giới hạn số điểm (heatmap 28 ô, daily ≤30 điểm, aging ≤3 bucket, cohort ≤10 nhóm); chip cho phép tắt từng chart; fallback rỗng không vẽ vô hạn điểm. |
| T-udz-SC | Tampering | npm/pip/cargo installs | accept | Không có package install nào trong plan này; không sửa `package.json`. |
</threat_model>

<verification>
1. `npx vitest run tests/components/CapacitySettings.test.tsx tests/views/DashboardView.test.tsx tests/views/AnalyticsView.test.tsx tests/utils/analytics.test.ts --bail=1` — pass. KHÔNG chạy full vitest suite.
2. `npx tsc --noEmit` — sạch. ESLint chỉ các file TS/TSX đã sửa — sạch.
3. Chrome thật qua `udz-uat-chrome.mjs`: 3 màn × 375/768/1280 × light/dark với data mẫu, không horizontal overflow, ảnh chụp tối thiểu 3 tệp trong thư mục quick.
4. `git diff --stat` khớp `files_modified`; các file cấm (bridge scripts, `src/utils/documentImageResolver.ts`, `src/styles/tokens.ts`, theme files, `package.json`) không đổi.
5. SUMMARY ghi override 951666404/951666405; orchestrator ghi STATE; commit, không push.
</verification>

<success_criteria>
- Settings có chip grid 7 giá trị, 375px gói 4+3, testid/aria-label/repository không đổi.
- Dashboard là command center 4 KPI + focus queue + gauge + mini-bar, vẫn giữ forecast/horizon/TaskDrawer và mọi testid cũ.
- Analytics có hero + đủ 7 chart bật/tắt, mỗi chart có note ngắn dưới tiêu đề, chart 7 = 2 thanh ngang "Tập trung / Bị ngắt", fallback thiếu field an toàn.
- Không dependency mới, không schema change, không đụng file cấm; scoped test + tsc + ESLint + Chrome 18 tổ hợp xanh; override recorded.
</success_criteria>

<output>
Create `.planning/quick/261128-udz-implement-019-020-021-sketches-cho-setti/261128-udz-SUMMARY.md` when done
</output>
