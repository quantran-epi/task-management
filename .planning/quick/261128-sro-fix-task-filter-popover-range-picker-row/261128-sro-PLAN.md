---
phase: 261128-sro
plan: 01
type: execute
wave: 1
depends_on: []
files_modified:
  - src/components/tasks/TaskFilterBar.tsx
  - src/components/tasks/__tests__/TaskFilterBar.test.tsx
autonomous: true
requirements: []
user_setup: []
must_haves:
  truths:
    - "Mỗi DateRangePicker (kế hoạch thực hiện, ngày có worklog, hạn chót) chiếm một dòng riêng, full chiều ngang popover ở 1280 và 768"
    - "Giá trị đã chọn dạng YYYY-MM-DD ~ YYYY-MM-DD đọc trọn trong cả 2 ô của mỗi range picker, không bị ép/cắt"
    - "4 select còn lại (Loại việc, Ops Owner, BA, Trạng thái Jira) giữ grid gọn (2 cột ngang ở popover 560px, 1 cột khi hẹp)"
    - "Hành vi lọc, placeholder, format, aria-label, allowClear giữ nguyên; dark/light dùng token hiện có"
    - "Không đụng file của worker khác, không dependency mới, không full vitest"
  artifacts:
    - path: src/components/tasks/TaskFilterBar.tsx
      provides: "Popover advanced filter với 3 Col span=24 cho date range picker và 4 Col xs=24 sm=12 cho select; overlayStyle maxHeight đủ cho nội dung mới"
      contains: "tm-tasklist__filter-advanced"
    - path: src/components/tasks/__tests__/TaskFilterBar.test.tsx
      provides: "Scoped regression test: mở popover, assert 3 range picker mỗi cái trong Col ant-col-24 (không còn ant-col-lg-6), 4 select giữ ant-col-sm-12, aria-label giữ nguyên"
  key_links:
    - from: "src/components/tasks/TaskFilterBar.tsx (Popover content → tm-tasklist__filter-advanced)"
      to: "3 DateRangePicker executionDateRange / worklogDateRange / deadlineRange"
      via: "Col span={24} thay Col xs={24} sm={12} lg={6}; giữ nguyên value/onChange/aria-label"
      pattern: "Khoảng thời gian kế hoạch thực hiện"
    - from: "src/components/tasks/TaskFilterBar.tsx (Row gutter={[12,12]})"
      to: "4 select workTypes / opsOwners / businessAnalysts / jiraFilter"
      via: "Col xs={24} sm={12}; giữ nguyên options/handler/aria-label"
      pattern: "Lọc theo trạng thái Jira"
---

<objective>
Sửa cấu trúc render của popover "Bộ lọc nâng cao" trong task list: mỗi `DateRangePicker` nằm một dòng riêng, full width popover, để giá trị `YYYY-MM-DD ~ YYYY-MM-DD` đọc được. Các select còn lại giữ grid gọn.

Purpose: Lỗi nằm ở owner render — 3 range picker đang chia sẻ `Row` với 4 select qua `Col lg={6}` (~140px/picker tại popover 560px), nên 2 ô ngày bị ép. Sửa bằng đổi cấu trúc grid tại `TaskFilterBar.tsx`, KHÔNG vá bằng CSS che đậy hay override global.

Output: `TaskFilterBar.tsx` với layout popover đúng; 1 scoped test regression. Chrome light/dark do orchestrator verify sau khi executor xong.

**Ruled out (tuyệt đối không đụng):** `src/components/tasks/tasklist-workspace.css` (giữ nguyên — full width đến từ `Col span={24}` + `DateRangePicker width="full"` có sẵn), `TaskDrawer*`, `TasksView.tsx`, `ChangeRequestDetailView.tsx`, `ItemInsightView.tsx`, `src/components/ui/*`, AI chat, System/schema files, `.planning/STATE.md`, bridge scripts, file của worker khác. Không branch/worktree, không fetch/push/rebase/stash, không dependency mới, không full vitest.
</objective>

<execution_context>
@$HOME/.claude/gsd-core/workflows/execute-plan.md
@$HOME/.claude/gsd-core/templates/summary.md
</execution_context>

<context>
@/Users/tranducquan/Working/Personal/task-management/CLAUDE.md
@/Users/tranducquan/Working/Personal/task-management/.planning/STATE.md
@src/components/tasks/TaskFilterBar.tsx
@src/components/ui/date-picker.tsx
@src/components/ui/popover.tsx
@src/components/ui/grid.tsx
@src/components/tasks/__tests__/TaskDrawer.test.tsx
</context>

<tasks>

<task type="auto" tdd="true">
  <name>Task 1: Đổi cấu trúc grid popover + test regression</name>
  <files>src/components/tasks/TaskFilterBar.tsx, src/components/tasks/__tests__/TaskFilterBar.test.tsx</files>
  <behavior>
    - Mở popover qua nút aria-label "Bộ lọc nâng cao" → `.tm-tasklist__filter-advanced` có đúng 3 `.ant-picker-range`
    - Mỗi range picker nằm trong `.ant-col` có class `ant-col-24` và KHÔNG có `ant-col-lg-6` / `ant-col-sm-12`; 3 picker ở 3 Col khác nhau trong cùng `.ant-row`
    - 4 select (Loại việc, Ops Owner, BA, Trạng thái Jira) vẫn nằm trong `.ant-col` có `ant-col-sm-12`, không còn `ant-col-lg-6`
    - Cùng 7 aria-label cũ vẫn hiện trong DOM (3 range picker + 4 select); `filters` và `onFilterChange` không đổi dữ liệu khi chỉ mở popover
  </behavior>
  <action>
    Chỉ đụng đúng 2 file.

    Trong `src/components/tasks/TaskFilterBar.tsx`, trong `content` của `Popover` (`.tm-tasklist__filter-advanced`), giữ nguyên `<Row gutter={[12, 12]}>` hiện tại nhưng đổi props của 7 `<Col>`:

    1. Ba Col chứa `DateRangePicker` (`executionDateRange`, `worklogDateRange`, `deadlineRange`, khoảng line 257/286/315): thay `xs={24} sm={12} lg={6}` bằng `span={24}`. Mỗi picker vì thế chiếm trọn 1 dòng trong popover. Giữ NGUYÊN mọi prop bên trong: `style={{ width: '100%' }}`, `placeholder`, `format="YYYY-MM-DD"`, biểu thức `value` với `dayjs(...)`, handler `onChange` (kể cả nhánh `null`), `allowClear`, `aria-label`. Không gộp picker, không đổi state shape.
    2. Bốn Col chứa `Select` (`workTypes`, `opsOwners`, `businessAnalysts`, `jiraFilter`, khoảng line 344/380/397/414): thay `xs={24} sm={12} lg={6}` bằng `xs={24} sm={12}` để vẫn 2 cột ở popover 560px và 1 cột khi hẹp. Giữ nguyên option, handler, `maxTagCount`, `aria-label`.
    3. `overlayStyle` của Popover: đổi `maxHeight: 'min(70vh, 520px)'` thành `maxHeight: 'min(80vh, 620px)'` để 3 dòng date picker mới không bị cắt; GIỮ NGUYÊN `maxWidth: 'min(560px, calc(100vw - 32px))'` và `overflowY: 'auto'`. Không đổi `widthScale="lg"`, `placement`, `trigger`, `getPopupContainer`.
    4. Không sửa `.tm-tasklist__filter-advanced-row` (nhóm khoảng thời gian/trạng thái/độ ưu tiên/checkbox ở đầu popover) — đã gọn, không liên quan. Không thêm CSS/class mới. Không đổi import nào khác.

    Tạo `src/components/tasks/__tests__/TaskFilterBar.test.tsx` (file mới, scoped, `// @vitest-environment jsdom` ở dòng 1), theo pattern `src/components/tasks/__tests__/TaskDrawer.test.tsx`:

    - Import `render`, `screen`, `fireEvent` từ `@testing-library/react`; `describe/expect/it/vi` từ `vitest`; `ThemeAppHolder` từ `../../ui`; `TaskFilterBar` từ `../TaskFilterBar`; `DEFAULT_TASK_FILTER_STATE` từ `../../../utils/filter`.
    - Render `<ThemeAppHolder><TaskFilterBar filters={DEFAULT_TASK_FILTER_STATE} onFilterChange={vi.fn()} /></ThemeAppHolder>`. Click `fireEvent.click(screen.getByRole('button', { name: 'Bộ lọc nâng cao' }))` rồi lấy `const advanced = document.querySelector('.tm-tasklist__filter-advanced') as HTMLElement` (đợi `findBy` nếu Popover mount async).
    - Assert `advanced.querySelectorAll('.ant-picker-range').length === 3`; với mỗi picker: `const col = picker.closest('.ant-col') as HTMLElement`, `expect(col.className).toContain('ant-col-24')`, `expect(col.className).not.toMatch(/ant-col-(sm|lg)-/)`; `new Set(...).size === 3`.
    - Với mỗi aria-label `['Lọc theo loại công việc', 'Lọc theo Ops Owner', 'Lọc theo BA', 'Lọc theo trạng thái Jira']`: `screen.getByLabelText(label).closest('.ant-col')` phải có `ant-col-sm-12` và không có `ant-col-lg-6`.
    - Assert 3 aria-label date picker cũ vẫn truy được: `'Khoảng thời gian kế hoạch thực hiện'`, `'Khoảng ngày có worklog'`, `'Khoảng hạn chót hoàn thành'`.
    - Nếu AntD Popover không mount `content` trong jsdom sau click, mock CHỈ `Popover` qua `vi.mock('../../ui', async (importOriginal) => ({ ...(await importOriginal()), Popover: ({ open, content, children }: any) => <>{children}{open ? content : null}</> }))`; KHÔNG mock `DateRangePicker`, `Row`, `Col`, `Select` — test phải thấy class grid thật của AntD. Không snapshot, không dependency mới.
  </action>
  <verify>
    <automated>npx vitest run src/components/tasks/__tests__/TaskFilterBar.test.tsx --bail=1 && npx tsc --noEmit && npx eslint src/components/tasks/TaskFilterBar.tsx src/components/tasks/__tests__/TaskFilterBar.test.tsx</automated>
  </verify>
  <done>3 range picker mỗi cái ở 1 `Col span={24}`, 4 select ở `Col xs={24} sm={12}`, aria-label giữ nguyên; test scoped xanh, tsc/eslint sạch với diff này; `git diff` chỉ 2 file trong files_modified. Không đụng CSS hay file worker khác.</done>
</task>

</tasks>

<threat_model>
## Trust Boundaries

| Boundary | Description |
|----------|-------------|
| Filter state (`TaskFilterState`) → `DateRangePicker` value/onChange | Date string do người dùng chọn; render qua AntD, không đưa vào HTML thô |
| `Popover` overlayStyle / aria-label | Chỉ style + nhãn tĩnh, không nhận dữ liệu bên ngoài |

## STRIDE Threat Register

| Threat ID | Category | Component | Disposition | Mitigation Plan |
|-----------|----------|-----------|-------------|-----------------|
| T-sro-01 | Tampering | `TaskFilterBar.tsx` date range onChange | mitigate | Giữ nguyên handler cũ: chỉ ghi `YYYY-MM-DD` đã format từ `Dayjs` vào state; không đổi nguồn dữ liệu, không `dangerouslySetInnerHTML`. |
| T-sro-02 | Denial of service (layout) | Popover 3 dòng range picker tại viewport hẹp | mitigate | maxWidth `min(560px, calc(100vw - 32px))` + `overflowY:'auto'` + maxHeight `min(80vh, 620px)` giữ overlay trong viewport; `Col span={24}` ngăn ép ô ngày. |
| T-sro-SC | Tampering | package installs | accept | Không cài package nào; không có artifact `[ASSUMED]`/`[SUS]`/`[SLOP]` cần checkpoint. |
</threat_model>

<verification>
Chạy scoped, TUYỆT ĐỐI không chạy full vitest suite (>1 tiếng):

1. `npx vitest run src/components/tasks/__tests__/TaskFilterBar.test.tsx --bail=1`
2. `npx tsc --noEmit` — chỉ xử lý lỗi do diff này sinh ra; bỏ qua lỗi của session song song.
3. `npx eslint src/components/tasks/TaskFilterBar.tsx src/components/tasks/__tests__/TaskFilterBar.test.tsx`
4. `git diff -- src/components/tasks/TaskFilterBar.tsx` — review: chỉ đổi prop 7 `<Col>` + `maxHeight`; mọi handler/aria-label/value giữ nguyên; không đụng `tasklist-workspace.css`.
5. `git status` — chỉ 2 file plan + artifact quick được phép thay đổi từ task này; file modify của worker khác (AI/docmedia/backupSchemas, v.v.) giữ nguyên, không add/commit.
6. Chrome verify do **orchestrator** thực hiện sau executor: mở task list → nút "Bộ lọc nâng cao"; tại 1280/768, light/dark: (a) 3 date picker mỗi cái một dòng full width, (b) chọn xong range thì `YYYY-MM-DD ~ YYYY-MM-DD` đọc trọn ở cả 2 ô, (c) 4 select vẫn gọn, popover cuộn được không cắt dòng cuối, (d) reset filter vẫn hoạt động.
7. Commit chỉ file trong `files_modified` + artifact `.planning/quick/261128-sro-.../`; không fetch/push, không branch/worktree mới.
</verification>

<success_criteria>
- 3 date range picker đứng riêng từng dòng, full width popover; giá trị chọn đọc trọn tại 1280/768.
- 4 select còn lại giữ grid `xs=24 sm=12`, popover không vượt viewport, dark/light đúng token cũ.
- Mọi aria-label, placeholder, format, handler lọc giữ nguyên; scoped test + tsc + eslint xanh; Chrome light/dark do orchestrator xác nhận.
- Zero CSS patch, zero file ngoài phạm vi, zero dependency, zero đụng session song song.
</success_criteria>

<output>
Tạo `.planning/quick/261128-sro-fix-task-filter-popover-range-picker-row/261128-sro-SUMMARY.md` khi thực hiện xong.
</output>
