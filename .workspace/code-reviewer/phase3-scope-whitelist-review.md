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
`scopeKey` lấy từ backup file (nguồn ngoài app, không đáng tin hơn hash). Cast ở đây không kiểm gì. Nhưng khác hash: giá trị được **derive từ `scopeKey`**, và backup validator đã ràng buộc `team:`/`game:` phải khớp `entityId` có thật.

**Verdict Finding-2**: **LOW, nhiều khả năng không tới được qua file backup.** `chatThreads.scopeType` schema là `z.enum([...])` ⇒ dòng `scopeType:'evil'` bị `validateBackup` chặn trước restore. `legacyTabRows` chỉ chạy khi payload **thiếu** `chatTabs` (backup v16 luôn có `chatTabs`); và tôi đã thử một payload v16 legacy: validator chấp nhận `game:<uuid>` hợp lệ và restore ra đúng `scopeType:'game'`, còn `scopeKey` bịa (`game:<uuid>\u0000:verecord`) bị validator chặn ở luật `game:<entityId>` chính xác. Đề nghị vẫn thay bằng `threadScopeParts(scopeKey)` cho cùng một nguồn sự thật (đang dùng ở 2 chỗ khác) — sửa một dòng, không cần test riêng.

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

---

# Vòng 2 — verify bản sửa admission (chưa commit, cây làm việc)

Export `git archive HEAD` (`d3d2b3c8`) + chép 7 file WIP từ cây; loại `src/components/ui/form.tsx` (WIP ngoài phạm vi). Probe dựng riêng, xoá sau khi chạy. Export đã xoá, `df -k /` 18.3GB trống.

## Số đo

| Chạy | Kết quả |
|---|---|
| `tests/ai/turnOwner.test.ts` | **15/15** |
| 5 suite quanh vùng đổi (`turnOwner`, `ChatTabBar`, `chatTabCheckpoint`, `aiOfficeGameChatSearch`, `chatTabRepo`) | **89/89** |
| Probe `/clear` team (3 ca, dưới) | **3/3** |
| `tsc --noEmit` | **rc=0** |
| `eslint` 5 file đổi | **rc=0** |

## Ca coordinator nhờ — `/clear` trên scope `team`

Drawer render với `activeScope={{type:'team', id:'t1'}}`, seed sẵn `chatThreads{team:t1}` + 1 `chatMessages` của thread đó:

```
TABS=  [{"scopeKey":"global", …}]            ← KHÔNG có tab team:t1
/clear → modal "Xóa tin nhắn" → xác nhận
LEFT= 1   TABS= [{"scopeKey":"global", …}]   ← team transcript còn nguyên
CONTROL global: gửi /clear trên scope global ⇒ thread của chính nó 1 → 0  ← /clear vẫn chạy
```

Ca control quan trọng: nó chứng minh guard không vô tình tắt `/clear` cho scope hợp lệ (nếu chỉ assert "team còn nguyên" thì một `/clear` chết hoàn toàn cũng xanh).

## Mutation (chạy từng lần trên cùng export)

| Mutation | Kết quả |
|---|---|
| **a** — `isConversationScopeType` nới về `isChatScopeType(value)` | **đỏ 5**: 3 test `turnOwner` (admission/persisted/hash) + 2 ca probe (tab team được tạo, `/clear` xoá team) |
| **b** — bỏ guard ở `currentScope` (drawer dùng thẳng `internalScope`) | **đỏ 2**: `creates no tab for team:t1`, `/clear…teamm thread untouched` |
| **c** — `parseScopeFromHash` quay về shape check | **đỏ 1**: `drops team and unknown types` |

⇒ Mutation (b) đỏ đúng ở **probe**, không phải chỉ unit: nếu chỉ có test thuần `turnOwner`, bỏ guard ở drawer vẫn xanh vì unit không đi qua `currentScope`. Cần giữ ca tích hợp (hoặc một test tương đương) để khoá chỗ này.

## Các thay đổi khác

- `currentScope` collapse `team`/type không nhận về `global` tại một điểm mà bootstrap, `/clear`, send đều đọc — đúng hướng, và là chỗ chặn duy nhất có tác dụng cho `/clear` (vì `/clear` không đi qua `assertConversationScope`).
- `parsePersistedScope` / `parseScopeFromHash` là hàm thuần; test hành vi thật (JSON hỏng, mảng, `type:1`, escape `%` hỏng, `team`). Grep source còn 3 assert "đúng hàm, không cast" — chấp nhận được giờ đã có test hành vi đi kèm.
- `restoreBackup:134` dùng `threadScopeParts` (FINDING-2 đóng). `threadScopeParts` thêm `game` — kiểm `chatTabRepo.test` xanh.
- **Nit**: `restoreBackup` gọi `threadScopeParts(scopeKey)` **3 lần** cho cùng một giá trị:
  ```ts
  scopeType: scopeKey === 'global' ? 'global' : threadScopeParts(scopeKey).scopeType,
  ...(threadScopeParts(scopeKey).entityId ? { entityId: threadScopeParts(scopeKey).entityId } : {}),
  ```
  Một biến `const parts = threadScopeParts(scopeKey)` là đủ. Hàm thuần nên không phải bug — chỉ là đọc khó hơn cần thiết.

## Verdict vòng 2

**FINDING-1 đóng** (cả 3 nguồn ngoài + bootstrap + `/clear`, có mutation đỏ ở từng lớp). **FINDING-3 đóng** (test hành vi). **FINDING-2 đóng** (không còn cast; `game` được map). Còn **1 nit** cosmetic ở `restoreBackup`, không chặn. Chưa có gì chặn release trong phạm vi commit này.

## Bàn giao probe thành test trong repo (vòng 2, sau khi coordinator ghi nhận)

Probe tích hợp của vòng 2 **không** nằm trong repo (phiên reviewer chỉ đọc `src/`/`tests/`). Đã lưu nguyên văn tại:

```
.workspace/code-reviewer/probes/team-scope-admission.test.tsx
```

Nội dung: 3 ca (team không tạo tab; `/clear` team để nguyên; control global vẫn bị clear). Đầu file có hướng dẫn chạy và **mutation chính xác** nó bắt (`currentScope` bỏ guard). Khi worker chuyển vào `tests/ai/…`, giữ nguyên ca control — thiếu nó thì "team còn nguyên" cũng xanh trên một `/clear` chết.

Cho tới khi nó nằm trong `tests/`, câu đúng là: **"admission đúng nhưng chỉ được pin bằng probe ngoài repo"** — không phải "đã có test".

---

# Vòng 3 — đổi sang giữ `currentScope` + chặn đúng hành vi bền vững

Export `git archive HEAD` + 7 file WIP + `tests/ai/teamScopeAdmission.test.tsx` (bản coordinator copy). 3 suite (`turnOwner`, `teamScopeAdmission`, `turnOwnerGuard`): **20/20**. `tsc`/`eslint` coordinator đã chạy rc=0. Export đã xoá.

## Mutation (tự chạy, export sạch)

| Mutation | Kết quả |
|---|---|
| **M1** — bỏ guard ở effect bootstrap thứ nhất | **đỏ 2** (`creates no tab for team:t1`, `/clear … untouched`) |
| **M2** — bỏ guard `/clear` | **đỏ 1** (`/clear … untouched`) |
| Hướng cũ (thu `currentScope` về global) | đã bỏ — `turnOwnerGuard` đòi toast + giữ draft, đúng hơn |

## Trả lời câu hỏi: còn đường ghi nào khác của scope team?

Rà mọi call site ghi bền vững trong `AIChatDrawer` (grep `updateChatTab|createChatTab|setActiveTab|deleteChatTab|createOrGetThread|clearThreadMessages|clearAllChatHistory|getOrCreateActiveChatTab`). Chạy drawer ở scope team, đo DB sau 2s:

```
TABS= []                                   ← không tab, đúng
THREADS= [{"s":"team:t1","st":"team"}]      ← chỉ row có sẵn, không bị sửa
MSGS= 1                                     ← transcript team nguyên
composer: disabled=false, readOnly=false    ← send bị chặn bằng toast (turnOwnerGuard, không disable)
Không có nút "Thử lại" (không tab ⇒ không runtime), không có "+"/tab strip.
```

### Còn 2 đường, theo tôi là **chủ ý**, cần coordinator xác nhận đúng/sai:

**A. `handleClearAllHistory` ("Xóa toàn bộ lịch sử AI") — xoá **cả** `chatThreads` của team.**
`clearAllChatHistory` (`chatRepo.ts:244`) `clear()` 3 bảng `chatMessages`/`chatThreads`/`chatTabs`, **không lọc scope**. Probe runtime: modal "Xóa toàn bộ lịch sử AI?" vẫn mở được ở scope team (action trong toolbox host). Bấm xác nhận ⇒ thread `team:t1` biến mất; `clearThreadMessages` không phải đường duy nhất.

Hiện chưa phải hồi quy của commit này — nó có từ trước, và bản thân copy của modal nói "trên mọi phạm vi". Nhưng nếu chấp nhận "scope team bất khả xâm phạm", đây là lỗ: người dùng ở team scope bấm 1 nút xoá luôn transcript team. Nếu chấp nhận "nút này là nuclear, xoá tất cả", thì ghi rõ trong copy/backlog — hiện copy đã nói vậy. **Cần chốt chính sách, không phải bug rõ ràng.**

**B. `handleCloseTab` không guard** — hiện **không với tới** vì không có tab nào được tạo (bootstrap + add-tab đều chặn). Nếu sau này có đường render tab team (ví dụ mở lại scope khi tab cũ còn sót từ phiên trước bản sửa), `deleteChatTab` sẽ xoá `chatMessages` + `chatThreads` của thread team. Guard 1 dòng ở `handleCloseTab` (`if (!scopeAdmitted) return;`) là rẻ và khép chỗ này — tôi khuyến nghị thêm dù hiện chưa tới được.

**C. `handleRetry`** — cần `runtimeTabId` có runtime; không tab ⇒ `activeTabId='default'`, `registry.peek` không có ⇒ return sớm. Không tới được. Không cần guard.

### Không phải đường ghi
`writeTabModel`, `handleRenameTab`, `handleSelectTab` đều `updateChatTab`/`setActiveTab` trên tab id cụ thể; không tab ⇒ không có đích. `createOrGetThread` chỉ gọi trong `handleClearContext` (đã guard) và `ensureTurnTab` (đã guard qua bootstrap + send).

## Verdict

**Hướng giữ `currentScope` + guard hành vi bền vững là đúng, hơn hướng thu-về-global.** 2 mutation trọng tâm đỏ đúng chỗ. Test tích hợp đã nằm trong `tests/ai/teamScopeAdmission.test.tsx` (gồm ca control) ⇒ lần này **pin được trong repo**. Còn: chốt chính sách cho `handleClearAllHistory` (A) và cân nhắc guard 1 dòng ở `handleCloseTab` (B).

---

# Vòng 4 — nghiệm thu `d4da7173`

Export `git archive d4da7173` (chỉ src/tests + Tauri + symlink). 4 suite: `turnOwner` + `teamScopeAdmission` + `turnOwnerGuard` + `AIChatDrawerTabs` = **25/25**, khớp số coordinator. Export đã xoá, `df -k /` 18GB.

## Mutation

| Mutation | Kết quả |
|---|---|
| **M1** bỏ guard bootstrap | đỏ 2 (tạo tab team + `/clear` xoá transcript) |
| **M2** bỏ guard `/clear` | đỏ 1 |
| **M3** bỏ guard `doDelete` trong `handleCloseTab` | **XANH 8/8** ⇒ guard mới **không có test nào khoá** |

M3 không phải "không cần test vì không tới được": probe tự chạy chứng minh nó **tới được** khi còn tab team sót từ phiên trước:

```
seed: chatThreads{team:t1} + 1 message + chatTabs{leftover-tab, scopeKey team:t1}
render drawer activeScope team:t1
  TABS_RENDERED = ["Team leftover"]        ← tab sót vẫn render
  bấm "Đóng Team leftover"
  CÓ guard:    tabs=1 threads=1 msgs=1     ← không xoá gì
  KHÔNG guard:  tabs=1 threads=1 msgs=0     ← transcript team bị xoá
```
(`tabs=1` vì `deleteChatTab` tạo lại tab rỗng — nhưng message + thread là cái mất.)

⇒ Guard là đúng và có giá trị; chỉ thiếu test. Một ca nữa trong `teamScopeAdmission.test.tsx` seed leftover-tab rồi bấm đóng ⇒ đỏ khi bỏ guard. Không chặn release (guard có mặt), nhưng đừng nói "đã pin" cho đường close-tab.

## A — clear-all: chấp nhận "nuclear", copy đã đúng

Copy mới (`AIChatDrawer.tsx:2249`) nói: "…mọi phạm vi — toàn cục, tác vụ, dự án, và cả lịch sử hội thoại của Văn phòng AI (nhóm + trò chơi)". Kiểm với code: `clearAllChatHistory` clear `chatThreads` — cả `team:*` lẫn `game:*` đều nằm ở bảng đó ⇒ copy **đúng sự thật**, không hứa quá. Đồng ý hướng: nuclear là ngữ nghĩa rõ, "mọi thứ trừ team" mới là nửa vời.

## Verdict vòng 4

**Admission đóng ở mọi đường ghi tới được**, trừ việc test chưa khoá guard close-tab. 3 finding gốc (FINDING-1/2/3) đóng; 1 việc test LOW còn lại: seed leftover-tab cho ca close.

---

# Vòng 5 — `4b977f8d` (ca close-tab)

Export `git archive 4b977f8d`. 4 suite = **26/26**. Mutation chạy lại cả 3:

| Mutation | Kết quả |
|---|---|
| **M1** bỏ guard bootstrap | đỏ 2 |
| **M2** bỏ guard `/clear` | đỏ 1 |
| **M3** bỏ guard `doDelete` | **đỏ 1** — `closing a leftover team tab keeps the team messages (close-tab guard)` |

M3 trước đây xanh 8/8; giờ đỏ đúng ca mới. ⇒ **admission đóng ở mọi đường ghi tới được, gồm close-tab, mỗi đường có mutation đỏ và test trong `tests/`.**

## Chốt

- FINDING-1 (whitelist nhận `team`) — đóng; shape/admission tách, 5 chỗ áp, mutation đỏ.
- FINDING-2 (`restoreBackup` cast) — đóng; dùng `threadScopeParts`, `game` đã map.
- FINDING-3 (test grep văn bản) — đóng; hàm thuần + test hành vi.
- Nit `threadScopeParts` × 3 — coordinator đã làm (vòng 4 báo).
- Chính sách clear-all "nuclear" — chốt là chủ ý; copy khớp code.
- Việc test close-tab — đóng ở `4b977f8d`.

Không còn finding mở trong phạm vi commit `18ec2165` và các bản sửa sau nó.
