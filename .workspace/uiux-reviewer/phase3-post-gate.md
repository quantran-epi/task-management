# Rà đợt commit sau vòng chốt — `e8b248bc..210853a8`

Ngày: 2026-12-02 · HEAD đo được: **`210853a8`** (sau đó chỉ có `ed7c25be` docs).
Export sạch: `git archive 210853a8 -- src tests public index.html package.json vite.config.ts
vite.chat.config.ts tsconfig.json eslint.config.mjs src-tauri` → `/tmp/u1`, `cp -al node_modules`,
symlink `knowledge-server`, build `/tmp/u1-dist`. Chrome thật, headless, DSR 1 (crop pixel DSR 2 khi cần).
Ảnh: `phase3-uat/post-gate/`.

Phạm vi: `ad0bc379` (camera + minimap), `878707d9` (nút bỏ dấu gián đoạn), `45259b0f` (shell/docs — bỏ qua).

## Verdict ngắn

| mục | kết quả |
|---|---|
| `ad0bc379` camera bar + minimap @1280/1440/1680 | **ĐẠT** — chỉ tốn thêm 1 hàng ở 1440, không chạm/cắt/nhãn mất |
| `878707d9` nút bỏ dấu — chuột | **ĐẠT** — bấm bỏ dấu, không nhảy tab |
| `878707d9` nút bỏ dấu — kích thước | **TRƯỢT** — **9×9px**, WCAG 2.5.8 cần 24×24 ⇒ **MEDIUM** |
| `878707d9` nút bỏ dấu — bàn phím | **TRƯỢT** — Tab vào được, focus ring rõ, **nhưng Enter/Space không bỏ dấu**; Delete/Backspace **đóng cả tab** ⇒ **HIGH** |
| `878707d9` nhập nhằng 2 dấu ✕ | **TRƯỢT nhẹ** — 2 ✕ cùng 1 tab, cách nhau 72px ⇒ **LOW** |

Tóm tắt cho câu "đã sạch finding chưa": **chưa**. 1 HIGH + 1 MEDIUM + 1 LOW mới, đều nằm trong
đúng bề mặt `878707d9` vừa thêm. Không thấy finding mới nào ở camera.

---

## 1. `ad0bc379` — camera bar + minimap: **ĐẠT**

`--ai-office-side-w: 321px` dùng chung, `right: calc(var(--ai-office-side-w) + 7px)`,
`max-width: calc(100% - var(--ai-office-side-w) - 14px)`, `flex-wrap: wrap`.

| w | stage | camera | cao bar | `overflowX` | ngoài stage | không bấm được | nhãn bị cắt | minimap lòi phải |
|---|---|---|---|---|---|---|---|---|
| 1280 | 311–892 | 412–885 (w 473) | **36** | **0** | 0 | 0 | 0 | **0** |
| 1440 | 343–1052 | 343–1045 (w 702) | **56** | **0** | 0 | 0 | 0 | **0** |
| 1680 | 391–1292 | 481–1285 (w 804) | **36** | **0** | 0 | 0 | 0 | **0** |

- **Giá thị giác duy nhất**: 1440 bar cao 56px = 2 hàng. Hàng 1 đủ **9/9 nút**; hàng 2 chỉ có
  hint `A/D · ←/→ xoay · kéo giữa/Shift+… pan · F focus · ⌘K lệnh` (w 324). Đây là `flex-wrap`
  hoạt động đúng ý đồ — trước đó hint nằm cùng hàng và tràn. 1680 hint vẫn "wrap" về hàng 2 theo
  đo `wrapsToOwnLine:true`, nhưng bar vẫn 36px vì đủ chỗ ⇒ **không tốn thêm hàng**.
- 1280 hint `display: none` (nhánh ≤1280 của file CSS), bar 36px.
- Không có nút nào chạm nhau (gap min ≥ 4px trên mọi hàng), không mất nhãn, không nút nào bị
  minimap đè. Lỗi 2px cũ ở 1280 (`camera.right 885` so `stage.right 892`) **đã hết** ở đợt này
  (885 < 892), khác với ghi nhận vòng chốt: `right: 312px` cứng đã được thay bằng token.
- Dark: cùng hình học (ảnh `cam-head-*-dark.png`).

Ảnh: `cam-head-{1280,1440,1680}-{light,dark}.png`, `hint-{1280,1440,1680}.png`,
`c-head2-{1280,1440,1680}-light.png`.

## 2. `878707d9` — nút bỏ dấu gián đoạn

### 2a. Chuột — **ĐẠT**

Click thật (Playwright mouse) ở giữa nút (964,99):

| trước | sau |
|---|---|
| `hasDismiss:true`, `aria-selected` = `chat-tab-tab-A` | `hasDismiss:false`, active vẫn `chat-tab-tab-A` |

Marker mất, tab không nhảy. `onPointerDown` `stopPropagation` cũng chặn được dnd-kit kéo tab.
Ảnh: `d-mouse-after.png`, `t-head2-light.png`.

### 2b. Kích thước — **TRƯỢT (MEDIUM)**

```
dismiss rect = 9 × 9px  (fontSize 9, padding 0)   @ (964, 99), trong tab 124×32
meets24 = false, meets44 = false
nút "Đóng tab" cùng tab = 16 × 16px, cách 72px
```

WCAG 2.5.8 AA yêu cầu ≥ 24×24 (hoặc khoảng cách đủ). 9×9 là **glyph**, không phải target.
Sửa rẻ: `minWidth/minHeight: 24` + `padding: 4`, giữ icon 9px bên trong.

### 2c. Bàn phím — **TRƯỢT (HIGH)**

| kiểm tra | kết quả |
|---|---|
| Tab từ tab đang chọn | tới nút sau **1** lần nhấn ✅ |
| `:focus-visible` | `true`, outline `auto/1px` — light `rgb(0,95,204)`, dark `rgb(153,200,255)` ✅ (ảnh `d-focus-ring.png`) |
| **Enter** khi focus nút | **KHÔNG bỏ dấu** (`hasDismiss` vẫn `true`) ❌ |
| **Space** khi focus nút | **KHÔNG bỏ dấu** ❌ |
| **Delete** khi focus nút | **ĐÓNG CẢ TAB** (`chatTabs` còn 1 bản ghi; `tab-A` biến mất) ❌ |
| **Backspace** khi focus nút | **ĐÓNG CẢ TAB** ❌ |
| ArrowRight | `tab-A → tab-B` đúng ✅ |
| `aria-label` / `title` | `Bỏ dấu gián đoạn của tab Hội thoại chung` / `Bỏ dấu gián đoạn` ✅ |

**Gốc** — `src/components/ai/ChatTabBar.tsx:519-551` (`handleKeyDown` của `<div role="tab">`):
phím từ **nút con bong bóng lên** tab, handler không lọc `e.target`, `preventDefault()` rồi
`onSelectTab(tab.id)` / `onCloseTab(tab.id)`:

```tsx
} else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelectTab(tab.id); }
} else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); onCloseTab(tab.id); }
```

`preventDefault()` giết click native của `<button>` ⇒ bàn phím **không có đường bỏ dấu**; nặng hơn,
Delete/Backspace ở đúng nút "bỏ dấu" lại **đóng tab** — ngược ý nghĩa nút.

Đây trùng BLOCKER-1/MEDIUM-1 mà code-reviewer đã báo ở `ed7c25be`; đo của tôi xác nhận độc lập
bằng Chrome thật. **Lưu ý**: cây làm việc hiện có WIP **chưa commit** đúng 2 dòng sửa
(`if (e.target !== e.currentTarget) return;` + `tabIndex={isActive ? 0 : -1}`) — tôi **không** đo
bản đó (build từ `git archive HEAD`), nên chưa được coi là đã đóng. Cần worker commit + tôi verify.

### 2d. Hai dấu ✕ trên cùng tab — **TRƯỢT nhẹ (LOW)**

Cùng 1 tab có ✕ bỏ dấu (9px, màu warning) và ✕ đóng tab (16px, xám `colorTextQuaternary`),
cách nhau 72px. Khác màu/kích thước/vị trí + `title`/`aria-label` riêng nên phân biệt được khi
nhìn kỹ, nhưng hai glyph ✕ cùng hàng dễ bấm nhầm. Gợi ý: icon khác họ (✓ / ↺ / `ReloadOutlined`)
hoặc chỉ hiện khi hover tab.

### 2e. Tab order (đo kèm, cùng gốc)

Nút dismiss có `tabIndex` hiệu dụng **0** ở **mọi** tab, kể cả tab không active (`tabIndex -1`).
Với N tab gián đoạn, `Tab` phải đi qua N nút "ẩn" — phá mô hình roving tabindex của tablist.
WIP hiện tại đã sửa bằng `tabIndex={isActive ? 0 : -1}`; cần test bàn phím để khoá lại.

---

## Ảnh bằng chứng (`phase3-uat/post-gate/`)

| file | nội dung |
|---|---|
| `cam-head-{1280,1440,1680}-{light,dark}.png` | camera bar + minimap |
| `hint-{1280,1440,1680}.png` | hint hàng 1 / hàng 2 |
| `c-head2-*-light.png`, `t-head2-{light,dark}.png` | bar + tab bar |
| `d-focus-ring.png` | focus ring nút dismiss |
| `d-mouse-after.png` | sau click chuột, tab không đổi |
| `k-x5-{Delete,Backspace}.png` | sau khi Delete/Backspace ở nút — tab bị đóng |
| `f-report.json`, `x-head2.json`, `k-x5.json`, `u-head.json` | số đo thô |

## Trạng thái & môi trường

- Đã `rm -rf /tmp/u1 /tmp/u1-dist`; Chrome/server đóng trong `finally` của probe.
- `df -k /`: 22.35GB trống trước/sau.
- Không chạy lại toàn bộ suite (đúng giới hạn); test code là việc của code-reviewer (`ed7c25be`).

## Chốt rail `--ai-office-side-w` (02/12, sau đo độc lập 2 phía)

`box-sizing` **không kế thừa**: reset `html, body, #root` (`workbench-tokens.css:90-97`) dừng ở `#root`;
`#root > *` là `content-box`. Rail = 320 content + 1 border = **321px** ⇒ token 321 **đúng ở HEAD**;
camera/minimap cách rail 7px ở 1280/1440/1680. Coordinator chốt: **giữ 321px, không đổi rail**;
LOW-2 của code-reviewer (đề nghị `border-box`) **bỏ**, chỉ sửa comment cho khỏi ngụ ý có reset toàn cục.
Số đo: `phase3-uat/post-gate/b-b2.json`, probe `p3x6-probe.mjs`.

Còn chờ worker cho 5 mục verify + MEDIUM-2 (badge "Bị gián đoạn" oan lúc turn đang chạy).
