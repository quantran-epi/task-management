# Worker Enhancement — Trace TaskMate để đề xuất tính năng mới

**Ngày:** 2026-11-28
**Phạm vi:** chỉ điều tra. Không sửa code, không chạy full suite, không commit. Báo cáo này tách khỏi `telegram-perf-a.md` (worker hiệu năng) để tránh trùng finding.
**Nguồn:** `src/`, `src-tauri/Cargo.toml`, `.planning/PROJECT.md`, `.planning/STATE.md`, `.planning/ROADMAP.md`, `.planning/quick/`, `.planning/debug/`, `docs/`, git log gần đây.
**Quy ước:** giá trị = mức hữu ích với người dùng cuối. Effort S = dưới 1 ngày, M = vài ngày đến 1 tuần, L = hơn 1 tuần hoặc cần thay đổi kiến trúc/điều phối.

---

## 1. Bức tranh tính năng hiện có

TaskMate đã có đủ vòng đời công việc cá nhân, không phải app "todo" tối giản:

- Shell workbench IntelliJ: CR, Docs, Systems, Remote Git, Database Explorer; tabs do `layoutStore` quản lý; hash route dùng cho popout/deeplink (`src/workbench/WorkbenchLayout.tsx:55`, `src/types/navigation.ts:1`, `src/hooks/useHashRoute.ts:11`).
- Capture: `QuickAddBar` parse `~1h 30m`, gắn CR, mở `TaskDrawer` (`src/components/tasks/QuickAddBar.tsx:48`, `src/components/tasks/TaskDrawer.tsx:497`).
- Plan: `PlannerView`, capacity rules/overrides, feasibility, allocation, `ActualWorklogPlanner`, `DayInsightPanel` (`src/views/PlannerView.tsx:1`, `src/components/planner/`).
- Track/review: timer, work sessions, daily review component, analytics estimate vs actual, heatmap (`src/hooks/useTimerAlertMonitor.ts`, `src/components/dailyReview/DailyReviewModal.tsx`, `src/views/AnalyticsView.tsx:37`).
- Domain mở rộng: CR → target subsystem → CR milestone → task `milestoneId`; Jira, notes, docs, knowledge graph/Graphiti, DLP, backup/profile (`src/db/repositories/crMilestoneRepo.ts`, `src/services/`).
- AI surfaces: `AIChatDrawer`, standalone AI chat, team chat/agent orchestration, SSH/Oracle/SQLcl tools, Telegram worker và bridge điều khiển (`src/components/ai/AIChatDrawer.tsx`, `src/services/ai/office/teamRunCoordinator.ts`, `src/services/telegram/telegramHeadlessWorker.ts`, `scripts/telegram-bridge.mjs`).
- Native Tauri: notification, keyring, SQLite, PTY/SSH, custom commands (`src-tauri/Cargo.toml:17`, `src/utils/desktopNotification.ts:90`).

Kết luận ngắn: phần lớn giá trị đã nằm ở chiều sâu thao tác và hạ tầng AI. Enhancement tốt nhất không phải thêm màn hình mới, mà là nối các luồng đã có, sửa hợp đồng dữ liệu sai, và giảm thao tác lặp đã được sếp yêu cầu nhiều lần.

---

## 2. Tín hiệu nhu cầu từ discussion/artifacts

1. **CR/task detail là điểm nóng thao tác.** Chuỗi quick task 261127-c3r, qrn, ts3 và 261128-cpo, d1m, dlj, eb6, ipr, kl5, k1q đều chỉnh link, reminder, badge, filter, table trên cùng hai màn hình. `.planning/quick/261128-d1m-move-cr-detail-quick-reminder-button-int/261128-d1m-SUMMARY.md` ghi nhận câu hỏi "tại sao chỉ có tạo mới"; `.planning/quick/261128-dlj-apply-cr-detail-link-and-reminder-standa/261128-dlj-SUMMARY.md:54` còn stub: sửa reminder trên insight vẫn mở TaskDrawer. Nhu cầu: sửa/xoá tại chỗ, không rời trang, không mở modal cũ.
2. **Dark/light và responsive vẫn là chi phí lặp.** Phase 49/50 thiết lập design system, nhưng 261124-vps, 261126-vuy, 261128-ffo, fqs, fvp, itv tiếp tục vá theme. `.planning/phases/50-full-app-adoption/50-UAT.md:70` vẫn để UAT human check. Enhancement nên đi qua wrapper `src/components/ui` và token CSS, không thêm inline style.
3. **Observability cho AI/SQLcl/SSH được yêu cầu lặp.** `.planning/debug/` có `ai-chat-retrieve-not-called.md`, `ai-chat-mcp-shallow-table-retrieval.md`, `oracle-sqlcl-tools-broken.md`, `ssh-exec-exit-minus-one.md`, `ssh-explorer-missing-files.md`, `xterm-ssh-pty-app-freeze.md`. Đây là pain vận hành thực tế, không phải feature tưởng tượng.
4. **UAT chưa đóng là rủi ro sản phẩm.** `.planning/STATE.md:167,169,172` ghi `Needs UAT` cho MCP Graphiti/SQLcl và pin context; `.planning/STATE.md:183` ghi Telegram device management `Reviewed + UAT pending`. code xong nhưng chưa có bằng chứng chạy thật thì chưa nên xây thêm feature liên quan.
5. **An toàn dữ liệu được siết nhiều vòng.** 261127-qrn phát hiện link migrate có `name: ''`; 261128-gna rồi hxf siết validation URL/git user. Đề xuất mới phải giữ round-trip dữ liệu cũ và không nới credential spoof.

Giả định thiết kế phải giữ: một người dùng, local-first, IndexedDB là nguồn sự thật, Tauri là runtime duy nhất hiện tại, PWA/GitHub Pages không nằm trong scope (`CLAUDE.md`; `.planning/phases/52-.../52-CONTEXT.md:9,81`), CR milestone dùng bảng `crMilestones` và không tự thêm notification/scope mới (`52-CONTEXT.md:D01-D08`), Markdown canonical và knowledge server optional (`PROJECT.md:98-108`), không dùng dependency mới khi thư viện hiện có đủ, không vá víu ở render site khi lỗi thuộc state owner.

---

## 3. Xếp hạng đề xuất

| # | Enhancement | Giá trị | Effort | Risk | Evidence chính |
|---|---|---:|---:|---:|---|
| 1 | Shared quick-action model cho link/reminder trên CR detail và task insight, gồm sửa/xoá tại chỗ | Cao | M | Trung bình | `.planning/quick/261128-dlj.../261128-dlj-SUMMARY.md:54`; 10+ quick task cùng khu vực |
| 2 | Recurring tasks: validate cross-field và spawn theo lịch "đến hạn", có single-writer chống trùng | Cao | M | Trung bình | `src/utils/recurrence.ts:55`; `src/db/repositories/taskRepo.ts:247`; `src/validation/schemas.ts:323` |
| 3 | Trả lỗi thật cho batch mutation AI thay vì `success: true` khi update một phần | Cao | S | Thấp | `src/services/ai/aiTools.ts:4671-4686` |
| 4 | Milestone health read-only: tiến độ từ task Done/In Review ngay trên CR detail | Cao | S-M | Thấp nếu không thêm reminder/notification | `src/views/ChangeRequestDetailView.tsx:179,604`; phase 52 D-06 |
| 5 | Entry point cho `DailyReviewModal` trên Dashboard | Trung bình | S | Thấp | component tồn tại nhưng không có caller production: `src/components/dailyReview/DailyReviewModal.tsx:44` |
| 6 | Analytics export CSV/khoảng ngày tuỳ ý | Trung bình | S | Thấp | `src/views/AnalyticsView.tsx:24,49`; `src/utils/fileExport.ts:586` có sẵn |
| 7 | Dùng chung hash-route parser cho notification deeplink ở Workbench | Trung bình | S | Thấp | `src/workbench/WorkbenchLayout.tsx:188`; `src/hooks/useHashRoute.ts:35`; `src/utils/notificationDeepLink.ts:42` |
| 8 | Trích shared feasibility hook cho TasksView và PlannerView | Trung bình | S | Thấp | `src/views/TasksView.tsx:101,407`; `src/views/PlannerView.tsx:97,287` |
| 9 | Checklist UAT khép kín cho MCP/Graphiti/SQLcl và Telegram control | Cao cho độ tin cậy | S | Thấp | `.planning/STATE.md:167,169,172,183` |
| 10 | Instrumentation retrieval/knowledge có UI đọc được, không log nội dung nhạy cảm | Trung bình | M | Trung bình | `.planning/debug/ai-chat-retrieve-not-called.md`; `docs/GRAPH_RETRIEVAL_OPTIMIZATION_ROADMAP.md:45-77`; `src/components/ai/grounded/StageDiagnosticsList.tsx:43` |

### 1. Shared quick-action model cho link/reminder

**Pain.** Sếp liên tục yêu cầu chỉnh link/reminder ngay trên CR/task. Hiện quick reminder chỉ tạo mới; sửa trên insight vẫn mở TaskDrawer. Đây là chi phí thao tác lặp, không phải lỗi UI đơn lẻ.

**Hướng.** Trích một thành phần điều khiển dùng chung cho link và reminder, nhận entity type/id và chế độ create/edit/delete. Gắn vào CR detail và task insight. Không dựng form sửa reminder mới ở mỗi nơi; giữ modal cũ làm fallback tạm thời nếu cần, nhưng state sở hữu vẫn nằm ở repository.

**Bước đầu.** Đóng stub `.planning/quick/261128-dlj...:54` bằng edit-in-place cho reminder. Test scoped theo `src/views/__tests__/ChangeRequestDetailView.reminderAndSearch.test.tsx` và component test mới.

**Rủi ro.** Regression diff approval và delete link cũ có `name: ''`. Giữ nguyên validation round-trip đã sửa ở 261128-hxf.

### 2. Recurring tasks đúng nghĩa

**Pain.** Code ghi rõ hàm spawn chạy "when a task is completed or due", nhưng caller production chỉ spawn khi đánh dấu Done (`taskRepo.ts:247`) và AI tool (`aiTools.ts:4696`). Task định kỳ không tự sinh nếu sếp quên tick Done. Ngoài ra schema chỉ validate từng field; `isRecurring` mà thiếu frequency, weekly mà thiếu daysOfWeek, `recurrenceEndDate` trước deadline đều lưu được.

**Hướng.** Sửa tại owner: repository/validation. Thêm `.superRefine` cho `TaskInputSchema`/`TaskUpdateSchema`. Đưa lịch "đến hạn" vào một scheduler chạy khi app mở, gọi chung `spawnNextRecurringTask`. Giữ check trùng hiện có (`recurrence.ts:81`) làm invariant, không nhân bản check ở UI.

**Bước đầu.** Viết test thuần cho validator và cho idempotency spawn. Sau đó nối scheduler vào lifecycle đã có, không tạo timer mới tách rời.

**Rủi ro.** Spawn trùng khi nhiều tab hoặc AI mutation cùng lúc. Cần transaction/index trên `(parentRecurringTaskId, deadline)` trước khi bật tự động.

### 3. Batch mutation AI nói thật

**Pain.** `update_tasks` nuốt `catch`, rồi trả `success: true` dù `updatedCount` nhỏ hơn `totalRequested`. Assistant có thể báo "đã cập nhật" trong khi có task lỗi.

**Hướng.** Đổi hợp đồng tool result: `success` chỉ true khi update toàn bộ; phần lỗi trả `partialSuccess` kèm `failedTaskIds` và lý do ngắn. Không log giá trị nhạy cảm.

**Bước đầu.** Test một case 2/5 thành công, assert `success !== true` và có danh sách id lỗi. Chạm đúng nhánh `aiTools.ts:4671`, không refactor file 5885 dòng.

**Rủi ro.** Prompt/catalog có thể giả định `success`. Cập nhật mô tả tool cùng chỗ.

### 4. Milestone health read-only

**Pain.** CR milestone hiện hiển thị tên, target date và số note (`ChangeRequestDetailView.tsx:604-627`); task table đã group theo milestone và đếm task (`:179`), nhưng không có tín hiệu "mốc này đang đi được bao nhiêu". Phase 52 cố ý chưa làm reminder/notification cho milestone, nên đây là khoảng trống tự nhiên.

**Hướng.** Từ `tasks` liveQuery đã có, tính cho mỗi milestone: tổng task, Done, In Review, quá hạn. Hiện dạng chip/text trong cùng dòng, dùng dual encoding (icon + số + màu token). Không gắn notification, không tạo permission hay scope mới.

**Bước đầu.** Một hàm pure `summarizeMilestoneTasks` + test; render trong `ChangeRequestDetailView`. Ưu tiên dùng wrapper `Tag/Text` hiện có.

**Rủi ro.** Thấp nếu giữ đúng D-06 của phase 52. Không đổi `crMilestones` schema.

### 5. Daily review có cửa vào

**Pain.** `DailyReviewModal` có component và test nhưng không ai import trong production. Luồng "review/reflect" hiện chỉ có analytics và dashboard.

**Hướng.** Thêm nút trên `DashboardView` PageHeader, mở modal qua pattern modal hiện có. Không tạo state store mới.

**Bước đầu.** Một test xác nhận nút mở modal và đóng lại. Chạy scoped test Dashboard.

**Rủi ro.** Thấp; cần kiểm tra trùng ngữ nghĩa với `DayInsightPanel` để không tạo hai chỗ review.

### 6. Analytics export

**Pain.** Analytics chỉ có 4 preset (`AnalyticsView.tsx:49`), không có cách lấy số đi báo cáo. `generateCsvBlob` và `downloadBlob` đã có sẵn (`src/utils/fileExport.ts:586,618`).

**Hướng.** Thêm nút "Xuất CSV" cho bảng estimate vs actual và work type. Nếu cần khoảng ngày tuỳ ý, dùng 2 DatePicker và giữ aggregate functions hiện có.

**Bước đầu.** Export đúng dữ liệu đang render theo `period`. Test nhỏ cho escape CSV và filename sanitize.

**Rủi ro.** Thấp. Không thêm thư viện.

### 7. Deeplink parser dùng chung

**Pain.** `notificationDeepLink.ts` đã có whitelist route và `applyNotificationDeepLink`, nhưng `WorkbenchLayout.tsx:188-192` tự parse hash bằng `URLSearchParams`. Hai parser dễ lệch khi thêm route mới.

**Hướng.** Gọi `parseHash` từ `useHashRoute.ts` ở handler deeplink, rồi map sang tab như hiện tại. Giữ event listener và fallback browser.

**Bước đầu.** Test với route có query lạ và route không hợp lệ; assert không mở tab lạ.

**Rủi ro.** Thấp. Đây là sửa tại boundary, không phải vá render.

### 8. Shared feasibility hook

**Pain.** `handleOpenFeasibility` và task-select modal gần như copy giữa `TasksView.tsx:101,407-463` và `PlannerView.tsx:97,287-345`. Sửa feasibility ở một chỗ dễ quên chỗ kia, đúng kiểu bug lặp mà sếp đã nhiều lần bắt.

**Hướng.** Trích `useFeasibilitySelection` trả state và handler; giữ UI modal riêng nếu hai màn hình cần khác nhau.

**Bước đầu.** Script so sánh hai hàm hiện có, viết hook, thay cả hai caller. Test scoped theo view hiện có.

**Rủi ro.** Thấp; không đổi engine feasibility.

### 9. UAT checklist cho feature đã code

**Pain.** Bốn quick task quan trọng vẫn ở trạng thái chờ UAT. Đây là điểm yếu lớn hơn feature mới: code có thể đúng trên giấy nhưng chưa có bằng chứng chạy thật.

**Hướng.** Viết checklist ngắn, có steps bằng tiếng Việt và đầu ra kỳ vọng cho: Graphiti/SQLcl trong AI chat và team, pin context fresh, Telegram device/model approval, single-flight mutation. Không lưu token thật vào repo.

**Bước đầu.** Dùng artifacts `STATE.md` và summary của từng quick task làm nguồn; chạy trên Chrome + daemon local khi cần (`CLAUDE.md`: `http://127.0.0.1:3001`, token local dev). Ghi kết quả pass/fail cụ thể.

**Rủi ro.** Thấp. Cần token Telegram thật cho 261127-01z; nếu không có thì ghi rõ blocked, không đánh dấu xong.

### 10. Retrieval diagnostics có người dùng đọc được

**Pain.** Nhiều debug artifact về retrieve không gọi, MCP dừng ở bảng cha, graph rỗng. `StageDiagnosticsList` đã tồn tại nhưng giá trị với người dùng cuối chưa rõ.

**Hướng.** Hiện số liệu theo stage ( BM25/vector/graph/MCP: called, returned, truncated, latency) dạng content-free. Không log query, source text, credentials, Cypher thô. Dùng chung ground contract hiện có.

**Bước đầu.** Chọn một màn hình đã có diagnostics, thêm một card nhỏ "vì sao không có evidence" với reason code ổn định. Test reason code thuần.

**Rủi ro.** Trung bình: dễ lộ nội dung nhạy cảm nếu log tool args. Giữ nguyên nguyên tắc `docs/GRAPH_RETRIEVAL_OPTIMIZATION_ROADMAP.md:39`.

---

## 4. Thứ tự nên làm trước

1. **#3 batch AI truthful result** nhỏ nhất, sửa ngay được, có impact an toàn dữ liệu.
2. **#1 shared quick-action** đánh trúng cluster quick task lặp nhất; cần làm như tái cấu trúc có chủ đích, không vá từng modal.
3. **#2 recurring** giá trị cao nhưng cần thiết kế lại scheduler/idempotency trước khi bật tự động.
4. **#9 UAT checklist** nên chạy song song; không nên để feature mới đè lên feature cũ chưa có bằng chứng.

Các mục #4-8 là quick win có thể gộp thành một đợt nhỏ nếu muốn giảm chi phí thao tác hằng ngày.

---

## 5. Không nên đề xuất như feature mới

- **Research round-trip PROBE/RESEARCH/SYNTH.** Chỉ là design record tại `.planning/proposals/research-skill-roundtrip-design.md`; prerequisite SDLC Studio đã bị xoá ở v1.4. Cần quyết định lại từ đầu nếu sếp muốn hồi sinh, không nên đưa vào backlog như tính năng sẵn sàng.
- **Graph retrieval Bug 1/Bug 2 cũ.** `.planning/debug/ai-chat-vision-fixes.md:49,79` mô tả cast `as unknown as RetrievalIndexGateway` và intent router không có `query_taskmate`. Hiện `knowledge-server/src/main.ts:480` đã có adapter thật, `src/services/ai/intentRouter.ts:16` đã có `query_taskmate`. Đây là artifact lịch sử, không phải finding hiện tại. Các phase còn lại của `docs/GRAPH_RETRIEVAL_OPTIMIZATION_ROADMAP.md` cần live trace riêng trước khi coi là mở.
- **Autostart/global shortcut native.** Có thể hữu ích cho timer và Telegram, nhưng chạm quyền OS và lifecycle; không nên gộp vào đợt enhancement nhỏ. Nếu làm, tách task riêng và verify trên Tauri thật.
- **PWA/GitHub Pages.** Bị loại trừ rõ trong `CLAUDE.md` cho phạm vi hiện tại.
- **Thêm tool AI mới vào standalone chat.** Phase 51 chốt standalone chat là global scope, chặn TaskMate grounding/task action. Không đề xuất mở lại.

---

## 6. Tuân thủ phạm vi

- Không sửa file source, không chạy build/test, không commit.
- Chỉ ghi báo cáo này vào `.planning/quick/261128-perf-trace/telegram-enhance.md`.
- Các path trên là tương đối từ gốc repo `/Users/tranducquan/Working/Personal/task-management`, trừ khi ghi rõ.
- Sếp cần quyết định mục nào vào backlog; báo cáo này chỉ là đề xuất có evidence.
