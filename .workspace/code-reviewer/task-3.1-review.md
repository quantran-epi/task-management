# REVIEW — Task 3.1 + 3.5 (`a5424a6d`)

Rev rà: **`a5424a6d`** ("gate generatedFiles/grounding in saveRuntimeTeamMessage; make TOO_OLD copy honest"), gồm 8 commit chưa push `d8eef052` → `a5424a6d`.
Reviewer: code-reviewer — không sửa code.
Đo trên export path-scoped `git archive a5424a6d -- src tests public index.html package.json vite.config.ts tsconfig.json eslint.config.mjs` → `/tmp/rev-h` (17MB, symlink `node_modules` + `knowledge-server`). Mutation áp trên export, khôi phục bằng `diff -q`. Export đã `rm -rf`.
**Đĩa cuối review: 5.6Gi trống / 228Gi (98%)** — trên ngưỡng 5GB.

## Verdict

**0 BLOCKER / 0 HIGH / 0 MEDIUM / 3 LOW.**

Cả 10 điểm đều ĐẠT. 3 LOW đều là "test chưa gác hết", không phải lỗi hành vi, và 2 trong 3 đã được coordinator ghi backlog đúng.

## A. Task 3.1 (`d8eef052`) — DLP cho đường ghi team/office

### 1. Mutation cục bộ (dualWrite chat raw / log masked) → **ĐỎ ✔**
`dualWriteTeamMessage` chat row đổi `content` → `input.content`, giữ log masked ⇒ `dualWriteTeamMessage writes the SAME masked string to chat row and log row` **FAIL** (1 failed | 9 passed).
Chiều ngược lại (bỏ cả 2, chỉ còn choke point `buildTeamMessageRow`) cũng **FAIL** cùng case — worker nói đúng: choke point mask hộ, nên test có răng khi mutate cục bộ, và vẫn có răng khi bỏ hẳn vì assert `chat.content === log.content` + sweep cả 2 bảng.

### 2. `appendMessage` log-only → **ĐỎ ✔**
Bỏ `maskChatText` ở `buildTeamMessageRow` (`teamEventLog.ts:123`) ⇒ `appendMessage (log-only, no chat row) masks the routing row` **FAIL**. Đây đúng là đường dễ hở nhất (không có chat row để dựa vào).

### 3. Còn nhánh raw nào trong runtime seam → **KHÔNG ✔**
Đọc `teamRunCoordinator.ts:1833-1975`:
- `innerSaveMessage = overrides.saveMessage ?? base.saveMessage`; `base` = `createDefaultChatTurnDeps(db)` → `saveMessage` = `chatRepo.saveMessage` (**đã gate** `sanitizeChatRow`).
- Production: `EditorArea.tsx:759` dựng `TeamWorkspaceView` **không** truyền `createRuntimeDeps`; `TeamWorkspace.tsx:415` chỉ spread `clientDeps` + tự dựng `runLoop`, **không override `saveMessage`** ⇒ mọi đường rơi về `chatRepo.saveMessage`.
- Nhánh `isDispatchedReport` → `innerSaveMessage` (gated). Ba nhánh còn lại → `saveRuntimeTeamMessage` (nay `sanitizeChatRow` cả 3 field) hoặc `innerSaveMessage` + `appendProjectionInTransaction` (projection copy `row.content`, đã mask).
- `appendProjectionInTransaction` **không nhận `content`** từ caller — signature chỉ có `id/teamId/from/to/…`, `content: row.content` lấy từ row đã lưu. Không có đường tiêm text thô.
- `sendFromParticipant` (`:3469`) → `dualWriteTeamMessage` (gated). `insertReportMessage` (gated) — dùng ở `finalizeAttempt` khi runtime không ghi row.
Không còn nhánh raw.

### 4. Masking có phá routing → **KHÔNG ✔**
- `git grep -E "content\s*===|===\s*.*content"` trong `src/services/ai/office` + `src/db/repositories`: **0** so sánh dựa trên text.
- `git grep hashContent|sha256(.*content)`: **0**. Không có content hash/key.
- `triggerMessageId`/`replyToId`/`assignmentId`/`deliversMessageId`/`supersededByMessageId`: toàn id.
- `beforeToolRoundFor` (`:2478`) skip theo **Set id**, không theo text.
- `parseMentionTargets` (`:2974`) chạy trên `text` **trước khi** ghi (input người dùng / args tool), không đọc lại `row.content`.
- `AGENT_MENTION = /@\[([^\]]+)\]\(agent:([a-zA-Z0-9-]+)\)/` — mask không tạo/xoá ký tự `@[`/`](agent:` (mask thay span secret bằng `•` hoặc `[CATEGORY: REDACTED]`; chỉ token `[BEARER_TOKEN: REDACTED]` thêm ngoặc vuông nhưng không khớp `](agent:`).
- Nơi content được dùng lại: prompt/history (`:2282-2283`, `:2557`, `:2814`), render, `extractRepoHintsFromText` (hint, không phải key). Đúng như coordinator grep.

### 5. Structure test có cần siết → **KHÔNG siết; đã đúng mức** (LOW-1)
Đo thực tế 3 mutation:
| Mutation | structure test |
|---|---|
| File mới `db.chatMessages.add` raw + import `maskChatText` không dùng | **FAIL** `has exactly the reviewed set of write sites` ✔ |
| Thêm write thứ hai raw trong file đã gate (`teamMessages.add` ×2) | **FAIL** (đếm site đổi) ✔ |
| Raw tại **chính site cũ** (`{...row, content: input.content}`), số site không đổi | **3/3 pass** ✘ |

Đó đúng là giới hạn coordinator đã ghi backlog: rule chỉ kiểm FILE có nhắc `maskChatText`, không kiểm "mọi write đều mask". Siết bằng regex là fragile (đổi format code ⇒ đỏ oan). **Behaviour test `teamDlpGate.test.ts` bắt đúng ca cuối** (đo: 1 failed). Đồng ý giữ nguyên. LOW-1.

## B. Task 3.5 + copy (`a5424a6d`)

### 6. `sanitizeChatRow` cho 3 field — grounding vẫn parse sau mask → **ĐẠT** (clamp SAU mask, đã chứng minh độc lập)
- Code: `masked(text, max)` = `maskChatText(...)` → `out.length > max ? out.slice(0, max) : out`. Clamp **sau** mask.
- Mutation đảo thứ tự (slice trước, mask sau) ⇒ `never grows a field past its schema max (D-B2)` **FAIL** ✔.
- Probe order-sensitive trên **đường team thật**: `documentTitle` 400 ký tự có đuôi `postgres://u:p@h` (mask làm **dài** 400→404):
  - order đúng ⇒ `{len:400, parses:true}`;
  - order sai ⇒ `{len:404, parses:false}`.
  Tức assert `safeParse(...).success` **có** khả năng đỏ, không phải tautology.
- Probe đuôi PAN ở đúng max: `{inLen:400, outLen:400, parses:true, hasPan:false}`.

### 7. `sanitizeChatRow` gọi với object 3 field — không rơi field nào → **ĐẠT** (LOW-2)
`sanitizeChatRow` spread `{ ...row, content }`, giữ mọi key khác; chỉ ghi đè `content`, `generatedFiles`, `grounding`. Gọi với đúng 3 field ⇒ output cũng đúng 3 field ⇒ `sanitized.generatedFiles`/`sanitized.grounding` được spread vào `row`; các field khác (`attachments`, `tokenUsage`, `agentId`…) lấy từ `input` như cũ. Không mất.
Mutation "spread rơi field" (`{ content: ... }` thay `{ ...row, content }`) ⇒ `chatDlp.test.ts` **2 case FAIL** ✔. Mutation `generatedFiles` map rơi `...file` ⇒ **3 case FAIL** ✔ (có cả case team).
**LOW-2**: nếu `sanitizeChatRow` trả về object chỉ 3 field thì `teamDlpGate` **10/10 vẫn xanh** — tức test team không tự gác ca này; răng nằm ở `chatDlp.test.ts`. Chấp nhận được (hàm dùng chung, đã có test riêng).

### 8. `SCHEMA_TOO_OLD` một nguồn → **ĐẠT**
- `MIN_SUPPORTED_BACKUP_SCHEMA_VERSION = 13` và `tooOldBackupMessage()` chỉ khai báo ở `backupSchemas.ts`; `validateBackup.ts:170` và `ImportPreviewModal.tsx:316` đều gọi hàm đó.
- `grep "quá cũ|thấp hơn v1|không còn được hỗ trợ"` trên `src`: chỉ 3 hit — message tiêu đề Alert (`ImportPreviewModal.tsx:315` "Bản sao lưu quá cũ"), `tooOldBackupMessage`, và `LEGACY_BACKUP_MESSAGE` (dùng cho `assertNoLegacyTables`). Không có bản copy thứ hai.
- Mutation `tooOldBackupMessage` trả `LEGACY_BACKUP_MESSAGE` ⇒ **5 case FAIL** ✔ (modal + validateBackup ×2 + schemaVersionCompat + v2Compatibility).
- Mutation `MIN=10` ⇒ **5 case FAIL** ✔.
- Mutation bỏ nhánh "non-number → `cũ`" (`v${String(version)}`) ⇒ không case nào đỏ trực tiếp (chỉ một fail **pre-existing** `officeBackup`), tức nhánh này chưa có test riêng. Đo được: `tooOldBackupMessage(undefined)` = `…sơ đồ cũ…` đúng thiết kế; nhưng nếu ai phá thành `vundefined` thì suite hiện tại không bắt. LOW-3.

### 9. 3 test cũ vừa sửa — còn khoá đúng hành vi? → **CÓ, khoá CHẶT HƠN**
Không phải "đổi cho xanh":
- `validateBackup.test.ts:264` đổi `toContain(LEGACY_MESSAGE)` → `toContain('v12')` + `toContain('thấp hơn v13')` + `not.toContain('projects')`: ba assert khác nhau, gồm một assert âm mới.
- `:328` (v10) tương tự, thêm đúng `find(e => e.field === 'schemaVersion')` thay vì `some(...)` (chính xác hơn).
- `v2Compatibility.test.ts:55` thêm `versionError?.code === 'SCHEMA_TOO_OLD'` (trước không assert code).
- `schemaVersionCompat.test.ts:42` thêm `not.toBe(LEGACY_BACKUP_MESSAGE)` (đẳng thức đầy đủ, mạnh hơn `toContain`).
Đo: mutation trả legacy copy ⇒ cả 3 file đỏ (5 case). Mutation `MIN=10` ⇒ đỏ. Không có assert nào bị nới.

### 10. `LEGACY_BACKUP_MESSAGE` chỉ còn `assertNoLegacyTables` → **ĐẠT**
`validateBackup.ts:122` dùng làm fallback khi `assertNoLegacyTables` ném non-Error (giữ nguyên ngữ nghĩa: đó vẫn là nhánh legacy tables). `backupSchemas.ts:985` là nơi ném. `schemaVersionCompat.test.ts:59` vẫn assert `assertNoLegacyTables` ném đúng chuỗi; `validateBackup.test.ts:318,327` + `v2Compatibility.test.ts` (3 chỗ) vẫn assert nhánh `projects`/`milestones` trả chuỗi legacy — đo được: mutation trả legacy cho TOO_OLD **không** làm các case legacy-tables xanh giả (chúng vẫn đỏ/xanh đúng chiều). Không mất nghĩa.

## LOW

- **LOW-1** (đã backlog): structure test không bắt "raw tại chính site cũ". Đo: `teamMessages.add({...row, content: input.content})` ⇒ structure 3/3 xanh, nhưng `teamDlpGate` đỏ ⇒ behaviour test là lớp bắt đúng. Không siết regex.
- **LOW-2**: `teamDlpGate` không tự bắt "spread rơi field" của `sanitizeChatRow` (10/10 xanh); răng ở `chatDlp.test.ts` (2 case đỏ). Chấp nhận vì hàm dùng chung.
- **LOW-3** (mới): nhánh `tooOldBackupMessage(non-number)` → `'cũ'` chưa có test; phá thành `vundefined` không làm đỏ suite nào. Đóng rẻ: 1 assert `tooOldBackupMessage(undefined)` không chứa `undefined`.

## Ngoài phạm vi — pre-existing, KHÔNG phải regression của wave
`tests/services/backup/officeBackup.test.ts:308` `expect(CURRENT_SCHEMA_VERSION).toBe(14)` đỏ (`expected 16 to be 14`). Đã đối chiếu: tại `e211f5c4` (pre-wave) file này pin 14 trong khi `BACKUP_SCHEMA_VERSION = 15` ⇒ **đã sai từ trước wave**. Coordinator đã ghi backlog đúng. Không chặn.

## Số đo

| Bộ | Kết quả |
|---|---|
| `teamDlpGate` + `chatDlp.structure` + `chatDlp` + `validateBackup` + `schemaVersionCompat` + `v2Compatibility` + `backupSchemas` + `ImportPreviewModal` | **119/119** (8 file) |
| 6 suite team regression (`teamEventLog`/`dualWrite`/`reportReply`/`teamLogReplay`/`disposeMidRunDelete`/`teamRunCoordinator`) | **236/236** ×1, sau đó 6/6 run sạch; 1 lần đỏ `disposeMidRunDelete > drains every turn…` ở lần chạy gộp đầu — chạy riêng 3/3 sạch, chạy lại gộp 5 lần sạch ⇒ **flake tải**, không tái hiện được (không phải regression) |
| Mutation (10 ca ở trên) | đỏ/xanh đúng chiều, trừ LOW-1 và LOW-3 |
| E2E probe qua đường team thật (`saveRuntimeTeamMessage`) | grounding parse true, `documentTitle` 400→400, PAN bị mask |
