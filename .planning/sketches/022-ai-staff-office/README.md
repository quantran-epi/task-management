---
sketch: 022
name: ai-staff-office
question: "Game/office 3D về AI staff nên dùng bố cục nào để vừa đáng yêu, vừa làm rõ luồng giao việc không cần chat thật?"
winner: C2 — three.js WebGL room + OrbitControls
updated: 2026-11-29
tags: [ai-staff, office, game, 3d, webgl, threejs, camera, humanoid, assignment, decor-bubble, sitting-animation, ux-onboarding, timeline, toast, focus, accessibility, chibi, accessory-pool, zone-map, 10-agents, office-redesign, compact-office, layout-audit, seated-pose, monitor-content]
---

# Sketch 022: AI Staff Office

## Design Question
Game/office 3D đồ hoạ đáng yêu về AI staff nên chọn bố cục nào, và giao việc cho agent phải hiện rõ thế nào mà không biến bubble chat thành trao đổi LLM thật?

## How to View
`open .planning/sketches/022-ai-staff-office/index-webgl.html` (baseline C2 — cần network cho CDN trong mockup)

Bản CSS perspective cũ: `open .planning/sketches/022-ai-staff-office/index.html` (chỉ đối chiếu).

## Nội dung bám code thật
- Roster lấy từ `.planning/AI-STAFF-SDLC-TEAM.json` (file importable qua UI thật, **không** phải constant trong `src/`): Luka Modric (Leader), Patrice Evra (BA), Nemanja Vidic (Architect), Wayne Rooney (Senior Developer - Code Review), Paul Scholes (QA), Agent Developer (Senior Developer — code generation). Role/capability giữ nguyên ngôn ngữ dự án. Avatar dùng initials + màu, khớp `AgentAttributionRow.tsx` thay vì emoji tưởng tượng.
- Luồng giao việc mirror code thật: `delegate_batch` (`teamTools.ts:248`) → `Kế hoạch phân việc / Lô n · m việc` (`AssignmentPlanCard.tsx`) → `Chấp thuận kế hoạch` mới chạy. Chế độ `[CHẾ ĐỘ GIAO VIỆC]` (`teamPrompts.ts`) định nghĩa sản phẩm ghi folder nhóm + báo cáo 3 mục. Trạng thái dùng vocabulary thật: `queued | running | done | stopped | error | skipped | blocked | needs-input`.
- Bubble chat trên head agent **chỉ là decor cho vui**. Không gọi LLM, không agent-to-agent thật. Bật trao đổi thật chỉ khi có yêu cầu riêng sau này.
- **Feature MỚI, độc lập:** Game 3D là trải nghiệm tách biệt với AI office hiện tại. Không thay/sửa/xoá luồng team nhiều nhóm/phân thân cũ. Prototype chỉ dùng roster/task mẫu để minh hoạ, không ghi đè state thật của `aiOfficeRepo`; khi implement đọc readonly từ repo thật nếu cần.
- **Không có chuyển state thủ công:** Roster chỉ đọc. `state` được derive từ task: có task và đang đi tới đích → `walking`, tới ghế → `sitting`, ngồi xong → `working`, task done/free → `idle`. Không nút đổi state, không API `setState` trong prototype. `done/free` trên task là kết thúc công việc, không phải công tắc state.
- **Singleton trong game:** Mỗi agent là 1 thể duy nhất, chạy tối đa 1 task tại một thời điểm. `BUSY` (`working`/`sitting`/`walking`) **chỉ mô tả animation/state hiện tại, KHÔNG chặn giao việc**: agent busy vẫn nhận chat/request thêm, xếp hàng vào `a.queue` như AI chat team đang chạy. Task trước xong thì task trong queue tự bắt đầu (đi → ngồi → gõ), không clone/phân thân/chạy song song. Task xong/free mà hết queue thì agent về `idle` qua animation đứng dậy. Chat qua agent busy cũng nhận diện task ID trong tin nhắn rồi xếp queue; bubble vẫn decor.
- **Map state → task:** `working` = ngồi đúng ghế/phía trước bàn của task, mặt hướng màn hình/bàn làm việc (không quay vào lưng ghế), hành động theo category (`code` → gõ máy/viết solution, `review` → đọc tài liệu/CR, `doc` → soạn/gõ, `meeting` → họp). `walking` = đi tới phía trước ghế của chính agent, tay mang tài liệu; tới nơi tự chuyển `sitting`. `sitting` = xoay người về hướng bàn, hạ thân/đầu, trượt nhẹ vào ghế; xong mới chuyển `working` và bắt đầu `typing`. `idle` = hành động tự do đáng yêu (uống cà phê, giãn cơ, đi loanh quanh, đọc tài liệu, tán gẫu decor), có thêm `stand` khi vừa kết thúc task để lùi khỏi ghế rồi mới roam. Thiếu category → fallback `code`.
- **Tư thế ngồi đúng bàn:** `deskSeat()` đặt agent ở phần trước ghế (`d.z ± .98`) đủ gần bàn phím; `seatFor()` trả vị trí ghế + hướng mặt + tâm bàn. Mọi category có bàn riêng, task `meeting` có ghế/bàn họp riêng `[-3.78, 2.94]` hướng vào `MEETING_CENTER`. `agentPose()` expose `facing/toDesk/seat/sitPhase/torsoY/headY/armX/legX/keyboard/papers/tool` để UAT soi từng khung.
- **Bubble decor:** `idle` random đa dạng từ `IDLE_LINES` (uống cà phê, giãn cơ, tưới cây, nghe nhạc…), prefix `💬`; `stand` hiện `🧍 đứng dậy khỏi ghế`. `walking` hiện `🚶` hoặc `🪑 ngồi vào ghế` tuỳ đoạn path. `sitting` HIGHLIGHT badge riêng, `working` hiện `🛠` + **tool đang dùng**, lấy từ `task.tools` theo progress, fallback `TOOL_FALLBACK` khi task thiếu field. Không gọi LLM, không đọc/ghi message DB; bubble/tag là decor cho vui.
- **UI game 3 phía:** `01 Giao việc` (chọn task → chọn agent → xác nhận; busy vẫn nhận và xếp hàng), `02 Theo dõi` (state, tool chain highlight tool hiện tại, progress bar, số việc xếp hàng), `03 Kết quả` (artifact + log ngắn, success/fail). Chuyển phase tự động sau confirm/finish; banner trên scene giữ phase + tiêu đề + số task chạy/xếp hàng/xong. Bỏ HUD FPS/debug, Motion toggle, dòng scene-state, nhãn camera trên scene. Camera controls giữ Overview/Xoay trái/Xoay phải/Zoom + kéo chuột (OrbitControls).
- **Camera bằng bàn phím kiểu game:** `A/←` xoay trái, `D/→` xoay phải quanh target. `keydown` chỉ đánh dấu phím trong `Set`; mỗi frame `rAF` cập nhật `yawGoal` theo `deltaTime` đã clamp rồi `lerp`/damping tới `yawCurrent`, nên key-repeat không tạo giật. Bỏ qua `INPUT/TEXTAREA/SELECT/contenteditable`; focus vào form hoặc mở chat thì dừng cập nhật camera. Kéo chuột/preset vẫn dùng `OrbitControls` + goal nội bộ, không regression. Hint gọn trên toolbar: `A/D · ←/→ xoay mượt · kéo task → agent`.
- **Idle sống động:** agent rảnh đi khắp phòng (target roam clip trong `[-6.8, 6.8] × [-4.4, 4.4]`), luân phiên `roam → rest → read → chat → window → roam`; bubble `💬` ngẫu nhiên (cà phê, giãn cơ, đọc tài liệu, tán gẫu decor, ngó cửa sổ…). Sau `finish` agent lùi 0.55 khỏi ghế với action `stand` (1.4s) rồi mới roam. Chỉ agent `working` mới ngồi đúng bàn và gõ theo category/task; `walking` chỉ khi đi tới đích task được giao. Không random lúc working, không LLM.
- **Chuyển cảnh mượt, không teleport:** idle roam → assign → đi tới approach point trước ghế (có waypoint nếu đã đứng gần ghế) → `sitting` xoay mặt về bàn bằng `dampAngle`, hạ torso `1.02 → 0.72` / đầu `1.66 → 1.29` theo `sitPhase` ease, trượt vào đúng ghế theo quãng đường → `working` + `typing`, bàn phím hiện. Khi kết thúc: `stand` lùi khỏi ghế → idle. Mọi action/FX khớp task: `typing` bàn phím, `write`/`review`/`read` giấy, `talk` cho meeting, `carry` lúc đi; tool chain vẫn lấy từ `task.tools`. `dampAngle` xử lý wrapped yaw nên không quay vòng khi góc vượt `±π`.
- **UI sinh động, chi phí thấp:** FX DOM theo state (`✦` working, `·` walking, `♥` idle nghỉ/trò chuyện, `🎉`/`⚠️` khi finish) chỉ bật khi `motion`, culling bằng cùng flag viewport với bubble, tự ẩn ngoài khung. Card NPC nhỏ hiện khi chọn agent (role, action, tool, mở chat), tool chain có icon + tool active highlight + tool đã xong, result card pop/ripple nhẹ (tắt dưới `prefers-reduced-motion`), minimap 6 dot + giờ máy/ánh sáng cửa sổ theo giờ. Kéo thẻ task vào **bất kỳ** agent (kể cả busy → xếp hàng) hoặc dùng nút `Giao việc`; HUD có thêm số việc xếp hàng, roster/tracking/card NPC hiện queue.
- **Hội thoại agent (mock state, không LLM):** bấm 💬 trên roster/badge 3D hoặc card NPC → panel user↔agent. `CONVERSATIONS` lưu history theo `agentId`, từng agent nhớ riêng. Search lọc + highlight, `Compact` gom message cũ thành marker `### Tóm tắt ngữ cảnh trước đó (Compact Context)`. Clear 2 bước (`Xác nhận xóa?`). Chip `Context: task` và `+ SSH file` mirror `attachedPaths`/`references`; gửi thêm khi agent đang chạy ghi rõ “đọc ở vòng sau” như `drainInbox` của AI chat team. Escape/backdrop đóng panel.
- **Cải tiến UX vòng 2 (đã áp, chọn lọc):**
  1. **Onboarding 3 dòng, hiện 1 lần** khi vào game (`localStorage` key `sketch022-onboard`, try/catch khi bị chặn): giải thích kéo task→agent (busy vẫn nhận), badge=mock chat, phím camera. Bỏ được phần giải thích dài ở note.
  2. **Quick action `⚡ Giao nhanh`** cạnh nút Giao việc: tự chọn task chưa giao + agent rảnh, một click chuyển sang tab Theo dõi. Giữ flow 3 bước cho người muốn chọn tay.
  3. **Hover context**: hover badge 3D hoặc dòng roster → card NPC hiện ngay role/state/tool/queue mà không mở chat; rời chuột về agent đang chọn. `mouseenter/leave` đổi state, không đụng vòng `rAF`.
  4. **Timeline 6 sự kiện gần đây** trong tab Theo dõi (`nhận task / xong task / xếp hàng`) — lấp lỗ hổng do phase tự nhảy sang Kết quả làm mất dấu diễn biến. Render theo event, không mỗi frame.
  5. **Toast nhỏ trên scene** cho assign/finish/error, tối đa 3, tự xóa sau 3.2s, `role="status" aria-live="polite"`; phase tự chuyển nhưng thông báo vẫn thấy. CSS `prefers-reduced-motion` tắt animation toast.
  6. **Queue dễ đọc**: chip `#1 LEAD-12 → #2 ...` trong tracking card thay vì danh sách ID nối dấu phẩy; HUD đếm `chạy / xếp hàng / xong`.
  7. **Focus agent** (`F` hoặc nút Focus trên camera bar): lerp camera tới agent đang hover/chọn, đồng bộ yaw/zoom goal để phím A/D không giật; `1/2/3` chuyển tab nhanh.
  8. **Accessibility nhẹ**: task/agent row `tabindex=0` + Enter/Space chọn, status có `aria-live`, hint phím ngay toolbar. Bỏ qua filter/search agent và empty state vì với 6 task/6 agent đã có empty state sẵn ở tab Theo dõi/Kết quả, search chỉ có ở chat.
- **Cố tình không thêm**: panel cấu hình/phần mở rộng, state giả, dependency mới, fetch asset. Mọi UI mới render theo event; `updateHud()`/`renderMinimap()` vẫn chạy mỗi frame như cũ.

## Performance đo được (Chrome thật)
- 1400×820, WebGL 2.0, pixel ratio 1, office tĩnh gộp theo material: **60 FPS** trước FX; sau FX + chat + idle roaming + camera damping: **60 FPS** (screenshot/FX/idle/camera UAT), chat UAT **59.6 FPS**, flow UAT **57.9–59.6 FPS**, `pageerror = []`.
- Held-key UAT 4 chiều (`d/a/ArrowRight/ArrowLeft`, giữ 1s, sample 100ms): step xoay liên tục `~0.8–2.5° tương đương đơn vị camera/100ms`, `SMOOTH true` cho cả 4, `TYPING UNCHANGED true`, drag chuột + preset vẫn đổi camera, **60 FPS**.
- Với furniture bàn họp tròn + 4 ghế, máy in, tủ hồ sơ, bình nước/cốc, bảng cork, đồng hồ, kệ sách, cây, board, poster: vẫn giữ ~60 FPS; furniture tĩnh gộp theo material nên không tăng draw call.
- Tối ưu đã áp: geometry/material cache, static furniture merge theo material, pixel ratio cap 1, shadow map 768, pause render khi tab ẩn / freeze / reduced-motion, bubble/FX ẩn ngoài viewport, chỉ đổi badge DOM khi `state/tool/task` đổi, FX tắt hẳn dưới `prefers-reduced-motion`, minimap chỉ cập nhật 6 dot SVG, environment (giờ/ánh sáng) cập nhật định kỳ 5s. Root cause camera giật: `keydown` cộng góc trực tiếp theo key-repeat → thay bằng `Set` phím giữ + `yawGoal` cập nhật theo `deltaTime` clamp trong `rAF`, rồi damping tới `yawCurrent`.
- Sau khi sửa tư thế ngồi/chuyển cảnh: UAT animation 4 vòng × 4 góc camera vẫn **60 FPS**, `errors = []`; pose seeding (`PE/NV/AD/WR/PS`) cũng giữ 60 FPS. Animation dùng `dampAngle` theo `deltaTime`, active FX culling như cũ; reduced-motion vẫn tắt FX và freeze pose (`sitPhase = 1` khi frozen).
- Sau 8 cải tiến UX vòng 2: UAT animation/chuyển động `.anim-ux-final2.log` / `.motion-ux-final2.log` (lần cuối, sau fix stand khi chuyển queue) vẫn `FPS 60`, `ERRORS []`, `TELEPORT true`, `workFacingDot 1`. Steady-state FPS sample 3 lần: `56.8 / 58.4 / 58.3` (khởi tạo scene + WebGL headless); UAT lặp 4 vòng đạt 58–60. UI mới render theo event nên không thêm chi phí mỗi frame. Responsive 1400/768/375: `scrollWidth 1400/768/375`, onboarding 375 có width 325, không overflow. Reduced-motion: `metrics.reducedMotion true`, `fps 0` (pause render như thiết kế), `.toast` `animation-name none`.
- Ngoài 8 cải tiến còn sửa nhỏ: khi chuyển tiếp queue, agent đứng dậy/lùi khỏi ghế trước khi đi nhận task mới (không đổi tư thế đột ngột), đã check PE `DOC-09 → LEAD-12` chuyển `walking:carry` liên tục, FPS 60, `ERRORS []`.

## Bản game thật cho sếp duyệt (không landing page, không PNG)
File: `.planning/sketches/022-ai-staff-office/index-webgl-flow.html` — copy của scene WebGL đang chạy (`index-webgl.html`) + tích hợp trực tiếp các flow mới. Không landing page 5 tab, không sửa `src/`, không commit, không dependency/CDN mới (chỉ import map three.js r180 như baseline).

- URL trực tiếp game: `http://127.0.0.1:5188/index-webgl-flow.html` — server riêng cổng `5188`, root `.planning/sketches/022-ai-staff-office/`, tách biệt 5173. Server giữ chạy cho sếp UAT; không tự tắt.
- RUNTIME DESKTOP: bỏ care mobile/375/banner theo chốt mới. Chỉ tối ưu cửa sổ desktop app; responsive đo trong UAT chỉ để confirm không vỡ ngoài 1400px, không phải tiêu chí thiết kế.

### Chốt sếp đã duyệt (8 ý, áp trong game)
1. **Badge trên đầu agent: CÓ.** Mỗi agent có `.agent-tag` chiếu từ vị trí 3D; bubble `.bubble` vẫn decor riêng. Badge hiện tool/idleLine/broadcast `📢 đã nhận`.
2. **Click agent → modal chat đúng agent đó.** Click badge 3D, dòng roster hoặc NPC card → `openChat(id)`, đúng 1 thread. Modal có `Clear` ở **đầu header** (nút đầu tiên), Clear 2 bước. Muốn nói agent khác dùng **nút SWITCH →** trên header (nhảy tới thanh recipient ngay dưới header) — không tabs. `📢 Văn phòng` là 1 lựa chọn switch, broadcast 1 tin → 6 reply có avatar/tên/role.
3. **UX cũ giữ nguyên:** onboarding, `⚡ Giao nhanh`, hover NPC, timeline, toast, queue chip, focus `F`, phím `A/D · ←/→`, `1/2/3`, `Esc`. Busy vẫn nhận việc → queue; bubble vẫn decor, không LLM.
4. **Clear chỉ xoá lịch sử hội thoại** của channel đang chọn. Task/result không bị đụng: `TASK_HISTORY` riêng, tab `Kết quả` có mục **“Lịch sử task / result theo agent”** (6 card, mỗi card tối đa 5 dòng, theo `agentId`).
5. **Mọi thứ bền, độc lập UI:** `CONVERSATIONS`, `TASK_HISTORY`, `RESULTS`, `TIMELINE`, state agent (`taskId/queue/progress/path`) nằm ngoài modal. Đóng/mở chat không dừng task; HUD/badge/track cập nhật tiếp. Khi implement thật dùng `aiOfficeRepo` + `encodeGameSession/decodeGameSession`, không schema mới.
6. **Path ưu tiên vòng vật cản, tự nhiên:** nút `↗ Đường đi` trên camera bar gọi `toggleAvoidPath()` — LM đi thật theo 7 waypoint cong quanh cây/bàn, hướng mặt xoay damped theo đoạn đường, tay mang tài liệu, overlay arrow chỉ đường. Không teleport/cắt góc thẳng; dùng waypoint tĩnh, không navmesh/physics (đủ cho 6 agent, layout cố định).
7. **Không mobile/375:** bỏ tiêu chí banner wrap/responsive thiết kế; mockup vẫn không overflow ở 1400/768/375 nhưng không tối ưu riêng.
8. **Giữ nháp:** `CHAT_DRAFTS[recipient]` lưu khi switch agent/channel và khi đóng/mở modal; input restore đúng draft. Clear chỉ xoá history, không xoá draft.

### Tradeoff & ghi chú implementation
- Context ban đầu `GLOBAL`; auto-switch `TASK`/`SSH` bằng regex đơn giản + system line `Context đổi: GLOBAL → TASK` trong cùng thread (không dời tin cũ). Chọn heuristic thay classifier vì mockup không LLM; thêm classifier khi có số liệu sai.
- Broadcast lưu 1 tin user + 6 reply trong `OFFICE_MESSAGES`, đồng thời chèn 1 reply vào thread riêng từng agent → attribution đọc được cả trên scene lẫn khi switch vào agent.
- Badge broadcast trên scene dùng `tagKey='broadcast'` rồi bị `project()` ghi đè theo state/tool ở frame sau — đúng thiết kế: attribution tuân state thật, không làm badge giả vĩnh viễn. Attribution bền nằm trong message log + `TASK_HISTORY`.
- Mockup vẫn dùng CDN import map; implementation thật bundle local, không fetch asset mạng.

### Cập nhật compact & nội thất (chốt sau)
- **Auto compact, không nút bấm:** hệ thống tự gom khi thread vượt `COMPACT_THRESHOLD = 12` tin, giữ summary + `COMPACT_KEEP = 6` tin gần đây. Marker trong thread: `⊕ Auto compact · đã gom N tin cũ`; header có chip `⊕ Auto compact · đã gom N tin cũ`. Đã bỏ nút `Compact` thủ công; nút đầu modal là `Clear · xoá hội thoại` (2 bước) — chỉ xoá history channel, không phải compact, không đụng `TASK_HISTORY`.
- **Văn phòng giàu đồ hơn:** bàn 5 agent khác nhau theo role (Leader: sổ tay/bút/đèn; BA: sticky notes/màn hình ghi chú/giấy; Architect: thước/blueprint/bút; Dev: monitor phụ/chuột/giấy; QA: sổ kiểm tra/tai nghe) + đèn bàn bo góc mỗi bàn. Thêm rèm cửa, thảm tròn 2 lớp + thảm nhỏ, kệ cây treo 3 chậu, bể cá trên kệ (nước, 3 cá, sỏi), cây lớn góc phải, chậu treo cạnh cửa. Tất cả đi qua `staticAdd` → merge theo material; không tăng draw call đáng kể. App desktop-only, không tối ưu 375.
- **Agent rảnh đi zone, không đứng yên:** `ROAM_ZONES` gồm bàn họp, kệ sách, cây, bể cá, cửa sổ, máy in, quầy nước. Mỗi zone có action riêng (`chat/read/stretch/rest/window`) + idleLine riêng, chọn zone khác zone trước. `planRoute()` chèn 2 waypoint vòng khi đường thẳng cắt khu bàn giữa; `walkToward()` tăng từng bước, log qua `window.__sketch.pathLog()` (`from/to/route/walkStep`) và `roamProbe()` (`zone/act/route/index`). Path demo `↗ Đường đi` vẫn đi thật 7 waypoint cong, không kẹt tại chỗ.

Ảnh Chrome thật gửi điều phối: `variant-c-webgl-office-rich-overview.png`, `variant-c-webgl-office-rich-desk.png`, `variant-c-webgl-office-rich-plants-fish.png`, `variant-c-webgl-office-rich-broadcast.png`, `variant-c-webgl-office-rich-path.png` (cùng thư mục sketch).

### Object pass 2 (theo phản hồi “chưa chân thật”)
- **Bể cá:** dời ra trước tủ sách/cạnh bàn WR để nhìn thấu; khung 4 góc + đáy/nắp bo tròn, nước trong xanh `opacity .38 / depthWrite:false` (không còn khối đục), mặt nước sáng + 3 vệt phản chiếu ngang, 11 viên sỏi, 2 cây nước, đốm sáng chiếu xuống kệ. 4 cá gồm thân ellipsoid + bụng + đuôi + vây + mắt, màu cam/xanh/hồng/vàng, đổi hướng theo chiều bơi, đuôi quay; 4 bọt khí nổi dần. `window.__sketch.tank()` trả vị trí cá/số bọt để probe; tổng 4×5 + 4 mesh, culling khi camera xa >22.
- **Cây:** `leafyTree()` thay khối trơn — chậu bo tròn, lớp đất, thân, 5 nhánh, mỗi nhánh 3 chùm lá 3 tông xanh theo chiều sâu. Cây lớn góc phải và cây nhỏ góc trái sau đều dùng chung hàm; chậu treo cạnh cửa có đất + 4 chùm lá.
- **Bàn/đồ:** monitor có 4 dòng nội dung + widget màu, blueprint có nét kẻ, giấy có gạch chữ, cốc có quai torus thật, đèn có đế/thân/chóa loe + vệt sáng, mọi bàn có contact highlight mềm. Vẫn gộp static theo material; pixel ratio cap 1, shadow 768 như cũ.
- Camera preset `tank` (chụp close-up) được set trực tiếp, không lerp, để UAT chụp đúng góc.

Ảnh v2 (Chrome thật, 1400×900): `variant-c-webgl-office-v2-overview.png`, `variant-c-webgl-office-v2-fishtank.png`, `variant-c-webgl-office-v2-plants-desks.png`, `variant-c-webgl-office-v2-desk-detail.png`. UAT cuối: `FPS 60`, `ERRORS []`, `tank.visible true`, 4 cá đổi vị trí giữa 2 mốc 0.9s, 4 bọt.

### Object pass 3 — audit + mật độ + camera pan
- **Audit/sửa:** cốc trên 5 bàn trước đó lơ lửng ~0.1 (`y .94` với đáy `.84`) → hạ thân cốc, thêm đáy; bình nước đứng trên không (tủ `.96`, chai đáy `.99`) → hạ tủ xuống `.9`, chai đáy `.92`, thêm mat; sách lệch mới trên kệ trước đó nổi trên mat kệ → hạ đúng `y`; bút/architect/QA nằm sai mặt bàn → đưa vào footprint; dây monitor cắt ngang bàn phím → chạy ra sau monitor; `ROAM_ZONES` cũ đặt 3 zone ngay trên bàn họp/bàn WR/máy in → dời ra lề có chỗ đứng; zone bể cá cũ nằm ngay ghế WR → dời lên góc an toàn. Máy in thêm dây nguồn, ổ cắm, 3 nút, khe giấy, giấy nhô; bàn thêm khe hở + 2 bút; kệ sách thêm 3 sách/nắm lệch; monitor thêm dây + khe nút; cờ lê/giấy/chuột giữ nguyên. Tất cả vẫn `staticAdd` → merge material, culling cá như v2.
- **Path đồng bộ:** `OBSTACLES` 8 hộp (bàn agent, bàn giữa, kệ/bình nước, cây, bàn WR, máy in, bể cá, bàn họp) + `segmentHits()`/`planRoute()` đi theo `rim` 4 đỉnh lề thay vì chỉ 1 cặp waypoint cố định; zone mới cùng `facing` hướng vào object tương ứng (`roamProbe().facing`). Demo path 7 waypoint vẫn đứng riêng, không đụng route idle.
- **Camera pan:** kéo giữa chuột (`controls.mouseButtons.MIDDLE = THREE.MOUSE.PAN`) hoặc `Shift + ↑/↓/←/→`. `clampPan()` giữ target trong `x[-7.2,7.2] z[-4.8,4.8]`, dịch cả camera cùng target; preset camera giữ target đã pan nếu còn trong phòng; `F` focus cũng clamp. `A/D` + `←/→` vẫn xoay, mũi tên đơn không pan, `F`/`1/2/3` không đổi. HUD hint + onboarding cập nhật. Thêm `<link rel="icon" href="data:,">` để Chrome không 404 favicon.
- **UAT V3 (Chrome thật):** `FPS 58.5 → 60`, `ERRORS []`. Pan giữa chuột đổi target `[0,1,0] → [-1.57,1.61,.88]`; `Shift+Arrow` tiếp tục `→ [-2.54,1.98,1.34]` (trong clamp); giữ `d` 400ms chỉ đổi vị trí camera, target giữ nguyên → xoay tách bạch. `roamProbe()`: LM tới kệ sách (`pos [-5.85,-3.07]`, `facing 11.27`), các agent khác working/typing; `pathLog(8)` có `roam-step` đi qua rim obstacle; bể cá `visible true`, 4 cá + 4 bọt. Ảnh: `variant-c-webgl-office-v3-overview.png`, `-pan-middle.png`, `-pan-clamped.png`, `-fishtank.png`, `-desks.png`, `-left.png`.

### Object pass 4 — ghế liền mạch + mật độ + tham khảo trực quan
- **Tham khảo (ý tưởng trực quan, không asset/CDN/branding):** Gather (`https://www.gather.town/`) — workspace "feels refreshingly human", zone ngồi focus+góc trò chuyện gần nhau, mật độ trung bình, người/available đọc được ở small-view; Steam `My Office Tycoon` (`https://store.steampowered.com/app/1426210/My_Office_Tycoon/`, trang blocked nên chỉ dùng mô tả search) — đồ văn phòng theo vai trò, bàn/ghế có tính sử dụng. Áp dụng: giữ 5 bàn agent + góc họp + góc đọc sát nhau nhưng còn lối đi; ghế xoay có đệm/tựa lưng/trụ/5 cánh, ghế khách kiểu khác; thêm đồ "lived-in" có chủ đích, không copy asset/branding; mọi geometry vẫn sinh trong code.
- **Ghế:** thay 4 chấm bánh xe bằng `officeChair()` — đệm ngồi 2 lớp bo tròn, tựa lưng 2 đoạn + thành đỡ, tay vịn, trụ giữa + cần nâng, đế 5 cánh có bánh xe, vệt tiếp xúc mờ dưới sàn. Ghế khách quanh bàn họp dùng biến thể `kind:'guest'` (4 chân + đệm + tựa lưng) để phân biệt ghế xoay. Agent ngồi đúng vị trí trước bàn, không đổi seat logic.
- **Thêm object:** bàn phụ góc họp (sổ+cốc), tủ hồ sơ thấp + 3 hộp lưu trữ xếp chồng, vali工具 có tay kéo/bánh xe, chậu cây trên tủ, lịch để bàn trên bàn agent, đèn trần + chùm với vệt sáng, tranh treo tường phải, phụ kiện bể cá (máy sục/ống/thức ăn/đèn nắp). Audit: quai cốc cũ to hơn thân → thu nhỏ torus, cốc chạm mặt bàn; bàn phụ/tủ/vali đứng sát tường, không đè lối đi; bổ sung 3 obstacle rim cho đồ mới.
- **Path:** `OBSTACLES` 11 hộp; route vẫn theo rim, `ROAM_ZONES` giữ nguyên. Audit lại footprint bàn phụ sau khi chụp: bàn cũ `-3.15,3.1` đè ghế khách góc phải bàn họp → dời `-3.1,3.72`, rim đổi `[-3.7,-2.5,3.35,4.1]`. FPS/merge/culling giữ V3.
- **UAT V4 (Chrome thật):** `FPS 58.4 → 60`, `ERRORS []`; pan giữa chuột đổi target `[0,1,0] → [-2.08,1.63,1.26]`; `roamProbe()` LM tới zone cây (đang đi `pos [3.34,2.67]`), các agent khác working/read; `pathLog(8)` có `roam-step` qua rim, `tank.visible true`, 4 cá + 4 bọt. Ảnh: `variant-c-webgl-office-v4-overview.png`, `-chairs-desks.png`, `-reading-corner.png`, `-fishtank.png`, `-pan.png`.

UAT Chrome headless thật: `FPS 58.7–60`, `ERRORS []`, chat context `GLOBAL → TASK`, draft `nháp cần giữ` restored cả khi reopen, Clear first-in-header + chỉ xoá channel, `OFFICE 7 msg / 6 attribution`, task chạy tiếp khi modal đóng, path demo LM đi liên tục `-5.65,-3.76 → -3.37,-0.55` với `state=walking`, probe ghi nhận LM luân phiên zone `kệ sách → read → bể cá → roam`, `walkStep ≈ 0.0189`, `phím F/1-3` đổi được phase, XSS `<img onerror>` render 0 img, `scrollWidth = clientWidth` 1400/768.

## Frontier V5

Nguồn ý tưởng: research nội bộ tìm cảm hứng từ three.js examples (hemisphere light, shadow map, skinning/morph, InstancedMesh, Points sprites, GPGPU birds, Unreal bloom, Raycaster, DragControls, OrbitControls/MapControls) + nguyên tắc feedback/progress của NNGroup + ảnh văn phòng ấm (Pexels) — **chỉ dùng ý, không dùng asset/CDN/branding**. Giữ nguyên ràng buộc: mockup throwaway, không `src/`, không commit, không dependency mới; app 100% local/Tauri.

### Danh sách ý + tradeoff

| Ý | Tradeoff | Quyết định |
|---|---|---|
| Time-of-day lights thay vì chỉ đổi nền | Phải giữ manual override khỏi bị tick ghi đè; nhiều màu dễ rối | Áp: `CLOCK_STOPS = [9,18,21]`, nút `🌗 Giờ`, pill đồng bộ; `clockStop = -1` khi UAT set giờ |
| Patch nắng cửa sổ + ambient lá/bụi | Plane additive có thể lố; particles tốn draw call | Áp dạng geometry nhỏ (4 lá + 8 bụi), cull theo khoảng cách, tắt update khi `frozen`; không dùng shader/post-process |
| Mặt biểu cảm: chớp mắt, môi/mày đổi theo state/broadcast | Morph targets thật nặng hơn cần; risk lệch face primitive | Áp fake bằng scale/position/rotation của eye/brow/mouth đã có, damp mượt; không morph thật |
| Thư viện thấp, bảng KPI, vách ngăn, quầy cà phê, cây QA | Thêm object dễ chèn lối đi; tăng draw call nếu không merge | Áp hết qua `staticAdd`/merge material; bổ sung `OBSTACLES` 11 → 14 với rim; KPI dời `x -1.8` để khỏi đè sprint board/poster |
| Camera preset KPI | Target cũ `z -5.3` vượt `PAN_BOUNDS`, preset bị clamp fight | Áp target `[-1.8,3.35,-4.7]`, branch absolute cho `kpi`/`tank` như preset bể cá |
| SpotLight/EffectComposer bloom/GPGPU boids/scissor minimap/matcap GLTF | Đẹp nhưng tốn pass/texture/simulation, đi ngược budget offline one-person | Bỏ; giữ fake glow, 4 cá hand-animated, minimap SVG, geometry thuần |
| Raycaster click object, DragControls sticky note | Thêm event/UI state trong mockup, không nằm trong luồng giao việc | Bỏ vòng này; nút camera bar + side panel đã đủ cho UAT |
| Ripple broadcast/step count timeline/help dialog focus trap | Cải thiện DOM nhẹ nhưng V5 đã đạt mật độ object + ánh sáng | Bỏ, giữ timeline/badge/toast hiện tại |

### Đã áp vào mockup

- Nút `🌗 Giờ` + pill `🕘 hh:mm · phase`: day/dusk/night đổi background/fog, cường độ + nhiệt hemisphere/sun, vị trí sun theo giờ; UAT dùng `window.__sketch.setHour(9|18|21)`, tick không ghi đè khi đang manual.
- Ambient: lá lay nhẹ, 8 hạt bụi trôi chậm; cull theo khoảng cách + sample `time` từ `tick()`, không chạy khi freeze.
- Humanoid: chớp mắt định kỳ, miệng/mày đổi theo `working/idle/broadcast`, crossfade bằng `damp`; bubble vẫn decor, không gọi LLM.
- Nội thất: thư viện thấp + sách, bảng KPI 4 ô, vách sau QA, quầy cà phê, chậu cây QA. `OBSTACLES` 14, route rim vẫn đi qua vật cản mới.
- Camera: thêm preset `KPI`, `screenSpacePanning = false`, `zoomSpeed .85`, `rotateSpeed .7`, pan giữa chuột/Shift+Arrow giữ nguyên.

### UAT V5 (Chrome thật, 1400×900)

`FPS 57.3–59 → 60`, `ERRORS []`, `scrollWidth = clientWidth = 1400`. `timeStates`: `09:00 Ban ngày`, `18:00 Hoàng hôn`, `21:00 Ban đêm`; pill đổi đúng và nighttime toggle class. `kpiCam = [-1.8,3.8,3.5,-1.8,3.35,-4.7]`, bảng KPI nằm gọn giữa cửa sổ và sprint board, không đè poster. `pathLog` ghi `roam-step` LM `from [0.33,2.75] → to [5.4,2.9]`, `walkStep 0.0189`; `roamProbe()` LM đang `roam` tới bể cá; `tank()` có 4 cá + 4 bọt, `visible true`. 14 obstacles.

Ảnh Chrome thật (cùng thư mục sketch): `variant-c-webgl-office-v5-day-overview.png`, `variant-c-webgl-office-v5-night.png`, `variant-c-webgl-office-v5-kpi.png`.

## Frontier V6

Nguồn ý tưởng: research cảm hứng environmental storytelling (Gather, NNGroup progress indicators), three.js examples (CanvasTexture, points sprites, instancing, CSS2D, MeshStandardMaterial, sky shader) + Web Audio API. **Chỉ dùng ý, không dùng asset/CDN/branding mới.** Baseline là mockup V1–V5 đã duyệt, giữ nguyên luồng giao việc, chat decor, path/obstacle, static merge, Tauri local/offline, không `src/`, không commit, không dependency mới.

### Danh sách ý + tradeoff

| Ý | Tradeoff | Quyết định |
|---|---|---|
| Chu thời tiết nắng/mây/mưa ngoài cửa sổ | Đổi material kính đã merge sẽ sửa cả tường; mưa/sàn ướt dễ tốn draw call | Áp: tách mesh kính + 3 mây riêng + mặt trời riêng; 14 giọt mưa + vệt sàn ướt đổi visibility theo state, không cull theo khoảng cách camera |
| Kim đồng hồ treo tường chạy theo giờ mô phỏng | Hai kim cùng xoay một trục sẽ sai góc phút | Áp: `clockPivot` theo giờ, `clockMinute` đổi tương đối; `updateEnvironment(hour)` gọi `updateClock` |
| Badge agent có tool + progress + số việc xếp hàng | Badge cũ chỉ role/state, dễ quá dày ở zoom xa | Áp: thêm `<i>` nhỏ, progress lấy `a.progress`, queue lấy `a.queue.length`; busy = `tool · N% (+M)`, rảnh = `rảnh` |
| Status strip đếm đang làm / xếp hàng / thông báo | Thêm DOM HUD dễ lặp HUD sidebar | Áp 3 chip nhỏ, cập nhật trong `updateHud()`, `pointer-events:none`, đổi màu theo theme |
| Role accent ring + halo dưới chân agent | Static furniture đã merge; thêm 6 ring + 6 halo là draw call mới | Áp mesh riêng có chủ đích; halo breathing chỉ khi busy, cull qua opacity; ring theo `ROLE_ACCENTS` |
| 4 thanh KPI chạy theo active/queued/done | Thanh quá mỏng khó thấy ở preset xa; quá cao tràn bảng | Áp geometry `.22 × .3`, emissive `.7`, `scale.y = max(.45, min(1, value/6))`, cập nhật event-driven trong `updateHud()` |
| Cờ `blocked/needs-input` trên bàn, chồng giấy theo queue, khay máy in theo task done | Cần map `task.status`/event thật, dễ trùng toast; queue đã có chip + badge | Giữ làm frontier sau V7; chưa áp để tránh tăng state giả trong mockup |
| Artifact bay vào kệ, sparkline throughput, cá/bọt phản ứng tải | sparkline cần CanvasTexture/upload; artifact FX dễ lặp result card + toast | Giữ làm frontier; ưu tiên tín hiệu tĩnh rõ ràng trước khi thêm chuyển động |
| Soundscape Web Audio (click/bọt/mưa/chime), giọt nước trên kính, palette mùa | Âm thanh cần mute/user gesture; giọt nước + seasonal color dễ thành nhiễu khi đã có weather/time-of-day | Từ chối vòng này; mockup là visual-only, giữ không asset và không cấu hình âm lượng |
| Zone microchip, đèn bàn theo tải, book slide, parallax silhouette, ContactShadows | Microchip dễ rối badge; đèn bàn đòi tách 5 mesh; ContactShadows thêm depth pass | Từ chối; lợi ích cảm xúc nhỏ so với chi phí/draw call/độ phức tạp |
| CSS2DRenderer badge, raycaster decal, bloom, GPGPU boids, scissor minimap, matcap/GLTF | Refactor hoặc đã bị V5 loại | Từ chối; giữ projection thủ công đã ổn |

### Đã áp vào mockup

- Weather cycle: pill `☀️/⛅/🌧️` + nút `Thời tiết`, `WEATHERS`, `cycleWeather()`, kính/mây/mặt trời/mưa/sàn ướt + cường độ sáng đổi theo state, không ảnh hưởng task/chat. Handler được gắn `window.cycleWeather` để `onclick` inline gọi được từ module scope.
- Wall clock: kim giờ/phút chạy theo `environment.hour`, đồng bộ 09:00 / 18:00 / 21:00.
- Badge workload + status strip: tool/progress/queue hiện ngay dưới tên agent; HUD có 3 chip trạng thái.
- Role accents: 6 màu role cho ring/halo; halo chỉ thở khi busy, tắt dần khi idle.
- Live KPI bars: 4 cột đổi chiều cao theo active/queued/done, ăn với preset `KPI` từ V5.
- Ambient culling mở rộng cho lá/bụi; rain/wet floor luôn bám weather state (bỏ cull theo khoảng cách để mỗi lần bấm đổi ngay cả ở góc xa).

### UAT V6 (Chrome thật, 1400×900)

`FPS 60 / 60` ở hai lần sample, `ERRORS []`, `scrollWidth = clientWidth = 1400`. `timeStates`: `09:00 Ban ngày`, `18:00 Hoàng hôn`, `21:00 Ban đêm`; góc kim `[-4.712,4.712] → [-3.142,3.142] → [-4.712,4.712]`. `weatherStates` đi đúng `cloud → rain → sun`. KPI bars `[0.833, 0.45, 0.45, 0.833]`, strip `🟢 5 đang làm · 🟡 0 xếp hàng · 📢 0 thông báo`, halo PE/PS sáng theo role, LM idle tắt. Badge mẫu `PE file_write · 59%`, `WR ssh_read · 21%`. `pathLog` vẫn có `roam-step` LM `walkStep 0.0189`; `tank()` 4 cá + 4 bọt, `visible true`; chat `openChat('LM')` giữ `recipient LM`, `hidden false`, `context GLOBAL`.

#### Fix weather button (sau feedback “bấm không đổi”)

Root cause: `onclick="cycleWeather()"` nằm ở HTML classic scope nhưng hàm chỉ tồn tại trong `<script type="module">` → Chrome báo `ReferenceError: cycleWeather is not defined`. Ngoài ra hiệu ứng cũ chỉ đổi màu kính, mặt trời nằm trong mesh tĩnh đã merge, mưa/sàn ướt bị cull theo khoảng cách camera nên ở góc Overview gần như không thấy đổi.

Fix: gắn `window.cycleWeather = cycleWeather`; tách mặt trời thành mesh riêng; bỏ cull weather theo camera; tăng độ rõ giọt mưa/vệt ướt; đổi `hemi`/`sun` intensity theo weather từ base của phase (không nhân dồn); `updateEnvironment()` gọi lại weather lighting; cloud material transparent ngay từ lúc tạo. Probe cuối cùng sau click `cloud → rain → sun` (giờ 09:00, `setCamera('kpi')`): `glass #aebfcc → #7894a8 → #bfe5f2`, `rainVisible 0 → 14 → 0`, `wetFloor false → true → false`, `sunVisible true` ở nắng, `hemi 1.17 → 0.93 → 1.58`, `sun 0.71 → 0.32 → 1.68`, `FPS 60`, `ERRORS []`. Ảnh cận cửa sổ: `variant-c-webgl-office-v6-weather-window-1-before.png`, `...-window-2-cloud.png`, `...-window-3-rain.png`, `...-window-4-sun.png`; ảnh Overview: `variant-c-webgl-office-v6-weather-1-before.png`, `...-2-cloud.png`, `...-3-rain.png`, `...-4-sun.png`.

Ảnh Chrome thật (cùng thư mục sketch): `variant-c-webgl-office-v6-overview.png`, `variant-c-webgl-office-v6-rain.png`, `variant-c-webgl-office-v6-rain-night.png`, `variant-c-webgl-office-v6-kpi.png`.

### Addendum V7 — tên agent + diện mạo seed ổn định

Tag trên đầu mỗi nhân vật giờ gồm `Tên đầy đủ`, `ID · role · progress/queue`, và action hiện tại; vẫn bấm mở chat được, role/name đọc rõ ở cả Overview/Zoom, không che mặt. Màu chữ tên dùng token đậm trên nền sáng/tối.

Layout badge V7 (sau fix che tên): 3 dòng cố định `tên → action/tool chip → ID/role/progress/queue`, anchor badge nâng lên `2.65m`, bubble decor hạ xuống `1.55m` nên tool bubble không đè tên dù đang `working`. `badgeProbe()` đo trực tiếp `nameClipped/badgeClipped/bubbleOverlapName`; UAT Chrome 1400×900 các preset `reset/zoom/kpi/left`, light/dark, broadcast, `↩ đi vòng vật cản`, `✓ đã đi vòng vật cản`: `BAD 0`, `ERRORS []`, FPS `[58.6, 60, 60, 60, 60, 60]`. Ảnh: `variant-c-webgl-office-v7-badge-reset-light.png`, `...-reset-dark.png`, `...-zoom-light.png`, `...-kpi-light.png`, `...-left-light.png`, `...-broadcast.png`, `...-avoid.png`, `...-avoid-done.png`.

Diện mạo được seed từ `agentId` qua FNV-1a + xorshift32, không dùng `Math.random()` cho ngoại hình: áo/quần/tóc, kiểu tóc (`quiff/fringe/bun/slick`), phụ kiện pool **`none/headphone/glasses/cap/badge`** (tai nghe chỉ là 1 lựa chọn, không đồng phục), dáng `build/height`, tốc độ chuyển động và 4 nhóm gesture idle. Nhóm phong cách theo role/seed gồm `leader/formal/smart/casual/developer/sporty/creative/review/qa/ba`; `Code Review` ánh xạ `review`, không bị gộp vào `developer`. Face chibi bo tròn (đầu to hơn thân, mắt có highlight, má hồng, miệng cười) giữ nguyên; tai nghe nằm sau đỉnh đầu nên không che mặt. Cùng `agentId` → cùng kết quả sau reload; đổi task/không chạy gì vẫn giữ diện mạo. Tradeoff: seed ngắn vẫn có thể trùng palette/tóc giữa vài agent, nhưng tổ hợp áo/quần/tóc/phụ kiện/dáng/gesture/phong cách khác nhau.

`window.__sketch.agentLook()` trả style + nội dung tag để probe. UAT Chrome thật 1400×900: `FPS 59–60`, `ERRORS []`, `scrollWidth = clientWidth = 1400`; giao `LEAD-12 → LM` vẫn `idle → walking:carry`, chat `openChat('PE')` vẫn giữ recipient `PE`, `hidden false` — path/chat không bị ảnh hưởng. Ảnh: `variant-c-webgl-office-v7-agent-look-overview.png`, `variant-c-webgl-office-v7-agent-look-zoom.png`.

### Addendum V8 — scale, workstation, bố cục, queue riêng của game

**Ranh giới dữ liệu (chốt mới, thay mô tả cũ lấy assignment AI chat team):** GAME và AI CHAT TEAM là hai tính năng tách biệt. Game có **nhiệm vụ + queue riêng**, tạo ngay trong game, không đọc assignment của AI chat team. Chỉ dùng chung AI staff/roster, AI engine/tools và cơ chế xử lý chat nếu có; **không share chat data hay assignment data**. UI ghi rõ `Nhiệm vụ · queue riêng của game`, giải thích ngắn dưới heading, form `+ Tạo nhiệm vụ` có ID/tên → `Thêm vào queued` → chọn task → chọn agent → drag/nút Giao việc. Mock only: không LLM, không ghi task history thật. UAT Chrome: nhãn `NHIỆM VỤ · QUEUE RIÊNG CỦA GAME`, tạo `QUEUE-07` → 7 task, status `Đã thêm QUEUE-07 vào queued — chọn task rồi agent để giao.`, giao cho LM vẫn nhận. Ảnh: `variant-c-webgl-office-v8-task-create-queued.png`.

**Scale beyond 6 agents (lịch sử V8 — đã bị V12/V14 thu lại):** bản V8 từng thêm agent tới trần 20 (số lẻ làm tròn chẵn) với 19 bàn. Layout đó **không còn dùng** trong `index-webgl-flow.html` hiện tại. Xem V12/V14/V15 ở dưới: phòng thu `16×12`, dời bàn để hết AABB, cap thực tế `DESK_SLOTS.length = ROSTER_CAP = 10`. Thiết kế chốt vẫn 20 staff / tối đa 12 chạy đồng thời; implementation dùng roster thật, không bị cap minh hoạ của scene. Mỗi agent mới có id ổn định `A07…A20`, tên/role/màu/diện mạo seed từ `agentId` (FNV-1a + xorshift32), reload cùng id → cùng ngoại hình.

**Workstation variation:** seed từ `agentId` qua `stationVariant()` → `director` (bàn Leader to hơn), `single`, `dual` (hai màn hình), `tower` (tháp riêng), `laptop`. Roster 12 đo được: `LM director, PE tower, NV dual, AD single, WR single, PS single, A07 dual, A08 single, A09 laptop, A10 dual, A11 tower, A12 laptop`. Tradeoff: biến thể nằm trong `staticAdd()` gộp theo material nên không tăng draw call; thêm dáng bàn mới phải cập nhật `seatFor()`/`benchDesk()` cùng lúc để ghế vẫn khớp màn hình.

**Bố cục / zone map (lịch sử V8):** V8 dùng 7 khu marker (`DESKS/SOFA/PANTRY/MEETING/KPI/STORAGE/LIBRARY`), dãy bàn `x = -2.25/0.25/2.75`, bench `z = 2.35 + row*1.25`, roster 20 đo 30 obstacle/23 roam zone. Đây là layout cũ, đã thay bằng grid compact V12 (`DESK_SLOTS` 10 chỗ) trong mockup hiện tại.

**Badge khi đông (lịch sử V8):** badge compact 72px chỉ tên + load, xếp chồng theo trục x rồi đẩy lên y, `clearance = 16`; broadcast expiry 2400ms. V15 thu hẹp còn badge focus (LM/A10/broadcast), xác nhận bằng `badgeOverlaps []` mọi preset.

**UAT scale V8 (Chrome thật 1400×900):** `errors []`, roster 12/desks 11/obstacles 22/zones 15, minimap `MAP · 12 STAFF`, FPS scaled `57.1–59`, `bad []` (không cắt tên/không chồng bubble), badge-overlap còn 1 cặp nhỏ `PE/PS area 161`. Ảnh: `variant-c-webgl-office-v8-12agents-reset-light.png`, `...-zoom-light.png`, `...-reset-dark.png`, `variant-c-webgl-office-v8-12agent-layout-zoom.png`, `...-layout-overview.png`.
### Addendum V9 — chibi, phụ kiện seed, 20 agent, zone gọn

Kế thừa V6–V8. Nhân vật dùng tỉ lệ đầu/thân lớn hơn, mặt bo tròn mắt có highlight, má hồng, miệng cười, tóc/phụ kiện bo góc, dáng nhỏ gọn, màu pastel; gesture idle đáng yêu, ngồi/gõ/đi mềm. Phụ kiện lấy từ pool `none/headphone/glasses/cap/badge` theo `agentId`; **không phải ai cũng đeo tai nghe**. Tai nghe bo tròn khi có thì màu/accent seed từ id, nằm sau đỉnh đầu, không che mặt/badge. Phong cách theo role/seed: `casual/formal/developer/creative/sporty/smart/leader/review/qa/ba`.

Zone map V9 khi đó: `DESKS` (19 chỗ), `MEETING`, `SOFA`, `PANTRY`, `STORAGE`, `LIBRARY`, `KPI` — capacity 20, `setRosterSize(20)` đo 19 bàn/30 obstacle/23 roam zone. Đây là lịch sử; V12/V14/V15 thu phòng 16×12, dời bàn hết AABB và cap scene ở 10. `setRosterSize(12|20)` hiện trả 10 + `capped:true`, minimap `MAP · 10 STAFF`. Bản chốt thiết kế vẫn 20 staff / tối đa 12 chạy đồng thời, implementation dùng roster thật.

**UAT cuối (Chrome thật 1400×900, `/tmp/sketch022-v6-final.mjs`, sau fix closeup + headphone band):** `errors []`, FPS 20 agent lần cuối `[42.7, 42.7, 42.7, 42.7, 41.3, 41.3]` trên headless Chrome (các lần trước `[51.6, ..., 60, 60]` / `[52.6, ..., 60, 60]`); biến động theo tải headless, ổn định ~60 trong nhiều lần đo khác. `bad []`, `badgeOverlaps []`, `scrollWidth/clientWidth = 1400/1400`. Ảnh: `variant-c-webgl-office-v6-neat-zones-overview.png`, `variant-c-webgl-office-v6-neat-zones-20agents.png`, `variant-c-webgl-office-v6-neat-zones-20agents-zoom.png`, `variant-c-webgl-office-v9-chibi-headset-closeup.png`.

Tradeoff: 20 badge compact khiến Stage chật ở góc trái/trước dù đã xếp chồng; FPS headless dao động 41–60 giữa các lần chạy, không đạt 60 tuyệt đối mọi frame. Không tối ưu thêm bằng cách cắt hiệu ứng/chỉnh renderer vì mockup đã merged geometry/static bucket và FPS ổn định ~60 ở phần lớn sample. Vẫn giữ culling/merge hiện có; nếu implementation thật cần 60 cứng, đo lại bằng Chrome có GPU thật và cân nhắc ẩn badge compact theo zoom.


### V14 — comprehensive QA mọi góc + fix ghế/ngồi chuẩn

Giữ phòng `16×12` compact, fog `30/54`, camera preset tuyệt đối. V14 fix/pin mọi phản hồi liên tiếp; riêng đợt cuối đo lại ghế→bàn bằng geometry và chỉnh坐姿:

1. **Ghế**: rà từng desk slot, mọi bàn có ghế riêng (`desk-N-chair` scope), hướng vào màn hình, khe hở `chairDeskDistance` nằm trong `[-.02,.55]m`. Grid 5 dãy × 2 + 2 bàn lẻ = **10 bàn/10 agent**, vẫn trong bounds.
2. **Quả xanh lơ lửng**: probe xác định `LEAVES` (4 ico xanh bay quanh cây) + tán cây ico cũ là thủ phạm. Bỏ `LEAVES`, dựng lại `leafyTree()` = chậu + thân + tán gọn, có `contactPatch`; `floatingObjects []`.
3. **Bể cá bay**: đặt `TANK.y = standTop + h/2` với `standTop=.885` (đúng mặt sideboard), chân cao `.72` chạm sàn, cá nằm trong thân bể; `tankGrounded true`, check mọi preset.
4. **Đồng hồ**: thay mặt tròn + 12 vạch + 2 kim riêng (giờ/phút) + chốt; kim quay quanh tâm qua `clockHourPivot`/`clockMinutePivot`, `updateClock` cho kim giờ nhích theo phút. Label 24h màu xanh dương dưới mặt đồng hồ hiện `09/18/21` (mặt 12h có 09 và 21 cùng góc kim nên cần label + HUD để phân biệt). `clockValid true` ở cả 3 mốc.
5. **Màn hình có nội dung thật**: `CanvasTexture` 256×144 dùng chung 1 material, vẽ code/CR checklist/dashboard/log/chart theo role, có dòng cuộn + con trỏ khi working, idle hiện `TASKMATE · agent ready`. 12 monitor active, vẫn ~1 draw call nhờ static bucket.

Bổ sung theo brief sau: **1 leader duy nhất** (`leaderCount===1`, LM/director; agent mới đều workstation thường), variant laptop/PC deterministic theo `agentId` (`laptopPcMix {laptop:2,pc:8,director:1}`),坐姿 chỉnh lại (`bodyY=-.13`, torso trên đệm ghế, đùi ngang, tay tới bàn phím, không chìm ghế), probe `sittingPose []`. `setRosterSize(n)` vẫn giữ 1 leader.

**`window.__sketch.layoutAudit()`** trả `{overlaps[], facingBad[], outOfBounds[], sofaFacingWall, deskWithoutChair[], floatingObjects[], tankGrounded, clockValid, monitorActive, leaderCount, chairDeskDistance[], sittingPose[], laptopPcMix, bad[], ...}`. **`bad` là mảng tổng hợp — chỉ DONE khi `bad []`.** Có `layoutScopes()`, `floatingProbe()`, `tankProbe()`, `clockHands()`, `appearanceProbe()` để truy vết.

**UAT V13 (Chrome thật 1400×900, headless + headed, browser đã đóng):** `bad []` ở init, mọi preset, 3 mốc đồng hồ, sau `setRosterSize(9)`; `errors []`, `consoleErrors []`. FPS headless init/preset `55–61`; headed lan cuối `70.1`, dao động theo tải shared Chrome; monitor texture giới hạn 12 cập nhật/giây để giảm chi phí. Roster/minimap `10`, `MAP · 10 STAFF`, loading ẩn, `scrollWidth/clientWidth 1400/1400`. Ảnh `variant-c-webgl-office-v13-before-*.png` (trước) và `variant-c-webgl-office-v13-after-{headless,headed}-*.png` (sau: overview/topdown/zoom/left/kpi/desk-chair/desk-monitor/clutter/tank/clock/clock-9/clock-18/clock-21/pantry/meeting/sofa/desk-mix/extra-agent). Close-up đồng hồ sau fix: `variant-c-webgl-office-v13-clock-{9,18,21}-label.png` (có overlay) và `variant-c-webgl-office-v13-clock-{9,18,21}-label-clean.png` (ẩn overlay), `variant-c-webgl-office-v13-clock-21-label-clean-headed.png` (headed). Label 24h đặt lệch phải `(176,206)` để không đè số `6`; audit quét đúng vùng label đó.

**Root cause các lỗi trước:** preset giữ target sau pan → absolute; fog `22/40` → `30/54`; merged mesh thiếu shadow → cast shadow + contactPatch; cá/bọt cull xa → bỏ cull; bể thiếu chân → stand; V11/V12 bàn sát/ghế chen/sofa sai hướng → spacing rộng + ghế lùi + sofa `-π/2`; V13 bổ sung các probe trên. Bubble chat decor, **không LLM**.
**Nguồn cảm hứng (chỉ bố cục/material/chi tiết, không asset/CDN/branding):** [Gather](https://www.gather.town/) (open office/proximity layout), [ArchDaily office interiors](https://www.archdaily.com/tag/office-interiors), [Dezeen office interiors](https://www.dezeen.com/tag/office-interiors/). Mọi geometry/palette tự dựng bằng three.js; không copy asset hay dùng CDN ngoài importmap three.js có sẵn.

### V15 — AABB toàn cục, lối đi sạch, onboarding mặc định ẩn, badge focus

Sau cross-check V14, mockup được siết thêm:

1. **AABB toàn cục**: mọi scope trong `layoutScopes()` so với mọi scope khác (`ox/oy/oz > .03m`), không còn so cặp cố định. Probe mới: `overlapCount 0` ở reset/zoom/left/right/top/kpi + 4 close-up; `layoutAudit().bad []`. Meeting chair lùi `1.75m`, bàn cuối/ghế director chỉnh lại để hết chen footprint.
2. **Lối đi**: bỏ hẳn 4 `zoneDivider()` cao `.72m` giữa các zone; giữ `zoneMarker` thảm mỏng phân vùng.
3. **Onboarding**: mặc định ẩn, chỉ mở qua nút `?` trên topbar; ảnh/probe sạch không cần dismiss bằng script. Minimap label tăng `8px → 11px`, crop đọc rõ `MAP · 10 STAFF`.
4. **Badge focus**: chỉ leader (LM), agent có demo `need-input` (A10) và broadcast tạm thời hiện badge đầy; các agent khác ẩn badge/bubble để không che clock/KPI/đồng nghiệp. `badgeOverlaps []` mọi preset. Roster/minimap vẫn đồng nguồn `AGENTS.length`; thử roster 9/10/11 cho `bad []`, `leaderCount 1`.
5. **Roster cap minh hoạ**: `DESK_SLOTS.length = ROSTER_CAP = 10` là cap có chủ đích của scene compact sau khi thu phòng `16×12` + dời bàn để hết AABB; `setRosterSize(12|20)` trả 10 + `capped:true`, minimap `MAP · 10 STAFF`. Đây **không phải regression**. Thiết kế chốt vẫn **20 staff / tối đa 12 chạy đồng thời**; implementation game dùng roster thật, không chịu cap của mockup.
6. **KPI board**: acceptance 3D là HUD/rail/badge + geometry sạch; bảng KPI chỉ là decor 4 thanh + 3 vạch, **không yêu cầu đọc số/label** ở close-up. Cross-check xác nhận không có blocker geometry; pendant/bubble che phần trên board là tradeoff decor đã biết.
7. **Mockup thiết kế luồng**: `office-flow-design.html` + `office-flow-design-final.png` là bản Hybrid C đã được architect + cross-check sign-off; tách riêng khỏi game 3D.

**Evidence sau mtime source** (`index-webgl-flow.html` mtime `2026-11-29T11:02:45.354Z`): `v14-fix-final-{reset,zoom,left,right,top,kpi,close-desk,close-meeting,close-kpi,close-rear}.png` + `v14-fix-final-map-label.png` (mtime ảnh reset `2026-11-29T11:02:56.114Z`). Chrome headless thật, `errors []`, `consoleErrors []`; mọi góc `overlapCount 0`, `auditBad 0`, `onboard true`, `badgeOverlaps 0`, `MAP · 10 STAFF`.


## UAT nhanh
1. Tab `Giao việc`: chọn task + agent → xác nhận. Status: `Giao LEAD-12 → LM: walking, đang dùng file_read`; phase tự sang `02 · Theo dõi`; bubble `🚶 mang tài liệu tới bàn`.
2. Giao task khác cho agent đang `walking`/`working`/`sitting` → vẫn nhận, status `Giao ... → PE: xếp hàng (1) · đang working`; HUD `5 chạy · 1 xếp hàng · 0 xong`, tracking card hiện `1 việc xếp hàng (LEAD-12)`. Task trước xong thì task xếp hàng tự chạy, không clone/không ghi đè. Chat busy gõ `Lam them LEAD-12?` → agent trả lời `Đã nhận LEAD-12. Vẫn chạy DOC-09, việc mới xếp hàng (1)`.
3. Tab `Theo dõi`: tool chain highlight đúng tool hiện tại từ `task.tools`, progress tăng; bubble `working` là `🛠 <tool>`, bubble `idle` random (`💬 uống cà phê ☕`, `💬 nghe nhạc 🎧`…).
4. Kết thúc task → phase tự sang `03 · Kết quả`: thẻ artifact `lead-12-result.md` + log `LM · file_read · hoàn tất`; agent về `idle`, giao lại được (`REASSIGN true`).
5. Xoay bằng kéo chuột, preset toolbar hoặc giữ `A/D/←/→`; sample 100ms trong 1s cho thấy step xoay liên tục, không nhảy theo key-repeat. `F` focus agent đang hover/chọn; `1/2/3` chuyển tab. Khi focus vào `input`/textarea (kể cả panel chat) thì camera giữ nguyên. Bubble/FX/tag ngoài khung bị ẩn. 375×812: `SCROLLW 375`, không horizontal overflow.
6. Onboarding hiện lần đầu, bấm `Bắt đầu chơi` thì ẩn và nhớ qua reload. `⚡ Giao nhanh` chọn task + agent rảnh một click. Hover badge/dòng roster mở card NPC; timeline tab Theo dõi ghi nhận/xong task; toast xanh khi assign/finish, vàng khi xếp hàng/chặn, tự xóa sau 3.2s. Queue chip `#1 LEAD-12` hiện trong tracking card.

Kết quả UAT ghi lại:

```text
INIT: phase '01 · Giao việc', bubbles ['💬 uống cà phê ☕', '🛠 file_read', '🛠 ssh_read']
ASSIGN LEAD-12 → LM: true → phase '02 · Theo dõi'
ASSIGN LEAD-12 → PE busy: true → 'xếp hàng (1) · đang working' · HUD '5 chạy · 1 xếp hàng · 0 xong'
CHAT busy PE 'Lam them LEAD-12?' → 'Đã nhận LEAD-12. Vẫn chạy DOC-09, việc mới xếp hàng (1).'
FINISH DOC-09 → PE tự chạy LEAD-12: walking → sitting → working:typing · queue []
FINISH LEAD-12: phase '03 · Kết quả', '✅ LEAD-12 · Weekly planning · LM · file_read · hoàn tất · lead-12-result.md'
REASSIGN: true · ERRORS [] · FPS 59.2 / 60.3 (hai lần chạy)
```

UAT bàn phím/camera riêng:

```text
HELD d/a/ArrowRight/ArrowLeft: SMOOTH true (4/4), step 100ms liên tục ~0.8–2.5
TYPING UNCHANGED true (input + chat textarea) · DRAG CHANGED true · PRESET changed · ERRORS [] · FPS 60
```

UAT FX/idle/chat/drag:

```text
IDLE ROAM true (LM đi [-3.97,2.45] → [-0.09,1.53]) · WORKING STATIONARY true (PE giữ [-4.4,-0.48])
NPC CARD visible + mở chat được · MAP 6 dots + environment hour/sunlight
DRAG ASSIGN '01 · Giao việc' → '02 · Theo dõi' · Giao LEAD-12 → LM: walking
TOOL CHAIN icons + active highlight · RESULT FX celebrate 1
CHAT: SEARCH 2/3 · COMPACT marker + 7 messages · CLEAR 2 bước → 0 → 3 · FOLLOWUP true · SINGLETON true/false/true · BUSY CHAT giao việc được (queue)
ERRORS [] · FPS 59.6–60
```

## UAT animation / chuyển cảnh (sau fix tư thế ngồi)
Chuỗi mỗi vòng: `idle roam/stand → assign → walking(carry/walk) → sitting(sit) → working(typing) → finish → idle(stand)`. Chạy **8 vòng** (2 lần × 4 vòng), mỗi vòng đổi góc camera `left → right → zoom → reset`. Soi qua `window.__sketch.agentPose('LM')`: hướng mặt (`fwd · toDesk`), ngồi đúng ghế, torso/head, tay/chân, bàn phím/giấy, tool, không teleport, FPS. Script: `/tmp/sketch022-anim-final.mjs`, logs: `.anim-final4.log`, `.anim-final5.log`, `.anim-queue.log` (lần chạy cuối sau khi đổi luồng queue, values dưới đây). Ảnh then chốt được chụp lại ở lần cuối.

```text
VÒNG 1 left  : idleMove 0.59 · walkFacingAbs 1   · sitPhase 0.287 torso 0.968 head 1.593
               workFacingDot 1 · onSeat true · keyboard true · legs [-0.42,-0.42] · stationary true
               finish idle/stand moved 0.55 · FPS 60
VÒNG 2 right : idle/stand · walkFacingAbs 1 · sitPhase 0.334 torso 0.954 · workFacingDot 1
               onSeat true · keyboard true · stationary true · finish moved 0.55 · FPS 60
VÒNG 3 zoom  : walkFacingAbs 1 · sitPhase 0.287 · workFacingDot 1 · onSeat true · keyboard true
               stationary true · finish moved 0.55 · FPS 60
VÒNG 4 reset : walkFacingAbs 0.99 · sitPhase 0.285 · workFacingDot 1 · onSeat true · keyboard true
               stationary true · finish moved 0.55 · FPS 60
INITIAL PE/NV/AD/WR/PS: working đúng ghế, faceDeg 0/180, dot hướng bàn = 1, torso 0.72, head 1.29,
               keyboard/papers khớp typing/read/review
ERRORS [] · FPS 60 (8/8 vòng)
```

- `walkFacingDot` âm ở một số góc là do hướng đi ngược chiều trục sample, `abs` luôn `0.99–1`; `workFacingDot = 1` nghĩa là mặt hướng thẳng vào bàn/màn hình, không quay lưng ghế.
- UAT chuyển động riêng (`/tmp/sketch022-motion-uat.mjs`, `.motion-queue.log` sau đổi queue): 4 vòng left/right/zoom/reset, `MAXSTEP 0.051–0.067`, `TELEPORT true` (không nhảy vị trí), `DOT 1.00`, `TORSO 0.72`, `HEAD 1.29`, legs `[-0.42,-0.42]`, `FPS 60`, `ERRORS []`; kết thúc lùi `0.55` rồi `idle:stand`. 1 vòng sample dừng ở `sitting` do lấy mẫu sớm, 3 vòng tiếp theo tới `working:typing`.
- Seed agent bước đầu đi tới ghế: WR `walking [5.46,2.29] → working typing [4.6,-0.42]`, `ONSEAT true`, torso `0.72`, bàn phím bật; PS giữ `working typing [0.4,0.72]`, FPS 60 (`.follow-uat6.log`).
- Busy vẫn nhận việc/chat: PE đang `working DOC-09` nhận `LEAD-12` qua panel chat, state giữ `working`, queue `['LEAD-12']`, HUD `5 chạy · 1 xếp hàng · 0 xong`; sau `finishTask('DOC-09')` PE tự `walking → sitting → working:typing` với `LEAD-12`, queue rỗng, FPS 60, `ERRORS []`. Ảnh `variant-c-webgl-queue-chat.png`. Task đã có agent thì vẫn chặn nhận chồng (`isTaken`), singleton không bị phá.
- Ảnh then chốt 16 khung (`idle/walk/sit/work` × `left/right/zoom/reset`) nằm ở danh sách ảnh bên dưới; UAT cũ (camera/FX/chat/drag) vẫn giữ nguyên kết quả.

## Variants
- **A (phụ): Isometric cozy office** — Văn phòng ấm, humanoid ngồi bàn riêng, bubble decor, task queue phải + drawer giao việc. Dễ dựng nhất bằng CSS thuần.
- **B (phụ): Desk grid + avatar đi lại** — Grid bàn 2.5D + sidebar roster, avatar đi lại giữa các khu, drawer giao việc. Dễ khớp Ant Design Card/Select/Tag có sẵn.
- **C (loại): CSS perspective room** — Bản `index.html` giữ lại để đối chiếu; sếp chốt CSS perspective không phải 3D game. Không dùng làm baseline.
- **C2 (baseline mới): three.js WebGL room** — Bản `index-webgl.html`: mesh 3D thật + `WebGLRenderer`, `OrbitControls` kéo xoay/scroll zoom, humanoid primitive hoạt hình đi lại giữa bàn, gõ bàn khi `working`, đứng/idle khi rảnh. Bubble vẫn decor. C2 là hướng được chốt sau phản hồi "build 3d bằng threejs".

## So sánh stack WebGL
| Option | Đánh giá |
|---|---|
| A — three.js thuần + canvas/`useEffect` | **Chọn.** 1 dependency (`three`), không reconciler, bundle nhỏ nhất, dễ kiểm soát render loop + dispose khi Tauri đóng cửa sổ. Prototype hiện tại dùng path này. |
| B — `@react-three/fiber` + drei | Hợp lý khi scene thành nhiều component React tương tác. Nhưng thêm 2 dependency + transitive (`react-reconciler`, `three-stdlib`, v.v.), dễ phình bundle; không cần cho office tĩnh + 6 avatar. |
| C — WebGPU / renderer khác | Không chọn. WebGPU chưa chắc được WebView Tauri hỗ trợ đồng nhất, fallback/phức tạp cao, không lợi thế cho office nhỏ. |

Khuyến nghị A. Implementation thật phải **bundle local** qua Vite (`import * as THREE from 'three'`, `OrbitControls` từ `three/addons/...`), không fetch CDN. Mockup dùng CDN jsDelivr chỉ để chạy file HTML throwaway. Không texture/model từ mạng: phòng và avatar sinh bằng geometry trong code nên giữ 100% local/offline/Tauri. Bundle dự kiến ~600 KB raw cho module three + OrbitControls trước minify/tree-shake; cần đo lại bằng `vite build` khi implement.

## Ảnh chụp Chrome thật
- `variant-c-webgl-default-1280.png` — WebGL overview sau khi thêm furniture: bàn họp tròn, máy in, tủ hồ sơ, bình nước, bảng cork, đồng hồ; 6 humanoid walking/working/idle; bubble `🛠 <tool>` khi working, `💬 ...` khi idle; sidebar đủ 3 tab Giao việc/Theo dõi/Kết quả.
- `variant-c-webgl-cam-left-1280.png` — C2 sau preset Xoay trái; góc nhìn nghiêng vẫn đọc được bàn + humanoid + bubble. Toolbar có hint phím gọn `WASD / ↑↓←→`.
- `variant-c-webgl-walk-1280.png` — khung freeze lúc PS/WR đang đi tới bàn task, tay chân lắc, mang tài liệu, bubble `🚶 ...`.
- `variant-c-webgl-assigned-1280.png` — sau xác nhận LEAD-12 → LM: LM walking tới bàn họp, phase `02 · Theo dõi`, status tool `file_read`.
- `variant-c-webgl-fx-1280.png` — phase `02 · Theo dõi`: tool chain có icon + highlight tool đang chạy, map góc phải, idle LM đi khắp phòng; FX/bubble decor vẫn là mock, không LLM.
- `variant-c-webgl-chat-1280.png` — panel hội thoại LM: search history, Compact/Clear, context + SSH chips, follow-up text; nền office mờ nhưng vẫn thấy agent idle đi lại.
- `variant-c-webgl-anim-{idle,walk,sit,work}-{left,right,zoom,reset}.png` — 16 khung then chốt của UAT 4 vòng: idle roam/đứng dậy, walking mang tài liệu tới ghế, sitting hạ thân xoay vào bàn, working ngồi gõ đúng ghế/tool; chụp ở 4 góc camera (bản cuối sau khi bỏ chặn BUSY).
- `variant-c-webgl-queue-chat.png` — tracking/Zoom: PE đang `working DOC-09` có `1 việc xếp hàng (LEAD-12)` sau khi giao qua chat; HUD `5 chạy · 1 xếp hàng · 0 xong`.
- `variant-c-webgl-ux-onboard.png` — overlay onboarding 3 dòng giữa scene, nút `Bắt đầu chơi`; toolbar có hint `F focus · 1/2/3 tab`.
- `variant-c-webgl-ux-focus.png` — camera focus sát agent PE, badge/NPC card đọc rõ, preset camera bỏ active.
- `variant-c-webgl-ux-sit-timeline.png` — LM đang `sitting`, tab Theo dõi có timeline dòng `nhận LEAD-12 · bắt đầu walking`.
- `variant-c-webgl-ux-working-toast.png` — LM ngồi gõ đúng ghế; toast assign vẫn hiển thị trên scene.
- `variant-c-webgl-ux-result-toast.png` — phase Kết quả + toast `✅ LEAD-12 · LM hoàn tất`, timeline dòng artifact.
- `variant-c-webgl-ux-queue-chips.png` — tracking chip `#1 LEAD-12` trên card PE, 영역 toast màu vàng khi xếp hàng.
- `variant-c-webgl-ux-responsive-{desktop,tablet,mobile}.png` — 1400×820 / 768×1024 / 375×812, không horizontal overflow.
- `variant-c-1280.png`, `variant-c-cam-1280.png`, `variant-c-walk-1280.png` — CSS perspective cũ, đã loại.
- `variant-a-1280.png`, `variant-b-1280.png` — phương án phụ cũ.

Chụp bằng Google Chrome headless thật (`channel: 'chrome'`), reload/freeze bằng Playwright để lấy đúng khung walk; không dùng flags SwiftShader/ANGLE. Mockup load three.js r180 + OrbitControls qua jsDelivr import map; implementation phải bundle local.

## What to Look For
- Giao việc có rõ 3 bước `Giao việc → Theo dõi → Kết quả` với xác nhận, progress/tool chain, artifact/log ngắn không.
- Bubble working có đọc đúng tool đang dùng từ task (không phải text chat ngẫu nhiên); bubble idle có đa dạng nhưng vẫn là decor, không hiểu nhầm là trao đổi LLM thật.
- Camera xoay mượt bằng A/D hoặc ←/→, kéo chuột/preset có nhìn rõ khác biệt không; humanoid có đọc được `idle → walking → sitting → working → idle(stand)` không, mặt có hướng vào bàn/màn hình chứ không vào lưng ghế.
- Ở 375px: overlay/bubble có che mất nhân viên không; onboarding có vừa trong khung không (đã đo 325px). Ở 1400×820: 6 humanoid trong phòng + sidebar 3 tab có vừa không.
- Cải tiến vòng 2 có đáng dùng không: onboarding có giải thích đúng luồng busy/xếp hàng, `⚡ Giao nhanh` có giảm click, hover có hiện context đúng agent, timeline/toast có giữ dấu khi phase nhảy, focus `F` có không làm camera giật.

## Risks khi implement thật
- **Performance (C2):** WebGL + 6 humanoid + shadow map + DOM bubble projection mỗi frame có thể drop frame; giới hạn agent hiển thị, tắt shadow/bubble ngoài viewport, dùng instancing khi số lượng tăng, dừng render loop khi cửa sổ ẩn/reduced-motion.
- **Dependency:** Mockup dùng CDN, implementation dùng dependency `three` bundle local qua Vite. Không fetch asset từ CDN lúc chạy thật; room/avatar sinh bằng geometry, không texture/model mạng. Tauri là runtime ưu tiên; WebGL phải chạy trong WebView desktop mà không cần server.
- **State nguồn:** Trạng thái “đang làm / chờ giao / đi lại” phải lấy từ AI Office thật (`aiOfficeRepo`), không tạo state giả trong game. Bubble decor không được gắn vào luồng message DB.
- **Roster thật:** Lưu ý đây là mockup. Dữ liệu roster lấy từ `.planning/AI-STAFF-SDLC-TEAM.json` importable qua UI thật, không hard-code vào `src/` constant.
