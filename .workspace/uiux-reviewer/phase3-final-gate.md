# Vòng chốt cuối Phase 3 — verify 5 mục trên `e8b248bc`

Ngày: 2026-12-02 · Rev: **`e8b248bc`** (worker push `e011fee9` + probe/docs)
Export: `git archive e8b248bc -- src tests public index.html package.json vite.config.ts vite.chat.config.ts
tsconfig.json eslint.config.mjs src-tauri` + `cp -al node_modules` + symlink `knowledge-server`.
Build `/tmp/qz1` → `/tmp/qz1-dist`, Chrome thật. Baseline đối chứng hàng camera: `a5424a6d` (trước Phase 3).

## Verdict: **5/5 ĐẠT**. Không còn finding chặn.

| # | mục | kết quả |
|---|---|---|
| 1 | **P3-M1** Esc 2 lần @1280 và @375 | **ĐẠT** |
| 2 | **P3-M5** bar @360/375/420/480 | **ĐẠT** |
| 3 | **P3-L2** hit-test camera | **ĐẠT** ở 375/480/900; 1280 còn **2px** — có sẵn, không do đợt này |
| 4 | **P3-H2** ô nhập ≥84px | **ĐẠT** (110/122/158/206, tăng theo bề rộng) |
| 5 | **P3-H1** + **P3-L1** không bị chạm | **ĐẠT** (6.51 / 6.54, `overlap.x = 0`) |

## 1. P3-M1 — Esc hai bước, click thật

| | trước | Esc #1 | Esc #2 |
|---|---|---|---|
| 1280 | `modal:true, value:'hoa don', active:INPUT` | `modal:true, value:''`, tinted 0 | `modal:false` |
| 375 | y hệt | y hệt | y hệt |

Cơ chế đã đúng gốc: `chatEscapeAction(activeElement)` (`aiOfficeGameModel.ts:585-592`) quyết định **tại
capture listener** (`AIOfficeGame.tsx:568-570`), không dựa vào `stopPropagation` của input nữa.
`INPUT` có `value !== ''` ⇒ `'swallow'`. Ô tìm nhận Escape, tự xoá; Escape kế tiếp ⇒ `'close'`.
Không pageerror. Ảnh: `phase3-uat/verify2/g1-375.png`.

## 2. P3-M5 — đo toàn dải có nhãn

| w | ô nhập | overflowX | tràn modal | nhãn hiển thị | nhãn aria | nút hiển thị | aria nút |
|---|---|---|---|---|---|---|---|
| 360 | 110 | **0** | **0** | `2/2` | `2 kết quả` | `✕` | `Xoá tìm kiếm` |
| 375 | 122 | **0** | **0** | `2/2` | `2 kết quả` | `✕` | `Xoá tìm kiếm` |
| 420 | 158 | **0** | **0** | `2/2` | `2 kết quả` | `✕` | `Xoá tìm kiếm` |
| 480 | 206 | **0** | **0** | `2 kết quả` | `2 kết quả` | `Xoá tìm` | `Xoá tìm kiếm` |

Khớp số coordinator. Hai điểm bổ sung (không phải lỗi, chỉ để chốt kỳ vọng):
- Ở ≤420 bar cao **94px / 3 hàng** (ô nhập, rồi `2/2 ↑ ↓`, rồi `✕`). Đổi chỗ với 49px tràn là lời.
- `aria-live="polite"` còn trên nhãn đếm; `aria-label` đầy đủ ở mọi bề rộng ⇒ screen reader không mất chữ.
- Drawer 900 (cùng component, surface khác) cũng **0** tràn sau fix — trước là 15px.

Ảnh: `phase3-uat/verify2/bar-{360,375}.png`.

## 3. P3-L2 — camera

| w | click được | nằm trọn trong stage | ghi chú |
|---|---|---|---|
| 375 | **10/10** | **10/10** | `b6ad25c8` (`bottom:auto`) đóng đúng lỗi cũ |
| 480 | **10/10** | **10/10** | |
| 900 | **10/10** | **10/10** | |
| 1280 | 10/10 bấm được | 9/10 | nút `F` lòi **2px** phải stage (`camera.right 901 > stage.right 892`) |

Đối chứng để trả lời "có phải đợt này gây ra không": build `a5424a6d` (trước Phase 3)

| | baseline | HEAD | Δ |
|---|---|---|---|
| 1280 camera | `l 498, r 901, w 403` | `l 438, r 901, w 463` | **r không đổi** = 901; `right:312px` cứng ⇒ mép phải cố định, hàng chỉ rộng thêm về bên trái |
| 900 camera | `l 243, r 575, w 332` | `l 243, r 627, w 384` | mép trái trùng; 900 vẫn dưới `stage.right 833` |

⇒ Vượt 2px ở 1280 là **có sẵn từ trước** (`a5424a6d` cũng `r = 901 > 892`), do `right: 312px` giả định
sidebar 300px trong khi thực tế 307px. Không phải hồi quy Phase 3, không chặn. Nếu muốn đóng thì đổi
`right: 312px` → `right: calc(100% - …)` hoặc dùng token bề rộng sidebar.

## 4. P3-H2 — không tái phát sau khi nhãn/nút đổi hình dạng

Ô nhập: 360→110, 375→122, 420→158, 480→206, 900→287, 1280→287. `overflowX = 0` mọi điểm.
Đây là chỗ dễ hồi quy nhất (nút đổi `Xoá tìm` ⇄ `✕`) và **không** hồi quy: sàn 84 vẫn giữ, phần co do nhãn
ngắn đi lại làm ô nhập **rộng thêm**.

## 5. P3-H1 + P3-L1 — không bị chạm

Giải mã pixel ảnh crop badge (deviceScaleFactor 2) sau đợt sửa:

| theme | fill | glyph | contrast | in-stage | `overlap.x` |
|---|---|---|---|---|---|
| light | `#b02a33` | `#ffffff` | **6.51** | true | **0** |
| dark | `#ff8289` | `#1d2430` | **6.54** | true | **0** |

## Ghi chú môi trường (để lần sau không mất thời gian)

`/tmp/p3w-*` và `/tmp/k9p*` bị **xoá trong lúc chạy** (watchdog + turn cắt ngang) — đã xảy ra 3 lần trong
đợt này. Lần cuối đổi sang `/tmp/qz1` vẫn sống tới khi chạy xong và đã `rm -rf`.
Bằng chứng giữ trong repo (`phase3-uat/verify2/`), không giữ trong `/tmp`.
Đĩa: `df -k /` trước/sau ≈ 2.03GB → 2.03GB.

## Còn mở (không chặn, không do đợt này)

| ID | mức | ghi chú |
|---|---|---|
| camera 1280 lòi 2px | LOW | có sẵn từ `a5424a6d`; gốc `right: 312px` cứng |
| P3-M3 thiếu nút dismiss cho checkpoint | MEDIUM | đã có `title` trên tab; đường thoát vẫn là gửi lượt mới |
| banner gián đoạn không chạm tới | — | cố ý, DESIGN ghi "chỉ báo, không resume"; copy đã sửa thành "Đã hiểu" |
