---
sketch: 019
name: weekly-capacity-settings-quick-pick
question: "Sửa lỗi quick-pick hour buttons bị vỡ dòng trong 'Mẫu công suất cơ bản hàng tuần' ở Settings — bố cục điều khiển nào giữ 7 ngày gọn, rõ và responsive?"
winner: null
tags: [settings, capacity, quick-pick, responsive, ant-design]
---

# Sketch 019: Weekly Capacity Quick Pick

## Design Question
`WeeklyCapacityForm.tsx` dùng `Row/Col xs={14} sm={10}` + `Space` cho 3 nút `0h/4h/8h`. Tại 375px các nút bị đẩy xuống dòng lộn xộn, lệch khỏi input giờ. Sketch này tìm cấu trúc điều khiển giữ các nút thẳng hàng, dễ bấm, vẫn lộ rõ tổng số giờ/tuần.

## How to View
`open .planning/sketches/019-weekly-capacity-settings-quick-pick/index.html`

Panel "So sánh với lỗi hiện tại" mở ra để thấy trước/sau. Toolbar góc phải đổi Light/Dark, viewport 375/768/1280, Reset, annotation. Bấm chip/tick/stepper/slider để đổi giờ; tổng hàng tuần cập nhật ngay.

## Variants
- **A: Chip grid 7 cột** — Path of least resistance: giữ `InputNumber` giờ/phút, thay 3 nút bằng 7 chip `[0 2 4 6 8 10 12]` trong grid cố định. 375px đổi có chủ đích thành `repeat(4, …)` = 4 chip hàng 1 + 3 chip hàng 2, căn ô rõ ràng, không wrap ragged.
- **B: Hour strip + preset** — Mỗi ngày là tile 2 cột; thanh 13 tick trượt ngang (flex `1 0 22px`, `overflow-x:auto`) + dropdown preset `Nghỉ 0h / Giảm tải 4h / Hành chính 8h`. Không có nút nào phải xuống dòng vì strip là một vùng cuộn riêng.
- **C: Slider + stepper** — Bỏ hẳn quick-pick. Hàng 1: tên ngày + stepper `− 8h +`; hàng 2: slider `0h … 12h`. Giá trị luôn một dòng, ít control nhất nhưng mất thao tác một chạm tới preset.

## What to Look For
- Tại 375px: A có realmente gọn không, hay 4+3 vẫn cảm thấy rời? B có muốn cuộn ngang để tới 12h không? C có đủ nhanh để đặt "nghỉ" không?
- Tại 1280px: A có bị quá dài so với 2 input giờ/phút không; B/C có tận dụng được chiều ngang không.
- Dark mode: chip `on`, tick `on`, tổng hàng tuần có chói không.
- Hành vi click có feedback rõ; tổng `Tổng hàng tuần` cập nhật đúng sau mỗi đổi.

## Data mẫu
7 `CapacityRule` theo `dayOfWeek` 1..0; mặc định T2–T6 = 8h, T7/CN = 0h → tổng 40h. Giữ aria-label dạng `Set <ngày> to <N>h` để dễ đối chiếu với test/implementation sau này.

## Constraints giữ nguyên khi implementation
Không đổi schema `capacityRules`, không đổi `updateCapacityRule(dayOfWeek, minutes, db)`, giữ `data-testid="weekly-total"` và `weekday-row-${dayOfWeek}`. Sketch là mockup throwaway — không sửa `src/`.
