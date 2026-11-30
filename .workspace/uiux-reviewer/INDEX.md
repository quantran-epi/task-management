# uiux-reviewer — INDEX

Cập nhật: 2026-11-30 · Branch `pre-v1.6-baseline` · Coordinator: `task-management-67`
Vai trò: rà UI/UX, **không sửa code**.

## Lượt rà

| Wave / commit | Verdict | File chi tiết |
|---|---|---|
| Round 1 (`6a2e6d8c`/`d0519911`/`ac40083a`) | CHANGES REQUESTED — 1 BLOCKER, 3 HIGH, 5 MEDIUM, 5 LOW | `261130-q5y.md` §Round 1 |
| Round 2 (`e7213ef3`) | 1 MEDIUM + 2 LOW — hết BLOCKER/HIGH | `261130-q5y.md` §Round 2 |
| Round 3 (`a4b0e437`) | 1 MEDIUM + 2 LOW — hết BLOCKER/HIGH | `261130-q5y.md` §Round 3 |
| Round 4 (`5bc4abdd`) | 1 MEDIUM — R3-M1/L1/L2 đóng, còn R4-L4 | `261130-q5y.md` §Round 4 |
| Round 5 (`5eea0fa5`) | 1 LOW — R4-L4 ĐÓNG, không hồi quy; còn R5-L1 | `261130-q5y.md` §Round 5 |
| **Round 6 (`89400fd4`)** | **ZERO FINDINGS** — R5-L1 đóng, không hồi quy | `261130-q5y.md` §Round 6 |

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
