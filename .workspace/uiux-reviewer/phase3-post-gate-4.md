# Verify `48d0e9c6` — 2 LOW

Ngày: 2026-12-02 · Rev **`48d0e9c6`**. Export sạch `git archive 48d0e9c6` → `/tmp/u5`, `cp -al
node_modules`, symlink `knowledge-server`, build `/tmp/u5-dist`. Chrome thật, DSR 2.
Ảnh: `phase3-uat/post-gate/g-x16b-{light,dark}-tab.png`, `h-x17-tabB-focused.png`.

## Verdict: **2/2 ĐẠT**. Không còn finding chặn.

| # | mục | kết quả |
|---|---|---|
| A | Chỉ còn 1 dấu ✕; cụm marker là glyph cảnh báo | **ĐẠT** |
| B | Enter/Space trả focus về tab, có focus ring | **ĐẠT** |

## A. Glyph

`#chat-tab-tab-A` có đúng 2 SVG: `data-icon="warning"` (10px, `rgb(250,173,20)` light /
`rgb(216,150,20)` dark) và `data-icon="close"` (9px, xám).

```
warningCount = 1     closeCount = 1
```

Cụm bỏ dấu `957–981` (24×24), nút Đóng tab `1045–1061` (16×16) — cách 64px. Ảnh crop xác nhận:
tam giác cảnh báo trong nút bỏ dấu, **một** ✕ xám ở cuối tab. Không còn hai glyph ✕ cùng nghĩa
khác nhau nữa.

## B. Focus sau khi bỏ dấu

Focus đặt trực tiếp trên nút (`document.activeElement === button` trước khi bấm), rồi phím thật:

| phím | `focusAfter` | `:focus-visible` | active tab |
|---|---|---|---|
| Enter | `DIV#chat-tab-tab-A`, `role="tab"` | **true** | không đổi |
| Space | `DIV#chat-tab-tab-A`, `role="tab"` | **true** | không đổi |

Không còn rơi về `BODY`. `hasDismiss` = false sau cả hai.

## Còn một điểm quan sát kèm (pre-existing, không phải hồi quy)

Focus ring **của chính tab** không vẽ ra: style tab khai `outline: 'none'`, `boxShadow: 'none'`,
`borderTop` chỉ đổi theo `isActive` (không theo focus). Đo `:focus-visible = true` nhưng
`outline: none 3px`, `boxShadow: none` — tức **không có chỉ báo thị giác** khi tab được focus bằng
bàn phím. Ảnh `h-x17-tabB-focused.png` (tab B đang focus, không có viền).

Gốc: `ChatTabBar.tsx:237` `outline: 'none'`, có từ `6d60b069` (feat 25.1-05), tức **trước** Phase 3
và có mặt ở mọi rev đã đo. Không phải đợt này gây ra. Mức: **LOW** (WCAG 2.4.7 — nhưng điều hướng
tablist bằng mũi tên vẫn đổi `aria-selected` + thanh xanh trên tab active, nên người dùng vẫn thấy
tab nào đang chọn; chỉ thiếu viền focus khi tab chưa được chọn).

Nếu muốn đóng: thêm `outline: 2px solid token.colorPrimary; outline-offset: 2px` cho
`:focus-visible` của tab (inline style không làm được ⇒ cần một class CSS nhỏ).

## Môi trường

`rm -rf /tmp/u5 /tmp/u5-dist`. Probe: `p3x16-probe.mjs` (2 LOW), `p3x17-probe.mjs` (focus ring tab).
