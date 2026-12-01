# Rà 6 commit sau vòng chốt — `e8b248bc..210853a8`

Ngày: 2026-12-02 · Export sạch `git archive HEAD -- src tests public index.html package.json vite.config.ts vite.chat.config.ts tsconfig.json eslint.config.mjs src-tauri` + `cp -al node_modules` + symlink `knowledge-server`. Đã `rm -rf`; đĩa 22.5GB trống.

Phạm vi: chỉ 6 commit `ad0bc379`, `6caee531`, `5ee4279c`, `878707d9`, `45259b0f`, `210853a8` (diff thật chỉ chạm 5 file `src/tests`).

## Verdict

**1 BLOCKER (a11y của chính P3-M3) + 2 MEDIUM + 2 LOW. Sạch về logic checkpoint, sai về bàn phím.**

Số đo: `ChatTabBar` + `chatTabCheckpoint` **25/25**; `chatTabCheckpoint` + `aiOfficeGameFlowV3` + `ChatTabBar` **31/31**; 6 suite game (Ux/V4/V5/RightPanel/Nav/Model) **78/79** — 1 fail **pre-existing**, xem ở dưới. `tsc` rc=0, `eslint` rc=0.

## BLOCKER-1 — Nút bỏ dấu gián đoạn: bàn phím không bấm được, và Enter/Space chọn tab thay vì bỏ dấu

**Ở đâu**: `src/components/ai/ChatTabBar.tsx:150-160` (nút) và `:520-541` (`handleKeyDown` của tab).

**Đo** (export sạch, probe jsdom thật với `ChatTabBar`):

```
K1 Enter trên nút dismiss  ⇒ onDismissInterrupted = 0, onSelectTab = 1
K2 Space trên nút dismiss  ⇒ onSelectTab = 1
```

Nguyên nhân: `onKeyDown` của `<div role="tab">` **bong bóng** từ nút con, và nó `preventDefault()` cho `Enter`/`Space` **trước khi** trình duyệt kích hoạt click native của `<button>` ⇒ nút dismiss **không bao giờ chạy được bằng bàn phím**; thay vào đó tab bị chọn. Đây đúng là lớp lỗi P3-M3 định sửa ("không có đường thoát"), tái sinh cho người dùng bàn phím / screen reader.

**Fix tối thiểu** (một trong hai, đều 1 dòng):
- chặn bong bóng ở nút: `onKeyDown={(e) => e.stopPropagation()}` — nhưng phải giữ `Enter`/`Space` kích hoạt click native nên **không** `preventDefault`; hoặc
- trong `handleKeyDown` của tab: `if (e.target !== e.currentTarget) return;` (chỉ xử lý khi chính tab có focus). Cách này cũng sửa luôn MEDIUM-1 bên dưới.

**Mutation chứng minh test hiện tại KHÔNG bắt**: đã có sẵn 2 mutation đỏ cho hành vi chuột (`onDismissInterrupted` no-op ⇒ đỏ; `updateChatTab` no-op ⇒ đỏ) ⇒ **chuột được phủ, bàn phím thì không**.

## MEDIUM-1 — Cùng gốc: nút con của tab làm hỏng roving tabindex của tablist

**Đo**:

```
K3 tab không active: tabIndex = -1, nhưng nút dismiss bên trong có tabIndex hiệu dụng = 0
PF3 tab đang active: dismiss cũng = 0
```

⇒ Tablist khai báo roving tabindex (`tabIndex={isActive ? 0 : -1}`) nhưng mỗi nút dismiss là một tab-stop riêng. Với N tab đang gián đoạn, `Tab` đi qua N nút ẩn (tab không active vẫn lọt vào tab order) — phá khuôn arrow-key-only của tablist. Đồng thời:

```
PF6 Delete khi focus ở nút dismiss ⇒ onCloseTab = 1  (đóng tab)
```

`handleKeyDown` của tab nhận `Delete` từ nút con ⇒ người dùng đang ở nút "Bỏ dấu gián đoạn" bấm Delete sẽ **đóng tab** — đúng loại hành vi phá hoại mà nút này sinh ra để tránh. Nút "Đóng tab" cũ có `tabIndex={-1}` đúng; nút mới thiếu.

**Fix**: `tabIndex={-1}` cho nút dismiss + `if (e.target !== e.currentTarget) return;` ở `handleKeyDown`. Nếu muốn nút vẫn tới được bằng bàn phím thì cả hai điều trên **vẫn cần** (nút không nằm trong tab order của tablist là đúng chuẩn ARIA tabs; affordance phụ nên mở bằng phím trong tab, ví dụ `Delete`/`Backspace` đã có, hoặc thêm phím riêng).

## MEDIUM-2 — Badge "Bị gián đoạn" hiện trong ~1 giây của MỌI lượt gửi bình thường

**Đo** (làm chậm prelude 800ms, giống production vì P1–P2 có DB đọc + discovery):

```
W1 +250ms sau khi bấm Gửi: aria-label = "… — Bị gián đoạn", nút dismiss HIỆN
W2 sau prelude (turn chạy): aria-label = "… — Đang xử lý",   nút biến mất
```

Nguyên nhân: `markCheckpoint` chạy trước `registry.submit` (`AIChatDrawer.tsx:1887`), còn `tabStatuses` chỉ thấy `processing` khi runtime publish `preparing` — tức sau P1/P2. Trong khoảng đó (production: vài trăm ms tới vài giây khi mạng/DB chậm) tab đọc "Bị gián đoạn" và mời bấm nút **xoá marker của lượt đang chạy**.

Hệ quả thật (không chỉ nhấp nháy): bấm nút đó lúc này thì lượt đang chạy **mất marker**; nếu app exit sau đó thì không còn dấu vết — đúng cái BLOCKER-1 vừa sửa, nhưng ở khoảng hẹp. Đo xác nhận: dismiss lúc running ⇒ `checkpoint = undefined` (`R2`).

**Fix rẻ**: hiện nút dismiss chỉ khi checkpoint **không thuộc** lượt đang chạy, hoặc đơn giản hơn: `tabStatuses` coi `processing` ưu tiên khi entry có `activePending` (registry đã biết). Không chặn release nếu chấp nhận cửa sổ ~1s, nhưng đừng để nó im lặng.

## LOW-1 — `updateChatTab` trong `handleDismissInterrupted` không scope theo turn

Bấm dismiss khi một lượt **vừa** ghi checkpoint mới (chuyển tab liên tục) ⇒ xoá marker của lượt mới. Cùng họ HIGH-1 cũ; repo đã có `clearChatTabCheckpointIfOwned(tabId, requestId)` — dùng nó với `requestId` của tab (đọc trước khi xoá) sẽ đúng ngữ nghĩa "bỏ dấu **này**". Hiện tại chỉ LOW vì cửa sổ rất hẹp, nhưng helper đã có sẵn nên sửa gần như miễn phí.

## LOW-2 — `ad0bc379` camera/minimap: **ĐÍNH CHÍNH — 321px ĐÚNG** (đo lại, xem §Đo ở cuối)

- **Rút phần sai**: tôi viết "`321px` chỉ đúng khi `box-sizing: border-box`". Đo thật trên build HEAD: `.ai-office-game__side` có `getComputedStyle().boxSizing === 'content-box'` và `getBoundingClientRect().width === 321` ⇒ 321 **chính là chiều rộng thật** của rail (320 content + 1px border). Reset ở `workbench-tokens.css:90-97` chỉ áp `html, body, #root`, `box-sizing` không kế thừa xuống rail. Coordinator đúng, uiux-reviewer đúng.
- Phần **còn lại** (LOW, không chặn): con số 321 đang **phụ thuộc ngầm** vào việc rail là content-box. Một `box-sizing: border-box` thêm vào rail (như bản WIP từng có) làm rail 320 ⇒ child absolute lùi 1px. Test `aiOfficeGameFlowV3` chỉ so chuỗi CSS, không đo. Một dòng `border-box` + `calc(320px + 1px)`, hoặc đổi hẳn sang border-box + 320 (như WIP), đều đóng được — nhưng **HEAD hiện tại (321, content-box) đang cho số đo đúng**, nên không phải finding chặn.
- `right: 130px` của `.ai-office-game__toasts` (`aiOfficeGame.css:464`) vẫn là số viết tay, **chồng vùng rail 321px** (130 < 321). Nó không phải finding mới (không nằm trong sweep lần này), nhưng là số cùng họ vừa sửa — nếu sweep đang mở thì nên gom luôn, không thì ghi backlog để lần sau không tưởng là đã sạch.
- Nhánh `max-width: 900px` **không bị ảnh hưởng**: block đó set `left: 8px; right: auto; max-width: calc(100% - 16px)` cho camera và `display: none` cho minimap ⇒ đè hết. Đúng như coordinator hỏi.

## LOW-3 — `45259b0f` watchdog: đúng phạm vi, một cảnh báo

`find "${TMPDIR:-/tmp}" -maxdepth 2 -type d -name client -mtime +1 -exec rm -rf {} +` chỉ khớp thư mục tên đúng `client` ở độ sâu ≤2, cũ hơn 1 ngày, và chỉ khi đĩa > 4GB. Rủi ro xoá nhầm: về lý thuyết một export verify đặt tại `$TMPDIR/<x>/client` cũng khớp. Thực tế export của wave này tên `crX/kq1/k9p`, và `client` là tên Chrome dùng — chấp nhận. **Không cần test** cho shell script này (không có harness shell trong repo); nếu muốn chắc, thêm `-path '*/client/*'`-style guard hoặc chỉ định dưới `$TMPDIR/.org.chromium.*`. Không chặn.

## Pre-existing (KHÔNG phải wave, xác nhận bằng export `e8b248bc`)

`src/components/ai/__tests__/aiOfficeGameRightPanel.test.ts` fail **1 case** cả ở `e8b248bc` (đo trên export riêng) lẫn HEAD:
`expect(src).toContain("active.id.startsWith('need-input-')")` — logic đã chuyển sang `aiOfficeGameModel.chatEscapeAction` bởi `e011fee9` (trước range). Test pin theo văn bản file cũ, chưa cập nhật. Không liên quan 6 commit này; ghi để không ai đổ oan.

## Trả lời trực tiếp các câu hỏi của coordinator

| Câu hỏi | Trả lời |
|---|---|
| dnd-kit `PointerSensor` có kéo tab khi bấm nút? | **Không.** `onPointerDown` của nút chạy trước, `stopPropagation` ⇒ listener `onPointerDown` dnd-kit không chạy ⇒ không tạo sensor, không kéo. Và `activationConstraint: {distance: 5}` cần 5px mới drag. ✅ |
| Nút có nằm trong tab order / phá arrow-key? | **Có, và có phá** — MEDIUM-1. `tabIndex` hiệu dụng 0 kể cả khi tab cha là `-1`. Arrow key **vẫn** đi đúng (đo `PF4`/`PF5`), nhưng `Delete` từ nút đóng tab (`PF6`), `Enter`/`Space` chọn tab (BLOCKER-1). |
| Race `handleDismissInterrupted` với turn đang chạy? | **Có, hai mặt**: (a) MEDIUM-2 — marker của lượt đang chạy bị xoá được, và badge hiện oan trong prelude; (b) không có ghi đè ngược lại (turn sau ghi marker mới thì dismiss cũ không xoá nó — vì `updateChatTab` ghi `undefined` vô điều kiện nên **thực ra có** thể xoá; xem LOW-1). |
| Test mới xanh giả? | **Không** — 2 mutation tự chạy đều đỏ: `onDismissInterrupted` no-op ⇒ đỏ; `handleDismissInterrupted` không ghi ⇒ đỏ. Nhưng test **chỉ phủ chuột**; bàn phím không có case ⇒ BLOCKER-1 lọt. |
| Cần test cho `45259b0f`? | Không bắt buộc; repo không có harness shell. |
| Còn hard-code `312px`? | Không (grep `right: 312px` = 0 ngoài comment/test). Còn `right: 130px` của toasts — xem LOW-2. |
| Nhánh `max-width:900px` bị ảnh hưởng? | **Không** — override `left/right/max-width` đầy đủ; minimap `display:none`. |

## Điều kiện trả lại

1. BLOCKER-1 phải sửa + 1 case bàn phím (mutation: bỏ `stopPropagation`/guard ⇒ đỏ).
2. MEDIUM-1 cùng chỗ sửa; assert `Delete` trên nút không đóng tab.
3. MEDIUM-2: hoặc chấp nhận và ghi trần trong code, hoặc ẩn nút khi lượt đang chạy.

---

# VÒNG 2 — đo lại sau `fe2f478b`/`c619939e` (2026-12-02 06:40)

Export sạch `git archive c619939e` (HEAD lúc đo), `cp -al node_modules`. Suite scoped: `ChatTabBar` + `chatTabCheckpoint` **35/35**, `aiOfficeGameFlowV3` + `ChatTabBar` + `chatTabCheckpoint` **40/40**; `tsc`/`eslint` chưa chạy lại sau `c619939e` (chỉ đổi thứ tự một dòng). Export đã xoá, `df -k /` = 20.6GB trống.

## 1. Trả lời bằng số đo — rail 321px ĐÚNG, nguồn 9px là `right: 312px` cũ

Đo trên Chrome thật (`playwright`, `channel:'chrome'`, build production `dist` tại `c619939e`, viewport 1280×900, mở AI Office 3D):

```
.ai-office-game__side  boxSizing = 'content-box'
                        computed width = '320px'   ← content
                        getBoundingClientRect().width = 321   ← + 1px border-left
                        offsetWidth = 321
.ai-office-game__stage rect.right = 892
.ai-office-game__camera rect.right = 885   ⇒ cách rail 7px (đúng chủ ý), KHÔNG tràn
window.innerWidth = 1280, docOffsetWidth = 1280 ⇒ không scrollbar
```

⇒ `--ai-office-side-w: 321px` **đúng**; `border-box` **không** áp lên rail (`html, body, #root` reset không kế thừa). Tôi rút phần sai của LOW-2.

Nguồn con số `stageRight 892 / camRight 901` mà coordinator đo được: **CSS của commit trước `ad0bc379`**, không phải của build hiện tại. Tôi tái hiện bằng cách tiêm `right: 312px` vào chính build HEAD:

| width | HEAD camRight | + `right:312px` | stageRight | tràn |
|---|---|---|---|---|
| 960 | 565 | 581 | 572 | **+9** |
| 1000 | 605 | 621 | 612 | **+9** |
| 1100 | 705 | 721 | 712 | **+9** |
| **1280** | **885** | **901** | **892** | **+9** ← khớp số coordinator |
| 1440 | 1045 | 1061 | 1052 | **+9** |
| 1680 | 1285 | 1301 | 1292 | **+9** |
| 1920 | 1525 | 1541 | 1532 | **+9** |

`right: 312px` = rail 321 + 7 gap − 16 sai. `ad0bc379` thay bằng `calc(321px + 7px)` ⇒ hết tràn. Minimap dùng cùng calc ⇒ cùng kết quả. Đo hết 7 mốc: camRight luôn = stageRight − 7.

## 2. Câu hỏi ARIA — nút đóng tab cũ `tabIndex={-1}` + không `onKeyDown`: **hành vi chuẩn APG**, không phải thiếu sót

Trích **WAI-ARIA Authoring Practices, Tabs Pattern → Keyboard Interaction** (https://www.w3.org/WAI/ARIA/apg/patterns/tabs/):

> "For the tab list: **Tab**: When focus moves into the tab list, places focus on the active tab element. When the tab list contains the focus, **moves focus to the next element in the page tab sequence outside the tablist**, which is the tabpanel unless the first element containing meaningful content inside the tabpanel is focusable."

> "**Delete** (Optional): If deletion is allowed, deletes (closes) the current tab element and its associated tab panel, sets focus on the tab following the tab that was closed… As an alternative to Delete, or in addition to supporting Delete, the delete function is available in a context menu."

Tức chuẩn yêu cầu tablist là **một** điểm dừng Tab duy nhất; hành động đóng tab phải là phím **trên chính tab** (Delete) hoặc menu ngữ cảnh, **không** phải control con riêng trong tab order. Vậy nút "Đóng tab" `tabIndex={-1}` + đóng bằng `Delete` trên tab là **đúng APG**. Nó vẫn chiếm chỗ trong accessibility tree (probe CDP AX tree: `button "Đóng tab"` vẫn xuất hiện, tab có `focusable: true`), chỉ không nằm trong Tab order.

Đo thêm để chắc: `Tab` từ tab ⇒ focus rời tablist (BODY), đúng câu "moves focus to the next element outside the tablist"; với `tabIndex=0` thì Tab dừng giữa tablist — sai chuẩn.

⇒ **Kết luận cho worker**: nút cũ là chuẩn, nhưng **ĐỪNG bảo worker "làm y hệt nút cũ" mà không nói hệ quả**. Hệ quả của `tabIndex={-1}`: bấm được bằng **chuột** và bằng **screen reader điều hướng theo AX tree**, nhưng **không tới được bằng Tab thuần**. Với nút bỏ dấu gián đoạn, muốn người bàn phím dùng được **mà vẫn đúng APG** thì cần **một phím trên tab** (ví dụ `Delete` đã đóng tab — cần phím riêng, hoặc dời "bỏ dấu" vào menu ngữ cảnh/aria-describedby), **không** đưa nút con vào tab order.

Bản WIP/HEAD hiện tại chọn **ngược chuẩn**: `tabIndex={isActive ? 0 : -1}` trên nút con ⇒ thêm 1 tab-stop trong tablist khi tab active. Không phải lỗi chặn (nó Tab tới được, đúng hơn là "không tới được"), nhưng **không phải APG** và tab không active vẫn có `-1` (đúng) — chỉ tab active sinh stop phụ. Comment trong code nói "`-1` cho mọi tab sẽ khiến marker không có đường bàn phím" — **lập luận đó sai theo APG**: đường đúng là phím trên tab, không phải đưa control con vào tab order.

## 3. Rà `fe2f478b` + `c619939e` — nghiệm thu 3 finding của tôi

| Finding | Sửa | Mutation tự chạy | Verdict |
|---|---|---|---|
| **BLOCKER-1** Enter/Space bị tab nuốt, Delete đóng tab | `if (e.target !== e.currentTarget) return;` (`ChatTabBar.tsx:525`) | **M1** bỏ guard ⇒ đỏ 2 case (`Enter and Space…`, `Delete/Backspace…`) | **ĐÓNG** |
| **MEDIUM-2** badge nhấp nháy + dismiss xoá marker lượt đang chạy | `liveTurnIdsRef` + `tabStatusFor` (`ChatTabBar.tsx:59-66`, `AIChatDrawer.tsx:1928,1387`) | **M2** bỏ `&& !isLive` ⇒ đỏ `a marker owned by a live turn…` | **ĐÓNG** (integration case có; nhưng xem §4) |
| **LOW-1** dismiss xoá mù marker | `clearChatTabCheckpointIfOwned(tabId, tab.checkpoint.requestId)` | **M5** trả `updateChatTab(… undefined)` ⇒ **XANH 35/35** | **CODE ĐÚNG, TEST KHÔNG CÓ RĂNG** |

## 4. Test-teeth còn thiếu (không phải bug — ghi để không tưởng đã khoá)

Đo trên export `c619939e`, mỗi mutation chạy từng lần:

| Mutation | Kết quả | Nghĩa |
|---|---|---|
| **M3** `AIChatDrawer` luôn truyền `checkpointIsLive = false` | **XANH 11/11** | Case "a marker owned by a live turn…" chỉ chứng minh `turnStatus === 'preparing'` che badge (early-return trong `tabStatusFor`), **không** chứng minh `isLive`. Nếu bỏ `liveTurnIdsRef` khỏi drawer, integration vẫn xanh. Unit case trong `ChatTabBar.test.tsx` (M2) mới là cái bắt được. |
| **M4** dời `liveTurnIdsRef.current.add()` xuống **sau** `await markCheckpoint` (đúng là revert `c619939e`) | **ĐỎ** ở `tests/ai/aiOfficeGameChatSearch.test.ts` (`addsBeforeCheckpointWrite`) | **Tôi sai** ở bản trước: tôi chỉ chạy `ChatTabBar` + `chatTabCheckpoint` nên không thấy. Test source-order đã có sẵn trong `c619939e`, đúng lớp "khoá thứ tự". |
| **M5** xoá mù (LOW-1) | **XANH 35/35** | `handleDismissInterrupted` dùng đúng helper, nhưng không có case "dismiss khi row đã mang requestId khác". |

Không cái nào chặn release: code hiện tại đúng cả 3. **Đính chính:** M4 **có** test bắt (`aiOfficeGameChatSearch.test.ts` → `addsBeforeCheckpointWrite`, source-order trong `c619939e`) — bản trước tôi chạy thiếu file, báo "xanh" là sai. Còn M3 (integration case không chứng minh `isLive`) và M5 (dismiss xoá mù) thật sự không có test nào bắt; nếu muốn khoá thì cần (a) test `tabStatusFor`/drawer mà `turnStatus` không che được, (b) test ownership: seed checkpoint của `turn-A`, row bị `turn-B` chiếm rồi dismiss ⇒ không được xoá.

## 5. `tsc`/`eslint` sau `c619939e`

Coordinator đã chạy `npx tsc --noEmit` trên export sạch `c619939e` ⇒ rc=0; tôi không chạy lại.


---

# VÒNG 3 — nghiệm thu `9fc02608` (tabIndex cố định + 2 test teeth)

Export sạch `git archive 9fc02608` + `src-tauri` + symlink + `cp -al node_modules`. 3 file theo chỉ định: **58/58**. Mutation chạy từng lần. Export đã xoá, `df -k /` 20.6GB trống.

## 1. ARIA — `tabIndex={-1}` cố định: ĐẠT

Đo Chrome thật (build production `dist` của `9fc02608`, 1280, seed 2 tab có checkpoint):

```
button[aria-label="Bỏ dấu gián đoạn của tab K1"]  tabIndex = -1   (tab ACTIVE)
button[aria-label="Bỏ dấu gián đoạn của tab K2"]  tabIndex = -1   (tab inactive)
focus tab chat K1 (tabIndex=0) → Tab  ⇒ document.activeElement = button "Mở tab chat AI mới", role=null,
                                          closest('[role="tablist"]') = null  ⇒ rời tablist, KHÔNG dừng ở nút con
focus nút dismiss (đường AX tree) → Enter ⇒ checkpoint K1 = null, K2 giữ nguyên ⇒ dismiss chạy, không chọn tab
```

Mutation: trả về `tabIndex={isActive ? 0 : -1}` ⇒ đỏ `the marker sits OUTSIDE the tab order on every tab (APG: one tab stop per tablist)`; bỏ guard `e.target !== e.currentTarget` ⇒ đỏ 2 case Enter/Space + Delete. Comment mới trong code nói đúng hệ quả (bàn phím không Tab tới, đường thoát là gửi lượt mới; pointer + AX tree dùng được). **ĐẠT.**

## 2. M3 — test có răng: ĐẠT (xác nhận độc lập)

Mutation `checkpointIsLive = false` (drawer) ⇒ **đỏ** `a LIVE turn keeps the badge off even when no runtime status is published (MEDIUM-2 wiring)`. Đây là ca mà `turnStatus` KHÔNG che được (checkpoint mới, chưa publish `preparing`) — đúng hướng tôi đề nghị. **ĐẠT.**

## 3. M5/LOW-1 — code đổi sang `requestId` của lần render: ĐẠT

`ChatTabItem.interruptedRequestId` → `onDismissInterrupted(tabId, requestId)` → `clearChatTabCheckpointIfOwned` với id **của lần render**, không đọc lại row lúc click.

Mutation `clearChatTabCheckpointIfOwned → updateChatTab(… checkpoint: undefined)` ⇒ **đỏ** `dismiss clears only the marker the tab SHOWS — a newer turn's marker survives (LOW-1)`.

Chrome thật: hai tab active/inactive, click dismiss tab K2 ⇒ chỉ `k2.checkpoint` về null, `k1` giữ nguyên ⇒ đúng ngữ nghĩa "xoá marker đang thấy". **ĐẠT.**

## Verdict

**Sạch — 0 finding chặn trên `9fc02608`.** BLOCKER-1, MEDIUM-1, MEDIUM-2, LOW-1, LOW-2 (rút), ARIA tab-stop: tất cả đóng, mỗi cái có mutation đỏ hoặc số đo Chrome. Không còn mục nào tôi biết mà chưa đóng trong phạm vi Phase 3 UIUX này.

Điều kiện môi trường để đạt trên: nút dismiss phải giữ guard `e.target !== e.currentTarget` (mutation A2 đỏ) — nếu ai gỡ khi refactor tablist thì BLOCKER-1 trở lại và test sẽ bắt.

## Phụ lục vòng 3 — chéo với uiux (2 LOW mới của họ)

uiux đã đo độc lập cùng build và ra 5/5 + MEDIUM-2 ĐẠT; tôi xác nhận số của họ khớp (24×24, gap 7px, retry không nhấp nháy). Hai điểm LOW của họ tôi **xác nhận là thật**, không phải chặn:

1. **Hai dấu ✕ trên một tab.** Đo Chrome của họ: dismiss right 981, close left 1045 cách 64px, glyph 10px warning vs 9px xám. Comment ở `ChatTabBar.tsx:137-139` nói "removes the second ✕" **không đúng với code hiện tại** — `marker` vẫn render `<CloseOutlined>` (`:142`). Đây là comment sai + kỳ vọng thiết kế chưa đạt; sửa rẻ: đổi glyph marker (↺ / `ReloadOutlined`) hoặc bỏ glyph, giữ dot + tooltip, hoặc sửa comment cho khớp.
2. **Sau Enter/Space trên nút, focus rơi về `BODY`.** Nút unmount cùng marker ⇒ trình duyệt mất focus; người bàn phím phải Tab lại từ đầu (đo `activeTag: "BODY"`). Gợi ý: sau `onDismissInterrupted`, `tabElementsRef.current[index]?.focus()`. LOW vì thoát được, nhưng đúng họ a11y.

Không cái nào ảnh hưởng verdict "sạch 0 finding chặn" của tôi.
