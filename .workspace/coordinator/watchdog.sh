#!/bin/bash
# Watchdog cho coordinator: giữ bridge + watcher sống (không phụ thuộc Monitor tool),
# heartbeat 30 phút, cảnh báo Telegram ngay khi có sự cố. Không tự đóng gì khác.
cd /Users/tranducquan/Working/Personal/task-management || exit 1
OUTBOX="$HOME/.taskmate/telegram-bridge/outbox"
CHAT=5585571794
mkdir -p "$OUTBOX"
say() { printf '{"chatId":%s,"text":"%s"}\n' "$CHAT" "$1" > "$OUTBOX/$(date +%s%N).json"; }

alive() { pgrep -f "$1" >/dev/null; }

# Dọn dẹp 30 phút/lần. Chỉ xoá thứ tái tạo được hoặc đã commit — xem
# scripts/TELEGRAM_BRIDGE.md mục "Chính sách đĩa".
cleanup() {
  local before after
  before=$(df -k / | tail -1 | awk '{print $4}')
  # Artifact phiên Claude cũ (giữ 24h gần nhất): subagents + tool-results.
  find "$HOME/.claude/projects" -mindepth 2 -maxdepth 3 -type d \
    \( -name subagents -o -name tool-results \) -mtime +1 -exec rm -rf {} + 2>/dev/null
  # Transcript phiên cũ: file rất lớn đã nguội (>1 ngày, >50MB) và file >2 ngày.
  # Đây là nguồn tụt đĩa chính; chi tiết .workspace/coordinator/disk-cleanup.md
  find "$HOME/.claude/projects" -name '*.jsonl' -size +50M -mtime +0 -delete 2>/dev/null
  find "$HOME/.claude/projects" -name '*.jsonl' -mtime +2 -delete 2>/dev/null
  # Cache tái tạo được.
  rm -rf "$HOME/.cache/chrome-devtools-mcp" 2>/dev/null
  # Bản Claude Code cũ (>2 bản gần nhất). Mỗi bản ~380MB — nguồn lớn thứ hai sau transcript.
  ls -1t "$HOME/.local/share/claude/versions" 2>/dev/null | tail -n +3 | while read -r v; do
    rm -f "$HOME/.local/share/claude/versions/$v" 2>/dev/null
  done
  # Export verify đã dùng xong.
  find /tmp -maxdepth 1 -type d -name 'x[0-9]*' -mtime +1 -exec rm -rf {} + 2>/dev/null
  # Chrome leaves one <random>/client shard per launch in $TMPDIR. Measured 1,528 shards /
  # 20.6 GB after a night of headless runs — by far the largest disk consumer on this machine,
  # and the reason `df` kept dropping to ~1.3 GB while the watchdog reported freed=0MB.
  # Only the `client` leaf is touched, only when older than a day, and never while the disk is
  # already low (an in-flight browser may still own one).
  if [ $(( $(df -k / | tail -1 | awk '{print $4}') / 1024 )) -gt 4096 ]; then
    find "${TMPDIR:-/tmp}" -maxdepth 2 -type d -name client -mtime +1 -exec rm -rf {} + 2>/dev/null
  fi
  # Rác build trong repo (đều gitignored).
  cd /Users/tranducquan/Working/Personal/task-management || return
  rm -rf dist test-results playwright-report coverage .vite 2>/dev/null
  after=$(df -k / | tail -1 | awk '{print $4}')
  local freed=$(( (after - before) / 1024 ))
  echo "$(date '+%F %T') cleanup freed=${freed}MB free=$(( after / 1024 ))MB" >>/tmp/watchdog-cleanup.log
}

last_state=""
last_clean=0
while true; do
  problems=""
  alive "telegram-bridge.mjs" || problems="${problems}bridge "
  alive "telegram-watcher.mjs" || problems="${problems}watcher "

  free_mb=$(( $(df -k / | tail -1 | awk '{print $4}') / 1024 ))
  [ "$free_mb" -lt 2048 ] && problems="${problems}disk(${free_mb}MB) "

  # Coordinator liveness: inbox file not archived within 15 min means the consuming
  # session is dead or stuck. Bridge keeps writing, so the signal is fresh.
  stuck=$(find "$HOME/.taskmate/telegram-bridge/inbox" -name '*.json' -mmin +15 2>/dev/null | head -3 | xargs -n1 basename 2>/dev/null | tr '\n' ' ')
  [ -n "$stuck" ] && problems="${problems}coordinator-stuck(${stuck}) "

  # Tự restart watcher/bridge nếu chết — bridge+watcher là một npm script, restart qua nó.
  if ! alive "telegram-watcher.mjs" || ! alive "telegram-bridge.mjs"; then
    nohup npm run telegram:control >/tmp/telegram-control.log 2>&1 &
    sleep 5
  fi

  if [ -n "$problems" ]; then
    if [ "$problems" != "$last_state" ]; then
      say "CẢNH BÁO: ${problems}— đã thử restart. Đĩa trống: ${free_mb}MB"
    fi
    last_state="$problems"
  else
    if [ -n "$last_state" ]; then say "Đã hồi phục: bridge + watcher sống, đĩa ${free_mb}MB"; fi
    last_state=""
  fi

  # ponytail: chỉ cảnh báo khi có sự cố. Heartbeat định kỳ đã bỏ — nó báo "còn sống"
  # kể cả khi coordinator không đọc được tin, tức là tín hiệu sai.
  now=$(date +%s)
  if [ $(( now - last_clean )) -ge 1800 ]; then
    last_clean=$now
    cleanup
  fi
  sleep 60
done
