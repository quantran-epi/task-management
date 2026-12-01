# coordinator — INDEX

Cập nhật: 2026-12-02 03:35 · Branch `pre-v1.6-baseline` · Coordinator session: `task-management-67`

## Trạng thái

| Hạng mục | Trạng thái |
|---|---|
| Task 1 — registry / useChatTurn / game shell | ACCEPTED + PUSHED `3e8d1cd8` |
| Task 2 — adapter 3 shell | XONG + PUSHED `c8497be8` |
| Task 3 — DLP một cửa + UI game | XONG + PUSHED `d8eef052..c8459f79` |
| Task 4 — team → registry | CHỈ GUARD `fdcd35af`. Facade đầy đủ = code chết (không có đường production nào mở drawer với `type:'team'`). Chốt BỌC, không thay scheduler |
| Phase 3 — routing/history/seen-cursor | **CHỐT 5/5 ĐẠT** `2ff43714`. 0 finding chặn. Còn 3 mục không chặn (camera 1280 lòi 2px có sẵn; P3-M3 thiếu nút dismiss; UAT U3 chặn bởi Oracle credential) |
| Nợ test | Sạch: 3334 test quét broad 2026-12-01, 16 đỏ đều pre-existing / harness / nhiễm chéo, không cái nào do wave |
| Sweep D-10 inline style | Sạch `b9cd4448` — `[]` cho mọi manifest wave-01…08 |

## Đang chạy (2026-12-02 03:35)

| Worker | Việc | Chờ gì |
|---|---|---|
| `automation-tester` (subagent) | UAT U1 (two-way routing LLM thật) + U2 (history search tool, 3 shell) | PASS/FAIL + JSON |
| `implement-worker` | Đứng chờ — Phase 3 xong, không mở việc mới | Chờ yêu cầu |

## Việc còn mở (sau Phase 3)

1. **UAT U3 (Oracle thật)** — chặn bởi Q3: không có credential trên máy. Cần tên profile Oracle + xác nhận đường SSH sống. **Không** paste connection string vào planning/commit.
2. **P3-M3** — checkpoint gián đoạn có tooltip nhưng không có nút dismiss; đường thoát vẫn là "gửi lượt mới". Muốn đóng cần thêm nút xoá checkpoint.
3. **Camera 1280 lòi 2px phải stage** (nút F) — có sẵn từ baseline `a5424a6d`, `right: 312px` cứng. Muốn đóng thì tính theo bề rộng sidebar.
4. Backlog `.workspace/coordinator/backlog.md`: `generatedFiles[].images[].data` base64 không mask được; PAN dính liền chữ số; row legacy raw trong backup; R8-M1 viewport 375px; `--danger` 4.42:1; draft reseed race; M-3 refusal row mồ côi.
5. 44 `vi.mock` factory landmine (nhiễm chéo khi chạy broad) — nợ dài hạn.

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
