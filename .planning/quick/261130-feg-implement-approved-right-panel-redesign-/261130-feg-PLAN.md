---
phase: quick
plan: 261130-feg
type: execute
wave: 1
depends_on: []
files_modified:
  - src/components/ai/AIOfficeGame.tsx
  - src/components/ai/aiOfficeGame.css
  - src/components/ai/__tests__/aiOfficeGameRightPanel.test.ts
  - src/components/ai/__tests__/aiOfficeGameFlowV3.test.ts
  - src/components/ai/__tests__/aiOfficeGameAssignment.test.ts
  - .planning/quick/261130-feg-implement-approved-right-panel-redesign-/261130-feg-SUMMARY.md
autonomous: true
requirements:
  - RIGHT-PANEL-LIST
  - RIGHT-PANEL-DETAIL
  - RIGHT-PANEL-SECONDARY-SURFACES
  - RIGHT-PANEL-RESPONSIVE-A11Y
user_setup: []
must_haves:
  truths:
    - "Aside luồng chính chỉ có header 'Việc' + chip '{running} chạy · {queued} chờ', MỘT nút primary 'Giao cho Leader' và danh sách row 56px/avatar 32px; không 4 tab ngang, không nút delegate thứ 2, không roster/footnote/ledger/clear transcript trong luồng chính"
    - "Click row mở detail ngay trong aside cùng chiều rộng: ← Danh sách + Đang chạy / Kết quả / Tất cả việc / Lịch sử CEO ↔ agent; tool/progress/artifact ngắn, không text giải thích dài"
    - "Esc hoặc ← Danh sách đóng detail và trả focus đúng row cũ; focus vào heading detail khi mở"
    - "Clear transcript nằm trong menu ⋯/⌘K với xác nhận 2 bước; approval card nằm trong popover chip 'Cần phản hồi' ở stage; giải thích nằm trong popover '?'; tooltip nút Giao chỉ 1 dòng 'chờ rationale + duyệt'"
    - "320px @1280; 768 aside dưới stage max-height 45% list scroll nội bộ; 375 full width, stage min-height 200px; không chữ giải thích đè lên WebGL"
    - "role=list cho danh sách, state tag có text, focus-visible 2px, aria-describedby cho nút disabled; token AntD/CSS dùng cho cả light/dark"
    - "Targeted Vitest + tsc + ESLint xanh cho scope; Chrome 1280/768/375 light/dark đối chiếu 3 ảnh chốt; commit theo GSD, KHÔNG push, KHÔNG chạy full npm test"
  artifacts:
    - path: src/components/ai/AIOfficeGame.tsx
      provides: "Aside list view + in-aside detail view + relocated secondary surfaces"
      contains: "Giao cho Leader"
    - path: src/components/ai/aiOfficeGame.css
      provides: "8pt panel tokens, 320px aside, 768/375 responsive, focus-visible"
      contains: ".ai-office-game__side"
    - path: src/components/ai/__tests__/aiOfficeGameRightPanel.test.ts
      provides: "Regression list/detail/relocation/a11y contract"
      contains: "Cần phản hồi"
---

<objective>
Implement đúng thiết kế đã duyệt trong 3 ảnh chốt của sketch 023 cho aside của `AIOfficeGame`: một danh sách việc gọn + một nút Giao cho Leader, chi tiết mở ngay trong aside, và dời mọi chức năng phụ ra popover/menu/detail. Chỉ đổi UI/JSX/CSS và test associated; KHÔNG đổi data model, coordinator, backup, runtime AI, dependency, hay kiến trúc A+. Không mở rộng sang transcript panel riêng hay backup.
</objective>

<execution_context>
@$HOME/.claude/gsd-core/workflows/execute-plan.md
@$HOME/.claude/gsd-core/templates/summary.md
</execution_context>

<context>
@.planning/PROJECT.md
@.planning/STATE.md
@.planning/sketches/023-ceo-transcript-panel/webgl-rightpanel.html
@.planning/sketches/023-ceo-transcript-panel/webgl-rightpanel-list-1280-light.png
@.planning/sketches/023-ceo-transcript-panel/webgl-rightpanel-detail-1280-light.png
@.planning/sketches/023-ceo-transcript-panel/webgl-rightpanel-list-375-light.png
@src/components/ai/AIOfficeGame.tsx
@src/components/ai/aiOfficeGame.css
@src/components/ai/__tests__/aiOfficeGameFlowV3.test.ts
@src/components/ai/__tests__/aiOfficeGameAssignment.test.ts
</context>

<tasks>

<task type="auto">
  <name>Task 1: Aside list view + detail view trong cùng aside</name>
  <files>src/components/ai/AIOfficeGame.tsx</files>
  <behavior>
    - Test 1: markup aside có header "Việc" + chip `{displayRunning} chạy · {displayQueued} chờ`, đúng một nút primary "Giao cho Leader" với disabled khi thiếu leader hoặc task
    - Test 2: danh sách dùng `role="list"`, mỗi row 56px gồm avatar 32px, tên agent, task/assignmentId, state tag có text `need input`/`working`/`idle`; state KHÔNG chỉ biểu thị bằng màu
    - Test 3: click row set `detailAgentId`, ẩn list, hiện detail trong cùng `<aside>`; back/Esc trả `detailAgentId` về null và focus lại row; heading detail nhận focus khi mở
  </behavior>
  <action>Trong `src/components/ai/AIOfficeGame.tsx` thay khối `<aside className="ai-office-game__side">` hiện tại (khoảng :2780-3035) bằng shell mới. Header: `<span>Việc</span>` + chip lấy `displayRunning`/`displayQueued` đã tính ở :2498-2500, giữ fallback 'chưa rõ' khi chưa có phiên leader. MỘT nút primary "Giao cho Leader" dùng handler `delegateToLeader` hiện có (:705-727), disabled khi `delegating || !flowContext.leaderId || queuedTasks.length === 0`; bọc bằng Tooltip wrapper của `src/components/ui` (hoặc `<span aria-describedby>` nếu wrapper không có sẵn) để vẫn hiện tooltip khi disabled, nội dung đúng 1 dòng "chờ rationale + duyệt" — bỏ `<small>` giải thích dài và bỏ nút "Ủy quyền nhanh cho Leader" (:2806-2821). Thêm state `detailAgentId: string | null` + ref lưu phần tử row được click. Danh sách là `<ul role="list" aria-label="Việc của CEO">`, mỗi row `<li><button>` với avatar 32px (`agent.initials`, giữ `agent.color`), tên `agent.name`, meta `task · assignmentId` lấy từ `effectiveActive(agent, finished)`/`localRuns`, và tag chữ `need input` khi `agent.active?.needInputMessageId`, `working` khi active, `idle` khi không có việc. Row click lưu ref + set detailAgentId. Detail view render trong CÙNG `<aside>` (không Drawer/Popover/modal riêng): nút "← Danh sách" + `<h2 tabIndex={-1} ref={detailHeadingRef}>`; `useEffect` focus heading khi mở detail; back/Esc (trong handler Escape hiện tại :452-468, ƯU TIÊN trước `chatOpen`/`ceoPaletteOpen`) gọi `closeDetail()` = set null rồi `rowRefs.current[id]?.focus()`. Nội dung detail 4 block theo sketch: "Đang chạy" (tool hiện tại, progress bar, artifact ngắn từ `results`), "Kết quả" (artifact + 1 dòng trạng thái), "Tất cả việc" (queued + draft/targets, xem Task 2), "Lịch sử CEO ↔ agent" (timeline/ledger rút gọn, xem Task 2). Giữ nguyên `data.assignments`/`data.batches` scope theo `flowContext.teamId` (:2473-2483) — KHÔNG đổi nguồn dữ liệu. Xoá `PHASES`/`PHASE_COPY`/`bannerPhase`/4 tab/`phase` state khỏi JSX; giữ `phaseFromKey` trong `src/components/ai/aiOfficeGameModel.ts` nguyên vẹn nhưng đổi cơ chế phím 1/2/3/4 (:2427-2440) thành focus/scroll tới 4 block tương ứng khi đang ở detail (không đổi chữ ký hàm, không thêm phím 5); `runCeoPaletteCommand` (:729-767) bỏ `setPhase('all')`, thay bằng mở detail block "Tất cả việc" cho team hiện tại. Cập nhật hint/onboard `:2558` từ "1/2/3/4 đổi tab" sang "1/2/3/4 trong chi tiết". KHÔNG xoá handler cần thiết cho leader/approval cầnInput — Task 2 dời chúng.
  </action>
  <verify>
    <automated>npx vitest run src/components/ai/__tests__/aiOfficeGameFlowV3.test.ts src/components/ai/__tests__/aiOfficeGameUx.test.ts src/components/ai/__tests__/aiOfficeGameFinish.test.ts --bail=1</automated>
  </verify>
  <done>List + detail nằm trong một aside; đúng một nút Giao; row có state tag chữ; back/Esc trả focus row; 4 tab ngang và delegate thứ 2 biến mất mà vẫn giữ nguồn dữ liệu team scope.</done>
</task>

<task type="auto">
  <name>Task 2: Dời approval, needInput, assignment board, ledger và clear transcript ra vị trí mới</name>
  <files>src/components/ai/AIOfficeGame.tsx</files>
  <behavior>
    - Test 1: khi có `coordinatorApprovals`, stage hiện chip "Cần phản hồi" (role=button) mở popover chứa nguyên card approval với nút "Từ chối"/"Chấp thuận" gọi `runtimeCoordinator.resolveApproval`; chip vẫn hiện ở 768px
    - Test 2: needInput có chip ngắn ở stage để vào detail; ô reply và nút "Phản hồi" nằm trong detailblock "Đang chạy"; gọi `replyNeedInput` giữ nguyên guard `needInputSendingRef`
    - Test 3: menu ⋯ trong header aside chứa "Xoá lịch sử hội thoại" → bước xác nhận thứ 2 mới gọi `clearTranscript`; `.ai-office-game__leader-rail`, `.ai-office-game__footnote` và ledger dạng bảng dài không còn trong aside list
  </behavior>
  <action>Tiếp tục trong `src/components/ai/AIOfficeGame.tsx`. (a) Thay 2 card approval hiện tại (:2822-2831) bằng popover chip đặt trong chrome của stage — dùng `Popover` từ wrapper `src/components/ui` nếu có, nếu không thì `button` + `role="dialog"` cond render cạnh camera, KHÔNG import trực tiếp antd nếu project đã wrap; giữ nguyên `resolveApproval(false/true, entry.agentId)`. Chip chỉ render khi `coordinatorApprovals.length > 0`, text "Cần phản hồi", có accessible name đếm số. `coordinatorPlan` (:2927-2935) cũng gộp vào popover này dưới dạng card duyệt kế hoạch, giữ `resolvePlan`; KHÔNG bỏ khả năng duyệt plan. (b) NeedInput tray `:2754-2779`: rút gọn thành chip "Cần phản hồi · N" trên stage chrome (cùng nhóm với chip approval, khác màu/nhãn), click mở detail row tương ứng; chuyển input + nút "Phản hồi" vào detailblock "Đang chạy", giữ state `needInputReply`, `needInputSending`, `needInputSendingRef`, `replyNeedInput`. Giải thích "chờ rationale + duyệt" chỉ còn trong tooltip nút Giao; đưa giải thích chi tiết cũ (:2805, :2842) vào popover `?` đã có ở camera (:2544) bằng `<span>` 1-2 dòng, không block WebGL. (c) Khối assignment `:2844-2947`: chuyển draft form + targets + confirm modal vào detailblock "Tất cả việc" (giữ `data-testid`, `openAssignmentConfirm`, drag/drop draft → target, `assignmentSourceState`, nút "+ Tạo assignment"); bỏ section "Ledger + approval" dạng bảng dài khỏi luồng chính, thay bằng tối đa 3 dòng `assignment.id · runStatus · agentName` trong detailblock "Lịch sử CEO ↔ agent" cạnh timeline/`chatHistory` — vẫn giữ decision text `decidedPlan` ở đó. (d) Nút `.ai-office-game__clear-transcript` ở aside (:2832-2842) chuyển thành item trong menu ⋯ của header aside: item 1 "Xoá lịch sử hội thoại" → item 2 "Xác nhận xoá" (2 bước dùng `confirmClear` hiện có, reset trên blur/đóng menu), item cuối "Mở ⌘K"; giữ nút Clear trong chat modal (:2627-2637) nguyên vẹn. KHÔNG đổi `clearGameTeamTranscript`, `clearNeedInputQuestion`, `clearChatHistoryOnly` hay bất kỳ write path nào. Cập nhật class CSS cũ thay vì giữ markup chết: bỏ `.ai-office-game__phases`, `.ai-office-game__roster-filter`, `.ai-office-game__footnote`, `.ai-office-game__quick` khỏi JSX.
  </action>
  <verify>
    <automated>npx vitest run src/components/ai/__tests__/aiOfficeGameNeedInput.test.ts src/components/ai/__tests__/aiOfficeGameChat.test.ts src/components/ai/__tests__/aiOfficeGameAssignment.test.ts --bail=1</automated>
  </verify>
  <done>Approval/plan vẫn duyệt được qua chip popover, needInput vẫn phản hồi được trong detail, assignment board và ledger vẫn reachable nhưng ra khỏi luồng chính, clear transcript có xác nhận 2 bước trong ⋯.</done>
</task>

<task type="auto">
  <name>Task 3: Token CSS responsive/a11y, test contract, self-review, verify và commit</name>
  <files>src/components/ai/aiOfficeGame.css, src/components/ai/__tests__/aiOfficeGameRightPanel.test.ts, src/components/ai/__tests__/aiOfficeGameFlowV3.test.ts, src/components/ai/__tests__/aiOfficeGameAssignment.test.ts, .planning/quick/261130-feg-implement-approved-right-panel-redesign-/261130-feg-SUMMARY.md</files>
  <behavior>
    - Test 1: CSS có `.ai-office-game__side { width: 320px; flex: 0 0 320px }`, row 56px/avatar 32px, control 32px, radius 8px, spacing 4/8/12/16/24, font 12/11px, focus-visible 2px
    - Test 2: @media 768 aside xuống dưới stage với `max-height: 45%` và danh sách `/__list` có `overflow-y: auto` nội bộ; @media 375 `.ai-office-game__side { width: 100% }`, stage `min-height: 200px`
    - Test 3: source test pins KHÔNG còn `__phases`/`__leader-rail`/`__footnote`/`__quick`, vẫn còn `resolveApproval`, `replyNeedInput`, `clearTranscript`, aria-describedby và state tag text
  </behavior>
  <action>Trong `src/components/ai/aiOfficeGame.css`: đổi `.ai-office-game__side` (:164-173) sang 320px @desktop, giữ border/background token sẵn (`--bg-island`, `--border`). Thay `.ai-office-game__phases`/`.ai-office-game__panel` bằng class mới `.ai-office-game__side-head`, `.ai-office-game__agent-list` (scroll riêng), `.ai-office-game__agent-row` (height 56px, gap 8px, padding 8px, border 1px, radius 8px), `.ai-office-game__avatar` 32px, `.ai-office-game__agent-tag` cho need/work/idle, `.ai-office-game__detail`, `.ai-office-game__detail-block`, `.ai-office-game__detail-heading`, `.ai-office-game__more-menu`, `.ai-office-game__flow-chip` — dùng token `--accent`, `--fg-muted`, `--border`, `--bg-elev`, `--bg-island` có sẵn và biến light/dark qua `.ai-office-game[data-theme='dark']`; KHÔNG thêm màu cứng mới cho text nền. Spacing 4/8/12/16/24, font-size 12px/11px, control height 32px, radius 8px; focus-visible `outline: 2px solid var(--accent, #4668d8); outline-offset: 2px` cho mọi button/row/summary. Ở @media (max-width: 900px) (:373-384): `.ai-office-game` flex-column, stage `flex: 1 1 55%; min-height: 260px`, aside `flex: 0 0 auto; max-height: 45%; width: 100%`, `.ai-office-game__agent-list { overflow-y: auto; min-height: 0 }`, chip approval vẫn `display: inline-flex` (KHÔNG hide actions); ở @media (max-width: 480px) (:385-392): stage `min-height: 200px`, aside `width: 100%; flex: 1 1 auto; max-height: none`, list scroll nội bộ. Xoá rule cũ cho `.ai-office-game__phases`, `.ai-office-game__roster-filter`, `.ai-office-game__leader-rail`, `.ai-office-game__footnote`, `.ai-office-game__clear-transcript`, và block `:has(.ai-office-game__asg)` :667-683 đã deprecated (giữ lại rules `.ai-office-game__asg-*` còn được dùng trong detail). Tạo `src/components/ai/__tests__/aiOfficeGameRightPanel.test.ts` theo convention `readFileSync('src/components/ai/AIOfficeGame.tsx'|'src/components/ai/aiOfficeGame.css', 'utf8')` như các test `aiOfficeGame*` khác, pin 3 behavior ở trên. Sửa assert cũ đã lỗi thời: `aiOfficeGameFlowV3.test.ts` (:122-125) đổi expectations '1/2/3/4 đổi tab'/'1/2/3/4 tab'/'setCeoPaletteOpen(false) on phase' sang contract detail; `aiOfficeGameAssignment.test.ts` (:60-74) đổi expected clear-transcript selector sang menu ⋯ và bỏ assert CSS `:has(.asg) leader-rail`. Giữ `phaseFromKey` tests ở `aiOfficeGameUx.test.ts` và `aiOfficeGameFinish.test.ts` nguyên vẹn. Self-review diff bằng `/code-review` hoặc đọc lại 2 file nguồn một lần: kiểm tra role/focus/Esc, không row text overlay lên canvas, approval reachable ở 768, không handler nào bị mất. Chạy targeted Vitest (KHÔNG `npm test`), `npx tsc --noEmit -p tsconfig.json`, `npm run lint`; nếu lỗi pre-existing ngoài scope thì ghi rõ trong SUMMARY, không sửa. Dùng skill `/run` để mở app thật (nếu môi trường cho phép) và chụp/đối chiếu 1280/768/375 light/dark với 3 ảnh chốt; ghi rõ nếu không chạy được. Viết `.planning/quick/261130-feg-implement-approved-right-panel-redesign-/261130-feg-SUMMARY.md` tiếng Việt: các thay đổi, file, lệnh đã chạy, kết quả Chrome, rủi ro còn lại. Commit theo yêu cầu GSD (`feat(261130-feg): ...`), KHÔNG push.
  </action>
  <verify>
    <automated>npx vitest run src/components/ai/__tests__/aiOfficeGameRightPanel.test.ts src/components/ai/__tests__/aiOfficeGameFlowV3.test.ts src/components/ai/__tests__/aiOfficeGameAssignment.test.ts src/components/ai/__tests__/aiOfficeGameUx.test.ts --bail=1 && npx tsc --noEmit -p tsconfig.json && npm run lint</automated>
  </verify>
  <done>Token/CSS responsive đúng 3 breakpoint, a11y có text + focus + aria-describedby, targeted tests/tsc/lint sạch trong scope, đối chiếu ảnh chốt có evidence, SUMMARY tồn tại, commit xong, không push.</done>
</task>

</tasks>

<threat_model>
Không có thay đổi security boundary: UI-only trong `AIOfficeGame.tsx`/CSS, không đụng write path Dexie/coordinator, không token/passphrase, không network, không dữ liệu người dùng mới. Rủi ro duy nhất là mất quyền truy cập hành động (approval/needInput/clear) khi dời UI — mitigation: giữ handler gốc, chip approval vẫn hiện ở 768, clear có xác nhận 2 bước, test pin sự hiện diện.
</threat_model>

<verification>
- Chạy từng lệnh `<automated>` theo thứ tự task; KHÔNG chạy `npm test` full (mất hơn 1 tiếng) theo memory project.
- Kiểm tra grep: chỉ còn MỘT nút "Giao cho Leader"; không còn `__phases`, `__leader-rail`, `__footnote`, `__quick`; vẫn còn `resolveApproval`, `resolvePlan`, `replyNeedInput`, `clearTranscript`, `aria-describedby`.
- `/run` (skill run) mở app thật: 1280/768/375 × light/dark, so với 3 ảnh chốt; xác nhận list → detail → back, chip "Cần phản hồi", menu ⋯ xoá 2 bước, focus row sau Esc.
- Self-review diff trước commit; commit các task theo GSD, không push.
</verification>

<success_criteria>
Sếp có aside đúng sketch 023 chốt: list gọn một nút Giao, detail trong cùng aside với 4 block, secondary surfaces dời vào popover/menu/detail, focus/Esc/a11y đúng, responsive 320/768/375 light/dark, targeted tests + tsc + lint sạch trong scope, commit xong. Không mở rộng sang A+ architecture/transcript panel/backup, không push.
</success_criteria>

<output>
Tạo `.planning/quick/261130-feg-implement-approved-right-panel-redesign-/261130-feg-SUMMARY.md` khi hoàn tất. Không tạo file báo cáo khác.
</output>
