#!/usr/bin/env bash
# 6-suite GỘP ×3 + 111 regression ×2 trên một rev sạch (worktree tách rời).
# Dùng khi Task 1 có hash cuối:  ./run-q5y-suites.sh <rev> [outdir]
# Suite gộp (1 lần chạy vitest, không phải 6 lần riêng) để bắt flaky findBy 1s.
set -uo pipefail

REV="${1:?usage: run-q5y-suites.sh <rev> [outdir]}"
OUT="${2:-/tmp/q5y-final-$(date +%H%M%S)}"
REPO=/Users/tranducquan/Working/Personal/task-management
WT=/tmp/q5y-final-wt
mkdir -p "$OUT"

cleanup() { git -C "$REPO" worktree remove "$WT" --force 2>/dev/null; }
trap cleanup EXIT

git -C "$REPO" worktree remove "$WT" --force 2>/dev/null
git -C "$REPO" worktree prune 2>/dev/null
AVAIL_KB=$(df -k /System/Volumes/Data | awk 'NR==2 {print $4}')
if [ "${AVAIL_KB:-0}" -lt 3000000 ]; then
  echo "DISK_LOW: $((AVAIL_KB/1024))MB free (< 3GB) — dọn trước, không chạy"; exit 3
fi
rm -rf "$WT"
git -C "$REPO" worktree add "$WT" "$REV" --detach >"$OUT/worktree.log" 2>&1 || { echo "WORKTREE_FAILED"; exit 1; }
[ -d "$WT/src" ] || { echo "WORKTREE_INCOMPLETE: src missing"; exit 1; }
ln -sfn "$REPO/node_modules" "$WT/node_modules"

# Config phải root = WORKTREE (không phải repo chính, có form.tsx WIP); shim stub 2 import lạ.
CFG="$WT/vitest.q5y.config.mts"
cat >"$CFG" <<EOF
import react from '$REPO/node_modules/@vitejs/plugin-react/dist/index.js';
import { defineConfig } from '$REPO/node_modules/vitest/dist/config.js';
const ROOT = '$WT';
const shim = {
  name: 'foreign-form-shim',
  enforce: 'pre' as const,
  resolveId(id: string, importer?: string) {
    if (!importer?.includes('/src/components/ui/form.tsx')) return null;
    if (id.endsWith('/native/classNames')) return '\0foreign-classNames';
    if (id.endsWith('/openidea/Input.module.css')) return '\0foreign-input-css';
    return null;
  },
  load(id: string) {
    if (id === '\0foreign-classNames') return 'export const classNames = (...v) => v.filter(Boolean).join(" ");';
    if (id === '\0foreign-input-css') return 'export default new Proxy({}, { get: (_t, k) => String(k) });';
    return null;
  },
};
export default defineConfig({
  root: ROOT,
  base: '/task-management/',
  plugins: [shim, react()],
  server: { fs: { allow: [ROOT, '$REPO', '$REPO/node_modules'] } },
  test: {
    alias: { 'aria-query': '$REPO/node_modules/aria-query' },
    environment: 'jsdom',
    setupFiles: [ROOT + '/tests/setup.ts'],
    globals: true,
    fileParallelism: false,
    testTimeout: 15000,
    include: [ROOT + '/tests/**/*.test.{ts,tsx}', ROOT + '/src/**/__tests__/**/*.test.{ts,tsx}'],
    exclude: ['**/node_modules/**', '**/.claude/**', '**/e2e/**', '**/proxy/**', '**/knowledge-server/**'],
  },
});
EOF

SUITES=(
  "tests/ai/AIChatDrawerGroundedWiring.test.tsx"
  "tests/ai/AIChatDrawerRetry.test.tsx"
  "tests/ai/AiChatWidget.test.tsx"
  "tests/ai/AIChatDrawer.test.tsx"
  "tests/ai/ActiveAiTurnIndicator.test.tsx"
  "src/components/ai/__tests__/aiOfficeGameFlowV3.test.ts"
)
REG=(
  "tests/ai/AIChatDrawer.test.tsx"
  "tests/ai/AIChatDrawerIsolation.test.tsx"
  "tests/ai/ChatMessageBubble.test.tsx"
  "tests/ai/GroundedAnswerCard.test.tsx"
)
# Bộ test RIÊNG của Task 2 (adapter/tool/compaction/game-persist). KHÔNG trộn vào SUITES:
# 92 là mốc so sánh cố định của Task 1 và phải luôn xanh. Ngoài file MỚI, phải gồm cả
# regression mà task đó chạm (DESIGN Rev 6 §2 verify list), ví dụ Task A:
#   tests/ai/turnAdapter*.test.ts (mới)
#   tests/ai/AIChatDrawerConventions.test.tsx
#   tests/ai/AIChatDrawerGroundedWiring.test.tsx   (cũng ở SUITES — chạy lại là chủ ý)
#   tests/ai/AIChatDrawerIsolation.test.tsx        (cũng ở REG)
# KHÔNG đưa tests/ai/AIChatDrawer.test.tsx vào đây — đã phủ ở SUITES (ghi chú, không chạy 2 lần).
TASK2_SUITES=(${TASK2_SUITES:-})

cd "$WT" || exit 1
rc=0
for i in $(seq 1 "${SUITES_REPEAT:-3}"); do
  npx vitest run --config "$CFG" "${SUITES[@]}" --reporter=json --outputFile="$OUT/suites-$i.json" \
    >"$OUT/suites-$i.log" 2>&1
  s=$?
  fail=$(node -e "try{const r=require('$OUT/suites-$i.json');console.log(r.numFailedTests+'/'+r.numTotalTests)}catch(e){console.log('PARSE_FAIL')}")
  echo "suites run $i: exit=$s $fail"
  [ $s -ne 0 ] && rc=1
done

for i in $(seq 1 "${REG_REPEAT:-2}"); do
  npx vitest run --config "$CFG" "${REG[@]}" --reporter=json --outputFile="$OUT/reg-$i.json" \
    >"$OUT/reg-$i.log" 2>&1
  s=$?
  r=$(node -e "try{const j=require('$OUT/reg-$i.json');console.log(j.numPassedTests+'/'+j.numTotalTests)}catch(e){console.log('PARSE_FAIL')}")
  echo "regression run $i: exit=$s pass=$r"
  [ $s -ne 0 ] && rc=1
done

# Task 2 suites — báo số RIÊNG, không cộng vào 92. Cách dùng:
#   TASK2_SUITES="tests/ai/turnAdapter.test.ts ..." run-q5y-suites.sh <rev>
if [ ${#TASK2_SUITES[@]} -gt 0 ]; then
  for i in $(seq 1 "${TASK2_SUITES_REPEAT:-3}"); do
    npx vitest run --config "$CFG" "${TASK2_SUITES[@]}" --reporter=json --outputFile="$OUT/task2-$i.json" \
      >"$OUT/task2-$i.log" 2>&1
    s=$?
    r=$(node -e "try{const j=require('$OUT/task2-$i.json');console.log(j.numFailedTests+'/'+j.numTotalTests)}catch(e){console.log('PARSE_FAIL')}")
    echo "task2 run $i: exit=$s $r"
    [ $s -ne 0 ] && rc=1
  done
fi

echo "OUT=$OUT"
exit $rc
