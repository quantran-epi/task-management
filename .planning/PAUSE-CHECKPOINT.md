# PAUSE CHECKPOINT — 2026-12-02 02:53 (sếp yêu cầu tạm dừng)

Trạng thái: **HEAD `9c91b94e`, đã push `origin/pre-v1.6-baseline`, cây sạch** (ngoài `src/components/ui/form.tsx`
WIP của session khác — sha1 `88b24935…`, KHÔNG chạm).

## Đang ở đâu

Phase 3 của Unified AI Engine **đóng hẳn**, 0 finding chặn. code-reviewer + uiux-reviewer đo độc lập bằng
Chrome thật; mọi việc còn mở đều có lý do kỹ thuật ghi trong `.workspace/coordinator/backlog.md`.

## Việc đã xong trong phiên này (mới nhất ở trên)

| Commit | Nội dung |
|---|---|
| `9c91b94e` | docs backlog: đóng admission — 4 ca test, chính sách clear-all đã chốt |
| `4b977f8d` | test: pin close-tab guard (ca M3 còn thiếu) |
| `d4da7173` | fix: admission scope — tách shape/admission, chặn 5 đường ghi, giữ toast |
| `1c189b8a` | test: seed CR fixture cho knowledgeLinkTools (3 ca đỏ pre-existing) |
| `18ec2165` | fix: whitelist scopeType ở 2 nguồn ngoài app (**bản này SAI**, xem dưới) |
| `c7f98772`, `9cef2fe4` | docs: Phase 3 đóng, checkpoint cập nhật |
| `9a7400d3`, `e8bc3d53` | fix: viền focus tab bị inline style đè; toast đè ray bên (desktop + ≤900) |
| `3c36f88b` | fix: trả viền focus bàn phím cho tab chat (bản này chưa ăn, xem dưới) |

## Hai lỗi tự tạo, review chéo bắt được (bài học, không phải việc còn treo)

1. `3c36f88b` thêm CSS `:focus-visible` nhưng tab đặt `outline: none` **inline** ⇒ rule không bao giờ tới
   pixel. Test xanh vì jsdom không tính cascade inline-vs-class. Sửa ở `9a7400d3`.
2. `18ec2165` dựng whitelist từ `Object.keys(OWNER)` — `OWNER` có `team` ⇒ nhận đúng thứ phải chặn. Hậu quả
   đo được: `/clear` từ drawer xoá tin nhắn hiển thị của team; scope bịa làm hỏng backup. Sửa ở `d4da7173`.

## Việc CHỜ SẾP (chặn duy nhất)

**UAT U3 (Oracle)**: cần tên profile Oracle (id/name trong `oracleConnections`) + xác nhận đường SSH còn
sống. Máy không có `~/.taskmate/telegram-bridge/secrets.json`, không có nguồn credential nào được phép
dùng. **Không** paste connection string vào planning/commit.

## Việc còn mở, KHÔNG chặn, có lý do trong backlog

- Task 4 "team → registry" — hướng đã chốt là **BỌC** (`.workspace/coordinator/handoff-task4.md`); chưa
  cần làm: hôm nay không có đường production nào mở drawer với `type:'team'`.
- M-3 refusal row mồ côi — phải đổi contract `buildTurn` + `saveMessage` + đường retry.
- Shift+Delete để bỏ dấu gián đoạn bằng bàn phím.
- 44 `vi.mock` factory object-literal là landmine (chỉ đỏ khi module thật thêm export).
- `.ai-office-game__npc-card` dùng `left:12px/top:92px` tuyệt đối — chưa kiểm có đè gì không.

## Môi trường

- Đĩa **17.9 GB** trống. Mọi export `/tmp/x*` đã xoá.
- TaskMate **desktop-only** (sếp chốt 2026-12-02): finding chỉ xét ≥1280.
- Telegram bridge sống (1 process), inbox rỗng, monitor đang chạy.
- Worker idle: implement-worker, solution-architect, code-reviewer, uiux-reviewer — **không đóng**.

## Nghiệm thu chéo cuối (code-reviewer `6b9a658c`, vòng 5 — SAU khi dừng)

Đã xác nhận độc lập trên export `4b977f8d`: 4 suite = **26/26**; chạy lại cả 3 mutation:
M1 (bootstrap) đỏ 2 · M2 (`/clear`) đỏ 1 · M3 (close-tab) đỏ 1. Không còn finding mở.

Cách nói chính xác: **"admission đóng ở mọi đường ghi tới được, gồm close-tab; mỗi đường có mutation
đỏ và test trong `tests/`."**

FINDING-1/2/3 đóng; chính sách clear-all nuclear chốt là chủ ý (copy khớp code: `chatThreads` giữ cả
`team:*` lẫn `game:*`).

## Khi làm tiếp
1. `/gsd-resume-work` hoặc đọc file này.
2. `git log --oneline -12` để thấy chuỗi sửa gần nhất.
3. Nếu sếp cấp credential Oracle ⇒ chạy UAT U3 là việc cuối của Phase 3.
4. Nếu sếp muốn tiếp tính năng ⇒ Task 4 (BỌC) hoặc các mục backlog ở trên.
