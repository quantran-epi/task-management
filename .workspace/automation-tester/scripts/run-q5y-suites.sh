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
git -C "$REPO" worktree add "$WT" "$REV" --detach >"$OUT/worktree.log" 2>&1 || { echo "WORKTREE_FAILED"; exit 1; }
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

echo "OUT=$OUT"
exit $rc
