# Vòng cuối — verify `9fc02608`

Ngày: 2026-12-02 · Rev **`9fc02608`**. Export sạch `git archive 9fc02608 -- src tests public
index.html package.json vite.config.ts vite.chat.config.ts tsconfig.json eslint.config.mjs
src-tauri` → `/tmp/u4`, `cp -al node_modules`, symlink `knowledge-server`, build `/tmp/u4-dist`.
Chrome thật, DSR 2 cho ảnh crop. Ảnh: `phase3-uat/post-gate/v-*`, `c-x15-*`, `t2-x11d-*`.

## Verdict: **6/6 ĐẠT**. Không còn finding chặn.

| # | mục | kết quả |
|---|---|---|
| 1 | Enter trên nút bỏ dấu | **ĐẠT** — `hasDismiss true→false`, `checkpoint` tab-A `1111…→null`, active vẫn `chat-tab-tab-A` |
| 2 | Space | **ĐẠT** — y hệt |
| 3 | Delete / Backspace | **ĐẠT** — 2 tab còn (`chat-tab-tab-A`,`chat-tab-tab-B`), marker còn, `checkpoint` còn |
| 4 | Target ≥24×24 | **ĐẠT** — `24,0 × 24,0` light và dark |
| 5 | Tab từ tab không dừng ở nút | **ĐẠT** — xem dưới |
| 6 | MEDIUM-2 gửi + retry | **ĐẠT** — xem dưới |

## 5. Tab rời tablist, AX và chuột

`dismiss tabIndex = -1` (không đổi theo active). Từ tab active bấm Tab 4 lần:

```
1 → "Mở tab chat AI mới"           (ngoài tablist)
2 → "Chọn mô hình AI cho tab này"  (combobox)
3 → "Clear"
4 → "Làm mới danh sách mô hình"
```

Không dừng ở "Bỏ dấu gián đoạn" lần nào. AX tree vẫn thấy nút:

```
- button "Bỏ dấu gián đoạn của tab Hội thoại chung":
  - img "close"
```

Chuột: click giữa nút → `hasDismiss false`, active vẫn `chat-tab-tab-A` (không nhảy tab).
Enter/Space trên nút **vẫn kích hoạt** khi focus được đặt trực tiếp (screen reader / virtual
cursor / script) — đó là điểm khác với bug cũ: trước là `preventDefault()` giết click native,
giờ guard `e.target !== e.currentTarget` để click native chạy.

## 6. MEDIUM-2

**Gửi** (`http://ai.test` chậm 2500ms):

| | aria tab | nút bỏ dấu | checkpoint |
|---|---|---|---|
| +250ms | `Hội thoại chung` | không | **có** |
| +800ms | `Hội thoại chung` | không | có |

**Retry** (lượt đầu 500 → bấm "Thử lại" → 200 chậm):

| | aria tab |
|---|---|
| sau lỗi | `Hội thoại chung — Lỗi` (có "Thử lại") |
| +250 / +550 / +700 / +1000ms | `Đang xử lý`, **không** nút bỏ dấu |
| +1500ms | `Hội thoại chung`, checkpoint đã xoá |

## Ảnh crop tab (DSR 2)

`c-x15-{light,dark}-tab.png` — vẫn thấy **2 dấu ✕**: glyph 10px màu warning trong cụm bỏ dấu,
glyph 9px xám (nút đóng tab), cách nhau **64px**. Comment trong code nói "removes the second ✕"
nhưng `<CloseOutlined>` vẫn còn trong cụm marker (`ChatTabBar.tsx` nhánh `interrupted`).

## Câu trả lời về đánh đổi APG

**Tôi đồng ý chọn APG** (một tab-stop). Thêm nút focus được vào tab là sai chuẩn và với N tab
gián đoạn sẽ thành N tab-stop ẩn. Nhưng "đường thoát bàn phím" hiện tại là **gửi lượt mới** —
nghĩa là để xoá một nhãn cảnh báo, người dùng bàn phím phải tiêu một lượt AI. Đó không phải
đường thoát ngang giá.

Đề xuất (không chặn release, MEDIUM thấp): thêm phím trên **chính tab** trong `handleKeyDown`
(đã có chỗ, đã có guard), ví dụ `Shift+Delete` = bỏ dấu, `Delete` = đóng tab như hiện tại. Tab vẫn
một tab-stop, APG nguyên vẹn, bàn phím có đường thoát. Nếu sếp muốn zero thay đổi thì ghi backlog.

## Còn mở (LOW, không chặn)

1. Hai dấu ✕ (64px) — xem trên; comment code chưa khớp thực tế.
2. Sau Enter/Space, focus rơi về `BODY` (`focusAfter: BODY`) vì nút bị unmount.

## Môi trường

`rm -rf /tmp/u4 /tmp/u4-dist` sau khi xong. Không chạy lại toàn bộ suite.
Probe: `p3x14` (5 mục), `p3x11` (MEDIUM-2), `p3x15` (crop + đếm glyph).
