---
phase: quick
plan: 261129-bva
type: execute
wave: 1
depends_on: []
files_modified:
  - package.json
  - src/components/ai/AIOfficeGame.tsx
  - src/components/ai/aiOfficeGame.css
  - src/components/ai/aiOfficeGameModel.ts
  - src/components/ai/__tests__/aiOfficeGameModel.test.ts
  - src/workbench/store/layoutStore.ts
  - src/workbench/EditorArea.tsx
  - src/workbench/toolwindows/LeftToolWindow.tsx
autonomous: true
requirements:
  - THREEJS_LOCAL_WEBGL
  - CAMERA_ORBIT_KEYS
  - CUTE_HUMANOID_OFFICE_PERF
  - DERIVED_STATE_FROM_REAL_TASKS
  - AGENT_CHAT_REAL_DRAWER
  - SINGLETON_NO_HARDCODE
  - ISOLATION_NO_REGRESSION
  - SCOPED_VERIFY_CHROME
user_setup: []
must_haves:
  truths:
    - "Mở tab 'AI Office 3D' trong editor workbench thấy phòng WebGL 3D thật (three.js bundle local), 6 humanoid đáng yêu đi lại/gõ bàn/idle, Furniture văn phòng, camera kéo chuột + WASD/mũi tên"
    - "Roster hiện đúng tên/role/color từ aiOfficeRepo.listEmployees()+listLeads(); không hard-code constant trong src/, không import file JSON mock"
    - "Task/state đọc readonly từ db.aiTeamAssignments + db.aiTeamBatches: có assignment queued/running → walking tới bàn task rồi working, còn lại idle; không có assignment thì全员 idle (fallback), không nút đổi state tay"
    - "Tool hiển thị lấy từ nội dung assignment.task (regex tool pattern) thay vì hard-code tool list; task thiếu tool → fallback ['file_read','file_write','generate_file']"
    - "Bấm nút chat trên agent mở AIChatDrawer thật với scope {type:'team', id: teamId thật từ batch}, có đầy đủ chat/SSH attach/context/search/clear/compact; gửi thêm yêu cầu lúc agent đang chạy đi vào cùng thread"
    - "Mỗi agent tối đa 1 task: đồng hồ derive gán 1 active assignment/agentId, assignment đã done/stopped/error/skipped/blocked không chiếm chỗ; UAT chặn assign lại agent đang bận (chỉ trong game, không ghi DB)"
    - "Không đụng AIPopoutView.tsx, teamRunCoordinator.ts, TeamWorkspaceView.tsx, aiOfficeRepo.ts, standalone integration bb5f88e9"
  artifacts:
    - path: "src/components/ai/aiOfficeGameModel.ts"
      provides: "Hàm thuần derive roster, task, state, tool, singleton guard — tách khỏi renderer để test"
      contains: "deriveGameView"
    - path: "src/components/ai/AIOfficeGame.tsx"
      provides: "Component 3D three.js: scene, renderer, OrbitControls, humanoid, furniture, bubble, toolbar camera, chat trigger"
      contains: "AIOfficeGame"
    - path: "src/components/ai/aiOfficeGame.css"
      provides: "Style overlay/bubble/toolbar/responsive 375-1280 + dark mode + reduced-motion"
      contains: "ai-office-game"
    - path: "src/components/ai/__tests__/aiOfficeGameModel.test.ts"
      provides: "Scoped Vitest coverage cho derive state/tool/singleton/fallback"
      contains: "describe('deriveGameView'"
    - path: "src/workbench/EditorArea.tsx"
      provides: "case 'ai_office_game' render component"
      contains: "AIOfficeGame"
    - path: "src/workbench/store/layoutStore.ts"
      provides: "EditorViewType mở rộng với 'ai_office_game'"
      contains: "ai_office_game"
    - path: "src/workbench/toolwindows/LeftToolWindow.tsx"
      provides: "Nút mở tab game từ AI Staff explorer header"
      contains: "ai_office_game"
  key_links:
    - from: "src/components/ai/AIOfficeGame.tsx"
      to: "src/components/ai/aiOfficeGameModel.ts"
      via: "deriveGameView(roster, assignments, batches, now) mỗi khi useLiveQuery deği"
      pattern: "deriveGameView"
    - from: "src/components/ai/AIOfficeGame.tsx"
      to: "src/context/AIChatContext.tsx"
      via: "openChat({ type: 'team', id: batch.teamId, title: agent.name }) trong useAIChat()"
      pattern: "openChat\\(\\{ type: 'team'"
    - from: "src/workbench/toolwindows/LeftToolWindow.tsx"
      to: "src/workbench/store/layoutStore.ts"
      via: "openTab({ id 'ai_office_game', title 'AI Office 3D', viewType 'ai_office_game' })"
      pattern: "viewType: 'ai_office_game'"
    - from: "src/components/ai/AIOfficeGame.tsx"
      to: "src/db/index.ts"
      via: "useLiveQuery đọc aiTeamAssignments, aiTeamBatches (read-only), listEmployees/listLeads từ aiOfficeRepo"
      pattern: "useLiveQuery"
---

<objective>
Implement game office 3D từ sketch 022 (winner C2 — three.js WebGL room + OrbitControls) thành tab trong workbench TaskMate. Dùng three.js thật bundle local qua Vite, humanoid hoạt hình + furniture, state derive hoàn toàn từ dữ liệu AI Office thật (roster + assignment ledger), bấm agent mở AIChatDrawer thật (team scope). Là feature ĐỘC LẬP: không sửa luồng team nhiều nhóm/phân thân hiện tại, không đụng standalone chat / AIPopoutView.

Không có CONTEXT.md/RESEARCH.md riêng cho quick task này — chi tiết lấy từ locked requirements + constraints của coordinator + sketch README + code thật đã đọc. Các quyết định discretion dưới đây được ghi rõ để executor không phải hỏi lại.

**Quyết định discretion ( planner tự chốt, không hỏi interactive ):**
- D-07 (bổ sung từ điều phối): Mọi logic nặng chạy ASYNC, không block render loop three.js: `useLiveQuery` async cho roster/assignment/batch (đã nêu ở Task 2); tool extraction/artifact parse chỉ chạy trên dữ liệu đã load, không JSON.parse trên render path; search history/compact context dùng engine chat hiện có (async repo calls), game không tự dựng sync loop; tick three.js chỉ animation nhẹ, không await logic. Test/đo UI responsive lúc agent đang chạy: click vẫn nhận, FPS không tụt; ghi số liệu vào SUMMARY.
- D-08 (bổ sung từ điều phối): Camera xoay phải mượt: input chỉ cập nhật target yaw/zoom, rAF loop áp dụng damping/lerp theo delta time đã clamp, giữ ~60 FPS; không cộng góc trực tiếp trong keydown/pointer event. OrbitControls damping cho kéo chuột; preset cũng đi qua target/lerp. UAT đo/chứng minh xoay mượt, không regression; ghi số liệu vào SUMMARY.
- D-01: Entry point = editor tab `ai_office_game` mở từ nút "AI Office 3D" trong header LeftToolWindow khi đang ở AI Staff (`alt+8`). Lý do: tab editor cho phép canvas chiếm toàn trung tâm, không chèn vào left tool window hẹp; không thêm stripe/tool window mới (tránh đụng actionRegistry/layout persist key).
- D-02: Không đổi `ChatScopeType`. Dùng scope `{ type:'team', id: <batch.teamId thật> }` vì `ChatScopeType` hiện tại (`global|task|cr|system|document|team|remote`, `src/types/models.ts:243`) KHÔNG có agent type; thêm type mới kéo theo scope-key, backup schema và mọi scope picker — vượt quá minimal diff. Team scope cho phép gửi thêm yêu cầu vào cùng thread team (team AI chat) đúng yêu cầu. Khi agent không có batch thật → fallback id = employee.id, title = tên agent (vẫn `type:'team'`); ghi rõ trong UI tooltip rằng đây là team scope.
- D-03: Không viết DB từ game. "Giao việc" trong(game) chỉ là local UI selection để minh hoạ walking→working→idle; không gọi `createAssignment`/`transitionAssignment`. Lý do: delegated assignments thật thuộc `teamRunCoordinator`; ghi tay sẽ phá ledger D-09. Vì vậy "chặn agent bận" áp dụng cho cả assignment thật lẫn local selection (một agent = mộtnguồn task tại một thời điểm).
- D-04: Tool lấy bằng regex trên `assignment.task` (ví dụ `/\b(file_read|file_write|ssh_read|generate_file|review_notes|run_tests|git_read|write_doc|read_chat_turn|search_chat_history)\b/g`) theo progress; fallback `TOOL_FALLBACK`. Không hard-code tool list theo role như mockup.
- D-05: Màu avatar = deterministic hash từ `employee.id`/`lead.id` (không lấy từ `AgentAttributionRow` vì đó là UI color, không phải field DB); initials = 2 chữ cái đầu tên. Giữ 6 màu palette sketch để nhận diện.
- D-06: Chỉ render tối đa 6 avatar (đúng sketch); nếu roster >6 thì cắt theo thứ tự createdAt nhưng vẫn log ngắn "đang hiển thị 6/N". Không shadow map nếu reduced-motion; pixelRatio cap 1; pause render khi `document.hidden`; dispose renderer/controls/geometry/material/`keydown` listener trên unmount.

**Isolation cứng (KHÔNG đụng):** `src/views/AIPopoutView.tsx` (worker standalone-review đang sửa), `src/services/ai/office/teamRunCoordinator.ts`, `src/views/TeamWorkspaceView.tsx`, `src/db/repositories/aiOfficeRepo.ts`, `src/db/repositories/aiTeamRunRepo.ts`, mọi file `src/services/telegram/**`, standalone integration `bb5f88e9`. Chỉ đọc readonly các API/repo này.

**Tham chiếu nguồn đã xác nhận:**
- `listEmployees()`/`listLeads()` ở `src/db/repositories/aiOfficeRepo.ts:58,155` — trả `AiEmployee[]`/`AiLead[]` với `id,name,role,capability,model,createdAt`.
- `db.aiTeamAssignments` / `db.aiTeamBatches` (`src/db/index.ts:116-117`); fields: `AiTeamAssignment { id, batchId, agentId, agentName, task, runStatus, attemptNo, queuedAt, startedAt, endedAt }`, `AiTeamBatch { id, teamId, threadId, startedAt, endedAt }` (`src/types/aiOffice.ts:221-274`).
- `AIChatDrawerProps.activeScope?: ActiveScope` (`src/components/ai/AIChatDrawer.tsx:270-287`); `useAIChat().openChat(scope)` (`src/context/AIChatContext.tsx:90-98`); `AIChatDrawer` đã mount sẵn trong shell (`RightToolWindow.tsx:140`) — game chỉ cần gọi context, KHÔNG tự render drawer trùng.
- `EditorViewType` union (`layoutStore.ts:6-47`), `openTab` (`layoutStore.ts:230`), `renderEditorTab` switch (`EditorArea.tsx:745`).
- Prototype: `.planning/sketches/022-ai-staff-office/index-webgl.html` — copy cấu trúc scene/humanoid/pose/toolbar/keyboard từ script (dòng 236-1137), thay TASKS/AGENT_SEED/CONVERSATIONS/Chat UI bằng dữ liệu thật + AIChatDrawer.
- Dependency `three` chưa có trong package.json/package-lock.json → thêm `"three": "^0.180.0"` (khớp r180 mockup) theo đúng locked requirement #1. Không thêm R3F/drei.

</objective>

<execution_context>
@$HOME/.claude/gsd-core/workflows/execute-plan.md
@$HOME/.claude/gsd-core/templates/summary.md
</execution_context>

<context>
@.planning/PROJECT.md
@.planning/STATE.md
@./CLAUDE.md
@.planning/sketches/022-ai-staff-office/README.md
@.planning/sketches/022-ai-staff-office/index-webgl.html
@src/components/ai/AIChatDrawer.tsx
@src/context/AIChatContext.tsx
@src/db/repositories/aiOfficeRepo.ts
@src/types/aiOffice.ts
@src/workbench/store/layoutStore.ts
@src/workbench/EditorArea.tsx
@src/workbench/toolwindows/LeftToolWindow.tsx
</context>

<tasks>

<task type="auto" tdd="true">
  <name>Task 1: Pure derive model + scoped tests (state/tool/singleton/fallback)</name>
  <files>src/components/ai/aiOfficeGameModel.ts, src/components/ai/__tests__/aiOfficeGameModel.test.ts</files>
  <behavior>
    - `deriveGameView({ roster, assignments, batches, now })` trả `{ agents: GameAgentView[], taskCount, doneCount }`. Roster là union của employees + leads (lead trước, employee sau, sort createdAt); mỗi agent có `id, name, role, color, initials, teamId?, active?: { assignmentId, batchId, task, runStatus, startedAt, tools, category, desk }`. Không đọc/ghi DB, không import three — module thuần TS để test bằng Vitest.
    - Active assignment chọn theo `agentId` và `runStatus` nằm trong `['queued','running','needs-input','blocked']` (là các trạng thái agent còn bận / chưa xong). Bỏ qua `['done','stopped','error','skipped']`. Nhiều assignment cùng agentId → chọn row mới nhất theo `queuedAt` rồi `attemptNo`; đảm bảo **mỗi agent tối đa 1 active**.
    - `teamId` lấy từ `batches.find(b => b.id === assignment.batchId)?.teamId`. Không có batch → `teamId = undefined` (UI fallback employee id, D-02).
    - `resolveState(active, agentPosition, deskPosition, now)` → `'idle'` khi không active, `'working'` khi agent đã tới đích (distance < 0.25), `'walking'` khi còn đường. `deskPosition` = category `'meeting'` → điểm họp cố định, còn lại = index trong roster % 5 ánh xạ tới 5 bàn. Không có field state trong input — state luôn là hệ quả.
    - `extractTools(task)` dùng regex tool names trên text, trả danh sách unique giữ thứ tự; rỗng → `['file_read','file_write','generate_file']`. Case: task `'file_read → review_notes'` → `['file_read','review_notes']`; task `'không có tool'` → fallback.
    - `inferCategory(task)` → `'meeting' | 'review' | 'doc' | 'code'` theo keyword tiếng Việt/Anh trong text; mặc định `'code'`. `canAssign(agentView)` → false khi đang có active state walking/working; true khi idle. Gọi là local guard, KHÔNG gọi repo write.
    - Test inject fixture tối thiểu (không fake-indexeddb): 2 employees + 1 lead, 3 assignments (2 cho cùng agent, 1 done), 2 batches. Assert: mỗi agent 1 active tối đa; row done bị bỏ; tools/regex đúng; state idle/walking/working đúng theo vị trí; fallback khi roster rỗng trả [] và fallback tools.
  </behavior>
  <action>
    Viết test trước (đỏ) rồi implement module. `aiOfficeGameModel.ts` export các hàm/khould `GameAgentView`, `deriveGameView`, `resolveState`, `extractTools`, `inferCategory`, `canAssign`, `TOOL_FALLBACK`, hằng `BUSY_RUN_STATUSES`. Không fenced code block trong action; không import React/three/db — module thuần để giữ context nhỏ và test nhanh. Dùng `exactOptionalPropertyTypes`: field optional khai báo `| undefined` và chỉ spread khi có giá trị. Không thêm dependency. Dùng regex đơn giản, không dùng AI/LLM để đoán tool/bubble. Màu lấy từ mảng 6 hex cố định hash theo id (D-05). Chú thích ngắn giải thích tại sao `teamId` optional (D-02).
  </action>
  <verify>
    <automated>npx vitest run src/components/ai/__tests__/aiOfficeGameModel.test.ts --bail=1</automated>
  </verify>
  <done>Scoped test xanh; derive không có hidden state, mỗi agent tối đa 1 task, tool/category/fallback đúng; module không import DB hay three.</done>
</task>

<task type="auto">
  <name>Task 2: three.js scene + workbench tab integration + scoped gates + Chrome UAT</name>
  <files>package.json, src/components/ai/AIOfficeGame.tsx, src/components/ai/aiOfficeGame.css, src/workbench/store/layoutStore.ts, src/workbench/EditorArea.tsx, src/workbench/toolwindows/LeftToolWindow.tsx</files>
  <action>
    **Dependency:** thêm `"three": "^0.180.0"` vào `dependencies` trong package.json rồi chạy `npm install --package-lock-only` (cập nhật lock, không cài lại cả node_modules nếu không cần; nếu môi trường cần module để build thì `npm install`). Không CDN, không R3F.

    **AiOfficeGame.tsx:** import `* as THREE from 'three'` và `OrbitControls` từ `'three/addons/controls/OrbitControls.js'`. Copy cấu trúc render từ prototype `index-webgl.html`: `material()/roundedGeo()/cylGeo()/sphereGeo()/staticAdd()/flushStatic()` merge static geometry theo material; `desk()` + `DESKS` 5 bàn, bàn họp tròn + 4 ghế, máy in, tủ hồ sơ, bình nước, bảng cork, đồng hồ, kệ sách, cây, board; humanoid primitive (đầu/thân/tay/chân) với `pose()` lắc tay chân theo state; bubble DOM chiếu qua `Vector3.project()` (ẩn ngoài viewport); badge initials + màu từ model; `CATEGORY_ACTION` + `ACTION_LINE` + `IDLE_LINES` + `PHASE_COPY` giữ nguyên tinh thần sketch nhưng bubble working lấy `currentTool` từ `active.tools` theo progress. Toolbar camera Overview/Xoay trái/phải/Zoom + hint `WASD / ↑↓←→ · Shift+W/S`; camera key listener trên `document` với `typingInForm()` chặn INPUT/TEXTAREA/SELECT/contenteditable + activeElement đang focus form; `Shift+W/S` chỉ đổi độ cao. Hiệu ứng: `renderer.setPixelRatio(1)`, shadow map 768, `prefers-reduced-motion` → tắt shadow + freeze pose, `visibilitychange` → skip render, `ResizeObserver` trên stage, cleanup `controls.dispose()`, `renderer.dispose()`, geometry/material cache dispose, removeEventListener keydown, cancelAnimationFrame trên unmount. FPS ~60 là mục tiêu (đo bằng Chrome UAT, không đưa HUD FPS vào UI).

    **Data + state:** `useLiveQuery(() => Promise.all([listEmployees(db), listLeads(db), db.aiTeamAssignments.toArray(), db.aiTeamBatches.toArray()]), [db], fallback rỗng)` — read-only, không mutation. Truyền vào `deriveGameView`. Chạy local animation tick: agent có active assignment → đi tới desk; tới nơi `working` (progress tăng); progress 100 → đánh dấu local done (chỉ trong state component), về `idle`, tăng doneCount, phase tự chuyển `'result'`. Roster/assignments thay đổi từ DB → re-derive (DB là nguồn chân lý; local selection chỉ là overlay tạm). Không có nút đổi state tay; nút "Giao việc" chỉ chọn task từ assignment đang queued + agent idle rồi confirm (local-only, D-03); nếu agent đang bận → hiện `Chặn: <name> đang <state> (singleton)`, không clone. Badge banner trên scene chỉ phase + tiêu đề + "X đang chạy · Y xong" (theo sketch). 3 phase tab `01 Giao việc / 02 Theo dõi / 03 Kết quả`: tracking hiện tool chain highlight tool hiện tại + progress; result hiện artifact/log ngắn (`<taskId>-result.md`, tool · hoàn tất). 375px: sidebar dỏng x scrolling, không horizontal overflow. Light/dark lấy token CSS hiện có (`--bg-*`, `--fg-*`, `--accent`); `aiOfficeGame.css` import trong component.

    **Chat thật:** mỗi dòng agent có nút 💬 gọi `openChat({ type:'team', id: <teamId thật từ batch> ?? agent.id, title: agent.name })` từ `useAIChat()` (D-02). Không tự render AIChatDrawer trong game, không tạo conversation giả, không gọi LLM cho bubble decor. Drawer shell có sẵn chat/SSH attach/context/search/clear/compact; gửi thêm lúc agent đang chạy là tính năng engine team hiện có — không implement lại. Prefill prompt nhẹ `Tiếp tục <taskId>: ` bằng `openChatWithDraft` nếu agent có active task (tuỳ chọn, không bắt buộc).

    **Integration:** thêm `'ai_office_game'` vào `EditorViewType` trong `layoutStore.ts` (D-01). Trong `EditorArea.tsx` import `AIOfficeGame` và thêm `case 'ai_office_game': return <AIOfficeGame {...dbProp} />` ngay cạnh case `staff_detail` — không sửa case khác. Trong `LeftToolWindow.tsx`, khi `isAiStaff`, thêm nút nhỏ "AI Office 3D" trong header (cạnh nút collapse) gọi `openTab({ id:'ai_office_game', title:'AI Office 3D', viewType:'ai_office_game' })` từ `useLayoutStore`; không đổi title/icon logic của các tool window khác. Không đụng `AIPopoutView.tsx`, `teamRunCoordinator.ts`, `TeamWorkspaceView.tsx`, `aiOfficeRepo.ts`, standalone `bb5f88e9`.

    **Gates + UAT:** chạy `npx tsc --noEmit`; `npm run lint`; `npx vitest run src/components/ai/__tests__/aiOfficeGameModel.test.ts --bail=1`; `npx vite build` để đo bundle three (ghi kích thước chunk vào summary). Chạy dev server `npm run dev`, dùng Playwright `chromium.launch({ channel:'chrome', headless:true })` (không flags SwiftShader/ANGLE) truy cập tab game: chụp ảnh UAT 375/768/1280 × light/dark lưu vào `.planning/quick/261129-bva-implementasi-game-office-3d-ai-staff-dar/`; assert `pageerror=[]`, không horizontal overflow, camera đổi khi press A/D/W/S/arrows, camera KHÔNG đổi khi focus input rồi press ArrowLeft/w, bấm 💬 mở drawer có scope team (kiểm tra text tiêu đề/chip), FPS đo ~60. Không chạy full `npm test` (>1 tiếng theo quy án dự án). Self-review diff: scan không có CDN/`http(s)://` asset, không có `setState` API tay, không có import `AIPopoutView`, chỉ các file trong `files_modified` đổi.
  </action>
  <verify>
    <automated>npx tsc --noEmit && npm run lint && npx vitest run src/components/ai/__tests__/aiOfficeGameModel.test.ts --bail=1 && npx vite build</automated>
  </verify>
  <done>Scene 3D chạy trong tab workbench, roster/state/tool từ dữ liệu thật, bấm agent mở AIChatDrawer team scope, camera chuột+bàn phím chặn khi typing, 3 breakpoint light/dark có ảnh UAT, tsc/lint/scoped test/build xanh, diff sạch đúng phạm vi, FPS ~60 không pageerror.</done>
</task>

</tasks>

<threat_model>
## Trust Boundaries

| Boundary | Description |
|---|---|
| `db.aiTeamAssignments.task` → bubble/tool regex | Task text là dữ liệu từ lead/AI, có thể chứa HTML/điều khiển — render bằng textContent, không innerHTML. |
| `aiOfficeRepo` roster → badge/avatar | Tên employee/lead là free-text; chỉ lấy initials, escape khi đưa vào DOM. |
| Game → `useAIChat().openChat` | Scope id đi từ batch thật; fallback employee id; không cho phép注入 mã/from-user text vào scope type. |
| three.js dependency (npm) | Package mới duy nhất; cần legitimacy check trước khi install. |

## STRIDE Threat Register

| Threat ID | Category | Component | Disposition | Mitigation Plan |
|---|---|---|---|---|
| T-BVA-01 | Tampering | `assignment.task` tool extraction | mitigate | Dùng regex whitelist tool name + `textContent` cho bubble/log; không innerHTML, không eval, không LLM cho decor. |
| T-BVA-02 | Information disclosure | Scope id / bubble | mitigate | Không render token, diagnosticDetail, nội dung message DB trong bubble; chỉ taskId/tool/state; scope id là UUID hoặc employee.id. |
| T-BVA-03 | Spoofing | Agent identity | mitigate | Roster chỉ đọc từ `listEmployees/listLeads`; initials+color derive từ id; không tin tên trong `assignment.agentName` để nhận diện (chỉ dùng để đối chiếu). |
| T-BVA-04 | Denial of service | WebGL render loop | mitigate | Pixel ratio 1, merge static, cull bubble ngoài viewport, pause khi tab ẩn, reduced-motion freeze, dispose trên unmount, cap 6 avatar. |
| T-BVA-05 | Elevation of privilege | Game "Giao việc" | mitigate | Local-only selection, KHÔNG gọi `createAssignment`/`transitionAssignment`; singleton guard chặn agent bận; mọi write thật vẫn do teamRunCoordinator. |
| T-BVA-SC | Tampering (supply chain) | `three` npm install | mitigate | Trước install kiểm tra `https://www.npmjs.com/package/three` — publisher/registry chính thức, version 0.180.x, không typosquatting. Nếu nghi ngờ → checkpoint human-verify blocking; khi đã xác nhận thì pin trong package-lock.json. |

</threat_model>

<verification>
1. `npx vitest run src/components/ai/__tests__/aiOfficeGameModel.test.ts --bail=1` — scoped, < 30s, không full suite.
2. `npx tsc --noEmit && npm run lint` — sạch hoặc chỉ lỗi pre-existing ngoài scope (ghi rõ nếu có).
3. `npx vite build` — build local, ghi kích thước chunk three vào summary (mục tiêu ~600 KB raw trước minify).
4. Chrome thật qua `npm run dev`: 375/768/1280 × light/dark, ảnh lưu trong thư mục quick task; `pageerror=[]`, overflow 0, camera đổi đúng, typing không xoay camera, bấm 💬 mở drawer team scope, FPS ~60.
5. Self-review `git diff --name-only` — chỉ 8 file trong `files_modified` + package-lock.json; không file `.planning/` hay secret/UAT artifact trong commit.
6. Kiểm tra isolation: `git diff --name-only | grep -E 'AIPopoutView|teamRunCoordinator|TeamWorkspace|aiOfficeRepo|telegram|standalone'` phải trống.
</verification>

<success_criteria>
- Game 3D three.js chạy local trong tab `ai_office_game`, 6 humanoid + furniture, ~60 FPS, reduced-motion/pause tab ẩn/dispose đúng. Logic nặng async, không block UI: click vẫn nhận lúc agent chạy, FPS đo được ghi trong SUMMARY (D-07).
- Roster/assignment/batches đọc readonly từ repo thật; state derive từ task; tool từ regex text; fallback rõ ràng; không state tay, không LLM decor, không ghi DB.
- Singleton chặn agent bận; bấm agent mở AIChatDrawer team scope thật với đầy đủ chat/SSH/context/search/clear/compact.
- Không đụng AIPopoutView/teamRunCoordinator/TeamWorkspace/standalone `bb5f88e9`; diff sạch.
- Scoped test + tsc + eslint + vite build + Chrome 3 breakpoint light/dark có ảnh UAT; commit riêng KHÔNG push.

</success_criteria>

<output>
Create `.planning/quick/261129-bva-implementasi-game-office-3d-ai-staff-dar/261129-bva-SUMMARY.md` when done.
</output>
