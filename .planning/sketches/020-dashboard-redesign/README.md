---
sketch: 020
name: dashboard-redesign
question: "Redesign màn hình Bảng tổng quan TaskMate — cấu trúc nào trả lời nhanh 'hôm nay làm gì' và 'có quá tải không' mà vẫn giữ được dữ liệu forecast?"
winner: null
tags: [dashboard, forecast, capacity, triage, workbench, ant-design]
---

# Sketch 020: Dashboard Redesign

## Design Question
`DashboardView.tsx` hiện xếp `TodaySummaryCard` + `AttentionTodayList` + `WorkloadForecast` theo 3 tầng dọc, dễ trở thành một trang cuộn dài các card tiêu đề. Sketch này thử 3 cách tổng hợp lại: command center, timeline tuần, và triage tối giản.

## How to View
`open .planning/sketches/020-dashboard-redesign/index.html`

Bấm KPI, task, ô timeline, ô heatmap để xem feedback; toolbar góc_right đổi Light/Dark, viewport 375/768/1280, Reset, annotation.

## Variants
- **A: Command Center** — 4 KPI tile (cần xử lý / giờ đã phân bổ / tiến độ tuần / mốc sắp tới) + focus queue 5 task + capacity gauge 13.5h / 8h kèm mini-bar 7 ngày. Giữ đủ tín hiệu của 3 card hiện tại nhưng nén thành 2 cột.
- **B: Weekly Timeline** — Lưới 7 ngày × 5 task, mỗi ô là pill màu theo project; cột giờ đỏ báo quá tải; heatmap 14 ngày bên dưới. Ưu tiên nhìn phân bổ theo thời gian hơn là danh sách.
- **C: Minimal Triage** — Bỏ KPI/gauge, chỉ một queue xếp hạng kèm lý do ("⚠ Quá hạn · Hôm nay") + sidebar hành động nhanh (Phân bổ / Dời sang T7 / Mở Planner). Mật độ cao nhất, ít màu nhất.

## What to Look For
- Ở 375px A có giữ được KPI 2×2 và focus row không tràn không; B có cuộn ngang lưới 800px mượt không; C có đọc được lý do quá hạn không.
- Dark mode: gauge, pill project, tag danger/ok có chói hoặc lẫn vào nền không.
- Dữ liệu mẫu dùng project/milestone/task thật (`CR-12 · TaskMate v1.6`, `M1 · Auth & Backup`, `Review API contract cho CR-12`, capacity 8h/ngày) — có đủ để quyết định không cần mở drawer?
- Màu biểu đồ categorical theo thứ tự đã validate `#2f62d8 → #13c2c2 → #7a52c7`; dark dùng bước `#5b8def → #17a5a5 → #8964d4`. Không dùng `#c54e58` làm series (đỏ là status, riêng).

## Data mẫu
5 task, 3 project, 3 milestone, capacity 8h/ngày T2–T6, 2h T7, 0h CN = 42h/tuần. 13.5h đã gán hôm 28/11 → gauge báo vượt 5.5h.

## Constraints giữ nguyên khi implementation
Không đổi hook `useDashboardForecast`, không đổi `onDateClick/horizon`, không bỏ TaskDrawer. Sketch là mockup throwaway — không sửa `src/`.
