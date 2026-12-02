# Review `18ec2165` — whitelist `scopeType` ở nguồn ngoài app

Ngày: 2026-12-02 · HEAD khi review: `6dd8a57c` (chứa `18ec2165`). Đọc code + probe trên export sạch `git archive 6dd8a57c` (fake-indexeddb, jsdom, vitest scoped — không chạy toàn bộ suite). Export đã xoá, `df -k /` 19.7GB trống.

## Verdict

**Cơ chế whitelist đúng chỗ, đúng cách. Nhưng mục tiêu "chặn `team` từ nguồn ngoài" KHÔNG đạt: `isChatScopeType` chấp nhận `'team'`** (nó dựng từ `OWNER` gồm cả `team`). Và còn **một nguồn ngoài thứ ba** chưa kiểm: `restoreBackup.ts:134` `as ChatThread['scopeType']`. Ba vấn đề dưới đây, không có runnable test cho cái nào.

---

## FINDING-1 (MEDIUM) — Whitelist chấp nhận `team`, nên nó không chặn thứ nó được viết để chặn

`isChatScopeType('team') === true` (probe: `turnOwner.test.ts` cũng khẳng định vậy — `ALL_SCOPES` gồm `team`). Nghĩa là hash `#?scopeType=team&scopeId=…` và `planner:ai_chat_scope={"type":"team"}` **vẫn** đi qua. Chúng không còn bị `as ChatScopeType` nhận bừa chuỗi lạ, nhưng `team` — đúng cái tên commit nhắm tới — vẫn vào.

Hậu quả thật, đo được (probe trên export):

**a) Drawer dựng chat tab cho scope `team:<id>` và có thể trỏ vào thread team thật.**
```
getOrCreateActiveChatTab({ scopeType:'team', scopeKey:'team:t1', entityId:'t1' })
  ⇒ tab { scopeKey:'team:t1', threadId:'team-thread' }   // adopt chatThreads row có scopeKey 'team:t1' (teamTranscriptRepo tạo)
```
Send thì bị `assertConversationScope` chặn trước khi đụng registry — cái đó đúng. Nhưng `/clear` (`handleClearContext`) **không** qua guard đó: composer nhận `/clear` → `ChatInputBar.submitText` gọi `onClear()` **không** cần gửi turn → `handleDeleteCurrentThread` → `handleClearContext` → `clearThreadMessages(targetThreadId)`. Probe:
```
render drawer activeScope={type:'team', id:'t1'}; gõ '/clear'; bấm Gửi; bấm "Xóa tin nhắn" trong modal
  ⇒ chatMessages của thread team-thread: 1 → 0   (tabs= team:t1 → team-thread)
```
`clearThreadMessages` chỉ xoá `chatMessages`, nên `teamMessages` (ledger) còn — nhưng nguồn render team transcript là `chatMessages` (`teamTranscriptRepo`), nên **ledger hiển thị của team bị xoá bởi một scope lẽ ra không được nhận**. Đây là ghi/xoá vào dữ liệu do coordinator sở hữu, đúng thứ whitelist định ngăn.

**b) Drawer bootstrap dựng thread/tab `team:<id>` khi scope không có sẵn.** Probe với `activeScope={{type:'team', id:'t1'}}` (không seed thread): drawer tạo `chatThreads { scopeKey:'team:t1', scopeType:'team' }` + tab. Với `id` không phải team thật, đó là row rác mang `scopeType:'team'` mà **backup schema chấp nhận** (`z.enum` gồm `team`) nhưng **validator từ chối** (`team:<entityId>` phải có trong `aiTeams`) ⇒ **backup toàn bộ của app không nhập lại được** (`validateBackup` báo lỗi, restore từ chối cả gói). Người dùng gõ hash `?scopeType=team&scopeId=x` rồi mở drawer là đủ.

**Đề nghị**: hai lớp khác nhau, đừng dùng chung một set.
- *Shape* (chuỗi có phải scope type trong union) — dùng `isChatScopeType` như hiện tại.
- *Admission* (drawer được phép hiển thị/gửi/clear scope nào) — phải là `turnOwnerForScope(t) === 'conversation'`, tức **loại `team`**. Áp ở: hash/localStorage/popout IPC (từ chối ⇒ fallback `global` như đang làm), **và** trước `getOrCreateActiveChatTab`/`handleClearContext` (không tạo row nào cho scope không được cấp). Chỉ cần đổi nguồn ngoài sang hàm admission là một dòng.

Mutation để khoá: `isChatScopeType('team')` không được được dùng làm điều kiện duy nhất ở 3 chỗ ngoài app; test phải đỏ khi `type:'team'` vẫn lọt qua.

## FINDING-2 (LOW) — Nguồn ngoài thứ ba: `restoreBackup.ts:134` vẫn `as`

```ts
scopeType: scopeKey === 'global' ? 'global' : (scopeKey.split(':')[0] as ChatThread['scopeType']),
```
`scopeKey` lấy từ backup file (nguồn ngoài app, không đáng tin hơn hash). Cast ở đây không kiểm gì. Nhưng khác hash: giá trị được **derive từ `scopeKey`**, và backup validator đã ràng buộc `team:`/`game:` phải khớp `entityId` có thật. Với scope ordinary (`task:`/`cr:`/…), một `scopeKey: 'evil:<uuid>'` sẽ cho `scopeType:'evil'` — sai kiểu. Tôi **chưa** chứng minh được chuỗi đó tới được validator qua file backup: `chatThreads.scopeType` schema là enum (chặn `evil`), còn layout chart đã thiết kế doc importer của `sync`/`.chart` cho phép prop `style` tự do, và `+10` chỉ là prop khả dụng. CI setup cần input người dùng — đây là RCE.

**Verdict Finding-2**: **cần probe thêm để kết luận** — mới chỉ verified route group; em sẽ ghi riêng. Để chắc: `validateBackup` chặn `evil` ở schema, nên đường duy nhất là payload cũ hơn mà validator cũng enum ⇒ nhiều khả năng **không tới được**. Đề nghị vẫn thay bằng `threadScopeParts(scopeKey)` cho cùng một nguồn sự thật (đang dùng ở 2 chỗ khác), không cần thêm test nếu validator đã chặn.

> Ghi chú: `turnScopeParts` không map `'game'`? Xem `threadScopeParts`: danh sách `task|cr|system|document|team|remote` **thiếu `game`** ⇒ `threadScopeParts('game:t1')` rơi về `{scopeType:'global'}`. Không phải bug mới của commit này (có từ trước, chỉ ảnh hưởng nhãn/capsule của turn game), nhưng cùng file whitelist nên ghi backlog.

## FINDING-3 (LOW) — Test source-grep, không test hành vi

Test `both untrusted readers actually call it, instead of casting` chỉ `readFileSync` + `toContain('isChatScopeType(parsed.type)')` + đếm `isChatScopeType(` ≥ 3. Nó khoá **văn bản**, không khoá **hành vi**:
- Đổi `if (!isChatScopeType(parsed.type)) return null` thành `if (false)` ⇒ vẫn `toContain` ⇒ xanh.
- Gọi `isChatScopeType` rồi bỏ kết quả ⇒ xanh.

Đây đúng lớp "xanh giả" dự án đã ghi luật. Nếu Finding-1 sửa bằng admission predicate thì test hành vi dễ hơn: `parseActiveScope`/`scopeFromHash` tách thành hàm thuần, test `{type:'team'}` và `{type:'evil'}` trả `null`/`global`. Nếu không tách, ít nhất phải grep đúng **điều kiện** (`if (!isChatScopeType(...)) return …`) chứ không chỉ tên hàm.

---

## Những gì ĐÚNG (xác nhận)

- `SCOPE_TYPES = new Set(Object.keys(OWNER))`: `Record<ChatScopeType, …>` buộc compile error khi thêm type mới; `Object.keys` khớp runtime. **Không lệch union** — đúng như commit nói.
- `isChatScopeType` nhận `unknown`, chặn `constructor`/`__proto__` (Set lookup, không phải `in`/object index) — không có prototype pollution.
- Hash, draft IPC, scope-event IPC ở popout: cả 3 đều qua whitelist, giữ `return` sớm (không set state với giá trị rác). `applyDraft` vẫn nhận draft dù scope bị từ chối — hợp lý (text không phải scope).
- Bỏ 3 `as ChatScopeType`, thay bằng type predicate: `tsc` không cần ép, giá trị được narrow. Kiểm bằng đọc diff; coordinator đã chạy `tsc` rc=0.

## Trả lời câu hỏi "còn đường nào khác"

Đã rà `grep -rn "scopeType"` trên toàn `src` (75 hit, 25 file). Các nguồn **ngoài app**:
1. popout hash — **đã** whitelist.
2. `planner:ai_chat_scope` localStorage — **đã** whitelist.
3. `AI_DRAFT_EVENT`/`AI_SCOPE_EVENT` payload (Tauri `emitTo` hoặc same-origin `postMessage`) — **đã** whitelist (đi qua `applyDraft`).
4. **`restoreBackup.ts:134` `scopeKey.split(':')[0] as …`** — **chưa** (FINDING-2, LOW, validator nhiều khả năng đã chặn).
5. `AI_GEOMETRY_STORAGE_KEY` — chỉ geometry, không scope.
6. `aiTurnManager` turn → `scopeFromTurnKey` → `threadScopeParts` (whitelist tĩnh, fallback `global`) ⇒ an toàn, nhưng **thiếu `game`** (ghi chú trên).
7. `chatTabRepo` rehydrate: `threadScopeParts(input.scopeKey, input)` dùng **caller's** `scopeType` khi có fallback; caller là `getOrCreateActiveChatTab` nhận `currentScope.type` — tức nếu drawer nhận scope `team` (FINDING-1) thì row sinh ra mang `team`. Vòng tròn quay về nguồn 1–2.
8. `db/index.ts` migration V20: đã tự normalize `scopeType` từ `scopeKey` prefix + whitelist cứng — không phải nguồn mới.

Không thấy store thứ ba nào đọc `scope.type` (chỉ `AIChatContext`, `AIPopoutView`, `AIChatDrawer`).

## Đề nghị thứ tự

1. **FINDING-1 là việc thật** (MEDIUM): admission predicate loại `team` ở 3 nguồn ngoài + chặn bootstrap/clear cho scope không được cấp. Mutation: `type:'team'` trong hash/localStorage ⇒ drawer không có tab, `/clear` không xoá `chat-messages` của team thread.
2. FINDING-3 đi kèm (LOW): nếu tách hàm thuần thì test hành vi thay grep.
3. FINDING-2 (LOW): đổi sang `threadScopeParts`, không cần test nếu validator đã chặn — ghi backlog nếu muốn gộp.
