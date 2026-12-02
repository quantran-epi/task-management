# Checkpoint — Unified AI Engine

Cập nhật: 2026-11-30
Branch: `pre-v1.6-baseline`
Trạng thái: Phase 1 + Task 1 + Task 2 + Task 3 xong và đã push (`c8459f79`). Task 4 chờ chốt hướng.

## Mục tiêu

Một engine duy nhất + một control plane cho AI chat drawer, AI chat team, và modal chat trong game.
Drawer = team có 1 participant ẩn danh. Ba shell chỉ khác UI/policy.

Capability bắt buộc (first-class):

1. Routing hai chiều agent↔agent và agent↔leader.
2. Full tool parity theo config/policy, không theo shell.
3. Context compaction do engine sở hữu.
4. Reply/quote (`replyToId`) ổn định.
5. Seen theo cursor.
6. Gửi thêm tin khi agent đang chạy (queue).
7. Persistence hội thoại.
8. Background process sống qua tắt tab/drawer/modal.
9. History view + search.
10. DLP: tool output raw (Oracle/SSH) KHÔNG bao giờ persist vào transcript/backup; chỉ marker + summary đã redact.

## Cổng chất lượng (chốt với sếp)

- Sau mỗi commit: cả team review chéo theo chuyên ngành.
- Sau khi xong toàn bộ: 3 vòng review liên tiếp không còn finding mới dừng.
- UAT automatic với dữ liệu thật, LLM thật, tool thật, không cần human.
- Credential runtime đọc từ `~/.taskmate/telegram-bridge/secrets.json` (ngoài repo). Không bao giờ paste key vào code/log/planning/commit.
- Không báo "xong" khi chưa pass UAT thật.

## Phase 1 — nền tảng (ĐÃ XONG, ĐÃ PUSH)

Commit: `a2d3bca9`, `4453d7ee`, `5be49bc2`, `744d2fe8`, `fc501f63`, `24c3354d`, `3a1b022a`, `fd52e86b`, `fdcd6401`, `8a9c07e7`.
Commit goal artifact: `83924735`, `4371a1ca`, `261af5fb`.

Kết quả:

- Một DB owner (`assertDbOwner`) + `DB_OWNER_MISMATCH` fail-fast.
- Post-condition "chat row ⇒ log row" cho mọi terminal path, trong cùng transaction.
- Approval key `conversationId::toolCallId`; resolver cài trước publish; cleanup card trên stop/deadline/dispose.
- `replyToId` normalize/validate trước khi ghi; fail-fast cross-thread/cross-team/self-reply.
- Backup: schema giữ `replyToId`; restore rebuild participants, sort seq, clamp cursor, reject duplicate/cross-thread.
- Contract employee: full tools + `mutationPolicy:'approve'` (không quay lại read-only).

Verify: coordinator 211/211; backup/runtime/dual-write 113/113; transcript 33/33; scoped review 25/25 + 4/4 + 9/9; tsc + scoped eslint sạch; flaky repeat 10/10.

## Phase 2 — unify runtime (ĐANG LÀM)

Task 1 — **ACCEPTED, pushed** `3e8d1cd8` (Mốc 4 xong: 92/92 × nhiều run, regression 111/111, UAT). Lịch sử commit:

- Commits: `e812ded7` (registry), `436e26ab` (useChatTurn), `6a2e6d8c` (drawer), `d0519911` (game), `ac40083a` (app-exit/copy), `d822a6a5` (review fix A/B), `e7213ef3` (review C/D/E + UIUX), `1deefe17` (signal pin), `a4b0e437` (R2 fix), `19f21cfb` (flaky fetch), `abac68b4` (UIUX R3), `a4fcf012` (bug onFreshLookup + GroundedWiring), `36674aac` (stale test expectations), `4c1d7ba2` (Bubble export), `6fc95b55` (R4-L4 header wrap), `5abe2eba` (R4-L4 tag row co giãn), `5eea0fa5` (khôi phục 2 case chip sống + `asyncUtilTimeout: 5000`), `8e61df0d` (plan Task 2), `4e766b8a` (chốt định nghĩa 6-suite), `d6569db5` (R5-L1: cửa sổ bounded cho case refinement), `89400fd4` (R5-L1: live region sr-only), `4926e1fd` (R6-L1: siết cửa sổ về 500ms), `e211f5c4` (R6-flake: `asyncUtilTimeout` file-scope cho `AIChatDrawer.test.tsx`).
- Kết quả: 8 finding gốc đóng hết; registry là owner duy nhất của turn lifecycle; unmount = releaseView; queue qua submit; game giữ state + Stop riêng; app-exit abortAll; DLP-shared refusal copy.
- Định nghĩa "6 suite" chuẩn (automation-tester, chốt 2026-12-01): `AIChatDrawer` 30 + `GroundedWiring` 17 + `Retry` 6 + `ActiveAiTurnIndicator` 14 + `AiChatWidget` 19 + `aiOfficeGameFlowV3` 6 = **92** trên `5eea0fa5`. `AIChatDrawerNotification` (4) và `ChatMessageBubble` (27) vẫn chạy trong verify nhưng không tính vào con số này.
- Baseline so sánh: `545c5404` 35 fail → `5bc4abdd` 0 fail; 0 test mới fail; 5 case test bị gỡ đã chứng minh là dead code gỡ từ `38fcd9ed` (2026-11-26, trước wave). Code reviewer Round 4 bắt 2 case trong đó phủ hành vi CÒN SỐNG (candidate chip, refinement chip) → đã khôi phục ở `5eea0fa5`, không tính là dead code nữa.
- M-1 chốt: composer disable khi stream là hành vi đúng (guard HEAD); queue UI chỉ mở ở approval-park / retry / game chat.
- Dead surface (KHÔNG xoá trong wave, backlog riêng): `executeGroundedTurn`, `setGroundedTurnTestHooks.*`, `routedScopeByTab`, nhánh `clarifyByTab`. LIVE (giữ): GroundedAnswerCard/EvidenceOnlyCard/SeedEntityCard render path + synthesize evidence + DLP `grounding`.
- Đang chờ Mốc 4 trên `e211f5c4` (automation-tester): 6 suite gộp ×3–6 + regression 111 ×2 + UAT 8/8. Đã có: code-reviewer **Round 7 = ZERO**, uiux-reviewer **Round 6 = ZERO**; automation-tester 5 run suite trên `e211f5c4` đều 92/92; coordinator tự chạy 6 suite = 92/92, regression = 111/111, tsc chỉ lỗi `form.tsx` (foreign), eslint scoped sạch, `git diff --check` sạch.
- LOW đã-biết-và-chấp-nhận (code-reviewer Round 7): cửa sổ poll 500ms của case refinement là negative assert phụ thuộc thời gian — nếu prelude vượt 500ms sau này thì test yếu đi; trần đã ghi `ponytail:` trong test. Chi phí test, không chặn push.

Task 2 — adapter 3 shell (A→E): **PUSHED** `c8497be8`.

- Rev 9c (amend trong lúc thi công: DLP stub `scanOutboundUserText`, `OutboundFieldType` đóng, conn-string rule chưa có, import cycle khi port game).
- Commit: A `6db3a8e4` (adapter drawer + golden 5 tổ hợp), B `32bc557e` + follow-up `51929b55` (tool payload parity; va chạm tên base ⇒ throw, chống hijack dispatch), C `16737906` (compaction engine-owned), D `22352dd8` (thread `game:<teamId>`, DLP một cửa, backup v16, clear/cascade, port game sang adapter, module lá `gameRoster/gameCapability/gamePrompt`), E `43ab0466` (history/search thread-scoped + queue cho game, xoá `gameToolsForTurn` = đường payload thứ hai).
- Tests: adapter 49/49, DLP/game/backup 123/123, toolPayload 16/16, validateBackup 44/44, E 43/43; `tsc` chỉ `form.tsx` (foreign WIP); eslint scoped 0 lỗi.
- UAT đợt 1 PASS trên `51929b55` (6/6, pageErrors []). Đợt 2 (DLP canary, backup v16, persistence reload, clear/cascade) đang chạy trên `22352dd8`.
- Known pre-existing: `schemaV27/V31Migration` pin 30/31 vs LATEST 33; flake `keeps a composer draft per tab` ~1/10 (có từ `e211f5c4`).
- Backlog: dead grounded surface, `compactChatHistory`/`gameToolsForTurn` (đã xoá gameToolsForTurn), 6 import cycle cũ, `--danger` contrast, `telegram chatId` bridge log.
Task 3 — **XONG + PUSHED** `d8eef052..c8459f79` (8 commit, 2026-12-01).

"team → registry" là tên **sai/quá rộng** (architect Rev 9e). Task 3 đúng nghĩa = **đưa writer team
về một cửa ghi + một DLP gate**, và việc đó đã hoàn tất:

| Commit | Nội dung |
|---|---|
| `d8eef052` | Task 3.1 — DLP gate đường ghi team/office: 4 creation site mask một lần + choke point `buildTeamMessageRow` (phủ `appendMessage` log-only); `dualWrite` dùng CÙNG chuỗi cho chat row và log row; `supersede` không mask. |
| `a5ec3670` | docs: cách mutation đúng cho test hai-projection-một-nguồn. |
| `20545a80` | Task 3.2 — nút Clear disabled nhìn thấy được (token, không `opacity:.5`: 3.95:1 < AA), tooltip antd (Chrome không hiện tooltip trên `disabled`), bỏ 2 nhãn kỹ thuật, nhãn Việt. |
| `8d8b4b35` | sửa `grid-template-columns` 4 track vs 5 area (`switch` rơi implicit column). |
| `c8be2a8a` | docs: định nghĩa lại Task 3, tách team-registry thành Task 4. |
| `ac55ef72` | Task 3.3 — header chat 2 hàng ở ≤560px; tên nhóm 2.25px → 150px. |
| `778301f1` | Task 3.4 — ImportPreviewModal: TOO_OLD/TOO_NEW/hỏng thật là 3 trạng thái loại trừ; envelope đọc payload thô chỉ để hiển thị (hết "N/A"); nhãn lỗi Việt. |
| `a5424a6d`, `c8459f79` | Task 3.5 — `saveRuntimeTeamMessage` gate cả `generatedFiles[].content` + `grounding` (trước đó raw ⇒ vào backup); copy TOO_OLD đúng nghĩa qua `tooOldBackupMessage()` + `MIN_SUPPORTED_BACKUP_SCHEMA_VERSION` (một nguồn số); chặn "Invalid Date"; 3 test cũ khoá message cập nhật theo hành vi mới. |

Verify trên cây sạch (`git archive c8459f79`): **211/212** (backup + DLP + modal + team repo).
Fail duy nhất `officeBackup: expected 16 to be 14` — pre-existing.
Review `c8459f79`: **0 BLOCKER / 0 HIGH / 0 MEDIUM / 3 LOW** (LOW-1 structure-test limit, LOW-2
`teamDlpGate` không tự bắt spread-rơi-field, cả hai backlog; LOW-3 đã đóng bằng test).
UI: Task 3.2/3.3 ZERO findings; Task 3.4 4/4 PASS; Task 3.5 ZERO findings.
**Canary 14 bước trên `c8459f79`: `allPass: true`, `failures: []`, `pageErrors: []`** (Chrome + IndexedDB thật,
~9 phút). Gồm PAN retry 4 dạng, `chat.content === log.content`, 3 lớp mask, 5 nhánh modal import.

**Task 4 (mới) — "team → registry": CHƯA LÀM, cố ý.** Handoff: `.workspace/coordinator/handoff-task4.md`.
`teamRunCoordinator.ts` (4791 dòng) sở hữu vòng đời turn qua **ba cổng** — `scheduler.acquire`,
`leadTurnChain`, `agentDeferreds` — cộng `assignmentControllers`/`retiredAssignmentIds`/
`finalizeAttempt`. Đưa turn vào registry sẽ là **owner thứ hai** cho cùng một turn (vỡ §0.2 của Task 2
design và post-condition Phase 1) và tạo 3 lớp serialize tranh nhau với thứ tự không ai định nghĩa.
**Điều kiện tiên quyết:** chốt scheduler bị registry **thay** hay chỉ **bọc**.

## Phase 3 — routing/history/UAT — **ĐÓNG 2026-12-02**

| Mục | Trạng thái |
|---|---|
| Two-way routing test/UAT | **PASS** — U1 LLM thật: `lead→An` 1 row, `An→lead` 1 row, `chatMessages` cùng id; đáp án dẫn 13 token đặc trưng (`list_linked_items`, `search_knowledge_base`, `reconciliation`…) |
| History view + search trên cả 3 shell | **PASS** — U2 3/3 shell: drawer + game gọi `search_chat_history`/`read_chat_turn`; team gọi `search_team_history`/`read_team_turn`. Chi tiết nằm trước context boundary, model vẫn tìm ra |
| Seen/cursor | XONG — `game_chat_last_read:<threadId>` trong settings KV, đơn điệu theo `(createdAt, id)`, read-modify-write cùng một `rw` transaction |
| Background lifecycle | XONG — checkpoint trước `registry.submit`; abort resolve `{phase:'aborted'}` nên app-exit rơi vào `.then`; `liveTurnIdsRef` phân biệt lượt đang sống với dấu mồ côi |
| DLP gate trước `saveMessage` | XONG ở Task 3 (`d8eef052`), không phải việc riêng của Phase 3 |
| UAT automatic với LLM thật | **PASS** U1 + U2 (`cc-high` → `deepseek-v4.1-flash`) |
| UAT với Oracle thật | **CHẶN** — máy không có credential Oracle nào; cần sếp cấp tên profile + xác nhận đường SSH sống. Không paste connection string vào planning/commit |

**Review chéo chốt:** code-reviewer + uiux-reviewer đo độc lập, 0 finding chặn trên `9fc02608`; sau 2
LOW (`48d0e9c6`) uiux đo 2/2 ĐẠT. Hai lỗi phát sinh trong đợt đóng finding — inline `outline` đè rule
`:focus-visible`, và `.ai-office-game__toasts` đè ray 191px — đã đóng ở `9a7400d3`/`e8bc3d53`, reviewer
xác nhận bằng Chrome thật (`7a0da2b7`).

**Phạm vi:** TaskMate desktop-only (sếp chốt 2026-12-02). Finding chỉ xét ≥1280.

**Còn mở có chủ đích:** Task 4 "team → registry" (xem trên) và M-3 refusal row mồ côi — cả hai có lý do
kỹ thuật ghi trong `.workspace/coordinator/backlog.md`.

## Ràng buộc an toàn

- Không `reset --hard`, không force push, không xoá worktree có thay đổi chưa commit.
- Push ngay khi có commit đã review (yêu cầu sếp 951666564).
- Không lưu credential trong repo.
- DLP: tool-derived Oracle/SSH output không vào transcript/backup.
- Chỉ Stop người dùng hoặc app exit mới abort turn; đóng shell chỉ release view.
