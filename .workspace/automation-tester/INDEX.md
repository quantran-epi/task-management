# Automation Tester — INDEX

## 261130-q5y — Wave fix 8 finding Phase 2 Task 1 (unified AI engine) — **ACCEPTED, pushed `3e8d1cd8`**

- [run-report.md](run-report.md) — test thật (Chrome + IndexedDB + LLM thật); baseline pre-wave `545c5404`; flaky đo 3+3; Mốc 2/3/4.
- [uat-plan-task2.md](uat-plan-task2.md) — **UAT plan Task 2**, chia 2 đợt theo DESIGN Rev 6 (A–C = drawer; D–E = game + DLP canary + backup v16). Chưa chạy.
- [scripts/gateway-check.mjs](scripts/gateway-check.mjs) — chạy **đầu mọi UAT run**; fail sớm nếu alias sai model. `node gateway-check.mjs [--json]`, exit 0/1/2.
- [scripts/run-q5y-suites.sh](scripts/run-q5y-suites.sh) — `run-q5y-suites.sh <rev>`: 6 suite GỘP ×3 (`SUITES_REPEAT`) + regression ×2 (`REG_REPEAT`) trên worktree tách rời. **Không đặt `asyncUtilTimeout` global** — mỗi file tự khai báo (GroundedWiring + `AIChatDrawer.test.tsx` đều `configure({asyncUtilTimeout:5000})`).
- [scripts/run-uat-final.sh](scripts/run-uat-final.sh) — `run-uat-final.sh <rev>`: worktree + vite 5173 + t0..t8, tự dọn server/worktree.

### Mốc 4 — hash cuối `e211f5c4` (2026-12-01 00:39–00:47 +07)

- Gateway: `cc-high` → `resolvedModel: deepseek-v4-1-flash-1017`, `expected deepseek-v4.1-flash` khớp, exit 0.
- 6 suite chuẩn GỘP: **0 fail / 92 ×6 run**. Thành phần: Drawer 30, GroundedWiring 17, Retry 6, Indicator 14, Widget 19, GameFlowV3 6.
- Regression: **111/111 ×2**.
- UAT thật **8/8 PASS** (t0/t1/t1b/t2/t4/t5/t6/t8), `pageErrors: []` cả 8.
- Kết luận: Task 1 không hồi quy trên `e211f5c4`; flake gộp-suite ở `5eea0fa5` đã hết sau khi 2 file tự khai báo 5s.

### Task A — `6db3a8e4` (Task 2, Rev 6 drawer-only adapter)

`git diff-tree` khớp danh sách: SỬA `AIChatDrawer.tsx`, `AIChatDrawerIsolation.test.tsx`; MỚI `runtime/turnAdapter.ts`, `runtime/turnPrompt.ts`, 7 suite `turnAdapter.*`, `tests/ai/__fixtures__/{drawerPrompt.golden.ts,drawerPromptHarness.test.tsx}`.

| Bộ | Kết quả |
|---|---|
| `SUITES` (6 suite Task 1) | **92/92** — 3 run trong lượt official + 12 run đo flake = 15 run liền; 1 fail duy nhất ở run đầu tiên của loạt đầu (`AIChatDrawerRetry › retries with a new request and keeps exactly one user row …`), không tái hiện 20 run sau |
| `REG` 111 | 110/111 ×1 (`AIChatDrawerIsolation › keeps a composer draft per tab across tab switches`), rồi **111/111** |
| `TASK2_SUITES` (11 file) | **75/75 ×3** — 8 file `turnAdapter.*`+harness (34) + Conventions+Wiring+Isolation (41) |

**Phân loại flake (tự đo, không dựa báo cáo):**
- `keeps a composer draft per tab` — **pre-existing**: chạy suite riêng ×10 ở `6db3a8e4` → fail run 5; ×10 ở `e211f5c4` (trước Task A) → **cũng fail run 5**. Cùng test, cùng tần suất ⇒ không do Task A. File dùng `waitFor` mặc định 1s, không `configure`. Đề xuất: thêm `configure({asyncUtilTimeout:5000})` file-scope (liều đã dùng cho 2 file khác) — **không tự sửa**.
- `AIChatDrawerRetry › retries with a new request…` — 1/21 run; suite riêng ×6 = 0 fail ở cả `6db3a8e4` và `e211f5c4` ⇒ flake tải-khi-gộp, chưa đủ dữ liệu kết luận nguồn gốc; `AIChatDrawerRetry.test.tsx` cũng không có `configure`.

### Lịch sử chính

- **Không regression** so pre-wave `545c5404` (35 fail → 32 fail, tập fail wave ⊆ baseline). 32 fail còn lại là pre-existing; đợt dọn đưa về **0**.
- Flaky `AIChatDrawer.test.tsx` (pre-wave) do unit test gọi **network thật** (`routeIntent`→`fetch`); stub fetch ⇒ 30/30 ×5.
- `AIChatDrawerRetry.test.tsx:176` deterministic, không phải flaky (`failNext=2` nhưng lượt đầu chỉ 1 stream call).
- Xoá test `GroundedWiring` 27→15 là hợp lệ: hành vi grounded-submit gỡ **trước wave** ở `38fcd9ed`, 0 call site.
- Báo cáo chính: `.planning/quick/261130-q5y-fix-to-n-b-finding-m-phase-2-task-1-unif/TEST-REPORT.md` (§ Mốc 4).
- Bằng chứng UAT: cùng thư mục `uat/` (mtime 00:44–00:47 ngày 2026-12-01, model `cc-high`; đếm `grep -oE 'Mô hình:.{0,20}'` → `cc-high`).

### Model policy cho UAT (ghi nhớ — chốt 2026-11-30)

- Chỉ `cc-high` → `deepseek-v4-1-flash-1017` (= duyệt `deepseek-v4.1-flash`).
- **CẤM** `cc-low`/`cc-medium` — gateway remap sang `gemini-3.8-flash-n` (ngoài duyệt).
- Xác nhận bằng `response.model`; `uat/lib.mjs` có `assertApprovedModel()`, 10/10 script `t*.mjs` gọi ngay sau import.
- Gateway `http://localhost:3000/v1` từ chối raw id với key hiện tại ⇒ phải đi qua alias.

### Wave Task 3 (261201-t2a) — ĐÓNG, pushed `06c35de1`

- Canary DLP **14/14 PASS** trên `c8459f79`: identifiers `===`, import 5 nhánh, text mask, D-B2 (300/400 ≤ cap), PAN retry 9–12, team 3 lớp 13–14, card render thật. `pageErrors: []`.
- Chi tiết: `TEST-REPORT.md` §Canary 14 bước FINAL.
- Bài học harness (đã vào memory `uat-harness-seed-rules`): seed qua Dexie + `Promise.race` timeout; `saveRuntimeTeamMessage` cần `from`/`to`; `ChatGeneratedFile` dùng `filename`/`sizeBytes`; backup validator đòi UUID v4 + persona + budgetTokens.
- Script tái dùng: `uat/t14-grounding-dlp.mjs` (14 bước, có `[stage]` log), `uat/t13-tools-queue.mjs`, `uat/t12-dlp-exact.mjs`, `uat/t10-dlp-persist.mjs`, `uat/t11-backup-probe.mjs`.

### DEBT-SCAN — đo nợ test (Task 3.13/3.14), trạng thái tới `4b2ac6b6`

- [DEBT-SCAN.md](DEBT-SCAN.md) — bảng `cụm | fail | ghi chú` + phân loại + mục "Đối chiếu sau khi sửa".
- [cluster1-debt.md](cluster1-debt.md) — `tests/views tests/workbench tests/hooks`: **35 fail / 225 pass**; chốt **0 bug thật** (32 stale-pin, 2 harness, 1 race). Bằng chứng: `-t "renders a stats strip"` chạy riêng = **1 passed**; `NotesView` probe A/B (không holder → clipboard 1 call, không toast; có holder → có toast); cap `MAX_LEADS` **đã có** test khoá ở `tests/services/ai/office/aiOfficeRepo.test.ts:455` (coordinator đã rút nhận định "thiếu test khoá").
- [cluster2-debt.md](cluster2-debt.md) — `tests/components` trừ `settings/`: **25 fail / 466 pass / 491** (13 stale, 12 harness, 0 bug). `settings/` thêm 11 fail (ngoài phạm vi, `98df5a27` đang sửa).
- Cụm 3 (`db`): **1 fail / 270**; cụm 4 (`services` trừ 5 exclusion): **8 fail / 1129** — cả hai dồn 1 file và đã **sửa xong**: verify trên `4b2ac6b6` = **47 passed / 0 failed**.
- Cụm 1 còn mở: **Task 3.12 chưa land** — `ChangeRequestDetailView.test.tsx` vẫn **8 failed / 18 passed / 26** (test + `src` không đổi so `beba714c`, lần chạm cuối `5244a3c6`).
- Còn mở khác: `TeamWorkspaceView.test.tsx:654` + `:877` seed lead thứ 2 qua `createLead` ⇒ ăn `LEAD_CAP_MESSAGE`; đề xuất `db.aiLeads.add({...})` theo mẫu `tests/services/ai/office/aiTeamRepo.test.ts:88`.
- Gốc harness phổ biến: `useMessage()` ngoài `<App>` trả `message = {}` ⇒ `m.success is not a function` ném trước callback. Sửa bằng bọc `ThemeAppHolder`, **không** sửa app.

### Quy tắc vận hành (đang hiệu lực)

- UAT/test luôn chạy trên export `git archive <sha>` trong `/tmp`, **không** chạy trên working tree bẩn; export phải có `src-tauri` (thiếu ⇒ `tests/db/tableListParity` đỏ giả).
- Xoá `rm -rf /tmp/<export>` ngay sau khi đo; báo `df -h /` mỗi lần. Hiện: **4.1Gi trống / 98% dùng** — sát ngưỡng, không chạy cụm lớn nếu chưa dọn.
- Không chạy full `vitest` suite; luôn scope path. `--exclude` trên CLI **không** có tác dụng với path đã nằm trong `include` (vitest v5) — phải truyền path cụ thể.
- Không sửa `src/`, không sửa file worker khác đang giữ; chỉ ghi trong `.workspace/automation-tester/`.
- Không chạy lại tới lui; mỗi rev chạy một lần trừ khi số liệu lệch.

### Nếu mở lại session này — bước tiếp theo

1. Đọc `DEBT-SCAN.md` cuối file (mục "Đối chiếu sau khi sửa") để biết rev nào đã đo.
2. Khi worker land Task 3.12: chạy lại **chỉ** `npx vitest run tests/views/ChangeRequestDetailView.test.tsx` trên export rev mới, kỳ vọng 0 fail, cập nhật DEBT-SCAN.
3. Nếu Task 3.7 (`tests/components/settings`) land: chạy lại `tests/components/settings` — baseline 11 fail / 78 pass.
4. UAT thật gần nhất đã đóng ở `06c35de1` (canary 14/14). Chưa có UAT nào đang treo.

