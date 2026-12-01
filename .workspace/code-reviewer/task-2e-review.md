# REVIEW — Task 2 Task E

Commit: **`43ab0466`** (4 file: `tests/ai/gameChatHistoryTools.test.ts` mới 99 dòng, `aiOfficeGameChat.ts` −12, `aiOfficeGameChat.test.ts` +60/−13, `toolPayload.test.ts` +18). Reviewer: code-reviewer — không sửa code.
Đo trên export `git archive 43ab0466 -- src tests public …` → `/tmp/rev-e` (16MB, symlink `node_modules`). Mutation áp rồi `diff -q` xác nhận khôi phục. Export đã `rm -rf`.

## Verdict

**0 BLOCKER / 0 HIGH / 0 MEDIUM / 1 LOW.**

Task E là phần **lành** nhất của wave: chủ yếu là test pin hành vi đã có + xoá 1 helper chết.

## LOW — E-L1: `Oracle connector ready` case port **thiếu** assert `names.length > 30`

`aiOfficeGameChat.test.ts:108` (cũ) assert `names.length).toBeGreaterThan(30)` bên cạnh các `toContain`. Bản port `toolPayload.test.ts` (`43ab0466` +18) chỉ `arrayContaining([...3 oracle])` + `arrayContaining([...3 db])`. Mất đúng một ràng buộc: "payload game vẫn là danh sách đầy đủ, không bị cắt còn 6 tool". Nếu `buildToolPayload` regression chỉ trả 6 tool kia, case vẫn xanh. Thêm 1 dòng `expect(names(ready).length).toBeGreaterThan(30)` là đóng.

Không đáng chặn: payload game có case parity đối xứng drawer trong `toolPayload.test.ts` + `turnAdapter.rosterGame` nhận diện roster tool, nên kịch bản "chỉ 6 tool" vẫn bị bắt ở nơi khác.

## Đã kiểm — ĐẠT (mutation đều có răng)

1. **`gameToolsForTurn` đã xoá hẳn**: `git grep gameToolsForTurn 43ab0466 -- src tests` ⇒ **0**. Import `getToolsForTurnWithRemote` cũng rời `aiOfficeGameChat.ts`. Không mất coverage thật: 1 case Oracle port sang `toolPayload.test.ts`, case "prompt nói rõ Oracle/SSH" giữ nguyên trong `aiOfficeGameChat.test.ts`.
2. **Thread-scoping test bắt leak thật**: mutation `readThreadMessages` từ `where('threadId').equals(threadId)` → `toArray()` ⇒ **2 case fail**:
   - `search_chat_history on the game thread returns only game rows` FAIL
   - `search_chat_history on the team thread does not return game rows` FAIL
   Đúng ca chống leak (game + team cùng `entityId`, chỉ khác `threadId`).
3. **Queue case chạm registry thật**: mutation bỏ `entry.activePending` khỏi điều kiện pump ⇒ `hai lượt gửi liên tiếp…` **FAIL** (`expected +0 to be 1`, tức `queuedCount` không lên 1). Assert `queuedCount`/`order`/row order đều là răng thật; Stop-case (`runs === 1`) cùng file.
4. **`read_chat_turn` TURN_NOT_IN_THREAD**: mutation bỏ `row.threadId !== threadId` trong `getTeamTurn` (`teamTranscriptRepo.ts:591`) ⇒ `read_chat_turn refuses a turn from another thread` **FAIL**. Guard thật, ở tầng repo chứ không chỉ ở tool.
5. **Số đo**: `gameChatHistoryTools` 5 + `toolPayload` 15 + `aiOfficeGameChat` 13 = **33/33** trên commit — khớp coordinator.
6. **tsc trên export path-scoped**: chỉ lỗi module `knowledge-server` không nằm trong archive (`../../knowledge-server/src/...`) — artifact của cách export hẹp, không phải lỗi type của E. Trên cây đầy đủ coordinator xác nhận chỉ `form.tsx`.
