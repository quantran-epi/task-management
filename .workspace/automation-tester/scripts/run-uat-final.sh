#!/usr/bin/env bash
# UAT 8/8 trên một rev sạch: worktree + vite dev 5173 + t0..t8 (guard model trong từng script).
# Dùng:  ANTHROPIC_AUTH_TOKEN=... ./run-uat-final.sh <rev> [outdir]
set -uo pipefail
REV="${1:?usage: run-uat-final.sh <rev> [outdir]}"
REPO=/Users/tranducquan/Working/Personal/task-management
WT=/tmp/q5y-uat-wt
OUT="${2:-/tmp/q5y-uat-$(date +%H%M%S)}"
UDIR="$REPO/.planning/quick/261130-q5y-fix-to-n-b-finding-m-phase-2-task-1-unif/uat"
mkdir -p "$OUT"

cleanup() {
  [ -n "${DEV_PID:-}" ] && kill "$DEV_PID" 2>/dev/null
  lsof -ti tcp:5173 2>/dev/null | xargs kill -9 2>/dev/null
  git -C "$REPO" worktree remove "$WT" --force 2>/dev/null
}
trap cleanup EXIT

git -C "$REPO" worktree remove "$WT" --force 2>/dev/null
git -C "$REPO" worktree add "$WT" "$REV" --detach >"$OUT/worktree.log" 2>&1 || { echo WORKTREE_FAILED; exit 1; }
ln -sfn "$REPO/node_modules" "$WT/node_modules"

cd "$WT" || exit 1
npx vite --port 5173 --strictPort >"$OUT/dev.log" 2>&1 &
DEV_PID=$!
code=""
for _ in $(seq 1 60); do
  code=$(curl -s -o /dev/null -w '%{http_code}' http://localhost:5173/task-management/ || true)
  [ "$code" = "200" ] && break
  sleep 1
done
[ "$code" = "200" ] || { echo "DEV_SERVER_FAILED code=$code"; tail -20 "$OUT/dev.log"; exit 1; }
echo "dev server ready (rev $REV)"

export Q5Y_MODEL=cc-high Q5Y_EXPECT_MODEL=deepseek-v4.1-flash
rc=0
for t in t0-smoke t1-approval-queue t1b-chip-probe t2-stop t4-game t5-tab-switch t6-typed-approval t8-cross-surface; do
  ( cd "$REPO" && node "$UDIR/$t.mjs" ) >"$OUT/$t.txt" 2>&1
  s=$?
  echo "$t exit=$s"
  [ $s -ne 0 ] && { rc=1; tail -25 "$OUT/$t.txt"; }
done

echo "OUT=$OUT"
exit $rc
