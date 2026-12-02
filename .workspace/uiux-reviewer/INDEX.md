# uiux-reviewer — INDEX

Cập nhật: 2026-12-01 · Branch `pre-v1.6-baseline` · Coordinator: `task-management-67`
Vai trò: rà UI/UX, **không sửa code**.
Rev cuối đã rà: **`329fe9fe`** (Phase 3, 2 HIGH). Rev ZERO gần nhất: `a5424a6d`.

## ▶ CHỐT CUỐI (2026-12-02) — `e8b248bc` → [phase3-final-gate.md](phase3-final-gate.md)

**5/5 ĐẠT, không còn finding chặn.**
- P3-M1 Esc 2 bước đạt ở 1280 + 375 (cơ chế `chatEscapeAction` ngay tại capture listener — đúng gốc).
- P3-M5 đạt 360/375/420/480 + drawer 900: `overflowX = 0`, `worstOverModalPx = 0`; nhãn hẹp `2/2`/`✕` nhưng `aria-label` luôn đầy đủ.
- P3-L2 đạt 375/480/900 (10/10 inside + clickable). 1280 còn **2px** phải stage — **có sẵn từ `a5424a6d`** (`right: 312px` cứng, camera right đứng yên 901 ở cả hai rev), không phải hồi quy.
- P3-H2 không hồi quy khi nút đổi hình dạng: 110/122/158/206/287px.
- P3-H1 6.51/6.54 (pixel), P3-L1 `overlap.x = 0` — không bị chạm.

## ▶ VÒNG CHỐT (2026-12-02) — `666c245e` → [phase3-verify.md](phase3-verify.md)

- **P3-H1 ĐẠT**: pixel thật, fill `#b02a33`/glyph `#ffffff` = **6.51:1**; dark `#ff8289`/`#1d2430` = **6.54:1**. Badge `insideStage` ở 1280/900/480.
- **P3-H2 ĐẠT về bề rộng** (122/166/136px, overflowX 0) **nhưng sinh P3-M5**: ở game 375 gõ xong, cụm nút `flex:0 0 auto` không co ⇒ **Xoá tràn 24px ngoài modal** (`v-game375-typed.png`).
- **P3-M1 CHƯA ĐÓNG**: `stopPropagation` ở input không thắng capture-phase listener của game (`AIOfficeGame.tsx:581`). Click thật + Esc ⇒ modal vẫn đóng, 3/3 lượt. Test mới pass giả vì host là bubble, không phải capture.
- **P3-L1 ĐÓNG** (`overlap.x = 0`). Dời nút Chat **ĐẠT** (badge in-stage 1280/900/480; 375 là P3-L2 có sẵn).
- **Vẫn mở ở HEAD**: P3-M2 (row user mất nền), P3-L4 (nền tint 1.06:1), P3-M3 thiếu lối thoát (đã có tooltip nhưng chưa dismiss được). P3-M4 đóng phần copy.
- **WIP trên cây chưa commit** (không tính vào HEAD): `chatRowMatchStyle` (M2/L4), `type="text" role="searchbox"` + "Xoá tìm" (L3/L5), reset query theo `gameThreadId`.

## ▶ PHASE 3 UIUX (2026-12-02) — `329fe9fe`

**2 HIGH / 4 MEDIUM / 5 LOW**, chỉ 4 bề mặt mới của Phase 3 → [phase3-uiux.md](phase3-uiux.md)

- **P3-H1** badge chưa đọc: chữ trắng trên nền cyan `#22d3ee` = **1.81:1**, trượt AA, cả light và dark. `AIOfficeGame.tsx:2707`.
- **P3-H2** `TranscriptSearchBar`: panel docked **900px** (Tauri `minWidth`, `rightPanelSize: 25`) ⇒ ô nhập co còn **14px**, nhãn đếm 53px, bar tràn 12px. Game modal 375 ⇒ ô nhập 14px, nhãn **0px**.
- **P3-M1** Esc trong ô tìm **game** đóng cả modal (`AIOfficeGame.tsx:562` capture listener, không hỏi `typingInForm`). Drawer thì đúng.
- **P3-M2** row **user** khớp tìm kiếm (game) mất nền nhận diện: `#e4ecff → #f7f8fa` (light), `#1e3156 → #171d27` (dark).
- **P3-M3** trạng thái gián đoạn: chỉ có chấm vàng + ↻, chữ chỉ ở span 1×1 sr-only; **không có đường thoát** (chỉ lượt mới của cùng tab mới xoá checkpoint).
- **P3-M4** `InterruptedBanner` **không chạm tới được** — 0 chỗ nào gán `TabRuntime.status='interrupted'`; và nếu chạm được, nút "Tiếp tục" không nối lại gì (draft rỗng sau restart) nhưng vẫn xoá banner.
- **LOW**: badge đè chữ Chat 4.5×2.5px; hàng camera ≤480px vẽ ngoài clip (lỗi có sẵn, nhưng nút Chat mới cũng vô hình ở pane dọc); hai nút cùng chữ "Xoá"; nửa nền highlight 1.06–1.07:1; nút xoá native của `type="search"`.
- **PASS đo được**: aria-label đúng + badge ẩn khi 0 tin; Enter/Shift+Enter wrap đúng; không lọc row; vạch trái highlight 5.04:1 light / 6.24:1 dark; active-match phân biệt với match thường; 0 pageerror; 900px hàng camera sạch.
- **Không chạy được test trong export `/tmp`** (vite deny `pdfjs-dist` ngoài root) và trong working tree (`ui/form.tsx` WIP trỏ tới file chưa có). Số test Phase 3 lấy từ code-reviewer (`32050250`): 49/49 ×2.

## Lượt rà

| Wave / commit | Verdict | File chi tiết |
|---|---|---|
| Round 1 (`6a2e6d8c`/`d0519911`/`ac40083a`) | CHANGES REQUESTED — 1 BLOCKER, 3 HIGH, 5 MEDIUM, 5 LOW | `261130-q5y.md` §Round 1 |
| Round 2 (`e7213ef3`) | 1 MEDIUM + 2 LOW — hết BLOCKER/HIGH | `261130-q5y.md` §Round 2 |
| Round 3 (`a4b0e437`) | 1 MEDIUM + 2 LOW — hết BLOCKER/HIGH | `261130-q5y.md` §Round 3 |
| Round 4 (`5bc4abdd`) | 1 MEDIUM — R3-M1/L1/L2 đóng, còn R4-L4 | `261130-q5y.md` §Round 4 |
| Round 5 (`5eea0fa5`) | 1 LOW — R4-L4 ĐÓNG, không hồi quy; còn R5-L1 | `261130-q5y.md` §Round 5 |
| Round 6 (`89400fd4`) | **ZERO FINDINGS** — R5-L1 đóng, không hồi quy | `261130-q5y.md` §Round 6 |
| Task 2 wave (`c8497be8`) | 1 HIGH + 1 MEDIUM + 2 LOW | `261201-t2a-task-2.md` |
| Task 3.2 fix (`8d8b4b35`) | 1 MEDIUM — 4 finding cũ đóng, còn R7-M2 | `261201-t2a-task-2.md` §Task 3.2 |
| ImportPreviewModal (`22352dd8`) | 1 MEDIUM + 3 LOW | `261201-t2a-import-preview.md` |
| **Task 3.3 fix (`ac55ef72`)** | **ZERO FINDINGS** — R7-M2 đóng | `261201-t2a-task-2.md` §Task 3.3 |
| **Task 3.4 (`778301f1`)** | **4/4 điểm yêu cầu PASS** + 1 MEDIUM mới (R8-M1, chỉ <900px, có sẵn từ trước) | `261201-t2a-task-2.md` §Task 3.4 |
| **Task 3.5 (`a5424a6d`)** | **ZERO FINDINGS** — câu TOO_OLD mới dài hơn nhưng không vỡ layout | `261201-t2a-task-2.md` §Task 3.5 |
| **Phase 3 (`329fe9fe`)** | **2 HIGH + 4 MEDIUM + 5 LOW** — chỉ 4 bề mặt mới | `phase3-uiux.md` |

## Task 3.5 (`a5424a6d`) · kết luận

`TASK 3.5 UIUX: ZERO FINDINGS`. Câu TOO_OLD mới (184 ký tự, động theo `schemaVersion`) không vỡ layout:

| cấu hình | alert `v12` | `vOverflow` | `hOverflow` | `descScrollY` |
|---|---|---|---|---|
| 1440 light / dark | 672×**115** | 0 | 0 | 0 |
| **900** (Tauri `minWidth`) | 672×**115** | 0 | 0 | 0 |
| 375 light | 311×**178** | 0 | 0 | 0 |

1440/900 giữ nguyên 115px như câu cũ (vẫn 2 dòng). 375 ngắn hơn câu cũ (178 vs 199) vì bỏ đoạn
"Dữ liệu local không bị thay đổi." Gate ẩn/hiện bảng không đổi: `v12`→`table=false`,
`v15`→nhập được, `v999999`→`table=false`. `pageErrors = []`.

## Task 3.4 (`778301f1`) · kết luận

`TASK 3.4 UIUX: 4/4 điểm yêu cầu PASS + 1 MEDIUM mới (R8-M1)`.

| điểm yêu cầu | số đo |
|---|---|
| 1. Alert TOO_OLD tương phản + không cắt ở 375 | **16.58:1** light / **13.22:1** dark, icon có, `descScrollOverflowX/Y = 0`, alert 311×199 |
| 2. Ẩn bảng khi chỉ lỗi phiên bản | `tooOld`/`tooNew` alert=1, table=**false**; `tooOldPlusBadApp` alert=2, table=**true** rows=1; `corrupt`/`unknownKey` alert=1 error + table. Giống nhau 3/3 cấu hình, `pageErrors = []` |
| 3. Nhãn dịch | `envelope`→`Thông tin tệp`, `tables`→`Bảng dữ liệu`, `schemaVersion`→`Phiên bản sơ đồ`, `table`→`Bảng`; key lạ `app` giữ `app` ✔. `<Text code>` = SFMono 11.05px, `ws: normal`, không tràn — tiếng Việt trong monospace **trông ổn**, không rời dấu |
| 4. Envelope hết `N/A` | `tooOld`: `12` / `15:30:00 1/6/2025` / `personal-task-planner`; `tooOldPlusBadApp`: `wrong-app` (đúng tệp). `unknownKey` (`"sixteen"` sai kiểu) vẫn `N/A` ✔ |

**R8-M1 (MEDIUM, mới — chỉ < 900px, có sẵn từ trước)**: ở 375px `Descriptions column={2}` cố định +
cột `Mô tả` của Table không đặt `width` → mỗi cột còn ~50–76px. `Mô tả` **8 dòng** (185px),
`corrupt.json` 3 dòng, `15:30:00 1/6/2025` 4 dòng, `personal-task-planner` 5 dòng.
`tableScrollX = 0` ⇒ chỉ kiểm scrollWidth sẽ PASS giả. **Positive control**: baseline `ac55ef72`
cũng 50px / 8 dòng ⇒ **không do Task 3.4 gây ra**; Task 3.4 chỉ làm chuỗi dài hơn nên nhiều dòng hơn.
Ở **900px = Tauri `minWidth` thật**: `Mô tả` 382px, mọi ô 1 dòng ⇒ không ảnh hưởng runtime desktop.

## Task 3.3 fix (`ac55ef72`) · kết luận

`TASK 3.3 UIUX: ZERO FINDINGS` — R7-M2 (header vỡ ở pane hẹp) đóng.

375px, đo trên `ac55ef72`:

| | baseline `8d8b4b35` | `ac55ef72` |
|---|---|---|
| `grid-template-columns` | `0px 28px 28px 2.25px 60.16px` | **`28px 28px 78.41px`** (3 track) |
| `grid-template-areas` | 1 dòng, 5 area | **2 dòng** `"close avatar switch" / "name name name"` |
| title track | **2.25px** | **150.41px** |
| ký tự đọc được | 0/22 | **22/22**, `truncated: false` |
| `overflowX` | 0 | 0 |
| item vượt phải | không | không |
| 768 / 1280 | — | **IDENTICAL** với baseline |

`overflowX = 0` một mình là PASS giả (baseline cũng 0 mà title 2.25px) nên lần này kiểm thêm
`rect.right > head.right` cho từng item + track width + số ký tự. Probe cũng phải loại item
`display:none` khỏi phép kiểm tràn trái (rect 0 → báo giả).

## ImportPreviewModal (`22352dd8`) · kết luận

`IMPORT PREVIEW UIUX: 1 MEDIUM + 3 LOW`. Đo bằng Chrome thật qua đúng đường người dùng
(Settings → "Sao lưu & Dữ liệu" → card "Nhập & Khôi phục dữ liệu"), 4 fixture:
`schemaVersion 999` / `12` / `12 + tables.projects` / `16 + tasks hỏng`.

| ID | mức | vấn đề |
|---|---|---|
| **R8-M1** | MEDIUM | Backup **quá cũ** và backup **hỏng** trông y hệt nhau: cùng 1 Alert đỏ "Tệp sao lưu không hợp lệ" + cùng bảng 1 dòng. `code: 'SCHEMA_TOO_OLD'` có sẵn nhưng chỉ dùng đổi câu chữ, không đổi bố cục như TOO_NEW |
| R8-L1 | LOW | Metadata hiện `N/A` ở mọi case lỗi (kể cả `schemaVersion`) — trong khi TOO_NEW cần đúng con số đó nhất |
| R8-L2 | LOW | Case TOO_OLD in cùng một câu 2 lần (Alert + ô Mô tả) |
| R8-L3 | LOW | `envelope` / `tables` / `schemaVersion` / `table` là tên khoá JSON trong cột người dùng đọc |

**Câu 1** (Alert đủ chưa): đủ — nói đúng 3 điều (chuyện gì, làm gì, dữ liệu an toàn), nút xác nhận
disabled. Không cần nút "Tải app mới" (Tauri desktop, không có URL trong app).
**Câu 2** (ẩn bảng có mất tin?): không. Chỉ ẩn khi `newerAppVersionOnly` — mọi lỗi đều là
`SCHEMA_TOO_NEW`; nếu vừa mới hơn vừa hỏng thì bảng lỗi vẫn hiện (đã kiểm bằng fixture).
**Câu 3** (TOO_OLD vs hỏng): nội dung khác, hình ảnh giống ⇒ R8-M1.

Bằng chứng: `../.planning/quick/261201-t2a-task-2-uiux/` (`IMPORT-PREVIEW-UIUX.md`, `imp-report.json`,
`imp-{newer,older,legacyTables,corrupt}.png`).

## Task 3.2 fix (`8d8b4b35`) · kết luận

`TASK 3.2 UIUX: 1 MEDIUM` — R7-H1/L1/L2/M1 đóng hết, còn **R7-M2** mới phát hiện.

**Đóng** (đo lại trên `8d8b4b35`, Chrome + seed IndexedDB):
- **R7-H1**: Clear disabled giờ khác hẳn bản bật — light `rgb(108,112,126)` trên `rgb(247,248,250)`,
  dark `rgb(154,168,189)` trên `rgb(23,29,39)`, `cursor: not-allowed`, `opacity` giữ 1 (token, không
  phải `.5` — tránh rơi xuống 3.95:1).
- **R7-L2**: `title` trần đã bỏ; hover nút disabled → `.ant-tooltip` hiện thật, text
  "Xoá hội thoại ở đây. Tin nhắn trong Nhóm AI vẫn còn."
- **R7-L1/M1**: header thật = `Xoá ✕ 💬 Hội thoại Văn phòng AI Lan Chuyển kênh`;
  `Context: global · 1 thread` và `auto-compact` đã bỏ; dòng `Context ban đầu…` vẫn còn.

**R7-M2 (MEDIUM) còn mở** — header vỡ ở viewport 375 (game pane docked chỉ 178px → header 154px):
`grid-template-columns: 0px 28px 28px 2.25px 60.16px`, tên nhóm bị bóp còn **2.25px**.
Không tràn ngang (`overflowX: 0`) nên chỉ kiểm scrollWidth sẽ lọt. Thử 4 track vẫn không đủ
(cần ≥218px). Đề nghị ở `@media (max-width: 560px)` cho header 2 dòng:
`"close avatar switch" / "name name name"`.

## Task 2 wave (`c8497be8`) · kết luận

`TASK 2 UIUX: 1 HIGH + 1 MEDIUM + 2 LOW` — wave `261130-q5y` (Task 1) vẫn ZERO; đây là wave mới.

| ID | mức | vấn đề |
|---|---|---|
| **R7-H1** | HIGH | Nút Clear `disabled` trông y hệt lúc bật: `.ai-office-game__chat-clear` không có `:disabled` (các nút khác trong cùng file đều có). Đo getComputedStyle light+dark: color/bg/opacity/cursor **không đổi**, `cursor: pointer` cả khi disabled |
| R7-M1 | MEDIUM | Tooltip `không đụng transcript team` dùng khái niệm nội bộ, không nhãn nào trên màn hình tương ứng |
| R7-L1 | LOW | 4 nhãn tiếng Anh trong UI Việt: `Clear`, `SWITCH`, `Context: global · 1 thread`, `auto-compact` |
| R7-L2 | LOW | Tooltip là `title` trần → Chrome không hiện trên phần tử disabled, đúng lúc cần nhất |

**Không có lỗi** ở: restore transcript sau reload (0/50 sample có placeholder rỗng; tin nhắn có mặt
ngay sample 41ms), phân kênh broadcast/lead/employee, page error, và `AIChatDrawer.tsx` — 655 dòng
diff nhưng 0 thay đổi markup/style/aria.

Bằng chứng: `../.planning/quick/261201-t2a-task-2-uiux/` (`UIUX-REVIEW.md`,
`t2-clear-disabled.json`, `t2-clear-and-restore.json`, `r7-clear-disabled-{light,dark}.png`,
`t2-chat-modal.png`).

## Round 6 — `89400fd4` · kết luận

**`UIUX ROUND 6: ZERO FINDINGS`** — wave `261130-q5y` sạch UI/UX.

**R5-L1 ĐÓNG**: live region `ai-turn-status-live` giờ sr-only đúng chuẩn —
`position:absolute; width/height:1px; margin:-1px; overflow:hidden; clip:rect(0px, 0px, 0px, 0px);
white-space:nowrap; border:0`, đo bằng `getComputedStyle` ở cả 3 trạng thái có announce.
Giữ nguyên `role="status"` + `aria-live="polite"` + `data-testid`.

Bằng chứng không-chiếm-dòng (đo `top` của sibling ngay sau, 3 biến thể):
sr-only = **158.61** trùng khít "gỡ hẳn khỏi DOM" (158.61); styling Round 5 cũ đẩy xuống
**185.98** (1280, +27.37px) và **257.36** (768, +46.75px). Tức probe thấy được khác biệt thật,
không phải pass mù. Live region đo được 1×1px. Ảnh `vat/r6-noline-1280-light.png` không còn dòng
chữ trùng dưới header.

Không hồi quy (48 ô chạy lại, 44 asserted + 4 EXCLUDED): `rowRightGap` = 0 ở mọi ô;
overlap title×row và title×tag = 0; `tagsEscapedRightPx` = 0; `titleVisibleWidth` min 42.75px;
0 overflow; 0 pageerror; 0 FAIL. Đúng 1 `role=status` mọi trạng thái; `ai-staged-loading` không
`role`/`aria-live`.

Bằng chứng: `vat/r6-geometry-evidence.json`, `vat/r6-liveregion-evidence.json`,
`vat/r6-no-layout-line.json`, `vat/r6-*.png`.

## Round 5 — `5eea0fa5` · kết luận

`UIUX ROUND 5: 1 LOW` — **chưa ZERO**, nhưng R4-L4 đóng hẳn.

**R4-L4 ĐÓNG**: 44/44 ô asserted PASS, 4 EXCLUDED (375-pane 66.75px, artifact workbench).
`rowRightGap` = **0** ở mọi ô (Round 4: max +114.75 / min −111.5). 768-pane trước tràn phải
−13.25px giờ row co 146.25 → 133, chip thứ hai xuống dòng trong row, vẫn dính phải.
Overlap title×row và title×tag = 0 mọi ô; `titleVisibleWidth` min 42.75px; 0 overflow; 0 pageerror.

Không hồi quy: R3-M1 (0 overlap 44/44), R3-L1 (`+N` có title+aria-label), R3-L2 (đúng 1
`ai-turn-status-live` mọi trạng thái, `ai-staged-loading` sạch role).

**R5-L1 (LOW) còn mở** — live region `data-testid="ai-turn-status-live"` **hiển thị thật**
(`display:block; visibility:visible; position:static; clip:auto; opacity:1`), không sr-only. Nên
người dùng thấy cùng một câu ở 3 nơi: tag header, dòng live ngay dưới header, nhãn bubble.
A11y không hỏng (chỉ 1 `aria-live`), nhưng là trùng lặp thị giác. Đề nghị thêm style sr-only
(`position:absolute; width:1px; height:1px; clip:rect(0,0,0,0)`), giữ `role`/`aria-live`.

Bằng chứng: `vat/r5-geometry-evidence.json`, `vat/r5-liveregion-evidence.json`,
`vat/r5-live-visibility.json`, `vat/r5-*-{pane,w320,w380}.png`.

## Round 4 — `5bc4abdd` · kết luận

`UIUX ROUND 4: 1 MEDIUM` — chưa ZERO.

Đã đóng bằng số đo: R3-M1 (0 overlap, 44/44 ô asserted, title ≥133px), R3-L1 (`+N` có `title` +
`aria-label` = "3 lượt đang xếp hàng"), R3-L2 (đúng 1 `ai-turn-status-live`; `ai-staged-loading`
không còn `role`/`aria-live`).

**R4-L4 (MEDIUM) còn mở** — header `justifyContent: space-between` + `flexWrap: wrap`: khi tag row
rớt xuống dòng riêng, nó về mép **trái** (`rowLeftGap = 0` ở cả 16/16 ô pane và ở 320/380), lệch
khỏi title thay vì dính phải. Rect 1280 light: `title.y=127`, `row.y=158`, `row.x=956` =
`header.x + paddingLeft = 956`, `row.right=1102` vs `header.right=1233`.
Gợi ý: `marginLeft: 'auto'` trên tag row (+ `flex: '1 1 0px'` cho title); probe đã thử → 44/44 PASS.

Bằng chứng: `vat/r4-geometry-evidence.json`, `vat/r4-liveregion-evidence.json`,
`vat/r4-wrap-rect-evidence.json`, `vat/r4-*-{pane,w320,w380}.png`.
Harness tự kiểm chứng: `r4-controls/`.

## Round 4 — harness

| File | Vai trò |
|---|---|
| `r4-probe.mjs` | Chrome thật: mở drawer, đo intersection **area** title × row và title × từng tag, 48 ô (4 viewport × light/dark × 2 state × 3 bề rộng) |
| `r4-rect.mjs` | Chụp rect thô (header/title/row/tag) cho bằng chứng R4-L4 |
| `r4-liveregion.probe.test.tsx` | jsdom: đếm `role=status` theo state, kiểm `title`/`aria-label` của Tag `+N`; ghi JSON |
| `r4-runbook.md` | lệnh chạy, bảng kỳ vọng, gotchas |
| `r4-controls/` | bằng chứng tự validate 2 chiều |

Round 6 thêm: `r6-visually-hidden.mjs`, `r6-no-line.mjs`, `r6-liveregion.probe.test.tsx`.

Tự validate trên `a4b0e437`: probe **bắt** R3-M1 (18/44 ô asserted FAIL, `tagOverTitle`
431–1458px) và **bắt** R3-L1/L2 (2 `role=status` khi stream+queue; `+N` không aria-label).
Áp fix inline → 44/44 PASS, 4 ô 67px EXCLUDED.

Bẫy đã sửa: `<span class="ant-tag">` tự dựng sai box (130×19 vs 146×20) che mất overlap 33px →
phải clone `.ant-tag` thật. `rect(title) ∩ rect(row)` = 0 vẫn có thể có tag đè title (tag tràn khỏi
row) → PASS phải xét overlap từng tag. Pane docked ở 375 chỉ 67px (18% viewport,
`WorkbenchLayout.tsx` `minSize={18}`) → thêm bề rộng drawer thật 320/380 và đánh dấu ô 67px là
EXCLUDED (không PASS/FAIL).

Tiêu chí PASS chốt: overlap title×row = 0, overlap title×từng tag = 0, `tagClipped = []`
(cả trái và phải), `tagsEscapedRightPx = 0`, title ≥ 40px, không overflow, không pageerror,
và R4-L4 (`rowOnOwnLine ⇒ rowLeftGap > 2px`).

## Trạng thái bàn giao (2026-12-01, trước khi coordinator đóng worker)

### Việc đã xong — không cần làm lại

| rev | nội dung | verdict |
|---|---|---|
| `6a2e6d8c`…`89400fd4` | wave `261130-q5y` (drawer header, chip queue, live region) | ZERO ở `89400fd4` |
| `c8497be8` | wave Task 2 (Clear button) | 1 HIGH + 1 MEDIUM + 2 LOW |
| `8d8b4b35` | fix R7-H1/L1/L2/M1 | 1 MEDIUM mới (R7-M2) |
| `ac55ef72` | fix R7-M2 (header 375px) | ZERO |
| `778301f1` | ImportPreviewModal (Task 3.4) | 4/4 điểm PASS + R8-M1 mới |
| **`a5424a6d`** | **câu TOO_OLD mới (Task 3.5)** — HEAD rev cuối reviewer đã rà | **ZERO** |

### Findings còn mở

| ID | mức | trạng thái |
|---|---|---|
| **R8-M1** | MEDIUM | **BACKLOG, coordinator chốt không sửa.** 375px Descriptions 2 cột + cột "Mô tả" 50px → 8 dòng. Ở 900px (Tauri `minWidth`) sạch. Có sẵn từ `ac55ef72`, không do Task 3.4. Fix đề xuất: `@media (max-width: 560px)` → Descriptions `column={1}` + Table `scroll={{ x: 'max-content' }}`. Làm khi mở lại web/PWA. |
| R7-M2 | MEDIUM | **ĐÓNG** ở `ac55ef72` |
| R7-H1/L1/L2/M1 | — | **ĐÓNG** ở `8d8b4b35` |
| R5-L1, R4-L4, R3-*, R2-M1, Round 1 | — | **ĐÓNG** trước đó |

Không còn finding nào chưa xử lý ngoài R8-M1 (đã backlog có chủ đích).

### Bước tiếp theo khi mở lại worker

1. Nếu coordinator đưa rev mới hơn `a5424a6d`: rà phần UI thay đổi so với `a5424a6d`
   (`git diff --stat a5424a6d <rev> -- src/components src/styles`), bỏ qua logic thuần.
2. Nếu mở lại web/PWA: R8-M1 là việc đầu tiên, fix đã có đề xuất ở trên.
3. Không cần chạy lại bất kỳ probe nào ở trên — evidence đã lưu trong
   `../.planning/quick/261201-t2a-task-2-uiux/uat/` (trước là `vat/` cho wave `261130-q5y`).

### Công cụ có sẵn (đừng viết lại)

| file | dùng cho |
|---|---|
| `t34-probe.mjs` | ImportPreviewModal: alert/table/nhãn/envelope, 5 fixture × 3 cấu hình |
| `t34-375.mjs` | đo bề rộng cột + số dòng thật từng ô, có tham số viewport |
| `t34-contrast.mjs` | contrast alert theo theme |
| `t35-alert.mjs` | layout alert TOO_OLD theo `schemaVersion` (3 fixture × 4 cấu hình) |
| `t33-probe.mjs` | chat header 375/768/1280, đếm ký tự đọc được |
| `t32-probe.mjs` | disabled affordance + tooltip trên nút disabled |
| `r4-probe.mjs`, `r6-*.mjs`, `r6-liveregion.probe.test.tsx` | drawer header geometry + live region |
| `p3-probe.mjs` … `p3h-probe.mjs`, `p3-zoom*.mjs` | Phase 3: badge game, search bar, highlight tint, banner, hàng camera nhiều bề rộng, hit-test trong clip (so baseline bằng `p3g --tag base`) |

Chạy: `node .workspace/uiux-reviewer/<file>.mjs <dist-dir> <out-dir>` từ repo root.

### Cách dựng build để đo (đúng quy trình đã dùng)

```
git archive <rev> | tar -x -C /tmp/<src>
ln -s $PWD/node_modules /tmp/<src>/node_modules
cd /tmp/<src> && npx vite build --outDir /tmp/<dist>
node .workspace/uiux-reviewer/<probe>.mjs /tmp/<dist> /tmp/<out>
```
Cây làm việc có foreign WIP — **không** dùng working tree, **không** `git stash`.

## Còn mở

Không còn finding nào cho wave `261130-q5y`.

## Đã đóng qua các vòng

- Round 1 đóng hết ở `e7213ef3` (BLOCKER contrast `--warning-bg`, chip queue bị ẩn khi có card,
  game modal không vẽ view state, copy "tin sẽ gửi sau" thiếu, Stop không style, "Dừng tất cả"
  không bàn phím/không confirm, live region thiếu, `blocked` hardcode màu, overflow 375px).
- R2-M1 phần tràn phải/cắt tag: `scrollWidth` 0 ở mọi cấu hình.
- Chip `+N` đúng khi có card; không card vẫn "Đang xếp hàng · N lượt".
- R3-M1 / R3-L1 / R3-L2 đóng ở `5bc4abdd` (§Round 4).
- R4-L4 đóng ở `5eea0fa5` (§Round 5).
- R5-L1 đóng ở `89400fd4` (§Round 6) — live region thành sr-only.
- Game modal ổn định sau khi đổi sang `subscribeUiSignal`.

## Lưu ý môi trường

Cây làm việc có foreign WIP (`ui/form.tsx`) — **không** chạy `git stash`/`stash pop`.
Mọi verify chạy trên bản export của commit trong `/tmp`; server, browser, temp đã xoá, không để orphan.

## Đợt sau vòng chốt Phase 3 — `e8b248bc..210853a8` (2026-12-02)

Chi tiết: `phase3-post-gate.md` · ảnh: `phase3-uat/post-gate/`.

| mục | mức | trạng thái |
|---|---|---|
| `ad0bc379` camera + minimap @1280/1440/1680 | — | **ĐẠT** (1440 bar 56px do hint xuống hàng; không chạm/cắt; lỗi 2px cũ đã hết) |
| `878707d9` dismiss — chuột | — | **ĐẠT** (bỏ dấu, không nhảy tab) |
| `878707d9` dismiss — target 9×9px | MEDIUM | **MỞ** (WCAG 2.5.8 cần 24×24) |
| `878707d9` dismiss — Enter/Space không bỏ dấu; Delete/Backspace đóng tab | HIGH | **MỞ** (gốc `ChatTabBar.tsx:519-551`, thiếu `e.target !== e.currentTarget`; WIP chưa commit đã sửa — chờ verify) |
| `878707d9` hai dấu ✕ cùng tab | LOW | **MỞ** |
| roving tabindex: dismiss tabIndex 0 ở cả tab inactive | MEDIUM | **MỞ** (cùng WIP `tabIndex={isActive ? 0 : -1}`) |

Trùng với code-reviewer `ed7c25be` (BLOCKER-1 + MEDIUM-1) — đo độc lập bằng Chrome thật xác nhận.
**Chưa sạch finding.** Probe: `p3x-probe.mjs`, `p3x3-probe.mjs`, `p3x4-probe.mjs`, `p3x5-probe.mjs`.

## Verify `c619939e` — 5 mục + MEDIUM-2 (2026-12-02)

Chi tiết: `phase3-post-gate-2.md` · ảnh `phase3-uat/post-gate/z-*`, `f-*`, `t2-x11c-*`, `b-b3-*`.

| mục | kết quả |
|---|---|
| Enter / Space trên nút bỏ dấu | **ĐẠT** — marker mất, tab active không đổi |
| Delete / Backspace trên nút bỏ dấu | **ĐẠT** — không đóng tab |
| Target | **ĐẠT** — 24,0 × 24,0 light+dark |
| tabIndex roving | **ĐẠT** — active 0, inactive −1 |
| MEDIUM-2 gửi | **ĐẠT** — +250ms có checkpoint, nhãn `Hội thoại chung` |
| MEDIUM-2 retry | **ĐẠT** — `Đang xử lý` suốt, không nút bỏ dấu |
| Camera sau revert LOW-2 | **ĐẠT** — gap 7px @1280/1440/1680, token 321 |
| LOW: hai dấu ✕ còn (cách 64px) | **MỞ** — comment "removes the second ✕" chưa đúng |
| LOW: focus rơi về BODY sau Enter/Space | **MỞ** |

Trạng thái: 5/5 + MEDIUM-2 sạch; 2 LOW mới, không chặn.

## Vòng cuối `9fc02608` (2026-12-02)

Chi tiết: `phase3-post-gate-3.md` · ảnh `phase3-uat/post-gate/v-*`, `c-x15-*`, `t2-x11d-*`.

| mục | kết quả |
|---|---|
| Enter / Space trên nút bỏ dấu | **ĐẠT** |
| Delete / Backspace | **ĐẠT** — không đóng tab |
| Target | **ĐẠT** — 24,0 × 24,0 |
| Tab không dừng ở nút (`tabIndex -1`, APG) | **ĐẠT** — Tab đi sang "Mở tab chat AI mới"; AX vẫn thấy nút; chuột vẫn bỏ dấu |
| MEDIUM-2 gửi + retry | **ĐẠT** |
| LOW: hai dấu ✕ cách 64px, comment "removes second ✕" chưa đúng | **MỞ** |
| LOW: focus về BODY sau activate | **MỞ** |

**Không còn finding chặn.** Đề xuất backlog: `Shift+Delete` trên tab = bỏ dấu (giữ 1 tab-stop APG).

## Verify `48d0e9c6` — 2 LOW (2026-12-02)

Chi tiết: `phase3-post-gate-4.md` · ảnh `post-gate/g-x16b-*`, `h-x17-*`.

| mục | kết quả |
|---|---|
| LOW-A một dấu ✕ + glyph cảnh báo | **ĐẠT** — `warning:1`, `close:1`, crop light+dark |
| LOW-B focus về tab | **ĐẠT** — Enter/Space → `DIV#chat-tab-tab-A role=tab`, `:focus-visible` true |
| Quan sát kèm: tab không có focus ring (`outline:'none'`, từ `6d60b069`) | **LOW pre-existing**, không phải đợt này |

**Không còn finding chặn.**

## Verify focus ring `3c36f88b` (2026-12-02)

Chi tiết: `phase3-post-gate-5.md` · ảnh `post-gate/p-x21-*`, `q-x19*`, `i-x20b-*`.

| mục | kết quả |
|---|---|
| Focus tab inactive bằng phím | **TRƯỢT** — inline `outline:'none'` (`ChatTabBar.tsx:238`) đè rule class; `:focus-visible true` nhưng computed `none` |
| Focus nút bỏ dấu | **ĐẠT** — `solid 2px` accent light+dark |
| Click chuột tab | **ĐẠT** — không viền |

Fix: bỏ `outline:'none'` khỏi inline style tab, chuyển sang CSS (rule thường trước, `:focus-visible` sau).

## Chốt focus ring + toast (2026-12-02) — HEAD `b0180522` (phase 3)

Chi tiết: `phase3-post-gate-6.md` · ảnh `post-gate/p-x24-*`, `t-x24t-*`. Phạm vi theo chốt sếp: **chỉ ≥1280**.

| mục | kết quả |
|---|---|
| Focus tab inactive bằng phím | **ĐẠT** — `solid 2px rgb(47,98,216)` light / `rgb(106,155,255)` dark, offset 2px |
| Click chuột tab | **ĐẠT** — không viền |
| Toast 1280/1440/1680 | **ĐẠT** — overlap ray 0, cách 7px, đọc trọn |

**Phase 3: 0 finding chặn.**
