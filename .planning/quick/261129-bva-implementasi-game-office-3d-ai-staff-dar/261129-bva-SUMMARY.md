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

## Isolation Check

- `git diff --name-only | grep -E 'AIPopoutView|teamRunCoordinator|TeamWorkspace|aiOfficeRepo|telegram|standalone'` → trống.
- Không commit ảnh UAT, PLAN.md, STATE.md hay file `.planning/` khác trong commit code.

## User Setup Required

None — `three` bundle local, không CDN, không service ngoài.

## Next Phase Readiness

Tab game sẵn sàng dùng; rủi ro còn lại: roster thật đang rỗng trên máy UAT nên cần import AI staff qua UI trước khi thấy 6 nhân viên. Không blocker cho phase khác.

---
*Plan: 261129-bva*
*Completed: 2026-11-29*

## Self-Check: PASSED

- 5 file created/updated tồn tại trên disk.
- 4 commit hash tồn tại trong git history.
- Scoped test 10/10, tsc sạch, build exit 0, isolation diff trống.
- 5 commit hash tồn tại (thêm `6edc65f2`).
