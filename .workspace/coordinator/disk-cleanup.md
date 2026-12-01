# Dọn đĩa — quy trình đã đo (2026-12-01)

## Sự thật đo được
- Thư mục `~/.claude/projects/<project>/*.jsonl` **lớn dần theo từng lượt** khi session còn sống; mỗi phiên 40–255MB.
  Đây là nguồn tụt đĩa chính (đo: 3.0GB → dọn 335MB ngay).
- `.planning/` 185MB (112MB là `sketches/022-ai-staff-office` đã nằm trong git ⇒ xoá working copy không cứu đĩa).
- `node_modules` 865MB, `.git` 166MB — không xoá.

## Lệnh dọn an toàn (đo bằng `df -k /`, KHÔNG `du` trên export hardlink)
```bash
# 1. Transcript phiên cũ >1 ngày hoặc >50MB không còn mở
find ~/.claude/projects -name '*.jsonl' -size +50M -mtime +0 -delete
find ~/.claude/projects -name '*.jsonl' -mtime +2 -delete
# 2. Artifact phiên cũ
find ~/.claude/projects -mindepth 2 -maxdepth 3 -type d \( -name subagents -o -name tool-results \) -mmin +60 -exec rm -rf {} +
# 3. Cache tái tạo
rm -rf ~/.cache/chrome-devtools-mcp; npm cache clean --force
# 4. Export verify
rm -rf /tmp/x* /tmp/coord*; rm -rf /tmp/q5y-*
# 5. Rác build trong repo
rm -rf dist test-results playwright-report coverage
# 6. Git pack
git reflog expire --expire=30.days --all && git gc --prune=now
```

## CẤM
- KHÔNG xoá `node_modules`, `.git`, stash, worktree có thay đổi chưa commit, file untracked.
- KHÔNG xoá `~/Library/Caches/ms-playwright` (chứa browser test cần).
- KHÔNG xoá file đã commit trong git — không giải phóng đĩa, chỉ rewrite history mới giải phóng.
- KHÔNG dùng `du` để ước lượng export hardlink (`cp -al`), sai ~28 lần.

## Tự động
`.workspace/coordinator/watchdog.sh` chạy `cleanup()` mỗi 30 phút, log vào
`/tmp/watchdog-cleanup.log`, cảnh báo Telegram khi <2GB.

## Nguồn lớn thứ hai: bản Claude Code cũ
`~/.local/share/claude/versions/` giữ mỗi bản ~380MB. Giữ 2 bản gần nhất, xoá phần còn lại:
```bash
ls -1t ~/.local/share/claude/versions | tail -n +3 | while read -r v; do
  rm -f ~/.local/share/claude/versions/"$v"
done
```
Đo được: xoá 2 bản ⇒ thu **711MB**. Watchdog đã tự làm việc này mỗi 30 phút.

## Lưu ý
KHÔNG đụng `~/Library/Application Support/Google` (dữ liệu Chrome của sếp, 4GB).
