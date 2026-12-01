# UI/UX rà Phase 3 — bề mặt mới: badge game chat, TranscriptSearchBar, highlight row, báo gián đoạn

Ngày: 2026-12-02 · Branch `pre-v1.6-baseline` · Rev rà: **`329fe9fe`** (build tĩnh từ `git archive`, Chrome thật)
Phạm vi: **chỉ 4 bề mặt mới** của Phase 3. Phần cũ đã ZERO ở `89400fd4`/`a5424d6d` — không rà lại.
Người rà không sửa `src/`.

## Verdict

**2 HIGH + 4 MEDIUM + 5 LOW.** Không có BLOCKER UI/UX. Hai HIGH đều là thứ người dùng thật gặp ở cấu hình
mặc định (badge không đọc được chữ số; ô tìm co còn 14px ở bề rộng mặc định của panel).

Lưu ý phối hợp: cùng lúc có **code-reviewer** báo `BLOCKER-1` (checkpoint bị chính đường app-exit xoá,
commit `32050250`). Bản đo dưới đây chạy trên export **`329fe9fe`** (trước fix); fix đang nằm trong working
tree chưa commit. Fix đó **không đổi** kết luận nào về UI/UX dưới đây — nó làm marker *sống lâu hơn*,
tức các finding về "không có đường thoát / không có copy" càng đúng.

| ID | mức | bề mặt | vấn đề |
|---|---|---|---|
| **P3-H1** | HIGH | badge chưa đọc (game) | Chữ số trắng trên nền cyan `#22d3ee` = **1.81:1**, trượt AA (cần 4.5:1). Cả light và dark như nhau |
| **P3-H2** | HIGH | `TranscriptSearchBar` | Ở panel docked 900px (Tauri `minWidth` mặc định) ô nhập co còn **14px**; ở game modal 375px còn **14px**, nhãn đếm co còn **0px**, bar tràn 3–12px |
| P3-M1 | MEDIUM | `TranscriptSearchBar` (game) | Esc trong ô tìm **đóng cả modal chat** thay vì xoá từ khoá — mất ngữ cảnh người dùng đang tìm |
| P3-M2 | MEDIUM | highlight (game) | Row **user** khớp tìm kiếm bị mất nền nhận diện: `#e4ecff → #f7f8fa` (light), `#1e3156 → #171d27` (dark). Tin của "Bạn" hết trông là của mình |
| P3-M3 | MEDIUM | trạng thái gián đoạn | Với người nhìn: chỉ có **chấm vàng + icon ↻**, không một chữ; copy "Bị gián đoạn" chỉ tồn tại trong span 1×1px sr-only + `aria-label`. **Không có đường thoát** — checkpoint nằm tới lượt kế tiếp của tab đó |
| P3-M4 | MEDIUM | banner gián đoạn | `InterruptedBanner` hiện **không thể chạm tới** (không chỗ nào ghi `TabRuntime.status='interrupted'`). Nếu chạm được: nút **"Tiếp tục" không nối lại được gì** (draft sau restart rỗng) nhưng vẫn xoá banner → copy hứa nhiều hơn làm được |
| P3-L1 | LOW | badge chưa đọc | `offset={[-6, 4]}` làm badge **đè lên chữ "Chat"** 4.5×2.5px |
| P3-L2 | LOW | camera row game | Ở ≤480px cả hàng camera (gồm nút 💬 Chat mới) vẽ **ngoài vùng stage bị clip** — chỉ còn đồng hồ bấm được. Lỗi hàng có sẵn (baseline cũng clip 6/9 control), phase 3 thêm control mới vào đúng vùng hỏng |
| P3-L3 | LOW | game modal | Hai nút cùng chữ **"Xoá"** hiện cùng lúc (xoá transcript ở header + xoá tìm kiếm). `aria-label` khác nhau, chữ nhìn thấy giống nhau |
| P3-L4 | LOW | highlight | Nửa "nền" của highlight gần như vô hình: light `#f7f8fa` trên log `#ffffff` = **1.06:1**; dark `#171d27` trên `#1c2330` = **1.07:1**. Chỉ vạch trái 3px làm việc |
| P3-L5 | LOW | `TranscriptSearchBar` | `type="search"` bật nút xoá native của Chrome cạnh nút "Xoá" → hai affordance xoá |

## Điểm đã PASS (đo, không đoán)

- **aria-label** đúng định dạng: `Mở hội thoại Văn phòng AI, 3 tin chưa đọc`; khi 0 tin → `Mở hội thoại Văn phòng AI` (bỏ mệnh đề), AntD **không render** phần tử badge (không có badge rác).
- **Đếm đúng**: broadcast có 3 row agent → badge `3`; row user không tính; cursor = row mới nhất → badge biến mất.
- **Bàn phím**: Enter/Shift+Enter bước và **wrap** đúng, nhãn đổi `N kết quả` → `1/N kết quả`, `aria-live="polite"` trên nhãn; Esc trong ô tìm ở **drawer** xoá từ khoá và bỏ tô, bar giữ nguyên (đúng).
- **Không lọc row**: mọi row vẫn render, chỉ tô; test `TranscriptSearchBar.test.tsx` pin thêm "không đọc DB lần hai".
- **Highlight tương phản vạch trái**: light `#2f62d8` trên `#f0f7ff` = **5.04:1**, dark `#6a9bff` trên `#171d27` = **6.24:1** — đạt ≥3:1 cho UI.
- **Active match** phân biệt được với match thường: drawer = thêm ring 2px quanh bubble; game = ring 2px toàn row (đo `inset 0 0 0 2px`).
- **Không tràn ngang ở 1280**: bar drawer 293px, ô nhập 134px, `overflowX=0`.
- **Không pageerror** ở mọi lượt (game light/dark, drawer light/dark, 320/375/480/560/900/1280).

## Bằng chứng theo finding

### P3-H1 — Badge chưa đọc 1.81:1
`AIOfficeGame.tsx:2707` dùng `<Badge count=… size="small">`; barrel `components/ui/badge.tsx:12` mặc định
`status='info'` → nền `statusColorMap.info = #22d3ee` (cả 2 theme, `tokens.ts:143`), AntD vẽ chữ trắng.
Đo computed: `background rgb(34,211,238)` / `color rgb(255,255,255)`, font 10px.
`Ảnh: phase3-uat/zoom-badge-light.png`, `zoom-badge-dark.png`, `p3-game-badge-{light,dark}.png`, `p3h-report.json`.
Đối chứng trong repo: các badge `count` khác đều truyền nền tường minh (`TitleBar.tsx:264` `--danger`,
`TelegramMonitorView.tsx:689` `#ef4444`), riêng badge mới dùng mặc định.
Đề xuất: `style={{ backgroundColor: 'var(--danger)' }}` (hoặc token `colorError`) như các chỗ khác — trắng trên
`#d1484f` = 4.42:1, vẫn dưới 4.5 với 10px; nên dùng `colorErrorText`/đậm hơn hoặc tăng font. **Không tự sửa.**

### P3-H2 — Ô tìm co còn 14px
`TranscriptSearchBar.tsx:84-129`: một hàng `flex` không wrap, ô nhập `flex:1; minWidth:0`, sau nó là
`span` nhãn + 3 `Button size="small"`. Ba nút + nhãn ăn hết bề rộng trước khi ô nhập được chia phần.

| cấu hình | bar | ô nhập | nhãn đếm | overflowX |
|---|---|---|---|---|
| drawer 1280 (panel ~384px) | 293 | 134 | 0 (chưa gõ) | 0 |
| **drawer 900 (panel 198px, mặc định Tauri)** | 198 | **14** | 53 | **12** |
| **game modal 375 (modal 176px)** | 154 | **14** | **0** | 3 |

Gõ được nhưng **không đọc được** mình đang gõ gì; ở game nhãn "N kết quả" biến mất hoàn toàn.
`Ảnh: phase3-uat/p3-drawer-900-typed.png` (thấy rõ ô nhập trống trơn, chỉ nhãn "2 kết quả" + 3 nút),
`p3-game-modal-375.png`, `p3e-report.json`, `p3c-report.json`.
Ghi chú: 900 là **`minWidth` Tauri** và panel phải mặc định `rightPanelSize: 25` (`layoutStore.ts:132`) →
đây là trạng thái thường gặp, không phải cấu hình lạ.
Đề xuất (khi mở web/PWA hoặc nếu sếp muốn siết): `flex-wrap: wrap` cho bar, hoặc ẩn nút chữ khi bar < 260px,
hoặc cho ô nhập `minWidth: 80px` và để bar tự cao 2 dòng như header chat game đã làm ở `ac55ef72`.

### P3-M1 — Esc trong ô tìm game đóng modal
`AIOfficeGame.tsx:562-570`: capture listener trên `document` chạy **trước** handler React của input
(`TranscriptSearchBar.tsx:100-107`), nhánh `chatOpen` không hỏi `typingInForm` → gọi `closeChatModal()`.
Đo: trước `{modal:true, value:'hoa don', count:'2 kết quả'}` → sau `{modal:false, bar:false}`.
`Ảnh/JSON: phase3-uat/p3c-report.json` (`escapeInGameSearch`).
Ở drawer thì đúng (Esc chỉ xoá, `p3e-report.json` `drawerEscape1280`).
Đề xuất: trong nhánh `chatOpen`, nếu `activeElement` là input tìm đang có giá trị thì `return` (để handler
của input xử lý), giống cách nhánh `need-input-` đã blur.

### P3-M2 — Match làm mất nền bubble user (game)
`AIOfficeGame.tsx:2859-2866`: style match đặt `background: var(--bg-elev…)` cho **mọi** row khớp, đè
`background: var(--accent-soft…)` mà `.ai-office-game__chat-msg.user` (`aiOfficeGame.css:558`) đang cho row user.
Đo trước/sau khi gõ `hoa don`:

| theme | user bubble trước | khi khớp |
|---|---|---|
| light | `rgb(228,236,255)` | `rgb(247,248,250)` |
| dark | `rgb(30,49,86)` | `rgb(23,29,39)` |

`Ảnh: phase3-uat/p3-userrow-match-{light,dark}.png`, `phase3-uat/p3d-report.json`.
Đề xuất: chỉ đặt `background` cho row agent, hoặc dùng lớp nền riêng (`outline`/vạch trái) và giữ `background`
của `.user`. Row agent vẫn phân biệt được bằng vạch trái 3px.

### P3-M3 / P3-M4 — Trạng thái gián đoạn: không copy, không lối thoát, banner chết
- Nguồn duy nhất là `ChatTab.checkpoint` → `tabStatuses` (`AIChatDrawer.tsx:1360-1379`).
- UI: `ChatTabBar.tsx:105-111` vẽ `<Badge status="warning"/> + ReloadOutlined`; chữ trạng thái duy nhất nằm
  trong span sr-only 1×1 (`ChatTabBar.tsx:216-232`) và trong `aria-label` của tab.
  Đo: tab `aria-label = "Hội thoại chung — Bị gián đoạn"`, chữ nhìn thấy chỉ là chấm+icon
  (`Ảnh: phase3-uat/zoom-tab-interrupted.png`, `p3b-report.json`).
- `InterruptedBanner` (`AIChatDrawer.tsx:2546`) chỉ render khi `activeRuntime?.status === 'interrupted'`.
  **Grep toàn `src`: không có chỗ nào gán `TabRuntime.status = 'interrupted'`** — chỉ có 2 chỗ patch `'idle'`
  (`:2551`, `:2554`) và `TURN_STATUS_TO_TAB` không map tới `interrupted`. Vì vậy banner **không thể hiện**
  trong ca checkpoint (đo: 0 `.ant-alert`, không có "Tiếp tục"/"Bỏ qua" trong body — `p3e-report.json` `bannerAbsent`).
- Vì không có ai ghi status đó, đường thoát duy nhất của "gián đoạn" là **gửi một lượt mới trên tab đó** và để
  nó kết thúc (`.then/.catch` mới `clearOwnCheckpoint`). Không có dismiss, không có tooltip giải thích.
- Kể cả nếu banner chạm được: `onContinue` = `patch(status:'idle')` + gửi `activeRuntime.draft`; sau restart
  `draft` rỗng ⇒ bấm "Tiếp tục" chỉ **tắt banner**, không nối lại gì. Copy "Chọn hành động để tiếp tục" hứa
  nhiều hơn sự thật (DESIGN §12.3 đã ghi "chỉ báo, không resume" — copy chưa phản ánh điều đó).
- Icon ↻ (ReloadOutlined) gợi ý "chạy lại/khôi phục" — trái với "chỉ để báo".

Đề xuất: thêm `title`/tooltip trên tab ("Lượt trước bị cắt khi ứng dụng đóng — không tự chạy lại"), và
hoặc một nút "Đã hiểu" (xoá checkpoint của tab) ở chỗ tab đang active, hoặc đổi copy banner nếu định nối.
**Không tự sửa** — đây là quyết định sản phẩm; nếu muốn banner thật hoạt động thì phải thêm writer
`status:'interrupted'` cho đúng tab active sau remount.

### P3-L1 — Badge đè chữ
Đo text "💬 Chat" range `x 846–886`, badge `x 882–895` → đè 4.5px ngang, 2.5px dọc
(`p3h-report.json` `badgeOverlap`). Nhìn ảnh zoom thấy góc chữ "t" chạm vòng tròn.

### P3-L2 — Hàng camera ≤480px vẽ ngoài vùng clip
`aiOfficeGame.css:600` (block `max-width:900px`) đặt `top:184px; left:8px; right:auto; max-width;
flex-wrap:wrap`; hàng wrap cao 471px trong stage cao 404px, stage `overflow:hidden`.
Đo hit-test tại 375: chỉ `🌗 Giờ` nằm trong stage và bấm được; `OV…Top` ở `bottom≈529` (stage bottom 504);
**`F` và `💬 Chat` ở `bottom≈687` → hoàn toàn ngoài clip**. Baseline `a5424a6d` giống hệt (clip 6/9 control,
không có nút Chat) ⇒ **lỗi hàng có sẵn**, phase 3 chỉ thêm control mới vào cuối hàng — nhưng đó lại là
control duy nhất của phase, nên nói rõ: ở pane dọc 178px nút Chat mới không tới được.
Ở **900** (Tauri min): hàng 384px, nằm gọn trong stage (`right 627 < 833`), 1 dòng, không đè control khác.
`Ảnh: phase3-uat/p3-camera-900.png`, `p3-camera-375.png`, JSON `p3f-report.json`, `p3g-head.json`, `p3g-base.json`.

### P3-L3 — Hai nút "Xoá"
Header chat game có "Xoá" (xoá transcript, có tooltip) và bar tìm có "Xoá" (`aria-label="Xoá tìm kiếm"`).
Người nhìn thấy hai chữ "Xoá" cạnh nhau trong cùng modal (`p3-game-search-light.png`).

### P3-L4 — Nửa nền của highlight vô hình
Xem bảng đo ở trên (1.06–1.07:1). Vạch trái 3px gánh toàn bộ tín hiệu; nền chỉ đủ để "có cảm giác sáng hơn"
khi nhìn kỹ. Không sai chuẩn (không phải text), nhưng nếu muốn tô rõ thì dùng `colorPrimaryBg` như drawer
(`ChatMessageList.tsx:428-433`) thay vì `--bg-elev`.

### P3-L5 — Hai affordance xoá
`type="search"` → Chrome hiện nút ✕ native (`-webkit-search-cancel-button: block`) cạnh nút "Xoá"
(`p3e-report.json` `focusRing`).

## Cách đo (tái lập)

```
git archive 329fe9fe | tar -x -C /tmp/uiux3-src
ln -s $PWD/node_modules /tmp/uiux3-src/node_modules
cd /tmp/uiux3-src && npx vite build --outDir /tmp/uiux3-dist
node .workspace/uiux-reviewer/p3-probe.mjs  --dist /tmp/uiux3-dist --out /tmp/uiux3-out   # badge/search/banner khung
node .workspace/uiux-reviewer/p3b-probe.mjs …   # zero-unread, camera 900, checkpoint→drawer
node .workspace/uiux-reviewer/p3c-probe.mjs …   # Esc, 375 modal, drawer 900, tint dark
node .workspace/uiux-reviewer/p3d-probe.mjs …   # bubble user khi khớp
node .workspace/uiux-reviewer/p3e-probe.mjs …   # Esc drawer, focus ring, 900 typed, banner absent
node .workspace/uiux-reviewer/p3f-probe.mjs …   # hàng camera 320/375/480/560
node .workspace/uiux-reviewer/p3g-probe.mjs --tag head|base   # hit-test trong clip, so baseline
node .workspace/uiux-reviewer/p3h-probe.mjs …   # badge overlap + ô nhập 1280
node .workspace/uiux-reviewer/p3-zoom*.mjs      # ảnh zoom 3x
```

`node .workspace/uiux-reviewer/<file>.mjs` từ repo root (playwright resolve từ `node_modules` repo).
Test scoped trên export: **không chạy được** trong `/tmp` vì `vite` deny path worker `pdfjs-dist` ngoài root
(`Denied ID .../node_modules/pdfjs-dist/...`) — đây là giới hạn harness, không phải lỗi code. Các suite
`TranscriptSearchBar` / `useGameChatUnread` / `gameChatCursor` / `chatTabCheckpoint` đã được code-reviewer
chạy xanh trên export sạch (`32050250`, 49/49 ×2). Trong working tree hiện tại chúng **không chạy** vì
`src/components/ui/form.tsx` (WIP ngoài phạm vi) import `./native/classNames` và `./openidea/Input.module.css`
chưa tồn tại — cây làm việc bẩn, không phải hồi quy Phase 3.

## Môi trường

Chrome thật qua Playwright (channel `chrome`, headless), 1280×900 / 900×700 / 560 / 480 / 375×812 / 320×812,
light + dark qua `localStorage.taskmate_theme`. Seed IndexedDB trực tiếp (`chatThreads`, `chatMessages`,
`chatTabs`, `aiTeams/aiLeads/aiEmployees`, `settings`) — không đụng DB thật.
Server tĩnh + Chrome đã đóng sau mỗi lượt; export/dists trong `/tmp` đã `rm -rf`. Đĩa sau khi xong: ~2.2GB free.

Bằng chứng: `phase3-uat/` (ảnh + 9 file JSON), probe trong `.workspace/uiux-reviewer/p3*.mjs`.
