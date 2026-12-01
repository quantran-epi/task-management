#!/bin/bash
# Watchdog cho coordinator: giữ bridge + watcher sống (không phụ thuộc Monitor tool),
# heartbeat 30 phút, cảnh báo Telegram ngay khi có sự cố. Không tự đóng gì khác.
cd /Users/tranducquan/Working/Personal/task-management || exit 1
OUTBOX="$HOME/.taskmate/telegram-bridge/outbox"
CHAT=5585571794
mkdir -p "$OUTBOX"
say() { printf '{"chatId":%s,"text":"%s"}\n' "$CHAT" "$1" > "$OUTBOX/$(date +%s%N).json"; }

alive() { pgrep -f "$1" >/dev/null; }

last_state=""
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
  # kể cả khi coordinator không đọc được tin, tức là tín hiệu sai. Cần theo dõi chủ động
  # thì xem Monitor của coordinator, không dựa vào tin nhắn tự động.
  sleep 60
done
