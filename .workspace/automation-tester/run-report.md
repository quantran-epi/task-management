# run-report — 261130-q5y

Rev test: `1deefe17` (worktree sạch `/tmp/q5y-wave`, đã xoá). **Baseline thật pre-wave: `545c5404`** (worktree `/tmp/q5y-base`, đã xoá) — KHÔNG dùng `d57d0223` (đó là HEAD sau wave).

## Đối chiếu pre-wave (ưu tiên số 1)

`545c5404` → 35 fail / 100; `1deefe17` → 32 fail / 102. Diff theo tên test: tập fail của wave là **tập con** của baseline, 0 test mới fail, 3 test `AIChatDrawer` từ fail → pass. ⇒ **Không regression**. 32 fail còn lại (GroundedWiring 27, Drawer 1, Retry 1, Indicator 1, GameFlowV3 1, AiChatWidget 1) là **pre-existing** — đề xuất tách task riêng.

## Flaky `AIChatDrawer.test.tsx` — đã fix (`19f21cfb`) và verify (`7a4aa528`)

- Trước fix: riêng ×3 = 2 / 2 / 3 fail; kèm Retry ×3 = 2 / 4 / 4 fail. Baseline `545c5404` riêng ×3 = 2 / 1 / 3 ⇒ flaky pre-existing.
- Đường gọi: `AIChatDrawer.tsx:1646` `routeIntent` → `intentRouter.ts:224` `defaultCompleteJson` → `intentRouter.ts:267` `complete()` → `nineRouterClient.ts:589` `fetch` (timeout 90s tại `:548`). Test chỉ mock `streamChatEvents` (`AIChatDrawer.test.tsx:191,242,431,474,534`) ⇒ fetch thật.
- Sau fix (stub `fetch` reject trong `beforeEach`, `vi.unstubAllGlobals()` trong `afterEach`, áp cho `AIChatDrawer.test.tsx` + `AIChatDrawerRetry.test.tsx`):
  - `AIChatDrawer` riêng **×5: 30/30 pass cả 5 lần** (0 fail).
  - `AIChatDrawer` + `Retry` ×5: drawer 0 fail cả 5 lần.
- `AIChatDrawerRetry.test.tsx:176` **không phải flaky** — deterministic 1 fail ×3 ở cả 3 rev (`545c5404`, `1deefe17`, `7a4aa528`). Probe: `failNext = 2` nhưng lượt đầu chỉ gọi `streamChatEvents` 1 lần; đổi `failNext = 1` → 5/5 pass. Đề xuất task riêng (DESIGN đã ghi pre-existing ở `:176`).

## Mốc 2 — verify đợt dọn pre-existing (`5bc4abdd`)

- 6 suite §7: **90/90 pass ×3** (implementer báo 64/64 — số thật 90; reporter JSON xác nhận). Chuỗi: 35 → 32 → 31 → **0** fail.
- Regression `Isolation`+`ChatMessageBubble`+`GroundedAnswerCard`+`AIChatDrawer`: **111/111 ×2**.
- Case bị xoá khỏi `GroundedWiring` (27→15): hành vi grounded-submit đã bị gỡ **trước wave** ở `38fcd9ed` (26/11). Bằng chứng: `git grep executeGroundedTurn 545c5404 -- src` = 0 call site; `runGroundedTurn(` chỉ còn ở Telegram worker. `setClarifyByTab`/`setRoutedScopeByTab` chỉ còn writer `{}`. ⇒ Không phải gỡ-test-để-pass.
- UAT thật Task 1 (t0/t1/t1b/t2/t4/t5/t6/t8): **PASS toàn bộ**. Gateway-check chặn remap thật: `cc-low`/`cc-medium` → `gemini-3.8-flash-n` (ngoài duyệt) ⇒ chuyển default `cc-high` (`deepseek-v4-1-flash-1017`).
- LOW mới: status text hiện 3 lần (tag + live region + bubble). `uat/t9-duplicate-status.png`.
- `git status` src/tests: chỉ `form.tsx` foreign WIP.



## Bảng cuối 6 suite §7

| Suite | 545c5404 | 1deefe17 (trước fix) | 7a4aa528 (sau fix) |
|---|---|---|---|
| AIChatDrawer | 4 | 1 (flaky 1–4) | **0** |
| GroundedWiring | 27 | 27 | 27 |
| AIChatDrawerRetry | 1 | 1 | 1 (deterministic `:176`) |
| ActiveAiTurnIndicator | 1 | 1 | 1 |
| aiOfficeGameFlowV3 | 1 | 1 | 1 |
| AiChatWidget | 1 | 1 | 1 |
| **Tổng** | **35 fail/100** | **32 fail/102** | **31 fail/102** |

M-1 đã chốt N/A (composer disable khi stream là hành vi đúng; queue UI chỉ ở approval-park/retry/game chat, đã PASS t1/t4).

## Việc đã làm

1. **Scoped vitest §7** — 101 test nhóm registry/drawer-phụ/manager: 100 pass, 1 fail (`AiChatWidget … wires approve/reject`). Nhóm drawer chính/game/indicator: 78 pass / 35 fail / 1 skip. Cùng tập fail ở baseline ⇒ không phải regression; `AIChatDrawer.test.tsx` flaky (2–5 fail tuỳ lần).
2. **Xác nhận độc lập `form.tsx`** — revert tạm rồi phục hồi byte-identical (sha `88b2493…`), worktree sạch tái hiện đúng tập fail ⇒ fail không do `form.tsx`. Không sửa file.
3. **UAT thật** (Chrome 158 headless, IndexedDB thật, LLM thật `localhost:3000`, model `cc-low` → `hy4-flash-free`):
   - t1 park approval + queue + approve → task ghi DB — PASS
   - t2 Stop giữa stream → không card lỗi, lượt mới chạy — PASS
   - t3 gửi thêm khi đang stream ở drawer → composer disabled — **N/A theo thiết kế** (M-1 đã đóng)
   - t4 game: queue, đóng/mở modal giữ state, 2 câu trả lời — PASS
   - t5 thêm tab + đóng/mở drawer khi turn chạy — PASS
   - t6 duyệt bằng chữ "có" — PASS
   - t8 cross-surface: game park card, drawer gõ "yes" không resolve nhầm — PASS
4. **Sửa model**: `uat/lib.mjs` default đổi sang `cc-low` (alias `hy4-flash-free`); grep `uat/` không còn `glm`/`gpt-4o`/`ocg/`. Xoá 5 ảnh bằng chứng model cũ, chạy lại 100% UAT, ảnh mới sinh sau 21:50.
5. **DoD grep invariants** — 12/12 identifier bị cấm = 0 hit; không còn `.start(`/`.retry(` trực tiếp trong host.
6. `tsc` + scoped `eslint` + `git diff --check` trên rev sạch: PASS.
7. Dọn dev server, 9router, Chrome, worktree tạm.

## File UAT đã sửa

| File | Sửa |
|---|---|
| `uat/lib.mjs` | model default `ocg/glm-5.3-flash` → `cc-low` + comment alias |
| `uat/t2-stop.mjs` | viết lại: 1 turn dài rồi Stop (bản cũ gửi 2 tin mà composer đã disabled) |
| `uat/t8-cross-surface.mjs` | init layout sẵn tab game (trước đó reload làm mất tab, không mở được modal) |

Model đang dùng: `hy4-flash-free` (qua `cc-low`). UAT phải chạy lại khi đổi rev: t0, t1, t2, t3, t4, t5, t6, t8.

## Model policy sau remap gateway (2026-11-30)

- CẤM `cc-low`, `cc-medium` (đang → `gemini-3.8-flash-n`, ngoài danh sách duyệt).
- Chỉ `cc-high` → `deepseek-v4-1-flash-1017` (= duyệt `deepseek-v4.1-flash`).
- `uat/lib.mjs` giờ có `assertApprovedModel()`; **mọi** script `uat/t*.mjs` gọi nó ngay sau import ⇒ alias khác `cc-high` throw, exit 1 (verify: `Q5Y_MODEL=cc-low node t0-smoke.mjs` → `Refusing to run UAT...`, exit 1). Override chỉ khi có phê duyệt tường minh: `Q5Y_MODEL_EXPLICIT_OK=1`.
- Mọi run vẫn phải chạy `scripts/gateway-check.mjs` với `Q5Y_EXPECT_MODEL=deepseek-v4.1-flash` trước.
- Ảnh bằng chứng LOW "3 nơi hiện status": `uat/t9-duplicate-status.png` (giữ; uiux-reviewer quyết).

## Mốc 3 — UAT regression cuối `6fc95b55`

- Gateway-check `cc-high` + `Q5Y_EXPECT_MODEL=deepseek-v4.1-flash` → `deepseek-v4-1-flash-1017`, ok exit 0.
- UAT **8/8 PASS** (t0,t1,t1b,t2,t4,t5,t6,t8): queue chip, approval park (t1/t1b/t6), Stop không card lỗi (t2), game modal reopen giữ Stop (t4), drawer reopen giữ stream (t5), cross-surface không resolve chéo (t8). 0 pageerror.
- R4-L4 (`AiChatWidget.tsx` layout tag row, +6/−1) không hồi quy.
- gateway-check: sửa regex normalize (`.`↔`-`, startsWith) + default alias `cc-low`→`cc-high`; verify cả pass lẫn mismatch path.
- Dọn: kill 5173, remove worktree `/tmp/q5y-r4l4`. `git status` src/tests chỉ `form.tsx`.

## Runner chuẩn bị cho hash cuối (Mốc 4)

`.workspace/automation-tester/scripts/run-q5y-suites.sh <rev> [outdir]` — worktree tách rời, config sinh trong worktree (root=worktree, `server.fs.allow` gồm node_modules để pdfjs worker không bị "Denied ID", `asyncUtilTimeout: 5000`), shim 2 import form.tsx (vô hại vì HEAD form.tsx sạch).

Dry-run trên `6fc95b55`, 1 lần mỗi loại:
- 6 suite **GỘP** (1 vitest run): **0 fail / 90** — Drawer 30, GroundedWiring 15, Retry 6, Indicator 14, Widget 19, GameFlowV3 6.
- Regression: **111/111 pass**.

Chờ hash cuối để chạy default 3× suite + 2× regression rồi UAT 8/8.

## Mốc 4 — hash cuối `e211f5c4` (2026-12-01 00:39–00:47 +07)

- Gateway-check `--json`: exit 0, `cc-high` → `resolvedModel: deepseek-v4-1-flash-1017`, expected `deepseek-v4.1-flash` khớp; `answer: OK`.
- 6 suite chuẩn gộp 1 vitest run **×6: 0 fail / 92 mỗi run**, exit 0 cả 6 (`/tmp/q5y-m4-e211/suites-{1..6}.json`). Thành phần: Drawer 30, GroundedWiring 17, Retry 6, Indicator 14, Widget 19, GameFlowV3 6.
- Regression **×2: 111/111** cả 2 (`reg-{1,2}.json`).
- Runner **không** `asyncUtilTimeout` global; 2 file tự khai báo 5s (`AIChatDrawerGroundedWiring.test.tsx`, `AIChatDrawer.test.tsx`).
- UAT thật **8/8 PASS** trên `e211f5c4` (t0/t1/t1b/t2/t4/t5/t6/t8), `pageErrors: []` cả 8, log `/tmp/q5y-uat-e211/`, ảnh trong `uat/` mtime 00:44–00:47.
- t0 có 10 console warning duplicate key `modal-holder` — antd internals, pre-existing ở 4 wave trước, không phải pageerror.
- Ghi Mốc 4 vào TEST-REPORT + sửa dòng model stale (`cc-low` → `cc-high`), bổ sung mốc thời gian remap vào §4.
- Flake lịch sử: `5eea0fa5` run 4 fail `falls back to local tools`; reg run 2 fail `renders debug button`; riêng suite 0/5 → flake do gộp. `89400fd4` 9 run sạch; `e211f5c4` 6 run sạch.

**Quy tắc runner (giữ nguyên):** `run-q5y-suites.sh` **không** đặt `asyncUtilTimeout` global trong `test:` config — mỗi file tự khai báo (`configure({ asyncUtilTimeout: 5000 })` ở `AIChatDrawerGroundedWiring.test.tsx` và `AIChatDrawer.test.tsx`). Đặt global sẽ **che flake** và làm kết quả "sạch" không đáng tin (đã tự bắt lỗi này ở lần dry-run đầu).
