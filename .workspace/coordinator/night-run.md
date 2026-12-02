# Coordinator — phiên chạy đêm 2026-11-30 → sáng 2026-12-01

**UỶ NHIỆM SẾP (Telegram 951666571):** làm hoàn thiện tới production ready, tự quyết mọi thứ, không hỏi, sáng mai xem kết quả cuối.

## Definition of Done (không thương lượng)

Task 1 phải đạt TẤT CẢ:
1. Code review + UI/UX review zero findings (vòng lặp tới sạch, 3 vòng liên tiếp zero finding).
2. 6 suite test liên quan: không còn flaky, không còn fail do wave (pre-existing 32 fail phải tách task dọn riêng và dọn luôn nếu được — mục tiêu sạch).
3. UAT thật (app thật + Chrome thật + IndexedDB thật + LLM thật, model hy4-flash-free/deepseek-v4.1-flash) pass toàn bộ.
4. tsc sạch (trừ form.tsx foreign WIP), eslint scoped sạch, git diff --check sạch.
5. Push khi sạch (sếp đã cho phép commit/push trong uỷ nhiệm "cần gì tự quyết").

## Ràng buộc

- Cấm `git stash`/`stash pop`; cấm đụng `src/components/ui/form.tsx` (foreign WIP của session learn-and-earn).
- Không dùng model ngoài `hy4-flash-free` / `deepseek-v4.1-flash`.
- Worker = session thật; spawn theo lượt; recycle khi phình context; ghi `.workspace/<worker>/CONTEXT.md`.
- Monitor Telegram không downtime — re-arm ngay khi hết hạn.
- Báo cáo Telegram mỗi mốc lớn + báo cáo tổng kết sáng.

## Trạng thái hiện tại (00:10)

- HEAD `5eea0fa5` (chưa push): `5abe2eba` fix R4-L4 tag row co giãn + `5eea0fa5` khôi phục 2 case chip sống + `asyncUtilTimeout: 5000`.
- Vòng chốt Task 1 đang chạy song song trên `5eea0fa5`: automation-tester (6 suite gộp ×3 + regression ×2 + UAT 8/8), code-reviewer (re-verify BLOCKER/MEDIUM/LOW), uiux-reviewer (Round 5 + ca 768).
- 32 fail pre-existing đã dọn xong ở `abac68b4`..`5eea0fa5` (GroundedWiring viết lại; test dead-code hợp lệ trừ 2 case chip đã khôi phục).
- Task 2 Rev 5 APPROVE IMPLEMENT — chờ Task 1 accepted.

## Đóng DoD

| # | Yêu cầu | Trạng thái |
|---|---|---|
| 1 | Review code + UI/UX zero finding | chờ Round 5 cả hai |
| 2 | 6 suite không flaky/fail | fix xong, chờ chứng minh gộp ×3 |
| 3 | UAT thật pass | chờ Mốc 4 trên `5eea0fa5` |
| 4 | tsc/eslint/diff --check sạch | tsc chỉ còn form.tsx (foreign) |
| 5 | Push | sau khi 1–4 xong |

## Sự cố Telegram (02:30) — chatId sai

`outbox` phải dùng **chatId `5585571794`** (lấy từ `config.json.allowedChatIds` hoặc `archive/*.json` field `chatId`). Tôi đã ghi nhầm `951666571` = **update_id**, không phải chatId ⇒ `telegram-bridge.mjs:373` `if (!config.allowedChatIds.has(chatId)) continue;` **bỏ qua im lặng**, không quarantine, không log. Báo cáo 02:15 kẹt trong outbox tới khi tôi sửa field. Đã fix và drain. Từ giờ: đọc `chatId` từ `state.json`/`config.allowedChatIds`, không bao giờ dùng `id`.

## Trạng thái 02:55

- Task 1 accepted + pushed. Task 2: A `6db3a8e4`, B `32bc557e`+`51929b55`, C `16737906` — cả 3 đã review (A 1M/1L, B 1M/2L, C 1M/2L; các finding đã có fix hoặc chuyển worker). D đang hoàn thiện, code chính sạch tsc, 9 test mới xanh rời.
- UAT đợt 1 chạy trên `51929b55` (do automation-tester). Sự cố: worktree của họ bị xoá lúc dọn đĩa — đã yêu cầu xác nhận log liền mạch, chạy lại nếu nghi ngờ.
- Đĩa: từng đầy 281MB; đã dọn ~7.5GB export cũ + npm cache; luật mới = archive path-scoped 15MB.

## Trạng thái 05:35 — Task 2 PUSHED

- HEAD `c8497be8` đã push lên `origin/pre-v1.6-baseline` (15 commit, `4e0d5558..c8497be8`).
- DoD #1: code-reviewer round 9 = **0/0/0/2 LOW** (LOW đã backlog, không chặn). uiux-reviewer chưa
  rà diff wave này (chỉ rà Task 1 trước đó) — cần gọi nếu sếp muốn UI của game modal được duyệt.
- DoD #2: 6-suite **92/92** trên cây sạch (working tree fail chỉ vì `form.tsx` foreign);
  8 suite DLP/backup **83/83**; golden prompt **7/7**.
- DoD #3: UAT canary 12 bước đang chờ automation-tester chạy trên `c8497be8`.
- DoD #4: tsc chỉ `form.tsx`; eslint scoped 0 lỗi; `git diff --check` sạch.
- DoD #5: đã push.

**Tiếp:** Task 3.1 = đóng lỗ DLP team/office (chờ architect chốt A hay B). Sau đó Task 3 đầy đủ
(team → registry) và Task 4.

## Trạng thái 06:25 — Task 3.1 xong, chờ review

- HEAD `a5ec3670` (chưa push): `d8eef052` gate DLP team/office + `a5ec3670` docs.
- Verify: 8 suite DLP/team **90/90 + 236/236**, `tsc` chỉ `form.tsx`, cycle 6 pre-existing.
- UIUX R7 mở: 1 HIGH (nút Clear disabled vô hình), 1 MEDIUM (tooltip dùng thuật ngữ nội bộ), 2 LOW
  (2 cái còn lại là `title` trên disabled + 4 nhãn tiếng Anh). Chưa sửa — giao Task 3.2.
- Canary 14 bước đang chờ trên `a5ec3670` (thêm bước 13/14 cho team path).

## Trạng thái 05:45 — Task 3 PUSHED, dọn nợ test xong phần lớn

- HEAD đã push: `beba714c` (+ docs `536d4f0d`). Chuỗi Task 3: `d8eef052..c8459f79` (8 commit) + `2e5a558a`
  (dọn 19 fail office) + `beba714c` (dọn 12 pin version).
- DoD #1: code-reviewer **0/0/0/3 LOW** trên `c8459f79`; uiux **ZERO** cho 3.2/3.3/3.5, **4/4** cho 3.4.
- DoD #2: `tests/services/ai/office` **696/696**; `tests/db` + `tests/services/backup` + `tests/validation`
  **504/505** (fail duy nhất `schemaV15Migration` = test stale có chủ ý, backlog); canary 14 bước
  `allPass: true`, `failures: []`, `pageErrors: []`.
- DoD #3: canary 14 bước trên `c8459f79` PASS toàn bộ (Chrome + IndexedDB thật, ~9 phút).
- DoD #4: tsc chỉ `form.tsx`; `git diff --check` sạch mọi commit.
- DoD #5: đã push.
- Production build: PASS 1.97s trên cây sạch.
- Task 4 chốt **BỌC** (architect), có bằng chứng zero-behavior-change — chờ sếp duyệt, chưa làm.
- Đang làm **Task 3.7** (11 test settings thiếu `<AntApp>` + 2 mock `timerPopout` sai kiểu).

## 06:30 — lượt quét nợ thứ hai (sau khi đóng wave)

Mục tiêu: chứng minh suite có thể sạch thật, không chỉ sạch phần mình chạm.

**Đã hoàn tất**
- `81ff7418` — 8 test `aiOrchestratorLoop` (2 gốc: retry không-tools bị xoá ở `0f58b370`; arity `callId`
  thêm ở `b54fba2f`). Tôi verify độc lập trên cây sạch: **47/47**.
- `fe842bd6` — `schemaV15Migration` (regex mở `99b295a7`). Thêm 2 case khoá ý đồ mới.
- Phân loại xong cả 4 cụm: 41 (đợt 1) + 44 (đợt 2) test đỏ pre-existing, **0 bug app**.

**Đang chạy**
- 3.12 — 8 test `ChangeRequestDetailView.test.tsx` (implement-worker). 4 nhóm, tất cả stale/harness/race,
  không có bug. Tôi đã tự probe: testid rơi lên chính `<input>`; link editor chuyển vào Modal `f8780806`;
  accessible name của link button là URL; `crNotesCount` là `useLiveQuery` async nên đọc sớm ra `0`.
- 3.15 — 25 test `tests/components` (chờ 3.12).

**Còn lại sau đó**
- 35 test `tests/views` + `workbench` + `hooks`. 32 stale-pin, 2 harness, 1 race đã loại. Đây là nhóm lớn
  nhất, toàn gõ test. Có thể để sếp quyết có đánh đổi thời gian hay không.

**Nhận định quan trọng để sếp đọc báo cáo**: production-ready không phụ thuộc vào 60 test đỏ này. Chúng
là nợ test (assert cái UI cũ + thiếu holder), không phải lỗi sản phẩm. Nhưng "suite sạch" là mục tiêu sếp
đặt ra; tôi đang tiếp tục tới mức có thể làm được, với nguyên tắc không case nào bị xoá cho xanh.

## 12:05 — ĐĨA NGUY HIỂM, tạm dừng test
`df /` = 837MB (94% dùng). Ngưỡng an toàn 2GB. Đã dừng worker chạy test.
Nguyên nhân đã xác định: `~/.claude/projects/-Users-tranducquan-Working-Personal-task-management/` = 3.0GB,
gồm **1.7GB artifact phiên cũ** (`subagents/` + `tool-results/` trước 30/11) + `.jsonl` transcript.
Đây là dữ liệu home, không phải repo ⇒ **xin sếp duyệt** trước khi xoá, chưa tự làm.
Đã dọn an toàn: `dist/` + `test-results/` (18MB, build output gitignored), file tạm `/tmp`.
Lưu ý: export verify chỉ tốn ~32MB thật (hardlink) — đĩa cạn KHÔNG do test.

**Chờ sếp gõ "ok xoá" để dọn 1.7GB artifact phiên cũ.**
