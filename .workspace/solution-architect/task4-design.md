# Task 4 — Design thi công: bọc scheduler (zero behavior change)

Ngày: 2026-12-01. Hướng đã chốt: **BỌC** ([task4-direction.md](task4-direction.md)).
Phạm vi: design-only. Không sửa `src/`.

---

## 0. Phát hiện quyết định phạm vi (đọc trước khi thi công)

**Hôm nay KHÔNG có đường nào đưa một team turn vào `ConversationRuntimeRegistry`.** Đã kiểm:

- `registry.submit(` chỉ có **3** call site production: `AIChatDrawer.tsx:1831` (drawer tab),
  `AIOfficeGame.tsx:1156` (game thread), `useChatTurn.ts:174` (0 caller production — chỉ test).
- Không `openChat({type:'team'})` nào tồn tại. `chatScopeForAgent` (`aiOfficeGameModel.ts:398-404`)
  trả `{type:'team'}` nhưng **0 caller production**.
- `TeamWorkspace.tsx` không render `AIChatDrawer`; nó gọi thẳng `coordinator.send` (`:721`).
- `src/services/ai/office/` **không import** `conversationRuntimeRegistry` (grep 0 hit).

⇒ "Facade ~50 dòng định tuyến" **không có lưu lượng để định tuyến**. Viết router bây giờ là code
chết. Cái thật sự cần — và rẻ — là **khoá cấu trúc**: chứng minh không ai mở được cửa thứ hai, và
không ai "dọn" mất cặp Stop. Đó là nội dung §1–§5 dưới đây.

---

## 1. File và điểm chạm chính xác

### 1.1 File mới (duy nhất)

| File | ~dòng | Nội dung |
|---|---|---|
| `src/components/ai/runtime/turnOwner.ts` | **~25** | Leaf thuần: ánh xạ `ChatScopeType → TurnOwner`, guard `assertConversationScope`. Không import registry, không import office. |

### 1.2 Điểm sửa (3 chỗ, mỗi chỗ 1–3 dòng)

| File:line | Việc |
|---|---|
| `src/components/ai/AIChatDrawer.tsx:652` (`currentScope`) | Ngay sau khi có `currentScope`, gọi guard; ném ra lỗi người dùng thấy được thay vì submit (lý do: hiện không tồn tại, xem §6.2). |
| `src/components/ai/AIOfficeGame.tsx:1156` | Không đổi — game thread là `scopeType:'game'`, owner là conversation. Ghi comment một dòng trỏ `turnOwner.ts` để lần sau không ai "unify" nhầm. |
| `src/components/ai/runtime/useChatTurn.ts:73,174` | Tham số optional `scopeType?: ChatScopeType`; nếu có thì assert trước `submit`. Không đổi chữ ký bắt buộc (0 caller production). |

### 1.3 TUYỆT ĐỐI không chạm (đã chốt)

- `src/services/ai/office/scheduler.ts` (toàn bộ)
- `dispatchAssignment` — `teamRunCoordinator.ts:3629-3719` (điểm release duy nhất `:3705-3717`)
- `leadTurnChain` — `teamRunCoordinator.ts:812`, `withLeadRuntime` `:1104-1107`
- `src/services/ai/office/teamRunRegistry.ts` (`:29-45`)

---

## 2. Bảng định tuyến

| Entry point | File:line | Owner | Có chạm cả hai? | Ai thắng |
|---|---|---|---|---|
| Drawer tab submit | `AIChatDrawer.tsx:1831` | Conversation registry | Không | registry (duy nhất) |
| Game modal chat | `AIOfficeGame.tsx:1156` | Conversation registry | Không | registry (duy nhất) |
| `useChatTurn` host | `useChatTurn.ts:174` | Conversation registry | Không | registry (0 caller prod) |
| Team chat (CEO/log) | `aiOfficeGameFlow.ts:35→66`; `TeamWorkspace.tsx:721` | Coordinator (`send`) | Không | coordinator (duy nhất) |
| Telegram headless | `telegramHeadlessWorker.ts:1741` → `telegramChatTurn.ts:148` | **Không ai** — loop riêng | Không | telegram tự sở hữu |
| Stop 1 drawer tab | `AIChatDrawer.tsx:816`, `:1440` | Conversation registry | Không | registry |
| Stop 1 agent | `teamRunCoordinator.ts:4518` (`registry.abort` = **TeamRunRegistry**) + `:4522` (`assignmentControllers`) | Coordinator | Không | coordinator |
| Dừng tất cả (nút) | `ActiveAiTurnIndicator.tsx:310-311` | **Cả hai** | **Có — bắt buộc** | **Union**: cả 2 call đều phải chạy |
| App exit | `useTeamRunTeardown.ts:24-26` | **Cả hai** | **Có — bắt buộc** | **Union**, thứ tự registry trước rồi dispose team |

**Bẫy đọc code (ghi vào design để reviewer không nhầm):** trong `teamRunCoordinator.ts`,
`registry` là `TeamRunRegistry` (`createTeamRunRegistry` `:1092`, kiểu ở `teamRunRegistry.ts:17-27`,
`abort(agentId)`), **không phải** `ConversationRuntimeRegistry`. Hai lớp khác nhau trùng tên biến.
→ `turnOwner.ts` cấm dùng từ `registry`; trả `'conversation' | 'team'`.

---

## 3. Chữ ký facade

```ts
// src/components/ai/runtime/turnOwner.ts
import type { ChatScopeType } from '../../../types/models';

/** Which owner admits a turn for this chat scope. `team` is coordinator-only, forever. */
export type TurnOwner = 'conversation' | 'team';

/**
 * Total map (not a switch with a default): adding a `ChatScopeType` becomes a compile error
 * here rather than a silent route to the conversation registry.
 */
const OWNER: Record<ChatScopeType, TurnOwner> = {
  global: 'conversation',
  task: 'conversation',
  cr: 'conversation',
  system: 'conversation',
  document: 'conversation',
  remote: 'conversation',
  game: 'conversation',
  // The team transcript is owned by `teamRunCoordinator` (scheduler + leadTurnChain +
  // per-agent runtimes). Handing it to the conversation registry would create a SECOND
  // owner for one turn and break "chat row ⇒ log row in one transaction".
  team: 'team',
};

export function turnOwnerForScope(type: ChatScopeType): TurnOwner {
  return OWNER[type];
}

export const TURN_OWNER_MISMATCH = 'TURN_OWNER_MISMATCH';

/** Shell-side guard: refuse before `registry.submit`, so no queue entry is ever created. */
export function assertConversationScope(type: ChatScopeType): void {
  if (OWNER[type] === 'team') {
    const error = new Error(`${TURN_OWNER_MISMATCH}: ${type} is owned by the team coordinator`);
    (error as Error & { code: string }).code = TURN_OWNER_MISMATCH;
    throw error;
  }
}
```

**Lý do tên/tham số:**

- `turnOwnerForScope` nhận `ChatScopeType` (không nhận `ActiveScope`, không nhận key) vì:
  (a) `ActiveScope.type` dùng đúng union đó ở cả hai nơi định nghĩa (`AIChatDrawer.tsx:385-389`,
  `AIChatContext.tsx:4-8`); (b) `useChatTurn` chỉ có `scopeKey: string` (`useChatTurn.ts:73`) —
  key là `conversation:<id>` (`conversationRuntimeRegistry.ts:16-24`) nên **không suy ngược được**
  type; bắt buộc truyền type tường minh.
- `Record<...>` chứ không `switch` + `default: 'conversation'`: TS bắt buộc thêm khoá khi union lớn
  lên. Đây là bất biến biên dịch, không phải comment.
- **Ai truyền cờ:** `AIChatDrawer` (đã có `currentScope` ở `:652`); `useChatTurn` caller truyền
  `scopeType` optional. `AIOfficeGame` không cần (game ≠ team).
- Không có `router`, không có interface trừu tượng: chỉ 1 hàm thuần + 1 guard.

---

## 4. Danh sách "không được đỏ" (post-condition + liên quan)

### 4.1 Post-condition "chat row ⇒ log row trong cùng transaction"

| Test | File:line |
|---|---|
| `dual-writes one chat row and one log row with the same id/createdAt and monotonic seq` | `tests/services/ai/office/dualWriteTeamMessages.test.ts:161` |
| `repairs a missing report projection in the caller transaction with same id/createdAt and next seq` | `tests/services/ai/office/dualWriteTeamMessages.test.ts:114` |
| `DB_OWNER_MISMATCH refuses a foreign instance before any row is written` | `tests/services/ai/office/dualWriteTeamMessages.test.ts:19` |
| `normalizes a blank replyToId and refuses cross-thread, self and cross-team replies before insert` | `tests/services/ai/office/dualWriteTeamMessages.test.ts:45` |
| `describe('dispatched report reply post-condition (261130-jy3)')` — 2 case | `tests/services/ai/office/reportReplyProjection.test.ts:99,100,129` |
| `projects an already-persisted message onto the log with the same id` | `tests/services/ai/office/teamEventLog.test.ts:143` |
| `persists all four attribution fields and bumps the thread updatedAt` | `tests/services/ai/office/teamTranscriptRepo.test.ts:80` |
| `dualWriteTeamMessage writes the SAME masked string to chat row and log row` | `tests/services/ai/teamDlpGate.test.ts:63` |
| `writes the message when the thread exists` / `refuses a missing thread and writes nothing` | `tests/services/ai/chatRepoThreadGuard.test.ts:29,36` |

### 4.2 Coordinator (scheduler / chaining / dispose)

| Nhóm | File:line |
|---|---|
| `Scheduler — one queue, plan order, every slot released (D-04, D-05, AIO-RUNTIME-05)` | `teamRunCoordinator.test.ts:3308` |
| `Termination guarantees (D-16, AIO-RUNTIME-01)` | `teamRunCoordinator.test.ts:2961` |
| `Team turn finishes so getActiveTurns() drains (D-19, AIO-RUNTIME-03)` | `teamRunCoordinator.test.ts:3208` |
| `one message primitive (37.1 §1.1)` | `teamRunCoordinator.test.ts:4987` |
| `amend race (WR-04)` | `teamRunCoordinator.test.ts:6013` |
| `Dispose — a live run ends in bounded time (D-11, D-18)` | `teamRunCoordinator.test.ts:4471` |
| toàn bộ `tests/services/ai/office/scheduler.test.ts` (26 case) | `:13,39,61,86,108,136` + 20 |
| toàn bộ `tests/services/ai/office/teamRunRegistry.test.ts` (7), `teamRunManager.test.ts` (9) | — |
| `drains every turn and writes nothing after the delete resolves` | `disposeMidRunDelete.test.ts:71` |
| `stopAgent clears card, phase, and stops the attempt` | `approvalCardLifecycle.test.ts:89` |

### 4.3 Registry + Stop/teardown

| Test | File:line |
|---|---|
| toàn bộ `tests/ai/conversationRuntimeRegistry.test.ts` (52 case; trọng yếu `:90` FIFO, `:123` Stop khi prepare, `:332` releaseView giữ turn) | — |
| `pagehide aborts every conversation with app-exit, then disposes team runs` | `tests/ai/chatTurnTeardown.test.tsx:13` |
| `disposes every retained run with the app-exit cause on pagehide` | `tests/hooks/useTeamRunTeardown.test.ts:44` |
| `renders a team capsule with the team icon and a confirmed global stop` | `tests/ai/ActiveAiTurnIndicator.test.tsx:82` |
| `abortTab aborts only the named tab` + 3 case | `tests/ai/tabTurnRegistry.test.ts:36-74` |
| toàn bộ `tests/ai/useChatTurn.test.tsx` (10 case) | — |

**Gate:** implement-worker chạy đúng danh sách này (scoped, không `npm test` full). Đỏ ở nhóm nào ⇒
dừng, không "sửa test cho xanh".

---

## 5. Test mới cần viết

### 5.1 `tests/ai/turnOwner.test.ts` (mới, ~40 dòng)

| Case | Assert |
|---|---|
| (a) team đi coordinator | `expect(turnOwnerForScope('team')).toBe('team')` |
| (b) drawer foreground đi registry | `for (const t of NON_TEAM) expect(turnOwnerForScope(t)).toBe('conversation')` — `NON_TEAM` là `ChatScopeType[]` **trừ** `'team'`, khai báo bằng mảng literal để TS đối chiếu union |
| (b2) bảng phủ toàn union | `const all: ChatScopeType[] = Object.keys(OWNER) as ChatScopeType[]` → `expect(new Set(all).size).toBe(new Set(ALL_SCOPES).size)`; `OWNER` là `Record<ChatScopeType,_>` nên thêm scope mới mà quên khoá = **lỗi biên dịch** |
| (b3) guard ném đúng mã | `expect(() => assertConversationScope('team')).toThrow(/TURN_OWNER_MISMATCH/)`; `expect(() => assertConversationScope('cr')).not.toThrow()` |
| (a2) guard mã lỗi đọc được | bắt error, `expect((e as {code?:string}).code).toBe('TURN_OWNER_MISMATCH')` |

### 5.2 `tests/ai/turnOwner.structure.test.ts` (mới, ~45 dòng) — chứng minh **(d) không owner thứ hai**

Cơ chế: **đọc source**, không import — cùng idiom đã có và đã được review ở
`tests/services/ai/chatDlp.structure.test.ts:18-35` (`walk` + `stripComments`).

```ts
const REGISTRY_IMPORT = /from\s+['"][^'"]*conversationRuntimeRegistry['"]/;
const ALLOWED = [
  'src/components/ai/runtime/conversationRuntimeRegistry.ts', // tự nó
  'src/components/ai/runtime/useChatTurn.ts',
  'src/components/ai/runtime/tabRuntimes.ts',
  'src/components/ai/runtime/turnAdapter.ts',
  'src/components/ai/runtime/requestRegistry.ts',
  'src/components/ai/AIChatDrawer.tsx',
  'src/components/ai/AIOfficeGame.tsx',
  'src/components/ai/ActiveAiTurnIndicator.tsx',
  'src/components/ai/aiOfficeGameChat.ts',
  'src/hooks/useTeamRunTeardown.ts',
];
```

| Case | Assert |
|---|---|
| (d1) allowlist chính xác | `expect(filesImportingRegistry().sort()).toEqual(ALLOWED.sort())` — thêm consumer mới ⇒ đỏ ⇒ phải review |
| (d2) tầng team không chạm registry | `expect(filesImportingRegistry().filter(f => f.startsWith('src/services/ai/office/'))).toEqual([])` |
| (d3) không ai bọc team key | quét `conversationKeyOf(` / `conversationKeyForTab(` với literal chứa `team:` ⇒ 0 hit (bắt được `conversationKeyOf({conversationId: 'team:...'})` nếu ai đó viết sau này) |
| (d4) scheduler vẫn là owner duy nhất | `readFileSync('src/services/ai/office/teamRunCoordinator.ts')` chứa `createTeamRunScheduler(` **và** không chứa `conversationRuntimeRegistry` — khoá chống "unify" |

### 5.3 (c) `abortAll` chạm cả hai tập — pin cấu trúc

Thêm vào `tests/ai/turnOwner.structure.test.ts`:

| Case | Assert |
|---|---|
| (c1) nút Dừng tất cả gọi cả hai | source `src/components/ai/ActiveAiTurnIndicator.tsx` chứa **cả** `abortAllChatTurns(` **và** `aiTurnManager.abortAll()` |
| (c2) app exit gọi cả hai, đúng thứ tự | source `src/hooks/useTeamRunTeardown.ts`: index của `abortAllChatTurns(` **<** index của `disposeAllRuns(` |
| (c3) hành vi thật (đã có, không viết lại) | `tests/ai/chatTurnTeardown.test.tsx:13` + `useTeamRunTeardown.test.ts:44` |

Lý do pin bằng source: cặp call này **không thể** để một owner thứ ba "dọn" — comment hiện tại
(`ActiveAiTurnIndicator.tsx:304-309`) nói bằng văn xuôi, và văn xuôi đã từng bị xoá. Test thì không.

**Ghi kèm vào code (1 khối comment, ngay trên cặp call):**

> Hai chủ sở hữu, cả hai bắt buộc: `useChatTurn` chỉ đăng ký `aiTurnManager` khi
> `background === true` (`useChatTurn.ts:102`, `:160`) nên turn FOREGROUND của drawer không có trong
> manager; ngược lại manager chứa turn team (`teamRunCoordinator.ts:2437`, `:2448`) mà
> `abortAllChatTurns` không chạm tới (team dùng `TeamRunRegistry` riêng, không phải conversation
> registry). Bỏ vế nào cũng bỏ sót một tập. Pin bởi `turnOwner.structure.test.ts` case (c1).

---

## 6. Điều kiện dừng (đọc trước khi code)

### 6.1 Điểm BỌC KHÔNG zero-behavior-change → không có, nhưng có 1 chỗ phải nói rõ

Việc duy nhất đổi hành vi là **từ chối** một scope `'team'` nếu có ai đó mở drawer với scope đó.
Đường đó **hôm nay không tồn tại** (§0), nên zero behavior change giữ đúng. Nếu implement-worker
phát hiện một đường như vậy ⇒ **dừng, báo coordinator**, vì khi đó cần quyết định sản phẩm (§6.3).

### 6.2 Hoãn: router/facade định tuyến đầy đủ

Không viết. Không có lưu lượng. Thêm khi — và chỉ khi — có đường thật mở team chat trong drawer
(`openChat({type:'team'})`), lúc đó mới cần map `ActiveScope → coordinator` + UI trạng thái team turn
trong drawer. Ghi `ponytail:` trong `turnOwner.ts`: *"chưa có shell team; thêm router khi tồn tại
đường mở team chat trong drawer"*.

### 6.3 Hoãn: tính năng "click agent trong game → chat với team"

`chatScopeForAgent` (`aiOfficeGameModel.ts:398-404`) là tàn dư của ý định này, **0 caller**. Nếu sếp
muốn nó sống, đó là **feature mới** (drawer phải render turn do coordinator sở hữu: subscribe
`coordinator.subscribe`, hiển thị `AgentRunState`), không phải Task 4. Không đụng trong wave này.

### 6.4 Hoãn: đổi tên `registry` trong `teamRunCoordinator.ts`

Trùng tên với `ConversationRuntimeRegistry` là bẫy đọc code (§2). Đổi tên (`teamRegistry`) là
refactor cơ học nhưng chạm 4791 dòng + test đang khoá chuỗi (`aiOfficeGameFlowV3.test.ts:147`).
Không làm trong Task 4. Ghi backlog.

### 6.5 Ngoài phạm vi: Telegram headless

`telegramChatTurn.ts:148` tự gọi `runAiOrchestratorLoop`, không registry, không coordinator. Đây là
shell thứ ba **đúng theo thiết kế hiện tại** (security shell riêng). Không "unify" nó trong Task 4.

---

## 7. Thứ tự thi công

1. `turnOwner.ts` + `tests/ai/turnOwner.test.ts` → xanh.
2. `tests/ai/turnOwner.structure.test.ts` (d1–d4, c1–c2) → **phải xanh trước khi sửa `src`** để
   chứng minh trạng thái hiện tại đã đúng bất biến.
3. Guard ở `AIChatDrawer.tsx:652` + `scopeType?` ở `useChatTurn.ts` → chạy lại §4.
4. Comment pin ở `ActiveAiTurnIndicator.tsx:310` (§5.3).
5. `npx tsc --noEmit` + eslint scoped + danh sách §4 (scoped, KHÔNG full suite).
