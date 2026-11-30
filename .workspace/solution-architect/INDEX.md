# solution-architect — INDEX

Cập nhật: 2026-11-30 · Branch `pre-v1.6-baseline` · Coordinator: `task-management-67`

## Mục tiêu hiện tại

**Hai việc song song**: (1) Task 1 DESIGN Rev 9 — đã APPROVE IMPLEMENT, chốt M-1/E-M1; (2) **Task 2 DESIGN Rev 5 = APPROVE IMPLEMENT** — `.planning/quick/261201-t2a-unified-engine-task2-adapter-tool-parity/DESIGN.md` (adapter 3 shell, tool parity, compaction, game persistence + DLP một cửa, history/queue), đã đóng vòng 1 (3B/4H/4M/3L), vòng 2 (1B/2H/3M/3L), vòng 3 (1H/5M/3L), vòng 4 (1H/2M/4L).


Thiết kế fix 8 finding mở Phase 2 Task 1 — unified AI engine. **DESIGN Rev 9**: đóng vòng 1 (3H/4M/4L), vòng 2 (2H/3M/2L), vòng 3 (1H/2M/2L), vòng 4 (0H/1M/3L — **APPROVE IMPLEMENT**), chốt M-1 + E-M1 sau UAT/code review.

## Trạng thái

- Output: `.planning/quick/261130-q5y-fix-to-n-b-finding-m-phase-2-task-1-unif/DESIGN.md` (Rev 9, 5 task A→E).
- Review response: [design-review-response.md](design-review-response.md) — vòng 1 (10 sửa / 1 chấp nhận) + vòng 2 (7/7) + vòng 3 (3 sửa / 2 ghi nhận) + vòng 4 (3 sửa / 1 ghi nhận) + tự kiểm Rev 7/8.
- Đã báo coordinator. Implement-worker nhận Task A song song; mình idle, chỉ làm rõ khi được hỏi.

## Thay đổi cốt lõi (Rev 6 + Rev 7)

Rev 5 sinh lỗi dây chuyền vì thêm state ở host. Rev 6 gom về **một** cơ chế ở registry; Rev 7 bịt ba lỗ còn lại (holder lifecycle, retry, render side effect):

| Cơ chế | Thay cho |
|---|---|
| `TurnSlot.isCancelled()` (preparer checkpoint) | `preludeTokenRef` / `cancelledSendsRef` / `preludeIsStale()` |
| `Entry.activePending: PendingTurn` (reference) | `Entry.active: boolean` |
| `ConversationViewState.phase` + `queuedCount` | `preludeTabs`, `pendingCount()`, `markPrelude` |
| `acquireSharedRegistry(db)` gọi thẳng ở mọi call site (Rev 8) | `installSharedRuntimeRegistry`, `ensureDefaultViewRegistry`, `getInstalled() ?? …` |
| Game holder `set(ctx)` overwrite-only, **module-scoped** | `holder.current = null`; `useRef` holder per-component |
| `registry.retry(key)` enqueue + `retryInFlight` dedupe | `runtime.retry()` gọi thẳng |

## Findings đã đóng

| Review | Cách đóng | DESIGN |
|---|---|---|
| HIGH-1 (pre-start patch xoá UI/ẩn card/dead-lock) | eager chỉ patch field lượt mới; reset trong preparer; send khi park approval = queue + giữ card | §C2 |
| HIGH-2 (deps per-turn đóng băng, roster stale) | holder đọc lúc `runLoop` | §D1 |
| HIGH-3 (singleton vỡ test, mất seam db) | registry độc lập + `acquireSharedRegistry` | §A4 |
| MEDIUM-4 (path/assert game) | path `src/components/ai/__tests__/`, assert mới, 5 file vào §7 | §D3, §7 |
| MEDIUM-5 (Stop→queued hiện lỗi) | `TurnAbortedError` + catch phân loại | §A2b, §C2, §D2 |
| MEDIUM-6 (`useChatTurn` deps stale) | callback deref `depsRef.current` | §B |
| MEDIUM-7 (DoD đá teamRunRegistry) | DoD scope host/shell | §0, §9 |
| LOW-8 (`viewStateCache`) | `notify` cache + early-return idempotent | §A1 |
| LOW-9 (prelude drop) | queue thay drop | §C2 |
| LOW-10 (indicator) | `abortAllChatTurns('user-stop')` | §E1 |
| LOW-11 (`clearTranscript` xoá team thật) | **Chấp nhận**: pre-existing, confirm-gated | §D2, §8 |
| R2-HIGH-1 (holder clear sai timing) | holder overwrite-only, không clear | §D1, §D3 |
| R2-HIGH-2 (orphan registry game-trước-drawer) | `acquireSharedRegistry` adopt theo db | §A4, §A5, §D2 |
| R2-MEDIUM-1 (`sendsByTabRef` dead) | xoá khỏi thiết kế | §C2 |
| R2-MEDIUM-2 (thiếu file widget/tabTypes) | thêm vào §C Files + §7 | §C2, §7 |
| R2-MEDIUM-3 (`active` boolean) | `activePending` + `TurnSlot` | §A1, §A2b, §C2 |
| R2-LOW-1 (§7 thiếu test) | thêm 3 test file | §7 |
| R2-LOW-2 (install không bảo vệ) | không export install | §A4 |
| R3-HIGH-1 (holder per-component ⇒ roster stale sau remount) | `gameTurnHolder` module-scoped 1-per-key; test unmount→remount | §D1, §D2, §D3 |
| R3-MEDIUM-1 (retry ngoài queue ⇒ `TURN_IN_PROGRESS`) | `registry.retry(key)` trong queue + dedupe; bỏ guard phase | §A2, §A2b, §B, §C2 |
| R3-MEDIUM-2 (setState during render khi db swap) | acquire thuần đồng bộ; retire microtask + drain | §A4 |
| R3-LOW-1 (sort ms + UUID đảo thứ tự) | **Ghi nhận**, pre-existing; test theo turn order | §8 |
| R3-LOW-2 (db-swap không chờ drain) | **Chấp nhận**: drain nền, `awaitRetiredRegistries()` cho test | §A4, §8 |

## Findings vòng 4 (Rev 8)

| Review | Cách đóng | DESIGN |
|---|---|---|
| R4-MEDIUM-1 (short-circuit acquire) | mọi call site gọi thẳng `acquireSharedRegistry(db)`; grep `getInstalledRuntimeRegistry() ??` rỗng | §A4, §B, §D2, §9 |
| R4-LOW-1 (test "unmount→remount" sai tên) | unit test 2 deps chung module holder A→B→A | §D3 |
| R4-LOW-2 (hai nguồn deps game) | một nguồn `prepared.deps`; `createGameTurnDeps` không export | §D1, §D2, §9 |
| R4-LOW-3 (abort giữa `runLoop`) | **Ghi chú**: holder set trước `start`, pump serialize ⇒ vô hại | §D1 |

## Chốt sau APPROVE (Rev 9)

| Mâu thuẫn | Chốt | DESIGN |
|---|---|---|
| M-1: composer disable khi stream ⇒ không queue được qua UI | **(a) giữ disable** (guard HEAD, an toàn); queue từ UI chỉ approval-park/retry/game; test §C#1 đổi thành cấp handler | §C2, §9 |
| E-M1: 2 owner dừng turn | **Đủ**: registry + `aiTurnManager`/coordinator tách rời; mọi `registerTurn` tiêm `abort` trỏ owner thật; idempotent + độc lập thứ tự | §E1, §9 |

## Task 2 — Rev 6 amend thứ tự (hướng A)

| Vấn đề | Chốt |
|---|---|
| Task A port game nhưng thread `'game'` chỉ có ở D ⇒ P1 `db.chatThreads.get` + assert `game:<teamId>` không thể pass | **Hướng A**: A chỉ drawer; D = persist + DLP + **port game** cùng commit |
| Tạo thread `'game'` ở A khi enum backup chưa có `'game'` | Không làm: app export payload validator tự reject |
| Đánh đổi | A–C có 2 đường dựng request; D xoá `prepareGameChatTurn` cùng commit |

## Task 2 — Rev 5 (APPROVE IMPLEMENT) sau review vòng 4

| Finding | Đóng thế nào |
|---|---|
| R4-H1 assert scope P1 mâu thuẫn per-tab thread | P1 dạng `scopeKey === input.scopeKey \|\| scopeKey.startsWith(input.scopeKey + ':chat:')` + game `=== 'game:'+teamId`; cấm literal bằng-nhau; test 4 tổ hợp drawer |
| R4-M2a `TurnSlot.signal` lan sang Task 1 | **Bỏ** `TurnSlot.signal`; chỉ P3 compaction nhận `input.signal`; P6 discovery không huỷ được ⇒ trần + backlog `mcpClient` |
| R4-M2b render path grounded bị xếp nhầm dead | DEAD = `executeGroundedTurn`/`setGroundedTurnTestHooks`/`routedScopeByTab`/`clarifyByTab`; KEEP render + synthesize + `updateChatMessageGrounding` |
| R4-L1/L2/L3/L4 | 9 writer + 5 delete + 1 restore = 14 entry; guard test `db.chatThreads.get`; restore trusted path; 68-chỗ `saveMessage` note |

## Task 2 — Rev 4 sau review vòng 3

| Finding | Đóng thế nào |
|---|---|
| R3-H1 holder đơn × per-thread key | `gameTurnContexts: Map<key, ctx>`; deps closure giữ key; test 2 team song song |
| R3-M1 allowlist thiếu writer 9 | thêm `buildRuntimeDeps:1944`; đếm 9 |
| R3-M2 Stop không huỷ fetch | `TurnSlot.signal` (registry sở hữu); `AbortSignal.any` cho compaction/discovery |
| R3-M3 DoD grep mâu thuẫn | grep chỉ `AIOfficeGame.tsx`, giữ helper |
| R3-M4 row mồ côi khi deleteTeam | `saveMessage` assert thread cùng transaction ⇒ `ThreadMissingError` |
| R3-M5 grep quét `__tests__` | `--exclude-dir=__tests__ --exclude='*.test.ts*'` |
| R3-L1/L2/L3 | golden game 2 tổ hợp; P1 `THREAD_SCOPE_MISMATCH`; xoá cả import |
| Chốt coordinator | giữ `updateChatMessageGrounding` + DLP `grounding` (legacy); dead grounded surface → backlog riêng |

## Task 2 — Rev 3 sau review vòng 2

| Finding | Đóng thế nào |
|---|---|
| R2-B1 prelude ngoài slot | Toàn bộ P1–P7 trong `prepare(slot)` + checkpoint mỗi bước; test turn1-treo/turn2-chờ |
| R2-H1 golden bất khả thi | clock + conventions + graphiti + referencedFiles là field required của `hostContext`, shell resolve; golden clock cố định |
| R2-H2 "một cửa" an toàn giả | `WRITE_ALLOWLIST` 11 entry; 5 site team `task:'task-3'` + TODO comment; site thứ 12 ⇒ fail |
| R2-M1 `getThreadById` | `db.chatThreads.get(threadId)` (không `getThreadByScope` — tự kiểm phát hiện scopeKey per-tab drawer) |
| R2-M2 `validateBackup.test:153,202` | đổi pin 15→16, vào verify Task D |
| R2-M3 `aiOfficeGameFlowV3.test:95` | đổi assert `clearGameChatThread` + assert âm |
| L1–L3 | pin literal 33 / allowlist tool name / conn-string giữ scheme+host |

## Task 2 — Rev 2 sau review vòng 1

| Finding | Đóng thế nào |
|---|---|
| B1 DLP bypass grounding/generatedFiles | DLP **trong `chatRepo`** + `updateChatMessageGrounding` + key-enumeration test + grep writer |
| B2 backup version | bump 15→16 + ImportPreview copy + `schemaVersionCompat.test` |
| B3 clear/cascade `entityId` | `clearGameChatThread` lọc scopeType+scopeKey; `deleteTeam` cascade `game:<id>` |
| H1 DLP khác shell | gate ở repo ⇒ bảng role×shell đồng nhất, mask cả user |
| H2 regex hẹp | không persist tool raw (biện pháp chính) + 1 rule conn-string + trần ghi rõ + UAT case |
| H3 compaction timing | bước 0 `THREAD_MISSING`; tin hiện tại không vào history; test thread rỗng |
| H4 byte-identical | golden 4 tổ hợp + `hostContext` discriminated + bảng nhánh ở shell |
| M1–M4 | `extraToolHandlers`; `gameKey \| null`; verify thread-scoped; clear disable+abort+drain |
| L1–L3 | path test đúng + schemaV27/V31/V33; `redactRanges` hàm mới; composer disable chính xác |

## Task 2 — tóm tắt

| Task | Nội dung | File chính |
|---|---|---|
| A | `buildTurn` adapter dùng chung drawer+game | `runtime/turnAdapter.ts` (mới) |
| B | `buildToolPayload` parity theo config, game + MCP/Graphiti | `runtime/toolPayload.ts` (mới) |
| C | Compaction engine-owned; bỏ heuristic React-state game | adapter + `AIOfficeGame.tsx` |
| D | Game transcript persist (`scopeType:'game'`) + DLP gate | `db/schema.ts`, `db/index.ts` v33, `backupSchemas.ts`, `transcriptDlp.ts` (mới) |
| E | History/search + queue cho game thread thật | `aiOfficeGameChat.ts` |

Phụ thuộc: Task 1 đã land; Task 3 (team→registry) chưa — adapter không route team. Không đổi `BACKUP_SCHEMA_VERSION`.

## Mục lục file chi tiết

| File | Nội dung | Cập nhật |
|---|---|---|
| [design-decisions.md](design-decisions.md) | Quyết định nền + file/dòng, thứ tự task, rủi ro, verify | 2026-11-30 |
| [design-review-response.md](design-review-response.md) | Từng finding vòng 1/2/3/4 + M-1/E-M1 → sửa/chấp nhận + lý do; tự kiểm Rev 7/8 | 2026-11-30 |
| [grounded-case-verdict.md](grounded-case-verdict.md) | Verdict 6 case grounded/clarify bị xoá: bỏ có chủ ý bởi `38fcd9ed` (2026-11-26, trước wave) + dead surface cần chốt | 2026-11-30 |
| [task2-design-decisions.md](task2-design-decisions.md) | Task 2 Rev 5 (khoá): quyết định vòng 1–4, trình tự A→E, phụ thuộc + rủi ro + pre-existing | 2026-11-30 |

## Bước tiếp theo

Task 1: Rev 9 chốt (APPROVE IMPLEMENT). Task 2: Rev 6 = **APPROVE IMPLEMENT** + amend thứ tự hướng A (Task A chỉ drawer, game port sang adapter ở Task D). Chờ Task 1 accepted để implement; implement-worker sẽ hỏi khi vướng. Idle.
