---
phase: quick
plan: 261129-v3o
status: complete
date: 2026-11-29
---

# Office flow v3 — CEO → Leader → Agent

Bản chốt architect + UX cross-check SIGN-OFF v3. Implementation bám Hybrid C; KHÔNG rewrite backend, KHÔNG đụng layout 3D V14/sketch.

## Thay đổi

- `src/components/ai/aiOfficeGameModel.ts`: `deriveGameView` clamp deterministic về đúng 1 leader (createdAt+id), đưa `isLead/capability/skill` thật vào view; `pickQuickAssignment` chỉ target leader, không random idle, không fallback.
- `src/components/ai/aiOfficeGameChat.ts`: tool game-owned `office_roster` (read-only) dùng `executeToolFn` của orchestrator; prompt nêu rõ leader duy nhất, skill/capability thật, không đọc ledger team.
- `src/components/ai/aiOfficeGameFlow.ts` (mới): bridge `sendCeoCommand` — mọi command đi `coordinator.send()` qua `getOrCreateRun/peekRun`; `clearGameTeamTranscript` xoá CẢ `chatMessages` + `teamMessages` + cursor trong 1 transaction; `gameLeaderSkills` đọc skill thật.
- `src/components/ai/AIOfficeGame.tsx` + CSS: HUD Hybrid C (`N staff · nổi bật trạng thái đáng chú ý`, concurrency limit từ scheduler), right rail compact nút "Ủy quyền cho Leader" / "chờ rationale + duyệt", toast "Đã gửi leader · chưa dispatch", NeedInput tray phản hồi follow-up (không resume step/tool), roster filter/collapse, Clear xoá 2 projection.
- Test mới `aiOfficeGameFlowV3.test.ts`; cập nhật `aiOfficeGameUx.test.ts` theo rule leader-only.

## Gate

- Scoped Vitest: 6 file, 55/55 pass (KHÔNG chạy full suite).
- `npx tsc --noEmit` exit 0.
- `npx eslint` trên 6 file đổi: sạch. `npm run lint` toàn repo vẫn 1 lỗi pre-existing tại `CommandPaletteModal.test.tsx` (ngoài scope).
- `npx vite build` exit 0 (chỉ chunk-size warning vốn có).
- Chrome thật `channel:'chrome', headless:true`, preview tạm 4185, 1400×900: game mount, HUD + rail + delegate disabled khi chưa có leader, `overflow=0`, `fps=60`, `pageerror=[]`. Ảnh: `.planning/quick/261129-v3o-office-flow-v3-ceo-leader-delegate/v3o-1400.png` (UAT artifact, không commit code). Browser/context/port tạm đã đóng; không đụng 5173.

## Deliberate ceiling

- Scene vẫn render tối đa 6 agent; mở rộng seat/layout 7–10/20 thuộc V14 đang do sketch fix. Không copy layout có AABB overlap/`zoneDivider` chắn lối.
- `replyToId` đã có trong `teamEventLog` + coordinator; follow-up NeedInput đi theo `coordinator.send`, không resume step/tool đã commit. Audit diff durable + NeedInput durable là phase riêng.
- Không đụng `.planning/sketches/**`, `teamRunCoordinator.ts`, `teamTools.ts`, `aiOfficeRepo.ts`, `aiTeamRunRepo.ts`, DOCX/telegram worker files.

## Self-Check: PASSED

## Architect review — 2 major + nit FIXED

- M1: bỏ `HUD_SCHEDULER` local. Expose additive `getQueuedCount()` trên coordinator (`teamRunCoordinator.ts:411`, impl `:4610`, return `:4672`); HUD đọc `peekRun(db, flowContext.teamId)?.getRunningCount()/getQueuedCount()` (`AIOfficeGame.tsx:2030`). Test assert UI dùng runtime thật, không method tồn tại suông.
- M2: nút "⚡ Giao nhanh" đổi thành "Ủy quyền nhanh cho Leader" (`AIOfficeGame.tsx:2303`), gọi `delegateToLeader(command)` có taskId + rationale/chờ duyệt; KHÔNG còn gọi `assignTask` local overlay.
- Nit: UI `coordinator.send()` không nhận `replyToId` từ participant; đổi wording thành "correlation <assignmentId> · follow-up, không resume step" (`AIOfficeGame.tsx:548`), không hứa replyToId giả. Cần architect đổi wording chốt/nâng entrypoint ở phase sau nếu muốn replyToId thật.
- Gate sau fix: scoped 6 file 55/55, tsc exit 0, eslint 3 file đổi sạch, build exit 0, Chrome 1400×900 FPS 60, pageerror=[], overflow 0, ảnh `v3o-review-fix.png` (UAT artifact). Port 4186 tạm đã đóng, không đụng 5173.

## Code review CRITICAL FIX (clear transaction)

- `aiOfficeGameFlow.ts:73` tx `rw` scope thiếu `db.chatThreads` nhưng đọc `chatThreads.where('entityId')` → Dexie `NotFoundError`; local `setChatHistory({})` xoá trước, DB projections còn. Fix: thêm `db.chatThreads` vào store scope (`index scopeKey/entityId` có sẵn).
- Test runtime thật `aiOfficeGameFlowClear.test.ts`: fake-indexeddb + TaskPlannerDatabase, seed thread/message/route/cursor, assert xoá sạch team, giữ lại team khác (KHÔNG phải source-string).
- HUD không còn hardcode "giới hạn 12 concurrent"; số chạy/xếp hàng lấy từ coordinator runtime (xem M1).
- Gate: 3 file scoped 21/21, tsc sạch, eslint 2 file đổi sạch, build exit 0, Chrome 1400×900 FPS 60, overflow 0, pageerror=[], ảnh `v3o-clear-fix.png`. Port 4187 tạm đã đóng.

## Hybrid C review convergence — WIP chốt commit

- HUD: runtime-only `getRunningCount()/getQueuedCount()` từ coordinator, không fallback local; label 'chưa rõ' + 'chưa có phiên leader'.
- UI: 4 tab (tab 04 'Tất cả việc'), ⌘K palette theo ACTIVE TAB state, 4 lệnh, Escape/phase auto-close, reply-agent dùng `replyNeedInput` có `{replyToId, assignmentId}` thật, banner/HUD/camera tách hàng, camera 900 nằm trong stage, minimap ẩn ≤900, onboard ẩn mặc định + nút ?, clear transcript 2-step giữ `chatThreads` shell.
- NeedInput structured: SCHEMA_V32 additive, `AiTeamAssignment.needInputMessageId`, backup v15 strictObject optional field, repo `recordNeedInputQuestion` (không đổi status, không overwrite trong cùng attempt) + `clearNeedInputQuestion` sau reply success, coordinator wire-up khi agent gửi cho USER, UI tray/notable lọc theo field.
- Leader-only: `pickQuickAssignment` target leader, quick delegate gọi `delegateToLeader`, permission `can('user','dispatch')`, agent không dispatch.
- Chờ sếp review sau: threshold gap bàn-ghế; preset close camera cận cảnh riêng (hiện chưa có preset close trong code — không alias reset).
- Gate: scoped 6 file 49/49, tsc exit 0, build exit 0. Commit WIP KHÔNG push.

## Bubble regression fix (cross-check)

- `AIOfficeGame.tsx`: bubble text khởi tạo ngay当 tạo runtime (`💬 <idleLine>`), không đợi `setAction`; state đổi vẫn update qua `setAction`.
- Chrome 1280×800 seed 2 employees + 1 lead: 3/3 bubble visible có text (`💬 uống cà phê ☕`, `💬 giãn cơ`, `💬 đi loanh quanh`), pageerror=[]; ảnh `v3o-bubble-1280.png` (UAT artifact).
- Gate: scoped 6 file 49/49, tsc sạch, build exit 0. Commit riêng KHÔNG push.

## Chat modal focus (cross-check LOW)

- Mở modal focus thẳng composer (`chatComposerRef`), Escape đóng, focus restore về nút mở (`chatOpenerRef`), Tab trap trong dialog; spacing/copy không đổi.
- Chrome 1280×800: afterOpen `TEXTAREA:Nhắn cho agent hoặc Broadcast...`, afterEscape modal=false + active `BUTTON:ai-office-game__chat`, pageerror=[].
- Gate: scoped 6 file 49/49, tsc sạch, build exit 0. Port 4189 tạm đã đóng; commit riêng KHÔNG push.
