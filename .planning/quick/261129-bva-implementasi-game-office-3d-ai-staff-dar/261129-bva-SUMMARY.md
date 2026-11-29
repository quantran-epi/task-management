---
phase: quick
plan: 261129-bva
subsystem: ui
tags: [threejs, webgl, workbench, ai-staff, camera, vitest, chrome-uat]
requires:
  - phase: sketch-022
    provides: "Thiết kế C2 — three.js WebGL room + OrbitControls làm baseline implement"
provides:
  - "Tab AI Office 3D trong workbench: phòng WebGL local, 6 humanoid tối đa, furniture, camera chuột/bàn phím"
  - "deriveGameView thuần: roster/assignment/state/tool/category/singleton từ dữ liệu AI Office thật"
  - "Chat 💬 mở AIChatDrawer team scope thật của batch, không tự render drawer"
affects: [ai-office, workbench-layout, team-chat]
tech-stack:
  added: [three@0.180.0, @types/three@0.180.0]
  patterns:
    - "three.js thuần + useEffect render loop; static furniture gộp theo material, geometry/material cache, dispose trên unmount"
    - "useLiveQuery async + requestIdleCallback cho derive nặng; render loop chỉ animation nhẹ"
    - "Camera intent accumulation + lerp theo dt clamp trong rAF; không cộng góc trực tiếp trên keydown"
key-files:
  created:
    - src/components/ai/aiOfficeGameModel.ts
    - src/components/ai/AIOfficeGame.tsx
    - src/components/ai/aiOfficeGame.css
    - src/components/ai/__tests__/aiOfficeGameModel.test.ts
  modified:
    - package.json
    - package-lock.json
    - src/workbench/store/layoutStore.ts
    - src/workbench/EditorArea.tsx
    - src/workbench/toolwindows/LeftToolWindow.tsx
key-decisions:
  - "D-01 tab editor ai_office_game mở từ AI Staff explorer header; không stripe/tool window mới"
  - "D-02 ChatScopeType không đổi; dùng scope team với batch.teamId thật, fallback employee.id"
  - "D-03 Giao việc là overlay local, không ghi DB; singleton guard chặn agent bận"
  - "D-04 Tool/category lấy bằng regex trên assignment.task, fallback rõ ràng"
  - "D-05 Màu/initials derive deterministic từ id; tối đa 6 avatar"
  - "D-06 pixelRatio 1, shadow 768, pause tab ẩn, reduced-motion freeze, dispose đầy đủ"
  - "D-07 Logic nặng (regex/derive/roster sort) chạy idle callback, không nằm trên render path"
  - "D-08 Camera rotation easing trong rAF theo dt clamp; preset/key/drag cùng một target"
patterns-established:
  - "Game 3D đọc readonly từ repo thật, mọi mutation ledger vẫn do teamRunCoordinator"
  - "Bubble/tag là decor textContent, không innerHTML, không LLM cho decor"
requirements-completed: [THREEJS_LOCAL_WEBGL, CAMERA_ORBIT_KEYS, CUTE_HUMANOID_OFFICE_PERF, DERIVED_STATE_FROM_REAL_TASKS, AGENT_CHAT_REAL_DRAWER, SINGLETON_NO_HARDCODE, ISOLATION_NO_REGRESSION, SCOPED_VERIFY_CHROME]
metrics:
  duration: 26min
  completed: 2026-11-29
---

# Quick Task 261129-bva: AI Office 3D Summary

**Tab AI Office 3D dùng three.js bundle local, camera easing mượt, state/tool derive readonly từ AI Office thật và chat team scope có sẵn trong shell.**

## Performance

- **Duration:** ~26 min
- **Started:** 2026-11-29T08:38:00Z
- **Completed:** 2026-11-29T09:04:00Z
- **Tasks:** 2/2
- **Files modified:** 9 (7 code/package + 2 three deps)

## Accomplishments

- Phòng WebGL thật: 5 bàn + bàn họp tròn, printer, tủ hồ sơ, bình nước, bảng cork, đồng hồ, kệ sách, cây; static furniture gộp theo material, 6 humanoid primitive với pose walking/working/idle.
- `deriveGameView` thuần: lead trước employee, mỗi agent tối đa 1 active assignment, bỏ terminal status, tool/category/desk/state/fallback đều derive; 10 scoped test xanh.
- Chat 💬 gọi `openChatWithDraft({ type:'team', id: batch.teamId ?? agent.id, title: agent.name })`; drawer shell có sẵn chat/SSH/context/search/clear/compact.
- UI responsive 375/768/1280 light/dark, không horizontal overflow, `pageerror=[]`, FPS 60 trong mọi cấu hình.
- Camera xoay mượt theo prototype final: chỉ A/D/←/→, `Set` phím giữ + `yawGoal/yawCurrent`, dt clamp 0.05, unwrap góc, keyup/blur/focusin clear; W/S/Shift bị bỏ; OrbitControls damping cho kéo chuột; preset dùng chung rAF target.
- Async boundary: `useLiveQuery` đọc async 4 bảng; tool regex/roster sort/ledger scan chạy `requestIdleCallback` (fallback `setTimeout 0`); render loop chỉ tính animation + project + render, không parse hay await logic nặng.

## Task Commits

1. **Task 1 TDD RED** — `8258c34d` (test: scoped derive test)
2. **Task 1 GREEN** — `11e07937` (feat: pure deriveGameView)
3. **Task 2** — `611099ef` (feat: game 3D + workbench integration)
4. **Task 1 test correction** — `2fc10bb7` (test: teamId assertion theo batch)
5. **UX final + review fixes** — `6edc65f2` (feat: camera Set phím, FX/minimap/NPC card, drag-drop, progress snapshot, mobile CSS)

**Plan metadata:** `635cfd29` (docs: plan/summary/state).

## Files Created/Modified

- `src/components/ai/aiOfficeGameModel.ts` — hàm thuần derive roster/task/state/tool/singleton, constants.
- `src/components/ai/AIOfficeGame.tsx` — scene three.js, overlay DOM, camera easing, async data boundary, 3 phase panel.
- `src/components/ai/aiOfficeGame.css` — overlay/bubble/toolbar/sidebar responsive + dark mode + reduced-motion.
- `src/components/ai/__tests__/aiOfficeGameModel.test.ts` — 10 test scoped, fixture tối thiểu.
- `package.json` / `package-lock.json` — `three@^0.180.0`, `@types/three@^0.180.0` (registry chính thức, đã kiểm tra legitimacy).
- `src/workbench/store/layoutStore.ts` — `EditorViewType` mở rộng `ai_office_game`.
- `src/workbench/EditorArea.tsx` — import + case render game, icon tab.
- `src/workbench/toolwindows/LeftToolWindow.tsx` — nút "Mở AI Office 3D" trong header AI Staff.

## Decisions Made

- Giữ `ChatScopeType` hiện tại; team scope đủ cho luồng "gửi thêm yêu cầu lúc agent đang chạy" mà không đụng backup/schema.
- Không viết DB từ game; local assign chỉ là overlay minh hoạ walking→working→idle.
- Camera: mọi input đi qua `cameraInput`, rAF áp dụng `dt` clamp; drag OrbitControls chủ động huỷ easing để không giật.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] `@types/three` cần thiết cho TS strict**
- **Found during:** Task 2
- **Issue:** `three@0.180.0` không ship declaration; `tsc --noEmit` lỗi import.
- **Fix:** thêm `@types/three@0.180.0` devDependency (DefinitelyTyped, version khớp).
- **Files modified:** `package.json`, `package-lock.json`
- **Verification:** `npx tsc --noEmit` sạch.
- **Committed in:** `611099ef`

**2. [Rule 3 - Blocking] Toolbar camera chặn phase tab ở 1280**
- **Found during:** Task 2 UAT Chrome
- **Issue:** `.ai-office-game__camera` đặt `right: 12px` nên nằm đè lên sidebar 300px; click "02 · Theo dõi" bị intercept.
- **Fix:** chuyển toolbar vào trong stage (`right: 312px`), riêng 375px giữ `bottom: 8px; right: 8px`.
- **Files modified:** `src/components/ai/aiOfficeGame.css`
- **Verification:** UAT click phase tab thành công, latency 43–64 ms.
- **Committed in:** `611099ef`

**3. [Rule 2 - Coordinator requirement] Camera mượt theo delta time**
- **Found during:** Task 2 (yêu cầu bổ sung D-07/D-08)
- **Issue:** prototype cộng góc trực tiếp trên keydown gây giật khi lặp phím.
- **Fix:** tích lũy intent, lerp `targetOffset` trong rAF với `dt` clamp 0.05; preset/drag dùng chung target; không allocation Vector3 mới trên path camera.
- **Files modified:** `src/components/ai/AIOfficeGame.tsx`
- **Verification:** UAT sample 11 bước easing liên tiếp, delta giảm dần 0.126→0.002, 8/8 phím đổi camera, typing unchanged.
- **Committed in:** `611099ef`

**4. [Rule 2 - Coordinator requirement] Logic nặng off render path**
- **Found during:** Task 2 (yêu cầu bổ sung async)
- **Issue:** derive/tool regex/ledger scan ban đầu chạy đồng bộ trong effect render.
- **Fix:** `useLiveQuery` async + `requestIdleCallback` (fallback timeout 0); UI tick 500ms riêng; render loop chỉ animation.
- **Files modified:** `src/components/ai/AIOfficeGame.tsx`
- **Verification:** UAT click latency 43 ms, FPS 60 trong khi agent chạy.
- **Committed in:** `611099ef`

**5. [Rule 1 - Bug] Progress/tool chain luôn 0 do snapshot sai**
- **Found during:** independent review sau UAT
- **Issue:** `progressOf()` tìm assignmentId trong `initials:state:progress`; task finished/localRuns bị `claimed` loại khỏi queue.
- **Fix:** metrics snapshot có `tasks: [{id, agent, state, progress}]`; `claimed` bỏ finished.
- **Committed in:** `6edc65f2`

**6. [Rule 2 - Review gap] UX final prototype chưa đầy đủ**
- **Found during:** independent review đối chiếu README + index-webgl.html
- **Issue:** thiếu FX state, minimap/giờ máy, NPC card, drag-drop, tool icon/done, result pop; camera còn W/S/Shift; reduced-motion freeze cả simulation.
- **Fix:** bổ sung全部 trong `AIOfficeGame.tsx/CSS`; camera Set phím + yawGoal/yawCurrent; tách `reducedMotion` khỏi progress simulation; listener change.
- **Committed in:** `6edc65f2`

**7. [Rule 3 - Blocking] Debug object thiếu `positions`**
- **Found during:** UAT sau patch
- **Issue:** `window.__aiOfficeGame.positions` undefined → `pageerror` lặp, minimap 0 dot.
- **Fix:** wire `positions`/`emitFx` vào Object.assign debug.
- **Committed in:** `6edc65f2`

**Total deviations:** 7 auto-fixed. Không scope creep, không đụng file isolation.

## Issues Encountered

- Lint repo có 1 lỗi pre-existing ngoài scope: `src/components/palette/__tests__/CommandPaletteModal.test.tsx:4` import `antd` trực tiếp. Không sửa (ngoài phạm vi plan).
- Build có cảnh báo chunk >500 KB và ineffective dynamic import — đặc tính repo hiện tại, không phải regression của task này.
- Roster ban đầu rỗng (DB local chưa có employee/lead) → game hiển thị 6 avatar fallback; UAT seed 2 row thật qua IndexedDB để chụp ảnh có roster.

## Verification

- `npx tsc --noEmit` — sạch (exit 0).
- `npm run lint` — 1 lỗi pre-existing ngoài scope (xem Issues); không lỗi trong file task này.
- `npx vitest run src/components/ai/__tests__/aiOfficeGameModel.test.ts --bail=1` — 10/10 xanh.
- `npx vite build` — exit 0, ~2.46 s; raw `three.module.js` + addons = 683.831 B (~668 KB) trước minify/tree-shake, nằm trong chunk `index-*.js`.
- Chrome thật `chromium.launch({ channel:'chrome', headless:true })`, không flag SwiftShader/ANGLE:
  - 375/768/1280 × light/dark: `overflow=0`, `pageerror=[]`, FPS 60 ở 5/6 cấu hình và 60 ở cấu hình còn lại sau warm-up.
  - Ảnh: `bva-375-light.png`, `bva-375-dark.png`, `bva-768-light.png`, `bva-768-dark.png`, `bva-1280-light.png`, `bva-1280-dark.png` trong thư mục quick task.
  - Camera final: giữ `d/a/ArrowRight/ArrowLeft` 1s sample 100ms → 4/4 smooth, max delta 0.99–1.90, `pageerror=[]`; W/S/Shift no-op (`wsIgnored=true`).
  - Typing: focus form → camera unchanged; focusin clear phím.
  - Easing: `yawGoal/yawCurrent` + dt clamp, unwrap góc; preset/drag vẫn mượt.
  - Mobile 375 light/dark: banner 51px, sidebar 220px, overflow 0, FPS 60; nút Giao việc disabled nền trong suốt (secondary).
  - Ảnh final: `bva-final-375-light.png`, `bva-final-375-dark.png`, `bva-final-1280-light.png`.
  - Minimap 2 dot real roster, tool icon/done, NPC card, drag-drop + result pop có mặt trong DOM.
  - Chat 💬 mở drawer, text `team` scope hiện; `chatOpened=true`.
  - Responsive under load: click phase tab trong khi scene chạy `43–64 ms`, FPS trước/sau đều 60.
  - Ghost text recheck sau `973f3ece`: Chrome 375 light/dark, đợi splash ẩn hẳn rồi DOM text scan + screenshot `bva-recheck2-375-light.png` / `bva-recheck2-375-dark.png`; không có `T01`, `STAY LOCAL`, `NO ASSIGNMENT`, `DONE / FAIL`; `pageerror=[]`, overflow 0. Kết luận: artifact của screenshot cũ, không phải lỗi UI.

## Follow-up 951666481/951666482 — bàn riêng, sitting, queue không chặn busy

### Desk ổn định theo agentId

- `deskForAgent(agentId, allAgentIds)` hash id → slot 0-4 hoặc ghế họp (slot 5), có collision resolve theo thứ tự id đã sort; đổi thứ tự roster/queue không đổi bàn. Derive không còn map `index % 5`.
- `seatForAgent(agentId)` trả `{pos, facing, deskX, deskZ}`; facing = `π` cho 4 bàn trên, `0` cho bàn dưới, ghế họp hướng vào `MEETING_CENTER`. `workFacingDot = 1` ở mọi góc camera.
- `destinationFor(category, desk)` giữ nguyên để tương thích API cũ, nhưng game dùng `seatForAgent` làm nguồn đích.

### Animation chain

- `idle roam → assign → walking(approach waypoint, carry) → sitting(ease hạ torso 1.02→0.72 / head 1.66→1.29, trượt có clamp MAXSTEP=0.016) → working(typing, keyboard) → finish(stand lùi 0.55) → idle`.
- `dampAngle` cộng dồn theo dt có wrap ±π; mọi yaw walking/sitting/working đi qua helper này. MAXSTEP đo được ≤ 0.067, không teleport.
- `BUSY = working|sitting|walking` chỉ mô tả animation; reduced-motion freeze pose với `sitPhase=1`, simulation vẫn chạy như cũ. Camera A/D/←/→ damping giữ nguyên.

### Queue follow-up, không clone

- Bỏ chặn assign theo busy: chọn/drag task vào bất kỳ agent, kể cả `sitting`. `isTaskTaken` chỉ chặn task đã có agent nhận hoặc đang nằm trong queue của agent nào đó.
- `followUps: Record<agentId, TaskOption[]>` lưu trên cùng 1 instance; khi task hiện tại finish, queue tự chạy tiếp `walking → sitting → working:typing`. Không clone agent, không ghi DB, bubble/tag vẫn decor (không LLM).
- HUD/banner hiện `n chạy · m xếp hàng · k xong`; roster/NPC card/tracking hiện số queue.
- Chat 💬 team scope vẫn mở drawer shell; game không đụng `AIChatContext`. Draft gợi ý `Tiếp tục <task>: ` để follow-up đi qua luồng chat team thật, không tạo role/agent giả trong game. Không tự sinh reply LLM trong bubble decor; reply xếp hàng do luồng chat team thật đảm nhiệm — điểm này nằm ngoài isolation của quick task này.

### Deviation bổ sung

- **[Rule 1 - Bug] Finish bị reset stand:** `finishRef` gọi `releaseSeat` rồi React `syncAgents` lại xoá `standFrom/standTo/act=rest`, làm agent không lùi khỏi ghế. Giữ nguyên chuyển động stand khi `act==='stand'` còn `standUntil` chưa hết; UAT đo lại sau fix.

### Test bổ sung

- `aiOfficeGameModel.test.ts` 16 test: 2+ agent cùng nhận việc → ghế riêng; đổi roster/queue không đổi bàn; agent khác bận không bị chiếm bàn; follow-up cho `working/sitting/walking` thành công, 1 instance; `isTaken` chặn task đã nhận.
- `window.__aiOfficeGame.agentPose(id)` trả `state/act/pos/seat/deskIndex/facing/fwd/toDesk/sitPhase/torsoY/headY/armX/legX/keyboard/papers/tool`; giữ `metrics/positions/emitFx/setCamera`.

## Verification vòng follow-up (Chrome thật)

- `npx tsc --noEmit` sạch; `npx vitest run src/components/ai/__tests__/aiOfficeGameModel.test.ts --bail=1` — 16/16 xanh; `npx vite build` exit 0.
- Chrome `chromium.launch({ channel:'chrome', headless:true })`, không flag SwiftShader/ANGLE. 4 góc `left/right/zoom/reset`: `states=[walking,sitting,working]`, `workFacingDot=1`, `onSeat=true`, `torsoY=0.72`, `headY=1.29`, `legX=[-0.42,-0.42]`, `maxStep=0.0646` (≤0.07), `fps=60`, `pageerror=[]`.
- Khung working riêng soi `agentPose('emp-alpha')`: `act=typing`, `keyboard=true`, `fwd=[0,-1]`, `toDesk=[0,-0.92]`, `sitPhase=1`, đúng ghế `[4.6,-0.18]`.
- Finish (`bva-finish-uat3.mjs`): `[4.6,-0.18] → [4.6,0.37]`, `back=0.55`, `act=stand` — lùi đúng 0.55 rồi mới idle/roam.
- Desk riêng: `emp-alpha` slot 3 ghế `[4.6,-0.18]`, `emp-beta` slot 1 ghế `[-1.2,-1.98]`, không trùng; đổi roster/queue có unit test khóa.
- Queue: giao thêm cho agent đang bận → HUD `3 chạy · 3 xếp hàng`, 1 instance, `isTaskTaken` chặn task đã nhận. UAT riêng (`bva-autonext-uat.mjs`): result card `✅ TASK-0 · emp-alpha · hoàn tất` xuất hiện rồi tracking `TASK-3 · AL · sitting` — task queued tự chạy tiếp trên cùng 1 agent, `errors=[]`.
- Script UAT nằm ở `/private/tmp/bva-final-uat3.mjs`, `/private/tmp/bva-keyboard-check.mjs`, `/private/tmp/bva-autonext-uat.mjs` — không commit. Ảnh then chốt nằm ở `/private/tmp/bva-final-shots/` — không commit.

## Synth review FIX (task-management-52)

| # | Finding | Trạng thái | Evidence |
|---|---------|------------|----------|
| 1 | `result-card' pop'` nháy đơn lạc | FIXED | source-level test + Chrome class `ai-office-game__result-card pop` |
| 2 | Ghế scene lệch derive (gọi `seatForAgent(id)` không rosterIds) | FIXED | `seatMapForAgents(rosterIds)` tính 1 lần, truyền scene + `agentPose`; test collision `agent-0`/`agent-6` và đổi thứ tự roster không đổi map |
| 3 | Sau finish UI mâu thuẫn | FIXED | `effectiveActive(agent, finished)` dùng chung scene/queue/track/claim; test finish consistency |
| 4 | Chat fallback `team:<employeeId>` sai | FIXED | `chatScopeForAgent(id, db.aiTeamMembers)`; có membership → `team:<teamId>`, không có → `global`; test phủ |
| 5 | Idle roam target tĩnh theo phase | FIXED | `idleRoamTarget(pos, phase, time)` đổi theo thời gian, clamp `[-6.8,6.8]×[-4.4,4.4]`; test target khác nhau |
| 6 | Rò rỉ listener matchMedia | FIXED | lưu `releaseMotionListener`, gọi trong `dispose`; source-level test |
| 7 | Idle badge dùng `runtime.idleLine` | FIXED | `bubbleText` đã dùng `idleLine`, giữ nguyên |
| 8 | Pose review/read nâng giấy, ẩn keyboard; talk gesture riêng | FIXED | `papers=true` cho `review/read/write`, `keyboard` chỉ cho `typing/write`, `talk` arm riêng |
| 9 | Copy "artifact sẵn sàng" | FIXED | đổi thành "kết quả mô phỏng (local)" |
| A | Status xếp hàng bị ẩn sau `setPhase('track')` | FIXED | track panel render `status.text`; UAT DOM kiểm tra sau assign busy |
| B | 375 banner/minimap chồng lấp, tab wrap | FIXED | CSS ≤480: banner `calc(100% - 116px)`, minimap 92×62 đưa xuống `bottom:44px`, tab `nowrap`; Chrome 375 đo overlap=false, tabsSameRow=true, overflow=0, FPS 60, errors=[] |

Test review: `aiOfficeGameReviewFix.test.ts` 6 test RED trước GREEN sau, cùng `aiOfficeGameModel.test.ts` → 22/22 xanh. `tsc --noEmit` sạch, `npm run lint` chỉ 1 lỗi pre-existing `CommandPaletteModal.test.tsx:4` (ngoài scope), `vite build` exit 0. Không sửa #13/#14/#15 (REJECTED).

Chrome UAT review fix (preview build, `channel:'chrome', headless:true`): 4 góc FPS 58.4–60, `pageerror=[]`; ghế alpha `[4.6,-0.18]` / beta `[-1.2,-1.98]` distinct; track status sau assign busy `Follow-up TASK-3 → AL: đang walking, xếp hàng (1) · 1 thể.`; chat beta fallback scope `global`, không leak `team:emp-beta`; result card class `ai-office-game__result-card pop`; 375 `overflow=0`, overlap=false, tabsSameRow=true, FPS 60.

## UX vòng 2 + collision-safe path (đợt 3)

| # | Cải tiến | Trạng thái | Ghi chú |
|---|----------|------------|---------|
| 1 | Onboarding 3 dòng, hiện 1 lần | DONE | key `taskmate-ai-office-onboard-v1`, try/catch localStorage, nút "Bắt đầu chơi" |
| 2 | `⚡ Giao nhanh` | DONE | `pickQuickAssignment` chọn task chưa nhận + agent rảnh, 1 click sang tab Theo dõi; flow tay giữ nguyên |
| 3 | Hover context NPC card | DONE | badge 3D/dòng roster `mouseenter/leave` đổi state event, card hiện role/state/tool/queue, rời chuột về agent đang chọn; không đụng rAF |
| 4 | Timeline 6 event | DONE | `appendTimelineEvent` cap 6, render trong tab Theo dõi theo event |
| 5 | Toast tối đa 3, tự xoá 3.2s | DONE | `toastBatch`, `role="status" aria-live="polite"`, CSS reduced-motion tắt animation; giữ status track từ fix A |
| 6 | Queue chip + HUD | DONE | chip `#1 <task>` trong tracking card, HUD `n chạy · m xếp hàng · k xong` |
| 7 | Focus F + phím 1/2/3 | DONE | `focusAgent` lerp camera, đồng bộ `yawGoal` để A/D không giật; bỏ qua khi typing |
| 8 | Accessibility | DONE | task/agent row `tabindex=0`, Enter/Space chọn, status aria-live, hint phím toolbar |
| P | Path tránh vật cản | DONE | `OFFICE_OBSTACLES`, `pointBlocked`, `segmentBlocked`, `findRoute` (visibility graph), `walkStep` clamp 0.016; áp cho walking/idle roam/stand/queue transition |
| W | Badge idle dùng `idleLine` | DONE | idle "uống cà phê ☕" thay vì "rảnh"; source-level test |
| N | `idleRoamTarget` bỏ qua `from` | DONE | dùng `from`, trả điểm an toàn nếu candidate nằm trong furniture |
| C | Banner 375 ellipsis | DONE | banner full-width, minimap đưa xuống `bottom:44px`; đo `bannerClipped=false` |

Test: RED trước GREEN cho `aiOfficeGameNav.test.ts` (5) và `aiOfficeGameUx.test.ts` (6); tổng scoped 33/33 xanh. `tsc --noEmit` sạch, `npm run lint` 1 lỗi pre-existing `CommandPaletteModal.test.tsx:4`, `vite build` exit 0. Không dependency mới, không LLM/bubble thật, không hardcode roster.

## Modal chat game + durable session (đợt 4)

- Game **không** gọi `openChat/openChatWithDraft/openChatAtTab`, không đụng `AIChatContext.isOpen` hay stripe phải. 💬 roster/badge/NPC card chỉ set `chatOpen`/`chatChannel` của game.
- Modal game riêng: 1 thread duy nhất, context ban đầu `global`, không tabs. Channel selector: từng agent hoặc `Văn phòng / Broadcast`; Clear theo channel hiện chọn; history tách theo channel (`chatHistory[channel]`), không lẫn broadcast vào thread riêng.
- Engine thật `streamChatCompletion` + `getNineRouterApiKey/Config`; không fake LLM. Broadcast system prompt liệt kê roster, reply gắn attribution tên/initials hiển thị. Không có API key trong máy UAT → modal hiện lỗi cấu hình, không sinh reply giả.
- Session `localRuns/followUps/finished/results` persist vào `db.settings` key `ai-office-game-session-v1` (encode/decode pure, hydrate một lần, debounce 250ms). Đóng/mở modal hoặc reload tab vẫn giữ tiến trình/result.
- Chrome UAT: 1 modal game, scope `emp-alpha`, right stripe `null`, `tabs=0`, context global, Clear broadcast về 0 không ảnh hưởng thread riêng, session persisted, FPS 59, `errors=[]`.
- Test: `encodeGameSession/decodeGameSession` RED trước GREEN; scoped 34/34 xanh; `tsc` sạch, lint 1 lỗi pre-existing, build exit 0.

## Review v3 FIX

| Finding | Trạng thái | Fix |
|---------|------------|-----|
| CRITICAL `findRoute` loại `from` khi nằm trong clearance | FIXED | `usable` luôn giữ from/to, adjacency từ from dùng `segmentBlockedSkippingStart`; test from-blocked khẳng định route[0]=from và các đoạn sau clear |
| CRITICAL `findRoute` dừng ở corner thay vì đích | FIXED | Dijkstra dùng `goalIdx = usable.length - 1` cho break/`dist`/rebuild path; 4 test assert `route.at(-1) === to` (normal/from-blocked/to-blocked/occupied); thêm free-space lattice |
| WARNING broadcast attribution gộp 1 reply | FIXED | `attributeBroadcastReply` tách thành từng turn có `agentId` thật, text gắn tên agent; test 2 recipient |
| WARNING hydrate catch không mark hydrated | FIXED | catch vẫn `hydratedRef.current=true`, save không bị bỏ qua; source-level test |
| NIT stand transition bỏ qua route | FIXED | `releaseSeat` tính `standPath` qua `findRoute` khi `standTo` blocked; stand đi theo path clamp |
| Teleport sitting→working khi seat map đổi giữa chừng | FIXED | `finishSit` chỉ snap khi còn ≤0.12; nếu xa hơn tiếp tục slide; UAT maxStep 0.064 |

Scoped tests 37/37; `tsc --noEmit` có lỗi từ file DOCX worker khác (`src/utils/fileExport.ts`, `src/utils/pptxExport.ts`) — không đụng; lint 1 lỗi pre-existing; build exit 0. Chrome UAT: overlap 0, maxStep 0.064, broadcast modal 1 thread, 375 overflow 0 / bannerClipped=false / overlap=false, FPS 60, `errors=[]`. Không có API key nên reply engine báo lỗi cấu hình trong modal — attribution test bằng hàm pure.

## Thiết kế chat modal v2 (sếp chốt)

| Ý | Trạng thái | Ghi chú |
|----|------------|---------|
| Badge đầu agent | DONE | giữ nguyên |
| Click agent → modal 1 thread | DONE | badge/roster/NPC mở đúng agent; SWITCH trong `<details>` (không tabs), Broadcast là 1 lựa chọn |
| Clear đầu modal | DONE | `clearChatHistoryOnly` chỉ xoá history channel hiện tại, không đụng task/result |
| Lịch sử task/result theo agent | DONE | tracking/result panel hiện per-agent; session lưu `db.settings` key riêng |
| Task/chat/process bền | DONE | session + history tách UI; đóng/mở modal không reset |
| Path vòng vật cản | DONE | giữ `findRoute` + fix CRITICAL from-blocked |
| Bỏ mobile/375 | DONE | chỉ đo desktop 1400/768 |
| Draft bền | DONE | `switchChatChannel` giữ nguyên draft khi đổi channel/đóng-mở |

Scoped tests 39/39, `tsc --noEmit` sạch (lỗi DOCX worker đã tự được worker fix), lint 1 lỗi pre-existing, build exit 0. Chrome desktop: Clear đầu modal, SWITCH · Alpha Dev, draft giữ qua switch + reopen, taskVisible=1, sessionHasTask=true, overflow 1400/768 = 0, FPS 58, `errors=[]`.

## Review v4 FIX

| Item | Trạng thái | Evidence |
|------|------------|----------|
| PERO findRoute 171–709ms | FIXED | static graph cache `STATIC_NAV_EDGES`, lattice 1.5 + dedupe theo `x,z`; đo 196ms → 3.4ms/route; test `navGraphStats` |
| Blocked destination fallback cắt vật cản | FIXED | `safeDestination` trả điểm approach an toàn, fallback `[from, bridge, goal]`; 3 repro test assert mọi segment clear |
| Agent kẹt/đi tại chỗ | FIXED | `advanceAlongPath` dùng chung walking/roam, mỗi tick tiến waypoint; test 3000 tick limit, Chrome `moved=true`, maxStep 0.048 |
| Idle rảnh đa dạng | DONE | `IDLE_ZONES` 7 khu vực có mục đích, `idleZoneTarget` đổi theo thời gian, luân phiên rest/read/chat/window/drink; test 60 tick coverage >5 zone, không blocked |
| Auto compact | DONE | `compactChatHistory(threshold=12)` giữ summary + 3 tin gần, chạy effect nền 600ms; Clear vẫn xoá history thuần, không đụng task/result |
| Clear history-only / draft / switch | DONE | giữ từ thiết kế v2, test 51/51 |

Scoped tests 51/51, `tsc --noEmit` sạch, build exit 0, lint 1 lỗi pre-existing. Chrome desktop: moved=true, maxStep 0.048, states walking/idle, FPS 59, `errors=[]`.

## Vòng cuối FIX (5 finding)

| Finding | Trạng thái | Evidence |
|---------|------------|----------|
| Cache adjacency chỉ dùng khi không occupied | FIXED | `cachedNavEdge` dùng static cache làm base, chỉ recompute cạnh chạm occupied; occupied 207ms → 25.85ms, no-occupied 3.71ms |
| `safeDestination` đứng gần tại chỗ / trả from | FIXED | scan ngược từ đích + fallback lattice node gần đích nhất; test tiến gần đích, mọi segment clear |
| Roam gán nhầm `runtime.pathIndex` | FIXED | chỉ cập nhật `roamIndex` |
| Compact lồng marker cũ | FIXED | lọc marker trước khi gom, truncate 1200 ký tự; test compact lặp chỉ 1 marker |
| Clear/draft/switch giữ nguyên | DONE | test 54/54 |

Scoped tests 54/54, tsc sạch, build exit 0, lint 1 lỗi pre-existing. Chrome desktop FPS 60, errors [], overflow 0.

## Isolation Check

- `git diff --name-only | grep -E 'AIPopoutView|AIChatContext|teamRunCoordinator|TeamWorkspace|aiOfficeRepo|telegram|standalone'` → trống.
- Không commit ảnh UAT, PLAN.md, STATE.md hay file `.planning/` khác trong commit code.

## User Setup Required

None — `three` bundle local, không CDN, không service ngoài.

## Next Phase Readiness

Tab game sẵn sàng dùng; rủi ro còn lại: roster thật đang rỗng trên máy UAT nên cần import AI staff qua UI trước khi thấy 6 nhân viên. Không blocker cho phase khác.

---
*Plan: 261129-bva*
*Completed: 2026-11-29*

## Review v6 FIX — CRITICAL occupied giữa segment

| Finding | Trạng thái | Evidence |
|---------|------------|----------|
| Cache static invalidation chỉ xét endpoint | FIXED | `cachedNavEdge` bỏ cache hoàn toàn khi có occupied; recompute theo point-to-segment. Perf occupied ~152ms, no-occupied ~3.7ms, threshold test 200ms |
| Repro `[-6,4] -> [6,4]` qua agent `[0,4]` | FIXED | first leg từ điểm nằm clearance tĩnh chỉ phải clear occupied; các leg sau clear tuyệt đối; thêm test assert riêng both cases |
| Repro `[-7.4,-4.9] -> [7.4,4.9]` qua `[-6.5,-1]` / `[-6.5,-0.5]` | FIXED | 2 repro test pass; route không cắt agent |
| `safeDestination` both-blocked trả from | FIXED | fallback lattice node gần đích nhất, test không trùng from |

Commit code: `178b62af`. Scoped tests 59/59 (4 file), `tsc --noEmit` sạch, `vite build` exit 0. Chrome thật channel=chrome, headless, không GPU flag: FPS 60, state walking/idle, pageerror rỗng. Console error duy nhất: `localhost:20128/v1/models` connection refused (LLM provider local không chạy, ngoài scope game). Preview tạm 4174, browser/context/port/temp đã đóng và xoá; không đụng dev server 5173 hay worker khác.

## UI V4 — object pass + camera pan (sếp duyệt)

| Item | Trạng thái | Evidence |
|------|------------|----------|
| Ghế xoay liền mạch | DONE | đệm 2 lớp bo, tựa lưng 2 đoạn + thành đỡ, tay vịn, trụ/cần nâng, đế 5 cánh + bánh xe, vệt tiếp xúc mờ; ghế khách 4 chân quanh bàn họp; seat logic cũ giữ nguyên |
| Object V2–V4 | DONE | bàn phụ, tủ thấp + 3 hộp, vali tay kéo/bánh xe, chậu cây, lịch bàn, đèn trần + chùm + vệt sáng, tranh, bể cá + 4 cá + 4 bọt + máy sục/ống/thức ăn/đèn nắp, cây lá thật, monitor nội dung, printer dây/ổ/nút/khe giấy, thảm/rèm/dây cáp/ổ cắm; static furniture merge theo material, culling cá khi camera xa >22 |
| 5 bàn theo role | DONE | Leader sổ/bút/đèn, BA sticky/ghi chú/giấy, Architect thước/blueprint/bút, Dev monitor phụ/chuột/giấy, QA sổ kiểm tra/tai nghe; audit chân đồ chạm sàn, dây monitor sau bàn không cắt bàn phím |
| Camera PAN | DONE | `mouseButtons.MIDDLE = THREE.MOUSE.PAN`, Shift+Arrow pan, `clampPanTarget` x[-7.2,7.2] z[-4.8,4.8], preset/F clamp, A/D + ←/→ vẫn xoay, mũi tên đơn không pan; hint/onboarding cập nhật |
| Obstacle / zone | DONE | +4 obstacle cho object mới, IDLE_ZONES 9 zone (thêm góc đọc/bể cá), route tới zone mới mọi segment clear; cache nav occupied giữ nguyên |
| Features cũ | GIỮ NGUYÊN | auto compact, modal chat 1 thread/Clear/Switch/global/attribution, session bền, badge idleLine, cache occupied — scoped 64/64 |

Commit code: `d57caa2e`. Pure test mới: `aiOfficeGameV4.test.ts` (5 test). Scoped tests 64/64 (5 file), `tsc --noEmit` sạch, `vite build` exit 0. `npm run lint`: 1 lỗi pre-existing tại `CommandPaletteModal.test.tsx` (import `antd` bị restrict, ngoài scope game). Chrome thật 1400/768, FPS 60, overflow 0, middle-drag đổi target, Shift+Arrow đạt clamp `[7.2, 4.8]`, phím `d` chỉ đổi camera/target giữ nguyên, object visible, pageerror rỗng; console error duy nhất là LLM provider local `localhost:20128` ngoài scope. Preview tạm 4174, browser/context/port/temp/ảnh UAT đã đóng/xoá; không đụng 5173 hay worker khác.

## UI V4 — gộp warning reviewer cuối

| Finding | Trạng thái | Evidence |
|---------|------------|----------|
| Reviewer 1: `controls.addEventListener('change', clampPan)` không bị gỡ trong dispose | FIXED | thêm `controls.removeEventListener('change', clampPan)` trong dispose; test source assert add/remove cặp nhau |
| Reviewer 1 (NIT): ghế khách góc `1.4` đẩy ghế vào clearance bàn phụ | FIXED | đổi góc `0.9`; toạ độ `[-4.02,5.18]` nằm trong phòng (`z<=5.2`), không chồng `rect(-3.1,3.72,1.2,0.75)`; không cần circle riêng vì table obstacle đã phủ |
| Reviewer 2: bể cá chưa có obstacle, route cắt qua kính | FIXED | thêm `rect(6.9,-1.0,1.5,0.62)`; test `from=[6.9,0] to=[6,-3]` xác nhận straight segment blocked, route đi vòng 10 điểm, mọi segment clear |

Commit code gộp: `fcce3ff0`. Scoped tests `aiOfficeGameNav.test.ts` + `aiOfficeGameV4.test.ts`: 30/30 pass. `tsc --noEmit` exit 0. Không push. Không đụng file isolation, DOCX/sketch/telegram/worker khác. Temp probe `/tmp/v4-tank-probe*.mjs`, `/tmp/v4-final-tests.log` đã xoá; không có browser/preview/port do tác vụ này mở.

## UI V5 — time-of-day / ambience / object mới

| Item | Trạng thái | Evidence |
|------|------------|----------|
| Time-of-day | DONE | `TIME_STOPS=[9,18,21]`, `timePhase/timeLabel/clockLabel` pure; nút `🌗 Giờ` + pill `🕘 hh:mm · phase`; fog/background, hemisphere/sun intensity + colour + sun position đổi theo giờ; `setHour` override không bị tick 60s ghi đè; night dùng nền `0x101a2e`, fog `13→31`, hemi `0.52`, sun `0.16+`, 3 đèn ấm cục bộ |
| Ambience + expression | DONE | 4 lá + 8 bụi culling theo camera/giờ, tắt khi reduced motion; chớp mắt, mày, miệng dùng scale/position/mouthOpen, không asset/morph |
| Object V5 | DONE | thư viện thấp sát tường, bảng KPI 4 ô `x=-1.8`, vách QA hẹp, quầy cà phê `z=1.9`, cây QA; tất cả `staticAdd`/merge material; `OFFICE_OBSTACLES` thêm 3 rim (19 tổng) |
| Camera + nav | DONE | preset `KPI` tuyệt đối `[-1.8,3.8,3.5] → [-1.8,3.35,-4.7]`, `screenSpacePanning=false`, `zoomSpeed=.85`, `rotateSpeed=.7`; middle-drag/Shift+Arrow/A/D/F/1-3 giữ nguyên; cache edge invalidate theo khoảng cách agent, không recompute toàn bộ |
| Features cũ | GIỮ NGUYÊN | ghế V4, bể cá obstacle, route CRITICAL occupied, chat modal/auto compact/session bền/idle zones — scoped 73/73 |

Commit code: `29394738` (V5), `70b13df1` (fix night reviewer 1). Pure test mới: `aiOfficeGameV5.test.ts` (7 test). Scoped tests 6 file: 73/73; `tsc --noEmit` exit 0; `vite build` exit 0; `npm run lint`: 1 lỗi pre-existing tại `CommandPaletteModal.test.tsx` (ngoài scope). Chrome thật `chromium.launch({ channel:'chrome', headless:true })`, 1400×768 + 768×900: FPS 60 cả 3 phase, `pageerror=[]`, overflow 0, `timeStates` = `09:00 Ban ngày / 18:00 Hoàng hôn / 21:00 Ban đêm`, `kpiCam=[-1.8,3.8,3.5,-1.8,3.35,-4.7]` chính xác; screenshot night nền xanh đậm rõ, vệt sáng ấm quanh bàn, vẫn đọc được bàn/ghế; day/dusk không regression; console error duy nhất là provider LLM local `localhost:20128` (ngoài scope). Preview 4174, browser/context/temp/log đã đóng/xoá; không đụng 5173 hay worker khác. Fresh preview không có employee/lead nên `positions()` rỗng — path không xuyên được assert bằng pure test V5, không phải lỗi runtime.

### Auto-fixed Issues

**1. [Rule 1 - Bug] V5 obstacles làm graph navigation bị split**
- **Found during:** pure route test sau khi thêm 3 obstacle
- **Issue:** `findRoute` rơi fallback `[from, goal]` với segment cắt vật cản; occupied recompute 4.7s
- **Fix:** dời thư viện sát tường (`x=-7.25`, chừa lối `x≈-6.6`), thu hẹp vách QA và dời quầy cà phê `z=1.9`; thêm 2 node corridor; `cachedNavEdge` chỉ recompute edge khi agent nằm trong `radius+clearance+0.08` của segment; threshold graph 250→280
- **Files modified:** `aiOfficeGameModel.ts`, `aiOfficeGameNav.test.ts`
- **Commit:** `29394738`

**2. [Rule 1 - Bug] debug `setHour` chỉ đổi scene, pill không đổi**
- **Found during:** Chrome UAT V5
- **Issue:** `window.__aiOfficeGame.setHour` gọi thẳng scene API, React state giữ giờ cũ
- **Fix:** scene dispatch event `ai-office-hour`, React listener set `manualHour`/`envHour`; đồng thời bỏ timer 5s ghi đè giờ manual (nguyên nhân pill nhảy về 14:00)
- **Files modified:** `AIOfficeGame.tsx`, `aiOfficeGameV5.test.ts`
- **Commit:** `29394738`, `70b13df1`

**3. [Rule 1 - Bug] Reviewer 1 V5: ban đêm phẳng như daylight filter**
- **Found during:** reviewer 1 re-review V5
- **Issue:** hemi/sun nền quá sáng, fog mỏng, không có nguồn sáng cục bộ nên night chỉ là tint xanh của daylight
- **Fix:** đổi palette night tối hơn, fog `13→31`, hemi `0.52`, sun `0.16+sunlight*0.06`, thêm 3 `PointLight` ấm chỉ bật night; hoisted `Vector3` ambience; `cycleTime` nhảy stop kế tiếp thay vì reset 9
- **Files modified:** `AIOfficeGame.tsx`, `aiOfficeGameV5.test.ts`
- **Commit:** `70b13df1`

**4. [Rule 1 - Bug] Finish task tự nhảy tab Kết quả**
- **Found during:** coordinator báo hành vi khó chịu
- **Issue:** `finishRef.current` gọi `setPhase('result')`, cướp tab đang xem của user
- **Fix:** bỏ `setPhase`, giữ toast/counter; result vẫn ghi history qua `recordFinishedResult`; thêm OS notification qua `sendDesktopNotification` với dedupe `(event, taskId, agentId)`, respect `browserNotificationsEnabled`/category timer, chỉ gửi khi window không focus; event done/blocked/needs-input
- **Files modified:** `AIOfficeGame.tsx`, `aiOfficeGameModel.ts`, `aiOfficeGameNotifications.ts`, `aiOfficeGameFinish.test.ts`, `aiOfficeGameNotifications.test.ts`
- **Commit:** `abc599ac`

**5. [Rule 1 - Bug] 2 warning reviewer sau fix finish/OS notification**
- **Found during:** reviewer 1 + reviewer 2 chốt fix `abc599ac`
- **Issue:** agent events dùng `enabledCategories.timer` (tắt Timer alert làm mất notification agent); nhánh `needs-input` trong `assignTask` chết vì `canAssign` luôn true
- **Fix:** thêm category `agentEvents` (optional, default true, fallback `timer` cho schema cũ) + checkbox UI "Sự kiện agent"; bỏ branch chết, gắn notification vào transition `runStatus='needs-input'` thật từ ledger qua `needsInputTransitions`
- **Files modified:** `AIOfficeGame.tsx`, `aiOfficeGameNotifications.ts`, `aiOfficeGameNotifications.test.ts`, `NotificationSettingsCard.tsx`, `notifications.ts`
- **Commit:** `afa1eeb2`

STATE.md có thay đổi từ worker khác nên không cập nhật trong tác vụ này; chỉ báo điều phối. V6 xếp hàng sau khi V5 chốt, brief hiện tại gồm: weather, name label tên đầy đủ (không che mặt, tool/progress xuống dòng), appearance deterministic theo agentId + nhân vật chibi-lite cute (head/body lớn hơn, mặt bo tròn, mắt to highlight, má hồng, tóc/phụ kiện bo góc, pastel hài hoà, gesture đi/ngồi/gõ mềm mại), phụ kiện random theo agentId từ pool `glasses/cap/badge/headphones/none` (tai nghe chỉ là 1 option, KHÔNG bắt buộc), phong cách riêng (casual/formal/developer/creative/sporty) tuỳ role + seed agentId, phụ kiện bo tròn không che mặt/badge tên, agent mới deterministic không phụ thuộc index cố định, `workstationForAgent` đa dạng theo role/seniority (1/2 màn hình, PC, laptop, bàn giám đốc), `appearanceForAgent(agentId)` đủ tổ hợp màu áo/quần/tóc, kiểu tóc, phụ kiện, style + gesture để các id nhận diện riêng (test >=N tổ hợp distinct, deterministic, không phụ thuộc index roster), `workstationForAgent(agentId, role, teamSize)` có fallback rõ nhưng vẫn hiển thị/di chuyển được, idle zone/camera/pan/culling giữ FPS ~60 (test walkStep không overlap furniture/agent khác); chia khu gọn rõ (neat zones): dãy bàn ngang thẳng lối vào, sofa nghỉ ngơi riêng, pantry riêng, khu họp/KPI riêng, lưu trữ/thư viện riêng; mỗi zone có ranh thị giác rõ (thảm/vách/màu nền nhẹ/bảng khu vực), agent đi lối chính không chồng đồ giữa các zone; cập nhật OBSTACLES/ROAM_ZONES/culling theo layout, Chrome UAT close-up + overview FPS ~60; OS notification và fix finish đã làm ở `abc599ac`, category riêng ở `afa1eeb2`.

Cập nhật brief mới nhất (điều phối, V6 vẫn TẠM DỪNG layout): "thiết kế góc văn phòng như ban đầu đẹp hơn" — KHÔNG dùng room 20×15 spacious V10; quay lại cảm giác GÓC/ROOM COMPACT ấm cúng ban đầu, target ~10 agent, room vừa phải, bàn/ghế thẳng hàng/lối spacing hợp lý. 20 agent chỉ là scale dự phòng, KHÔNG phải mặc định spacious quá đà. Áp có chọn lọc: zone gọn, item đẹp, cute chibi, badge tên, weather, path đúng; giữ tách team data/task riêng/chat/session/finish notification. Chờ sketch chốt bản "original cozy corner improved"/V12 + sếp duyệt rồi mới code layout. Lỗi sketch đang xử lý (mất bàn ghế/bể cá bay) phải được mockup mới duyệt trước khi code. Nhắc thêm: workstation random LAPTOP/PC theo agentId, deterministic, không đồng loạt 1 kiểu; leader vẫn bàn to hơn; ghế đặt GẦN BÀN, đúng tư thế ngồi (agent ngồi khớp seat/facing), không chèn/đè đồ, lối đi rõ; đủ ghế/không chồng/FPS ~60. Gộp cùng task source riêng + chat gate đã fix (không đụng lại). Đã revert mọi code layout V6 dở về HEAD; HEAD vẫn `b1d156d9`, không commit thêm.

Ranh giới V6 ưu tiên cao: GAME và AI CHAT TEAM là 2 tính năng tách biệt. Game KHÔNG đọc/ghi `aiTeamAssignments`/`aiTeamBatches`/`aiTeamRunRepo`/`teamRunCoordinator` hay chat/ledger team; task game có nguồn riêng (local/session hoặc repo riêng), chat game 1 thread global + auto compact, notification/result/task history lưu state riêng. Chỉ dùng chung AI engine/tools + roster employees/leads/memberships. Cần test assert isolation. Chưa triển khai V6.

### Fix game chat (ưu tiên cao, commit `d2d1342c`)

- **Vấn đề:** game chat gọi `streamChatCompletion` trần, chỉ có system prompt tự viết, không có tool/capability — agent trả lời sai "không có DB/credentials/mạng" dù Oracle connector đã cấu hình. Bubble hiện `agentId`, text thô, quá dài.
- **Fix:** thêm `aiOfficeGameChat.ts` dùng chung `getToolsForTurnWithRemote` (gate Oracle/SSH giống drawer) + `runAiOrchestratorLoop` (engine thật), capability prompt nói rõ Oracle `oracle_list_connections/oracle_query/oracle_describe` khi config sẵn; transcript vẫn do game sở hữu (1 thread/auto compact/Clear/Switch/draft), không đụng chat/ledger team. Bubble dùng `MarkdownContentRenderer`/`renderSafeMarkdown`, hiện tên + avatar theo roster, user/agent tách màu+căn, width ≤88%/440px, wrapping desktop.
- **Files:** `aiOfficeGameChat.ts` (mới), `AIOfficeGame.tsx`, `aiOfficeGame.css`, `__tests__/aiOfficeGameChat.test.ts` (mới).
- **Gate:** scoped AI Office 89/89 (tách lô do giới hạn output), tsc sạch, build exit 0, Chrome desktop modal 1280×820 FPS 60, pageerror rỗng; console chỉ có `ERR_CONNECTION_REFUSED` vì provider local không chạy trong môi trường này. Không có API key thật trong app nên không gửi LLM thật; capability được chứng minh bằng spy system prompt/tool payload, không fake response.
- **Commit:** `d2d1342c`. Preview tạm port 4181 đã dừng.

### Reviewer 1 warning — tool parity + mutation gate (`1806e997`)

- Bỏ `standaloneCapability:true`: game dùng full payload `getToolsForTurnWithRemote({effectiveAnalysisMode:true, hasRemoteTarget:false, oracleConfigReady, globalSshConfigReady})` như drawer thường (`query_tasks`, `get_item_details`, `query_notes`, …).
- Thêm `gameMutationCheck` truyền vào `onMutationCheck` của orchestrator: tool thay đổi dữ liệu bị từ chối rõ ràng, không tự chạy; read-only được phép. Đây là policy read-only có chủ đích của game chat, không phải thiếu gate.
- Test: full payload >30 tool + `query_tasks/get_item_details/query_notes`, gate chặn `create_task`, `onMutationCheck` được truyền vào loop. Scoped `aiOfficeGameChat.test.ts` 7/7 pass; tsc sạch. Không đụng file DOCX/worker khác.
- **Commit:** `1806e997`.

### Reviewer findings chốt (`261c1d85`)

- `gameMutationCheck` truyền `args` vào `isMutationTool(name, args)` — `manage_reminders`/`manage_note_attachments` với `action:'list'` là read-only, không bị chặn nhầm.
- Thêm game-owned deny-list chặn `generate_pptx`/`generate_image` (side effect export/write attachment) nằm ngoài `MUTATION_TOOLS` chung; KHÔNG sửa `isMutationTool` dùng chung.
- Scoped `aiOfficeGameChat.test.ts` 9/9 pass (2 case list allowed + 2 artifact denied), tsc sạch; không mở process/UAT mới.
- **Commit:** `261c1d85`.

Pre-existing ngoài scope: `tests/utils/desktopNotification.test.ts` và `tests/components/settings/NotificationSettingsCard.test.tsx` có 1 case mỗi kỳ vọng plugin `sendNotification` nhưng util hiện dùng custom `send_clickable_notification` (invoke) — không đụng trong tác vụ này.

### Brief V6 bổ sung — scale roster + tư thế ngồi (chờ mockup duyệt)

- Phát hiện gap hiện tại: `aiOfficeGameModel.ts:205` dùng `members.slice(0, 6)` → agent thứ 7 không bao giờ vào scene. Khi implement V6: `deriveGameView` không cắt cứng 6; target ~10 agent, phù hợp với hướng cozy compact; graceful fallback khi vượt capacity — hiện rõ thông báo/queue trong UI, không drop im lặng.
- `seatMapForAgents`/`seatForAgent`/`deskForAgent`/`OBSTACLES`/`ROAM_ZONES` phải scale theo roster thực tế: thêm 1 agent → thêm workstation, ghế, màn hình, appearance deterministic theo agentId; không chồng đồ, không vượt phòng. Test case 7 và 10 agent: `view.agents.length` đúng, seat/desk riêng, path/appearance ổn định; Chrome UAT nếu fixture sẵn.
- Lỗi trực quan mockup: agent KHÔNG ngồi TRÊN ghế mà dính/xuyên ghế. Khi implement sitting/working: pelvis/đùi nằm trên mặt đệm, thân không chìm vào tựa lưng, tay/chân khớp bàn; thêm test pose (agent-chair clearance) + Chrome góc nghiêng.
- Rule mới (sếp chốt): GIỮ NGUYÊN ĐÚNG 1 LEADER cho cả game lẫn AI staff. `deriveGameView`/roster clamp/validate leader về đúng 1: input 0/1/3 leader → view luôn đúng 1; fallback deterministic, rõ ràng, không crash; game KHÔNG tạo leader mới khi thêm agent. Leader có bàn director riêng; agent thường thêm seat/workstation/appearance/queue deterministic. Test: thêm 7→10 agent không tăng số leader; path/appearance/zone không chồng; Chrome UAT. Giữ tách dữ liệu game/team, task riêng, chat parity/gate đã chốt.
- Giữ nguyên: chưa code layout V12 khi chưa có mockup "original cozy corner improved" được duyệt; không hỏi interactive; commit riêng KHÔNG push; báo DONE để 2 reviewer review khi code xong.

## Self-Check: PASSED

- 11 file created/updated tồn tại trên disk.
- 17 commit hash tồn tại trong git history (thêm `29394738`, `70b13df1`, `abc599ac`, `afa1eeb2`, `d2d1342c`, `766e2e0d`, `1806e997`, `261c1d85`).
- Scoped test 83/83 sau fix warning reviewer, tsc sạch, build exit 0, isolation diff chỉ game + settings + SUMMARY.
- Chrome thật FPS 60, pageerror rỗng; console error duy nhất là LLM provider local `localhost:20128` ngoài scope.
