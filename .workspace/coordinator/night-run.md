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
- Worker = session thật; spawn theo lượt; recycle khi phình context; ghi `.workspace/<worker>/INDEX.md`.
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
