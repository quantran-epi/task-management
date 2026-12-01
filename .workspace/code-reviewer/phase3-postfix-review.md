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

## LOW-2 — `ad0bc379` camera/minimap: đúng hướng, còn 2 chỗ chưa dẫn xuất

- `--ai-office-side-w: 321px` = 320 flex-basis + 1px `border-left` **chỉ đúng khi** `box-sizing: border-box` áp lên `.ai-office-game__side`. Repo **không** có reset `* { box-sizing }` toàn cục (chỉ 11 khai báo rời rạc, không có selector universal; antd chỉ áp cho class `ant-*`). Nếu ai bỏ/di chuyển khai báo `box-sizing` hiện có thì rail thành 322px và lỗi 9px quay lại **im lặng** (test chỉ so chuỗi CSS, không đo). Đề nghị: thêm `box-sizing: border-box` ngay trong rule `.ai-office-game__side`, hoặc `calc(320px + 1px)` với comment, để con số 321 có nguồn tại chỗ.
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
