# DESIGN — Fix 8 finding mở Phase 2 Task 1 (unified AI engine)

Ngày: 2026-11-30 · HEAD verify: `545c5404` · Branch: `pre-v1.6-baseline`
Nguồn: `.planning/CHECKPOINT-UNIFIED-AI-ENGINE.md`
Review: `DESIGN-REVIEW.md` — vòng 1 (3 HIGH / 4 MEDIUM / 4 LOW), vòng 2 (2 HIGH / 3 MEDIUM / 2 LOW), vòng 3 (1 HIGH / 2 MEDIUM / 2 LOW), vòng 4 (0 HIGH / 1 MEDIUM / 3 LOW — APPROVE IMPLEMENT)

## Revision log

| Rev | Nội dung |
|---|---|
| 1 | Bản đầu: 5 task A–E |
| 2–3 | Tự rà trước review: preparer lazy trong slot, null-safety, viewStateCache, eager user row, dedupe clear, test path game |
| 4 | Đóng toàn bộ DESIGN-REVIEW: HIGH-1 (không xoá UI lượt đang chạy / không ẩn card khi queue; reset trong preparer), HIGH-2 (per-turn data qua `GameTurnHolder`, không qua deps tĩnh), HIGH-3 (bỏ singleton cứng; `createTabTurnRegistry` độc lập + seam `installSharedRuntimeRegistry`), MEDIUM-4 (test path game + source-assert), MEDIUM-5 (`TurnAbortedError` không hiện lỗi), MEDIUM-6 (deps deref ref), MEDIUM-7 (DoD scope host/shell), LOW-8 (`viewStateCache`), LOW-9 (queue thay drop), LOW-10 (indicator `abortAllChatTurns`), LOW-11 (chấp nhận, ghi rõ) |
| 5 | Tự rà sau review: prelude-token theo tab ghi đè ⇒ send nhanh thứ hai làm send thứ nhất mất lượt dù user row đã ghi. Đổi sang `sendId` + `cancelledSendsRef` + `sendsByTabRef`. |
| **6** | **Đóng ROUND 2** (2 HIGH + 3 MEDIUM + 2 LOW). Thay toàn bộ state bookkeeping ở host bằng **một** cơ chế registry: `TurnSlot.isCancelled()` cho preparer, `Entry.activePending`, `ConversationPhase` (idle/queued/preparing/running) trong view state ⇒ xoá `preludeTabs`, `preludeTokenRef`, `preludeSeqRef`, `cancelledSendsRef`, `sendsByTabRef`, `currentSendByTabRef`, `pendingCount`. `acquireSharedRegistry(db)` adopt-thay-vì-tạo-mới. Game holder overwrite-only, không clear. |
| **9** | **Chốt M-1 + E-M1** (mâu thuẫn giữa UAT và §C-test#1; và chủ sở hữu kép ở "Dừng tất cả"). M-1 = **(a) composer disable khi stream là hành vi đúng** — UI drawer không cho gửi khi đang stream; queue chỉ sống ở đường approval-park, retry và game chat. Sửa kỳ vọng test §C; ghi rõ hệ quả UX. E-M1 = xác nhận bất biến 2-owner + 1 grep kiểm. Không đổi cơ chế. |
| **8** | **Đóng ROUND 4** (0 HIGH; 1 MEDIUM / 3 LOW — duyệt APPROVE IMPLEMENT). `acquireSharedRegistry(db)` gọi thẳng ở mọi call site (bỏ short-circuit `getInstalled() ?? …`); game deps một nguồn `prepared.deps`; test holder đổi thành unit 2-deps-chung-holder; note abort-giữa-runLoop vô hại. Không đổi cơ chế. |
| **7** | **Đóng ROUND 3** (1 HIGH / 2 MEDIUM / 2 LOW). Holder chuyển sang module-scoped 1-per-`GAME_CHAT_KEY`; `registry.retry(key)` enqueue để pump serialize; `acquireSharedRegistry` không abort trong render (retire bằng microtask); note sort ms + drain. |

## 0. Nguyên tắc kiến trúc (bất biến khi implement)

1. `createChatTurnRuntime` là engine DUY NHẤT cho 3 shell (drawer / team-chat UI / game modal). Không tạo runtime thứ hai ở host/shell nào.
2. `ConversationRuntimeRegistry` là owner DUY NHẤT của turn lifecycle ở host. Host chỉ attach/detach **view alias**.
3. Đóng shell / unmount / đổi tab = `releaseView`. Chỉ Stop người dùng hoặc app-exit = `abort`.
4. Registry fan-out sự kiện tới mọi view đang subscribe ⇒ view mở lại đọc state sống, không tạo runtime mới.
5. Không placeholder deps. Thiếu deps = fail-fast.
6. **Dữ liệu đổi theo lượt (roster game, history, channel) KHÔNG được nhét vào deps tĩnh.** Deps được tạo 1 lần/entry; per-turn data đi qua request hoặc qua holder mà deps đọc tại thời điểm chạy (§D1b).

Ngoại lệ có chủ đích, không thuộc wave này: `src/services/ai/office/teamRunRegistry.ts:38` tạo 1 `createChatTurnRuntime` **mỗi agent team** (batch song song hợp lệ, không phải host shell). DoD chỉ kiểm host/shell (§9).

### Hệ quả thiết kế: registry wrap callbacks

```ts
const createEntryRuntime = (entry: Entry, deps: ChatTurnRuntimeDeps): ChatTurnRuntime =>
  createChatTurnRuntime({
    ...deps,
    onStatus: (status) => {
      entry.status = status;
      if (status === 'preparing') entry.streamingText = '';
      if (status !== 'awaiting-approval') entry.pendingApproval = null;
      deps.onStatus?.(status);
      notify(entry);
    },
    onDelta: (text) => {
      entry.streamingText += text;
      deps.onDelta?.(text);
      notify(entry);
    },
    onToolEvent: (event) => {
      entry.toolEvents = capToolEvents(entry.toolEvents, event);
      deps.onToolEvent?.(event);
      notify(entry);
    },
    onAwaitingApproval: (info) => {
      entry.pendingApproval = info;
      deps.onAwaitingApproval?.(info);
      notify(entry);
    },
  });
```

`notify` đồng bộ; drawer đã coalesce 50ms ở `useTabRuntimes`.

## 1. Task A — Registry hardening

**Files**: `src/components/ai/runtime/conversationRuntimeRegistry.ts`, `src/components/ai/runtime/tabRuntimes.ts`, `tests/ai/conversationRuntimeRegistry.test.ts`, `tests/ai/tabTurnRegistry.test.ts`.

### A1. Entry state: một nguồn, không placeholder

```ts
export const RUNTIME_DEPS_UNRESOLVED = 'RUNTIME_DEPS_UNRESOLVED';
export const RUNTIME_REGISTRY_ALREADY_INSTALLED = 'RUNTIME_REGISTRY_ALREADY_INSTALLED';

/** Host chỉ đọc. Registry cập nhật qua notify(). */
export type ConversationPhase = 'idle' | 'queued' | 'preparing' | 'running';

export interface ConversationViewState {
  status: ChatTurnStatus;
  phase: ConversationPhase;
  running: boolean;        // phase === 'running'
  queuedCount: number;     // số lượt chờ slot
  streamingText: string;
  toolEvents: ChatTurnToolEvent[];
  pendingApproval: ChatTurnApprovalInfo | null;
}

export const EMPTY_VIEW_STATE: ConversationViewState = {
  status: 'idle', phase: 'idle', running: false, queuedCount: 0,
  streamingText: '', toolEvents: [], pendingApproval: null,
};

/** Preparer checkpoint handle. `abort` set cờ này NGAY, kể cả khi preparer đang await. */
export interface TurnSlot {
  isCancelled(): boolean;
}

interface PendingTurn {
  /** 'submit' = build request trong slot; 'retry' = dùng lastRequest của engine. */
  kind: 'submit' | 'retry';
  prepare?: (slot: TurnSlot) => Promise<ChatTurnRequest>;
  resolve: (outcome: Outcome) => void;
  reject: (error: unknown) => void;
  cancelled: boolean;
}

interface Entry {
  runtime: ChatTurnRuntime | null;      // null = chưa materialize
  deps: ChatTurnRuntimeDeps | null;
  views: Set<string>;
  listeners: Set<() => void>;
  queue: PendingTurn[];
  /** R2-MEDIUM-3: giữ CHÍNH pending đang ở slot (không phải boolean). */
  activePending: PendingTurn | null;
  /** 'running' chỉ set sau khi prepare xong, ngay trước runtime.start. */
  phase: ConversationPhase;
  dedupe: Map<string, Promise<Outcome>>;
  /** R3-MEDIUM-1 + tự kiểm: một retry sống tại một thời điểm; click đôi không nhân đôi lượt. */
  retryInFlight: Promise<Outcome> | null;
  status: ChatTurnStatus;
  streamingText: string;
  toolEvents: ChatTurnToolEvent[];
  pendingApproval: ChatTurnApprovalInfo | null;
  /** LOW-8: object ổn định cho useSyncExternalStore. */
  viewStateCache: ConversationViewState;
}
```

`notify(entry)` là cửa DUY NHẤT cập nhật view state:

```ts
const derivePhase = (entry: Entry): ConversationPhase =>
  entry.phase === 'running'
    ? 'running'
    : entry.activePending
      ? 'preparing'
      : entry.queue.length > 0
        ? 'queued'
        : 'idle';

const notify = (entry: Entry): void => {
  const phase = derivePhase(entry);
  const cached = entry.viewStateCache;
  // Idempotent: `useSyncExternalStore` so sánh bằng Object.is, nên cache phải giữ nguyên
  // reference khi không có gì đổi. Không có early-return ⇒ render thừa (không loop, nhưng phí).
  if (
    cached.status === entry.status && cached.phase === phase &&
    cached.queuedCount === entry.queue.length &&
    cached.streamingText === entry.streamingText &&
    cached.toolEvents === entry.toolEvents && cached.pendingApproval === entry.pendingApproval
  ) return;
  entry.phase = phase;
  entry.viewStateCache = {
    status: entry.status, phase, running: phase === 'running',
    queuedCount: entry.queue.length, streamingText: entry.streamingText,
    toolEvents: entry.toolEvents, pendingApproval: entry.pendingApproval,
  };
  entry.listeners.forEach((listener) => listener());
};
```

Mọi mutation (`onStatus/onDelta/onToolEvent/onAwaitingApproval`, `enqueue`, `pump`, `abort`, notify) kết thúc bằng `notify(entry)`. Cache giữ cùng reference giữa hai lần notify.

```ts
const materialize = (entry: Entry, key: ConversationKey, viewId: string, createDeps?: () => ChatTurnRuntimeDeps): ChatTurnRuntime => {
  if (entry.runtime) return entry.runtime;
  const deps = createDeps?.() ?? entry.deps ?? (factory ? factory(key, viewId) : null);
  if (!deps) throw new Error(RUNTIME_DEPS_UNRESOLVED);
  entry.deps = deps;
  entry.runtime = createEntryRuntime(entry, deps);
  return entry.runtime;
};
```

Null-safety bắt buộc (entry có thể chỉ mới `subscribeView`):

- `abort(key)`: `activePending.cancelled = true` (nếu có) → queue: `cancelled = true` + reject `TurnAbortedError` → `dedupe.clear()` → `retryInFlight = null` → `runtime?.abort()` → `notify`.
  **Idempotent và không chờ**: lượt đang prepare vẫn ở `activePending` sau `abort` (chỉ pump `finally` nhả slot), nên `abort` gọi 2 lần chỉ set cờ lại — preparer tự bail ở checkpoint kế / sau `await` dài. `phase` vẫn `preparing` đến khi pump `finally` chạy ⇒ Stop 2 lần không làm nhảy UI.
- `getSnapshot()`: chỉ entry có `runtime !== null`.
- `getViewState(key)`: `entry?.viewStateCache ?? undefined`.

### A2. `submit` — preparer lazy + options object

```ts
type PreparedRequest = ChatTurnRequest | ((slot: TurnSlot) => Promise<ChatTurnRequest>);

submit(
  key: ConversationKey,
  prepared: PreparedRequest,
  options: { createDeps?: () => ChatTurnRuntimeDeps; viewId?: string; clientTurnId?: string } = {}
): Promise<Outcome>

/** R3-MEDIUM-1: retry đi qua queue như một lượt, engine dùng lastRequest của nó. */
retry(key: ConversationKey, options: { viewId?: string } = {}): Promise<Outcome>
```
`enqueue` → `ensure(key, options.viewId ?? 'submit')` → `materialize(...)` **trước** khi push queue (fail-fast ở call site).

`retry(key)` yêu cầu entry **đã materialize** (`RUNTIME_DEPS_UNRESOLVED` nếu chưa — không có gì để retry). Nó push `{ kind:'retry' }` và pump serialize như lượt thường. `runtime.retry()` ném `NO_TURN_TO_RETRY` khi chưa có `lastRequest`; lỗi đó propagate nguyên vẹn (không bị đổi thành `TurnAbortedError`).

**Dedupe retry** (bắt buộc — nếu không, double-click sinh 2 lượt retry vì retry không có `clientTurnId`):

```ts
retry(key, options = {}) {
  const entry = entries.get(key);
  if (!entry?.runtime) return Promise.reject(new Error(RUNTIME_DEPS_UNRESOLVED));
  if (entry.retryInFlight) return entry.retryInFlight;      // đang chạy hoặc đang xếp
  const promise = enqueue(key, { kind: 'retry', ... }, options);   // dedupe riêng ở retryInFlight
  entry.retryInFlight = promise;
  void promise.finally(() => { if (entry.retryInFlight === promise) entry.retryInFlight = null; }).catch(() => {});
  return promise;
}
```
`abort(key)` clear `retryInFlight` cùng `dedupe` (retry bị Stop phải gửi lại được).

### A2b. Prelude chạy trong slot queue (không chồng với turn đang chạy)

Bỏ guard `isRunning()` mà build prelude ngay ⇒ hai prelude cùng thread chồng nhau: `compactThreadContext` ghi boundary giữa turn đang chạy, `getMessagesByThreadId` đọc history nửa vời, user row thứ hai ghi vào thread đang chạy. Đây là lý do guard cũ tồn tại; bỏ guard mà giữ prelude trước `submit` là đổi bug drop thành bug race.

```ts
const pump = (entry: Entry): void => {
  if (entry.activePending || entry.queue.length === 0) { notify(entry); return; }
  const next = entry.queue.shift()!;
  entry.activePending = next;
  entry.phase = 'preparing';
  notify(entry);
  void (async () => {
    const slot: TurnSlot = { isCancelled: () => next.cancelled };
    try {
      let outcome: Outcome;
      if (next.kind === 'retry') {
        // R3-MEDIUM-1: retry là một pending như mọi lượt ⇒ pump serialize nó.
        if (next.cancelled) throw new TurnAbortedError('user-stop');
        entry.phase = 'running';
        notify(entry);
        outcome = await entry.runtime!.retry();
      } else {
        const request = next.cancelled ? null : await next.prepare!(slot);
        // Check đồng bộ ngay trước start: không có await giữa check và start ⇒ Stop không chen.
        if (!request || next.cancelled) throw new TurnAbortedError('user-stop');
        entry.phase = 'running';
        notify(entry);
        outcome = await entry.runtime!.start(request);
      }
      next.resolve(outcome);
    } catch (error) {
      next.reject(error);
    } finally {
      // Chỉ lượt này giữ slot ⇒ nó là lượt duy nhất được phép hạ phase.
      entry.activePending = null;
      entry.phase = 'idle';
      notify(entry);
      pump(entry);
    }
  })();
};
```

`PendingTurn` thêm `kind: 'submit' | 'retry'`; `prepare` chỉ bắt buộc khi `kind === 'submit'`.

`TurnAbortedError` (export + `isTurnAbortedError`) — MEDIUM-5: host phân biệt "user Stop" với lỗi thật.

**R2-MEDIUM-1 đóng**: không còn Set/Map song song ở host. Huỷ lượt = `abort(key)`; nó phủ cả ba nơi: `activePending` (đang prepare), `queue`, và runtime. Preparer thấy huỷ qua `slot.isCancelled()` tại từng checkpoint (thay `preludeIsStale()` cũ). Không có bookkeeping nào để rò/phình.

**R2-MEDIUM-3 đóng**: `entry.activePending` giữ reference ⇒ `abort` set cờ được cho lượt đang prelude. Ca send0 đang prepare + send1 queued + Stop: `activePending.cancelled = true` ⇒ send0 bail trước `runtime.start`; pump finally reject, queue đã bị reject ⇒ send1 không start. Test A5 bắt đúng ca này.

### A2c. User row eager-save (ngoài slot)

Tin vừa gửi phải hiện trong transcript **ngay**, không chờ slot:

- **Eager**: **khởi động** promise `saveMessage(...)` ngay (không await) ⇒ transcript cập nhật ngay khi Dexie commit, và eager vẫn hoàn toàn đồng bộ ⇒ hai send liên tiếp submit đúng thứ tự bấm (không phụ thuộc thứ tự resolve của Dexie).
- **Preparer**: `const saved = await userRowPromise` (trong slot) → `retryUserMessageId: saved.id` + `persistUserMessage: false`. `chatTurnRuntime.ts:374-397` match ⇒ không ghi thêm row; `persistUserMessage:false` là khoá kép kể cả row bị xoá.
- Nếu `saveMessage` reject: preparer throw ⇒ lượt reject, catch hiện lỗi thật (`request_failed`) — không nuốt.

Đánh đổi (đã có ở HEAD, giữ nguyên): lượt bị Stop trước slot hoặc prelude refuse (thiếu API key, clarify vượt lượt) ⇒ user row vẫn nằm trong transcript. `handleSendTurn` hiện cũng ghi row trước check `apiKey` (`AIChatDrawer.tsx:1561` vs `1638`), nên đây không phải regression; `void userRowPromise.catch(() => {})` chỉ để không có unhandled rejection khi không ai await.

### A2d. Dedupe/cancel dọn map

`abort` clear `dedupe`. `entry.queue.length` đọc qua `viewState.queuedCount` (đã gộp ở §A3). Test: sau abort, submit lại cùng `clientTurnId` chạy như lượt mới.

### A3. View state pull-model

```ts
subscribeView(key, viewId, listener): () => void;   // ensure(key, viewId), không materialize
getViewState(key): ConversationViewState | undefined;  // entry.viewStateCache (stable ref)
viewsOf(key): readonly string[];
peek(key): ChatTurnRuntime | undefined;   // KHÔNG ensure, KHÔNG materialize — hỏi "đã từng có lượt chưa"

```

`queuedCount` và `pendingCount` gộp: host đọc `viewState.queuedCount` — không cần method riêng (R2: `pendingCount` lặp nguồn với view state).

`EMPTY_VIEW_STATE` là hằng module-level (cùng reference) để fallback `useSyncExternalStore` không loop khi entry chưa tồn tại.

### A3b. Không evict entry (deliberate)

Requirement 8 cấm evict khi `views` rỗng (background sống qua tắt tab/modal). Entry chỉ chết khi app-exit. `ponytail:` comment ở `releaseView`: nếu đo được memory, thêm eviction khi `views.size===0 && !activePending && queue.length===0 && phase==='idle'` — chưa làm.

### A3c. Deps không stale

Deps materialize 1 lần/entry. Mọi giá trị đổi theo thời gian phải đọc **qua ref tại thời điểm callback chạy** (§D1, §2 B). Registry factory (`createTabTurnRegistry(createDeps)`) chỉ áp cho entry **chưa** materialize.

### A4. Registry độc lập + acquire/adopt + retire ngoài render (HIGH-C, R2-HIGH-2, R3-MEDIUM-2)

`createTabTurnRegistry` giữ nguyên hình dạng HEAD (trả registry **độc lập**, factory optional) ⇒ `tests/ai/tabTurnRegistry.test.ts` xanh, không rò state giữa test.

Thay seam install bằng **một** hàm acquire có ngữ nghĩa adopt:

```ts
/**
 * Trả registry DUY NHẤT đang sống cho `db` này.
 * - Chưa có → tạo mới + cài.
 * - Đã có + cùng db → ADOPT (trả nguyên instance).
 * - Đã có + khác db → cài registry MỚI ngay, rồi RETIRE registry cũ trên microtask
 *   (`queueMicrotask` → abortAll('app-exit') + drainPersistence). Không abort đồng bộ:
 *   acquire được gọi từ thân render (AIChatDrawer:642) và abort phát `onStatus` →
 *   setState trong render (R3-MEDIUM-2).
 */
export function acquireSharedRegistry(db: TaskPlannerDatabase): ConversationRuntimeRegistry;

/** Chờ mọi registry đã retire xong (test/teardown). */
export function awaitRetiredRegistries(): Promise<void>;

export function getInstalledRuntimeRegistry(): ConversationRuntimeRegistry | null;
export function abortAllChatTurns(reason?: 'user-stop' | 'app-exit'): void;   // no-op nếu chưa có
/** Chỉ test/app teardown: abort + bỏ tham chiếu. */
export function resetSharedRegistry(reason?: 'user-stop' | 'app-exit'): void;
```

`installSharedRuntimeRegistry` **không export** nữa (R2-LOW-2): mọi đường cài đi qua `acquireSharedRegistry` hoặc `resetSharedRegistry` — bất biến "một registry sống" chỉ thực thi ở một chỗ.

**R3-MEDIUM-2 — không side effect React-observable trong acquire:**

```ts
let installed: { registry: C; db: TaskPlannerDatabase } | null = null;
let retiring: Promise<void> = Promise.resolve();

export function acquireSharedRegistry(db: TaskPlannerDatabase): C {
  if (installed && installed.db === db) return installed.registry;
  const next = createTabTurnRegistry();
  const previous = installed;
  installed = { registry: next, db };
  if (previous) {
    // Retire ngoài render: abort() publish onStatus → host setState. Trong render thì
    // React cảnh báo "Cannot update a component while rendering" (và StrictMode double-render).
    retiring = retiring.then(async () => {
      previous.registry.abortAll('app-exit');
      await previous.registry.drainAllPersistence();   // R3-LOW-2: chờ assistant row đang ghi
    }).catch(() => {});
  }
  return next;
}

export async function awaitRetiredRegistries(): Promise<void> { await retiring; }
```

`acquire` **thuần đồng bộ, không phát callback React-observable** ⇒ gọi được trong render và trong `useMemo`. `getInstalledRuntimeRegistry()` đọc `installed?.registry ?? null` — trỏ registry **mới** ngay, registry cũ đang retire nền.

StrictMode double-render: lần render thứ hai gọi `acquire(db)` với **cùng** db ⇒ nhánh adopt, không tạo registry, không retire. Retire chỉ xảy ra khi `db` prop **thực sự** đổi.

`resetSharedRegistry(reason)` = `installed?.registry.abortAll(reason)` + `installed = null`, rồi `retiring = retiring.then(() => …)` — test/teardown `await awaitRetiredRegistries()` sau `reset`.

`ConversationRuntimeRegistry` thêm `drainAllPersistence(): Promise<void>` (`Promise.all` các `runtime.drainPersistence()`) — cần cho R3-LOW-2.

**R3-LOW-2 (đánh đổi có chủ đích)**: db-swap **không** block render để chờ drain; nó retire nền và `awaitRetiredRegistries()` dành cho test/teardown. Lý do: render không được await; row assistant vào db cũ là best-effort giống app-exit `pagehide`. Nếu db cũ là sqlite đã đóng, row có thể mất — chấp nhận, ghi §8.

**Drawer** (`AIChatDrawer.tsx:642`) bỏ `globalTabTurnRegistry`/`globalDbInstance`:
```ts
// R3-MEDIUM-2: acquire thuần đồng bộ, không callback → an toàn trong render/useMemo.
const registry = useMemo(() => acquireSharedRegistry(db), [db]);
turnRegistryRef.current = registry;
```
`useMemo([db])` cần thiết để mỗi render không tạo promise/khung mới; `acquire` tự idempotent khi cùng db.

**Không có deps factory ở mức registry**: mọi `get`/`submit` phải truyền `createDeps` của chính host. Nhờ vậy adopt không có "factory của ai thắng": drawer entry materialize bằng drawer deps, game entry bằng game deps. `createConversationRuntimeRegistry(factory)` vẫn nhận factory tuỳ chọn cho test, nhưng `acquireSharedRegistry` không truyền gì.

**Game / `useChatTurn` — gọi thẳng `acquireSharedRegistry(db)`** (R4-MEDIUM-1):
```ts
const registry = acquireSharedRegistry(db);   // idempotent: cùng db → adopt
```
`acquire` đã adopt khi cùng db nên short-circuit `getInstalled() ?? …` là nhánh thừa — hai đường cùng ngữ nghĩa nhưng chỉ một đường được test. Bỏ hẳn; `getInstalledRuntimeRegistry()` chỉ còn cho đọc không-cài (badge/debug/test). Không còn `ensureDefaultViewRegistry`, không truyền factory vào `acquire`.

**Call-site list (đã đổi, phải giữ khi implement):**
| File | Dòng | Trước | Sau |
|---|---|---|---|
| `AIChatDrawer.tsx` | bỏ `globalTabTurnRegistry`/`globalDbInstance` (~642) | `useMemo` cài cũ | `useMemo(() => acquireSharedRegistry(db), [db])` |
| `useChatTurn.ts` | ~84-150 | `getInstalled() ?? …` | `acquireSharedRegistry(depsRef.current.db)` |
| `AIOfficeGame.tsx` | `sendGameChat` | `getInstalled() ?? …` | `acquireSharedRegistry(db)` |
| `aiOfficeGameChat` test | §D3 | `getInstalled() ?? …` | `createTabTurnRegistry()` cục bộ (test isolation, không chạm singleton) |

**R2-HIGH-2 đóng — trace ca game-trước-drawer:**
1. Game bấm Gửi trước: `acquireSharedRegistry(db)` chưa có → tạo A, cài A; `submit(..., { createDeps: () => prepared.deps })` materialize entry game trong A.
2. Drawer mount sau: `acquireSharedRegistry(db)` → đã có A **cùng db** → **ADOPT**: trả A, không tạo B; tab drawer materialize deps riêng khi `get()`.
3. Turn game còn trong A; app-exit/badge đọc A. Một owner duy nhất.

`createDeps` của caller thứ hai bị bỏ qua (entry đã materialize giữ deps cũ) — đúng §A3c: deps phải tự deref ref, không phụ thuộc closure của host nào. Ghi rõ trong docstring hàm.

### A5. Test (`conversationRuntimeRegistry.test.ts`)

- `get` không deps → `throw /RUNTIME_DEPS_UNRESOLVED/`; `peek` vẫn `undefined`.
- Entry chỉ `subscribeView`: `abort` không throw, `getSnapshot()` rỗng, `getViewState().status === 'idle'`, `queuedCount === 0`.
- Preparer lazy: 2 submit, `prepare` của lượt 2 **không** chạy trước khi lượt 1 settle; `phase` lần lượt `preparing → running → idle/queued`.
- Preparer cancel giữa await: send0 prepare treo, send1 queued, `abort(key)` → cả hai reject `TurnAbortedError`, `runLoop` spy **không** gọi lần nào.
- Cancel đúng lượt: send0 chạy xong, send1 đang prepare → `abort` chỉ làm send1 bail, `runLoop` gọi **1** lần.
- `getViewState` cùng reference giữa hai lần gọi; đổi reference sau `notify`; `phase` chuyển `preparing`/`running` đúng.
- `releaseView`: alias mất, turn vẫn chạy (`phase === 'running'`).
- `acquireSharedRegistry(dbA)` hai lần → cùng instance (adopt).
- `acquireSharedRegistry(dbB)` sau `dbA` → instance khác **ngay**; ở thời điểm trả về, registry cũ **chưa** abort (assert spy chưa gọi ⇒ chứng minh không side effect trong render/acquire); sau `await awaitRetiredRegistries()` thì cũ đã abort + `drainAllPersistence` đã gọi.
- `resetSharedRegistry()` → `getInstalled() === null`; `await awaitRetiredRegistries()` không throw.
- Adopt không tranh chấp factory: cài A bằng `submit(..., {createDeps: gameDeps})`, rồi `get(key2, 'drawer', () => drawerDeps)` → entry 2 dùng `drawerDeps` (spy), entry 1 vẫn dùng `gameDeps`.
- `abortAllChatTurns` khi chưa có registry = no-op; sau `acquire` → abort mọi conversation.
- `retry` trong queue: submit đang chạy + `retry(key)` → `runtime.retry` **không** chạy trước khi lượt 1 settle; `runLoop` gọi đúng thứ tự.
- `createTabTurnRegistry` hai lần → hai runtime độc lập, `getSnapshot` không rò.

Verify: `npx vitest run tests/ai/conversationRuntimeRegistry.test.ts tests/ai/tabTurnRegistry.test.ts`

Commit: `fix(ai-runtime): registry một-nguồn (slot cancel, phase, acquire/adopt), fail-fast deps (261130-q5y)`.

## 2. Task B — `useChatTurn` dùng registry, unmount chỉ releaseView

**Files**: `src/components/ai/runtime/useChatTurn.ts`, `tests/ai/useChatTurn.test.tsx`.

- Xoá `globalScopeTurnRuntimes`, `globalConversationRuntimes`.
- `const viewId = useId()`; `const key = conversationScopeKey({ scopeKey, threadId: '' })`.
- Registry: `const registry = acquireSharedRegistry(depsRef.current.db);` — gọi thẳng (R4-MEDIUM-1); `acquire` adopt khi cùng db nên hook luôn thấy registry đang sống (§A4).
- `runtime = useMemo(() => registry.get(key, viewId, () => buildDeps()), [registry, key, viewId])`.

**MEDIUM-6 — deps callback deref ref, không đóng băng**:

```ts
const buildDeps = (): ChatTurnRuntimeDeps => ({
  // primitive/stable
  db: depsRef.current.db,
  // callback: deref depsRef.current tại thời điểm gọi, giữ liveness như HEAD
  runLoop: (options) => depsRef.current.runLoop(options),
  saveMessage: (...args) => depsRef.current.saveMessage(...args),
  describeMutation: (...args) => depsRef.current.describeMutation(...args),
  ...(depsRef.current.preparePatch ? { preparePatch: (...a) => depsRef.current.preparePatch!(...a) } : {}),
  ...(depsRef.current.enforceRequest ? { enforceRequest: (r) => depsRef.current.enforceRequest!(r) } : {}),
  onStatus: (s) => depsRef.current.onStatus?.(s),
  onDelta: (d) => depsRef.current.onDelta?.(d),
  onToolEvent: (e) => depsRef.current.onToolEvent?.(e),
  onAwaitingApproval: (i) => depsRef.current.onAwaitingApproval?.(i),
  onCompleted: (m) => depsRef.current.onCompleted?.(m),
  onError: (e) => depsRef.current.onError?.(e),
  onAbort: () => depsRef.current.onAbort?.(),
});
```

- State: `useSyncExternalStore(cb => registry.subscribeView(key, viewId, cb), () => registry.getViewState(key) ?? EMPTY_VIEW_STATE)`; `EMPTY_VIEW_STATE` là const module-level (stable ref).
- Unmount/scope-change: `() => registry.releaseView(key, viewId)`.
- `start(request)`:
```ts
const clientTurnId = request.clientTurnId ?? crypto.randomUUID();
return registry.submit(key, { ...request, clientTurnId }, { viewId, clientTurnId });
```
nhận `TurnAbortedError` như §C2 (nuốt, trả outcome `aborted` shape giữ API cũ).
- `retry()` → **`registry.retry(key, { viewId })`** (R3-MEDIUM-1), không gọi `runtime.retry()` trực tiếp ⇒ retry là một pending trong queue, pump serialize với submit. Không cần guard `phase`/`queuedCount`: nếu đang bận, retry xếp sau. Nuốt `TurnAbortedError` như `start`.
- `abort()` → `registry.abort(key, 'user-stop')`.
- `background` → aiTurnManager giữ side effects trong deps callbacks; `abort` của manager = `registry.abort(key,'user-stop')`.

**Test sửa** (3 test fail ở HEAD do contract mới; thêm `afterEach(() => resetSharedRegistry('app-exit'))` để registry cài bởi `useChatTurn` không rò state giữa test):
- "disposes…" → scope change: alias cũ release, `peek(key cũ)` còn runtime, không abort.
- "aborts… unmount background:false" → unmount KHÔNG abort; `registry.peek(key).isRunning() === true`.
- `pendingApproval` equality thêm `conversationId: SCOPE_KEY`.
- Thêm: queue khi đang chạy; deps mới mỗi render vẫn được gọi (MEDIUM-6) — render lại với `onToolEvent` spy mới, chạy turn, assert spy mới được gọi.

Verify: `npx vitest run tests/ai/useChatTurn.test.tsx tests/ai/conversationRuntimeRegistry.test.ts`

Commit: `fix(ai-runtime): useChatTurn từ registry, unmount releaseView, deps deref ref (261130-q5y)`.

## 3. Task C — Drawer: approval owner, queue submit, badge

**Files**: `src/components/ai/AIChatDrawer.tsx`, `src/components/ai/AiChatWidget.tsx` (thêm `queuedCount?: number` vào `AiChatTurnSnapshot` + chip xếp hàng), `tests/ai/AIChatDrawerIsolation.test.tsx`, `tests/ai/AiChatWidget.test.tsx`.

`runtime/tabTypes.ts` **không đổi**: `turnStatusForPaint(runtimeStatus, running, preludeActive)` giữ nguyên signature (đang được `tests/ai/turnStatusForPaint.test.ts` pin 8 case). Drawer tự gộp: `preludeActive = viewState.phase === 'preparing' || viewState.queuedCount > 0`.

### C1. HIGH-2 — clear `pendingConfirmation` đúng view

```ts
const approvalOwner = Object.entries(registry.getSnapshot())
  .find(([, rt]) => rt.getStatus() === 'awaiting-approval');
if (approvalOwner) {
  const [ownerKey, ownerRuntime] = approvalOwner;
  if (approve || reject) {
    ownerRuntime.resolveApproval(approve);
    for (const viewId of registry.viewsOf(ownerKey)) {
      if (tabRuntimesRef.current.get(viewId)) {
        tabRuntimesRef.current.patch(viewId, { pendingConfirmation: null, confirmationResolver: undefined });
      }
    }
    setTurnRevision((p) => p + 1);
    return;
  }
}
```
Xoá dòng no-op `peek(approvalOwner[0])`.

### C2. HIGH-A + MEDIUM-4 + R2-MEDIUM-1/3 — eager/preparer, không bookkeeping song song

**Nguyên tắc 1**: eager chỉ patch field thuộc lượt mới; **tuyệt đối không** reset `streamingText`/`toolEvents`/`status`/`pendingConfirmation` ở eager (lượt trước cùng tab có thể vẫn đang stream, hoặc đang park approval). Reset nằm đầu preparer (đã có slot ⇒ lượt trước đã settle).

**Nguồn `viewState` của drawer** (tab đang hiển thị): một subscription cho tab active, đổi khi `activeRuntimeTabId`/`key` đổi:

```ts
const activeKey = conversationKeyForTab(activeRuntimeTabId);
const viewState = useSyncExternalStore(
  useCallback((cb) => registry.subscribeView(activeKey, activeRuntimeTabId, cb), [registry, activeKey, activeRuntimeTabId]),
  () => registry.getViewState(activeKey) ?? EMPTY_VIEW_STATE,
);
```
Tab không active vẫn chạy nền (entry sống), chỉ không được subscribe ở đây; badge đọc `peek(key).getStatus()` như §C3.

**Nguyên tắc 2 (R2-MEDIUM-1/3)**: host **không** tự theo dõi send/token/cancel nữa. Mọi thứ "lượt này còn sống không" đọc từ registry: preparer nhận `TurnSlot`, Stop gọi `registry.abort(key)`, UI đọc `viewState.phase`/`queuedCount`. Xoá hẳn `preludeTabs`, `preludeTokenRef`, `preludeSeqRef`, `cancelledSendsRef`, `sendsByTabRef`, `currentSendByTabRef`.

```ts
// ---- EAGER (trước submit) ----
turnTabIdRef.current = turnTabId;
serverEmptySurfacedTabsRef.current.delete(turnTabId);
// clarify guard, alias /plan /status, attachedPaths.
// A2c: KHỞI ĐỘNG save (không await) — eager đồng bộ ⇒ thứ tự submit = thứ tự bấm.
const userRowPromise = saveMessage({ threadId, role: 'user', content: promptText, ...(attachedPaths ? { attachments: attachedPaths } : {}) }, db);
// Chống unhandled rejection khi lượt bị Stop trước slot (không ai await). await trong preparer
// vẫn nhận rejection như cũ vì `void` chỉ thêm một nhánh swallow.
void userRowPromise.catch(() => {});
tabRuntimes.initialize(turnTabId, turnTab.threadId ?? activeThreadId ?? '');
const clientTurnId = crypto.randomUUID();
tabRuntimes.patch(turnTabId, {
  error: null,
  lastSubmittedText: trimmed,
  retryUserMessageId: null,        // preparer set lại
  // KHÔNG: streamingText, toolEvents, status, pendingConfirmation
});

// ---- PREPARER (trong slot) ----
const prepareTurn = async (slot: TurnSlot): Promise<ChatTurnRequest> => {
  // CHỈ huỷ theo Stop/app-exit. Drawer unmount KHÔNG huỷ (requirement 8: turn chạy nền);
  // deps đọc qua ref module-level nên prelude vẫn hoàn tất sau khi drawer unmount.
  const cancelled = () => slot.isCancelled();
  tabRuntimes.patch(turnTabId, {
    streamingText: '', toolEvents: [],
    streamingStatus: 'preparing', groundedLoadingStatus: 'preparing',
    pendingConfirmation: null, confirmationResolver: undefined,
  });
  if (cancelled()) throw new TurnAbortedError('user-stop');
  const userMessageId = (await userRowPromise).id;   // row đã ghi eager; chỉ lấy id
  // config → key → compaction → history → routing → tools → system prompt
  // mỗi fetch dùng hostSignal(turnTabId) để Stop huỷ network ngay, không đợi checkpoint.
  // mỗi checkpoint: if (cancelled()) throw new TurnAbortedError('user-stop');
  tabRuntimes.patch(turnTabId, { retryUserMessageId: userMessageId });
  // aiDebugService.startTurn(...) → debugTurnRef.set(turnTabId, id)
  return { threadId, scopeKey, clientTurnId, text: promptText, retryUserMessageId: userMessageId,
           persistUserMessage: false, ... };
};

const outcome = await registry.submit(
  conversationKeyForTab(turnTabId),
  prepareTurn,
  { createDeps: () => turnDepsRef.current!(turnTabId, turnTab.threadId ?? activeThreadId ?? ''),
    viewId: turnTabId, clientTurnId },
);
```

**Huỷ lượt (chỉ Stop người dùng / app-exit)** — một đường duy nhất:
```ts
const handleStopGeneration = () => {
  registry.abort(conversationKeyForTab(activeRuntimeTabId), 'user-stop');
  abortHostTurn(activeRuntimeTabId);              // prelude host controller (grounded fetch)
  cancelRunningToolsForTab(activeRuntimeTabId);   // tool thật, theo call id
};
```
`registry.abort` đánh dấu `activePending.cancelled` + reject queue + `runtime.abort()`. Preparer thấy `slot.isCancelled()` ở checkpoint kế ⇒ throw, không ghi gì, không `runtime.start`. Không cần host biết "có mấy send đang sống" — registry biết.

Phần dọn UI tab (status về `idle`, xoá `streamingStatus`/`groundedLoadingStatus`/`pendingConfirmation`) **không** cần host tự làm khi Stop: lượt đang chạy thì engine publish `aborted` → `deps.onStatus` patch như HEAD; lượt mới chỉ trong queue/prepare thì `catch (isTurnAbortedError)` ở §C2 patch `idle`. Host không giữ state song song.

**Drawer unmount không huỷ**: `releaseView` chỉ bỏ alias; prelude/turn tiếp tục vì deps đọc qua ref. `AIChatDrawerIsolation` test "unmounting the drawer leaves every tab request running" vẫn đúng.

**R2-MEDIUM-1 đóng**: `sendsByTabRef` biến mất cùng lý do tồn tại. Stop không cần liệt kê send: `abort(key)` phủ active + queue.

**R2-MEDIUM-3 đóng**: `Entry.activePending` giữ reference; `abort` set cờ cho chính lượt đang prepare. Ca send0 đang prepare (await treo, ví dụ compaction) + send1 queued + Stop ⇒ cả hai không tới `runtime.start` (test A5 "preparer cancel giữa await" + C2 test 3 ở tầng drawer).

**R2-MEDIUM-2 đóng**: `phase`/`queuedCount` nằm trong `ConversationViewState` (registry). Drawer **không đổi** signature `turnStatusForPaint`:

```ts
// tabTypes.ts giữ nguyên; caller gộp tại chỗ:
status: turnStatusForPaint(
  activeTurnRuntime?.getStatus(),
  activeTurnRuntime?.isRunning() ?? false,
  viewState.phase === 'preparing' || viewState.queuedCount > 0,
),
```
`runtime/tabTypes.ts` vì thế **không** nằm trong Files §C — tránh phá `tests/ai/turnStatusForPaint.test.ts` và không phải sửa call site khác.

`AiChatWidget.tsx`: `AiChatTurnSnapshot` thêm `queuedCount?: number | undefined`; render chip "Đang xếp hàng · N lượt" khi `queuedCount > 0`, và copy phụ "Đang chờ phê duyệt — tin sẽ gửi sau khi bạn xử lý card." khi có `pendingApproval`. Test `AiChatWidget.test.tsx`: chip hiện/ẩn theo `queuedCount`.

**Send khi conversation đang park approval** (HIGH-A case 3): *queue, không ẩn card*.
- `pendingApproval` không bị eager clear; card render từ `viewState.pendingApproval`/tab store.
- Lượt mới xếp sau; chạy khi user resolve (active settle → pump). Không dead-lock vì card còn hiện.

**Catch** (MEDIUM-5):
```ts
} catch (err) {
  if (isTurnAbortedError(err)) {
    tabRuntimes.patch(turnTabId, { status: 'idle', streamingStatus: null, groundedLoadingStatus: null });
  } else {
    logAiChatError('Send message error', err);
    patchTurnError('request_failed', 'Không thể hoàn tất phản hồi AI. Vui lòng thử lại.', turnTabId);
  }
}
```
Không còn nhánh `preludeTokenRef` — `TurnAbortedError` là tín hiệu duy nhất.

Còn lại:
- Không còn guard prelude/send ở **handler**; `handleSendTurn` luôn vào queue (LOW-9 giữ đóng). **Lưu ý M-1**: composer của drawer/widget tự khoá khi AI đang chạy (`ChatInputBar` `isStreaming`), nên đường UI tới queue chỉ là approval-park, retry và game chat. Handler vẫn phải queue-đúng vì nó được gọi từ nhiều đường (retry, quick prompt, `handleSendTurnRef`, game).
- `handleRetry`: chỉ cần `if (!turnRegistryRef.current?.peek(key)) return;` (chưa từng có lượt ⇒ không có gì retry). **Không** guard `phase`, **không** patch `status:'processing'` — `viewState.phase` đã phản ánh `preparing/running/queued` sau khi retry vào queue. Gọi `registry.retry(key, { viewId: runtimeTabId })`, nuốt `TurnAbortedError`, lỗi khác → `patchTurnError` như hiện tại.
- `debugTurnRef` cleanup: `finally` của send xoá entry; `finishTurn(outcome)` như HEAD.
- `markPrelude`/`preludeTabs` bị xoá; thay bằng `viewState.phase` (preparing/running/queued) đã có sẵn.
- `AiChatWidget` turn object thêm `queuedCount` (optional) — chỉ để bày chip; không phải nguồn quyết định gì.

**M-1 (Rev 9) — composer disable khi stream là hành vi ĐÚNG, không mở.**

`ChatInputBar.tsx:216,250,273,793` khoá cả textarea lẫn Enter khi `isStreaming`, và `AiChatWidget` truyền `isStreaming={isTurnActive}` (`ACTIVE_STAGES = preparing|tool|streaming|synthesizing`). Đây là guard an toàn có chủ đích (giống HEAD), không phải bug của wave. Quyết định **(a)**:

- **UI drawer/widget KHÔNG cho gửi tin mới khi AI đang chuẩn bị/chạy.** Queue ở registry vẫn tồn tại và vẫn là cơ chế đúng, nhưng **đường vào queue từ UI chỉ còn ba cửa**: (1) đang park approval (`status === 'awaiting-approval'` **không** thuộc `ACTIVE_STAGES` ⇒ composer mở ⇒ gõ tin mới ⇒ queue); (2) retry (`registry.retry`); (3) game chat (nút Gửi chỉ disable khi draft rỗng — `AIOfficeGame.tsx:2793` — nên gửi khi đang chạy là hợp lệ và queue).
- **Hệ quả UX (ghi nhận, chấp nhận):** người dùng không gõ thêm được tin thứ hai trong lúc AI đang trả lời ở drawer. Đổi lại không có ca "hai prelude chồng nhau", không có tin xếp hàng mà user không thấy phản hồi. Muốn gỡ sau này: mở composer khi `phase === 'running'` và đổi `isStreaming` thành "chỉ khoá Enter, không khoá textarea" — đó là thay đổi UX riêng, cần UAT, **ngoài wave**.
- Vì vậy §C-test#1 cũ ("send while streaming is queued") **không còn đại diện đường UI**. Sửa thành test cấp handler, và bỏ claim UI.

**Test thêm** (`AIChatDrawerIsolation.test.tsx`):
1. "handler submit khi đang chạy thì xếp hàng, không drop" (**cấp handler**, không qua composer): gọi `handleSendTurn('tin 2')` trực tiếp khi lượt 1 đang `running`; text lượt 1 vẫn hiển thị; `streamSignals.length === 2` sau release; thứ tự đúng. Test này khoá **hợp đồng của handler** (registry serialize), không khoá UI.
2. "queued message shows immediately" (**qua đường approval-park**): lượt đang chờ approval, gõ tin mới, submit ⇒ user row hiện ngay, không nhân đôi, card vẫn còn.
3. "stop during queued prelude": send0 prepare treo, send1 queued, Stop → **0** `streamChatEvents` call, không `inline-api-error-card`, `queuedCount === 0`, `phase === 'idle'`.
4. "send while awaiting approval không ẩn card": card vẫn hiện, chip xếp hàng hiện, resolve → lượt 2 chạy.
5. "approval từ text clear card mọi alias": 2 alias cùng key → "yes" → cả 2 store `pendingConfirmation === null`.
6. "two rapid sends on an idle tab both run": gửi A rồi B ngay; cả hai `runLoop`; mỗi tin 1 user row.
7. "stop mid-prelude of the only send": send0 đang compaction (treo), Stop → không `streamStart`, `phase==='idle'`.

### C3. LOW-6 — badge theo conversation runtime

```ts
const rt = turnRegistryRef.current?.peek(conversationKeyForTab(t.id));
statuses[t.id] = rt ? TURN_STATUS_TO_TAB[rt.getStatus()] : (tabRuntimes.get(t.id)?.status ?? 'idle');
```

Verify: `npx vitest run tests/ai/AIChatDrawerIsolation.test.tsx tests/ai/AIChatDrawerTabs.test.tsx tests/ai/AIChatDrawerGroundedWiring.test.tsx tests/ai/AiChatWidget.test.tsx tests/ai/AIChatDrawer.test.tsx tests/ai/AIChatDrawerRetry.test.tsx`

Commit: `fix(ai-chat): queue send không xoá UI/không ẩn approval card, abort không hiện lỗi, badge runtime (261130-q5y)`.

## 4. Task D — Game modal gắn registry, giữ state, Stop riêng

**Files**: `src/components/ai/aiOfficeGameChat.ts`, `src/components/ai/AIOfficeGame.tsx`, `src/components/ai/__tests__/aiOfficeGameChat.test.ts`.

### D1. Conversation id ổn định + request builder

```ts
export const GAME_CHAT_CONVERSATION_ID = 'ai-office-game';
export const GAME_CHAT_KEY = conversationKeyOf({ conversationId: GAME_CHAT_CONVERSATION_ID });
```

`createGameChatTurn` → tách `prepareGameChatTurn(db, context, clientTurnId)`; không tạo runtime, **không nhận holder từ component** (R3-HIGH-1):

```ts
/** HIGH-B: per-turn data sống ở holder, deps đọc lúc runLoop chạy.
 *  R2-HIGH-1: holder chỉ OVERWRITE, không bao giờ clear (xem D1). */
export interface GameTurnContext {
  history: readonly ...[]; recipients: readonly ...[]; channel: string;
  roster: readonly GameRosterEntry[]; conversationId: string; lastUserText: string;
}
export interface GameTurnHolder {
  readonly current: GameTurnContext | null;
  set(ctx: GameTurnContext): void;
}
/**
 * R3-HIGH-1: holder là module-scoped, MỘT instance cho cả process (game chỉ có một
 * conversation key). Registry entry sống qua unmount (§A3b) nên holder phải sống cùng:
 * nếu per-component, remount tạo holder mới trong khi deps cũ vẫn đóng holder cũ ⇒ roster stale.
 */
export const gameTurnHolder: GameTurnHolder = (() => {
  let current: GameTurnContext | null = null;
  return { get current() { return current; }, set: (ctx) => { current = ctx; } };
})();

/** R4-LOW-2: KHÔNG export. `prepareGameChatTurn` là cửa duy nhất dựng deps game. */
function createGameTurnDeps(db: TaskPlannerDatabase): ChatTurnRuntimeDeps
export function prepareGameChatTurn(
  db: TaskPlannerDatabase,
  context: GameTurnContext,
  clientTurnId: string,
): {
  /** Preparer chạy trong slot queue: gameTurnHolder.set(context) rồi trả request. */
  prepare(): Promise<ChatTurnRequest>;
  deps: ChatTurnRuntimeDeps;
  parseOutcome(outcome: ChatTurnOutcome): string;
}>
```

**R2-HIGH-1 — holder overwrite-only, KHÔNG BAO GIỜ clear:**

Game có đúng **một** conversation key, và registry pump serialize (một lượt chạy một lúc). Nên holder chỉ cần ghi đè ở đầu mỗi lượt; không cần — và không được — xoá.

```ts
// aiOfficeGameChat.ts — gameTurnHolder declared once above (module scope)
function createGameTurnDeps(db: TaskPlannerDatabase): ChatTurnRuntimeDeps {
  return {
    ...createDefaultChatTurnDeps(db),
    saveMessage: async () => ({ id: '', threadId: GAME_CHAT_THREAD_ID, role: 'user', content: '', createdAt: '' }),
    runLoop: (options) => runAiOrchestratorLoop({
      ...options,
      executeToolFn: (name, args, toolDb, signal, loopCtx, callId) => {
        const ctx = gameTurnHolder.current;
        if (!ctx) throw new Error('GAME_TURN_CONTEXT_MISSING');
        return name === GAME_ROSTER_TOOL
          ? Promise.resolve(gameRosterSnapshot(ctx.roster))
          : (options.executeToolFn ?? dispatchAiToolCall)(name, args, toolDb, signal, loopCtx, callId);
      },
    }),
  };
}
```

`prepareGameChatTurn` trả `prepare()`; thân nó (chạy trong slot) **chỉ** `gameTurnHolder.set(context)` rồi dựng request từ chính `context`:

```ts
async prepare() {
  gameTurnHolder.set(context);   // overwrite — không clear
  return { ... };
}
```

Vì sao **không** clear ở `parseOutcome`/abort (R2-HIGH-1):
- `submit`'s `next.resolve(await runtime.start(...))` chạy **trước** `finally{activePending=null; pump}` của pump; `resolve` chỉ đánh thức caller ở microtask kế. Pump có thể đã `prepare()` lượt 2 (đồng bộ trong async IIFE) khi `parseOutcome` lượt 1 còn đang chờ chạy ⇒ clear ở đó xoá `holder.current` của lượt 2 ⇒ `runLoop` lượt 2 ném `GAME_TURN_CONTEXT_MISSING`.
- Abort path không gọi `parseOutcome` ⇒ clear ở đó là dead code, hoặc nếu thêm vào `catch` thì đúng cùng race.
- Giữ holder "dirty" (context lượt trước) là **an toàn**: `runLoop` chỉ được gọi bên trong `runtime.start` của lượt đã `prepare()` (đã `set` context mới). Lượt bị abort trước `runtime.start` không bao giờ gọi `runLoop`.
- Test bắt: lượt 1 xong, lượt 2 queued chạy ngay ⇒ `runLoop` lượt 2 thấy roster lượt 2, **không** `GAME_TURN_CONTEXT_MISSING`. Thêm test: lượt 1 abort rồi lượt 2 chạy ⇒ cũng không crash.

**R4-LOW-3 — abort giữa `runLoop` là vô hại:** holder đã `set(ctx)` trước `runtime.start`, nên nếu Stop/abort tới khi `runLoop` đang chạy thì holder vẫn giữ đúng ctx của lượt đó (không ai ghi đè — pump serialize, lượt kế chỉ `prepare()` sau khi lượt này settle). Không có nhánh nào đọc holder sau khi abort cần ctx khác. Ghi chú, không thêm code.

`GameTurnContext` cần thêm `lastUserText: string`. `systemMessages`/`tools` dựng trong `prepare()` từ `context`. `saveMessage` no-op giữ nguyên (`persistUserMessage:false`).

### D2. Gọi qua registry + store view state

- Xoá `chatBusy`, `chatApproval`, `gameChatRef`, **và `holderRef`** (R3-HIGH-1): dùng `gameTurnHolder` import từ `aiOfficeGameChat.ts`. Component không sở hữu holder, nên remount không tạo instance mới.
- `const registry = acquireSharedRegistry(db);` — gọi thẳng (R4-MEDIUM-1). Game chạy trước drawer vẫn được **adopt** khi drawer mount sau (§A4, R2-HIGH-2). **Deps game chỉ một nguồn: `prepared.deps`** (R4-LOW-2) — `submit`'s `createDeps: () => prepared.deps`; `createGameTurnDeps` không export nữa, chỉ `prepareGameChatTurn` dùng nội bộ.
- `viewState` qua `useSyncExternalStore(registry.subscribeView(GAME_CHAT_KEY,'game-modal',cb), () => registry.getViewState(GAME_CHAT_KEY) ?? EMPTY_VIEW_STATE)`.
- `sendGameChat`:
```ts
const clientTurnId = crypto.randomUUID();
const prepared = prepareGameChatTurn(db, ctx, clientTurnId);
try {
  const outcome = await registry.submit(GAME_CHAT_KEY, prepared.prepare, {
    createDeps: () => prepared.deps,   // R4-LOW-2: một nguồn deps duy nhất; holder module-scoped
    viewId: 'game-modal',
    clientTurnId,
  });
  appendAgentReply(prepared.parseOutcome(outcome));
} catch (err) {
  if (!isTurnAbortedError(err)) setChatError(String(err));
}
// KHÔNG clear holder: registry pump đã serialize; holder giữ context lượt trước là vô hại (R2-HIGH-1).
// Holder module-scoped: mọi deps (kể cả dựng lại sau remount) đọc chung một instance (R3-HIGH-1).
```
`clientTurnId` truyền vào `prepareGameChatTurn` và được `prepare()` gán vào request ⇒ request và options dedupe luôn cùng id.

**Invariant R3-HIGH-1** (phải giữ khi implement): `gameTurnHolder` khai báo **một lần** ở module scope của `aiOfficeGameChat.ts`; không export factory `createGameTurnHolder()`, không nhận holder qua props/params. `AIOfficeGame.tsx` chỉ import và không có `useRef` holder nào. Grep kiểm: `grep -rn "GameTurnHolder" src | grep -v aiOfficeGameChat.ts` phải **rỗng**.
- `closeChatModal`: chỉ `setChatOpen(false)` + focus restore. Không reset approval/busy; không abort.
- Indicator trong modal: `viewState.status`, `viewState.phase`, `pendingApproval`, `toolEvents` (đóng/mở còn nguyên). Chip xếp hàng đọc `viewState.queuedCount`.
- Stop riêng: nút "Dừng" khi `viewState.phase !== 'idle' || viewState.queuedCount > 0` → `registry.abort(GAME_CHAT_KEY,'user-stop')`.
- `subscribe` cho `useSyncExternalStore` phải `useCallback(..., [registry, viewId])` để không đăng ký lại mỗi render (Set trong registry chặn trùng, nhưng tránh churn).
- Approval: `registry.peek(GAME_CHAT_KEY)?.resolveApproval(x)`.
- Send button không disable theo running (queue); chỉ disable khi `!chatDraft.trim()`.
- **LOW-11 (ghi rõ, không sửa)**: `clearTranscript` (`AIOfficeGame.tsx:932-941`) gọi `clearGameTeamTranscript(db, flowContext.teamId)` — xoá `chatMessages` + `teamMessages` của **team thật**, có confirm. Pre-existing, ngoài wave; DESIGN không claim "local only" nữa. Giữ nguyên.

### D3. Test (`src/components/ai/__tests__/aiOfficeGameChat.test.ts`)

- Đổi `createGameChatTurn(...).start(...)` → `prepareGameChatTurn` + `createTabTurnRegistry` cục bộ (không chạm singleton; R4-MEDIUM-1 chỉ bắt buộc đường app gọi thẳng `acquireSharedRegistry`) + `submit(GAME_CHAT_KEY, prepared.prepare, { createDeps: () => prepared.deps, viewId: 'test-view', clientTurnId: 't1' })`.
- Bắt buộc `afterEach(() => resetSharedRegistry('app-exit'))` nếu test chạm `acquireSharedRegistry`/singleton.
- **Cập nhật source-assert** (MEDIUM-4): `'createGameChatTurn('` → `'prepareGameChatTurn('`; bỏ `'chatApproval &&'`; thay bằng assert mới (`'getViewState(GAME_CHAT_KEY)'` / `'registry.abort(GAME_CHAT_KEY'`).
- Thêm: "roster đổi giữa 2 lượt, office_roster lượt 2 = roster mới" (HIGH-B).
- Thêm: 2 submit liên tiếp đang chạy → queue, chỉ 1 key trong `getSnapshot()`.
- Thêm: đóng modal (`releaseView`) không abort; `registry.abort` mới abort.
- Thêm (R2-HIGH-1): lượt 1 xong → lượt 2 chạy ngay, `runLoop` lượt 2 thấy roster lượt 2, không `GAME_TURN_CONTEXT_MISSING`.
- Thêm (R2-HIGH-2): `acquireSharedRegistry(db)` cho game rồi drawer (cùng `db`) → cùng instance; turn game còn trong `getSnapshot()`; deps drawer/game không giẫm nhau.
- **Sửa tên (R4-LOW-1)**: không mô phỏng unmount component trong unit test game-chat. Thay bằng **unit test 2 bộ deps chia sẻ cùng module holder**: `depsA = prepareGameChatTurn(db, ctxA, 't1').deps`, `depsB = prepareGameChatTurn(db, ctxB, 't2').deps`; chạy `depsA.runLoop` → `office_roster` = A; rồi `depsB.runLoop` → `office_roster` = B; lặp lại `depsA.runLoop` → **A** (không stale). Đây mới là bất biến thật của module-scoped holder: deps dựng ở hai thời điểm khác nhau vẫn đọc cùng một `gameTurnHolder`. Giữ thêm 1 ca `releaseView` không abort ở chỗ khác trong file, nhưng **không** gọi là test "unmount→remount".
- **Thêm (R3-MEDIUM-1)**: retry đang chạy + submit mới → submit vào queue, không error card.

Verify: `npx vitest run src/components/ai/__tests__/aiOfficeGameChat.test.ts src/components/ai/__tests__/aiOfficeGameFlowV3.test.ts src/components/ai/__tests__/aiOfficeGameApprovalKey.test.ts src/components/ai/__tests__/aiOfficeGameAssignment.test.ts src/components/ai/__tests__/aiOfficeGameRightPanel.test.ts`

Commit: `fix(ai-office): game chat qua registry, per-turn roster holder, Stop + queued state (261130-q5y)`.

## 5. Task E — App-exit `abortAll` + refusal copy dùng chung

**Files**: `src/hooks/useTeamRunTeardown.ts`, `src/components/ai/ActiveAiTurnIndicator.tsx`, `src/components/ai/runtime/approvalConflict.ts` (mới), `src/components/ai/office/TeamWorkspace.tsx`, `src/components/ai/AIOfficeGame.tsx`, tests.

### E1. LOW-7 + LOW-10 — app-exit và "Dừng tất cả" (task cứng)

`useTeamRunTeardown` (seam đã mount `AppIntelliJ.tsx:49`, pagehide + Tauri `onCloseRequested`):
```ts
const teardown = () => {
  abortAllChatTurns('app-exit');
  void disposeAllRuns('app-exit').catch(() => {});
};
```
`ActiveAiTurnIndicator.tsx:311`: đổi `aiTurnManager.abortAll()` → `abortAllChatTurns('user-stop'); aiTurnManager.abortAll();`. Lý do: game chat không đăng ký với `aiTurnManager`, nên nút "Dừng tất cả" hiện bỏ sót nó; registry là owner thật nên `abortAllChatTurns` mới đúng nghĩa "dừng tất cả".

**E-M1 (Rev 9) — bất biến 2-owner sau E1, đủ để không tái phát:**

Sau E1 có đúng **hai** owner turn, và mỗi owner phủ một tập tách rời:

| Owner | Phủ | Cơ chế dừng |
|---|---|---|
| `ConversationRuntimeRegistry` (shared) | drawer tab turn, game chat, `useChatTurn` | `abortAllChatTurns(reason)` |
| `aiTurnManager` + `teamRunCoordinator` | team run (batch/agent) | `aiTurnManager.abortAll()` → mỗi `abort` closure |

Không còn owner thứ ba vì mọi `aiTurnManager.registerTurn` đều tiêm closure dừng trỏ về owner thật: `AIChatDrawer.tsx:694` → `registry.abort(...)`; `useChatTurn.ts:104` → `registry.abort(...)`; `teamRunCoordinator.ts:2437/2448` → `coordinator.abortAll()` / `stopAgent()`. Grep kiểm: `grep -rln "aiTurnManager.registerTurn" src` phải đúng 3 file, và mỗi call site có `abort:` gọi registry/coordinator — không closure nào chỉ đổi state cục bộ.

Hai lời gọi **idempotent và độc lập thứ tự**: `abortAllChatTurns` trước thì `aiTurnManager.abortAll()` gọi `registry.abort` lần hai = no-op (đã abort), và ngược lại; `aiTurnManager.abortAll` cũng idempotent. Vì vậy chèn thêm `abortAllChatTurns` không sinh double-abort, double-persist hay double `finishTurn`.

Tái phát chỉ xảy ra nếu sau này thêm một host turn **không** qua registry và **không** đăng ký với `aiTurnManager` (hoặc đăng ký với closure dừng tại chỗ). Chốt trong §9 DoD: hai điều kiện trên phải giữ; Task 2 (team sang registry) sẽ thu về **một** owner, khi đó xoá `aiTurnManager.abortAll()` khỏi indicator — ngoài wave.

### E2. LOW-8 — shared refusal helper

`src/components/ai/runtime/approvalConflict.ts`:
```ts
export const APPROVAL_ALREADY_PENDING_CODE = 'APPROVAL_ALREADY_PENDING';
export const APPROVAL_CONFLICT_COPY = 'Lượt này đang chờ phê duyệt một thao tác khác. Hãy quyết định card hiện tại trước khi gửi thao tác mới.';
export function isApprovalAlreadyPending(value: unknown): boolean;
```
- `TeamWorkspace.tsx`: `hasApprovalConflict` dùng helper; `APPROVAL_CONFLICT_COPY` re-export (giữ import cũ của test).
- Game: `prepared.deps.onToolEvent` → `isApprovalAlreadyPending(event.result)` ⇒ set `conflictNotice` (state trong `AIOfficeGame`, clear khi status `preparing`); render Alert như TeamWorkspace.

### E3. Test

- `tests/ai/approvalConflict.test.ts` (mới).
- `tests/ai/chatTurnTeardown.test.tsx` (mới): `pagehide` → spy `abortAllChatTurns('app-exit')`; indicator click → `abortAllChatTurns('user-stop')` + manager.

Verify: `npx vitest run tests/ai/approvalConflict.test.ts tests/ai/chatTurnTeardown.test.tsx tests/components/ai/office/TeamWorkspaceApprovalConflict.test.tsx tests/ai/ActiveAiTurnIndicator.test.tsx`

Commit: `fix(ai-runtime): app-exit/indicator abortAll qua registry + shared APPROVAL_ALREADY_PENDING (261130-q5y)`.

## 6. Thứ tự chạy

```
A ──> B ──> C
 └──> D
 └──> E
```
A trước tất cả (B/C/D dùng registry API; E dùng `abortAllChatTurns`). B/C/D/E độc lập nhau sau A.

## 7. Verify tổng (scoped only)

```
npx tsc --noEmit
npx eslint src/components/ai/runtime src/components/ai/AIChatDrawer.tsx src/components/ai/AiChatWidget.tsx \
  src/components/ai/AIOfficeGame.tsx src/components/ai/aiOfficeGameChat.ts \
  src/components/ai/office/TeamWorkspace.tsx src/components/ai/ActiveAiTurnIndicator.tsx \
  src/hooks/useTeamRunTeardown.ts
npx vitest run \
  tests/ai/conversationRuntimeRegistry.test.ts tests/ai/tabTurnRegistry.test.ts \
  tests/ai/useChatTurn.test.tsx \
  tests/ai/AIChatDrawerIsolation.test.tsx tests/ai/AIChatDrawerTabs.test.tsx \
  tests/ai/AIChatDrawer.test.tsx tests/ai/AIChatDrawerRetry.test.tsx \
  tests/ai/AIChatDrawerGroundedWiring.test.tsx tests/ai/AIChatDrawerAbortCommit.test.tsx \
  tests/ai/AiChatWidget.test.tsx tests/ai/turnStatusForPaint.test.ts \
  tests/ai/aiTurnManager.test.ts tests/ai/ActiveAiTurnIndicator.test.tsx \
  src/components/ai/__tests__/aiOfficeGameChat.test.ts \
  src/components/ai/__tests__/aiOfficeGameFlowV3.test.ts \
  src/components/ai/__tests__/aiOfficeGameApprovalKey.test.ts \
  src/components/ai/__tests__/aiOfficeGameAssignment.test.ts \
  src/components/ai/__tests__/aiOfficeGameRightPanel.test.ts \
  tests/ai/approvalConflict.test.ts tests/ai/chatTurnTeardown.test.tsx \
  tests/components/ai/office/TeamWorkspaceApprovalConflict.test.tsx
git diff --check
```
`AIChatDrawerRetry.test.tsx:176` là fail pre-existing ở HEAD (checkpoint ghi). Không sửa trong wave; nếu nó fail vẫn fail y như trước ⇒ ghi nhận, không chặn.

Sau mỗi task: commit atomic, không push.

## 8. Rủi ro & cách chặn

| Rủi ro | Chặn |
|---|---|
| Reset UI ở eager xoá text lượt đang chạy / ẩn card approval ⇒ white-out + dead-lock | Eager chỉ patch field lượt mới; reset trong preparer (C2). Test 1 & 4. |
| Lượt queued trong lúc park approval không bao giờ chạy | Card không bị ẩn ⇒ resolve ⇒ active settle ⇒ pump. Chip xếp hàng + copy (C2). |
| **Stop không huỷ được lượt đang prelude** (đã rời queue, không ai giữ) | `Entry.activePending` giữ reference; `abort` set cờ; preparer check `slot.isCancelled()` (A1/A2b). |
| **Bookkeeping host lệch** (`sendsByTabRef` không add, Map phình) | Xoá khỏi thiết kế; nguồn duy nhất là registry (C2). |
| **Game holder clear sai timing ⇒ lượt 2 crash** | Holder overwrite-only, không clear ở consumer; pump serialize (D1). |
| **Game submit trước drawer ⇒ orphan registry** | `acquireSharedRegistry` adopt khi cùng db; chỉ tạo mới khi db đổi, abort cũ trước (A4). |
| Ai đó cài 2 registry cùng lúc | Không export install; chỉ `acquireSharedRegistry`/`resetSharedRegistry` (R2-LOW-2); mọi call site gọi thẳng `acquireSharedRegistry(db)` không short-circuit (R4-MEDIUM-1) ⇒ grep rỗng. |
| Deps per-turn đóng băng | Holder đọc tại `runLoop`; deps `useChatTurn` deref ref (D1, B). |
| `useSyncExternalStore` object mới ⇒ loop | `viewStateCache` rebuild chỉ trong `notify` (A1). |
| Stop lượt queued hiện card lỗi | `TurnAbortedError` + catch phân loại (C2). |
| Source-assert game fail do đổi tên/state | D3 cập nhật; 5 file game + widget + retry trong §7. |
| Ngộ nhận "game transcript local" | LOW-11 ghi rõ `clearTranscript` xoá team thật (confirm-gated, pre-existing). |
| App-exit abort mất assistant row đang persist | `drainPersistence()`; `pagehide` không await — như team run hiện tại. |
| Game transcript không persist qua reload | Phase 2 Task 4; ngoài wave. |
| `db` đổi giữa chừng (test/sqlite restart) | Registry mới cài ngay; registry cũ retire nền (`abortAll` + `drainAllPersistence`) (A4). |
| **setState during render khi db swap** | `acquire` không abort đồng bộ; retire trên microtask; StrictMode cùng-db → adopt, không retire (A4, R3-MEDIUM-2). |
| **Game remount đọc holder cũ ⇒ roster stale** | `gameTurnHolder` module-scoped 1-per-key; component không giữ holder (D1/D2, R3-HIGH-1); unit test 2 deps chung holder (R4-LOW-1). |
| **Retry chạy chèn làm submit sau ăn `TURN_IN_PROGRESS`** | Retry thành `PendingTurn{kind:'retry'}` trong queue; pump serialize (A2/A2b/B/C2, R3-MEDIUM-1). |
| Hai send cùng ms hiển thị ngược thứ tự transcript | Note: `createdAt` ms + UUID tie-break; test assert theo turn order (`streamSignals`), không theo render (R3-LOW-1). |
| db-swap mất assistant row đang persist | Best-effort như app-exit; `drainAllPersistence` chạy nền, `awaitRetiredRegistries()` cho test (R3-LOW-2). |

## 9. Definition of Done

- 8 finding gốc + 11 vòng 1 + 7 vòng 2 + 5 vòng 3 + 4 vòng 4 đều đóng hoặc chấp nhận có ghi chú (§10).
- Không có `createChatTurnRuntime` trong **host/shell** (`useChatTurn.ts`, `AIChatDrawer.tsx`, `AIOfficeGame.tsx`, `aiOfficeGameChat.ts`); chỉ còn `conversationRuntimeRegistry.ts` + engine `chatTurnRuntime.ts`. `teamRunRegistry.ts` (service, 1 runtime/agent) giữ nguyên — ngoài wave.
- Không còn `{} as ChatTurnRuntimeDeps`, `globalConversationRuntimes`, `globalScopeTurnRuntimes`, `preludeTokenRef`, `preludeTabs`, `sendsByTabRef`, `cancelledSendsRef`, `currentSendByTabRef`, `ensureDefaultViewRegistry`, `installSharedRuntimeRegistry`.
- Chỉ còn **một** hàm cài registry: `acquireSharedRegistry` (+ `resetSharedRegistry`, `awaitRetiredRegistries` cho test/teardown).
- `acquireSharedRegistry` gọi trong render **không** phát callback nào (retire nền); chỉ `await awaitRetiredRegistries()` quan sát được abort.
- `gameTurnHolder` chỉ tồn tại trong `aiOfficeGameChat.ts`; `AIOfficeGame.tsx` không có `useRef` holder. Grep invariant: `grep -rn "GameTurnHolder" src | grep -v aiOfficeGameChat.ts` → **rỗng**.
- Không còn short-circuit acquire. Grep invariant: `grep -rn "getInstalledRuntimeRegistry() ??" src` → **rỗng**.
- Game deps một nguồn: `createGameTurnDeps` không export; `grep -rn "createGameTurnDeps" src | grep -v aiOfficeGameChat.ts` → **rỗng**.
- Test bắt buộc: (a) cài registry `dbA` → `acquireSharedRegistry(dbB)` trả instance mới, `await awaitRetiredRegistries()` thì `dbA` đã abort + drain; (b) 2 `prepareGameChatTurn(...).deps` chia sẻ cùng module holder, roster đúng theo lần `set` gần nhất.
- **M-1 (Rev 9)**: UI drawer/widget **không** cho gửi khi `isTurnActive` (`ChatInputBar` `isStreaming`); không test nào kỳ vọng gửi-qua-composer-khi-stream. Queue từ UI chỉ qua approval-park, retry, game chat.
- **E-M1 (Rev 9)**: đúng hai owner dừng turn; mọi `aiTurnManager.registerTurn` có `abort:` trỏ registry/coordinator (grep 3 file); `abortAllChatTurns` + `aiTurnManager.abortAll()` idempotent, độc lập thứ tự.
- Mọi lượt (kể cả retry) vào queue: `registry.submit`/`registry.retry` là hai cửa duy nhất tới `runtime.start`/`runtime.retry`.
- `grep -n "\.start(\|\.retry(" src/components/ai/AIChatDrawer.tsx src/components/ai/AIOfficeGame.tsx src/components/ai/runtime/useChatTurn.ts` không còn lời gọi trực tiếp; mọi lượt đi qua `registry.submit`/`registry.retry`.
- Game: không còn `createGameChatTurn`, `chatApproval`, `chatBusy`, `gameChatRef`; holder không có chỗ gán `null` ngoài khởi tạo.
- tsc + scoped eslint + §7 vitest sạch (trừ `AIChatDrawerRetry.test.tsx:176` pre-existing); `git diff --check` sạch.

## 10. Đối chiếu review → quyết định

### Vòng 1

| Review finding | Quyết định | Nơi |
|---|---|---|
| HIGH-1 (pre-start patch xoá UI, ẩn card, dead-lock) | Sửa: eager không đụng streaming/tool/status/pendingConfirmation; reset trong preparer; send khi park approval = queue + giữ card | C2 |
| HIGH-2 (deps per-turn đóng băng, roster stale) | Sửa: holder đọc lúc `runLoop` chạy, deps tạo 1 lần | D1 |
| HIGH-3 (singleton vỡ test + mất seam db) | Sửa: `createTabTurnRegistry` giữ độc lập; `acquireSharedRegistry` adopt/abort theo db | A4 |
| MEDIUM-4 (path test game sai + source-assert) | Sửa path `src/components/ai/__tests__/`; cập nhật assert; 5 file game vào §7 | D3, §7 |
| MEDIUM-5 (Stop → queued reject hiện lỗi) | Sửa: `TurnAbortedError` + catch phân loại | A2b, C2, D2 |
| MEDIUM-6 (`useChatTurn` deps stale) | Sửa: callback deref `depsRef.current` | B |
| MEDIUM-7 (DoD đá `teamRunRegistry`) | Sửa: DoD scope host/shell | §0, §9 |
| LOW-8 (`Entry` thiếu `viewStateCache`) | Sửa: field + `notify` rebuild | A1 |
| LOW-9 (prelude drop send) | Sửa: queue thay drop | C2 |
| LOW-10 (E1 "nên đổi" mềm) | Sửa: task cứng indicator `abortAllChatTurns('user-stop')` | E1 |
| LOW-11 (`clearTranscript` xoá team thật) | **Chấp nhận**: pre-existing, confirm-gated; bỏ claim "local only" | D2, §8 |

### Vòng 2

| Review finding | Quyết định | Nơi |
|---|---|---|
| R2-HIGH-1 (holder clear sai timing ⇒ lượt 2 crash) | Sửa: holder **overwrite-only**, không clear ở `parseOutcome`/abort; pump serialize; test hai lượt liên tiếp + abort→lượt 2 | D1, D3 |
| R2-HIGH-2 (game submit trước drawer ⇒ orphan registry) | Sửa: `acquireSharedRegistry(db)` **adopt** khi cùng db; chỉ thay khi db đổi (abort cũ trước). Trace + test 2 chiều | A4, A5, D3 |
| R2-MEDIUM-1 (`sendsByTabRef` đọc mà không ghi) | Sửa: **xoá** khỏi thiết kế; Stop chỉ gọi `registry.abort(key)` — nó phủ active + queue | C2 |
| R2-MEDIUM-2 (thiếu `AiChatWidget.tsx`/`tabTypes.ts` ⇒ chặn tsc) | Sửa: thêm `AiChatWidget.tsx` vào Files §C (`queuedCount?` + chip + test); **không** đổi `tabTypes.ts` — drawer tự gộp `preludeActive`, giữ signature đang được test pin | C2, §7 |
| R2-MEDIUM-3 (`Entry.active` boolean không giữ pending) | Sửa: `activePending: PendingTurn hoặc null`; `abort` set cờ lượt đang prelude; test send0-prepare+send1-queued+Stop ⇒ `runLoop` 0 lần | A1, A2b, C2 |
| R2-LOW-1 (§7 thiếu test liên quan) | Sửa: thêm `AiChatWidget.test.tsx`, `AIChatDrawer.test.tsx`, `AIChatDrawerRetry.test.tsx` (kèm ghi chú pre-existing fail) | §7 |
| R2-LOW-2 (`install` không bảo vệ "1 registry sống") | Sửa: không export install; chỉ `acquireSharedRegistry` (adopt/abort) + `resetSharedRegistry` | A4 |

### Vòng 3

| Review finding | Quyết định | Nơi |
|---|---|---|
| R3-HIGH-1 (holder per-component ⇒ remount stale roster) | Sửa: `gameTurnHolder` module-scoped 1-per-`GAME_CHAT_KEY`, component không nhận holder; test 2-deps chung holder (Rev 8, R4-LOW-1 đổi tên từ "unmount→remount"); invariant grep | D1, D2, D3, §9 |
| R3-MEDIUM-1 (retry ra ngoài queue ⇒ `TURN_IN_PROGRESS` + error card sai) | Sửa: `registry.retry(key)` enqueue `PendingTurn{kind:'retry'}`; bỏ guard phase ở `handleRetry`; test retry+submit | A2, A2b, B, C2, D3 |
| R3-MEDIUM-2 (acquire abort trong render ⇒ setState-during-render) | Sửa: acquire thuần đồng bộ; retire registry cũ trên microtask chain + `drainAllPersistence`; test assert abort chưa xảy ra ở thời điểm acquire trả về | A4, A5 |
| R3-LOW-1 (hai tin cùng ms đảo thứ tự transcript) | **Ghi nhận, không sửa**: `createdAt` ms + UUID tie-break (`chatRepo.ts:142-146`); test assert theo turn order không theo render | §8 |
| R3-LOW-2 (db-swap không chờ drain ⇒ mất assistant row) | **Chấp nhận có chủ đích**: retire nền + `drainAllPersistence`; `awaitRetiredRegistries()` cho test; render không await | A4, §8 |

### Vòng 4 — Rev 8 (0 HIGH; APPROVE IMPLEMENT)

| Review finding | Quyết định | Nơi |
|---|---|---|
| R4-MEDIUM-1 (short-circuit `getInstalled() ?? acquire(db)` ở call site) | Sửa: mọi call site gọi thẳng `acquireSharedRegistry(db)`; `getInstalled` chỉ còn để đọc không-cài; grep invariant `getInstalledRuntimeRegistry() ??` → rỗng | §A4 (call-site table), §B, §D2, §9 |
| R4-LOW-1 (test "unmount→remount" không trung thực ở unit level) | Sửa: đổi thành unit test 2 bộ deps chia sẻ cùng module holder (`depsA/depsB/depsA`); vẫn giữ ca `releaseView` không abort | D3 |
| R4-LOW-2 (hai nguồn deps game) | Sửa: chốt **một** nguồn `prepared.deps`; `createGameTurnDeps` không export; grep invariant | D1, D2, §9 |
| R4-LOW-3 (abort giữa `runLoop`) | **Ghi chú, không sửa**: holder đã set ctx trước `runtime.start`, pump serialize ⇒ vô hại | D1 |
| **M-1** (UAT: composer disable khi stream ⇒ không có nút Gửi ⇒ không queue được qua UI) | **Chốt (a)**: disable là hành vi đúng, giữ nguyên. Bỏ kỳ vọng §C-test#1 kiểu UI; test 1 đổi thành cấp handler. Queue từ UI chỉ qua approval-park / retry / game chat. Hệ quả UX ghi rõ | C2, §9 |
| **E-M1** (2 owner dừng turn) | **Xác nhận đủ**: registry (drawer/game/useChatTurn) + `aiTurnManager`+coordinator (team run); mọi `registerTurn` tiêm `abort` trỏ owner thật; hai lời gọi idempotent, độc lập thứ tự. Grep 3 file trong §9 | E1, §9 |

**Tự kiểm Rev 8** (thay đổi nhỏ, chỉ bỏ đường thừa):
| Cơ chế | Race tiềm năng | Kết luận |
|---|---|---|
| Gọi thẳng `acquire` | Gọi khi registry đang sống nhưng khác db (do StrictMode?) | Cùng db → adopt; db đổi mới retire — y hệt nhánh cũ, chỉ bỏ một so sánh thừa. |
| Gọi thẳng `acquire` | Gọi trong `useChatTurn` lúc chưa mount drawer | Trước đây `getInstalled() ?? acquire` cũng tạo registry khi null; không đổi hành vi. |
| Một nguồn `prepared.deps` | Registry đã materialize bằng deps khác (game trước, test sau) | `createDeps` bị bỏ qua khi entry đã có runtime (§A3c) — đúng; `prepared.deps` chỉ dùng khi entry chưa materialize. |
| Một nguồn `prepared.deps` | `prepared.deps` giữ closure cũ? | Không: mỗi `prepareGameChatTurn` dựng deps mới nhưng `runLoop` đọc `gameTurnHolder.current` lúc chạy ⇒ luôn ctx mới (holder module-scoped). |
| Bỏ test unmount→remount | Mất coverage remount thật | Remount không tạo state (component không giữ holder — invariant grep); unit 2-deps test khoá đúng bất biến holder. |
| `createGameTurnDeps` không export | Test cũ import nó | Grep `createGameTurnDeps` ngoài `aiOfficeGameChat.ts` phải rỗng — §9. |

### Tự kiểm Rev 7 — cơ chế vừa đổi sinh race mới nào?

| Cơ chế | Race tiềm năng | Kết luận |
|---|---|---|
| Holder module-scoped | Hai component instance cùng game key chạy song song? | Không: một `GAME_CHAT_KEY` ⇒ một entry ⇒ pump serialize; holder chỉ ghi trong `prepare()` của lượt đang giữ slot. |
| Holder module-scoped | Test cô lập: hai test cùng file dùng holder toàn cục | Holder chỉ đọc trong `runLoop` sau `prepare()` set ⇒ test tự set ctx và assert ngay; không state sót nào ảnh hưởng (không có nhánh nào đọc khi chưa set: throw `GAME_TURN_CONTEXT_MISSING`). |
| `kind:'retry'` trong queue | `retry` khi entry chưa materialize | Fail-fast `RUNTIME_DEPS_UNRESOLVED` ở `enqueue` (đã có) — không có runtime để retry. |
| `kind:'retry'` trong queue | `retry` khi chưa có `lastRequest` | `runtime.retry()` ném `NO_TURN_TO_RETRY`; pump reject nguyên vẹn; host catch coi là lỗi thật (đúng: chưa từng có lượt). |
| `kind:'retry'` trong queue | Retry + Stop | `activePending.cancelled` + abort runtime; `retry()` đang await `runtime.start` nhận abort ⇒ outcome `aborted`, không throw. |
| Retire nền | `awaitRetiredRegistries()` gọi khi chưa retire | Trả `retiring` khởi tạo `Promise.resolve()` ⇒ no-op. |
| Retire nền | db đổi 2 lần liên tiếp | `retiring` là chuỗi then tuần tự ⇒ registry 1 retire xong mới tới 2; không abort chồng. |
| Retire nền | Render sau db-swap gọi `getInstalled()` | Trỏ registry mới ngay (set đồng bộ) — không bao giờ trả registry đã retire. |
| `acquire` trong `useMemo([db])` | `db` prop mới mỗi render (không ổn định) | React identity của db do caller quyết; hai lần liên tiếp cùng object → adopt. Nếu db identity đổi, đó là db swap thật (hành vi mong muốn). |
| `drainAllPersistence` | Provider treo vô hạn | `runtime.drainPersistence` chỉ chờ `pendingSave` (Dexie), không chờ provider; `catch(()=>{})` bọc ngoài. |
| Eager user row + retry | Retry dùng `lastRequest` (đã có `retryUserMessageId`) ⇒ không ghi trùng row | Đúng: engine reuse row; eager chỉ chạy ở `handleSendTurn`, không ở `handleRetry`. |
| `retryInFlight` (tự kiểm bổ sung) | Double-click Retry trước khi pump nhặt pending | Lần 2 trả cùng promise ⇒ `runtime.retry` chạy 1 lần. |
| `retryInFlight` (tự kiểm bổ sung) | Stop rồi Retry ngay | `abort` null hoá `retryInFlight` ⇒ Retry sau Stop tạo pending mới, chạy đúng 1 lượt. |
| `retryInFlight` (tự kiểm bổ sung) | Pending retry bị reject (vd `NO_TURN_TO_RETRY`) — cờ có kẹt? | `finally` clear có điều kiện identity, `.catch(()=>{})` nuốt ⇒ lần Retry sau vẫn vào được. |
| `peek` mới thêm | `handleRetry` gọi `peek` khi entry chưa từng materialize | Trả `undefined` ⇒ `handleRetry` return sớm, không tạo entry rỗng, không reject vô nghĩa. |

### Tự rà Rev 6 (chống vòng 3)

Kiểm tra race mới do chính Rev 6 sinh ra:

| Câu hỏi | Trả lời |
|---|---|
| Pump check `next.cancelled` rồi `runtime.start` — có await giữa không? | Không: `if (!request \|\| next.cancelled) throw` rồi vào `next.resolve(await runtime.start(request))` ngay sau, đồng bộ ⇒ Stop không chen vào giữa check và start. |
| `notify` gọi trong `pump` trước khi `activePending` set? | `activePending` set trước `notify`; `phase='preparing'` set trước `notify` ⇒ view state không lộ `preparing` khi slot trống. |
| `notify` gọi thừa (pump finally rồi pump) ⇒ render thừa hoặc loop? | `notify` so sánh field với cache trước khi rebuild; không đổi ⇒ early-return, giữ nguyên reference ⇒ `useSyncExternalStore` không re-render. Không loop, không phí. |
| `abort` trong lúc `prepare` đang await — `activePending.cancelled = true` có bị pump `finally` ghi đè? | Không: `finally` chỉ null hoá sau khi `prepare` reject; cờ `cancelled` trên object pending đã bị đọc trong `prepare`'s checkpoint. |
| Entry materialize bằng deps host khác (game xong → drawer mở cùng key)? | Key khác nhau (`conversation:<game>` vs `conversation:<tabId>`) ⇒ khác entry ⇒ khác deps. Cùng key chỉ xảy ra khi hai shell chia sẻ conversation thật, và khi đó deps phải deref ref (§A3c) — đã là bất biến. |
| `resetSharedRegistry` trong test khi entry còn turn chạy? | `reset` gọi `abortAll(..., 'app-exit')` trước ⇒ turn bị abort; test phải await settle. Ghi trong docstring. |
| `useChatTurn` `abort()` khi background — gọi `registry.abort` 2 lần? | `aiTurnManager.abortTurn` + `registry.abort` — cả hai idempotent (`runtime.abort` no-op khi !running; `abort` registry clear queue rỗng). |
| Prelude bị chặn bởi unmount (bản nháp trước dùng `mountedRef`)? | Đã bỏ: unmount không huỷ turn (requirement 8). Chỉ `slot.isCancelled()` (Stop/app-exit). |
| Stop khi prelude đang chờ network (compaction/routing)? | `abortHostTurn` abort `hostSignal(tabId)` ⇒ fetch ném, checkpoint thấy cancelled ⇒ `TurnAbortedError`. |
| Game và drawer cùng mở, mỗi bên `useSyncExternalStore` trên entry khác nhau — có notify chéo? | Không: `notify` chỉ gọi `entry.listeners` của chính entry; hai conversation khác key ⇒ hai entry ⇒ không listener chéo. |
| `subscribeView` bị gọi lại mỗi render (game/drawer) — có đăng ký listener trùng? | `useSyncExternalStore` truyền `subscribe` ổn định qua `useCallback([key, viewId])`; registry `add` idempotent nhờ Set. Ghi rõ trong B/D2. |
| Game `sendGameChat` gọi `acquireSharedRegistry` mỗi render? | Không: gọi trong callback send (**không** trong render); `acquire` cùng db → adopt, O(1) không tạo gì. Widget/drawer dùng `useMemo([db])`. |
