# implement-worker — INDEX

> **Mở lại session → đọc file này trước.** Nhật ký chi tiết phiên gần nhất:
> [`session-2026-12-01.md`](session-2026-12-01.md) — commit, việc còn mở, bài học, bước tiếp theo.

Cập nhật: 2026-12-02 · Branch `pre-v1.6-baseline` · Coordinator: `task-management-67`
HEAD lúc đóng session: `61ee65f9` · Phase 3 code xong, chờ reviewer độc lập

## Phase 3 (routing · lifecycle · cursor · badge · search) — CODE XONG 2026-12-02

DESIGN: `.planning/quick/261201-t2a-…/DESIGN-PHASE3.md` — trạng thái từng bước ghi ở **§9.1**.

| # | Bước | Commit | Số đo trên export sạch |
|---|---|---|---|
| 1 | P2-routing T1/T2/T3 (test-only) | `2c8e0619` | 213/213 (structure + coordinator) |
| 2 | P2-leak — game `releaseView` | `111222d8` | `gameViewRelease` 5/5 |
| 3 | P1-durability — `ChatTab.checkpoint` | `15b7e635` (+`2cc963cb`) | `chatTabCheckpoint` 5/5 |
| 4a | `id?` vào projection game | `540ab882` | projection 4/4 |
| 4b | Cursor trong `settings` KV (không phải bảng V34 — §11.1) | `deae3f34` | `gameChatCursor` 7/7 |
| 5 | Badge + ghi vị trí đọc (`useGameChatUnread`) | `c0895a53` | cursor+unread+projection 21/21 |
| 6 | `TranscriptSearchBar` drawer+team (Q1a) | `16e7fb14` | search 7/7, +list/widget 54/54 |
| 7 | Ô tìm per-channel trong game (Q1b) | `6bc31fd3` | 80/80 |
| — | Tự rà diff: 3 lỗi + unhandled rejection | `6a0b4d0b` `d717e8f0` `97ac3458` | 113/113 |
| — | Comment deps cố ý | `61ee65f9` | tsc/eslint 0 |
| 8 | **UAT U1–U3** | — | **CHƯA LÀM** |

**Bốn lỗi tôi tự tìm khi rà diff (đừng để reviewer phải tìm lại):**
1. `ChatMessageList` chép logic so khớp thay vì dùng chung `findMatchingIds` ⇒ hai định nghĩa "khớp".
2. `TranscriptSearchBar` vừa controlled vừa giữ state nội bộ ⇒ **bug thật**: game đổi kênh làm bar
   unmount/remount mang giá trị cũ. Giờ fully controlled (`value` + `activeMatchId`).
3. `AIOfficeGame` reset match khi đổi kênh nhưng không reset query ⇒ tô row không có ô tìm nào hiện.
4. `useGameChatUnread`: promise không `.catch` ⇒ `unhandledrejection` khi unmount đóng DB.

**Vì sao 4b dùng `settings` KV:** đã round-trip backup + đã mirror SQLite ⇒ 0 schema, 0 Rust
allowlist. Giá: không cascade tự động ⇒ 2 chỗ xoá tường minh (`clearGameChatThread`, `deleteTeam`),
cả hai có test.

**8 ca đỏ pre-existing** (đo trên export `git archive HEAD` thuần, đúng tên + đúng số; coordinator
đã kiểm độc lập 4/8 ở baseline):
`AIChatDrawerGroundedWiring > repeated clicks while the follow-up turn is pending` ·
`AIChatDrawerIsolation > queues a send behind a parked approval` ·
`knowledgeLinkTools` ×3 · `aiOfficeGameAssignment > 768: phase board chiếm side` ·
`aiOfficeGameReviewFix > result card dùng class đúng` · `referencedFilesPrompt > carries the SVG fallback`.

**Còn mở sau Phase 3:**
- UAT U1–U3 (§7) — cần export sạch; đĩa còn ~2.4 GiB nên phải dọn trước.
- Effect mở modal trong `useGameChatUnread` cố ý bỏ `commit` khỏi deps (`react-hooks/exhaustive-deps`
  không bật trong repo) — đã có comment tại chỗ; nếu bật rule toàn cục thì chỗ đó cần disable kèm lý do.
- Game trước đây không có nút mở kênh `broadcast`; bước 5 thêm nút "💬 Chat" (Q2a không chỉ định nút
  nào sẵn có). Đổi chỗ khác ~10 dòng nếu sếp muốn.

## Phiên 2026-12-01 — đã xong

| Hạng mục | Commit | Ghi chú |
|---|---|---|
| TaskDrawer preset: bỏ `getByRole` (accessible-name ~270s trong jsdom) | `d5bf477c` | timeout 90000 → 20000 |
| Task 3.18: `ChatMessageBubble:1310` `gap: 6` → `var(--gap-6)` | `eedf45d2` | 1 dòng |
| Task 3.16 cụm 1: 35 fail → 0 (views/workbench/hooks, 260 → 263) | `0806bb25` | |
| Task 4: turn ownership (`turnOwner.ts` lá + guard send path + `scopeType?`) | `a83c3aca` `b6c6c211` `fdcd35af` `345613d2` | mutation đã đo |
| 14 test đỏ pre-existing ngoài 4 cụm → 0 (8 file) | `57e88cb4` … `a7a9968c` | 8 file / 110 test |
| Đính chính race reseed + pin ổn định | `2b5183da` | **sửa lại** kết luận sai ở `06b15ccb` |
| Sweep D-10: wave-06 (12) + wave-07 (5) → CSS var | `b9cd4448` | 0 token mới, sweep `[]` mọi manifest, 64/64 |

Chi tiết + bài học: [`session-2026-12-01.md`](session-2026-12-01.md).

## Việc còn mở (ưu tiên từ trên xuống)

1. **Quy ước `vi.mock` (coordinator chốt, đã đo):** file nào chạm thì vá file đó, **không sed hàng
   loạt**. Probe: vá mechanical 77 factory ⇒ 661/664 → 660/664 (spread kéo `pdfjs-dist` vào graph,
   làm đỏ thêm 1 ca vốn xanh). Không cấp task riêng.
2. Case bị xoá trong `test-cleanup-round.md` chờ coordinator chốt.
3. ~~Phase 3: bước 4a → 4b → 5 → 6 → 7~~ — **xong**, xem §Phase 3 đầu file. Còn UAT U1–U3.


## Trạng thái

| Task | Trạng thái | Commit |
|---|---|---|
| A — registry hardening | ✅ verify sạch | `e812ded7` (+ fix review `d822a6a5`) |
| B — `useChatTurn` qua registry | ✅ verify sạch | `436e26ab` (+ `d822a6a5`) |
| C — drawer approval/queue/badge | ✅ verify sạch | `6a2e6d8c` |
| D — game modal registry | ✅ verify sạch | `d0519911` |
| E — app-exit abortAll + shared refusal | ✅ verify sạch | `ac40083a` |
| docs | ✅ | `b70d27bf` |
| review round C/D/E + UIUX | ✅ verify sạch | `e7213ef3` |
| test UI-signal unsubscribe + shape | ✅ | `1deefe17` |
| review round 2 (R2-H1/R2-M1/R2-M2) | ✅ verify sạch | `a4b0e437` |
| flaky AIChatDrawer: stub fetch | ✅ 30/30 ×5 | `19f21cfb` |

## Task 2 (unified engine — adapter + tool parity + compaction + persistence)

Trạng thái: **đang đọc DESIGN, chờ Task 1 accepted**. Chưa chạm file app.
Kế hoạch chi tiết: [`task2-plan.md`](task2-plan.md) — 5 task A→E, mỗi task có files / test / điều kiện dừng / rủi ro.
DESIGN: `.planning/quick/261201-t2a-…/DESIGN.md` Rev 5 (591 dòng) · Reviewer: `.workspace/solution-architect-reviewer/INDEX.md` §Vòng 5 (APPROVE, 3 LOW doc-only).

## Định nghĩa "6 suite" chuẩn (chốt 2026-12-01, coordinator)

Con số báo cáo dùng **bộ của automation-tester** (`run-q5y-suites.sh` + JSON reporter), không dùng bộ
tôi tự gom trước đó:

| # | File | Test |
|---|---|---|
| 1 | `tests/ai/AIChatDrawer.test.tsx` | 30 |
| 2 | `tests/ai/AIChatDrawerGroundedWiring.test.tsx` | 17 |
| 3 | `tests/ai/AIChatDrawerRetry.test.tsx` | 6 |
| 4 | `tests/ai/ActiveAiTurnIndicator.test.tsx` | 14 |
| 5 | `tests/ai/AiChatWidget.test.tsx` | 19 |
| 6 | `src/components/ai/__tests__/aiOfficeGameFlowV3.test.ts` | 6 |

Tổng **92** trên `5eea0fa5`. `tests/components/ai/AIChatDrawerNotification.test.ts` (4) vẫn chạy trong
verify nhưng **không** tính vào con số "6 suite". `ChatMessageBubble.test.tsx` (27) cũng chạy nhưng là
suite regression, không thuộc bộ 6.

## Đợt dọn test pre-existing (đêm 2026-11-30)

| Hạng mục | Kết quả | Commit |
|---|---|---|
| R3 UI (header wrap, chip label, single live region) | ✅ | `abac68b4` |
| BUG THẬT: `onFreshLookup` không tới card + GroundedWiring rewrite | 15/15 ×3 | `a4fcf012` |
| Retry (failNext=1 + case retry-fail) / Notification (exact payload + fetch stub) / V3 ternary / Budget `12,000` / draft `waitFor` | ✅ | `36674aac` |
| ChatMessageBubble export signature 6 arg | 27/27 | `4c1d7ba2` |
| Bộ tôi tự gom (KHÔNG phải chuẩn — xem §Định nghĩa) | 64/64 ×3 rồi 66/66 ×3 | — |
| Regression: Isolation + Bubble + GroundedAnswerCard + AIChatDrawer | 111/111 | — |
| R4 (reviewer): exact payload, ternary guard, retry-fail case | ✅ | trong `36674aac` |

Chi tiết từng thay đổi test: `test-cleanup-round.md`. 27 fail GroundedWiring: root cause
`38fcd9ed` bỏ nhánh grounded submit; file mới pin render path + ownership, không skip/todo.
Case bị xoá (hành vi không còn trong code) liệt kê trong `test-cleanup-round.md` để coordinator chốt.

## Kết quả verify (scoped, sau `e7213ef3`)

- `tests/ai/conversationRuntimeRegistry.test.ts` 27/27 (UI-signal không wake theo token; unsubscribe; shape 6 field)
- `tests/ai/tabTurnRegistry.test.ts` + `tests/ai/useChatTurn.test.tsx` 10/10
- `src/components/ai/__tests__/aiOfficeGameChat.test.ts` 12/12 (D-M1/R2-H1 onAbort khi host có hook, B1/M5 CSS, R2-M1 signal-only)
- `tests/ai/AIChatDrawerIsolation.test.tsx` 17/17 (C-H1 cross-surface, C-M2 parked queue, R2-M2 remount)
- `tests/ai/AiChatWidget.test.tsx` 17/18 (thêm ca parked+queued; 1 fail pre-existing ở HEAD)
- `tests/ai/approvalConflict.test.ts` 3/3 · `tests/ai/chatTurnTeardown.test.tsx` 2/2
- `npx tsc --noEmit`: sạch trừ `src/components/ui/form.tsx` (foreign WIP)
- scoped eslint §7: sạch · `git diff --check`: sạch

## Vòng review C/D/E (commit `e7213ef3`)

Đã đóng code review: C-H1, C-M1, C-M2 (2 ca), C-L2, C-L3, D-M1 (+test), D-L1, E-M1 (invariant + comment).
Đã đóng UIUX: B1 (token thật, contrast), H1 (chip không bị ẩn khi park), H2 (game vẽ live status/tool),
H3 (copy parked+queued cả 2 surface), M1 (__chat-stop danger), M2 (Menu item onClick = keyboard),
M3 (confirm abort-all), M4 (role/aria-live card + chip), M5 (--danger token + Alert dùng chung),
L3 (Button type=primary thống nhất). Chấp nhận: D-L3/LOW-11 (clearTranscript xoá team data, confirm-gated),
UIUX L1 (375px chỉ desktop Tauri), L2 (font game nhỏ — đã nâng về token `--font-size-xs`), L4 (indicator
không có turn game khi game chạy một mình — Task 2).

`confirmationResolver` đã xoá khỏi `tabTypes.ts` (C-L2).

## Findings còn mở

- **Môi trường test hỏng do file ngoài scope**: `src/components/ui/form.tsx` (mtime 20:50, WIP của session khác) import `./native/classNames` + `./openidea/Input.module.css` — chỉ có trên `feature/intellij-workbench`. Mọi test kéo chuỗi UI barrel fail resolve import: `AIChatDrawer.test.tsx`, `AIChatDrawerGroundedWiring`, `ActiveAiTurnIndicator`, `TeamWorkspaceApprovalConflict`. Đã chứng minh fail cả khi stash wave về HEAD. KHÔNG sửa (ngoài scope wave).
- `AIChatDrawerRetry.test.tsx` "retries with a new request and keeps exactly one user row" — fail cả ở HEAD
  (không phải flaky fetch: `failNext = 2` + `streamChatEvents` throw ⇒ retry không tới lượt thứ 3).
- `tests/components/ai/AIChatDrawerNotification.test.ts` 2/4 fail cả ở HEAD, deterministic
  (`sendDesktopNotification` 0 call) — không phải flaky fetch; chưa sửa, báo coordinator.
- `AiChatWidget.test.tsx` "renders exactly one approval control set…" fail cả ở HEAD (assert `toHaveBeenCalledWith(true)` trong khi widget gọi `(true, undefined)` — sửa test là 1 dòng, chưa làm vì nằm ngoài phạm vi finding); `AIChatDrawerRetry.test.tsx:176` và `aiOfficeGameFlowV3` source-assert `correlation?.assignmentId` cũng pre-existing.

## Mục lục file chi tiết

| File | Nội dung |
|---|---|
| `task-a-registry.md` | Registry một-nguồn, acquire/adopt, fail-fast deps |
| `task-b-usechatturn.md` | `useChatTurn` registry, unmount releaseView, deps deref |
| `task-c-drawer.md` | Drawer approval owner, queue send, badge runtime |
| `task-d-game.md` | Game chat registry, holder module-scoped, Stop |
| `task-e-teardown.md` | app-exit abortAll + shared APPROVAL_ALREADY_PENDING |

## Bước tiếp theo

Wave A–E xong, chờ reviewer/UAT của coordinator. Trước khi chạy full §7 verify cần giải quyết/xác nhận file `ui/form.tsx` ngoài scope.

## Vòng review 2 (commit `a4b0e437`)

- R2-H1: `createGameTurnDeps(db, forward)` — tracker `gameRunningToolIds` compose với hook của host
  (`forward?.(event)`), không spread đè. Test truyền hook như production và fail trên code cũ.
- R2-M2: `drawerKeys` = durable tabs ∪ tab đã gửi trong mount; remount vẫn resolve được card.
- R2-M1: `ConversationUiSignal` thêm `toolEvents` (mảng, đổi identity mỗi tool event, không theo token);
  game modal chuyển sang `subscribeUiSignal`.
- R2-M1 header: hàng tag `flex-wrap`, chip rút còn `+N` khi có card; R2-L2 còn 1 live region
  (`data-testid="ai-turn-status-live"`).
- M-1 architect: composer khoá khi stream là chủ ý — 3 cửa vào queue ghi ở `handleSendTurn`
  (approval-park, retry, game chat). Đã bỏ test UI assert composer queue mid-stream.

## Môi trường verify (thay cho git stash — đã bị cấm)

`form.tsx` foreign WIP vẫn chặn UI barrel. Chạy scoped bằng config ngoài repo:
`/tmp/vitest-shim/foreign-form.config.mts` — Vite plugin `resolveId/load` stub
`./native/classNames` + `./openidea/Input.module.css` chỉ khi importer là `form.tsx`.
Không sửa file trong repo, không stash.

Flaky `AIChatDrawer.test.tsx` (fetch thật từ `routeIntent → completeJson`): đã stub `fetch` reject
trong `beforeEach` + `vi.unstubAllGlobals()` trong `afterEach`, chỉ trong 2 file test. Sau fix:
`AIChatDrawer.test.tsx` 30/30 ×5 lần; `AIChatDrawerRetry.test.tsx` vẫn 1 fail (pre-existing, xem dưới).

LOW còn ghi nhận: R2-L1 `--danger` light `#d1484f` = 4.42:1 (token toàn app, ngoài wave);
R2-L3 chỉ game chạy thì chưa có indicator (Task 2); R2-L4 `indexOf` thừa (đã bỏ khi R2-M2 rewrite).

## Task 2 — D + E + FIX (261201-t2a), lịch sử commit

| Commit | Nội dung | Test |
|---|---|---|
| `22352dd8` | D: thread `game:<teamId>`, DLP một cửa (`chatDlp`), backup v16 + `SCHEMA_TOO_NEW/OLD`, clear/cascade theo scope, port game sang `buildTurn`, module lá `gameRoster/gameCapability/gamePrompt`, `AIOfficeGame` thread-first + Clear disabled | adapter 49/49 · DLP/game/backup 123/123 · toolPayload 16/16 · validateBackup 44/44 · drawer 6 suite 77/77 |
| `43ab0466` | E: history/search thread-scoped cho game, queue case (1 chạy + 1 queued, Stop xoá queue), xoá `gameToolsForTurn` (đường payload thứ hai) | E suites 43/43 (mutation: phá queue ⇒ 5 case đỏ) |
| `a9395804` | FIX UAT đợt 2: PAN span không nuốt separator ⇒ `411111••••••1111và` thành `… 1111 và` | DLP 30/30 (mutation: revert ⇒ 3 case mới đỏ) |
| `33f2d23b` | docs: checkpoint Task 1 ACCEPTED/pushed `3e8d1cd8`, Task 2 CODE XONG | — |

Chưa commit (foreign): `src/components/ui/form.tsx`, sha1 `88b24935188ff465722f87457ced8c79d51769f0`.

Đang chờ: `task-2d-review.md`, `task-2e-review.md` (code-reviewer) + UAT đợt 2 trên `22352dd8`.

## Task 3.1 — DLP cho team/office (`d8eef052`, chưa push)

Gate: `buildTeamMessageRow` (choke point, phủ `appendMessage` log-only) + 4 creation site
trong `teamTranscriptRepo` mask một lần; `dualWriteTeamMessage` dùng CÙNG biến cho chat row
và log row. `saveRuntimeTeamMessage` là site design bỏ sót (nhánh `teamRunCoordinator:1907`
gọi nó với content raw) — coordinator đã xác nhận design sai, giữ site này.

**Cách mutation đúng cho test "hai projection một nguồn"** (đừng làm yếu test):
- Mutate **cục bộ một bên** (`dualWrite` chat raw / log masked) ⇒ case phải đỏ.
- Bỏ mask ở CẢ HAI nơi thì case vẫn XANH, vì `appendTeamMessageRow` mask hộ ở choke point.
  Nếu ai "đơn giản hoá" mutation thành bỏ cả hai rồi thấy xanh mà tưởng test yếu, đó là
  hiểu nhầm — test đang chứng minh đúng thứ nó cần (hai projection cùng một chuỗi đã mask).

## Môi trường: verify trên `git archive` (cây sạch, không lọt `form.tsx`)

`src/components/ui/form.tsx` là WIP của người khác trong working tree; muốn verify đúng cái
mình commit thì export HEAD ra chỗ khác. Làm đúng thứ tự sau, **lần đầu mất 10 phút vì thiếu
`fs.allow`** (vitest báo `Error: Denied ID …/node_modules/pdfjs-dist/…?url`):

```bash
V=/tmp/verify-xxx && rm -rf $V && mkdir -p $V
git archive HEAD | tar -x -C $V
ln -sfn /Users/tranducquan/Working/Personal/task-management/node_modules $V/node_modules
cp vite.config.ts $V/ && cp tests/setup.ts $V/tests/
# BẮT BUỘC: thêm fs.allow (archive trỏ node_modules qua symlink ra ngoài root)
python3 - <<'PY'
p='/tmp/verify-xxx/vite.config.ts'
s=open(p).read().replace("  server: {\n    port: 5173,", "  server: {\n    fs: { allow: ['/tmp/verify-xxx', '/Users/tranducquan/Working/Personal/task-management'] },\n    port: 5173,")
open(p,'w').write(s)
PY
cd $V && npx vitest run <paths>
```

Không có `fs.allow` ⇒ mọi suite import gián tiếp `pdfjs-dist` fail collect với `Denied ID`,
trông như lỗi code nhưng là lỗi cấu hình.

**Bẫy khác:** repo KHÔNG có `.prettierrc`. `npx prettier --write` sẽ đổi toàn bộ dấu nháy
sang `"` và bọc lại mọi call trong file — đừng chạy, dùng patch tay (`python3` replace) cho
file 1.000+ dòng như `teamTools.test.ts` / `aiTeamRepo.test.ts`.

## Task 3.6/3.7/3.8 — dọn test đỏ pre-existing

Ba wave liền nhau, cùng nguyên tắc: **xác định code sai hay test sai trước khi sửa**, và
test sửa xong phải **chặt hơn**, không lỏng hơn.

| Commit | Nội dung | Mutation đã đo |
|---|---|---|
| `2e5a558a` | 19 fail `tests/services/ai/office`: list tool exact 14, `-n '20'` quote, 1 nhãn/field cho WR-01/03, `byCreatedAt` tie-break `id` (tách `src/utils/sortByCreatedAt.ts`), seed lead thứ hai bằng `db.aiLeads.add()` + 2 case khoá `MAX_LEADS` | bỏ tie-break ⇒ unit đỏ; `MAX_LEADS = 2` ⇒ 2 case cap đỏ |
| `98df5a27` | 12 fail `tests/components/settings`: `<App>` holder, mock `App.useApp()` thay static `message`/`notification`, `importOriginal` cho `timerPopout`, 2 assert stale (Tauri `send_clickable_notification`, toast text) | bỏ `<App>` ở GitHubSyncCard ⇒ case pull đỏ |
| `beba714c` | 12 dòng pin version: bỏ "latest-pin", giữ "history-pin" (`>= 16` + comment), thay tautology bằng `CURRENT === BACKUP` + biên ±1, thêm `crMilestones` vào core-table list | xoá `crMilestones` khỏi schema ⇒ case list đỏ |

**Phân loại gốc `tests/components/settings`** (3 lớp, cùng một triệu chứng):
1. Component gọi `useMessage()`/`useNotification()` = `App.useApp()`, test render không có `<App>`.
2. Test stub **static** `antd.message`/`antd.notification` — hook không đọc object đó, nên mock
   chưa từng nằm trên đường gọi; assert xanh/đỏ với giá trị không ai dùng.
3. `vi.mock(mod, () => ({ fn: vi.fn() }))` **thay cả module** ⇒ import của export khác nổ
   `No "X" export is defined on the mock`. Sửa: `async (importOriginal) => ({ ...(await importOriginal()), fn: vi.fn() })`.

Còn **~107 factory object-literal** trong `tests/` cùng lớp 3 (survey bằng
`grep -rn "vi.mock(.*, () => ({" tests/`); chỉ đỏ khi có ai thêm import vào module bị mock.
Đã backlog cho coordinator, KHÔNG sửa ngoài phạm vi 3.7.

## 2026-12-02 — UIUX batch 5 finding + 2 LOW từ coordinator

Commit: `736d28fa` (M2/L4/L3/L5/LOW-3), `b6ad25c8` (L2), `1ae829b8` (LOW-5).

### Số đo Chrome thật (export sạch HEAD + overlay, dist build riêng)

Trước (HEAD `e1f4a06f`):

| | light | dark |
|---|---|---|
| agent plain tint vs log | 1.06:1 (`rgb(247,248,250)` — chính slab cũ) | 1.07:1 |
| agent active (ring 2px) | 1.06:1 | 1.07:1 |
| user row khi khớp | **1.06:1** (bị đè `--bg-elev`, mất `accent-soft`) | 1.07:1 |
| camera bar @375 | cao 439px, 2/10 nút bấm được | — |
| camera bar @480 | cao 439px, 4/10 nút bấm được | — |

Sau:

| | light | dark |
|---|---|---|
| user row khi khớp | 1.18:1 = **giữ nguyên #e4ecff** | 1.22:1 = giữ #1e3156 |
| agent plain (28%) | 1.58:1 | 1.52:1 |
| agent active (36% + ring) | 1.78:1 | 1.79:1 |
| camera bar @375 | 83px, **10/10** nút bấm được | — |
| camera bar @480 | 56px, 10/10 | — |
| camera bar @420/520/600/700 | 10/10 | — |

P3-L2 root cause: block `@media (max-width: 480px)` đặt `top:auto; bottom:8px`, nhưng
`@media (max-width: 900px)` nằm sau trong file với cùng specificity nên ép `top:184px`
⇒ cả hai mép bị neo ⇒ bar cao bằng stage; panel side `z-index:6` phủ lên. Fix 1 dòng:
`bottom: auto`. Probe chứng minh: chỉ riêng `bottom:auto` đã 10/10 ở cả 6 breakpoint.

### Mutation đã chạy (mỗi cái đỏ đúng 1 ca)
- trả `background: var(--bg-elev)` cho row user ⇒ đỏ
- agent tint thành slab phẳng ⇒ đỏ
- tint về 10/14% ⇒ đỏ (case mới khoá `28%`/`36%`)
- `type="search"` trở lại ⇒ đỏ
- nút hiện "Xoá" trần ⇒ đỏ
- bỏ `stopPropagation` của Esc ⇒ đỏ
- bỏ `gameThreadId` khỏi deps effect reset ⇒ đỏ
- khôi phục `top:auto; bottom:8px` ở ≤480 ⇒ đỏ
- bỏ `clearOwnCheckpoint()` trong catch của `submit` ⇒ đỏ

### Ghi chú kỹ thuật
- `chatRowMatchStyle` tách vào `aiOfficeGameModel` (thuần) để test được: `AIOfficeGame`
  không mount nổi trong jsdom (three/WebGL).
- Chrome trả `color-mix` dưới dạng `color(srgb 0..1 ...)` — parse như rgb 0-255 cho ra
  20.9:1 sai; đã normalize trong script đo.
- LOW-5: test chứng minh spy `submit` thật sự bị gọi (trước đó waitFor race cho green giả).
- Test scoped đã chạy trên export sạch: 41/41 (4 file), tsc 0, eslint 0.
- Không chạm M-3. `src/components/ui/form.tsx` (WIP ngoài phạm vi) vẫn sha1
  `88b24935188ff465722f87457ced8c79d51769f0`, không stage.

## 2026-12-02 (lượt 2) — P3-M1 + P3-M5

Commit `e011fee9` (fix) + `2ebbc7ce` (probe/số đo).

### P3-M1 — Esc đóng modal khi query còn: XONG
Nguyên nhân: listener game là `document.addEventListener('keydown', fn, true)` — CAPTURE chạy
trước khi event tới input, nên `stopPropagation` trong bar tìm không bao giờ tới lượt.
Sửa: `chatEscapeAction(activeElement)` (hàm thuần trong `aiOfficeGameModel`) quyết định
`swallow | close | blur-need-input`.

| | trước | sau |
|---|---|---|
| Esc lần 1 (query 'hoa don') | modal **đóng**, value giữ 'hoa don' | modal mở, value `''` |
| Esc lần 2 | (modal đã đóng) | modal đóng |
| 1280 & 375 | giống nhau | giống nhau |

### P3-M5 — tràn modal: XONG
Trước: 375px `worstOverModalPx = 49.2`, `barOverflowX = 61` (reviewer đo 24px; đo thật tệ hơn).
Nhóm "đếm + ↑↓ + Xoá tìm" là `0 0 auto` + `nowrap` nên không co, không xuống dòng.

Sau (Chrome, build riêng):

| width | worstOverModalPx | overflowX | nhãn đếm | nút xoá |
|---|---|---|---|---|
| 375 | **0** | **0** | `3/3` (aria "3 kết quả") | ✕ |
| 480 | 0 | 0 | `3 kết quả` | Xoá tìm |
| 900 | 0 | 0 | `3 kết quả` | Xoá tìm |
| 1280 | 0 | 0 | `3 kết quả` | Xoá tìm |

Cách: ngưỡng bar < 200px (ResizeObserver) ⇒ nhãn ngắn + nút ✕; `aria-label` luôn là câu đầy
đủ. Thêm `0 1 auto` + `minWidth:0` + `flexWrap:'wrap'` cho nhóm làm lưới an toàn ở bề rộng
chưa từng đo (360px vẫn còn 3px scrollWidth nếu chỉ dùng nhãn ngắn).

Đã thử và loại: (1) chỉ nhãn ngắn ⇒ còn 15.4px tràn; (2) chỉ icon ⇒ còn 13px; (3) chỉ cho
nhóm co-wrap, giữ nhãn dài ⇒ hết tràn nhưng bar cao 94px/4 hàng ở 375. Chọn (1)+(2)+lưới an toàn.

Ràng buộc: riêng sweep 360–1280 xác nhận `compact+icon` = 0 tràn từ 360px; `full+label` cần
≥450px. Mutation: bỏ nhánh `swallow` ⇒ đỏ; `narrow=false` ⇒ đỏ; `flex: 0 0 auto` ⇒ đỏ.
