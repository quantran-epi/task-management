# Báo cáo audit UI trực quan — 2026-11-28

Phạm vi: worker VISUAL UI AUDIT theo yêu cầu Telegram INBOX 951666372. Chỉ quan sát và ghi báo cáo; không sửa source, không commit, không gửi ảnh qua Telegram.

## Điều kiện audit

- Dev server: `http://localhost:5173/task-management/` (Vite chỉ listen IPv6 `[::1]:5173`, nên dùng `localhost`).
- Trình duyệt: Chrome thật qua Playwright `channel: 'chrome'`, context riêng, đóng browser sau mỗi script. Không dùng profile Chrome DevTools MCP đang bị chiếm.
- Viewport: 1280×900 light làm chính; 768×900 và 375×812 cho responsive; thêm một pass dark toggle ở 1280.
- Dữ liệu: phần lớn ở trạng thái rỗng/TaskMate mặc định. Không seed bằng raw IndexedDB; không tạo dữ liệu giả.
- Màn hình đã đi: landing/Tasks, Dashboard, Capacity Planner, Telegram, Analytics, Config Profiles, Docs Explorer, Systems Explorer, Quick Notes, dark toggle, + responsive Tasks/Profiles/Planner.
- Console: không có `pageerror`. Có warning deprecated của Ant Design 6 (`overlayStyle`, `destroyOnClose`, `popupClassName`, duplicate key `modal-holder`) — ghi nhận riêng, không xếp finding UI trực quan.

## Finding xếp hạng

### 1. warning — Shell Workbench bị ép/chồng ở tablet và phone

- Vị trí: mọi tab ở 768/375; rõ nhất Tasks, Profiles, Planner.
- `file:line`: `src/workbench/WorkbenchLayout.tsx:327-337` (root `100vw`/`100vh`, `overflow: hidden`), `:366-388` (left panel `minSize=14`, `maxSize=45`), `:393-449` (center `minSize=30`), `:452-477` (right panel `minSize=18`, `maxSize=50`). Tổng `minSize` ~62% trước khi trừ title bar/stripes.
- Quan sát:
  - 375: rail trái, editor giữa và panel phải bị ép vào cùng một dải hẹp; title bar/tab tràn; toolbar nút “Thêm” bị cắt; text wrap dữ dội; status bar gãy dòng. Profiles/Planner gần như không thao tác được.
  - 768: inspector phải của Profiles chồng/đẩy editor; field bị che. Tasks/Planner bị cắt ngang bên trong editor dù `document.scrollWidth === clientWidth`.
- Trục: layout/spacing, hierarchy, responsive, accessibility (mục tiêu chạm bị ép).
- Ghi chú: CLAUDE.md xác định Tauri desktop là runtime duy nhất hiện tại, nên xếp `warning`, không `critical`. Nếu vẫn giữ nhãn responsive/tablet/phone thì nâng lên `critical`.
- Ảnh: `.planning/quick/261128-ui-audit/responsive-tasks-375.png`, `.planning/quick/261128-ui-audit/responsive-profiles-768.png`, `.planning/quick/261128-ui-audit/responsive-profiles-375.png`, `.planning/quick/261128-ui-audit/responsive-planner-375.png`.
- Hướng xử lý: breakpoint Ẩn/collapse rail và inspector thành drawer; nới `minSize` center; cho phép editor cuộn ngang có chủ đích thay vì bị shell ép.

### 2. warning — Profiles để raw JSON ở field cài đặt trên tab “Cơ bản”

- `file:line`: `src/views/ConfigProfilesView.tsx:505-524` (`TextArea rows={6}` cho `notification_settings` và `system_type_options`).
- Quan sát: UI hiện nguyên chuỗi JSON, ví dụ `{ "browserNotificationsEnabled": false, ... }`, ngay trong luồng chỉnh sửa profile. Panel preview bên phải cũng dài/wrap khó đọc. Điều này lệch `references/profile-authoring-review.md` của skill `sketch-findings-task-management`: field binding nên dùng control có cấu trúc + badge ngắn `theo máy` / `secret — để trống`.
- Trục: consistency, hierarchy, layout/spacing, accessibility (đọc/hiểu field).
- Đúng và cần giữ: `aria-label` có trên TextArea; JSON validation có inline `role="alert"`; 3 checkbox rà soát không chặn Export.
- Ảnh: `.planning/quick/261128-ui-audit/tour-profiles-1280-light.png`, `.planning/quick/261128-ui-audit/tour-dark-toggle-1280-light.png`, `.planning/quick/261128-ui-audit/responsive-profiles-768.png`.
- Hướng xử lý: thay TextArea bằng control có cấu trúc theo shape đã biết; giữ JSON nâng cao vào drawer riêng nếu cần.

### 3. warning — Tasks lộ hint developer-facing và overflow cột không có affordance rõ

- `file:line`: `src/components/tasks/TaskTable.tsx:869` (chuỗi `Sticky header · keyboard nav · testid giữ nguyên`), `:874-877` (`Table` với `scroll={{ x: 'max-content' }}`, sticky header).
- Quan sát: dòng hint kỹ thuật hiển thị ngay dưới toolbar, không phải nội dung cho người dùng. Bảng chỉ thấy vài cột đầu ở 1280; các cột sau nằm ngoài vùng nhìn và phụ thuộc scroll ngang. 768 càng bị cắt.
- Trục: hierarchy, consistency, layout/spacing, accessibility (khám phá cột bằng bàn phím/chuột).
- Ảnh: `.planning/quick/261128-ui-audit/probe-landing-1280-light.png`, `.planning/quick/261128-ui-audit/responsive-tasks-768.png`.
- Chưa khẳng định: nghi vấn “header nhân đôi” trong body text chưa verify được bằng DOM; không đưa vào finding.
- Hướng xử lý: bỏ hint hoặc chuyển thành tooltip/tài liệu nội bộ; thêm affordance/scroll hint cho cột ngoài màn hình.

### 4. warning — Planner cắt card ngày cuối và để khoảng trống dọc lớn

- Vị trí: tab Capacity Planner → grid 7 ngày; rõ ở cạnh phải 1280 và dải hẹp 375.
- Quan sát: card ngày cuối bị cắt chữ (`Sức c...`, `Con...`). Grid card cao nhưng empty state nhỏ giữa, phần dưới để trống lớn; mật độ thông tin không đều.
- Trục: layout/spacing, hierarchy, responsive.
- Ảnh: `.planning/quick/261128-ui-audit/tour-planner-1280-light.png`, `.planning/quick/261128-ui-audit/responsive-planner-375.png`.
- Hướng xử lý: đảm bảo card cuối có min-width/overflow rõ; cố định chiều cao grid hoặc đưa empty state thành trạng thái trung tâm có chủ đích.

### 5. nit — Analytics thiếu nhất quán chiều rộng card

- Vị trí: tab Analytics → hàng card tổng quan.
- Quan sát: card 1 ~520px, card 2 ~360px, card 3 full width ~900px trên cùng một viewport 1280; không tạo thành grid rõ ràng. Illustration empty state lặp lại giữa các card.
- Trục: consistency, layout/spacing, hierarchy.
- Ảnh: `.planning/quick/261128-ui-audit/tour-analytics-1280-light.png`.
- Hướng xử lý: dùng grid đều hoặc phân hạng rõ ràng (KPI chính vs phụ) thay vì width tự nhiên.

### 6. nit — Telegram trộn ngôn ngữ trong cùng trạng thái

- Vị trí: tab Telegram → vùng monitor/status.
- Quan sát: “No data”, “Live Monitor”, “Đã dừng (Stopped)” xuất hiện cùng lúc trong UI chủ yếu tiếng Việt.
- Trục: consistency, hierarchy.
- Ảnh: `.planning/quick/261128-ui-audit/tour-telegram-1280-light.png`.
- Hướng xử lý: thống nhất tiếng Việt; nếu giữ thuật ngữ kỹ thuật thì dùng một cặp nhãn nhất quán.

### 7. nit — Tiêu đề editor tab bị rút gọn quá đà

- Vị trí: editor tab bar sau khi mở nhiều tab ở 1280.
- Quan sát: `Cap...`, `Das...`, `Tele...`, `Anal...` làm mất ngữ cảnh điều hướng. Tooltip có giúp ích nhưng không thay được nhãn tab.
- Trục: hierarchy, accessibility (nhận diện mục tiêu).
- Ảnh: `.planning/quick/261128-ui-audit/tour-profiles-1280-light.png`, `.planning/quick/261128-ui-audit/tour-dark-toggle-1280-light.png`.
- Hướng xử lý: ưu tiên width tối thiểu cho tab active, rút gọn bằng icon + text ngắn có ý nghĩa, hoặc overflow menu cho tab phụ.

## Đã kiểm tra nhưng KHÔNG tính finding

- Tooltip “dính” trên tab bar: artifact do chuột còn nằm trên nút lúc screenshot. Script `sticky.mjs` xác nhận sau khi di chuột tooltip có class `ant-tooltip-hidden` và rect = 0.
- Dark mode: toggle hoạt động; tương phản tổng thể ổn; alert vàng vẫn đọc được; accent/tab selected rõ. Không có finding dark riêng.
- Docs Explorer / Systems Explorer / Quick Notes: empty state và CTA cơ bản rõ ràng; Quick Notes dùng được. Bị ảnh hưởng bởi finding 1 khi mở panel phải ở 768/375.
- Console warning Ant Design 6: là nợ deprecated API, không phải lỗi UI trực quan trong tour này.

## Ảnh nên gửi điều phối (tối đa 5)

1. `.planning/quick/261128-ui-audit/responsive-tasks-375.png` + `.planning/quick/261128-ui-audit/responsive-profiles-768.png` — finding 1.
2. `.planning/quick/261128-ui-audit/tour-profiles-1280-light.png` — finding 2.
3. `.planning/quick/261128-ui-audit/probe-landing-1280-light.png` — finding 3.
4. `.planning/quick/261128-ui-audit/tour-planner-1280-light.png` — finding 4.
5. `.planning/quick/261128-ui-audit/tour-analytics-1280-light.png` — finding 5.

Không gửi ảnh qua Telegram. Điều phối quyết định có chuyển ảnh cho sếp hay không.

## Phạm vi chưa phủ / đề xuất follow-up

- Chưa mở từng modal tạo/sửa Task, CR, Milestone, Project, Settings/AI drawer sâu; phần lớn dữ liệu rỗng nên chưa thấy trạng thái có dữ liệu thật.
- Chưa kiểm chứng keyboard toàn luồng và screen reader; mới kiểm tra nhãn điều hướng, focus/tooltip cơ bản và tương phản bằng mắt.
- Nếu điều phối muốn audit vòng 2, nên seed qua UI hợp lệ: vài project/task có dữ liệu, 1 CR detail, 1 docs set có document, rồi chạy lại 1280 light/dark + 768.
