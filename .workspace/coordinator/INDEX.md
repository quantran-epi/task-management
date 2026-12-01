# coordinator — INDEX

Cập nhật: 2026-12-01 19:30 · Branch `pre-v1.6-baseline` · Coordinator session: `task-management-67`

## Trạng thái

| Hạng mục | Trạng thái |
|---|---|
| Task 1 — registry / useChatTurn / game shell | ACCEPTED + PUSHED `3e8d1cd8` |
| Task 2 — adapter 3 shell | XONG + PUSHED `c8497be8` |
| Task 3 — DLP một cửa + UI game | XONG + PUSHED `d8eef052..c8459f79` |
| Task 4 — team → registry | CHỈ GUARD `fdcd35af`. Facade đầy đủ = code chết (không có đường production nào mở drawer với `type:'team'`). Chốt BỌC, không thay scheduler |
| Phase 3 — routing/history/seen-cursor | **CHƯA BẮT ĐẦU.** Architect đang viết `DESIGN-PHASE3.md` |
| Nợ test | Sạch: 3334 test quét broad 2026-12-01, 16 đỏ đều pre-existing / harness / nhiễm chéo, không cái nào do wave |
| Sweep D-10 inline style | Sạch `b9cd4448` — `[]` cho mọi manifest wave-01…08 |

## Đang chạy (2026-12-01 19:30)

| Worker | Việc | Chờ gì |
|---|---|---|
| `solution-architect` | `DESIGN-PHASE3.md` — chốt scope Phase 3, P1/P2/P3, schema bump cho seen/cursor | Báo tóm tắt + commit |
| `implement-worker` | Bug composer: `ChatInputBar` `clearInput()` trước `onSubmit` ⇒ text mất khi guard từ chối. Đổi contract `onSubmit` trả boolean/Promise, clear sau khi nhận | Verify export sạch + commit |

## Việc còn mở (sau Phase 2)

1. **Phase 3** — chờ design: history view + search UI trên 3 shell, seen/cursor cho game, two-way routing test, UAT tự động LLM thật + Oracle thật.
2. Backlog `.workspace/coordinator/backlog.md`: `generatedFiles[].images[].data` base64 không mask được; PAN dính liền chữ số; row legacy raw trong backup; R8-M1 viewport 375px; `--danger` 4.42:1; draft reseed race (1 click rơi, không mất data).
3. 44 `vi.mock` factory landmine (nhiễm chéo khi chạy broad) — nợ dài hạn.

## Cơ chế vận hành (2026-12-01 đổi)

- **Không heartbeat** qua Telegram. Tín hiệu "còn sống" sai khi coordinator không đọc được tin.
- `watchdog.sh` (PID đọc bằng `pgrep -f coordinator/watchdog.sh`): restart bridge/watcher, cảnh báo đĩa <2GB, cảnh báo inbox kẹt >15 phút, **dọn dẹp 30 phút/lần**. Chỉ gửi Telegram khi có sự cố.
- Monitor hết hạn 30 phút theo thiết kế → re-arm ngay, lệnh trong inbox không mất.
- Chi tiết: `scripts/TELEGRAM_BRIDGE.md` mục "Checklist chuẩn".

## Mục lục file chi tiết

| File | Nội dung |
|---|---|
| [night-run.md](night-run.md) | Uỷ nhiệm đêm, DoD, ràng buộc |
| [backlog.md](backlog.md) | Việc tách riêng sau wave |
| [MORNING-REPORT.md](MORNING-REPORT.md) | Báo cáo sáng cho sếp |
| [handoff-task4.md](handoff-task4.md) | Task 4 — điều kiện tiên quyết, chốt BỌC |
| [task3.1-dlp-team-design.md](task3.1-dlp-team-design.md) | Design Task 3.1 |
| [watchdog.sh](watchdog.sh) | Script nền: restart + cảnh báo + dọn 30 phút |

## Bài học quy trình (giữ)

- Nguyên nhân bug phải kèm probe (log nhánh chạy, hoặc mutation). Không có thì ghi "nghi ngờ".
- Đo đĩa bằng `df -k /`, không `du` trên export hardlink.
- Verify LUÔN trên export sạch — `form.tsx` WIP trên working tree phá transform.
