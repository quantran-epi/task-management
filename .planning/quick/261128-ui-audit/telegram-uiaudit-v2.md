# Báo cáo audit UI trực quan v2 — 2026-11-28

Phạm vi: worker AUDIT V2 theo yêu cầu điều phối `task-management-52` (Telegram `INBOX 951666379`: “Ok đi lại đi”). Chỉ quan sát, thao tác qua UI và ghi báo cáo. Không sửa source, không commit, không chạy full suite, không gửi Telegram.

## Điều kiện audit

- Dev server `http://localhost:5173/task-management/`, phản hồi 200.
- Chrome thật qua Playwright `channel: 'chrome'`, `headless: true`; context/profile tạm riêng `/tmp/uiaudit-v2/*`, đóng sau mỗi script. Không dùng Chrome DevTools MCP đang bị session khác chiếm.
- Viewport chính 1440×900 (nội dung 1280) light; thêm 768×900, 375×812 và một pass dark.
- Dữ liệu tạo QUA UI hợp lệ, không raw IndexedDB, không seed giả:
  - Systems: `Core Banking` / `CORE` (LOGICAL_GROUP), `Payment Gateway` / `PAY-GW`, `Payment API` / `PAY-API` (subsystem của Core Banking).
  - CR: `CR-AUDIT-050` — “Audit V2 — Thanh toán nội bộ”, NEW_FEATURE, target `Payment API`, Open.
  - Tasks trong CR: “Rà soát luồng thanh toán” ~2h, “Đối soát báo cáo” ~3h, “Kiểm tra unit test” ~1h30m, cộng 1 task từ luồng “Thêm tác vụ”.
  - Docs: folder `Audit V2 Docs`, doc “Tài liệu mới”, autosave báo “Đã lưu lúc...”.
  - Profile draft mới từ cấu hình mặc định; allocation 1h trong Task drawer; feasibility áp dụng “Đã phân bổ thành công 3h qua 5 ngày”.
- Console: không `pageerror`. Có warning deprecated Ant Design 6 (`overlayStyle`, `destroyOnClose`, `popupClassName`, duplicate key `modal-holder`, `Space direction`, `Input addonAfter`) — ghi nhận là nợ kỹ thuật, không xếp finding UI trực quan.
- Ảnh nội bộ: `.planning/quick/261128-ui-audit/v2/`.

## Màn hình / control đã đi

- **Tasks**: `Tự động phân bổ`, `Thêm nhanh tác vụ` (CR/Subsystem/Loại công việc, cú pháp `~2h`, Enter/ nút `.tm-tasklist__quickadd-submit`), search, advanced filter, column popover, sort, phân trang “1-3 / 3 tác vụ”, checkbox batch, mở Task drawer qua tên task, tab Chi tiết/Lịch sử/Ghi chú/Biểu đồ, inline “Thêm phân bổ”, FeasibilityModal + “Áp dụng phân bổ”, modal chọn tác vụ.
- **Planner**: Segmented `Kế hoạch`/`Thực tế`, switch `Hiện tác vụ hoàn thành`, `Phân bổ tác vụ`, `Tự động phân bổ`, `Cài đặt công suất`, capacity override, allocation modal theo ngày, toast phân bổ.
- **CR Explorer / CR detail**: mở modal tạo 12 field, TreeSelect target, lỗi lưu, chi tiết `CR-AUDIT-050`, statistics 4 task/6h30m, tab, `Thêm tác vụ`, `Sửa`, confirm `Xóa vĩnh viễn` (nội dung nêu rõ 4 task bị xóa; đã Hủy), task table/status, nhắc nhở/links/mốc/ghi chú.
- **Docs**: Explorer, tạo folder, tạo doc, editor + preview, autosave, `render`.
- **Systems**: tạo group/subsystem, mở chi tiết `Core Banking`.
- **Analytics**: range/chart/card, trạng thái có dữ liệu task.
- **Profiles**: `Cấu hình cho người khác`, draft mới, tab Cơ bản/Nâng cao, checkbox, TextArea structured, preview JSON.
- **Telegram**: monitor, cấu hình bot, trạng thái “Đã dừng (Stopped)”, filter All/Due/Overload/Stale/Reminders.
- **Settings / AI**: tab `Sao lưu & Dữ liệu` (export JSON, import dropzone ≤50MB, GitHub sync, SQLite local, storage 87.8 KB / 10.0 GB, chế độ Best-effort, Khu vực nguy hiểm), AI Assistant, Tool Explorer, Quick Notes, Dashboard, notifications panel (overload 2026-11-28), dark toggle.
- Responsive: Tasks/Planner/Profiles ở 1280/768/375.

## Finding xếp hạng

### 1. warning cao — CR cho chọn parent system rồi lưu thất bại với toast chung, mất dữ liệu form

- `file:line`: `src/components/changeRequests/ChangeRequestModal.tsx:180-216` (payload `targets`, `onSave`), `src/views/ChangeRequestsView.tsx:83-92` (catch → `message.error('Không thể lưu Change Request')`), `src/db/repositories/changeRequestRepo.ts:16-27` (chỉ chấp nhận `isSubsystem`), `src/validation/schemas.ts` (`CrTargetSchema` không refine theo loại hệ thống).
- Luồng đã tái hiện: Systems Explorer → CR Explorer → modal tạo CR → TreeSelect chọn `Core Banking[CORE]` (LOGICAL_GROUP) → form validate OK → submit → toast “Không thể lưu Change Request”, modal đóng, mất toàn bộ input. Nguyên nhân thật “Chỉ được gắn subsystem vào CR” bị swallow. Chỉ sau khi tạo subsystem `Payment API` qua UI thì lưu CR mới thành công.
- Trục: correctness cảm nhận người dùng, hierarchy, error recovery, consistency.
- Hướng xử lý: lọc/limit TreeSelect chỉ subsystem hoặc inline error ngay field `targets`; giữ modal mở và hiển thị lý do cụ thể khi repo reject.
- Ảnh: `v2-02-cr-modal-filled.png`, `v2-03-cr-created.png`.

### 2. warning — Profiles để raw JSON trên tab “Cơ bản”, preview dài và chồng ở khung nhỏ

- `file:line`: `src/views/ConfigProfilesView.tsx:84-90` (structured keys), `:510-524` (`TextArea rows={6}` cho `notification_settings`, `system_type_options`), `:739-740`.
- Quan sát: field hiện nguyên `{...}` / `[` thay vì control có cấu trúc; panel preview JSON dài, wrap, dễ bị inspector phải che ở 768/375. `aria-label` và inline `role="alert"` khi parse lỗi có sẵn — cần giữ.
- Trục: consistency, hierarchy, layout/spacing, accessibility (đọc/hiểu field).
- Ảnh: `v2-35-profile-new.png`, `v2-42-profiles-768.png`, `v2-42-profiles-375.png`.

### 3. warning — Shell Workbench ép/chồng ở tablet/phone dù đã có dữ liệu thật

- `file:line`: `src/workbench/WorkbenchLayout.tsx:332-335` (`100vw`, `overflow: hidden`), `:370` (left `minSize=14`), `:393` (center `minSize=30`), `:459` (right `minSize=18`).
- Với 3 task/1 CR/1 doc thật: 375 chỉ dùng được nửa trái, rail/toolbar/tab bị ép, panel phải dư hoặc che; 768 inspector Profiles đẩy editor, field và preview chồng. `document.scrollWidth === clientWidth` nhưng nội dung bên trong vẫn bị cắt.
- Trục: responsive, layout/spacing, hierarchy, accessibility (mục tiêu chạm bị ép).
- Ghi chú: CLAUDE.md xác định Tauri desktop là runtime duy nhất hiện tại nên xếp warning, không critical. Nếu vẫn giữ nhãn responsive/tablet/phone thì nâng cấp.
- Ảnh: `v2-41-planner-375.png`, `v2-42-profiles-375.png`, `v2-40-tasks-375.png`, `v2-42-profiles-768.png`.

### 4. warning — Tasks lộ hint developer-facing và cột ngoài màn hình không có affordance

- `file:line`: `src/components/tasks/TaskTable.tsx:869` (`Sticky header · keyboard nav · testid giữ nguyên`), `:874-877` (`scroll={{ x: 'max-content' }}`, sticky header).
- Vẫn hiện ngay dưới toolbar với 4 task thật. Bảng chỉ thấy vài cột đầu; cột sau cần scroll ngang, không có gợi ý trực quan rõ.
- Trục: hierarchy, consistency, layout/spacing, accessibility (khám phá cột).
- Ảnh: `v2-10-tasks-table.png`, `v2-12-advanced-filter.png`.

### 5. warning nhẹ — Planner cắt card ngày cuối, empty state để khoảng dọc lớn

- 1280: card T6/T7 bị cắt ngay cạnh phải (`Sức c...`, `Con...`). 375: dải khung dùng được hẹp, bên phải blank lớn; empty state nhỏ giữa card cao.
- Trục: layout/spacing, hierarchy, responsive.
- Ảnh: `v2-21-planner.png`, `v2-41-planner-1280.png`, `v2-41-planner-375.png`.

### 6. nit — Telegram trộn ngôn ngữ trong cùng trạng thái

- “Live Monitor”, “No data”, “Đã dừng (Stopped)” và “All/Due/Overload/Stale/Reminders” cùng nội dung tiếng Việt.
- Ảnh: `v2-28-telegram-bot-config.png`, `v2-43-notifications.png`.

### 7. nit — Feasibility placeholder đọc nhầm thành “Không giới hạn h”

- `file:line`: `src/components/planner/FeasibilityModal.tsx:405-420`: placeholder “Không giới hạn” + `suffix="h"` trên cùng `InputNumber`.
- Ảnh: `v2-20-feasibility-detail.png`.

## Đã kiểm tra nhưng KHÔNG tính finding

- Quick add chấp nhận `~2h` / `~1h30m`; gõ “2h” không tạo task là đúng parser, không phải bug.
- Feasibility “Áp dụng phân bổ” hoạt động, toast đúng số giờ/ngày.
- CR detail: `Xóa vĩnh viễn` mở confirm nêu rõ số task/lịch sử bị xóa; đã bấm Hủy, không xóa dữ liệu audit.
- Docs folder/doc, autosave, editor/preview; Analytics range; Settings backup/import dropzone/GitHub sync/storage; notification overload; dark toggle: hoạt động ở mức quan sát; không finding riêng ngoài các mục trên.
- Tooltip đen che screenshot là artifact do chuột còn nằm trên control; đã di chuột ra vùng trống và chụp lại.
- Warning deprecated Ant Design 6 là nợ kỹ thuật, không phải lỗi UI trực quan trong audit này.

## Ảnh nên gửi sếp (tối đa 5)

1. `.planning/quick/261128-ui-audit/v2/v2-02-cr-modal-filled.png` — finding 1.
2. `.planning/quick/261128-ui-audit/v2/v2-35-profile-new.png` — finding 2.
3. `.planning/quick/261128-ui-audit/v2/v2-41-planner-375.png` — finding 3 (cộng finding 5).
4. `.planning/quick/261128-ui-audit/v2/v2-10-tasks-table.png` — finding 4.
5. `.planning/quick/261128-ui-audit/v2/v2-21-planner.png` — finding 5.

Không tự gửi Telegram. Điều phối quyết định có chuyển ảnh cho sếp hay không.

## Phạm vi chưa phủ

- Chưa audit keyboard full-flow và screen reader thực sự; mới kiểm tra label/focus/tooltip cơ bản và tương phản bằng mắt.
- Chưa kiểm tra từng nhánh import backup có confirmation thật với file ngoài; chỉ quan sát dropzone và các control Settings.
