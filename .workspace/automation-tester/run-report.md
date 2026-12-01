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

## Task A (`6db3a8e4`) — kết quả

| Bộ | Kết quả |
|---|---|
| `SUITES` 6 suite Task 1 | 92/92 ×3 (official); tổng 20 run sạch liền sau 1 fail sớm |
| `REG` 111 | 110/111 ×1 → 111/111 ×1 |
| `TASK2_SUITES` 11 file | 75/75 ×3 |

**Flake `AIChatDrawerIsolation › keeps a composer draft per tab across tab switches` — PRE-EXISTING ~1/10, không chặn accept.** Bằng chứng: suite riêng ×10 ở `6db3a8e4` fail run 5; ×10 ở `e211f5c4` (**rev trước Task A**) fail run 5, cùng test. File không có `configure` → `waitFor` mặc định 1s. Xử lý: implement-worker thêm `configure({ asyncUtilTimeout: 5000 })` file-scope (cùng liều 2 file khác), **không** đặt global.

**Flake `AIChatDrawerRetry › retries with a new request and keeps exactly one user row`** — 1/21 run gộp; suite riêng ×6 = 0 fail ở cả `6db3a8e4` và `e211f5c4`. Chưa đủ dữ liệu kết luận nguồn gốc; cùng cách xử lý (file-scope 5s).

Runner chỉ chạy trên `git worktree add <sha> --detach` (bản checkout sạch của commit, không phải working tree chính có Task D WIP).

## Đợt 1 (Task A–C) — UAT drawer-only trên `51929b55`

Worktree tách rời `/tmp/q5y-uat-wt` checkout từ `51929b55`, vite 5173, Chrome thật, IndexedDB thật, LLM thật. Gateway `cc-high` → `deepseek-v4-1-flash-1017` (`/tmp/t2a1-gw.json`).

**Sự cố đĩa đã xảy ra và đã xử lý:** lúc 02:45 `/System/Volumes/Data` còn 281MB ⇒
1. UAT lần 1 fail giữa đường (`ENOSPC` khi ghi `t5-second-tab.png`); t1/t1b/t2 dùng được, t5/t8 không.
2. Lần 2 worktree checkout **cụt** (mất `src/`, chỉ 168MB) ⇒ vite chạy nhưng mọi `page.goto` trả lỗi, t0 `SecurityError: Indexed DB denied`. **Run đó vô giá trị — đã vứt toàn bộ output + 4 ảnh `*-error.png` (02:47:23–02:47:27).**
3. Thêm guard vào cả 2 runner: `df` < 3GB ⇒ `exit 3` không chạy; sau `worktree add` kiểm `[ -d $WT/src ]`; `worktree prune` trước mỗi lần.

**Run cuối (02:49–02:51, đĩa 3.9GB):** 6/6 PASS, `pageErrors: []` cả 6.

| # | Luồng | KQ | Bằng chứng (mtime) |
|---|---|---|---|
| t0 | smoke 1 turn | PASS 11147ms, 2 msg | `t0-smoke.png` 02:49:00 |
| t1 | park approval + queue tin 2 + duyệt | PASS card park, duyệt → `UAT-Q5Y-1` (`c32dccaa-…`), 2 reply, chip rỗng | `t1-parked/queued/after-approve.png` |
| t1b | probe DOM | PASS `hasPendingCopy: true`, `hasApprovalTag: true`, `cardVisible: true`, live region "…1 lượt đang xếp hàng", 1 task | `t1b-parked-queue.png` |
| t2 | Stop giữa stream | PASS `stopBtnGone/sendBtnBack: true`, `inlineErrorCard: 0`, turn `SAU-STOP` chạy | `t2-*.png` |
| t5 | đóng/mở drawer khi turn chạy | PASS `drawerClosed: true`, reopen `stopBtn: true`, stream 2475 chars/6043ms | `t5-*.png` 02:50:32–39 |
| t8 | cross-surface (drawer "yes" không resolve card game) | PASS `gameCardParked: true`, `gameCardStill: true`, approve sau → task `GAME-CARD` | `t8-*.png` 02:51:02–12 |

**Suite trên cùng rev:** 6 suite Task 1 **92/92 ×3** (exit 0 cả 3); regression 111/111 rồi 110/111 — fail đúng `AIChatDrawerIsolation › keeps a composer draft per tab` (flake pre-existing ~1/10, đã chứng minh ở cả `6db3a8e4` và `e211f5c4`).

## Chờ hash fix D-B1 — canary 6 bước đã viết sẵn

`uat/t14-grounding-dlp.mjs` (syntax-checked, CHƯA chạy). Seed grounding qua **repo thật** (`chatRepo.saveMessage` → `sanitizeGrounding`), kiểm:

1. `citationId/documentId/snapshotId/setIds/publishedContentHash/urn/entity.snapshotId` **`===`** giá trị seed.
2. Export qua UI ⇒ file **import lại được** (không Alert lỗi/không "phiên bản mới hơn").
3. Text vẫn mask: `answer.conclusion`, `claims[].text`, `citedExcerpt`, `entities[].canonicalName`, `conflicts[].scopeProof.version|environment`, `citations[].setMemberships[].setName` đều chứa `411111••••••1111`.
4. Không raw PAN ở bất kỳ đâu trong grounding (`JSON.stringify` không chứa `4111111111111111`).
5. Card render được sau reload (`Alt+3`), không `pageerror` — bắt vỡ React key `${snapshotId}:${urn}`.
6. `setId` giữ nguyên trong khi `setName` bị mask.

Fixture dùng `documentId`/`snapshotId` UUID thật + `gsnap_` union + URN hợp regex, `conflicts[].scopeProof` theo đúng `ScopeProofSchema` (dimension Version, overrideRelation SUPERSEDES để không dính ràng buộc Unknown).

### D-B2 bổ sung vào canary (bước 7/8)

Đã thêm vào `uat/t14-grounding-dlp.mjs`:
- `coverageWarnings[0]` dài **đúng 300** chứa PAN 13 số Luhn-valid `4111111111101` (mask ra `411111••••1101`, **14 ký tự** ⇒ vượt cap).
- `citations[0].documentTitle` dài **đúng 400** chứa cùng PAN.
- Seed cả hai qua `chatRepo.saveMessage` trên thread **`scopeType: 'game'`** với `aiTeams` row thật (`team-q5y-dlp`) — đúng điều kiện validator backup.
- Assert: `saveMessage` không throw; warning ≤ 300; warning đã mask; không raw PAN; title ≤ 400; không raw PAN.
- Bước 8 (âm) là **thông tin**: `warningKeepsSuffix` (`/1101$/`) — truncate được phép miễn cap+parse đúng.
- Script giờ có danh sách pass **tường minh** (`PASS_KEYS`/`scalar`/`db2`), không dùng "mọi object đều true" nữa — trước đó field thông tin (`sample`, `widgetTextTail`) vô tình bị tính là fail.

## Canary 12 bước trên `c8497be8` — chuẩn bị

- Sửa **lỗi seed của chính tôi**: fixture dùng `team-q5y-dlp`/`emp-q5y-dlp` (không phải UUID) + `persona: ''` + team có `goal`/`memberIds` ⇒ `validateBackup` reject (`Must be a valid RFC 4122 v4 UUID`, `Persona is required`, `Unrecognized keys`). Đổi sang UUID v4 thật + `persona` khác rỗng + `budgetTokens: 0`, bỏ field lạ. **Đây là lỗi harness, không phải lỗi app.**
- Thêm bước 9–12 (PAN retry). Verify fixture âm bằng Luhn thật: `14111111111111113` và `4111111111110000` **không có cửa sổ 13–19 số nào Luhn-valid** ⇒ dùng được; `14111111111111111` có cửa sổ 16 số (`4111111111111111`) và `4111111111111112` có cửa sổ 13 số ⇒ đúng như coordinator nói, không dùng.
- Pass list tường minh gồm cả `panRetry.step{N}`.

## Sự cố treo canary (2026-12-01)

- Run `8d8b4b35` treo **30 phút ở 0% CPU**, không ra output ⇒ kill, bỏ kết quả.
- Thêm log pha (`process.stderr` `[stage] boot|seed|db2|export/import|card|pan-retry|team|done`) để lần sau biết chết ở đâu thay vì treo im lặng.
- Bước 2 giờ có 5 nhánh import (sạch / 999 / 5 / app sai / exportedAt rác) với assert chéo.
