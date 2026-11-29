---
plan: 261129-p8z
phase: quick
completed: 2026-11-29
type: execute
---

# Quick 261129-p8z: finalize V15 sketch doc traceability

Verified already-applied docs-only edits for sketch 022 V15 traceability; no content rewrite needed.

## What happened

- README V15 confirmed with all four trace points:
  1. `DESK_SLOTS.length = ROSTER_CAP = 10` is deliberate after room shrink `16×12` + AABB clearing; `setRosterSize(12|20)` → 10 + `capped:true`, minimap `MAP · 10 STAFF`, not a regression. Design sign-off stays 20 staff / 12 concurrent, implementation uses real roster.
  2. KPI board is decor only (4 bars + 3 ticks); no number/label reading at close-up; pendant/bubble overlap is a known decor tradeoff.
  3. V8 20-agent cap / desk row `x = -2.25/0.25/2.75` / 72px compact badge / V9 19-slot zone map all labeled historical with V12/V14/V15 pointers.
  4. `office-flow-design.html` + `office-flow-design-final.png` = signed-off Hybrid C, separate from the 3D game.
- MANIFEST row 022 carries `cap 10 có chủ đích` + `KPI text readability không phải acceptance`, keeps old winner C2 text.
- Five grep checks all returned >= 1. No edits made; verified content preserved.

## Scope

Docs-only. No HTML/CSS/JS/src changes, no probe, no browser, no vitest/tsc/eslint/build, no push. Unrelated dirty `src/` files from other work left unstaged.

## Commits

See final commit hash in completion message.
