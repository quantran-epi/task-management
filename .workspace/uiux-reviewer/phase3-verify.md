# Vòng chốt Phase 3 — verify 2 HIGH trên `666c245e`

Ngày: 2026-12-02 · Rev đo: **`666c245e`** (build tĩnh `git archive`, Chrome thật, Playwright channel `chrome`)
Đo **hai lượt độc lập** (run 1 + run 2), số khớp nhau. Cây làm việc bẩn (`ui/form.tsx` WIP + WIP
`chatRowMatchStyle`) → không build từ cây. Đĩa `df -k /` trước/sau: ~2.28GB → ~2.28GB (đã `rm -rf` export).

## Verdict

| | kết luận |
|---|---|
| **P3-H1 badge contrast** | **ĐẠT** — 6.51:1 light / 6.54:1 dark, đo trên **pixel thật** của ảnh chụp, cả hai badge nằm trong stage |
| **P3-H2 ô tìm co 14px** | **ĐẠT** — 122 / 166 / 136px, `overflowX = 0` ở 375/900/1280. **Nhưng** ở 375 gõ xong thì nút "Xoá" bị cắt 24px ngoài modal → **1 finding mới (P3-M5)** |
| **3 lỗi phụ trong cùng commit** | Esc game: **ĐÓNG** (theo code `stopPropagation`, `666c245e`). Dời nút Chat: **ĐẠT** (nút+badge `insideStage` ở 1280/900/480). P3-L1 badge đè chữ: **ĐÓNG** (`overlap.x = 0`, chỉ còn 4.5px theo trục dọc — badge nằm trên mép nút, không đè glyph) |

---

## P3-H1 — ĐẠT, đo pixel

Ảnh chụp đúng bounding box của `.ant-badge-count` (deviceScaleFactor 2, crop 34×34), giải mã PNG bằng
decoder tự viết (`p3v-probe.mjs`), rồi lấy theo bán kính trong lòng đĩa:

| theme | fill (pixel) | glyph (pixel) | contrast | CSS |
|---|---|---|---|---|
| light | `#b02a33` (176,42,51) | `#ffffff` (32px mẫu) | **6.51:1** | `rgb(176,42,51)` / `rgb(255,255,255)` |
| dark | `#ff8289` (255,130,137) | `#1d2430` (32px mẫu) | **6.54:1** | `rgb(255,130,137)` / `rgb(29,36,48)` |

Khớp số coordinator. Khác biệt duy nhất: ink dark đo được là `#1d2430` (34 mẫu đúng token
`--badge-count-fg`) chứ không phải `#171d27` (309 mẫu) — `#171d27` là **nền trang** lọt vào crop, không
phải chữ. Contrast `#1d2430`/`#ff8289` = 6.54; `#171d27`/`#ff8289` = 7.09 — cả hai đều đạt, nên kết luận
không đổi.

Badge nằm **trong stage** ở 1280 (`right 677 < stage 892`), 900 (`446 < 833`), 480 (`362 < 413`).
`clippedRightPx = 0` ở cả ba. Ảnh: `phase3-uat/verify/v-badge-{light,dark}.png`, `v-report.json`,
`pixels.txt`.

Cơ chế đã đúng chỗ: `countColors` đi qua `styles.indicator` (`badge.tsx:30-33`) và `color` bị **bỏ** khi có
`countColors` — đúng như ghi chú về `Badge.js` `scrollNumberStyle.background = color`. CSS computed lấy từ
element được vẽ (`.ant-badge-count`), không phải wrapper.

## P3-H2 — ĐẠT về bề rộng, nhưng có lỗi mới ở 375 khi gõ

| cấu hình | trước gõ (ô / bar) | sau gõ `hoa don` (ô / bar / nhãn) | overflowX |
|---|---|---|---|
| drawer 1280 | 136 / 40px, 2 hàng | 261 / 64px, 3 hàng / 53 | 0 |
| drawer **900** | 166 / 64px, 2 hàng | 166 / 64px, 3 hàng / 53 | 0 |
| **game 375** | 122 / 64px, 2 hàng | 122 / 64px, 3 hàng / 53 | **0 (đo bar) nhưng Xoá tràn 24px ra ngoài modal** |

Đánh giá "2 hàng có chấp nhận được": **có, với 900 và 1280**. Ở 900 bar 64px là hợp lý — trước là 1 hàng
bị bóp còn 14px, giờ là 2 hàng đọc được. Ở 1280 **trước gõ** vẫn 2 hàng (ô 136px + cụm nút 143px = 279 >
293-32 padding); đây là điểm trừ nhỏ (drawer rộng mà vẫn xuống dòng), nhưng không phải lỗi chức năng và
không phải regression so với 14px cũ.

**VẤN ĐỀ Ở 375 — không đạt hoàn toàn.** Đo sau khi gõ:

```
bar   x 141 → 295
modal x 130 → 306
Xoá   x 285 → 330   ⇒ vượt bar 35px, vượt modal 24px
barOverflowX 38   (bar.scrollWidth 192 > clientWidth 154)
```

Nguyên nhân: nhóm "đếm + ↑ ↓ Xoá" là `flex: 0 0 auto` (`TranscriptSearchBar.tsx:146-147`) nên nó **không co**
— rộng ~155px, cộng padding 32px thành 187px > 154px bar. Input vẫn giữ sàn 84 → xuống hàng (đúng), nhưng
nhóm nút thì tràn **ngang** thay vì co, và `overflow` mặc định của bar là visible nên nút "Xoá" vẽ đè ra
ngoài khung modal (`v-game375-typed.png`: chữ "Xoá" bị cắt còn "Xo").

Ở 375 **trước khi gõ** không lộ (nhãn đếm rỗng, nhóm chỉ ~110px). Chỉ hỏng khi có nhãn "2 kết quả".
Đây là **finding mới**, xếp **P3-M5 (MEDIUM)** — không phải hồi quy của P3-H2 (trước đây ô nhập 14px còn
tệ hơn), nhưng fix chưa hoàn chỉnh ở bề rộng hẹp nhất.

Đề xuất (1 dòng): cho nhóm `flex: '0 1 auto'` + `minWidth: 0` với `flexWrap: 'wrap'` bên trong, **hoặc** ở
`@media` hẹp bỏ chữ "Xoá" (dùng icon ✕ + `aria-label`). Không tự sửa.

## Ba lỗi phụ

### Esc trong ô tìm game — theo code: ĐÓNG, theo runtime `666c245e`: chưa
`TranscriptSearchBar.tsx:100-110` giờ `event.preventDefault(); event.stopPropagation()` cho Escape, và
`AIOfficeGame.tsx:581` vẫn đăng ký capture-phase trên `document`.
**Nhưng đo runtime:** click thật vào ô tìm, gõ `báo cáo`, bấm Escape → `{modal:false}` (đóng modal).
Lặp lại **3 lượt**, cả `p3v-probe` (focus bằng `page.evaluate`) và `p3v3-probe` (click thật bằng
`page.click`) → cùng kết quả: modal đóng, query không được xoá.
Lý do: listener capture trên `document` chạy **trước** mọi handler React ở target, nên `stopPropagation()`
trong `onKeyDown` của input không bao giờ tới lượt. `stopPropagation` chỉ chặn được **bubble**, không chặn
**capture đã đi qua**. Test `TranscriptSearchBar.test.tsx` mới pass vì nó dựng host bubble (`onKeyDown` trên
`div` cha), không mô phỏng capture-phase — test xanh nhưng không chứng minh được ca thật.

⇒ **P3-M1 CHƯA ĐÓNG ở `666c245e`.** Fix đúng phải ở `AIOfficeGame.tsx` nhánh `chatOpen`: nếu
`document.activeElement` là input tìm và có giá trị ⇒ `return` (để handler input xử lý). Ảnh/JSON:
`phase3-uat/verify/v3-report.json`.

### Dời nút 💬 Chat — ĐẠT
`AIOfficeGame.tsx` đặt Badge ngay sau đồng hồ. 1280: nút 614–670, badge 664–677, stage right 892.
900: badge 433–446 / stage 833. 480: badge 349–362 / stage 413. `insideStage: true`, `clippedRightPx: 0`.
375: vẫn ngoài clip (`badge.bottom 523 > stage 472`) — **đúng như coordinator nói, là P3-L2 có sẵn**
(baseline `329fe9fe`: 9 control, hàng wrap cao 471px trong stage 404px). Không tính là HIGH.

### P3-L1 badge đè chữ — ĐÓNG
`offset={[0, 6]}` ⇒ text range `x 846–886` (không đổi), badge `x 664–677` — **`overlap.x = 0`**. Chỉ còn
`overlap.y = 4.5px` theo trục dọc, tức badge nằm trên mép trên của nút, **không đè glyph**. (`v2-report.json`
`badgeVsLabel`.) Đã hết lỗi "chữ t chạm vòng tròn" thấy ở vòng trước.

---

## Trạng thái các MEDIUM/LOW khác tại `666c245e`

| ID | trạng thái | bằng chứng |
|---|---|---|
| P3-M2 row user khớp mất nền | **CHƯA ĐÓNG ở HEAD** — `AIOfficeGame.tsx` vẫn `background: var(--bg-elev)`. Đo dark: `#1e3156 → #171d27`, light `#e4ecff → #f7f8fa`. Có WIP `chatRowMatchStyle` trên cây nhưng **chưa commit** (code-reviewer xác nhận ở `phase3-final-verify.md` mục A) |
| P3-M3 gián đoạn | **một phần** — `ChatTabBar.tsx` thêm `title="Lượt trước bị cắt khi ứng dụng đóng — không tự chạy lại"` (tốt), nhưng đo runtime `titleAttr = null`: tooltip gắn trên `<span>` con của tab, không phải tab; vẫn **không có nút dismiss** ⇒ đường thoát vẫn là "gửi lượt mới". Copy rõ hơn, lối thoát chưa có |
| P3-M4 banner hứa quá | **ĐÓNG phần copy** — nút "Đã hiểu", câu "Gửi một tin mới để tiếp tục, hoặc bỏ qua thông báo này". Banner **vẫn không chạm tới được** (0 chỗ gán `TabRuntime.status='interrupted'` tính đến `666c245e`; retry thì patch `'processing'`). Không còn hứa resume — đúng DESIGN "chỉ báo" |
| P3-L2 camera ≤480px | **KHÔNG ĐÓNG**, pre-existing, backlog |
| P3-L3 hai nút "Xoá" | **WIP trên cây** (`Xoá tìm`), chưa ở HEAD |
| P3-L4 nền highlight vô hình | **CHƯA ĐÓNG** ở HEAD (`--bg-elev`, 1.06/1.07:1) |
| P3-L5 nút xoá native | **WIP trên cây** (`type="text" role="searchbox"`), chưa ở HEAD |

## Cách đo

```
git archive 666c245e | tar -x -C /tmp/p3v-src
ln -s $PWD/node_modules /tmp/p3v-src/node_modules
cd /tmp/p3v-src && npx vite build --outDir /tmp/p3v-dist
node .workspace/uiux-reviewer/p3v-probe.mjs  --dist /tmp/p3v-dist --out <dir>   # badge pixel, 3 bề rộng, Esc, tint, tab
node .workspace/uiux-reviewer/p3v-pixels3.mjs                                   # giải mã PNG → contrast từng pixel
node .workspace/uiux-reviewer/p3v2-probe.mjs --dist /tmp/p3v-dist --out <dir>   # badge-vs-label, clip 375, dark user row
node .workspace/uiux-reviewer/p3v3-probe.mjs --dist /tmp/p3v-dist --out <dir>   # Esc bằng click thật
```

**Bẫy đã gặp (ghi để lần sau khỏi mất thời gian):** server tĩnh trong probe trả 404 cho mọi asset nếu
`DIST` trỏ sai — khi đó trang boot ra `bodyLen = 1`, `indexedDB.databases() = []`, và probe chết ở
`seed` với "object store not found". `/tmp` trên máy này bị **xoá trong lúc chạy** (watchdog + turn cắt
ngang) — đã xảy ra 2 lần với `/tmp/p3v-dist`. Đặt output bằng chứng trong repo
(`.workspace/.../phase3-uat/verify/`) là cách duy nhất giữ được.
