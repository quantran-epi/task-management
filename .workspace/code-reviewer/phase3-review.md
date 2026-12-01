# Rà độc lập Phase 3 — routing / history / cursor / lifecycle

Ngày: 2026-12-02 · Branch `pre-v1.6-baseline` · Range rà: `111222d8..329fe9fe` (bước 2–7, đủ), trọng tâm `c0895a53..329fe9fe` (bước 5–7).
Export sạch: `git archive HEAD` → `/tmp/rev-p3` (+ `cp -al node_modules`, `ln -s knowledge-server`, `cp -R .github`). Đã `rm -rf` sau mỗi lượt. Không sửa `src/`.

## Verdict

**3 finding chặn (1 BLOCKER, 1 HIGH) + 4 MEDIUM + 6 LOW.**

Điểm nặng nhất: **checkpoint của bước 3 bị chính đường app-exit xoá** — marker chỉ tồn tại trong khoảng giữa vài microtask, không sống qua restart. Test ship xanh chỉ vì assert rơi đúng cửa sổ đó.

## Số đo (clean export, test scoped)

| Nhóm | Kết quả |
|---|---|
| 8 suite Phase 3 (`TranscriptSearchBar`, `aiOfficeGameChatSearch`, `aiOfficeGameChatProjection`, `gameChatCursor`, `useGameChatUnread`, `chatTabCheckpoint`, `sendRefusalDraft`, `gameViewRelease`) | **49/49 ×2 lượt** |
| Game model/flow (`aiOfficeGameModel`, `aiOfficeGameChat`, `aiOfficeGameFlowClear`, `clearGameThread`, `aiOfficeGameFlowV3`, `InterruptedBanner`) | **50/50** |
| Search/list wiring (`ChatMessageList`, `AiChatWidget`, `aiChatUiEnhancements`) | **27/27** |
| Structure pins (`chatDlp.structure`, `turnOwner.structure`, `tableListParity`) | **20/20** |
| `npx tsc --noEmit` (export sạch, đã bỏ file probe) | **rc=0** |
| `npx eslint` 10 file thay đổi | **rc=0** |

Mutation/đo trong export (`/tmp/rev-p3/tests/probe/*`, đã xoá sau khi lấy số):

```
T0 checkpoint khi turn chạy      = {...status:'interrupted'}
T1 ngay sau abortAllChatTurns    = {...status:'interrupted'}
T2 sau awaitRetiredRegistries    = {...status:'interrupted'}
T3 +300ms                        = undefined          ← marker chết
T4 remount aria-label            = "💬 Cuộc trò chuyện #1"   ← không có "Bị gián đoạn"

QE1 checkpoint turn B (queued)   = {...status:'interrupted'}
QE2 sau app-exit + settle        = undefined
QE3 remount label                = "💬 Cuộc trò chuyện #1"
QE4 user rows = ["A","B đang xếp hàng"], assistant rows = 0   ← mất tín hiệu đúng ca cần báo

P1 checkpoint A parked           = {...A}
P2 checkpoint sau khi B vào queue = {...B}      ← B ghi đè
P3 checkpoint khi B đang CHẠY    = undefined     ← A completion xoá marker của B

cursor advance chèn 2 lần không await (newer rồi older), 40/40 lượt → cursor cuối = OLDER

findMatchingIds: 2000 row × ~600 ký tự = 18.47ms / lượt
normalizeVietnamese(600 ký tự) = 0.017ms

alias: mount(closed) → open → close → open  ⇒ viewsOf = ['surface'] suốt (không có 'game-modal')
```

---

## BLOCKER-1 — Checkpoint bị xoá bởi chính app-exit mà nó phải ghi lại

**Ở đâu**: `src/components/ai/AIChatDrawer.tsx:1907` (`.then`) và `:1914` (`.catch`) — `void markCheckpoint(undefined)` chạy trên **mọi** nhánh terminal, gồm `outcome.phase === 'aborted'` và `TurnAbortedError` với `reason === 'app-exit'`.

**Vì sao sai**: app-exit đi đúng đường abort của registry (`abortAllChatTurns('app-exit')` ← `useTeamRunTeardown.ts:25`). Runtime trả outcome `aborted` (hoặc reject `TurnAbortedError`) ⇒ handler xoá marker. Marker chỉ còn sống nếu tiến trình chết **trước** microtask đó — đúng thứ mà một app exit bình thường (Tauri close, `pagehide`) không làm.

**Chứng minh**: bảng T0→T4 ở trên. Patch test ship (chèn `await new Promise(r => setTimeout(r, 300))` sau `awaitRetiredRegistries()`) ⇒ `chatTabCheckpoint.test.tsx` **1 failed**: `expected "💬 Cuộc trò chuyện #1" to contain "Bị gián đoạn"`. Tức test hiện tại xanh nhờ thời điểm assert, không nhờ invariant.

**Gốc**: DESIGN §12.3 (A)3 viết "xoá ở mọi nhánh, kể cả aborted/cancelled" và §12.3 (C) giả định `aborted` == user Stop. `aborted` là **cả hai** (Stop và app-exit). Design sai, implement theo design.

**Hướng sửa (không hứa resume)**: chỉ xoá khi terminal **không phải** app-exit. Ở `.catch` đã có `isTurnAbortedError(err)` — dùng `err.reason`: `'user-stop'` ⇒ xoá, `'app-exit'` ⇒ **giữ**. Ở `.then` cần phân biệt tương tự; registry hiện không mang `reason` ra outcome, nên hoặc thêm `abortReason` vào outcome, hoặc để registry tự xoá/thôi xoá. Đừng chỉ đổi điều kiện ở `.catch` rồi tưởng xong — đường Stop thường về qua `.then` (`phase:'aborted'`).

---

## HIGH-1 — Checkpoint là một field/tab, không gắn turn ⇒ các lượt xoá marker của nhau

**Ở đâu**: `markCheckpoint(undefined)` không kiểm `requestId`; `ChatTab.checkpoint` là một slot (`types/models.ts:295`).

**Chứng minh**: bảng P1→P3. A park ở approval, B vào queue (checkpoint = requestId của B). A hoàn tất ⇒ handler của A xoá slot ⇒ **B đang chạy với `checkpoint: undefined`**. Cộng BLOCKER-1: ca này + app exit ⇒ không dấu vết nào (bảng QE1→QE4: 2 user row, 0 assistant row, không badge).

**Hướng sửa**: `markCheckpoint(undefined)` chỉ khi `(await db.chatTabs.get(tabId))?.checkpoint?.requestId === clientTurnId`. Rẻ, đóng đúng cửa sổ.

---

## MEDIUM-1 — `advanceGameChatCursor` là read-modify-write không transaction ⇒ cursor lùi được

**Ở đâu**: `src/services/ai/office/gameChatCursor.ts:61-71` — `readGameChatCursor` rồi `db.settings.put`, không `transaction`. So sánh: tiền lệ team `teamEventLog.ts:293` bọc `db.transaction('rw', db.teamReadCursors)` đúng vì lý do này.

**Chứng minh**: 2 advance chèn nhau không await (newer trước, older sau), **40/40** lượt kết thúc ở vị trí cũ hơn. Trong hook, `commit` được gọi từ 2 nguồn độc lập (`useGameChatUnread.ts:88-92` effect mở + `:94-99` scroll), nên 2 lượt in-flight là khả thi thật.

**Hệ quả**: badge nhảy lên lại (đếm dư) sau khi user vừa đọc hết; tự sửa ở lần mở sau. Không mất dữ liệu.

**Sửa**: bọc `db.transaction('rw', db.settings, …)` — Dexie serialize theo store, giống team.

---

## MEDIUM-2 — Alias `game-modal` không bao giờ được thêm lại; `viewsOf` của conversation game luôn rỗng

**Ở đâu**: `src/components/ai/runtime/gameModalViewAlias.ts:22-33`. Effect chỉ `releaseView` ở nhánh `!active` và trả cleanup ở nhánh `active`, **không** đăng ký lại alias. Thứ tự production: `AIOfficeGame.tsx:424-427` `useSyncExternalStore` (subscribe chạy khi mount, `subscribeUiSignal` → `ensure` thêm alias) khai báo **trước** `:437 useGameModalViewAlias(...)`; effect thứ hai chạy sau ⇒ release ngay lần mount (modal mặc định đóng). Mở modal không đăng ký lại (`subscribe` identity không đổi ⇒ không subscribe lại).

**Chứng minh**: probe `mount(closed) → open → close → open` ⇒ `viewsOf = ['surface']` ở **cả 4** bước; không có `'game-modal'` kể cả khi đang mở. Chỉ có lúc submit (`registry.submit(..., {viewId:'game-modal'})`) là alias xuất hiện.

**Vì sao test không thấy**: `gameViewRelease.test.tsx:73` subscribe **trước** rồi mới mount hook với `active: true` — nhánh release không chạy, nên "alias còn khi mở" pass. Không case nào pin vòng close→reopen.

**Trạng thái**: hôm nay **LOW về hệ quả** (không consumer nào eviction theo `viewsOf`), nhưng là **MEDIUM về invariant**: mục tiêu của bước 2 là "`viewsOf` phản ánh bề mặt đang sống"; kết quả thực là luôn rỗng, nên mọi logic tương lai dựa trên nó sẽ sai theo hướng khác. Sửa: thêm `registry.subscribeUiSignal`/`ensure` lại khi `active` chuyển `true` (hoặc cho effect `active` gọi `registry.get(key, GAME_MODAL_VIEW_ID)`), kèm 1 case close→reopen.

---

## MEDIUM-3 — Refusal để lại user row mồ côi trong transcript (pre-existing, bị làm nặng thêm)

**Ở đâu**: `AIChatDrawer.tsx:1696-1719` (eager user row, không await) + `:1851-1860` (refusal). Row đã persist trước khi prelude từ chối; không có đường xoá.

**Chứng minh**: probe gửi khi không có API key ⇒ `chatMessages` có **1 user row** "Câu bị từ chối", 0 assistant row, composer vẫn giữ text. User sửa key rồi gửi lại ⇒ **2 row trùng nội dung**.

**Phân loại**: hành vi row mồ côi có từ trước range (eager row + `RefusedSendError` đã có ở `111222d8`), nhưng trước đây composer bị xoá nên không ai thấy; từ `60563c2d..a2962fc8` draft được giữ ⇒ trùng lộ ra. Không thuộc bước 5–7, **không chặn**, nhưng phải ghi backlog: hoặc không tạo row trước khi prelude admit, hoặc xoá row khi `RefusedSendError`.

---

## MEDIUM-4 — Đường retry không ghi checkpoint (bất đối xứng với send)

**Ở đâu**: `AIChatDrawer.tsx:2177-2200` `handleRetry` gọi `registry.retry` mà không `markCheckpoint`. App exit giữa retry ⇒ runtime mất, assistant row không có, tab **không** hiện "gián đoạn".

**Vì sao đáng sửa**: retry là lượt người dùng coi như "AI đang trả lời"; đúng ca §5.3 mô tả. Sửa cùng chỗ với BLOCKER-1/HIGH-1 (một helper `withCheckpoint(tabId, clientTurnId, run)`).

---

## LOW (6)

- **LOW-1 — `logRef` null là im lặng (điểm implement-worker lo)**: **không tái hiện được** ở đường thật. Log nằm trong `{chatOpen && (…)}` cùng commit với prop `chatOpen` của hook, ref được gán trước khi effect chạy; probe "log chỉ render khi chatOpen" ⇒ cursor vẫn ghi đúng khi mở (không cần scroll). Ca xấu còn lại là mở khi `chatHistory` chưa load — `newestId` đổi khi row về ⇒ effect chạy lại. Trần: nhánh `if (!el) return` giữ im lặng; nếu muốn chắc, log một dòng debug (không thêm fallback "coi như ở đáy" — sẽ mark-read sai).
- **LOW-2 — matcher tính 2 lần/bề mặt mỗi phím**: `TranscriptSearchBar.tsx:53` tự tính `matches`, `ChatMessageList.tsx:143` tính thêm `searchMatches` trên **cùng** `messages`; game tương tự (`aiOfficeGameModel.ts:525` trong `AIOfficeGame.tsx:367` + bar). Đo 18.47ms/2000 row ⇒ ~2× lãng phí; chỉ xảy ra khi có query. Sửa rẻ: host tính một lần, truyền `matchIds` xuống. Điểm lo "#2 của implement-worker" (Set mới mỗi lần `chatHistory` đổi identity) **đúng là không tránh được** bằng `useMemo` phía trong, nhưng chi phí thực tế nhỏ (chỉ khi đang gõ query) — không cần hành động.
- **LOW-3 — ô tìm game sống sót qua `clearTranscript`**: query chỉ reset theo `chatChannel` (`AIOfficeGame.tsx:392-395`), không reset khi xoá thread. Xoá hội thoại ⇒ `chatHistory {}` ⇒ bar unmount; tin mới đầu tiên về ⇒ bar remount **với query cũ**, tint sẵn. Sửa: reset thêm khi `gameThreadId` → null/đổi.
- **LOW-4 — nhánh render search của game không có test**: `AIOfficeGame` không mount được trong jsdom; `aiOfficeGameChatSearch.test.ts` chỉ test hàm thuần. Phần `isMatch`/`data-chat-message-id` (`:2849-2872`) chỉ được soi bằng mắt. Chấp nhận (đã ghi trần), nhưng đừng coi suite đó là bằng chứng cho UI game.
- **LOW-5 — checkpoint rò khi `registry.submit` ném** (vd `RUNTIME_DEPS_UNRESOLVED` từ `createDeps`): marker đã ghi ở `:1881` trước submit ⇒ tab hiện "Bị gián đoạn" vĩnh viễn cho lượt chưa từng chạy. Hiếm; sửa cùng cụm checkpoint (bọc submit trong try).
- **LOW-6 — nit**: `aiTeamRepo.ts:559` tự ghép `GAME_CHAT_CURSOR_KEY_PREFIX + thread.id` thay vì `gameChatCursorKey(thread.id)`; test pin hai bên bằng nhau nên không nguy hiểm, nhưng hai công thức là hai nguồn.

---

## Trả lời trực tiếp 5 điểm implement-worker nêu

1. **`useGameChatUnread` đo `logRef` một lần** — *giả định "scroll cứu" không cần thiết và cũng không đúng là cơ chế thật*: ref có mặt ngay tại commit mở modal; nếu DOM chưa có log thì đó là ca `chatHistory` chưa load, và `newestId` đổi khi row về sẽ kích lại. Đo được: cursor ghi đúng khi mở, 0 scroll event. ⇒ **không phải lỗi**; phần đáng sửa chỉ là im lặng khi null (LOW-1).
2. **`channelChatMatches` tạo Set mới mỗi lần `chatHistory` đổi identity** — đo 18.47ms/2000 row; thực tế transcript game nhỏ hơn nhiều, và **chỉ khi có query**. Không đáng tối ưu riêng; đáng sửa là tính trùng 2 lần (LOW-2).
3. **`isAfter` mọi cặp `(createdAt, id)`, kể cả row thiếu `createdAt`** — **logic đúng** như doc: undated không bao giờ vượt dated, tie id thuận nghịch ổn định; đã có 5 test phủ. Vấn đề không nằm ở so sánh mà ở **concurrency** (MEDIUM-1). Ghi chú: so `id` bằng `>` trên UUID v4 ≡ `localeCompare` (đo 200k cặp, 0 lệch) nên không có bug thứ tự.
4. **Cascade xoá cursor** — **đúng, cả hai trong transaction**: `clearGameChatThread` thêm `db.settings` vào mảng transaction và xoá `gameChatCursorKey(thread.id)` (`aiOfficeGameFlow.ts:89-95`); `deleteTeam` đã có `db.settings` sẵn và xoá `PREFIX + thread.id` cạnh `chatThreads.delete` (`aiTeamRepo.ts:554-561`). Test `gameChatCursor.test.ts` phủ cả hai. Không thấy ca mồ côi.
5. **`admission` promise** — **không có nhánh nào giữ draft vĩnh viễn**: 4 settle point (`:1858` refusal, `:1867` prelude OK, `:1900` `.then`, `:1912` `.catch`); ném trước khi tạo promise (buildTurn, assert handler) làm `handleSendTurn` reject và `ChatInputBar.tsx:255-267` giữ text. Đo: refusal giữ text, queued send giữ text tới khi approve. Nhánh duy nhất không settle là **sau** submit ném sync — ảnh hưởng checkpoint, không ảnh hưởng draft (LOW-5).
6. **Checkpoint "mọi nhánh terminal"** — đúng là **có** mọi nhánh, và **chính đó là bug**: xoá cả nhánh app-exit (BLOCKER-1) và không phân biệt turn (HIGH-1).

## Đã kiểm và ĐẠT (không finding)

- Search đặt **ngoài** root scroll/IntersectionObserver: drawer/team ở `AiChatWidget.tsx:499` trước `ChatMessageList`; game trước `.ai-office-game__chat-log`. Không có đường nào filter `messages` — tint bằng `data-search-match` + inline style, không `innerHTML` (không mở lại XSS).
- Không đọc DB lần hai khi search: test spy `getMessagesByThreadId` = 0 cho cả `AiChatWidget` và `channelChatMatches`.
- Search game chỉ trong kênh đang chọn, không tự nhảy kênh; `null` vs empty-set phân biệt đúng ("không tìm" ≠ "không lọc").
- `id` optional trong projection giữ đúng cả 3 producer; `attributeBroadcastReply` không bị sửa; cursor bỏ qua row thiếu id thay vì đoán.
- Cascade + backup: cursor `settings` round-trip qua `isSafeBackupSetting` (`game_chat_last_read:<uuid>` không khớp hậu tố nhạy cảm), restore xoá-theo-key-incoming rồi put ⇒ round-trip giữ; v16 thiếu bảng này vẫn validate (settings optional).
- Badge: `aria-label` có số chưa đọc (`AIOfficeGame.tsx:2710-2712`), count trên `broadcast`, loại row `role !== 'agent'`, row không id bị bỏ ⇒ chỉ under-count.
- Checkpoint ghi **trước** `registry.submit` (`:1881` vs `:1888`), `requestId` = `clientTurnId` UUID hợp lệ (khớp `backupSchemas.ts:251-256`); `tabStatuses` cho checkpoint thắng `'idle'` nhưng thua `processing/error` — đúng đính chính §12.3.
- `updateChatTab` là đường ghi duy nhất (không thêm hàm riêng); không đụng `ChatTab.status`.
- Structure pin: 0 writer `chatMessages`/`teamMessages` mới, 0 consumer registry mới (`turnOwner.structure`, `chatDlp.structure`, `tableListParity` 20/20).
- `tsc` sạch trên export (không còn lỗi `form.tsx` vì export lấy từ HEAD), eslint sạch trên 10 file thay đổi.

## Phân loại 4 MEDIUM — bug thật vs chỉ là hiệu quả

Đo lại 2026-12-02 trên cây có đợt sửa `62397364..e6d16d0c`. Tiêu chí "bug thật": có đường người dùng đi tới, và hệ quả nằm trong dữ liệu hoặc thông tin người dùng nhìn thấy. "Hiệu quả": chỉ tốn CPU/round-trip, không đổi kết quả.

| MEDIUM | Loại | Bằng chứng | Bắt buộc trước production? |
|---|---|---|---|
| **M-1 cursor thiếu transaction** | **BUG THẬT** (đã có code sửa `f563629d`, nhưng **test chưa chứng minh**) | Đua thật: 2 advance đối nghịch thứ tự ⇒ **20/20** lượt cursor lùi; badge đếm lại tin đã đọc. Mutation bỏ `db.transaction` ⇒ test hiện tại **vẫn xanh 3/3** (case advance tuần tự tăng dần không tạo được đua) | **CÓ** — bắt buộc viết lại test theo hình dạng đua; xem [phase3-fix-checklist.md](phase3-fix-checklist.md) M4/M4′ |
| **M-2 alias game-modal không re-add** | **BUG THẬT nhưng hệ quả chưa tới người dùng** | `viewsOf` rỗng ở mọi bước (đo mount→open→close→open). Hôm nay 0 consumer eviction theo `viewsOf`; `AIChatDrawer.tsx:1588` chỉ đọc `viewsOf` để patch card đang park — không dính game | Đã sửa (`e6d16d0c`) + mutation M5 đỏ. Nếu hoãn thì phải ghi trần: mọi logic eviction tương lai sẽ sai. **Nên giữ trong đợt** vì 6 dòng |
| **M-3 refusal để user row mồ côi** | **BUG THẬT (mức dữ liệu), pre-existing** | Đo: gửi khi thiếu key ⇒ 1 user row; thêm key rồi gửi lại ⇒ **2 row trùng** + 1 assistant row (`RR1..RR3`). Row mồ côi vào cả backup | **KHÔNG chặn** (không mất dữ liệu, chỉ thừa). Nhưng đây là "spam dữ liệu người dùng thấy" — sửa rẻ: chỉ tạo eager row sau khi prelude admit, hoặc xoá row khi `RefusedSendError`. Đề nghị đưa vào backlog gần, không phải release-blocker |
| **M-4 retry không ghi checkpoint** | **BUG THẬT (thiếu tính năng), cùng họ BLOCKER** | Đo: turn 1 lỗi, bấm "Thử lại", app-exit giữa retry ⇒ checkpoint `undefined`, remount label `— Lỗi`, không có "Bị gián đoạn" (`RT1..RT3`). Label còn hiện `— Lỗi` **suốt lúc retry đang chạy** (`RL2`) vì `.then` clear `error` chỉ ở send path, `handleRetry` không clear | **KHÔNG chặn** nhưng phải sửa **cùng đợt BLOCKER**: bản sửa dùng helper chung `markCheckpoint`/`clearOwnCheckpoint`; retry bỏ qua đúng chỗ đó thì lỗ hổng còn nguyên hình dạng cũ. Đề nghị: đưa retry qua cùng helper, 1 case "app-exit giữa retry ⇒ badge" |

**Tóm lại để coordinator chốt:** bắt buộc sửa trước production = **M-1 (test), M-4 (code, cùng đợt)**. M-2 đã xong. M-3 = backlog gần, không chặn.

## Điều kiện trả lại (đề nghị)

1. BLOCKER-1 phải sửa **trước khi** coi bước 3 "XONG"; kèm 1 assert "sau app-exit + 300ms, checkpoint vẫn còn" (mutation: bỏ `reason` check ⇒ đỏ).
2. HIGH-1: mutation "A xong xoá checkpoint của B" phải đỏ.
3. MEDIUM-1: 1 test 2 advance chèn nhau ⇒ cursor giữ vị trí mới.
4. MEDIUM-2: 1 case close→reopen ⇒ `viewsOf` chứa `game-modal` khi mở.
5. MEDIUM-3/4 và LOW: backlog, không chặn.

## Lệnh tái dùng

```bash
cd /tmp/rev-p3   # export sạch; xoá ngay sau lượt (df -k /, đừng du)
npx vitest run tests/ai/TranscriptSearchBar.test.tsx tests/ai/aiOfficeGameChatSearch.test.ts \
  tests/ai/aiOfficeGameChatProjection.test.ts tests/services/ai/office/gameChatCursor.test.ts \
  tests/ai/useGameChatUnread.test.tsx tests/ai/chatTabCheckpoint.test.tsx \
  tests/ai/sendRefusalDraft.test.tsx tests/components/ai/gameViewRelease.test.tsx
npx tsc --noEmit
npx eslint src/components/ai src/db/repositories src/services/ai/office
```
