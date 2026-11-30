# Automation Tester — INDEX

## 261130-q5y — Wave fix 8 finding Phase 2 Task 1 (unified AI engine)

- [run-report.md](run-report.md) — test thật (Chrome + IndexedDB + LLM thật) rev `1deefe17`; baseline pre-wave `545c5404`; flaky đo 3+3 lần; UAT, scoped vitest, findings.
- [uat-plan-task2.md](uat-plan-task2.md) — **UAT plan Task 2** (3-shell adapter, tool parity, compaction, FIFO queue, game persistence) — soạn sẵn, chờ code để chạy. DLP có ca tiêu cực canary; queue theo M-1 (Q1 N/A, Q4 game là ca chính).
- [scripts/gateway-check.mjs](scripts/gateway-check.mjs) — chạy **đầu mọi UAT run**; fail sớm nếu alias sai model. `node gateway-check.mjs [--json]`, exit 0/1/2. Đã verify: `cc-low → hy4-flash-free`, `cc-high → deepseek-v4-1-flash-1017`.

- Kết luận nhanh: **không regression** (35 fail pre-wave → 32 fail wave, tập con theo tên test); 32 fail còn lại là pre-existing, đề xuất task riêng. Flaky `AIChatDrawer.test.tsx` do unit test gọi **network thật** (`routeIntent`→`fetch`); stub fetch ⇒ 30/30 pass 3/3 lần.
- Báo cáo chính: `.planning/quick/261130-q5y-fix-to-n-b-finding-m-phase-2-task-1-unif/TEST-REPORT.md`
- Bằng chứng: `.planning/quick/261130-q5y-fix-to-n-b-finding-m-phase-2-task-1-unif/uat/` (18 ảnh + 8 script, tất cả sinh bằng model `hy4-flash-free` qua alias `cc-low`)

### Model policy cho UAT (ghi nhớ)
- Chỉ dùng `hy4-flash-free` hoặc `deepseek-v4.1-flash`.
- Gateway `http://localhost:3000/v1` từ chối raw id với key hiện tại; alias đúng: `cc-low` → `hy4-flash-free`, `cc-high` → `deepseek-v4-1-flash-1017`. Xác nhận bằng `response.model`.
- `uat/lib.mjs` default `cc-low`, override qua `Q5Y_MODEL`.
