# REVIEW — Task D (game modal qua registry)

Ngày: 2026-11-30 · Commit `d0519911` (4 file, +328/−131) · Reviewer: code-reviewer (không sửa code)
Đối chiếu: DESIGN §D1/D2/D3, §A3b, R2-HIGH-1/2, R3-HIGH-1, R4-LOW-1/2.

Verify đã chạy tại commit:
- `vitest run src/components/ai/__tests__/aiOfficeGameChat.test.ts` → **10/10 pass**.
- Scoped eslint 4 file D → sạch.
- `tsc --noEmit` → chỉ lỗi `src/components/ui/form.tsx` (foreign WIP, không thuộc D).
- Grep invariants: `GameTurnHolder` ngoài `aiOfficeGameChat.ts` → chỉ file test (dùng để kiểm holder là module-scoped, chấp nhận — DESIGN §9 grep là `src`, test ngoài scope); `createGameTurnDeps` ngoài `aiOfficeGameChat.ts` → **rỗng** (đúng DoD).

## Kết luận

**0 BLOCKER / 0 HIGH / 1 MEDIUM / 4 LOW.** Cơ chế cốt lõi đúng §D: holder module-scoped overwrite-only, deps một nguồn `prepared.deps`, Stop riêng qua registry, card/chip đọc `viewState`, `parseOutcome` không clear holder.

---

## MEDIUM

### D-M1 — Stop game không huỷ tool Tauri theo call id (`deps.onAbort` không được set)

`src/components/ai/aiOfficeGameChat.ts:134-153` — `createGameTurnDeps` trả `{...createDefaultChatTurnDeps(db), saveMessage, runLoop}` **không** có `onAbort`. Engine gọi `deps.onAbort?.()` tại 2 chỗ (`chatTurnRuntime.ts:317,722`) để host cancel tool đang chạy "by real call id through the Rust registry" (comment `chatTurnRuntime.ts:143-148` là bất biến của wave). Drawer làm đúng (`AIChatDrawer.tsx:713` → `cancelRunningToolsForTab`); game không.

**Kịch bản fail:** game chat chạy `oracle_query`/`ssh_read_tools` dài (Tauri side có task Rust sống theo call id). User bấm "Dừng" (`AIOfficeGame.tsx:2757` → `registry.abort(GAME_CHAT_KEY,'user-stop')`) ⇒ engine `controller.abort()` phá stream LLM, nhưng task Rust **vẫn chạy** tới hết (hoặc treo kết nối DB/repo) — đúng lớp lỗi requirement "Stop phải dừng cả tool", và UI đã báo "đã dừng".

**Cách sửa:** giữ index call id trong game deps (như `globalRunningToolIds` của drawer) và set:
```ts
onAbort: () => { for (const id of runningIds) void cancelToolCall(id).catch(() => {}); runningIds.clear(); },
```
hoặc tối thiểu forward `options.onToolEvent` để lấy `phase:'call'|'result'` mà dựng index, rồi cancel khi abort. Cần test: submit + tool 'call' → abort ⇒ `cancelToolCall` được gọi với id đó.

---

## LOW

### D-L1 — `setChatError` không được reset khi lượt kế tiếp bắt đầu
`AIOfficeGame.tsx:964-970` — `sendGameChat` set `setChatError('')` ở đầu **mỗi** send, nhưng nếu lượt 2 bị **queue** (submit trả khi lượt 1 đang chạy), lỗi cũ đã bị xoá dù lượt 2 chưa chạy; ngược lại nếu lượt bị abort thì `chatError` không ai set lại — OK. Hệ quả nhẹ: banner lỗi của lượt trước có thể sống tới khi user send lại. Fix: xoá `chatError` trong `prepare()` (giống cách `conflictNotice` reset ở `viewState.phase === 'preparing'`), không ở entry của `sendGameChat`.

### D-L2 — Source-assert test dùng `source.includes('registry.abort(GAME_CHAT_KEY')`
`tests/.../aiOfficeGameChat.test.ts:140-144` — assert chuỗi nguồn, không hành vi. Đã có test hành vi `releaseView không abort; registry.abort mới dừng lượt` nên không phải lỗi, nhưng source-assert giòn (format đổi là fail vô nghĩa). Cân nhắc giữ 1-2 assert "không còn symbol cũ" (`chatApproval`, `gameChatRef`, `createGameChatTurn(`) và bỏ assert chuỗi cấu trúc.

### D-L3 — `clearTranscript` vẫn xoá dữ liệu team thật (LOW-11, đã chấp nhận)
`AIOfficeGame.tsx:953-962` → `clearGameTeamTranscript(db, teamId)` xoá `chatMessages` + `teamMessages` của team thật; có confirm 2 bước (`:2627-2633`). DESIGN §D2 LOW-11 ghi rõ "chấp nhận, không sửa". Không finding mới — ghi để coordinator không đọc nhầm "local only".

### D-L4 — Test "2 submit liên tiếp → queue, chỉ 1 key trong getSnapshot" (§D3) chưa có
`aiOfficeGameChat.test.ts` có 10 test: holder 2 lượt, holder chung, release/abort, approval chung… nhưng không ca "submit thứ 2 khi đang chạy ⇒ `queuedCount === 1`, `getSnapshot()` vẫn 1 key". Hành vi được registry test khoá ở tầng dưới; game-level chưa. Không chặn (composition đúng).

---

## Đã kiểm và ĐẠT

1. **Holder**: `gameTurnHolder` module-scoped 1-instance (`aiOfficeGameChat.ts:119-131`), overwrite-only, không có `set(null)` nào (grep). `AIOfficeGame` không giữ holder/không có `useRef` holder. Remount không tạo instance mới ⇒ roster không stale.
2. **Deps per-turn không đóng băng**: `runLoop.executeToolFn` đọc `gameTurnHolder.current` **lúc chạy** (`:145`); test "hai lượt liên tiếp dùng đúng roster của lượt mình" chạy roster A → B ⇒ `office_roster` trả A rồi B, không `GAME_TURN_CONTEXT_MISSING`. Test "hai createGameTurnDeps … chung một module holder" pin `first.deps !== second.deps` + holder chung.
3. **`parseOutcome` không clear holder** (`:221-227`) — đúng timing vs pump (resolve chạy trước `finally` của pump; clear ở đây sẽ xoá ctx lượt kế → crash). Comment ghi đúng lý do ở `sendGameChat` cuối.
4. **Stop/approval/chip từ `viewState`**: `viewState.pendingApproval` + `registry.peek(GAME_CHAT_KEY)?.resolveApproval` (`:2681-2694`); Stop hiện khi `phase!=='idle' || queuedCount>0` (`:2753-2761`); chip xếp hàng cùng điều kiện; `chatBusy`/`chatApproval`/`gameChatRef` đã xoá, nút Gửi chỉ disable theo `!chatDraft.trim()` ⇒ send khi bận = queue.
5. **`createGameTurnDeps` không export** (`:134`, grep rỗng ngoài file) — đúng R4-LOW-2.
6. **Game không đụng team data khi chat**: `saveMessage` no-op + `persistUserMessage:false` ⇒ không ghi `chatMessages` từ turn; conversation id `'ai-office-game'` synthetic; `GAME_CHAT_KEY` ổn định. Chỉ `clearTranscript` (user bấm Clear, confirm-gated) mới xoá team rows — LOW-11 chấp nhận.
7. **Adopt với drawer**: `acquireSharedRegistry(db)` (`:358`), cùng db → adopt; `submit` với `viewId:'game-modal'` + `createDeps: () => prepared.deps` ⇒ entry game dùng deps game, không giẫm drawer.
