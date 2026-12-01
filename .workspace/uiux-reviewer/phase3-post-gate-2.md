# Verify sau `c619939e` — 5 mục nút bỏ dấu + MEDIUM-2

Ngày: 2026-12-02 · Rev: **`c619939e`** (`fe2f478b` + `c619939e`). Export sạch
`git archive c619939e -- src tests public index.html package.json vite.config.ts vite.chat.config.ts
tsconfig.json eslint.config.mjs src-tauri` → `/tmp/u3`, `cp -al node_modules`, symlink
`knowledge-server`, build `/tmp/u3-dist`. Chrome thật (Playwright `channel: chrome`, headless),
DSR 2 cho ảnh crop. Ảnh: `phase3-uat/post-gate/`.

## Verdict: **5/5 ĐẠT + MEDIUM-2 ĐẠT (cả gửi và retry)**. Còn 2 điểm LOW, không chặn.

| # | mục | kết quả |
|---|---|---|
| 1 | Enter trên nút bỏ dấu | **ĐẠT** — marker mất, `checkpoint = null`, active vẫn `chat-tab-tab-A` |
| 2 | Space | **ĐẠT** — y hệt |
| 3 | Delete / Backspace | **ĐẠT** — 2 tab còn nguyên (`tab-A`, `tab-B`), marker còn |
| 4 | Target ≥ 24×24 | **ĐẠT** — `24,0 × 24,0` (cả light/dark) |
| 5 | `tabIndex` theo roving | **ĐẠT** — active `0`, inactive **−1** (nút và cả tab cha) |
| M2 | Nhãn lúc turn chạy | **ĐẠT** — gửi: +250ms đã có checkpoint nhưng nhãn vẫn `Hội thoại chung`; retry: `Đang xử lý` suốt, không có nút bỏ dấu |

## 1–3. Bàn phím (Tab thật, không `.focus()`)

Focus tab active → **1 lần Tab** tới nút (`focusVisible: true`). Rồi:

| phím | trước | sau | tab active |
|---|---|---|---|
| Enter | `hasDismiss:true`, ckpt có | `hasDismiss:false`, `checkpoint=null` | `chat-tab-tab-A` (không đổi) |
| Space | y hệt | y hệt | `chat-tab-tab-A` (không đổi) |
| Delete | 2 tab | 2 tab (`tab-A`,`tab-B`), `hasDismiss:true` | không đổi |
| Backspace | 2 tab | 2 tab, `hasDismiss:true` | không đổi |

Gốc đã đúng: guard `if (e.target !== e.currentTarget) return;` ở `handleKeyDown`
(`ChatTabBar.tsx:545`) chặn phím bong bóng từ nút con; click native của `<button>` chạy.
ArrowRight vẫn đi `tab-A → tab-B`.

## 4–5. Target và roving tabindex

```
nút bỏ dấu (active tab):  24,0 × 24,0   tabIndex 0
nút bỏ dấu (inactive tab): 24,0 × 24,0  tabIndex −1   (tab cha cũng −1)
nút đóng tab (pre-existing): 16 × 16    tabIndex −1
```

Đo cả light và dark: `offsetWidth` không đổi. Focus ring: light `auto/1px rgb(0,95,204)`,
dark `auto/1px rgb(153,200,255)` — ảnh `z-x13-{light,dark}-focus.png`.

## MEDIUM-2. Nhãn tab trong lúc turn chạy

Cấu hình giả: endpoint `http://ai.test`, route chậm 2500ms.

**Đường gửi** (route 200):

| thời điểm | aria tab | nút bỏ dấu | `checkpoint` DB |
|---|---|---|---|
| trước gửi | `Hội thoại chung` | không | — |
| +250ms | `Hội thoại chung` | **không** | **có** (đã ghi) |
| +800ms | `Hội thoại chung` | **không** | có |

Marker đã nằm trong DB ngay từ +250ms mà nhãn **không** đọc "Bị gián đoạn" ⇒ `liveTurnIdsRef`
hoạt động đúng.

**Đường retry** (chat fail liên tục tới khi bấm "Thử lại", sau đó 200 chậm):

| thời điểm | aria tab |
|---|---|
| sau lượt lỗi | `Hội thoại chung — Lỗi` (có nút "Thử lại") |
| retry +250 / +550 / +700 / +1000ms | `Hội thoại chung — Đang xử lý`, **không** nút bỏ dấu, `checkpoint` có |
| retry +1500ms (xong) | `Hội thoại chung`, checkpoint đã xoá |

Trước fix, retry hiện "Bị gián đoạn" suốt lúc chạy — giờ không tái phát.

## Camera sau revert LOW-2 (xác nhận, không phải mục rà mới)

`--ai-office-side-w: 321px`, side `content-box` `offsetWidth 321`. Camera right / side left:
1280 `885/892`, 1440 `1045/1052`, 1680 `1285/1292` — **gap 7px cả 3**, minimap trong stage.
Khớp số của coordinator.

## Còn mở (LOW, không chặn)

1. **Hai dấu ✕ vẫn còn trên tab** — comment của `c619939e` nói "removes the second ✕", nhưng
   marker vẫn render `<CloseOutlined>` trong nút bỏ dấu, cạnh nút đóng tab:
   `dismiss right 981` → `close left 1045` = **cách 64px**, glyph 10px (warning) vs 9px (xám).
   Đo + ảnh `z-x13-{light,dark}-focus.png`. Coordinator kỳ vọng "chỉ còn 1 ✕" ⇒ **chưa đạt**.
   Sửa rẻ: đổi glyph trong marker (✓ / ↺ / `ReloadOutlined`) hoặc bỏ glyph, giữ dot + tooltip.
2. **Sau khi Enter/Space bỏ dấu, focus rơi về `BODY`** (`activeTag: "BODY"`). Nút bị unmount
   theo marker nên trình duyệt mất focus; người dùng bàn phím phải Tab lại từ đầu.
   Gợi ý: sau `onDismissInterrupted`, `tabElementsRef.current[index]?.focus()`.

## Môi trường

`rm -rf /tmp/u3 /tmp/u3-dist` sau khi xong. `df -k /` 22.1GB trống. Không chạy lại toàn bộ suite.
Probe: `p3x7` (5 mục), `p3x8` (tabIndex inactive), `p3x11` (gửi + retry), `p3x12` (Tab/Enter/Space
thật), `p3x13` (light/dark + crop), `p3x6` (camera).
