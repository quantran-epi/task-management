# Checkpoint — Unified AI Engine

Cập nhật: 2026-11-30
Branch: `pre-v1.6-baseline`
Trạng thái: Phase 1 xong + push; Phase 2 Task 1 đã commit và đang push.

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

Task 1 — ĐÃ COMMIT `0cc5711d`: conversation-keyed runtime registry.

- File: `src/components/ai/runtime/conversationRuntimeRegistry.ts` (mới), `tabRuntimes.ts`, `requestRegistry.ts`, `useChatTurn.ts`, `chatTurnRuntime.ts`, `AIChatDrawer.tsx`, `AIOfficeGame.tsx`; test mới `tests/ai/conversationRuntimeRegistry.test.ts` + cập nhật test drawer.
- Verify: targeted 4 file 73/73; tsc sạch; scoped eslint sạch; `git diff --check` sạch.
- Pre-existing fail ngoài scope: `tests/ai/AIChatDrawerRetry.test.tsx:176`.

Finding mở HIGH từ architecture review (phải fix trước khi accept Task 1):

- HIGH — `useChatTurn.ts:84-156,190-194,230-235` vẫn lấy runtime từ `globalScopeTurnRuntimes`/`createChatTurnRuntime` mới, không qua `ConversationRuntimeRegistry`; `globalConversationRuntimes` chỉ khai báo + delete khi unmount, không ai set → cleanup no-op. Host unmount vẫn abort turn đang chạy.
- HIGH — `AIChatDrawer.tsx:1425-1440` approval owner: snapshot key `conversation:<id>` nhưng patch vào store keyed tabId → `pendingConfirmation` không được clear, UI còn card ma.
- MEDIUM — `conversationRuntimeRegistry.ts:74-83` + `AIChatDrawer.tsx:789-794` tạo deps placeholder `{} as ChatTurnRuntimeDeps` và cache vĩnh viễn → `start()` crash tại `deps.db.chatMessages`.

Finding mở của Task 1 (đã giao implement, gộp vào wave fix Task 2):

1. MEDIUM — `AIChatDrawer.tsx:1465,1471` vẫn gọi `runtime.start()` + guard `isRunning()`, nên tin gửi lúc AI đang trả lời bị DROP. Phải route qua `registry.submit(key, request)` với `clientTurnId`.
2. MEDIUM — `submit()` không truyền `createDeps` → runtime deps rỗng nếu chưa `get()`. Cần deps factory ở `submit` hoặc global factory.
3. MEDIUM — game modal (`AIOfficeGame.tsx:650-660`, `:977-990`) đóng rồi mở lại mất status/tool/running state, chưa có Stop riêng. Phải gắn registry view handle + indicator + Stop.
4. LOW — drawer badge lệch khi hai view alias cùng conversation (`AIChatDrawer.tsx:2457-2464`); map badge từ conversation runtime.
5. LOW — `abortAll()` chưa có call site app-exit; vẫn tồn tại nhiều owner abort.
6. LOW — refusal copy `APPROVAL_ALREADY_PENDING` chưa có trong game modal; đưa vào shared UI helper.

Task 2-4 (chưa bắt đầu): adapter 3 shell dùng chung runtime, tool parity + compaction, FIFO queue wiring, persistence game chat, UAT thật.

## Phase 3 — routing/history/UAT (CHƯA LÀM)

- Two-way routing test/UAT.
- History view + search trên cả 3 shell.
- Seen/cursor.
- Background lifecycle.
- DLP gate trước `saveMessage`.
- UAT automatic với LLM thật + Oracle thật.

## Ràng buộc an toàn

- Không `reset --hard`, không force push, không xoá worktree có thay đổi chưa commit.
- Push ngay khi có commit đã review (yêu cầu sếp 951666564).
- Không lưu credential trong repo.
- DLP: tool-derived Oracle/SSH output không vào transcript/backup.
- Chỉ Stop người dùng hoặc app exit mới abort turn; đóng shell chỉ release view.
