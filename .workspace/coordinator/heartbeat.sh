#!/bin/bash
# Heartbeat cho sếp: 30 phút ghi 1 file vào outbox Telegram.
# Chỉ đọc trạng thái thật của repo/bridge, không bịa nội dung.
cd /Users/tranducquan/Working/Personal/task-management || exit 1
OUTBOX="$HOME/.taskmate/telegram-bridge/outbox"
while true; do
  sleep 1800
  HEAD=$(git log --oneline -1 | cut -c1-60)
  DIRTY=$(git status --porcelain | grep -vcE '^\?\? \.planning|^ M \.planning|^ M \.workspace')
  BRIDGE=$(pgrep -f "telegram-bridge.mjs" | wc -l | tr -d ' ')
  DISK=$(df -h / | tail -1 | awk '{print $4}')
  TS=$(date '+%H:%M')
  mkdir -p "$OUTBOX"
  printf '{"chatId":5585571794,"text":"Heartbeat %s — còn hoạt động.\\nHEAD: %s\\nFile code đang dở: %s\\nTelegram bridge: %s process\\nĐĩa trống: %s"}\n' \
    "$TS" "$HEAD" "$DIRTY" "$BRIDGE" "$DISK" > "$OUTBOX/$(date +%s%N).json"
done
