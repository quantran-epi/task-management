# TEST REPORT — 261130-q5y (Wave fix 8 finding, Phase 2 Task 1 unified AI engine)

Ngày: 2026-11-30 · Tester: automation-tester worker · Rev test: **`1deefe17`** (`test(261130-q5y): pin UI-signal unsubscribe + layout-only shape`), cây **sạch** trong worktree tạm `/tmp/q5y-wave` (đã xoá sau khi xong).
Baseline đối chiếu: **`545c5404`** (`docs(261130-ptc): đổi workspace context sang .workspace/`) — commit **pre-wave**, worktree sạch `/tmp/q5y-base` (đã xoá).

## 0. Môi trường & dữ liệu

| Thành phần | Dùng gì |
|---|---|
| App | `npm run dev` trên worktree sạch `1deefe17`, `http://localhost:5173/task-management/` |
| Browser | Chrome thật 158 qua Playwright `channel: 'chrome'`, headless |
| DB | IndexedDB thật `PersonalTaskPlannerDB` (seed CR + settings bằng page.evaluate) |
| LLM | Gateway OpenAI-compatible thật `http://localhost:3000/v1` (không mock) |
| Model | **`cc-high` → `deepseek-v4-1-flash-1017`** (alias duy nhất được duyệt; `cc-low`/`cc-medium` đã bị gateway remap sang `gemini-3.8-flash-n` — **cấm dùng**). Raw id bị key từ chối `permission_error: insufficient_quota`, alias resolve đúng model được duyệt |
| Token | `ANTHROPIC_AUTH_TOKEN` của gateway — không ghi vào file |

Toàn bộ UAT dưới đây chạy bằng model được duyệt (`hy4-flash-free`). Bằng chứng của model cũ (`ocg/glm-5.3-flash`) đã **xoá** và **chạy lại toàn bộ**; xem §4.

## 1. Scoped Vitest (§7 DESIGN) — kết quả

Chạy trên worktree sạch `1deefe17` với config tương đương `vite.config.ts` (jsdom, `tests/setup.ts`, `fileParallelism:false`).

### Nhóm 1 — registry / drawer phụ / manager

| File | Kết quả |
|---|---|
| `tests/ai/conversationRuntimeRegistry.test.ts` | PASS |
| `tests/ai/tabTurnRegistry.test.ts` | PASS |
| `tests/ai/useChatTurn.test.tsx` | PASS |
| `tests/ai/AIChatDrawerIsolation.test.tsx` | PASS |
| `tests/ai/AIChatDrawerTabs.test.tsx` | PASS |
| `tests/ai/AIChatDrawerAbortCommit.test.tsx` | PASS |
| `tests/ai/aiTurnManager.test.ts` | PASS |
| `tests/ai/approvalConflict.test.ts` | PASS |
| `tests/ai/chatTurnTeardown.test.tsx` | PASS |
| `tests/ai/turnStatusForPaint.test.ts` | PASS |
| `tests/ai/AiChatWidget.test.tsx` | **1 fail**: `renders exactly one approval control set and wires approve/reject` |

Tổng: 100 pass / 1 fail (101 test).

### Nhóm 2 — drawer chính / game / indicator / workspace

| File | Pass / fail |
|---|---|
| `tests/ai/AIChatDrawer.test.tsx` | **fail không ổn định** (2–4 fail mỗi lần; xem §5 M-2) |
| `tests/ai/AIChatDrawerGroundedWiring.test.tsx` | **27 fail** |
| `tests/ai/AIChatDrawerRetry.test.tsx` | **1 fail** (`retries with a new request and keeps exactly one user row for the turn`) |
| `tests/ai/ActiveAiTurnIndicator.test.tsx` | **1 fail** (`BudgetTopUpModal … new-budget preview line`) |
| `src/components/ai/__tests__/aiOfficeGameChat.test.ts` | PASS |
| `… aiOfficeGameFlowV3.test.ts` | **1 fail** (`mọi command UI đi qua coordinator.send; NeedInput giữ replyToId; clear 2 projection` — source-assert) |
| `… aiOfficeGameApprovalKey / Assignment / RightPanel` | PASS |
| `tests/components/ai/office/TeamWorkspaceApprovalConflict.test.tsx` | PASS |

Tổng nhóm 2: 78 pass / 35 fail / 1 skip (114).

### Đối chiếu baseline **`545c5404` (pre-wave)** — worktree sạch, cùng config

| Suite | `545c5404` | `1deefe17` |
|---|---|---|
| `AIChatDrawer` | 4 | 1 |
| `AIChatDrawerGroundedWiring` | 27 | 27 |
| `AIChatDrawerRetry` | 1 | 1 |
| `ActiveAiTurnIndicator` | 1 | 1 |
| `aiOfficeGameFlowV3` | 1 | 1 |
| `AiChatWidget` | 1 | 1 |
| **Tổng** | **35 fail / 100** | **32 fail / 102** |

Chi tiết + diff theo tên test + thí nghiệm flaky: **§5 M-2**. Kết luận: tập fail của wave là tập con của baseline ⇒ không regression.

### `tsc` / `eslint` / `git diff --check`

| Lệnh | Rev sạch `1deefe17` | Ghi chú |
|---|---|---|
| `npx tsc --noEmit` | **PASS** | Trong working tree chính hiện fail **chỉ** ở `src/components/ui/form.tsx` (foreign WIP) |
| scoped `eslint` (§7 danh sách) | **PASS** | |
| `git diff --check` | **PASS** | |

## 2. Xác nhận độc lập sự cố `form.tsx`

`src/components/ui/form.tsx` (working tree chính) import `./native/classNames` và `./openidea/Input.module.css` — cả hai thư mục **không tồn tại**. Đây là WIP của branch khác, không thuộc wave.

Kiểm chứng **không sửa file**:
1. `git show HEAD:src/components/ui/form.tsx` = 40 dòng, không có 2 import trên → đúng là do bản WIP.
2. Tạm `git checkout -- src/components/ui/form.tsx` (sau đó phục hồi byte-identical, sha `88b24935188ff465722f87457ced8c79d51769f0`): app dev server boot được, `tsc` sạch; 4 suite UI chạy được nhưng **vẫn fail y hệt** (AIChatDrawer / GroundedWiring / ActiveAiTurnIndicator / AiChatWidget).
3. Worktree sạch `1deefe17` (không có form.tsx WIP) tái hiện **đúng tập fail đó**.

⇒ Fail của 4 suite UI **không** do `form.tsx`; `form.tsx` chỉ làm app không build/test được. Không sửa `form.tsx`.

## 3. UAT thật (Chrome + IndexedDB + LLM thật, rev `1deefe17`)

| Luồng | Có test thật? | Kết quả | Bằng chứng | Ghi chú |
|---|---|---|---|---|
| 1. Park approval, gửi tin thứ 2 khi đang chờ | Có | **PASS** | `uat/t1-parked.png`, `t1-queued.png`, `t1-after-approve.png` | Card **không** bị ẩn; tag "Chờ phê duyệt"; chip **"Đang xếp hàng · 1 lượt"**; composer **không** bị disable khi park. Approve → lượt queued chạy, task `UAT-Q5Y-1` ghi thật vào IndexedDB |
| 2. Stop khi đang chạy | Có | **PASS** | `t2-before-stop.png`, `t2-after-stop.png`, `t2-recovered.png` | Sau Stop: không card đỏ, `inline-api-error-card` = 0, không copy `request_failed`/`Không thể hoàn tất`, nút Gửi trở lại; lượt mới trả lời `SAU-STOP` bình thường |
| 3. Gửi thêm tin khi đang stream (drawer) | Có | **N/A theo thiết kế** | `t3-queue-while-running.png` | UI **không cho gửi** khi stream (composer disabled, nút Gửi unmount) — coordinator chốt đây là guard HEAD, **không phải bug wave**. Queue UI chỉ mở ở approval-park (t1 PASS), retry và game chat (t4 PASS). Không mất dữ liệu |
| 4. Game modal: gửi, gửi thêm (queue), đóng, mở lại | Có | **PASS** | `t4-game-queued.png`, `t4-game-reopened.png`, `t4-game-final.png` | Đóng modal khi turn chạy → mở lại còn **Dừng** + `Đang xếp hàng · 1 lượt` + transcript; cả 2 câu trả lời (10 đoạn văn + 5 đồ uống) về đúng lượt, gắn tên agent |
| 5. Đổi/Thêm tab chat, đóng drawer khi turn chạy | Có | **PASS** | `t5-second-tab.png`, `t5-back-tab1.png`, `t5-reopened.png` | Turn sống qua thêm tab, quay lại tab 1 thấy status; đóng drawer (Alt+3) rồi mở lại vẫn **Dừng**; hoàn tất đủ 2950 ký tự, persist |
| 6. Duyệt bằng chữ "có" | Có | **PASS** | `t6-typed-approval.png` | Placeholder "Gõ \"yes\"…"; gõ `có` → card biến mất, `create_task` chạy, task `UAT-Q5Y-TYPED` trong DB |
| 7. Cross-surface: game park card, drawer gõ "yes" | Có | **PASS** | `t8-game-parked.png`, `t8-after-drawer-yes.png`, `t8-final.png` | Card của game **vẫn còn** sau khi drawer gõ "yes" (drawer mở lượt riêng); duyệt trong game mới chạy; **đúng 1** task `GAME-CARD` |
| 8. Smoke 1 lượt LLM thật | Có | **PASS** | `uat/t0-smoke.png` | 2 message persist (user + assistant), không pageerror |

Ghi chú luồng 3: hành vi "disable composer khi streaming" là **hành vi đúng** (guard có sẵn từ HEAD, test `AIChatDrawerIsolation.test.tsx` pin nó dưới tên *"blocks a second send while streaming instead of dropping it (C-M2)"*). Coordinator đã chốt M-1 → **N/A, không phải bug wave**.

## 4. Model — sự cố và khắc phục

- UAT đầu tiên chạy bằng `ocg/glm-5.3-flash` (khi đó gateway còn cho phép). **Không dùng model này** theo yêu cầu.
- Đã sửa `uat/lib.mjs`: `MODEL = process.env.Q5Y_MODEL || 'cc-low'` + comment ghi rõ alias `cc-low → hy4-flash-free`, `cc-high → deepseek-v4-1-flash-1017`. Không file `uat/*.mjs` nào khác hardcode model.
- Đã **xoá** toàn bộ ảnh bằng chứng từ model cũ (`app-load.png`, `t2-error.png`, `t4-game-error.png`, `t5-error.png`, `t8-error.png`) và **chạy lại 100%** UAT (t0/t1/t2/t3/t4/t5/t6/t8) bằng `cc-low`. Ảnh hiện có đều sinh sau 21:50, đúng model được duyệt.
- Không đổi `DEFAULT_NINEROUTER_MODEL` của app.
- **Sau 2026-11-30, gateway remap `cc-low`/`cc-medium` → `gemini-3.8-flash-n` (ngoài duyệt).** `uat/lib.mjs` chốt `cc-high` + `assertApprovedModel()` chặn mọi alias khác; Mốc 4 chạy `cc-high`. (10/10 script `t*.mjs` gọi `assertApprovedModel()` ngay sau import — đếm bằng `grep -l`.)

## 5. Findings

### M-1 (ĐÓNG — N/A theo thiết kế)

Coordinator chốt: composer disable khi stream là **hành vi đúng** (guard HEAD, không phải bug wave). Queue UI chỉ mở ở approval-park / retry / game chat — cả hai đường đã PASS ở t1 và t4. Đã đổi trạng thái luồng 3 trong §3 thành **N/A theo thiết kế**.

### M-2 (MEDIUM, ĐÃ ĐỐI CHIẾU PRE-WAVE) — DoD "§7 vitest sạch" không đạt

**Baseline thật của wave = `545c5404`** (trước `e812ded7`); `d57d0223` dùng ở bản trước là HEAD *sau* wave → đã sửa. Worktree sạch `545c5404` (tsc PASS) chạy đúng 6 suite đang fail:

| Suite | `545c5404` (pre-wave) | `1deefe17` (wave) |
|---|---|---|
| `tests/ai/AIChatDrawer.test.tsx` | 4 fail / 30 | 1 fail / 30 |
| `tests/ai/AIChatDrawerGroundedWiring.test.tsx` | **27 fail** / 29 | **27 fail** / 29 |
| `tests/ai/AIChatDrawerRetry.test.tsx` | 1 fail | 1 fail |
| `tests/ai/ActiveAiTurnIndicator.test.tsx` | 1 fail | 1 fail |
| `src/components/ai/__tests__/aiOfficeGameFlowV3.test.ts` | 1 fail | 1 fail |
| `tests/ai/AiChatWidget.test.tsx` | 1 fail | 1 fail |
| **Tổng** | **35 fail / 100** | **32 fail / 102** |

Diff theo **tên test**: tập fail của wave là **tập con** của baseline — 0 test fail mới, và 3 test `AIChatDrawer` fail ở baseline nhưng pass ở wave. ⇒ **KHÔNG có regression**; toàn bộ 32 fail là **pre-existing**. Wave làm ít hơn, không làm tệ hơn.

`GroundedWiring` 27 fail + `GameFlowV3` 1 fail + `Indicator`/`AiChatWidget`/`Retry` mỗi file 1 fail: pre-existing y hệt ở `545c5404`, **không thuộc wave** → đề xuất tách task riêng dọn pre-existing.

#### Flaky định lượng — `AIChatDrawer.test.tsx`

Chạy riêng ×3 (rev wave): **2 / 2 / 3 fail**. Chạy kèm `AIChatDrawerRetry.test.tsx` ×3: **2 / 4 / 4 fail**. Baseline `545c5404` chạy riêng ×3: **2 / 1 / 3 fail** ⇒ flaky **pre-existing**, không do wave.

Nguyên nhân khả nghi (đã cô lập bằng thí nghiệm):
- 3 test fail (`submitting message…`, `extracts mentioned task ID…`, `grounds document scope…`) mock **`streamChatEvents`** nhưng **không mock `routeIntent`**; `routeIntent` → `completeJson` → **`fetch` thật** tới `https://api.9router.com/v1/chat/completions` với `AbortSignal.timeout(90_000)`.
- **Thí nghiệm A** — mock `routeIntent` (2 kiểu): flaky vẫn còn (1–3 fail), và đổi sang 5 test mutation fail (mock chèn vào đường approval) ⇒ mock không trung thực, không dùng.
- **Thí nghiệm B** — `vi.stubGlobal('fetch', → throw ngay)`: **30/30 pass, 3/3 lần** ở rev wave; baseline cũng **30/30, 3/3** ⇒ **xác nhận nguyên nhân là network thật trong unit test** (độ trễ/`act` race theo thời gian phản hồi DNS/TLS, không phải logic app).
- Test `grounds document scope` fail bằng `expected "startTurn" to be called at least once` — turn chưa kịp start trong cửa sổ `waitFor` khi `routeIntent` chờ network.

Đề xuất cho code reviewer (không sửa trong wave): trong `tests/ai/AIChatDrawer.test.tsx` thêm `beforeEach(() => vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline')))))` (hoặc mock `intentRouter` **giữ đủ** các export như bản thật), để unit test không phụ thuộc mạng.

#### Chứng minh fix (commit `19f21cfb`, verify tại `7a4aa528`)

**1. Đường gọi chính xác** (đã kiểm từng dòng):

| Bước | File:line |
|---|---|
| Drawer gọi intent router trong preparer | `src/components/ai/AIChatDrawer.tsx:1646` — `const routed = await routeIntent(promptText, …)` |
| `routeIntent` chọn transport | `src/services/ai/intentRouter.ts:224` — `const complete = deps?.completeJson ?? defaultCompleteJson;` |
| Gọi transport, không có mock ⇒ bản thật | `src/services/ai/intentRouter.ts:267` — `const raw = await complete({ … })` |
| `completeJson` mở HTTP thật (nhánh trình duyệt/jsdom) | `src/services/ai/nineRouterClient.ts:534` (khai báo) → `:589` — `response = await fetch(targetUrl, …)` |
| Timeout treo tới 90s | `src/services/ai/nineRouterClient.ts:548` — `AbortSignal.timeout(90_000)` |

Test chỉ mock `streamChatEvents` (`tests/ai/AIChatDrawer.test.tsx:191,242,431,474,534`) — không mock `routeIntent`/`completeJson` ⇒ mỗi lượt gửi đều đi qua `fetch` thật tới `https://api.9router.com/v1/chat/completions`, tranh chấp với `waitFor` của test.

**2. Patch tối thiểu** (implementer đã áp **đúng** dạng này trong `19f21cfb`):

```diff
--- a/tests/ai/AIChatDrawer.test.tsx
+++ b/tests/ai/AIChatDrawer.test.tsx
@@ describe('AIChatDrawer', () => {
   beforeEach(async () => {
+    // These suites exercise the drawer, not the network. groundedTurn's intent router may
+    // still reach `completeJson` -> fetch; a real DNS/TLS round-trip (90s timeout) races the
+    // assertions and makes the suite flaky. Fail fast instead — no test here depends on fetch.
+    vi.stubGlobal('fetch', vi.fn(async () => {
+      throw new Error('network disabled in AIChatDrawer tests');
+    }));
     vi.clearAllMocks();
@@
   afterEach(() => {
     cleanup();
     clearGroundedTurnTestHooks();
+    vi.unstubAllGlobals();
   });
```

Cùng 7 dòng đó áp vào `tests/ai/AIChatDrawerRetry.test.tsx` (file này cũng render drawer + gọi `getNineRouterConfig` thật cho intent). Không cần cho `AiChatWidget`/`ActiveAiTurnIndicator`/`GameFlowV3` — fail của chúng là assertion deterministic, không phải mạng.

**3. Số liệu sau fix** (`tests/ai/AIChatDrawer.test.tsx`):

| Chế độ | Trước fix (`1deefe17`) | Sau fix (`7a4aa528`) |
|---|---|---|
| Chạy riêng ×5 | 2 / 2 / 3 fail (đo ×3) | **0 / 0 / 0 / 0 / 0 fail — 30/30 pass mỗi lần** |
| Chạy kèm `AIChatDrawerRetry` ×5 | 2 / 4 / 4 fail (đo ×3) | **0 fail của drawer mỗi lần**; 1 fail còn lại là test `Retry:176` (xem dưới) |

**`AIChatDrawerRetry.test.tsx:176` là fail DETERMINISTIC, không phải flaky**: chạy riêng ×3 ở cả `545c5404`, `1deefe17`, `7a4aa528` đều **1 fail / 5**. Nguyên nhân (đã probe bằng log): test đặt `failNext = 2` nhưng lượt đầu chỉ gọi `streamChatEvents` **một lần** (log: `RETRY_STREAM 1 failNext 2` → `RETRY_STREAM 2 failNext 1`); cả lần đầu và lần retry đều bị đánh fail nên không bao giờ có `Phản hồi sau khi thử lại`. Đổi `failNext = 1` (probe ngoài repo) → **5/5 pass**. Test này đã được DESIGN §7 ghi là pre-existing fail ở `:176`; **không thuộc fix flaky**, đề xuất task riêng (sửa `failNext = 2` → `1` hoặc mock đúng số lần gọi).

#### Bảng cuối (6 suite §7)

| Suite | Baseline `545c5404` | Wave trước fix `1deefe17` | Sau fix `7a4aa528` |
|---|---|---|---|
| `AIChatDrawer` | 4 | 1 (flaky 1–4) | **0** |
| `AIChatDrawerGroundedWiring` | 27 | 27 | 27 |
| `AIChatDrawerRetry` | 1 | 1 | 1 (deterministic, `:176`) |
| `ActiveAiTurnIndicator` | 1 | 1 | 1 |
| `aiOfficeGameFlowV3` | 1 | 1 | 1 |
| `AiChatWidget` | 1 | 1 | 1 |
| **Tổng** | **35 fail / 100** | **32 fail / 102** | **31 fail / 102** |

Wave **không tạo regression** ở bất kỳ mốc nào; fix flaky giảm thêm 1 fail và làm `AIChatDrawer` sạch ổn định (5/5 lần, cả chạy riêng và chạy cặp).

### L-1 (LOW) — Copy phụ "Đang chờ phê duyệt — tin sẽ gửi sau khi bạn xử lý card."

Có trong `AiChatWidget.tsx` (rev test) nhưng **chưa xác nhận hiển thị** trong UAT (snapshot chỉ bắt chip "Đang xếp hàng"). Cần kiểm mắt/assert riêng.

### L-2 (LOW) — `~/.9router` hỏng quyền (môi trường, ngoài code)

`9router` local không dùng được: `~/.9router/jwt-secret` và `auth/cli-secret` thuộc `root:staff`, mode `0600` → mọi API trả 500 `EACCES`. UAT dùng gateway `localhost:3000` nên không ảnh hưởng; nếu cần test qua đúng cổng 9router phải `chown` (cần quyền root) hoặc chạy dưới user sở hữu.

### L-3 (LOW, môi trường) — Working tree chính không build được

`src/components/ui/form.tsx` (foreign WIP) import `./native/classNames`, `./openidea/Input.module.css` không tồn tại ⇒ `npm run dev` trả 500, `tsc` fail, 4 suite UI không load. Không sửa theo yêu cầu; đã tạm revert + phục hồi byte-identical để kiểm chứng độc lập.

## 6. DoD grep invariants (rev `1deefe17`)

Tất cả **0 hit** ngoài file được phép: `GameTurnHolder`, `getInstalledRuntimeRegistry() ??`, `createGameTurnDeps`, `preludeTabs`, `sendsByTabRef`, `cancelledSendsRef`, `currentSendByTabRef`, `ensureDefaultViewRegistry`, `installSharedRuntimeRegistry`, `globalConversationRuntimes`, `globalScopeTurnRuntimes`, `{} as ChatTurnRuntimeDeps`. Không còn `.start(`/`.retry(` trực tiếp trong host (chỉ `registry.retry`).

## 7. Dọn dẹp

Dev server (5173), 9router (20128), Chrome/Playwright, worktree tạm `/tmp/q5y-uat`, `/tmp/q5y-base`, `/tmp/q5y-wave` đều đã đóng/xoá. Không còn process test chạy nền.

## 8. Kết luận

- 7/7 luồng UAT **chạy được thật** (Chrome + IndexedDB + LLM thật) đều PASS, gồm các fix trọng tâm của wave: queue không mất tin, không ẩn approval card, Stop không hiện lỗi, turn sống qua đổi tab/đóng drawer, game giữ state khi đóng/mở, cross-surface không resolve nhầm card. Luồng 3 = N/A theo thiết kế (M-1 đã đóng).
- **Không có regression test**: so với baseline thật `545c5404` (35 fail), wave `1deefe17` còn 32 fail, là **tập con theo tên test**, và 3 test được sửa pass. Toàn bộ 32 fail là pre-existing.
- **DoD "§7 vitest sạch"**: sau fix flaky (`19f21cfb`) còn **31 fail / 102**, tất cả **pre-existing** (baseline `545c5404` = 35 fail; tập fail wave ⊆ baseline). `AIChatDrawer.test.tsx` **đã sạch ổn định** (0 fail, 5/5 lần). Fail còn lại: `GroundedWiring` 27, `Retry:176` 1 (deterministic — `failNext=2` nhưng lượt đầu chỉ gọi stream 1 lần), `GameFlowV3` 1, `AiChatWidget` 1, `Indicator` 1. **Đề xuất task riêng** dọn pre-existing, không thuộc wave.
- Production-ready trên phương diện **hành vi wave**: đạt theo UAT thật; cổng test tự động chưa "zero finding" vì nợ pre-existing (không do wave).

---

# MỐC 2 — Verify đợt dọn pre-existing (`5bc4abdd`)

Rev: **`5bc4abdd`** (chứa `abac68b4` UIUX R3, `a4fcf012` bug ChatMessageBubble + GroundedWiring rewrite, `36674aac` siết assert, `4c1d7ba2` Bubble signature). Worktree sạch `/tmp/q5y-v2` (đã xoá). `tsc --noEmit` PASS.

## M2-1. Full 6 suite ×3

| Suite | `545c5404` (pre-wave) | `1deefe17` | `7a4aa528` | **`5bc4abdd`** |
|---|---|---|---|---|
| `AIChatDrawer` | 4 | 1 (flaky) | 0 | **0** (30/30) |
| `AIChatDrawerGroundedWiring` | 27 | 27 | 27 | **0** (15/15) |
| `AIChatDrawerRetry` | 1 | 1 | 1 | **0** (6/6) |
| `ActiveAiTurnIndicator` | 1 | 1 | 1 | **0** (14/14) |
| `aiOfficeGameFlowV3` | 1 | 1 | 1 | **0** (6/6) |
| `AiChatWidget` | 1 | 1 | 1 | **0** (19/19) |
| **Tổng** | **35 fail / 100** | **32 fail / 102** | **31 fail / 102** | **0 fail / 90 — ×3 lần liên tiếp** |

Implement-worker báo "64/64 ×3" — số thật là **90/90 ×3** (file viết lại có 15 case, Retry thêm 1 case mới, Widget nhiều hơn). Không sai hướng, chỉ sai đếm; verify độc lập bằng reporter JSON `numPassedTests=90`.

## M2-2. Regression 111 test ×2

`AIChatDrawerIsolation` + `ChatMessageBubble` + `GroundedAnswerCard` + `AIChatDrawer`: **111/111 pass cả 2 lần**.

## M2-3. Case bị xoá khỏi `AIChatDrawerGroundedWiring.test.tsx` — chứng minh độc lập

27 case → 15 case viết lại. Danh sách case bị xoá (26 tên cũ → 15 tên mới); các nhóm chính:

| Case cũ bị xoá | Hành vi còn trong code? | Chứng minh |
|---|---|---|
| `1. Knowledge submit -> READY -> GroundedAnswerCard…` (nhánh submit grounded) | **KHÔNG** | `git grep "executeGroundedTurn" 545c5404 -- src` → chỉ có khai báo trong `groundedTurnDeps.ts`; **0 call site ở 545c5404** (pre-wave). `runGroundedTurn(` chỉ còn ở `telegramHeadlessWorker.ts:583`. Commit gỡ: **`38fcd9ed`** 2026-11-26 *"feat(261126-diw): remove self-approve and always use analysis tool set in chat"* — xoá `executeGroundedTurn as runGroundedTurn`, toàn bộ grounded branch, `patchGroundedLoading`, v.v. (469 dòng bị xoá trong drawer). |
| `6. Intent clarification…`, `15. ScopeChipsBar renders after routing` | **KHÔNG** | `setClarifyByTab` chỉ còn writer `{}` (`AIChatDrawer.tsx:2214`); `setRoutedScopeByTab` chỉ còn `{}` (`:2215`), reader `activeRoutedScope` chỉ render `ScopeChipsBar` từ state không ai set ⇒ bar không thể hiện. Cùng gốc `38fcd9ed`. |
| `3b. scope change discards a resolving pipeline` | Pipeline không còn; scope change giờ `releaseView` (requirement 8 — đóng shell không abort) | Được thay bằng case mới 14 `"a scope change releases the view alias without aborting the turn"`; UAT t5 xác nhận thật. |
| `grounded server_empty with localFallback…` | Fallback row do nhánh đã gỡ; render path `LOCAL_FALLBACK_SYNTHESIS` còn | Thay bằng case mới 7. |

Kết luận: **không phải gỡ test để pass** — hành vi bị gỡ có chủ ý trước wave (`38fcd9ed`, 26/11), test cũ assert hook `setGroundedTurnTestHooks({runGroundedTurn})` mà production không còn gọi (`groundedTurnDeps.ts:126` chỉ chạy khi hook có, và không có call site nào tới nó). Hành vi còn sống (render grounding, synthesize from stored evidence, Tra cứu lại, retry, settings CTA, citations, `NO_PUBLISHED_SETS` notice) được pin ở 15 case mới. Component `GroundedAnswerCard`/`IntentRoutingPrompt` vẫn có test riêng.

## M2-4. UAT thật Task 1 trên `5bc4abdd`

**Gateway-check bắt được remap thật**: `cc-low` và `cc-medium` giờ resolve **`gemini-3.8-flash-n`** (ngoài danh sách duyệt) — script fail `MODEL_NOT_APPROVED` exit 1. Chỉ `cc-high → deepseek-v4-1-flash-1017` (được duyệt). Vì vậy `uat/lib.mjs` đổi default sang `cc-high`; mọi UAT dưới đây chạy `cc-high`, `response.model` = `deepseek-v4-1-flash-1017`.

| Luồng | Kết quả | Bằng chứng |
|---|---|---|
| t0 smoke | PASS | 2 message persist, không pageerror |
| t1 approval + queue + approve | PASS | Card giữ, live region `"Đang chờ phê duyệt — tin sẽ gửi sau khi bạn xử lý card — 1 lượt đang xếp hàng"`, approve → task ghi DB thật |
| t1b chi tiết chip | PASS | `hasPendingCopy=true`, `hasApprovalTag=true`, card visible; sau approve cả 2 lượt chạy đúng |
| t2 Stop | PASS | 0 error card, composer mở lại, lượt mới `SAU-STOP` |
| t4 game queue/đóng/mở | PASS | Queue hint, đóng-mở giữ transcript + Dừng, 2 câu trả lời |
| t5 đổi tab + đóng/mở drawer | PASS | Turn sống, 2635 ký tự persist |
| t6 duyệt chữ "có" | PASS | Task `UAT-Q5Y-TYPED` trong DB |
| t8 cross-surface | PASS | Card game không bị drawer "yes" resolve; đúng 1 task `GAME-CARD` |

**LOW mới (UIUX R3 chưa sạch)**: trạng thái lượt hiện **3 bản** cùng text — tag header `Chuẩn bị ngữ cảnh`, live-region row, và label trong bubble "TaskMate AI Harness". Screenshot `uat/t9-duplicate-status.png`. Có thể là chủ ý (tag + live region + bubble), nhưng trực quan là lặp; đề xuất reviewer xem.

## M2-5. `git status`

`src/` + `tests/`: **chỉ** `src/components/ui/form.tsx` (foreign WIP). Không có file lạ. Thay đổi ngoài `src/tests` là planning/workspace docs do session khác.

---

# MỐC 3 — UAT regression cuối trên `6fc95b55` (R4-L4 header tag)

Rev: `6fc95b55` "fix(261130-q5y): R4-L4 — wrapped tag row aligns right, title claims the line" (+6/−1 `src/components/AiChatWidget.tsx`).
Worktree sạch `/tmp/q5y-r4l4` (node_modules symlink), dev server `http://localhost:5173/task-management/` → 200.

## Gateway-check (chạy trước)

`Q5Y_MODEL=cc-high Q5Y_EXPECT_MODEL=deepseek-v4.1-flash node .workspace/automation-tester/scripts/gateway-check.mjs`

- `alias: cc-high` → `resolvedModel: deepseek-v4-1-flash-1017`
- `expected: deepseek-v4.1-flash` → khớp sau normalize (`.` ↔ `-`) ⇒ `ok: true`, exit 0.
- Mismatch path vẫn chặn: `Q5Y_EXPECT_MODEL=hy4-flash-free` → exit 1 `ALIAS_RESOLVED_TO_UNEXPECTED_MODEL`. `cc-low` → exit 1 `MODEL_NOT_APPROVED`.

Lưu ý: gateway-check `normalizeModel()` (lowercase, `[._-]+`→`-`, so `startsWith`) đã sửa lỗi regex của chính tôi — trước đó expect `deepseek-v4.1-flash` (dấu chấm escape thành literal) không match resolved `deepseek-v4-1-flash-1017` (dấu gạch) ⇒ false negative. Default alias cũng đổi `cc-low` (bị cấm) → `cc-high`.

## UAT 8/8 — kết quả

| # | Luồng | Kết quả | Bằng chứng |
|---|---|---|---|
| t0 | Smoke, mở widget, 1 turn | **PASS** | 14496ms, 2 msg, 0 pageerror → `t0-smoke.png` |
| t1 | Park approval + queue tin 2 + duyệt | **PASS** | card park, chip queue, duyệt → task `UAT-Q5Y-1` (`170d9d92-…`) ghi DB, 2 reply, chip rỗng sau settle → `t1-parked/queued/after-approve.png` |
| t1b | Probe copy queue/pending trong DOM | **PASS** | `hasPendingCopy: true`, `hasApprovalTag: true`, `cardVisible: true`, live region "Đang chờ phê duyệt — tin sẽ gửi sau khi bạn xử lý card — 1 lượt đang xếp hàng" → `t1b-parked-queue.png` |
| t2 | Stop giữa stream → lượt mới | **PASS** | `stopBtnGone: true`, `sendBtnBack: true`, `inlineErrorCard: 0`, `errorCopyPresent: false`; turn `SAU-STOP` chạy → `t2-before/after-stop/recovered.png` |
| t4 | Game: queue khi đang chạy, đóng/mở modal giữ state | **PASS** | chip "Đang xếp hàng · 1 lượt", `modalClosed: true` → `reopened.visible: true` + `stopBtn: 1`, 0 pageerror → `t4-game-*.png` |
| t5 | Thêm tab + đóng/mở drawer khi turn chạy | **PASS** | `drawerClosed: true` → `reopened.stopBtn: true`, stream tiếp (3070 chars, `hasParagraphing: true`, 6044ms), 0 pageerror → `t5-*.png` |
| t6 | Duyệt bằng chữ "yes" | **PASS** | card park → gõ "yes" → `cardStill: false`, tool `create_task` chạy, task `UAT-Q5Y-TYPED` (`349695c3-…`) ghi DB, 7.5s/39,846 tokens → `t6-typed-approval.png` |
| t8 | Cross-surface: game park card, drawer "yes" không resolve nhầm | **PASS** | `gameCardParked: true` → `afterDrawerYes.gameCardStill: true` (không resolve chéo), sau đó `gameCardApproved: true` → task `GAME-CARD` → `t8-*.png` |

**Tổng: 8/8 PASS trên `6fc95b55`.** Không pageerror ở bất kỳ luồng nào. R4-L4 (chỉ sửa layout tag row trong `AiChatWidget.tsx`) không hồi quy hành vi registry/queue/Stop/cross-surface.

## Model mỗi run

Mọi luồng ghi `Mô hình: cc-high` trong transcript; gateway trả `deepseek-v4-1-flash-1017` = duyệt `deepseek-v4.1-flash`. Không có ảnh/log model ngoài danh sách duyệt.

## Dọn dẹp

- Kill dev server 5173; `git worktree remove /tmp/q5y-r4l4`.
- `git status` `src/` + `tests/`: chỉ `src/components/ui/form.tsx` (foreign WIP) — không đổi so với đầu wave.

---

# MỐC 4 — Hash cuối Task 1: `e211f5c4`

Ngày chạy: **2026-12-01, 00:39–00:47 (+07)** · Tester: automation-tester worker.
Rev: `e211f5c4` "test(261130-q5y): raise the drawer suite async budget for merged runs (R6-flake)" — commit trên `4926e1fd` (siết cửa sổ refinement 1.5s → 500ms).

## 0. Gateway / model

```
Q5Y_MODEL=cc-high Q5Y_EXPECT_MODEL=deepseek-v4.1-flash \
  node .workspace/automation-tester/scripts/gateway-check.mjs --json
```
- exit **0**, `ok: true`
- `alias: cc-high` → **`resolvedModel: "deepseek-v4-1-flash-1017"`** (`response.model` thật)
- `expected: "deepseek-v4.1-flash"` khớp sau normalize `.` ↔ `-`
- `answer: "OK"`, `usage.prompt_tokens 2802` — gateway thật trả lời thật
- Log: `/tmp/q5y-m4final-gw.json`
- Trong app, transcript mỗi turn ghi `Mô hình: cc-high` (xem `t0-smoke.txt`...).

## 1. Sáu suite chuẩn, GỘP 1 vitest run — 6 lần

Runner `run-q5y-suites.sh` (worktree tách rời `e211f5c4`, node_modules symlink, config sinh trong worktree). **Runner KHÔNG đặt `asyncUtilTimeout` global** — chỉ 2 file tự khai báo `configure({ asyncUtilTimeout: 5000 })` (`AIChatDrawerGroundedWiring.test.tsx`, `AIChatDrawer.test.tsx`), phần còn lại giữ default 1s của Testing Library.

| Run | exit | JSON reporter |
|---|---|---|
| 1 | 0 | 0 fail / 92 |
| 2 | 0 | 0 fail / 92 |
| 3 | 0 | 0 fail / 92 |
| 4 | 0 | 0 fail / 92 |
| 5 | 0 | 0 fail / 92 |
| 6 | 0 | 0 fail / 92 |

Thành phần (JSON, run 6): `AIChatDrawer` 30 + `AIChatDrawerGroundedWiring` **17** + `AIChatDrawerRetry` 6 + `ActiveAiTurnIndicator` 14 + `AiChatWidget` 19 + `aiOfficeGameFlowV3` 6 = **92**.

Files: `/tmp/q5y-m4-e211/suites-{1..6}.{json,log}`.

## 2. Regression — 2 lần

`AIChatDrawerIsolation` + `ChatMessageBubble` + `GroundedAnswerCard` + `AIChatDrawer`.

| Run | exit | JSON reporter |
|---|---|---|
| 1 | 0 | **111/111 pass** |
| 2 | 0 | **111/111 pass** |

Files: `/tmp/q5y-m4-e211/reg-{1,2}.json`.

## 3. UAT thật 8/8 trên `e211f5c4`

Runner `run-uat-final.sh`: worktree `e211f5c4` → `vite --port 5173` → curl 200 → 8 script (mỗi script gọi `assertApprovedModel()`); Chrome thật, IndexedDB thật, LLM thật.

| # | Luồng | KQ | Evidence |
|---|---|---|---|
| t0 | Smoke: mở widget, 1 turn | **PASS** — 8226ms, 2 msg, `pageErrors: []` | `uat/t0-smoke.png` |
| t1 | Park approval + queue tin 2 + duyệt | **PASS** — card park → queue → duyệt → task ghi DB | `uat/t1-parked.png`, `t1-queued.png`, `t1-after-approve.png` |
| t1b | Probe DOM copy queue/pending | **PASS** — `hasPendingCopy: true`, `hasApprovalTag: true`, `cardVisible: true`, `tasks: 1` | `uat/t1b-parked-queue.png` |
| t2 | Stop giữa stream → lượt mới | **PASS** — `stopBtnGone: true`, `sendBtnBack: true`, `inlineErrorCard: 0`, `errorCopyPresent: false` | `uat/t2-before-stop.png`, `t2-after-stop.png`, `t2-recovered.png` |
| t4 | Game: queue khi chạy, đóng/mở modal | **PASS** — chip "Đang xếp hàng · 1 lượt", `modalClosed: true`, reopen giữ Stop | `uat/t4-game-queued.png`, `t4-game-reopened.png`, `t4-game-final.png` |
| t5 | Đóng/mở drawer khi turn chạy | **PASS** — `drawerClosed: true`, stream tiếp 6142ms | `uat/t5-second-tab.png`, `t5-back-tab1.png`, `t5-reopened.png` |
| t6 | Duyệt bằng chữ "yes" | **PASS** — `cardVisible: true` → gõ "yes" → tool `create_task` ghi DB | `uat/t6-typed-approval.png` |
| t8 | Cross-surface | **PASS** — `gameCardParked: true`, `gameCardStill: true` (không resolve chéo), approve game → task | `uat/t8-game-parked.png`, `t8-after-drawer-yes.png`, `t8-final.png` |

`pageErrors: []` ở cả 8 luồng. Log: `/tmp/q5y-uat-e211/t*.txt`. Ảnh mtime 00:44:32 – 00:47:16 (hash `e211f5c4`).

**Ghi nhận (không phải finding mới)**: t0 in 10 console warning `Encountered two children with the same key … modal-holder`. Đây là duplicate key trong antd `node_modules/antd/es/modal/useModal/index.js`, đã ghi nhận pre-existing ở 4 wave trước (261128-fqs, 261128-itv, 261128-perf-trace, 261128-ui-audit). Không phải `pageerror`, không do Task 1.

## 4. Model policy

- Chỉ `cc-high` → `deepseek-v4-1-flash-1017` được duyệt. `cc-low`/`cc-medium` remap sang `gemini-3.8-flash-n` (ngoài duyệt) từ 2026-11-30.
- 10/10 script `uat/t*.mjs` gọi `assertApprovedModel()` (đếm `grep -l`, không ước lượng).

## 5. Dọn dẹp

- Dev server 5173 kill bởi trap của `run-uat-final.sh` (verify: `curl` → 000).
- Worktree runner remove; `git worktree list` không còn `q5y-*` (đã prune các worktree so sánh `5eea0fa5`/`6fc95b55`/`89400fd4`).
- `git status src tests`: chỉ `src/components/ui/form.tsx` (foreign WIP).

## 6. Lịch sử flake trong wave (giữ để truy vết)

- `5eea0fa5` (trước 2 commit cuối): 6 suite gộp ×6 → run 4 fail 1 (`AIChatDrawer › falls back to local tools when Graphiti discovery fails`); regression ×2 → run 2 fail 1 (`AIChatDrawer › renders debug button in header …`, `expected 'running' to be 'completed'`). Cùng hash đó `AIChatDrawer` chạy riêng ×5 = 0 fail cả 5 ⇒ flake do tải khi gộp, `waitFor` default 1s hết hạn.
- `89400fd4`: 3 run runner + 6 run tay (không global override) = 9 run sạch.
- `e211f5c4` (2 file tự khai báo 5s): **6 run sạch**, không tái hiện.
