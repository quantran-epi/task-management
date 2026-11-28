---
sketch: 021
name: analytics-redesign
question: "Redesign trang Thống kê hiệu suất — insight-first, table-first hay goal/velocity trend giúp nhận ra vấn đề ước tính nhanh nhất?"
winner: null
tags: [analytics, charts, svg, cohort, velocity, heatmap, aging, bias, ant-design]
---

# Sketch 021: Analytics Redesign

## Design Question
`AnalyticsView.tsx` hiện xếp 4 card rời rạc: Estimate vs Actual, Work type breakdown, Accuracy, Heatmap — thiếu một câu trả lời duy nhất cho "tôi cần sửa gì?". Sketch này thử ba cách cấu trúc lại thông tin đó, dùng CSS/SVG thuần không thư viện chart.

## How to View
`open .planning/sketches/021-analytics-redesign/index.html`

Hover vào điểm/ô trên chart để xem tooltip; đổi period 7/14/30/all; toolbar góc phải đổi Light/Dark, viewport 375/768/1280, "Table view" nhảy thẳng variant B, annotation.

## Variants
- **A: Insight First** — Hero headline "+13% thời gian thực tế vượt ước tính" + 3 insight card + biểu đồ đường 2 series (Ước tính / Thực tế) + bar phân bố 4 work type. Dẫn bằng kết luận, chart làm bằng chứng.
- **B: Table First** — Bảng 7 cohort (project / milestone / work type) với estimate, actual, chênh lệch, accuracy, sparkline 7 ngày, tag "Ổn / Cần review". Quét theo nhóm để tìm nguồn lệch.
- **C: Goal / Velocity** — 3 thanh mục tiêu (task/tuần, giờ focus/ngày, accuracy) + đường velocity 7 ngày so với capacity 8h. Đo tiến bộ thay vì chỉ đo lệch quá khứ.
- **D: A+ Insight First Extended** — giữ nguyên hero của A (dễ so sánh) + 7 option chart bật/tắt độc lập bằng chip. Mỗi card có axis label, tooltip hover, legend, và một dòng "tại sao hữu ích". Toolbar `State: data/empty/error` để cycle empty/error. Chụp ảnh toàn tab D là đủ để duyệt từng option. Không tạo sketch 022 riêng — đây là refinement trực tiếp của A.

### 7 option chart trong tab D (để sếp duyệt từng cái)

| # | Chart | Hữu ích vì | Dữ liệu thật cần |
|---|-------|-----------|------------------|
| 1 | Estimate vs Actual theo ngày + rolling accuracy 7 ngày | Xem lệch theo ngày **và** xu hướng accuracy; biết mình đang sửa ước tính hay đang xấu đi. Đường liền=ước, đứt=thực, xanh=accuracy — legend giải thích rõ. | `workSessions`, `tasks.estimatedMinutes/actualMinutes` |
| 2 | Capacity utilization heatmap 4 tuần × 7 ngày | Phát hiện quá tải **lặp lại cùng thứ**; chặn trước khi xếp việc tuần sau. Dùng sequential 1 hue, không rainbow. | `workSessions.startTime/duration`, `capacityOverrides` |
| 3 | Velocity vs target theo tuần (line + target 64h) | Đo nhịp giao việc so với mục tiêu, không chỉ lỗi từng task. Target là đường gạch đứt có label. | tổng actualMinutes theo tuần, target từ capacityRule |
| 4 | Task age / overdue aging (stacked bar 0–3 / 4–7 / >7 ngày) | Task già là rủi ro bị quên — quét theo project để dọn. Dùng màu status cho bucket >7d, có icon/label đi kèm. | `tasks.createdAt`, `status`, `completedAt` |
| 5 | Work type mix (donut + legend số giờ & %) | Kiểm tra mất cân bằng build vs review. Đã có breakdown ở A, nhưng dạng donut + legend đọc tỷ lệ nhanh hơn. | `tasks.workType`, `workSessions` |
| 6 | Estimation bias theo project/milestone (diverging bar) | Dương=underestimate (tím), âm=overestimate (xanh) — sửa đúng nhóm, không sửa cảm tính. Có trục 0 rõ. | `calculateWorkTypeAccuracy` mở rộng theo cohort |
| 7 | Focus vs Meeting/Review (stacked area) | Giờ "làm việc" cao nhưng focus thấp là tín hiệu bị ngắt — đo chất lượng thời gian, không chỉ số giờ. | `workSessions.category/tags` |

### Cái nên bỏ nếu quá tải
- **Cycle time histogram**: chỉ có giá trị khi có `completedAt` đáng tin và đủ mẫu; với dữ liệu 1 người ~10–20 task/tuần histogram dễ thành noise. Giữ trong backlog, thêm khi có ≥30 task hoàn thành/tháng.
- **Work type mix (donut)**: trùng thông tin với bar A. Nếu sếp chốt giữ bar A thì bỏ #5 để tránh 2 chart cùng trả lời một câu.
- **Velocity + Focus area**: chọn 1 trong 2 cho bản đầu. Velocity nói "xong bao nhiêu", Focus nói "chất lượng giờ"—cả hai cùng đặt dễ thành dashboard đọc cho vui.
- Nguyên tắc: tối đa **4 chart trên màn hình** cho one-person tool. Tab D cho phép bật tất cả để duyệt, nhưng implementation nên mặc định bật #1, #2, #4, #6 (insight → quá tải → rủi ro → nguyên nhân lệch).

## What to Look For
- Tại 375px hero A có gãy số lớn không; bảng B có cuộn ngang thay vì ép cột không; C có đọc được 3 goal không.
- Dark mode: 4 màu categorical `#2f62d8 → #13c2c2 → #7a52c7 → #2f9e6e` có phân biệt được không; đỏ/chỉ báo lỗi, không dùng làm series.
- Tooltip hover có đọc được giá trị không; legend có mặt khi ≥2 series; màu không phải là kênh duy nhất (đường liền vs đứt nét, spark + tag đi kèm).
- Period switch có đổi headline/số liệu không (mock đổi tổng giờ).
- Tab D: bật/tắt từng chip option có cập nhật grid ngay không; `State: empty/error` có ẩn chart thay vì vẽ số 0 không; tooltip có hiện trên cả heatmap ô, donut lát, diverging bar không. Responsive 375/768/1280: grid 2 cột → 1 cột, chip gói dòng, SVG co mà không tràn ngang.

## Data mẫu
12 ngày `est/act` (giờ), 4 work type, 7 cohort gồm `CR-12 · v1.6`, `M1 · Auth & Backup`, `Backend`, `Review`; accuracy 75–91%. Dùng tên project/milestone thật từ `DashboardView` để dễ đối chiếu.

## Palette & chart constraints
Thứ tự categorical đã validate bằng `scripts/validate_palette.js`: light `#2f62d8,#13c2c2,#7a52c7,#2f9e6e`, dark `#5b8def,#17a5a5,#8964d4,#3fb389`. Một trục y (giờ) cho mọi chart; grid/axis recessive; marker ≥8px; 2px surface ring; chỉ direct-label có chọn lọc, không gán số cho từng điểm. Khi implementation thật, giữ RadioGroup period và `data-testid="analytics-view"`. Sketch là mockup throwaway — không sửa `src/`.
