---
phase: quick
plan: 261128-tfv
type: execute
wave: 1
depends_on: []
files_modified:
  - src/styles/workbench-tokens.css
  - src/components/ui/__tests__/tokens.test.ts
  - .planning/quick/261128-tfv-ch-wrapper-ngo-i-c-ng-v-gradient-wrapper/uat-gradient-count-261128-tfv.cjs
autonomous: true
requirements: []
user_setup: []
must_haves:
  truths:
    - "Chỉ wrapper `.taskmate-workbench-theme` ngoài cùng có computed backgroundImage chứa gradient; mọi wrapper lồng có computed backgroundImage = none."
    - "Gradient vẫn là một dải liền mạch trên nền tổng app, dẫn từ `--accent` + `--bg-frame`, đổi realtime 4 palette × light/dark không reload."
    - "Wrapper lồng vẫn nhận inline CSS vars từ `applyCssVariables` như cũ; chỉ background bị triệt tiêu, không sửa logic theme/adapter."
  artifacts:
    - path: src/styles/workbench-tokens.css
      provides: "Rule descendant triệt tiêu gradient trên mọi wrapper theme lồng nhau"
      contains: ".taskmate-workbench-theme .taskmate-workbench-theme"
    - path: src/components/ui/__tests__/tokens.test.ts
      provides: "Gate source-level bắt rule nested transparent, giữ nguyên mọi gate zero-hex/parity cũ"
      contains: "background:\\s*transparent"
    - path: .planning/quick/261128-tfv-ch-wrapper-ngo-i-c-ng-v-gradient-wrapper/uat-gradient-count-261128-tfv.cjs
      provides: "Harness Chrome thật đếm wrapper có computed gradient === 1 ở 8 tổ hợp palette/mode + screenshot light/dark"
      contains: "gradientCount"
  key_links:
    - from: ".taskmate-workbench-theme (ngoài)"
      to: ".taskmate-workbench-theme (lồng)"
      via: "CSS descendant selector đặt sau rule gốc"
      pattern: "\\.taskmate-workbench-theme\\s+\\.taskmate-workbench-theme\\s*\\{[^}]*background:\\s*transparent"
    - from: "tokens.test.ts gate"
      to: "workbench-tokens.css nested rule"
      via: "đọc file CSS rồi regex khối rule"
      pattern: "nestedBlock"
    - from: "uat-gradient-count-261128-tfv.cjs"
      to: "DOM `.taskmate-workbench-theme`"
      via: "getComputedStyle(el).backgroundImage.includes('gradient')"
      pattern: "gradientCount"
---

# 261128-tfv: Chỉ wrapper ngoài cùng vẽ gradient, wrapper lồng transparent

## Vấn đề

Commit `f0d27207` đưa `--app-gradient` về `.taskmate-workbench-theme`, nhưng sếp vẫn thấy nền lạ. Orchestrator mở Chrome thật xác nhận root cause: có 3 phần tử `.taskmate-workbench-theme` lồng nhau — `AppIntelliJ.tsx:153` (app wrapper), `WorkbenchLayout.tsx:326` (layout wrapper), `EditorArea.tsx:971` (tab wrapper). Cả ba cùng khớp rule `.taskmate-workbench-theme { background: var(--app-gradient) }` ở `src/styles/workbench-tokens.css:17-23` → gradient chồng 3 lần → vùng nền lạ. Không phải HMR hay code cũ.

**Ràng buộc cứng:**
- Fix tại owner CSS: rule descendant `.taskmate-workbench-theme .taskmate-workbench-theme { background: transparent; }` áp cho mọi wrapper lồng. Không inline style rải rác, không thêm state/marker component.
- Giữ nguyên wrapper gốc: `background: var(--app-gradient)`, `background-attachment: local`, `background-size: 100% 100%`, `min-height: 100%`; gradient vẫn lấy `var(--accent)`/`var(--bg-frame)`.
- Không đụng: `AntdThemeAdapter.tsx` logic `applyCssVariables`, `WorkbenchLayout.tsx`, `EditorArea.tsx`, `src/styles/tokens.ts`, themeBroadcast, useThemeMode, bridge scripts, worker uiaudit-v2, `package.json`, `.planning/STATE.md`, branch/worktree, full vitest suite.
- Làm trên `pre-v1.6-baseline`. Orchestrator Chrome verify rồi commit.

## Context

@/Users/tranducquan/Working/Personal/task-management/CLAUDE.md
@.planning/STATE.md
@src/styles/workbench-tokens.css
@src/workbench/AntdThemeAdapter.tsx
@src/components/ui/__tests__/tokens.test.ts
@.planning/quick/261128-t09-a-gradient-palette-v-background-t-ng-app/uat-long-page-261128-t09.cjs

- `AntdThemeAdapter` (`src/workbench/AntdThemeAdapter.tsx:20-33`) là component duy nhất tạo wrapper `.taskmate-workbench-theme`; component này được mount 3 lần theo cây `AppIntelliJ` → `WorkbenchLayout` → `EditorArea`. Không có class phân biệt outer/nested, nên selector descendant là cơ chế duy nhất không cần sửa component.
- `applyCssVariables(mode, wrapperRef.current, palette)` chạy trên từng wrapper; CSS vars được ghi inline ở cả 3 wrapper và `document.documentElement`. `--app-gradient` khai báo trên `:root` nên vẫn đổi realtime theo palette/mode dù wrapper lồng transparent.
- `background: transparent` (shorthand) đặt lại cả `background-image`, `background-color`, `background-attachment`, `background-size` về mặc định trên wrapper lồng → computed `backgroundImage = 'none'`. Specificity `(0,2,0)` của selector descendant thắng rule gốc `(0,1,0)` bất kể thứ tự, nhưng vẫn đặt rule mới SAU rule gốc để dễ đọc.
- Gate hiện tại trong `tokens.test.ts:89-93` chỉ lấy khối rule đầu tiên `/\.taskmate-workbench-theme\s*\{[^}]*\}/` và soát rule gốc — vẫn đúng, chỉ cần bổ sung assertion cho khối nested.

<execution_context>
@$HOME/.claude/gsd-core/workflows/execute-plan.md
@$HOME/.claude/gsd-core/templates/summary.md
</execution_context>

<tasks>

<task type="auto" tdd="true">
  <name>Task 1: Triệt tiêu gradient trên wrapper theme lồng + gate source-level</name>
  <files>src/styles/workbench-tokens.css, src/components/ui/__tests__/tokens.test.ts</files>
  <behavior>
    - Rule gốc `.taskmate-workbench-theme` giữ nguyên `background: var(--app-gradient)`, `background-attachment: local`, `background-size: 100% 100%`, không dùng `fixed`.
    - Rule mới `.taskmate-workbench-theme .taskmate-workbench-theme { background: transparent; }` khớp mọi wrapper lồng (không chỉ descendant trực tiếp), computed `backgroundImage` của wrapper lồng = `none`.
    - Gate source-level bắt rule nested tồn tại và không chứa `var(--app-gradient)`; mọi assertion zero-hex, palette parity, contrast, frame-titlebar-stripe cũ giữ nguyên, không nới lỏng.
  </behavior>
  <action>
    VIẾT GATE TRƯỚC: trong `src/components/ui/__tests__/tokens.test.ts`, test `detects palette drift in the adapter and duplicate palette literals in CSS` (~dòng 71-109), ngay sau các assertion `wrapperBlock`, thêm biến `const nestedBlock = code.match(/\.taskmate-workbench-theme\s+\.taskmate-workbench-theme\s*\{[^}]*\}/)?.[0] ?? '';` rồi `expect(nestedBlock).toMatch(/background:\s*transparent/)` và `expect(nestedBlock).not.toMatch(/var\(--app-gradient\)/)`. Giữ nguyên tuyệt đối phần còn lại của test (zero-hex adapter, loop 6 hex palette, `frameBlock`, `--chrome-gradient`, `.workbench-titlebar`, `.workbench-stripe`, `dragStyle`, `asideStyle`). Chạy scoped test để thấy FAIL trước khi sửa CSS.

    SAU ĐÓ SỬA CSS: trong `src/styles/workbench-tokens.css`, ngay SAU khối `.taskmate-workbench-theme { ... }` (dòng 17-23), thêm comment ngắn giải thích 3 wrapper lồng chồng gradient và rule một dòng `.taskmate-workbench-theme .taskmate-workbench-theme { background: transparent; }`. Không sửa nội dung khối gốc, không thêm class/modifier trên `AntdThemeAdapter.tsx`, không đụng `:root`, `.workbench-islands-frame`, `.workbench-root`, `.workbench-island-card*`. Lý do chọn CSS descendant thay vì modifier: component wrapper được mount ở 3 nơi khác nhau, không có prop phân biệt outer/nested; selector descendant nhận diện đúng vị trí trong DOM mà không thêm state hay prop.

    Chạy lại scoped test để xanh (RED → GREEN). Không commit riêng từng bước — orchestrator commit một changeset sau UAT.
  </action>
  <verify>
    <automated>npx vitest run src/components/ui/__tests__/tokens.test.ts --bail=1 && grep -Fq '.taskmate-workbench-theme .taskmate-workbench-theme { background: transparent; }' src/styles/workbench-tokens.css</automated>
  </verify>
  <done>Gate nested-transparent xanh; rule gốc giữ nguyên; wrapper lồng không còn vẽ gradient; zero-hex/palette parity không bị nới lỏng.</done>
</task>

<task type="auto">
  <name>Task 2: Harness Chrome đếm computed gradient === 1 và screenshot 4 palette × 2 mode</name>
  <files>.planning/quick/261128-tfv-ch-wrapper-ngo-i-c-ng-v-gradient-wrapper/uat-gradient-count-261128-tfv.cjs</files>
  <action>
    Tạo harness mới `uat-gradient-count-261128-tfv.cjs` trong thư mục plan này (KHÔNG sửa harness t09). Dùng mẫu khởi tạo của `.planning/quick/261128-t09-a-gradient-palette-v-background-t-ng-app/uat-long-page-261128-t09.cjs`: `require` Playwright từ đường dẫn tuyệt đối `node_modules` của repo, `chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true })`, page viewport 1440×900, `goto('http://localhost:5173/', { waitUntil: 'networkidle' })`, `waitForSelector('.taskmate-workbench-theme')`, thu `pageerror` vào mảng `errors`.

    Giữ nguyên cơ chế đổi palette/mode của t09 (nút `Chuyển đổi giao diện sáng/tối`, `Đổi bảng màu giao diện`, 4 menuitem `Mặc định`/`Biển`/`Rừng`/`Tím`, delay 120ms). Thay phần `read()` bằng:
    - `const wrappers = [...document.querySelectorAll('.taskmate-workbench-theme')]`
    - `const gradientCount = wrappers.filter((el) => getComputedStyle(el).backgroundImage.includes('gradient')).length`
    - trả về `{ wantMode, wantPalette, wrapperCount: wrappers.length, gradientCount, outerGradient: getComputedStyle(wrappers[0]).backgroundImage.includes('gradient'), accent: getComputedStyle(wrappers[0]).getPropertyValue('--accent').trim(), perWrapper: wrappers.map(el => ({ backgroundImage: getComputedStyle(el).backgroundImage, backgroundColor: getComputedStyle(el).backgroundColor })) }`.

    Assert trong từng tổ hợp: `gradientCount === 1`, `outerGradient === true`, `wrapperCount >= 2` (chứng minh case lồng thực sự được exercise, không phải chỉ có 1 wrapper), và `accent` khác rỗng. Chụp `tfv-light.png` / `tfv-dark.png` ngay sau vòng 4 palette của mỗi mode. `console.log(JSON.stringify({ results, errors }, null, 2))`; nếu `errors.length > 0` thì `process.exit(1)`. Script chỉ đọc app, không sửa source. Giữ `node --check` và scoped vitest là bước tự động; orchestrator chạy Chrome thật và đối chiếu JSON + 2 screenshot.
  </action>
  <verify>
    <automated>npx vitest run src/components/ui/__tests__/tokens.test.ts --bail=1 && node --check .planning/quick/261128-tfv-ch-wrapper-ngo-i-c-ng-v-gradient-wrapper/uat-gradient-count-261128-tfv.cjs</automated>
    <human-check>
      Chạy `npm run dev -- --port 5173`, rồi `node .planning/quick/261128-tfv-ch-wrapper-ngo-i-c-ng-v-gradient-wrapper/uat-gradient-count-261128-tfv.cjs` trên Chrome thật. Đọc JSON output: đúng 8 tổ hợp (4 palette × light/dark), mỗi tổ hợp `gradientCount === 1`, `outerGradient === true`, `wrapperCount >= 2`, `errors` rỗng. Mở tab có nội dung dài, cuộn và đổi palette/light-dark khi đang cuộn: vẫn chỉ một dải gradient nền, không có vùng nền lạ do chồng 3 wrapper. Đối chiếu `tfv-light.png` / `tfv-dark.png` trong thư mục plan.
    </human-check>
  </verify>
  <done>Harness chạy xanh 8/8 tổ hợp trên Chrome thật với computed gradient count === 1, có 2 screenshot light/dark, errors rỗng; orchestrator commit toàn bộ changeset.</done>
</task>

</tasks>

<threat_model>
## Trust Boundaries

| Boundary | Description |
|----------|-------------|
| CSS rule → computed style | Selector descendant nhầm có thể triệt tiêu cả gradient gốc hoặc sót wrapper lồng, tạo lại nền chồng. |
| CSS custom properties → palette | `--accent` runtime-injected; tuyệt đối không hardcode hex mới hay đổi `applyCssVariables`. |

## STRIDE Threat Register

| Threat ID | Category | Component | Disposition | Mitigation Plan |
|-----------|----------|-----------|-------------|-----------------|
| T-tfv-01 | Tampering | `workbench-tokens.css` gradient rules | mitigate | Rule gốc giữ nguyên `var(--app-gradient)`; nested rule chỉ `background: transparent`; gate source-level bắt cả hai khối, cấm gradient trong nested. |
| T-tfv-02 | Spoofing | Chrome UAT computed count | mitigate | Harness đếm `getComputedStyle().backgroundImage` trên MỌI `.taskmate-workbench-theme`, bắt count === 1 + `wrapperCount >= 2` ở 8 tổ hợp; không tin style attribute hay class name. |
| T-tfv-SC | Tampering | package installs | accept | Không cài package nào; dùng Playwright có sẵn, không có artifact `[ASSUMED]`/`[SUS]`/`[SLOP]` cần checkpoint. |
</threat_model>

<verification>
Không chạy full vitest suite (quy tắc dự án: >1 giờ). Chạy scoped:

1. `npx vitest run src/components/ui/__tests__/tokens.test.ts --bail=1` — xanh, không bớt assertion cũ.
2. `node --check` cho harness; `npm run dev -- --port 5173` rồi chạy harness — 8 tổ hợp `gradientCount === 1`, `wrapperCount >= 2`, `errors` rỗng, có `tfv-light.png`/`tfv-dark.png`.
3. Chrome thật: đổi 4 palette × 2 mode, cuộn tab dài — chỉ một dải gradient, không vùng nền lạ.
4. `git diff --stat` chỉ 3 file trong `files_modified`; `AntdThemeAdapter.tsx`, `WorkbenchLayout.tsx`, `EditorArea.tsx`, `src/styles/tokens.ts`, bridge/worker scripts, `package.json`, `.planning/STATE.md` không đổi. Orchestrator commit sau khi UAT xanh.
</verification>

<success_criteria>
- Computed gradient count === 1 trên mọi palette/mode; wrapper lồng có computed `backgroundImage = none`.
- Gradient vẫn palette-driven, liền mạch, realtime 4×2 không reload; không hardcode hex, không inline background rải rác, không đổi logic adapter.
- Scoped vitest + `node --check` + Chrome thật 4×2 + screenshot light/dark xanh; orchestrator commit một changeset.
</success_criteria>

<output>
Tạo `.planning/quick/261128-tfv-ch-wrapper-ngo-i-c-ng-v-gradient-wrapper/261128-tfv-SUMMARY.md` khi thực hiện xong.
</output>
