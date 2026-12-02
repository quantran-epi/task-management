# Chốt focus ring + toast — `b0180522` (toast) và `9a7400d3` (tab)

Ngày: 2026-12-02 · Build `git archive b0180522` (HEAD chứa `9a7400d3` + `e8bc3d53`) → `/tmp/u8`,
`/tmp/u8-dist`. Chrome thật, DSR 2. Ảnh: `phase3-uat/post-gate/p-x24-*`, `t-x24t-*`.

Phạm vi theo chốt của sếp (`18e412dd`): **chỉ ≥1280**. Màn hẹp không tính finding.

## Verdict: **2/2 ĐẠT**. Phase 3 sạch finding chặn.

| # | mục | kết quả |
|---|---|---|
| 1 | Focus tab inactive bằng phím → viền 2px, light + dark | **ĐẠT** |
| 2 | Click chuột vào tab → không viền | **ĐẠT** |
| — | Toast 1280/1440/1680 | **ĐẠT** (báo kèm, đã đo) |

## 1. Focus tab inactive

`#chat-tab-tab-B` (inactive) focus bằng ArrowRight thật:

| theme | `:focus-visible` | computed outline | offset |
|---|---|---|---|
| light | true | `solid 2px rgb(47, 98, 216)` | 2px |
| dark | true | `solid 2px rgb(106, 155, 255)` | 2px |

Ảnh `p-x24-light-tabB-keyboard.png`, `p-x24-dark-tabB-keyboard.png`: viền xanh bo góc, tách khỏi
tab active (active có thanh xanh trên, không có viền quanh). Viền cũng theo nút bỏ dấu:
`solid 2px` cùng màu (`p-x24-*-dismiss-keyboard.png`).

Xác nhận nguyên nhân đã đúng chỗ: `outline: 'none'` **không còn** trong inline style của tab
(`ChatTabBar.tsx` chỉ còn comment); block `.ai-chat-tab-bar [role='tab'] { outline: none }` đứng
trước `:focus-visible` trong `chatTabBar.css`.

## 2. Click chuột

| thao tác | `:focus-visible` | computed outline |
|---|---|---|
| click giữa tab A | **false** | `none` |
| click nút bỏ dấu | — | marker mất, focus về `chat-tab-tab-A`, không nhảy tab |

Ảnh `p-x24-light-mouse.png` / `p-x24-dark-mouse.png`: không có viền.

## Toast (báo kèm, ≥1280)

Markup đúng như component render (`span.ai-office-game__toast.success` +
`.queue`), host `.ai-office-game__toasts`, `reducedMotion: reduce`, đo sau khi layout ổn định.

| w | toast right | stage | rail left | overlap rail | trong stage |
|---|---|---|---|---|---|
| 1280 | 885 | 311–892 | 892 | **0** (cách 7px) | true |
| 1440 | 1045 | 343–1052 | 1052 | **0** (cách 7px) | true |
| 1680 | 1285 | 391–1292 | 1292 | **0** (cách 7px) | true |

Host `right: 328px` = `calc(321px + 7px)`. Ảnh `t-x24t-toast-1280.png`: hai toast đọc trọn
("Xong T-001 · emp-1" nền xanh, "Đã giao T-002 cho Minh — hoá đơn tháng 12" nền cam), nằm gọn
trong stage, không bị ray che. `elementFromPoint` ở 3 điểm mỗi toast **không** trúng toast vì
host có `pointer-events: none` (đúng thiết kế, toast không chặn click) — dùng rect + z-index để
kết luận, không dùng hit-test.

Đo màn hẹp chỉ để tham khảo (không tính finding, đã bỏ theo chốt): 900/560/375 toast nằm trong
stage (`inStage: true`), ray ở **dưới** stage (`rail.top == stage.bottom`) nên không giẫm lên nhau.

## Môi trường

`rm -rf /tmp/u8 /tmp/u8-dist`. Probe: `p3x21` (focus, 2 theme), `p3x24` (toast 6 width).
Không chạy lại suite; không đo lại các mục đã ĐẠT trước đó.
