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
