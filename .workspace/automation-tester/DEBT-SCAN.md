# DEBT-SCAN — đo nợ test (read-only)

- Rev export: **`beba714c`** (không phải `98df5a27` — `git diff beba714c..98df5a27` chỉ đổi 10 file `tests/components/settings/*` + 3 file `.workspace/coordinator/*`, không chạm 4 cụm còn lại)
- Export: `git archive beba714c -- src tests public index.html package.json vite.config.ts tsconfig.json eslint.config.mjs src-tauri` → `/tmp/debt`, `node_modules` hardlink, config ngoài cây `vitest.debt.config.mts` (jsdom, `fileParallelism: false`, `testTimeout: 15000`)
- Không sửa file nào trong repo. Chạy từng cụm, `--reporter=json`.

## Bảng tổng

| cụm | fail | ghi chú |
|---|---|---|
| 1. `tests/views tests/workbench tests/hooks` | 35 / 260 | 32 stale-pin, 2 harness, 1 race — **0 bug thật** (chi tiết: `cluster1-debt.md`) |
| 2. `tests/components` | 25 / 491 ngoài `settings/` | + 11 fail trong `settings/` (ngoài phạm vi — Task 3.7 đang sửa) |
| 3. `tests/db tests/migrations.test.tsx tests/db.test.ts` | 1 / 271 | chỉ `schemaV15Migration` |
| 4. `tests/services` (trừ office/backup/dlp/chatDlp/teamDlpGate) | 8 / 1137 | dồn 1 file `aiOrchestratorLoop.test.ts` |

## Cụm 1 — 35 fail / 225 pass

| file | n | phân loại | nguyên nhân 1 dòng |
|---|---|---|---|
| `tests/views/TeamWorkspaceView.test.tsx` | 6 | stale-pin | `team-header-settings` không còn trong `src` (header nay dùng `team-header-more` + menu) |
| | 2 | stale-pin | seed tạo lead thứ 2 ⇒ ném `LEAD_CAP_MESSAGE` "Đã có 1 lead AI (1 ghế director)…" |
| | 2 | stale-pin | `member-usage-*` nay render `${used} / ${granted}` không còn `· 75%` |
| | 1 | stale-pin | `[aria-label="ước lượng"]` không còn trong `TeamSidebar.tsx` |
| | 1 | stale-pin | text thật là "Lưu cài đặt nhóm", test tìm đúng "Lưu cài đặt" |
| | 1 | stale-pin | source-pin `EditorArea.tsx` đòi `<AiOfficeView {...dbProp} />` — route này đã gỡ |
| `tests/views/ChangeRequestDetailView.test.tsx` | 3 | stale-pin | `cr-detail-link-url` nằm trong Modal, test chờ nó ngay sau render |
| | 3 | harness | `fireEvent.change` trên `null`: test `querySelector('input')` trên chính element mang testid |
| | 1 | stale-pin | link render không còn `role=button` tên `/Spec/` |
| | 1 | có-vẻ-là-bug-thật | `GHI CHÚ` = 0 dù seed 2 `notes` (`entityType:'cr'`); `crNotesCount` query `.where('entityId')` — cần soi riêng |
| `tests/views/ConfigProfilesView.test.tsx` | 5 | stale-pin | Ghost Dev section + `claudePath`/`concurrency cap` đã bị ẩn khỏi UI ở `d71cd62a` |
| `tests/views/SettingsView.test.tsx` | 3 | stale-pin | tab/card Ghost Dev đổi cấu trúc nhóm; "Xem trước & Xác nhận Khôi phục" không tìm thấy |
| `tests/views/NotesView.test.tsx` | 1 | harness | `useMessage()` cần `<App>` holder, test render `NotesView` trần ⇒ toast không xuất hiện |
| `tests/views/PlannerView.test.tsx` | 1 | harness | `getByText('Wireframe Dashboard')` khớp nhiều node |
| | 1 | stale-pin | `minmax(230px,1fr)` nay ở CSS class `.tm-planner-grid`, test đọc inline `style` |
| `tests/workbench/CRExplorer.test.tsx` | 3 | stale-pin | task nay nằm dưới node mốc ("Chưa gán mốc"), test chỉ expand 1 cấp CR |

**Tổng phân loại cụm 1:** stale-pin 32, harness 2, race 1, bug thật 0.

> Xác nhận race: `vitest run tests/views/ChangeRequestDetailView.test.tsx -t "renders a stats strip"` trên cây sạch → **1 passed | 25 skipped**. Case `GHI CHÚ` chỉ đỏ khi chạy sau case khác ⇒ `crNotesCount` (`useLiveQuery`) chưa settle, không phải lỗi query.
> `NotesView` probe A/B: không holder → clipboard 1 call, **không toast**; có holder → clipboard 1 call, **có toast**. ⇒ harness.
> Cap `MAX_LEADS` **đã có test khoá** ở `tests/services/ai/office/aiOfficeRepo.test.ts:455` ("keeps one director seat: a second lead is refused"). 2 case `TeamWorkspaceView` đỏ là fixture sai, không phải lỗ hổng test.
> Chi tiết: [cluster1-debt.md](cluster1-debt.md)

## Cụm 2 — 25 fail / 466 pass ngoài `settings/` (thô: 36/580, gồm 11 fail trong `settings/`)

| file | n | phân loại | nguyên nhân 1 dòng |
|---|---|---|---|
| `tests/components/tasks/TaskTable.test.tsx` | 5 | stale-pin | cột đổi tên "Tên tác vụ · CR · Mốc"; nút cột nay là `aria-label` trên icon, không có chữ "Cột hiển thị" bấm được |
| `tests/components/InlineControls.test.tsx` | 3 | harness | `vi.fn()` callback 0 call — component dùng `message` ngoài `<App>` (mẫu chung, chưa xác minh từng case) |
| `tests/components/TaskDrawerWorkSessions.test.tsx` | 3 | harness | tab "Lịch sử làm việc" không render nội dung — thiếu provider/holder trong `renderDrawer` |
| `tests/components/QuickAddBar.test.tsx` | 2 | harness | `onTaskCreated` 0 call; `handleSubmit` thoát sớm ở `!crId`/`createTask` lỗi |
| `tests/components/common/QuickReminderModal.test.tsx` | 2 | harness | `vi.fn()` không được gọi |
| `tests/components/ai/office/TeamWorkspaceSteer.test.tsx` | 2 | stale-pin | callback nay nhận 2 tham số `(text, [])`, test so `toHaveBeenCalledWith('…')` đúng 1 |
| `tests/components/AllocationModal.test.tsx` | 1 | harness | `vi.fn()` 0 call |
| `tests/components/FeasibilityModal.test.tsx` | 1 | harness | `vi.fn()` 0 call |
| `tests/components/TaskDrawer.test.tsx` | 1 | harness | `Test timed out in 90000ms` |
| `tests/components/TaskDrawerAndQuickAdd.test.tsx` | 1 | harness | `ObjectContaining` 0 call — cùng gốc thiếu `<App>` holder |
| `tests/components/DayColumnHeader.test.tsx` | 1 | stale-pin | `minHeight: 142px` nay nằm trong CSS class, không inline |
| `tests/components/changeRequests/ChangeRequestsView.test.tsx` | 1 | stale-pin | "SC-AUTH-API" không còn render (cùng gốc CRExplorer node mốc) |
| `tests/components/tasks/CreateJiraIssueModal.test.tsx` | 1 | harness | `onSuccess` 0 call — `message` ngoài `<App>` ném trong `handleSubmit` |
| `tests/components/ai/office/TeamWorkspaceActivityRail.test.tsx` | 1 | stale-pin | regex đòi `defaultSize="28%"`, src nay `defaultSize={300}` |

**Tổng cụm 2 (ngoài settings):** harness 12, stale-pin 13, có-vẻ-là-bug-thật 0.

## Cụm 3 — 1 fail / 270 pass

| file | n | phân loại | nguyên nhân 1 dòng |
|---|---|---|---|
| `tests/db/schemaV15Migration.test.ts` | 1 | stale-pin | `SystemInputSchema` đổi từ enum sang regex `^[A-Z][A-Z0-9_]*$` ở `99b295a7`; `'INVALID_TYPE'` nay hợp lệ nên không throw |

Cụm còn lại (`tests/db/*` 270 pass, gồm `tableListParity` có `src-tauri`): 0 fail.

## Cụm 4 — 8 fail / 1129 pass

| file | n | phân loại | nguyên nhân 1 dòng |
|---|---|---|---|
| `tests/services/ai/aiOrchestratorLoop.test.ts` | 3 | stale-pin | helper `setupProviderPath('fallback')` vẫn mock "fallback stream ném lỗi rồi chạy lại không tools"; app đã bỏ fallback đó ở `0f58b370` (261128-09x) ⇒ lỗi được ném thẳng |
| | 5 | stale-pin | `executeToolFn`/`onMutationCheck` nay nhận thêm tham số (`(name,args,db,signal,undefined,callId)`); test so `toHaveBeenCalledWith` đúng arity cũ ⇒ lệch đuôi `…(2)`/`…(3)` |

## Xác minh thêm (không đoán suông)

- `QuickAddBar` lỗi `onTaskCreated` 0 call là **thiếu `<App>`**, không phải seed, không phải bug app. Probe A/B cùng fixture: không holder `cb=0, tasks=1`; có holder `cb=1, tasks=1`. Task vẫn được tạo; `message.success(...)` (`QuickAddBar.tsx:90`) ném `m.success is not a function` ngay trước `onTaskCreated?.(created)` ở `:91`.
- `useMessage()` ngoài `<App>` trả `message = {}` ⇒ `m.success is not a function`; 6 file còn lại trong cụm 2 render component dùng `useMessage` mà không bọc holder (AllocationModal, FeasibilityModal, InlineControls, QuickReminderModal, CreateJiraIssueModal, TaskDrawerWorkSessions) ⇒ nhóm "0 call" đó cũng là **harness**.

## Đối chiếu sau khi sửa (Task 3.14)

Export mới từ **`4b2ac6b6`** (HEAD lúc đo, gồm `81ff7418` + `fe842bd6`).

| lệnh | kết quả | so với bảng gốc |
|---|---|---|
| `tests/services/ai/aiOrchestratorLoop.test.ts` + `tests/db/schemaV15Migration.test.ts` | **47 passed / 0 failed** (2 file) | cụm 4 (8 fail) + cụm 3 (1 fail) ⇒ **0 fail**. Khớp kỳ vọng. |
| `tests/views/ChangeRequestDetailView.test.tsx` | **8 failed / 18 passed / 26** | vẫn **8**, không đổi — file test + `src/views/ChangeRequestDetailView.tsx` chưa bị sửa (`git diff beba714c HEAD` rỗng cho cả 2; lần chạm cuối `5244a3c6`). Task 3.12 chưa xong. |

8 case CR detail còn đỏ gồm cả `renders a stats strip…` — chạy **riêng lẻ** đã xanh (mục (a) `cluster1-debt.md`) nhưng chạy **cả file** vẫn đỏ ⇒ race chưa được sửa trong file test, đúng như trạng thái "worker đang sửa 3.12".

Không chạy cụm khác. Export `/tmp/debt` đã xoá; `df -h /`: **4.1Gi trống (98% dùng)**.
