# Task 4 — scheduler: THAY hay BỌC?

Ngày: 2026-12-01. Trạng thái: **ĐÃ CHỐT** — hướng BỌC. Design thi công:
[task4-design.md](task4-design.md) (Rev 3, khoá tại `f49eb2f0`).
Quyết định: **(a) BỌC** — scheduler giữ nguyên owner; registry không được nhận quyền admit.

> **Kết luận ở §(a) dưới đã được nới bởi Rev 3 của design:** "facade định tuyến theo scope" **không
> được viết** vì hôm nay không có UI nào mở team scope (design §0/§6.2). Thay vào đó là guard ở send
> path + structure test. §(b)–(d) vẫn đúng nguyên vẹn — chúng trả lời câu THAY/BỌC, không nói về facade.

---

## (a) Chốt

**BỌC.** `createTeamRunScheduler` (`src/services/ai/office/scheduler.ts:52`) tiếp tục là nơi duy nhất
quyết định "bao nhiêu agent chạy". `ConversationRuntimeRegistry` không học `acquire/release`, không
nhận limit theo team, không giữ queue cho team.

Điều này cũng có nghĩa mạnh hơn câu hỏi ban đầu: **đừng đăng ký team key vào registry luôn.**
Cái Task 4 thật sự cần (nếu cần) là một **facade định tuyến theo scope**: drawer/game → registry,
team → `teamRunManager`/coordinator. Không phải chuyển owner.

---

## (b) Lý do, bám code thật

- **Registry là per-key serialization, không phải cross-key limit.** `createConversationRuntimeRegistry`
  giữ `Map<ConversationKey, Entry>`; `pump` chỉ nhấc turn kế tiếp khi `activePending` null
  (`conversationRuntimeRegistry.ts:313-355`). Một team chỉ có **một** thread
  (`ensureTeamThread` → `createOrGetThread({scopeType:'team', entityId: teamId})`,
  `teamTranscriptRepo.ts:89-96`), nên key theo conversation sẽ bóp cả team về concurrency **1**.
  Key theo agent (`conversation:…:agent:<id>`) thì mỗi agent được 1, nhưng **limit 3 của team không
  có chỗ biểu diễn** — registry không có khái niệm limit nhóm. Cả hai cách đều không thay được
  scheduler.

- **Scheduler là policy team-wide, chỉnh live.** `scheduler.setLimit(liveTeam.concurrencyLimit ??
  DEFAULT_TEAM_CONCURRENCY)` gọi từ `setTeamSettings` (`teamRunCoordinator.ts:4440`), FIFO drain
  `scheduler.ts:67-74`, clamp 1..12 với default 3 (`types/aiOffice.ts:335-342`). Registry không có
  `setLimit`, không có `getRunningCount/getQueuedCount` (số thật đang đọc từ scheduler:
  `teamRunCoordinator.ts:4717`, `:4721`), và test đang pin đúng nguồn đó
  (`aiOfficeGameFlowV3.test.ts:147`). THAY = viết lại scheduler bên trong registry.

- **Scheduler gắn với vòng đời *attempt/ledger*, không phải vòng đời turn.** `dispatchAssignment`
  (`teamRunCoordinator.ts:3629-3719`) giữ **một** điểm release trong `finally` (`:3705-3717`); giữa
  lúc `acquire` resolve và `startEmployeeTurn` nó kiểm lại `disposed` (`:3654`),
  `retiredAssignmentIds` (`:3657`), và **đọc lại ledger** `getAssignment(...).runStatus !== 'queued'`
  (`:3662-3665`). `pump` của registry chỉ có `next.cancelled` + `TurnAbortedError`. Bọc = giữ nguyên
  chuỗi kiểm tra đó tại chỗ; thay = phải kéo khái niệm "assignment/ledger row" vào registry, thứ
  registry không có.

- **Kênh huỷ khác nhau, không thay được nhau.** `assignmentControllers` (`:839`) là kênh **duy nhất**
  đánh thức một assignment đang *parked* — chính comment `:4522` nói `scheduler.cancel` không làm
  được vì chưa có handle trước khi admit. `abort(key)` của registry là all-or-nothing theo key:
  flag pending + reject cả queue. Cho một team, registry sẽ phải fan-out per agent **và** phân biệt
  per-assignment vs team-wide stop — controller + scheduler đã làm đúng việc đó rồi.

- **Engine đã chia sẻ sẵn, chỉ admission là chưa.** `teamRunRegistry` (`teamRunRegistry.ts:29-45`)
  đã tạo `ChatTurnRuntime` thật theo `agentId` — cùng engine với drawer/game. Cái **không** chia sẻ
  là owner của queue/admit. Và team run hiện **không** có `ConversationKey` nào (game modal mới có,
  `gameChatKey(threadId)` ở `aiOfficeGameChat.ts:40-42`). Vậy "unify" ở đây là unify *control plane*,
  không phải unify *admission*.

- **Ba lớp serialize đã có chủ đích, không phải trùng lặp:** scheduler (team-wide limit) +
  `leadTurnChain` (`:812`, `withLeadRuntime` `:1104-1107` — thứ tự turn log-driven vs synthesis, turn
  synthesis không có message key) + `TURN_IN_PROGRESS` của runtime (`chatTurnRuntime.ts:336`, lý do
  `teamRunRegistry` phải one-runtime-per-agent). Thêm registry per-key thành lớp thứ tư, cùng một
  turn, không ai định nghĩa thứ tự.

---

## (c) Nếu chọn BỌC thì đổi gì (và KHÔNG đổi gì)

**Không đổi trong registry:** `submit`/`pump`/`abort`/`abortEntry` giữ nguyên. Không thêm limit,
không thêm team key, không mirror `running/queued`.

**Đổi (nhỏ, ở tầng facade/shell):**

1. Thêm một **scope router** (~50 dòng): key/scope thuộc team → gọi `teamRunManager`/coordinator
   (`send`, `stopAgent`, `abortAll`, `getRunningCount`, `getQueuedCount`); còn lại → registry. Không
   nơi nào ghi admission state hai lần.
2. Chốt **một writer cho control UI**: hiện `ActiveAiTurnIndicator.tsx:310-311` gọi **cả**
   `abortAllChatTurns('user-stop')` **và** `aiTurnManager.abortAll()`. Giữ cặp này (vì registry vẫn
   không sở hữu team turn), và ghi rõ lý do để lần sau không ai xoá nửa này.
3. `releaseView` **không** áp cho team: owner của team run là module-level `teamRunManager`
   (`teamRunManager.ts:17`), nên đóng `TeamWorkspace` không release gì. Cũng đừng tạo entry registry
   cho team key — sẽ vướng `ponytail` eviction (`conversationRuntimeRegistry.ts:474-475`).
4. Nếu sau này muốn một chỗ đọc "turn đang chạy", đọc từ **scheduler** (`getRunningCount`,
   `getQueuedCount`) — không cache bản sao trong registry. Đây là câu trả lời cho câu hỏi "ai thắng
   khi registry nói busy mà scheduler nói free": **không có xung đột vì registry không giữ ý kiến nào
   cho team key**.

**Giữ nguyên có chủ đích:** `leadTurnChain` (xem Rev 9e — thứ tự ngữ nghĩa, không phải mutex trùng),
`retiredAssignmentIds`, `finalizeAttempt`, ledger re-check sau `acquire`.

---

## (d) Rủi ro làm BỌC sai

- **Nếu yêu cầu sản phẩm là một hạn mức *toàn cục* dùng chung cho drawer + team + game** thì BỌC thất
  bại: ba limiter độc lập, mỗi cái admit tới max của nó. Nhưng kể cả khi đó, chỗ đúng để đặt hạn mức
  chung là một **limiter module** (một policy, nhiều caller), **không phải registry** — registry key
  theo conversation, sai trục. Nên đây không phải lý do chọn THAY; nó là lý do thêm một limiter thứ
  ba nếu spec yêu cầu.
- **Nếu ai đó cho rằng registry phải sở hữu vòng đời để "unify"**: thì trước hết phải chứng minh
  registry sống lâu hơn coordinator. Nó không: `getOrCreateRun` **dispose** coordinator cũ khi
  `threadId` đổi (`teamRunManager.ts:28-46`), và `abortAllChatTurns` chạy **trước** `disposeAllRuns`
  khi app exit (`useTeamRunTeardown.ts`). Ghi team turn vào registry = giữ một handle trỏ vào
  coordinator đã chết, hoặc thứ tự teardown đảo ngược.
- **Nếu một ngày có nhiều hơn một coordinator per team** (hiện bị chặn bởi `runKey = db.name:teamId`),
  lập luận "một owner" ở trên mất hiệu lực và phải xét lại.

---

## Dữ liệu chưa có — có cần đo không?

**Không chặn quyết định.** Concurrency tối đa **không phải ẩn số**: code clamp cứng 1..12, default 3
(`types/aiOffice.ts:335-342`), nên "1 team chạy tối đa bao nhiêu agent" đã trả lời được bằng code.

Thứ *đáng* đo (chỉ để sau này, không đổi hướng): mẫu telemetry `scheduler.getQueuedCount()` +
thời gian waiter nằm chờ trong run thật. Nếu `queuedCount` gần như luôn 0 thì fairness FIFO của
scheduler chưa bao giờ được chạy thật; nếu thường > 0 thì đó là bằng chứng scheduler là tính năng
đang dùng, càng không nên thay.

---

## (e) Ba câu coordinator hỏi (2026-12-01)

### 1. Phân biệt team ở đâu?

Có dữ liệu tường minh, **không có ở biên registry**.

- `ChatThread.scopeType: ChatScopeType` có `'team'` và `'game'` (`src/types/models.ts:243-253`);
  thread team do `ensureTeamThread` tạo với `scopeType: 'team'` (`teamTranscriptRepo.ts:95`), thread
  game là `'game'` (`AIOfficeGame.tsx:1131`).
- `ActiveScope = { type: ChatScopeType; id?; title? }` (`AIChatDrawer.tsx:385-389`, trùng
  `AIChatContext.tsx:4-8`) — shell đã có object type-aware.
- Nhưng `useChatTurn({ scopeKey, ... })` chỉ nhận **chuỗi** key (`useChatTurn.ts:78-81`), và key là
  `conversation:<id>` (`conversationRuntimeRegistry.ts:16-24`) — **không suy ra được scope type từ
  key**. Nên router phải nhận cờ từ chỗ dựng shell (`ActiveScope.type`), không đọc key.

**Quan trọng hơn: hôm nay chưa có đường nào tạo drawer với `type:'team'`.** Không `openChat` nào
truyền `{type:'team'}`; `chatScopeForAgent` (`aiOfficeGameModel.ts:398-404`) trả `{type:'team'}` nhưng
**0 caller production** (chỉ 1 test); `TeamWorkspace.tsx` không render `AIChatDrawer`. Nghĩa là guard
`ActiveScope.type === 'team'` hiện **không thể chạm tới** ⇒ router thêm vào là **zero behavior change**.
Đó là lý do hướng BỌC rẻ.

### 2. Lý do phải giữ cặp `abortAllChatTurns` + `aiTurnManager.abortAll()`

Ghi đúng câu này vào chỗ đó:

> `useChatTurn` chỉ gọi `aiTurnManager.registerTurn` khi `background === true`
> (`useChatTurn.ts:102`, `:160`), nên turn **foreground** của drawer KHÔNG có trong manager.
> Manager thì có turn team (`teamRunCoordinator.ts:2437` `team:<teamId>`, `:2448`
> `team:<teamId>:agent:<id>`) mà `abortAllChatTurns` **không** chạm tới (`teamRunRegistry` tạo runtime
> riêng per-agent, không nằm trong conversation registry). Hai tập **không giao nhau đầy đủ**:
> bỏ vế registry ⇒ Stop toàn cục bỏ sót drawer foreground; bỏ vế manager ⇒ bỏ sót team.

### 3. Rủi ro (1) — có hạn mức toàn cục đang áp không?

**Không có.** Đồng ý với coordinator: đây là *chưa làm*, không phải *rủi ro của BỌC*.

- Hạn mức bị enforce duy nhất là **per-team** `AiTeam.concurrencyLimit` (clamp 1..12, default 3,
  `types/aiOffice.ts:335-342`), chỉ scheduler của team đọc (`teamRunCoordinator.ts:4440`).
- `configProfiles.teamDefaults.concurrencyLimit` là **documentation-only**, import không ghi settings
  (`importProfile.ts:85-87`: "teamDefaults is documentation-only … no runtime team-creation path
  consumes a settings row").
- `ghostDevConfig.concurrencyCap` (1..12, default 6, `services/agents/ghostDevConfig.ts`) là hệ khác,
  không phải AI chat.
- Drawer/game hiện **không có trần nào**: registry chỉ serialize per-key
  (`conversationRuntimeRegistry.ts:313-355`), N conversation = N turn đồng thời.

Hệ quả đúng: tổng tải hiện = (N drawer tab không giới hạn) + (số team × 3). BỌC **không làm tệ hơn**
con số đó. Nếu sếp muốn một trần chung thì đó là việc **mới, độc lập** — và như (d) đã nói, chỗ đúng là
một limiter module, không phải registry.

## Việc Task 4 nên làm (nếu mở)

1. Scope router / facade (mục c.1) + chốt một writer cho control UI (c.2).
2. Bảng đối chiếu 4 method registry với hành vi coordinator (đã có sẵn dữ kiện ở (b)).
3. Test post-condition "chat row ⇒ log row" phải xanh — nó là test hiện có, không phải viết mới.
4. **Không** đụng `scheduler.ts`, `dispatchAssignment`, `leadTurnChain`.
