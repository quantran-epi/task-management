# Round 4 verification runbook

Commit under review: **TBD** (coordinator will send hash).
Scripts here are review-only, never committed to the app.

## Files

- `r4-probe.mjs` — real Chrome geometry probe. Serves a built `dist` at base
  `/task-management/`, opens the drawer (Alt+3), injects/keeps the committed tag markup in the
  **real** header row, then reports `title × tag-row` intersection **area** (not scrollWidth),
  per-tag overlap, clipping, header/row overflow, header line count.
- `r4-liveregion.probe.test.tsx` — jsdom census of `role=status`/`alert`/`log` per turn state +
  `+N` tag `title`/`aria-label`. Copy into the exported snapshot's `tests/ai/`.

## Steps

```bash
R4=<commit-hash>
cd /Users/tranducquan/Working/Personal/task-management
rm -rf /tmp/q5y-r4-src /tmp/q5y-r4-dist
mkdir -p /tmp/q5y-r4-src
git archive "$R4" | tar -x -C /tmp/q5y-r4-src
ln -s /Users/tranducquan/Working/Personal/task-management/node_modules /tmp/q5y-r4-src/node_modules
# vite.fs.allow workaround (symlinked node_modules lives outside the snapshot)
cd /tmp/q5y-r4-src && npx vite build --outDir /tmp/q5y-r4-dist

cd /Users/tranducquan/Working/Personal/task-management
node .workspace/uiux-reviewer/r4-probe.mjs \
  --dist /tmp/q5y-r4-dist \
  --out .planning/quick/261130-q5y-fix-to-n-b-finding-m-phase-2-task-1-unif/vat

cp .workspace/uiux-reviewer/r4-liveregion.probe.test.tsx /tmp/q5y-r4-src/tests/ai/
cd /tmp/q5y-r4-src && npx vitest run tests/ai/r4-liveregion.probe.test.tsx 2>&1 | grep -E 'R4STATE|R4TAG'
```

Cleanup (always, pass or fail):

```bash
pkill -f 'q5y-r4-dist' 2>/dev/null
rm -rf /tmp/q5y-r4-src /tmp/q5y-r4-dist
pgrep -fl 'chrome|playwright' | grep -v -e Slack -e 'Google Chrome.app' || true
```

## Expected values (what "ZERO FINDINGS" means)

Geometry — 4 viewports (1280/1024/768/375) × light/dark × 2 states (queue, both) × 3 drawer widths
(`pane` = docked-real, `320` = MIN_AI_CHAT_WIDTH, `380` = DEFAULT_AI_CHAT_WIDTH) = **48 cells**.
The 375 `pane` cell collapses to ~67px because the docked pane is 18% of the viewport; the
`320`/`380` cells are the honest drawer-surface measurements there.

| metric | expected |
|---|---|
| `titleRowOverlapArea` | **0** (hard requirement from R3-M1) |
| every `titleTagOverlapAreas[].overlapWithTitle` | **0** |
| `tagClipped` | `[]` |
| `headerOverflow` | `<= 0` |
| `rowOverflow` | `<= 0` |
| `bodyOverflowX` | `<= 0` |
| `pageErrors` | `[]` |
| `titleTruncated` | allowed at pane 1024/768/375 (narrow docked pane); **must be `false`** at 320/380 |
| `headerLines` | `1` at 1280; wrapping at narrow widths acceptable **only if** all overlaps stay 0 |
| `375 pane` cells | reported for completeness; a 67px pane clipping is a workbench artifact, not an app defect |

Live regions per state (widget surface only):

| state | expected `role=status` | expected text |
|---|---|---|
| idle | 0 | — |
| stream | **1** (`ai-turn-status-live`) | "Đang trả lời…" |
| stream+queue | **1** | "3 lượt đang xếp hàng — Đang trả lời…" |
| approval | **1** | "Đang chờ phê duyệt" |
| approval+queue | **1** | "Đang chờ phê duyệt — tin sẽ gửi sau khi bạn xử lý card — 3 lượt đang xếp hàng" |
| any approval state | `ai-mutation-approval` is `role=alert` (assertive), not status | — |

`ai-staged-loading` must have **no** `role`/`aria-live` (that is the R3-L2 fix). If
`statusTagCount` is 2 in any state, R3-L2 is not fixed.

`+N` tag: `title` **and** `aria-label` both present and equal to `"3 lượt đang xếp hàng"`;
accessible name must be that phrase, not `"+3"`.

## Probe self-validation (run before trusting a Round 4 result)

Both directions were verified on build `a4b0e437` (`git archive`, so no dirty tree):

| check | command | result | stored |
|---|---|---|---|
| positive: probe must SEE R3-M1 | `r4-probe.mjs --dist /tmp/q5y-ctl-dist` | **14/16 pane cells FAIL**, overlaps 656/1190/1458px at 1280/1024/768 queue — matches Round 3 (33/59/86px was a narrower tag row; same defect) | `r4-controls/positive-a4b0e437-pane.json` |
| negative: probe must PASS once fixed | `r4-probe.mjs --dist /tmp/q5y-ctl-dist --fix-css` | **all non-67px cells PASS**, 48 cells | `r4-controls/negative-fixcss-all.json` |
| 375 at real drawer widths | `R4_VP=375 R4_FAKE_ONLY=1 ... --fix-css` | PASS at 320 and 380 | `r4-controls/negative-fixcss-375-fake-widths.json` |
| live regions + `+N` on buggy build | `r4-liveregion.probe.test.tsx` on `a4b0e437` | stream+queue = **2 status** (R3-L2 present), `+N` has **no** title/aria-label (R3-L1 present) | `r4-controls/positive-a4b0e437-liveregions.json` |

Control build:
```bash
git archive a4b0e437 | tar -x -C /tmp/q5y-ctl-src
ln -s "$PWD/node_modules" /tmp/q5y-ctl-src/node_modules
# add server.fs.allow: ['.', "$PWD/node_modules"] to /tmp/q5y-ctl-src/vite.config.ts
cd /tmp/q5y-ctl-src && npx vite build --outDir /tmp/q5y-ctl-dist
```

### Gotchas baked into the probe

- A hand-built `<span class="ant-tag">` has the wrong box (no 0 7px padding, 18px line-height).
  It measured 130×19 instead of 146×20 and **hid a 33px overlap**. The probe clones a real
  `.ant-tag` from the page instead.
- `rect(title) ∩ rect(row)` can be 0 while a tag still sits on the title, because the tag
  overflows its row box. PASS requires **every** `titleTagOverlapAreas[].overlapWithTitle === 0`,
  not only the row intersection.
- Alt+3 needs retries: the first press can land before the app shell is interactive.

## Notes

- Review committed trees only. Never `git stash`/`stash pop`; the working tree holds foreign WIP
  (`src/components/ui/form.tsx`).
- The probe prefers the live committed markup when the runtime already paints the state
  (`mode: "native"`); it synthesizes only the tag row's own text otherwise (`mode: "injected"`),
  reusing antd classes so the measurement is honest.
- No app LLM model may be called. Nothing in these scripts sends a chat turn.
