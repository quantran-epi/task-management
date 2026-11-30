# UIUX-REVIEW — Wave 261130-q5y (Task C/D/E) · Phase 2 Task 1

Reviewer: UI UX reviewer worker (không sửa code) · 2026-11-30 · Branch `pre-v1.6-baseline`
Phạm vi: chỉ UI/UX của commit `6a2e6d8c` (C), `d0519911` (D), `ac40083a` (E). Logic race → code reviewer.
Bằng chứng ảnh (build tạm từ cây nguồn hiện tại, seed 1 lead + 2 employee, mở game chat modal bằng click badge):

- `uiux-1280-light.png`, `uiux-1280-dark.png`
- `uiux-768-light.png`, `uiux-768-dark.png`
- `uiux-375-light.png`, `uiux-375-dark.png`

> Lưu ý môi trường: working tree **đang bị session khác sửa** (`AIChatDrawer.tsx`, `AiChatWidget.tsx`, `conversationRuntimeRegistry.ts`, `AIOfficeGame.tsx`, `ActiveAiTurnIndicator.tsx` mtime 21:13–21:20; refactor `EMPTY_UI_SIGNAL`/`subscribeUiSignal`). Vì vậy `npx vitest tests/ai/AIChatDrawerIsolation.test.tsx tests/ai/AiChatWidget.test.tsx` hiện fail 3 case (chip/queue/draft) và có lúc chết ở `form.tsx` resolve `./native/classNames`. Review dưới đây bám theo **nội dung đã commit**, không theo cây bẩn.

---

## BLOCKER

### B1. Approval card trong game modal không đọc được ở dark mode (tương phản 1.03:1)

`src/components/ai/aiOfficeGame.css:547`

```css
.ai-office-game__chat-approval { …
  border: 1px solid var(--warning, #d48806);
  background: var(--warning-bg, #fffbe6); font-size: 11px; }
```

`--warning-bg` **không tồn tại** trong token (grep `src/styles/tokens.ts`: chỉ có `--warning`; CSS build `dist` cũng chỉ có fallback). Nền kem `#fffbe6` giữ nguyên ở dark, còn chữ kế thừa `--fg-strong` của `.ai-office-game[data-theme='dark']` = `#f4f7fb`.

Đo thật từ Chrome (inject card, đọc `getComputedStyle`):

| mode | bg | body text | contrast |
|---|---|---|---|
| light | `rgb(255,251,230)` | `rgb(0,0,0)` | 20.2:1 ✅ |
| dark | `rgb(255,251,230)` | `rgb(244,247,251)` | **1.03:1** ❌ |
| dark | bg trên | `<b>` toolName `#6a9bff` | **2.61:1** ❌ |

Ảnh: `uiux-1280-dark.png`, `uiux-375-dark.png` — dòng `create_task` chỉ còn vệt mờ. Card chờ duyệt là **điểm chặn duy nhất** cho thao tác ghi dữ liệu, không đọc được = user không biết đang duyệt gì.

Gợi ý (không sửa): bỏ `--warning-bg`, dùng `rgba(232,161,58,.16)` như convention đã chốt ở 261124-vps, hoặc `colorWarningBg` của antd token.

---

## HIGH

### H1. Chip "Đang xếp hàng" bị ẩn khi đang park approval — trái DESIGN §C và trái test của chính wave

`src/components/ai/AiChatWidget.tsx:367` (HEAD)

```tsx
{!turn.pendingApproval && (turn.queuedCount ?? 0) > 0 && ( … Đang xếp hàng · N lượt … )}
```

DESIGN §C: *"Send khi conversation đang park approval: queue, không ẩn card … chip xếp hàng hiện"*; test `AIChatDrawerIsolation > waits…queues a send behind a parked approval` cũng expect chip hiện. Với HEAD, user gửi tin thứ 2 lúc card đang chờ → tin xếp hàng **im lặng**, không có dấu hiệu nào. (Cây bẩn đã lật điều kiện thành `(turn.queuedCount ?? 0) > 0` — đúng hướng nhưng chưa commit/chưa review.)

### H2. Game modal không có bề mặt "đang chạy / tool / stream" — đóng-mở chỉ còn nút Dừng

`src/components/ai/AIOfficeGame.tsx:2754-2763` là **toàn bộ** trạng thái runtime được vẽ:

```tsx
{viewState.phase !== 'idle' || viewState.queuedCount > 0 ? <button …>Dừng</button> : null}
{viewState.queuedCount > 0 ? <span …>Đang xếp hàng · N lượt</span> : null}
```

DESIGN §D2 hứa *"Indicator trong modal: `viewState.status`, `viewState.phase`, `pendingApproval`, `toolEvents` (đóng/mở còn nguyên)"*. Trên thực tế `viewState.status`, `viewState.running`, `viewState.toolEvents`, `viewState.streamingText` **không được dùng ở đâu** trong `AIOfficeGame.tsx` (grep chỉ ra `phase`, `queuedCount`, `pendingApproval`). Vì `appendAgentReply` chỉ chạy sau khi turn xong, user gửi tin rồi ngồi nhìn log trống + nút "Dừng" — không biết AI đang gọi tool gì, đang stream hay treo. Đây là hồi quy so với drawer (drawer có `Chờ phê duyệt`/`streamingStatusLabel`/tool activity).
→ Trả lời câu hỏi rà #3: **không** khôi phục được status/tool; chỉ phase/queue/approval sống sót.

### H3. Copy phụ đã cam kết cho trạng thái "parked + queued" không tồn tại

DESIGN §C: *"copy phụ 'Đang chờ phê duyệt — tin sẽ gửi sau khi bạn xử lý card.'"*
`grep -rn "sẽ gửi sau\|sau khi bạn xử lý" src tests` → **0 hit**. User không được giải thích rằng tin thứ 2 sẽ tự chạy sau khi quyết định card; dễ tưởng tin bị mất.

---

## MEDIUM

### M1. Nút "Dừng" trong game trông y hệt "Gửi", không phải danger

`AIOfficeGame.tsx:2756` dùng `className="ai-office-game__chat-stop"` nhưng **không có rule CSS nào** cho class này (grep `aiOfficeGame.css`: 0 hit). Nó rơi vào `.ai-office-game__chat-actions button` chung → cùng border `--border`, cùng nền `--bg-island`, cùng 11px, cùng màu chữ với "Gửi". Ảnh `uiux-1280-dark.png`: ba nút cùng tông.
Hành vi thì phá huỷ: `registry.abort(GAME_CHAT_KEY,'user-stop')` giết turn đang chạy **và** reject toàn bộ tin đang xếp hàng (không hỏi lại, không thông báo). Drawer dùng `Button type="primary" danger` + tooltip "Dừng sinh phản hồi" — nhất quán nên theo drawer.

### M2. "Dừng tất cả tiến trình AI" không bấm được bằng bàn phím

`src/components/ai/ActiveAiTurnIndicator.tsx:293-311`: handler nằm trên `<div onClick=…>` bên trong `label` của Dropdown item. `@rc-component/menu` chỉ gọi `onClick` **của item** (props items) khi Enter — item này không khai báo `onClick`, còn div không focusable ⇒ Enter/Space: không có gì xảy ra. Chuột thì chạy (bubble). Đây là hành động phá huỷ diện rộng mà chỉ dùng được bằng chuột.

### M3. "Dừng tất cả" không có confirm, trong khi stop 1 nhóm lại có

Cùng file: nhánh single-turn của team có `Popconfirm("Dừng toàn bộ nhóm?")`; "Dừng tất cả" (giờ giết cả drawer queue + game chat) không confirm và không nêu hậu quả. Ngược chiều nhau về mức bảo vệ.

### M4. Trạng thái chờ duyệt / xếp hàng không được thông báo cho screen reader

- Drawer: `MutationApprovalCard` (`src/components/ai/widget/MutationApprovalCard.tsx`) **không có** `role`/`aria-live`; chip xếp hàng là `Tag` text thuần; tag "Chờ phê duyệt" cũng vậy ⇒ SR không được báo khi card xuất hiện hay khi queue tăng.
- Game: card có `role="status"` + `aria-label="Xác nhận thay đổi dữ liệu"` (tốt), nhưng chip queue là `<span class="…__chat-hint">` không role.
→ Không đối xứng giữa 2 surface; brief yêu cầu chip/badge đọc được bằng SR, không chỉ bằng màu. (Tab badge đã ổn: có text ẩn cho AT.)

### M5. Màu chữ lỗi/conflict hardcode, dark không đạt 4.5:1

`aiOfficeGame.css:327` `.ai-office-game__status.blocked { color: #c0443f; }`
Dùng cho `chatError`, `conflictNotice` (mới, `APPROVAL_CONFLICT_COPY`) và status blocked cũ. Trên `--bg-elev` dark `#171d27` = **3.33:1** ở 10px. Token đã có (`--danger` = `#ff8289` dark / `#d1484f` light).
Ngoài ra `conflictNotice` được vẽ bằng `<p class="…__status blocked">` trong khi TeamWorkspace vẽ cùng copy bằng `<Alert type="warning" message=…>` — hai hình thức cho cùng một sự kiện.

---

## LOW

- **L1. 375px vỡ hàng nút** (ảnh `uiux-375-dark.png`): modal co còn 176px, hàng actions tràn 13px, hint "Nháp giữ lại…" bị ép còn 41px, chip "Đang xếp hàng · 3 lượt" còn 23px (mỗi từ 1 dòng). Runtime mục tiêu là Tauri desktop nên chỉ ghi nhận, không chặn.
- **L2. Cỡ chữ game quá nhỏ**: card duyệt 11px, nhãn card 10px, chip queue 9px (token chuẩn `--font-size-small` = 12px). Theo convention dày của game nhưng dưới ngưỡng đọc thoải mái.
- **L3. Trộn API Button trong cùng một panel**: card turn dùng `type="primary"`, card coordinator dùng `variant="primary"` (wrapper `ButtonVariant`). Cùng CTA "Chấp thuận" mà hai cách khai báo.
- **L4. Indicator không đại diện cho turn game**: `ActiveAiTurnIndicator` render theo `aiTurnManager`, game chat không đăng ký ⇒ turn game chạy một mình thì không có capsule/toast "Dừng tất cả"; chỉ còn nút Dừng trong modal (chấp nhận được, nhưng mục tiêu LOW-7 "không bỏ sót game" chỉ đạt khi có ít nhất một turn khác đang chạy).
- **L5 (cross-ref, logic)**: ở `d0519911`, game deps không có `onAbort` ⇒ Stop trong game không huỷ tool thật (`cancelToolCall`), trái invariant "Stop là đường duy nhất kết thúc tool task". Cây bẩn đã thêm `gameRunningToolIds` + `onAbort` (uncommitted). Chuyển code reviewer xác nhận.

---

## Đối chiếu checklist rà

| # | Mục | Kết luận |
|---|---|---|
| 1 | Chip "Đang xếp hàng · N lượt": đúng khi >0, ẩn khi 0, tiếng Việt, layout 375/768/1280, dark/light | Text đúng, ẩn khi 0 đúng (test pin). 1280/768 không vỡ; 375 vỡ (L1). **Nhưng ẩn nhầm khi park approval (H1)**, và game thiếu copy giải thích (H3) |
| 2 | Phân biệt chờ duyệt / đang chạy / đang xếp hàng; disable/enabled; không 2 Stop | Drawer: tách được ("Chờ phê duyệt" tag, processing tag, queue chip). Game: **không tách được** trạng thái chạy ≠ idle (H2). Stop: drawer 1 nút, game 1 nút, không trùng. Nút game không styled danger (M1) |
| 3 | Game đóng-mở khôi phục status/tool/số lượt, không nháy idle, chip không trùng card | queue/approval khôi phục (subscribeView lúc mount). status/tool **không hiển thị bao giờ** (H2). Không nháy về idle: `EMPTY_VIEW_STATE` chỉ là fallback 1 frame trước khi subscribe, không quan sát được. Chip không trùng card |
| 4 | "Dừng tất cả": nhãn/vị trí/confirm | Nhãn rõ, nằm cuối menu. Không confirm (M3), không bấm được bằng phím (M2) |
| 5 | A11y: đọc được bằng SR, không chỉ màu | Tab badge OK (text ẩn). Card duyệt drawer + chip queue **không** announce (M4). Game card OK |
| 6 | Nhất quán TaskMate: token, không hardcode, spacing chuẩn | **Vi phạm nặng**: `--warning-bg` không tồn tại (B1), `#c0443f` hardcode (M5), `__chat-stop` không có rule (M1), 9/10/11px lệch thang token (L2) |

## Đề nghị cho coordinator

1. Chặn merge tới khi B1 sửa (một dòng CSS + token) và H1/H3 (logic hiển thị + copy) — H1 chỉ cần bỏ `!turn.pendingApproval &&`, H3 là một dòng hint.
2. H2 cần quyết định sản phẩm: game modal có vẽ status/tool hay chấp nhận "chỉ Dừng"? Nếu chấp nhận thì sửa DESIGN §D2 cho khớp code, đừng để hứa khác code.
3. M1/M2/M5 gom thành một commit styling nhỏ (`__chat-stop`, `--danger`, role/aria). M3/M4 cần chốt UX (confirm hay không) trước khi sửa.

---

# Round 2 — `e7213ef3`

Verify lúc 2026-11-30 22:xx · chỉ đọc commit (`git archive e7213ef3`), không đụng stash/cây bẩn.
Ảnh: `vat/r2-{1280,768,375}-{light,dark}.png` (game modal) và `vat/r2-drawer-{1280,768,375,1024}-{light,dark}.png`.

## Cách kiểm

- Build tạm từ bản export của `e7213ef3` → serve tĩnh → Chrome thật (Playwright), 1280×800 / 768×900 / 375×812 × light/dark. Game modal mở bằng click badge NPC (seed 1 lead). Drawer: mở `ai_chat`, đặt width 320.
- Contrast tính từ `getComputedStyle` thật (không phải hằng số trong CSS), nền thật của modal (`rgb(247,248,250)` light / `rgb(23,29,39)` dark).
- Token check: `--bg-island`, `--fg-strong`, `--danger`, `--warning`, `--fg-muted`, `--fg-secondary`, `--accent`, `--font-size-small`, `--font-size-xs`, `--font-mono` **đều có thật** trong `src/styles/tokens.ts` (dòng 208–212, 262–284, 344–366, 393–394). `git grep warning-bg e7213ef3 -- src` chỉ còn `UtilityToolPanel.tsx` (ngoài wave) và một comment trong test. Test mới `aiOfficeGameChat.test.ts:256` pin `css` không chứa `--warning-bg`.
- Test trên commit (bản export + `server.fs.allow` cho symlink node_modules): `conversationRuntimeRegistry` 26/26; `AIChatDrawerIsolation` + `AiChatWidget` + `aiOfficeGameChat` + `approvalConflict` + `chatTurnTeardown` = 51/52. Case fail duy nhất `renders exactly one approval control set and wires approve/reject` **fail y hệt ở parent `d57d0223`** → pre-existing, không do commit này. `npx tsc --noEmit` sạch.

## Đối chiếu từng finding Round 1

| # | Finding | Kết quả | Bằng chứng |
|---|---|---|---|
| B1 | `--warning-bg` không tồn tại → card duyệt 1.03:1 ở dark | **ĐÓNG** | Như bảng contrast dưới |
| H1 | Chip queue bị ẩn khi park approval | **ĐÓNG** | `AiChatWidget.tsx` bỏ `!turn.pendingApproval &&`; test mới "keeps the queue chip and explains the parked send"; ảnh drawer 1280 |
| H2 | Game modal không vẽ status/tool | **ĐÓNG** | `chatLiveLabel` từ `viewState.status/toolEvents/queuedCount`, vẽ `<p class="__chat-live" role="status" aria-live="polite">` — ảnh `r2-1280-dark.png` thấy "Đang gọi tool: file_read · 2 lượt đang chờ" |
| H3 | Thiếu copy "tin sẽ gửi sau khi bạn xử lý card" | **ĐÓNG** | Drawer: `AiChatWidget.tsx` (div role=status); game: hint trong `__chat-actions` đổi theo `pendingApproval && queuedCount` — thấy trong ảnh `r2-375-light.png` |
| M1 | `__chat-stop` không có style | **ĐÓNG** | `.ai-office-game__chat-actions .ai-office-game__chat-stop { border-color/color: var(--danger); font-weight: 700 }`; ảnh thấy nút Dừng viền đỏ |
| M2 | "Dừng tất cả" không bấm được bằng bàn phím | **ĐÓNG** | `onClick` chuyển lên item của `menuItems` (rc-menu gọi item onClick khi Enter) |
| M3 | Không confirm | **ĐÓNG** | `modal.confirm` via `useTaskMateModal` + `contextHolder` render, `okButtonProps.danger` |
| M4 | Card/chip không announce | **ĐÓNG** | `MutationApprovalCard` `role="alert" aria-live="assertive"`; widget tag container `role="status" aria-live="polite"`; game chip `role="status"` |
| M5 | Hardcode `#c0443f` | **ĐÓNG** | `.ai-office-game__status.blocked { color: var(--danger, #d1484f) }`; game conflict dùng `<Alert type="warning" message={APPROVAL_CONFLICT_COPY}>` khớp TeamWorkspace |
| L1 | 375 vỡ hàng nút | **ĐÓNG** | actions thêm `flex-wrap: wrap`; đo 4 con trong hàng → `rowOverflow = 0`, không con nào vượt biên |
| L2 | Font quá nhỏ | **ĐÓNG (một phần)** | card 12px (`--font-size-small`), nhãn card 11px, chip/hint 11px (`--font-size-xs`). Vẫn nhỏ hơn 12–14px của drawer nhưng có token |
| L3 | Trộn `type`/`variant` primary | **ĐÓNG** | cả 2 card coordinator chuyển `type="primary"` |
| L4 | Indicator không có turn game | Không đổi (đã ghi nhận là chấp nhận được) | — |
| L5 | Game deps thiếu `onAbort` | **ĐÓNG** | `aiOfficeGameChat.ts` thêm `gameRunningToolIds` + `onAbort` → `cancelToolCall` |

## Contrast đo được (getComputedStyle, Chrome thật)

Approval card: nền `color-mix(in srgb, var(--warning) 14%, var(--bg-island))` = `rgb(242,234,220)` light / `rgb(57,53,49)` dark.

| Thành phần | Light | Dark | Ngưỡng |
|---|---|---|---|
| Chữ card (`--fg-strong`, 12px) | **17.58:1** | **11.31:1** | 4.5 ✅ |
| Tool name `<b>` (`--fg-strong`, 11px/700) | **17.58:1** | **11.31:1** | 4.5 ✅ |
| Viền card vs nền card (non-text) | 3.80:1 | 5.55:1 | 3.0 ✅ |
| Chip "Đang xếp hàng" (11px) | 4.64:1 | 7.02:1 | 4.5 ✅ |
| Dòng live "Đang gọi tool …" (11px) | 5.75:1 | 7.02:1 | 4.5 ✅ |
| Copy "tin sẽ gửi sau…" (11px) | 4.64:1 | 7.02:1 | 4.5 ✅ |
| Nút Dừng (11px/700) trên nền nút | **4.42:1** | 6.61:1 | 4.5 ⚠️ |

## Findings còn lại

### R2-M1 (MEDIUM) — Header drawer tràn/clip khi có **2 tag** cùng lúc, ở cửa sổ ≤1024

H1 sửa đúng nhưng bỏ tính loại trừ: trước đây `pendingApproval` ẩn chip queue nên header tối đa 1 tag; giờ "Chờ phê duyệt" + "Đang xếp hàng · N lượt" cùng hiện trong `.statusBox` có `flexShrink: 0`.

Đo thật (drawer width 320, 2 tag, queue 2 chữ số):

| Cửa sổ | Header rộng | Hàng tag rộng | Tràn |
|---|---|---|---|
| 1280 | 293px | 260px | 0 (nhưng title bị ép còn icon) |
| 1024 | 229px | 260px | **+55px — tag queue bị cắt ở mép panel** |
| 768/375 | 165/67px | 260px | +119 / +217px |

Ảnh `vat/r2-drawer-1024-light.png`: tag "Đang xếp hàng" bị cắt giữa chữ, số lượt mất hẳn. 1280 vẫn đọc được nhưng tiêu đề "Trợ lý AI" co lại chỉ còn icon.
Gợi ý (không sửa): cho hàng tag `flex-wrap: wrap` + `justify-content:flex-end` (2 dòng khi hẹp), hoặc khi đã có tag "Chờ phê duyệt" thì chỉ vẽ chip queue dạng số ngắn (`+N`), hoặc đặt `min-width: 0` cho title để ellipsis thay vì để tag tràn.

### R2-L1 (LOW) — `--danger` light trên nút trắng chỉ 4.42:1

`#d1484f` trên `#ffffff` = 4.42:1 (thiếu 0.08 so với 4.5 cho chữ 11px/700). Trên nền modal `#f7f8fa` = 4.16:1. Dark 6.61–7.09 ổn. Đây là giá trị token dùng toàn app (`statusColorMap.light.danger`), không phải lỗi riêng của wave — chỉ ghi nhận vì nút Dừng là hành động phá huỷ mới được tô màu này; muốn đạt AA thì thêm weight/viền (đã có 700) hoặc dùng `--danger` đậm hơn cho chữ nhỏ.

### R2-L2 (LOW) — Hai vùng `role="status"` cạnh nhau cùng nói một chuyện

Drawer: cả hàng tag (`role=status aria-live=polite`) và div copy "Đang chờ phê duyệt — tin sẽ gửi sau…" (`role=status aria-live=polite`) cùng cập nhật trong một lần render khi queue tăng lúc đang park. Screen reader sẽ đọc 2 lần ("Đang xếp hàng · 1 lượt" + "Đang chờ phê duyệt — tin sẽ gửi sau…"). Không sai, chỉ hơi ồn; gộp thành một live region là đủ.

### R2-N1 (note) — Copy "tin sẽ gửi sau" trong game chỉ hiện khi **đồng thời** pendingApproval và queuedCount > 0

Đúng như thiết kế (chỉ có nghĩa khi có tin đang xếp). Drawer thì copy nằm ở widget nên cũng cùng điều kiện. Không cần sửa.

## Kết luận Round 2

`UIUX ROUND 2: 1 MEDIUM + 2 LOW` — không còn BLOCKER/HIGH. B1, H1, H2, H3, M1–M5, L1–L3, L5 đều đóng và có bằng chứng đo/ảnh. Trước khi merge nên xử lý R2-M1 (header clip ở ≤1024); R2-L1/R2-L2 có thể để wave sau.

---

# Round 3 — `a4b0e437`

Verify commit `git archive a4b0e437`, Chrome thật, không đụng stash/WIP. Ảnh + JSON đo trong `vat/` (`r3-drawer-*`, `r3-game-*`, `r3-true-*`, `r3-geometry-evidence.json`).

## 1. Drawer header — 1280/1024/768/375 × light/dark × 2 trạng thái

Build commit, mở `ai_chat` width 320, inject **chính markup đã commit** (hàng tag `flexWrap: wrap`, `minWidth: 0`, tag Antd thật `margin:0; font-size:var(--font-size-small)`), đo `getBoundingClientRect`/`scrollWidth`.

| Cửa sổ | `scrollWidth - clientWidth` (header / hàng tag) | Tag bị cắt phải? | Ghi chú |
|---|---|---|---|
| 1280 | 0 / 0 | Không | 1 tag dài vẫn vừa |
| 1024 | 0 / 0 | Không | 1 tag dài vẫn vừa |
| 768 | 0 / 0 | Không | 1 tag dài vẫn vừa |
| 375 | 0 / 0 | Không | 1 tag dài vẫn vừa |

Do `flexWrap` của hàng tag: tag quấn xuống dòng 2 thay vì bị đẩy ra ngoài. Hàng tag **không còn tràn phải** như Round 2 (+55/+119/+217px) → R2-M1 phía "overflow/cắt" **đóng**.

Tuy có wrap, tọa độ đo được cho thấy **tag vẫn đè lên vùng title** khi hàng bị bóp hẹp (title `<Typography.Text>` có `overflow:hidden; text-overflow:ellipsis`, không có `min-width:0` ở phía flex item, tag row `flexShrink:1` nên co xuống nhỏ hơn nội dung rồi để tag tràn **sang trái**):

| Trạng thái | 1280 | 1024 | 768 | 375 |
|---|---|---|---|---|
| chỉ queue (1 tag dài) | đè **33px** | **59px** | **73px** | **16px** |
| card + `+N` (2 tag) | 0 | **17px** (chạm mép chữ cuối title) | **43px** | **16px + 13px** |

`r3-geometry-evidence.json` có rect đầy đủ; ảnh `r3-true-1024-both.png` / `r3-true-375-queue.png` thấy rõ chữ cuối của title bị tag phủ. Ở 1280 both thì ổn (tag quấn xuống dòng 2, không đụng title).

**Đánh giá**: title vẫn bị bóp quá mức và bị tag chồng lên ở cửa sổ hẹp — đây là phần R2-M1 chưa đóng hoàn toàn (xem R3-M1).

## 2. Chip `+N` khi có card

- Có card: tag cũ "Đang xếp hàng · 3 lượt" → **`+3`**; test `AiChatWidget.test.tsx` pin `getByText('+1')`. Không có card: vẫn **"Đang xếp hàng · N lượt"** — kiểm cả 2 trạng thái trong ảnh.
- **Không có `title`, không có `aria-label`** trên `<Tag>` (đọc源码 commit `AiChatWidget.tsx:379-384`: chỉ `style={{ margin:0, fontSize }}`). Tooltip: 0. Screen reader nghe đúng mỗi chữ `+3` — không biết `+3` là **3 lượt đang xếp hàng**.
- Bù lại: live region ngay bên dưới đọc `"Đang chờ phê duyệt — tin sẽ gửi sau khi bạn xử lý card — 3 lượt đang xếp hàng"` nên **người dùng SR vẫn hiểu đủ nghĩa**. Người dùng nhìn thì `+3` sau tag "Chờ phê duyệt" dễ đoán là "3 lượt nữa", nhưng không có giải thích trực tiếp.

→ R2-M1 phía thông tin: chấp nhận được nhờ live region; đề nghị thêm `title="3 lượt đang xếp hàng"` trên Tag để tooltip/AT rõ nghĩa (R3-L1).

## 3. Live region

`data-testid="ai-turn-status-live"` duy nhất, `role="status" aria-live="polite"`, nội dung nối bằng `" — "`:
- queue: `"3 lượt đang xếp hàng"`
- card + queue: `"Đang chờ phê duyệt — tin sẽ gửi sau khi bạn xử lý card — 3 lượt đang xếp hàng"` ✅ đúng yêu cầu, không mất thông tin so với Round 2.
- Trong widget lúc nghỉ (baseline, chưa inject) `querySelectorAll('[role="status"]')` = **0** (chỉ 2 `DndLiveRegion` của dnd-kit ở ngoài widget) → không có live region chết dư.

Tuy nhiên, khi **đang stream + queue**, `StagedLoadingIndicator` (`src/components/ai/widget/StagedLoadingIndicator.tsx:25`) cũng có `role="status" aria-live="polite"`. Chạy unit test trên commit: `screen.queryAllByRole('status')` = **2** (`ai-turn-status-live` + `ai-staged-loading`). Với state park+queue + card `MutationApprovalCard role=alert` thì vẫn 1 status + 1 alert — đúng thiết kế. Trường hợp stream+queue có 2 status → SR có thể đọc 2 lần (tiến độ + "3 lượt đang xếp hàng"). Đây là diện hẹp; ghi nhận R3-L2, không chặn.

## 4. Game modal sau đổi signal

`AIOfficeGame.tsx` giờ dùng `subscribeUiSignal`/`getUiSignal`/`EMPTY_UI_SIGNAL`; `ConversationUiSignal` thêm `toolEvents`. Probe 1280/768/375 × light/dark, mở modal qua badge NPC:

| Cửa sổ | Modal | `rowOverflow` | `docOverflow` | pageerror |
|---|---|---|---|---|
| 1280 | 542×582 | 0 | 0 | 0 |
| 768 | 491×582 | 0 | 0 | 0 |
| 375 | 176×582 | 0 | 0 | 0 |

Modal mở được cả 6 cấu hình, không nháy/không tràn; signal mới không làm hỏng bề mặt tĩnh. Ảnh `r3-game-*`. (Tool cancel path là logic — code reviewer phụ trách.)

## Findings Round 3

### R3-M1 (MEDIUM) — Title vẫn bị tag chồng lên ở drawer hẹp

Nguyên nhân (đọc style commit): outer header là `display:flex` nhưng **không** `flex-wrap`; `<Typography.Text>` có `overflow:hidden; text-overflow:ellipsis; white-space:nowrap` nhưng **không** `min-width:0`; tag row có `flexShrink:1; minWidth:0; flexWrap:wrap`. Khi chỗ không đủ, tag row co lại tới ~11px rồi tag `white-space:nowrap` tràn **ngược sang trái**, đè lên title (số liệu bảng mục 1). `scrollWidth - clientWidth` = 0 nên test kiểu "không tràn phải" vẫn pass — nhưng视觉效果 vẫn lỗi như Round 2, chỉ đổi hướng.
Gợi ý (không sửa): thêm `minWidth: 0` cho `<Typography.Text>`, `flex: '1 1 auto'` cho title, và `flexShrink: 0` cho tag row (thử nghiệm trong probe: hết chồng chéo ở 1280/1024; 768/375 cần thêm `flexWrap` ở outer header hoặc đổi chiến lược chip). Cân nhắc: ký hiệu `+N` là đủ ngắn nên có thể bỏ tag "Chờ phê duyệt" khỏi header khi quá hẹp, để live region đọc thay.

### R3-L1 (LOW) — `+N` thiếu giải thích tại chỗ

`<Tag>+3</Tag>` không `title`/`aria-label`. Người dùng SR chỉ nghe "cộng ba"; may là live region đọc đủ. Thêm `title={`${turn.queuedCount} lượt đang xếp hàng`}` là đủ.

### R3-L2 (LOW) — 2 `role="status"` khi stream + queue

`ai-turn-status-live` + `ai-staged-loading` cùng announce. Không mất thông tin, hơi ồn.

## Kết luận Round 3

`UIUX ROUND 3: 1 MEDIUM + 2 LOW` — **chưa ZERO FINDINGS**. R2-M1 phần "tràn phải/cắt tag" đã đóng (`scrollWidth` = 0 ở mọi cấu hình), nhưng phần "title không bị bóp quá" **chưa** — tag vẫn chồng lên title ở 1024/768/375 (R3-M1). Game modal ổn. Không có BLOCKER/HIGH.

---

# Round 4 — `5bc4abdd`

Verify: `git archive 5bc4abdd` → `/tmp/q5y-r4-src`, `vite build` → `/tmp/q5y-r4-dist`
(không dùng cây bẩn, không `git stash`). Chrome thật 158, Playwright 1.63.0.

## 0. Harness đã tự kiểm chứng 2 chiều trước khi tin kết quả

Chạy cùng probe trên bản `a4b0e437` (= bản còn nguyên R3-M1):

| chiều | kết quả |
|---|---|
| positive trên `a4b0e437` | 18/44 ô asserted **FAIL**, `tagOverTitle` 431–1458px. Probe **bắt được** đúng lỗi R3-M1. |
| negative trên `a4b0e437` + áp fix inline (`--fix-css`) | 44/44 **PASS**, 4 ô 67px EXCLUDED |
| live region trên `a4b0e437` | stream+queue = **2** `role=status`, `+N` **không** `title`/`aria-label` → bắt đúng R3-L1/L2 |

Bằng chứng: `.workspace/uiux-reviewer/r4-controls/` (`positive-a4b0e437-final-criteria.json`,
`negative-fixcss-final-criteria.json`, `positive-a4b0e437-liveregions.json`).

## 1. Geometry — 48 ô, 44 assert, 4 EXCLUDED

`vat/r4-geometry-evidence.json`. Ma trận: 4 viewport (1280/1024/768/375) × light/dark ×
2 trạng thái (queue-only, approval+queue) × 3 bề rộng (`pane` docked thật, `320` = MIN_AI_CHAT_WIDTH,
`380` = DEFAULT_AI_CHAT_WIDTH).

Ngưỡng PASS (đã chốt với coordinator):
1. `rect(title) ∩ rect(row)` area = 0
2. mọi `rect(title) ∩ rect(tag)` area = 0 (tag có thể tràn khỏi row box nên phải xét từng tag)
3. `tagClipped = []` (không tag nào thoát box header, cả trái **và** phải)
4. `tagsEscapedRightPx = 0`
5. `titleVisibleWidth >= 40px`
6. `headerOverflow <= 0`, `rowOverflow <= 0`, `bodyOverflowX <= 0`, `pageErrors = []`
7. **R4-L4**: nếu tag row xuống dòng riêng thì `rowLeftGap > 2px` (không bị đẩy sát lề trái)

| kiểm tra | kết quả |
|---|---|
| overlap title×row | **0** mọi ô |
| overlap title×tag | **0** mọi ô (max 0) |
| tag thoát header trái/phải | **0** (trừ 4 ô 67px EXCLUDED) |
| `titleVisibleWidth` nhỏ nhất (asserted) | **133px** — xa ngưỡng 40px |
| `headerOverflow` / `rowOverflow` | 0 mọi ô asserted |
| `pageErrors` | 0 mọi ô |
| `bodyOverflowX` | 0 mọi ô |
| **R4-L4 wrap alignment** | **FAIL — 40/44 ô** |

4 ô EXCLUDED = `375 × {light,dark} × {queue,both}` ở bề rộng `pane`. Pane docked là 18% viewport
(`src/workbench/WorkbenchLayout.tsx`, `minSize={18}`), nên ở 375 nó co còn **66.75px** — không
header nào render nổi. Đây là artifact layout workbench, **không** PASS/FAIL. Bề rộng drawer
thật ở cùng viewport (320/380) đều đo và assert bình thường.

## Findings Round 4

### R4-L4 (MEDIUM) — Tag row xuống dòng nhưng căn **trái**, lệch khỏi title

`AiChatWidget.tsx` header dùng `justifyContent: 'space-between'` + `flexWrap: 'wrap'`; tag row
`flexShrink: 0`. Ở **mọi** cấu hình đo được, row không vừa dòng với title nên rớt xuống dòng 2 và
nằm ở **mép trái** của header, trong khi title ở dòng trên bắt đầu cùng mép trái → khối tag lơ lửng
lệch hàng, không dính phải như thiết kế "chip ở góc phải".

Rect thật (`vat/r4-wrap-rect-evidence.json`, 1280 light):

| state | title.y | row.y | row.x | header.x + paddingLeft | row.right | header.right |
|---|---|---|---|---|---|---|
| queue (`Đang xếp hàng · 3 lượt`) | 127 | **158** | **956** | 940 + 16 = 956 | 1102 | 1233 |
| both (`Chờ phê duyệt` + `+3`) | 127 | **158** | **956** | 940 + 16 = 956 | 1092 | 1233 |

`rowLeftGap = 0` ở **cả 16/16 ô pane** và ở 320/380 — tức row luôn dính lề trái.
`rowRightGap` = 114.75px @1280-pane, 50.75px @1024, và **-13.25px** @768 (row rộng hơn chỗ trống).
Ảnh: `vat/r4-1280-light-queue-pane.png` (row `Đang xếp hàng · 3 lượt` nằm dưới title, cùng lề trái),
`vat/r4-768-light-queue-pane.png`.

Nguyên nhân: `space-between` chỉ đặt item đầu ở start và item cuối ở end **khi chúng cùng một
dòng**. Khi wrap, mỗi dòng được xếp riêng nên row (item cuối) về `flex-start` của dòng nó.

Gợi ý (không sửa): `marginLeft: 'auto'` trên tag row, hoặc `justifyContent: 'flex-end'` cho riêng
dòng tag khi wrap. Đã kiểm bằng probe: `marginLeft: auto` + `flex: '1 1 0px'` cho title →
**44/44 PASS**, row không wrap ở 1280/1024 và wrap-căn-phải đúng chỗ ở nơi còn wrap
(`r4-controls/negative-fixcss-final-criteria.json`).

### Đã đóng trong `5bc4abdd`

| finding | bằng chứng |
|---|---|
| **R3-M1** — tag đè title | 0 overlap ở 44/44 ô; title ≥133px |
| **R3-L1** — `+N` thiếu giải thích | `title` = `aria-label` = `"3 lượt đang xếp hàng"`, accessible name đúng (`vat/r4-liveregion-evidence.json`) |
| **R3-L2** — 2 `role=status` | đúng **1** `ai-turn-status-live` ở mọi trạng thái; `ai-staged-loading` không còn `role`/`aria-live` |

Live region theo trạng thái (`vat/r4-liveregion-evidence.json`):

| trạng thái | `role=status` | text | `role=alert` |
|---|---|---|---|
| idle | 0 | — | 0 |
| stream | 1 (`ai-turn-status-live`) | "Đang trả lời…" | 0 |
| stream+queue | 1 | "3 lượt đang xếp hàng — Đang trả lời…" | 0 |
| approval | 1 | "Đang chờ phê duyệt" | 1 (`ai-mutation-approval`, assertive) |
| approval+queue | 1 | "Đang chờ phê duyệt — tin sẽ gửi sau khi bạn xử lý card — 3 lượt đang xếp hàng" | 1 |

## Kết luận Round 4

`UIUX ROUND 4: 1 MEDIUM` — **chưa ZERO FINDINGS**. R3-M1, R3-L1, R3-L2 đều đóng bằng số đo thật.
Còn **R4-L4**: tag row khi wrap thì căn trái thay vì phải, thấy ở cả 1280/1024/768/375 × light/dark ×
2 trạng thái. Không BLOCKER/HIGH. Không có overlap, không tràn, title không bị bóp <40px.

---

# Round 5 — `5eea0fa5`

`git archive 5eea0fa5` → `/tmp/q5y-r5c-src` → `vite build` → `/tmp/q5y-r5c-dist`. Cây bẩn không dùng,
không `git stash`. Chrome thật, Playwright 1.63.0.

Fix rà được: `5abe2eba` — tag row `flexShrink: 0 → 1` + `minWidth: 0`, giữ `marginLeft: 'auto'`
(`5eea0fa5` chỉ thêm test, không đổi UI).

## 1. R4-L4 — ĐÃ ĐÓNG

Ma trận y hệt Round 4: 4 viewport × light/dark × 2 trạng thái × 3 bề rộng = 48 ô,
**44 asserted + 4 EXCLUDED** (375 × {light,dark} × {queue,both} ở bề rộng `pane` = 66.75px,
artifact `WorkbenchLayout` `minSize={18}`, không PASS/FAIL).

| kiểm tra | Round 4 (`5bc4abdd`) | Round 5 (`5eea0fa5`) |
|---|---|---|
| `rowRightGap` max | **114.75px** (row lơ lửng trái) | **0** mọi ô |
| `rowRightGap` min | −111.5px (tràn ở 768/375) | **0** mọi ô |
| row tràn phải (`rowRightGap < 0`) | 768-pane −13.25px, 375-pane −101.56px | **0 ô** |
| `tagsEscapedRightPx` | 0 | **0** |
| overlap title×row | 0 | **0** |
| overlap title×tag (max) | 0 | **0** |
| `titleVisibleWidth` min (asserted) | 34.75px (ô EXCLUDED) | **42.75px** |
| `headerOverflow` / `rowOverflow` / `bodyOverflowX` | 0 | **0** |
| `pageErrors` | 0 | **0** |

Ca khó nhất — 768 `pane` (header 165px, chỗ trống 133px, row content 146.25px):

| | Round 4 | Round 5 |
|---|---|---|
| row | rộng 146.25, `rightGap = −13.25` (tràn phải) | co còn 133, `rightGap = 0` |
| chip thứ 2 | cùng dòng, tràn ra ngoài header | xuống dòng trong row, vẫn dính phải |

Ảnh: `vat/r5-768-light-both-pane.png` (`Chờ phê duyệt` / `+3` xếp dọc, dính phải),
`vat/r5-1280-light-both-pane.png` (cùng dòng, dính phải),
`vat/r5-375-light-both-w320.png` (drawer 320px).
JSON: `vat/r5-geometry-evidence.json`.

## 2. Không hồi quy R3-M1 / R3-L1 / R3-L2

- **R3-M1**: overlap title×row = 0 và title×từng tag = 0 ở **44/44** ô; title hẹp nhất 42.75px
  (trước 42.75 ở 1024-pane, không đổi); không tag nào thoát header.
- **R3-L1**: Tag `+3` vẫn `title` = `aria-label` = `"3 lượt đang xếp hàng"`,
  accessible name đúng (`vat/r5-liveregion-evidence.json`).
- **R3-L2**: đúng **1** `role=status` (`ai-turn-status-live`) ở stream / stream+queue / approval /
  approval+queue; idle = 0. `ai-staged-loading` không còn `role`/`aria-live`.
  `ai-mutation-approval` là `role=alert` assertive — đúng thiết kế (card, không phải status).

## Findings Round 5

### R5-L1 (LOW) — Live region đang hiển thị, trùng text với tag header và nhãn bubble

UAT `t9-duplicate-status.png` thấy 3 chỗ cùng nội dung. Đo thật
(`vat/r5-live-visibility.json`, jsdom getComputedStyle):

| chỗ | css | hiển thị? |
|---|---|---|
| tag header | `ant-tag` inline-block | **có** |
| `ai-turn-status-live` | `display: block; visibility: visible; position: static; clip: auto; width/height: auto; opacity: 1` | **CÓ** |
| nhãn bubble (`ChatMessageBubble` dòng ~1335) | `<Text strong>` | **có** |

`data-testid="ai-turn-status-live"` **không** phải sr-only: style chỉ có
`margin / font-size / color`. Nghĩa là nó vẽ thêm một dòng chữ nữa dưới header — đúng như ảnh UAT.

Đánh giá: đây là **trùng lặp thị giác**, không phải 3 vai trò. Live region lẽ ra chỉ để SR đọc,
không cần hiện. Tuy nhiên:
- A11y không hỏng: chỉ 1 vùng `aria-live` nên SR announce 1 lần; tag và bubble label là text
  thường, chỉ đọc khi focus.
- Nhưng người dùng **nhìn** thấy 2 dòng gần giống nhau ngay dưới tiêu đề (header tag + live line),
  và dòng thứ 3 trong bubble.

Đề nghị (không sửa): thêm style sr-only cho live region (`position:absolute; width:1px; height:1px;
overflow:hidden; clip:rect(0,0,0,0)` — như `src/components/common/AriaLiveRegion.tsx` dòng 43).
Giữ nguyên `aria-live` + `role="status"`. Khi đó còn 2 chỗ nhìn thấy: tag header (trạng thái nhanh)
và nhãn bubble (trong ngữ cảnh tin nhắn) — khác vai trò, chấp nhận được.

## Kết luận Round 5

`UIUX ROUND 5: 1 LOW` — **R4-L4 ĐÓNG** (44/44 PASS, 768 hết tràn phải, row dính phải mọi ô),
không hồi quy R3-M1/L1/L2. Còn **R5-L1 (LOW)**: live region hiển thị trùng text.
Không BLOCKER/HIGH/MEDIUM.

---

# Round 6 — `89400fd4`

`git archive 89400fd4` → `/tmp/q5y-r6-src` → `vite build` → `/tmp/q5y-r6-dist`. Không cây bẩn,
không `git stash`. Chrome thật 158 + jsdom, Playwright 1.63.0.

Fix rà: `AiChatWidget.tsx` — div `data-testid="ai-turn-status-live"` đổi sang geometry sr-only
(`position:absolute; width/height:1; padding:0; margin:-1; overflow:hidden;
clip:rect(0,0,0,0); white-space:nowrap; border:0`), bỏ `margin/fontSize/color`.
Giữ `role="status"`, `aria-live="polite"`, `data-testid`, `{announcement}`.

## 1. R5-L1 — ĐÃ ĐÓNG

`getComputedStyle` trong jsdom (`vat/r6-liveregion-evidence.json`), cả 3 trạng thái có announce:

| thuộc tính | stream | stream+queue | approval+queue |
|---|---|---|---|
| `position` | absolute | absolute | absolute |
| `width` | 1px | 1px | 1px |
| `height` | 1px | 1px | 1px |
| `overflow` | hidden | hidden | hidden |
| `clip` | `rect(0px, 0px, 0px, 0px)` | y hệt | y hệt |
| `margin` | −1px | −1px | −1px |
| `white-space` | nowrap | nowrap | nowrap |
| `border-width` | 0px | 0px | 0px |

Inline style thật (serialize bởi browser):
`position: absolute; width: 1px; height: 1px; padding: 0px; margin: -1px; overflow: hidden;
clip: rect(0px, 0px, 0px, 0px); white-space: nowrap; border: 0px;`

`role="status"`, `aria-live="polite"`, `data-testid="ai-turn-status-live"` đều còn; text announce
không đổi. Idle: không render (như cũ).

## 2. Không còn chiếm dòng — đo dịch chuyển sibling

`vat/r6-no-layout-line.json`. Đo `top` của **sibling ngay sau** live region, 3 biến thể:

| viewport | sr-only (commit) | gỡ hẳn khỏi DOM | styling Round 5 (visible) | đẩy xuống |
|---|---|---|---|---|
| 1280 light | **158.61** | 158.61 | 185.98 | **27.37px** |
| 1280 dark | **158.61** | 158.61 | 185.98 | **27.37px** |
| 768 light | **210.61** | 210.61 | 257.36 | **46.75px** |
| 768 dark | **210.61** | 210.61 | 257.36 | **46.75px** |

sr-only = gỡ hẳn (lệch 0px), trong khi styling cũ đẩy sibling xuống 27–47px — chứng minh probe
thấy được khác biệt, không phải "pass mù". Live region đo được **1×1 px**.

Ảnh `vat/r6-noline-1280-light.png`: header chỉ còn tag trạng thái, **không** dòng chữ trùng nào
dưới header (so với `vat/r5-1280-light-both-pane.png` có dòng "Đang trả lời…" thứ hai).

## 3. Không hồi quy hình học — 48 ô

`vat/r6-geometry-evidence.json`: 48 ô chạy lại (4 viewport × light/dark × 2 state × pane/320/380),
**44 asserted + 4 EXCLUDED** (375-pane 66.75px, artifact workbench).

| kiểm tra | kết quả |
|---|---|
| `rowRightGap` | **0** max, **0** min — mọi ô asserted |
| overlap title×row / title×tag | **0** |
| `tagsEscapedRightPx` | **0** |
| `titleVisibleWidth` min | **42.75px** |
| `headerOverflow` / `rowOverflow` / `bodyOverflowX` | **0** |
| `pageErrors` | **0** |
| FAIL | **0** |

## 4. Live region — vẫn đúng 1

| trạng thái | `role=status` | `ai-turn-status-live` | `ai-staged-loading` |
|---|---|---|---|
| idle | 0 | không render | không `role`/`aria-live` |
| stream | 1 | ✔ | không `role`/`aria-live` |
| stream+queue | 1 | ✔ | không `role`/`aria-live` |
| approval+queue | 1 | ✔ | không `role`/`aria-live` |

`ai-mutation-approval` là `role="alert"` assertive (card), không phải `status` — đúng thiết kế.

## Kết luận Round 6

`UIUX ROUND 6: ZERO FINDINGS`.

R5-L1 đóng bằng computed style + chứng minh không chiếm dòng (0px so với gỡ hẳn, control cũ đẩy
27–47px). R4-L4 giữ nguyên (44/44, `rowRightGap` = 0). R3-M1/L1/L2 không hồi quy.
Live region đúng 1 mọi trạng thái. Không còn finding UI/UX nào ở wave `261130-q5y`.
