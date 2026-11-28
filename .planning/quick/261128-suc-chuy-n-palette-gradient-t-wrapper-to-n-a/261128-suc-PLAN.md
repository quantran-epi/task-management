---
phase: 261128-suc
plan: 01
type: execute
wave: 1
depends_on: []
files_modified:
  - src/styles/workbench-tokens.css
  - src/workbench/TitleBar.tsx
  - src/workbench/toolwindows/Stripe.tsx
  - src/components/ui/__tests__/tokens.test.ts
autonomous: false
requirements: []
user_setup: []
must_haves:
  truths:
    - "Gradient theo palette chỉ xuất hiện ở TitleBar (top header) và Stripe (tool window left/right/bottom), đổi ngay khi đổi palette hoặc light/dark, không reload"
    - "Wrapper `.taskmate-workbench-theme` không còn nền gradient; page dài không còn content tràn ngoài vùng nền lạ, overflow lock trên `.workbench-root` giữ nguyên"
    - "Gradient đủ tinh tế (color-mix accent thấp trên nền frame), chữ/icon trên header và stripe vẫn đọc rõ ở 4 palette × 2 mode"
    - "Không inline style gradient rải rác mới: một CSS var/class trong `workbench-tokens.css` là nguồn duy nhất; `var(--accent)` tự cập nhật từ `applyCssVariables`"
    - "Palette `classic` và mọi hex khoá 49-UI-SPEC không đổi; gate source-level cũ trong `tokens.test.ts` được thay bằng gate mới khớp cấu trúc, không nới lỏng"
  artifacts:
    - path: src/styles/workbench-tokens.css
      provides: "`--chrome-gradient` trong `:root` (var(--accent) + var(--bg-frame)); class `.workbench-titlebar` và `.workbench-stripe` tiêu thụ gradient; KHÔNG còn `--app-gradient` hay `background` trên `.taskmate-workbench-theme`"
      exports: ["--chrome-gradient", ".workbench-titlebar", ".workbench-stripe"]
    - path: src/workbench/TitleBar.tsx
      provides: "`<header className=\"workbench-titlebar\">`; bỏ `background: 'transparent'` khỏi `dragStyle`; mọi style còn lại (drag region, buttons, palette dropdown) giữ nguyên"
    - path: src/workbench/toolwindows/Stripe.tsx
      provides: "`<aside className=\"workbench-stripe\">`; bỏ `background: 'transparent'` khỏi inline style của aside; nút active indicator giữ nguyên"
    - path: src/components/ui/__tests__/tokens.test.ts
      provides: "Gate mới: cấm `--app-gradient`/wrapper background, bắt `--chrome-gradient` dùng var(--accent)+var(--bg-frame), bắt 2 class tiêu thụ var, bắt 2 component có class và không inline background; giữ nguyên gate zero-hex"
  key_links:
    - from: "src/styles/workbench-tokens.css :root --chrome-gradient"
      to: ".workbench-titlebar / .workbench-stripe"
      via: "background: var(--chrome-gradient)"
      pattern: "var\\(--chrome-gradient\\)"
    - from: "applyCssVariables (src/styles/tokens.ts)"
      to: "--accent trong --chrome-gradient"
      via: "inline custom property trên wrapper + document.documentElement, cập nhật theo [mode, palette]"
      pattern: "color-mix\\(in srgb, var\\(--accent\\)"
    - from: "src/workbench/TitleBar.tsx header / Stripe.tsx aside"
      to: "class CSS mới"
      via: "className (không inline background)"
      pattern: "workbench-titlebar|workbench-stripe"
---

<objective>
Chuyển palette gradient từ nền toàn app sang đúng 2 bề mặt chrome: TitleBar và Stripe tool windows. Commit 82a91e98 có ý định "outer layout" = header + stripes, nhưng agent cũ đặt `--app-gradient` vào `:root` rồi `background: var(--app-gradient)` trên wrapper `.taskmate-workbench-theme`, gây nền lạ/content tràn ngoài vùng nền trên page dài.

Purpose: Giữ hiệu ứng thị giác theo palette đúng chỗ, tận dụng cơ chế `var()` đã có (`applyCssVariables` ghi `--accent` trên wrapper và document root) nên đổi palette/light-dark vẫn realtime, không reload, không state/CSS duplication. Đồng thời xoá nguyên nhân gây overflow lạ mà không đụng overflow lock của `.workbench-root`.

Output: 1 CSS var + 2 class trong `workbench-tokens.css`, 2 component gắn class và bỏ inline background, 1 file test cập nhật gate; Chrome verify 4 palette × 2 mode.

**Ruled out (tuyệt đối không đụng):** bridge scripts, file worker uiaudit-v2 đang sửa (popover filter task list), `src/styles/tokens.ts`, `themeBroadcast.ts`, `useThemeMode.ts`, `AntdThemeAdapter.tsx`, `WorkbenchLayout.tsx`, `tokens.contract.ts`, `antdTheme.ts`, Settings/schema/DB, `.planning/STATE.md`, package.json/dependency, branch/worktree mới, fetch/push, full vitest suite. Chỉ làm trên `pre-v1.6-baseline`.
</objective>

<execution_context>
@$HOME/.claude/gsd-core/workflows/execute-plan.md
@$HOME/.claude/gsd-core/templates/summary.md
</execution_context>

<context>
@/Users/tranducquan/Working/Personal/task-management/CLAUDE.md
@/Users/tranducquan/Working/Personal/task-management/.planning/STATE.md
@/Users/tranducquan/Working/Personal/task-management/src/styles/workbench-tokens.css (đoạn 9-19 và 81-115 — đọc 1 lần, không re-read)
@/Users/tranducquan/Working/Personal/task-management/src/workbench/TitleBar.tsx (`dragStyle` quanh dòng 57-82)
@/Users/tranducquan/Working/Personal/task-management/src/workbench/toolwindows/Stripe.tsx (`aside` quanh dòng 97-116)
@/Users/tranducquan/Working/Personal/task-management/src/components/ui/__tests__/tokens.test.ts (gate dòng 71-85)
@/Users/tranducquan/Working/Personal/task-management/src/styles/tokens.ts (`applyCssVariables` — chỉ đọc để hiểu, KHÔNG sửa)
@/Users/tranducquan/Working/Personal/task-management/src/workbench/WorkbenchLayout.tsx (chỉ đọc để xác nhận Stripe nằm trong wrapper — KHÔNG sửa)
</context>

<tasks>

<task type="auto" tdd="true">
  <name>Task 1: Gate test trước, rồi chuyển gradient sang TitleBar + Stripe</name>
  <files>src/components/ui/__tests__/tokens.test.ts, src/styles/workbench-tokens.css, src/workbench/TitleBar.tsx, src/workbench/toolwindows/Stripe.tsx</files>
  <behavior>
    - Test cũ `detects palette drift...` phải đổi gate: KHÔNG còn khớp `--app-gradient`; thay bằng cấm `--app-gradient` và cấm `background` trong block `.taskmate-workbench-theme`
    - Gate mới bắt `--chrome-gradient` trong `:root` có cả `var(--accent)` và `var(--bg-frame)`; bắt `.workbench-titlebar` và `.workbench-stripe` đều dùng `var(--chrome-gradient)`
    - Gate source-level bắt `TitleBar.tsx` có `className="workbench-titlebar"` trên `<header>` và `dragStyle` KHÔNG có `background:`; `Stripe.tsx` có `className="workbench-stripe"` trên `<aside>` và inline style của aside KHÔNG có `background:`
    - Gate hex cũ (adapter zero-hex, CSS zero duplicate palette hex) giữ nguyên, vẫn xanh; không thêm hex mới vào CSS
  </behavior>
  <action>
    Viết/sửa test TRƯỚC (RED), rồi sửa CSS + 2 component (GREEN). Đọc mỗi file 1 lần theo `<context>`, không re-read đoạn đã đọc.

    Trong `src/components/ui/__tests__/tokens.test.ts`: giữ nguyên mọi test khác, chỉ thay 2 dòng gate cũ ở cuối test `detects palette drift in the adapter and duplicate palette literals in CSS` (dòng ~82-85, từng khớp `--app-gradient` có `var(--accent)`/`var(--bg-frame)`). Gate mới, vẫn tính trên biến `code` đã loại comment:
    - `expect(code).not.toMatch(/--app-gradient\s*:/)` và `expect(code).not.toMatch(/\.taskmate-workbench-theme\s*\{[^}]*background\s*:/)` — chặn tái phát nền toàn app.
    - `expect(code).toMatch(/--chrome-gradient:[^;]*var\(--accent\)/)` và `expect(code).toMatch(/--chrome-gradient:[^;]*var\(--bg-frame\)/)` — gradient vẫn suy từ accent/không hardcode hex.
    - Với mỗi selector `.workbench-titlebar`, `.workbench-stripe`: `expect(code).toMatch(new RegExp('\\.' + name + '[^{}]*\\{[^}]*var\\(--chrome-gradient\\)'))`.
    - Đọc `src/workbench/TitleBar.tsx` và `src/workbench/toolwindows/Stripe.tsx` bằng `read()` có sẵn; assert mỗi file chứa `className="workbench-titlebar"` / `className="workbench-stripe"`; tách riêng block `dragStyle` (TitleBar) và inline style của `<aside>` (Stripe) rồi assert KHÔNG có `background:` trong từng block đó. Không dùng snapshot; không test implementation chi tiết ngoài class/background.

    Trong `src/styles/workbench-tokens.css` (sửa đúng đoạn 9-19, phần còn lại byte-identical):
    - Xoá hoàn toàn định nghĩa `--app-gradient` trong `:root` và xoá rule `.taskmate-workbench-theme { background: var(--app-gradient); }`. Giữ 2 alias `--handle-line-color` / `--handle-line-color-hover` nguyên vẹn.
    - Thêm vào `:root`: `--chrome-gradient: linear-gradient(135deg, color-mix(in srgb, var(--accent) 7%, transparent), transparent 60%), var(--bg-frame);`. Lý do: 7% accent đủ nhận diện palette nhưng không làm mất readability; lớp nền `var(--bg-frame)` là màu và nét, không trong suốt; `var(--accent)` được `applyCssVariables` ghi trên wrapper + document root nên tự đổi theo `[mode, palette]`. KHÔNG thêm fallback hex (gate zero-hex), KHÔNG inline gradient trong TSX.
    - Thêm 2 rule ngay sau đoạn `:root` (trước `.workbench-resize-handle`): `.workbench-titlebar, .workbench-stripe { background: var(--chrome-gradient); }`. Không đổi `.workbench-root` overflow, không đổi `.workbench-islands-frame` gradient cũ (đó là frame island, khác phạm vi), không thêm `overflow` mới.

    Trong `src/workbench/TitleBar.tsx`: thêm `className="workbench-titlebar"` vào `<header data-tauri-drag-region ...>`; xoá dòng `background: 'transparent',` khỏi `dragStyle`. Mọi thuộc tính khác của dragStyle (height/minHeight, borderBottom, flex, zIndex, WebkitAppRegion) giữ nguyên. Không đụng buttons, dropdown palette, modal Tauri hay Badge Telegram.

    Trong `src/workbench/toolwindows/Stripe.tsx`: thêm `className="workbench-stripe"` vào `<aside aria-label=...>`; xoá dòng `background: 'transparent',` khỏi inline style của aside. Giữ nguyên renderButton, active indicator `var(--accent)`, bottomItems.
  </verify>
    <automated>npx vitest run src/components/ui/__tests__/tokens.test.ts src/components/ui/__tests__/uiTokens.test.ts src/workbench/search/find/__tests__/visualTokens.test.tsx --bail=1</automated>
  </verify>
  <done>3 file test scoped xanh, kể cả gate zero-hex cũ và gate mới. `--app-gradient` và wrapper background biến mất; `--chrome-gradient` + 2 class là nguồn duy nhất; header/aside không còn inline background; `git diff -- <4 file>` chỉ 4 file task này. Không dependency/schema/bridge file.</done>
</task>

<task type="checkpoint:human-verify" gate="blocking">
  <name>Task 2: Self-review diff + Chrome thật — gradient đúng chỗ, page dài sạch</name>
  <what-built>Gradient palette đã chuyển từ wrapper toàn app sang TitleBar và Stripe qua 1 CSS var/class; đổi palette/light-dark realtime nhờ var(--accent); scoped vitest, tsc, eslint đã chạy ở bước 1.</what-built>
  <how-to-verify>
    1. Chạy lần lượt: `npx vitest run src/components/ui/__tests__/tokens.test.ts src/components/ui/__tests__/uiTokens.test.ts src/workbench/search/find/__tests__/visualTokens.test.tsx --bail=1`; `npx tsc --noEmit`; `npx eslint src/styles/workbench-tokens.css src/workbench/TitleBar.tsx src/workbench/toolwindows/Stripe.tsx src/components/ui/__tests__/tokens.test.ts` (nếu ESLint bỏ qua .css thì chỉ chạy 3 file TS). Chỉ xử lý lỗi sinh từ diff này; lỗi session song khác không đụng.
    2. `git diff -- src/styles/workbench-tokens.css src/workbench/TitleBar.tsx src/workbench/toolwindows/Stripe.tsx src/components/ui/__tests__/tokens.test.ts` — đọc từng hunk: xác nhận không còn `--app-gradient`, không còn `background` trên `.taskmate-workbench-theme`, không inline background mới, `.workbench-root` overflow nguyên vẹn, mọi hex/metric/status cũ không đổi.
    3. `npm run dev`, mở app trong Chrome thật. Với TitleBar, click nút "Đổi bảng màu giao diện", lần lượt 4 palette (Mặc định / Biển / Rừng / Tím) × toggle sáng/tối: gradient trên header đổi sắc thái NGAY không reload, chữ "TaskMate", ô search, các nút vẫn đọc rõ.
    4. Kiểm tra DevTools: `getComputedStyle(document.querySelector('.taskmate-workbench-theme')).backgroundImage` phải là `none`; `getComputedStyle(document.querySelector('.workbench-titlebar')).backgroundImage` và `getComputedStyle(document.querySelector('.workbench-stripe')).backgroundImage` phải chứa `linear-gradient`, đổi khi đổi palette. Mở đủ 3 stripe trái/phải/dưới (nếu bottom stripe đang ẩn thì mở 1 tool window dưới) để chắc class áp dụng cả 3.
    5. Mở 1 page dài (Task list hoặc CR detail có nhiều row), cuộn tới cuối: không còn vùng nền lạ bao quanh content, không có thanh ngang/overflow bất thường; so sánh trước/sau bằng ảnh chụp nếu cần. Chụp ít nhất 1 ảnh light + 1 dark (có thể dùng palette Biển/Tím để thấy rõ gradient).
    6. Đóng hết tab/window Chrome đã mở (hoặc `browser.close()` nếu dùng Playwright harness). `git status`: chỉ 4 file trong files_modified + artifact quick này thay đổi từ task này; không đụng bridge scripts hay file uiaudit-v2 đang sửa.
  </how-to-verify>
  <resume-signal>Gõ "approved" nếu 4 palette × 2 mode gradient đúng ở TitleBar/Stripe, wrapper sạch, page dài không overflow lạ, test/tsc/eslint xanh; hoặc nêu cụ thể palette/mode/selector còn sai để sửa tiếp.</resume-signal>
</task>

</tasks>

<threat_model>
## Trust Boundaries

| Boundary | Description |
|----------|-------------|
| CSS `:root` + inline `custom property` từ `applyCssVariables` → gradient | Giá trị palette chỉ đến từ token object đã suy ra nội bộ, không từ storage/IPC thô |
| Component JSX `className` → CSS selector | Class tĩnh, không lấy từ input người dùng |

## STRIDE Threat Register

| Threat ID | Category | Component | Disposition | Mitigation Plan |
|-----------|----------|-----------|-------------|-----------------|
| T-suc-01 | Tampering | `tokens.test.ts` gate source-level | mitigate | Gate cấm `--app-gradient`/wrapper background và cấm inline background trong header/aside; mọi thay đổi tái phát nền toàn app làm test đỏ |
| T-suc-02 | Elevation of privilege / DoS | `--chrome-gradient` dùng `var(--accent)` | mitigate | Chỉ đọc custom property do `applyCssVariables` ghi từ enum palette; không `setProperty` với string lạ, không inline style do người dùng điều khiển |
| T-suc-03 | Information disclosure | Ảnh chụp Chrome UAT | accept | Ảnh chỉ giao diện local, lưu trong artifact quick của task; không chứa secret/token |
| T-suc-SC | Tampering | package installs | accept | Không cài package nào; không có artifact `[ASSUMED]`/`[SUS]`/`[SLOP]` cần checkpoint |

</threat_model>

<verification>
Chạy scoped, TUYỆT ĐỐI không chạy full vitest suite (>1 tiếng):

1. `npx vitest run src/components/ui/__tests__/tokens.test.ts src/components/ui/__tests__/uiTokens.test.ts src/workbench/search/find/__tests__/visualTokens.test.tsx --bail=1`
2. `npx tsc --noEmit` — chỉ xử lý lỗi sinh từ diff này
3. `npx eslint` trên 3 file TS đã sửa (CSS do Vite xử lý)
4. `git diff -- src/styles/workbench-tokens.css src/workbench/TitleBar.tsx src/workbench/toolwindows/Stripe.tsx src/components/ui/__tests__/tokens.test.ts` — self-review từng hunk
5. Chrome thật theo Task 2; chụp light/dark, đóng browser process sau khi verify
6. Commit chỉ 4 file + artifact `.planning/quick/261128-suc-chuy-n-palette-gradient-t-wrapper-to-n-a/`; không fetch/push, không branch/worktree mới
</verification>

<success_criteria>
- `--app-gradient` và `background: var(--app-gradient)` trên `.taskmate-workbench-theme` biến mất hoàn toàn; page dài không còn nền lạ/overflow
- Gradient palette xuất hiện tại TitleBar + 3 Stripe (left/right/bottom) qua 1 `--chrome-gradient` và 2 class trong `workbench-tokens.css`, đổi realtime theo 4 palette × 2 mode
- Readability giữ nguyên (accent color-mix 7%, nền frame opaque); mọi hex/metric/status khoá 49-UI-SPEC không đổi
- Gate `tokens.test.ts` mới xanh, gate cũ zero-hex vẫn xanh; scoped vitest/tsc/eslint xanh; Chrome light/dark verify xong và browser đã đóng
- Zero file ngoài phạm vi, zero dependency, zero bridge script, không đụng file uiaudit-v2 đang sửa
</success_criteria>

<output>
Tạo `.planning/quick/261128-suc-chuy-n-palette-gradient-t-wrapper-to-n-a/261128-suc-SUMMARY.md` khi thực hiện xong.
</output>
