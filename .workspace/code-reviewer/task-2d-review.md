# REVIEW — Task 2 Task D

Commit: **`22352dd8`** (45 file, +2386/−362). Reviewer: code-reviewer — không sửa code.
Đã kiểm lại trên **HEAD `be7608e8`** (D + E + `a9395804` FIX-1): BLOCKER **còn nguyên** — `a9395804` chỉ vá dấu cách sau PAN, không đụng `maskDeep`. Chi tiết ở cuối file.
Đo trên export path-scoped `git archive 22352dd8 -- src tests public index.html package.json vite.config.ts tsconfig.json eslint.config.mjs` → `/tmp/rev-d` (**16MB**, symlink `node_modules`, không shim). Mutation áp trên export rồi `diff -q` xác nhận khôi phục về đúng commit. Export đã `rm -rf` sau khi xong.
**Đĩa cuối review: 5.7Gi trống / 228Gi (98%)** — trên ngưỡng 5GB.

## Verdict

**1 BLOCKER / 1 HIGH / 2 MEDIUM / 1 LOW.**

Hai finding đầu là **cùng một nguyên nhân**: `maskDeep` chạy regex DLP lên **mọi string leaf** của `grounding`, kể cả định danh máy đọc (`snapshotId`, `documentId`, `publishedContentHash`).

## BLOCKER — D-B1: DLP tự phá grounding, backup của chính app không restore được

`chatDlp.ts:54-67` (`maskDeep`) → `sanitizeGrounding` → gọi từ `chatRepo.ts:186` (`updateChatMessageGrounding`, path drawer dùng thật ở `AIChatDrawer.tsx:1919`).

`PAN_CANDIDATE_REGEX` = `/(?:^|[^\d])((?:\d[ -]?){13,19})(?=[^\d]|$)/g` khớp **bất kỳ chuỗi 13–19 chữ số liên tiếp trong UUID**. `maskPan` chèn `•` vào giữa ⇒ chuỗi không còn là UUID.

Bằng chứng đo trên **commit** (probe + end-to-end qua DB thật):

```
saveMessage → updateChatMessageGrounding({ snapshotId: '00000000-0000-4000-8000-000000000000' })
  stored row:  snapshotId = '00000000-0000-4000-8000-000••••••000'
  ChatMessageGroundingSchema.safeParse(stored)      → false  ("citations.0.snapshotId: Invalid input")
  validateBackupPayload(export của chính db đó)     → false
     errors: chatMessages.grounding.citations.0.snapshotId: Invalid input
```

Tức: user lưu một grounded answer → DLP mask `snapshotId` → **backup export từ chính máy đó bị `validateBackup` reject** ⇒ user mất khả năng restore chính dữ liệu của mình. Đúng thứ DESIGN §5.1 tự cảnh báo ("làm app export ra payload mà validator của nó reject").

Tần suất thực (20 000 UUID v4 ngẫu nhiên, đo bằng đúng regex production): **0.24%** UUID bị mask và **100%** trong số đó vỡ schema. Ngoài ra `publishedContentHash` 64-hex: **0.46%** bị mask → vỡ `HashSchema`.

Đường vào thật còn tồn tại (không phải dead): nút "Tạo câu trả lời từ bằng chứng" → `handleEvidenceOnlySynthesize` (`AIChatDrawer.tsx:1899-1919`) → `updateChatMessageGrounding`. Row backup cũ restore về vẫn render và vẫn sửa được qua đường này.

**Fix (2 dòng, không hạ gate):** `maskDeep` phải bỏ qua **định danh đã khai báo**, không mask theo heuristic chuỗi. Cách gọn nhất: trong `sanitizeGrounding` chỉ mask các field free-text đã khai báo (`answer.conclusion`, `answer.claims[].text`, `hypotheses[].text/justification`, `unsupportedParts[]`, `coverageWarnings[]`, `citations[].documentTitle/sectionAnchor/citedExcerpt/relevanceReason`, `conflicts[].*` text) — bỏ hẳn `citationId/documentId/snapshotId/publishedContentHash/pathId/urn/edgeFactKeys/setIds`. Hoặc rẻ hơn: `maskDeep(value, fieldType, skipKeys)` với `skipKeys = new Set(['id','citationId','documentId','snapshotId','publishedContentHash','pathId','urn','edgeFactKeys','setIds','snapshotId'])` + test khoá: `sanitizeGrounding(valid).safeParse === true`.

Test phải khoá đúng điều này: hiện `chatDlp.test.ts` không có case "grounding hợp lệ ⇒ vẫn hợp lệ sau mask".

## HIGH — D-H1: `documentId` bị mask ⇒ citation không mở được tài liệu

Cùng cơ chế, khác hệ quả (không cần backup): `documentId` là **khoá điều hướng** — `AIChatDrawer.tsx:2494` `docId={activePreviewCitation?.documentId}` → `QuickPreviewDrawer`. Mask ⇒ tra sai document, preview trống. Đo trên commit: `documentId: '11111111-1111-4111-8111-111111111111'` → lưu xuống `'111111••••••4111-8111-111111111111'`.

Sửa cùng D-B1 (skip key set) là hết cả hai.

## MEDIUM-1 — D-M1: `chatDlp.structure.test.ts` mù với `.modify(` — cửa ghi thứ hai lọt lưới

`MUTATOR` (`chatDlp.structure.test.ts:47`) = `add|put|bulkAdd|bulkPut|update|delete|bulkDelete|clear` — **thiếu `modify`**, và window 160 ký tự + `split(';')` cũng bỏ sót `toCollection().modify(...)`. Đo trên commit (viết file mới rồi chạy chính test đó):

| File mới thêm | structure test |
|---|---|
| `db.chatMessages.add({ content: text })` | **FAIL đúng** ✔ |
| `db.chatMessages.where(...).modify({ content: 'x' })` | **3/3 pass** ✘ |
| `db.table('chatMessages').where(...).modify({...})` | **3/3 pass** ✘ |
| `db.chatMessages.toCollection().modify({...})` | **3/3 pass** ✘ |

Hôm nay chưa có production `.modify` nào trên `chatMessages` (đã grep), nên chưa phải lỗ hổng sống — nhưng đây **chính là** cửa mà test tuyên bố đóng ("Adding one MUST come with either the DLP gate or a `// ponytail:` note"). Thêm `modify` vào `MUTATOR` + leaf-depth vẫn giữ 2 form; test vẫn xanh trên commit.

## MEDIUM-2 — D-M2: `maskChatText` mask cả chuỗi **không phải free-text** (agentName, alt)

`sanitizeChatRow` (`chatDlp.ts:96`) mask `agentName`; `:103-113` mask `generatedFiles[].images[].alt`. Cả hai **không phải** nội dung user gõ; `agentName` là tên hiển thị của employee (không round-trip qua máy đọc), alt là mô tả ảnh do model sinh.

Tần suất: tên employee không có 13–19 chữ số liên tiếp ⇒ thực tế **không** bị mask. Đây là **cận biên latent**, không phải lỗi sống. LOW-level thực chất; ghi MEDIUM-2 vì nó nằm cùng hàm với D-B1 và fix chung một lần (chỉ mask `content` + `generatedFiles[].content`).

## LOW — D-L1: P3 compaction của game khác drawer (không `catch {}` đối xứng)

`prepareGame` (`turnAdapter.ts:424-436`) log lỗi compaction; `prepareDrawer` (`turnAdapter.ts:228-242`) vẫn `catch {}` im lặng. Không phải bug, nhưng khi ai soi "vì sao nén hỏng không thấy log" thì hành vi khác nhau giữa hai shell. Cân nhắc đồng bộ (hoặc ghi lý do).

## Đã kiểm — ĐẠT

1. **DLP gate có răng** (mutation): tắt `sanitizeChatRow` trong `saveMessage` ⇒ `masks secrets on the way in…` **FAIL**. `ThreadMissingError` guard: xoá `throw` ⇒ **3 case fail** (missing thread, names id, keeps thread row). Trùng khớp `chatRepoThreadGuard.test.ts`.
2. **`ThreadMissingError` không đỏ theory abort nào**: engine `catch(err)` ở `chatTurnRuntime.ts:716` phân loại lỗi thành `phase:'error'` (không phải abort); `isAbortError` chỉ bắt `name==='AbortError'`, `ThreadMissingError.name` khác ⇒ không bị nhầm thành Stop. `drainPersistence` (`:757`) `.catch(()=>{})` nuốt đúng. Game Clear chủ động `registry.abort` + `drainPersistence` **trước** `clearGameChatThread` (`AIOfficeGame.tsx:1086-1097`) ⇒ race được xử lý tường minh, comment đúng.
3. **Cycle**: `/tmp/cycles2.py` trên cây commit ⇒ **đúng 6 cycle pre-existing**, không chuỗi nào chứa `turnAdapter`/`gamePrompt`/`aiOfficeGameChat`/`gameRoster`/`gameCapability`. `gamePrompt` import leaf modules (`gameRoster`/`gameCapability`), không import `aiOfficeGameChat` — đúng.
4. **Game shell**: thread-first (`AIOfficeGame.tsx:1129-1136` create trước submit), `AbortController` per-submit (`:365-371`), key theo thread (`gameChatKey(thread.id)`), restore theo phase (`:1061-1066` re-read DB, không optimistic copy), team-switch reset `null` + `setChatHistory({})` (`:1071-1085`), Clear disabled khi `phase !== 'idle' || queuedCount > 0` (`:2761`).
5. **Adapter `prepareGame`**: P1 guard `thread.scopeType === 'game' && thread.scopeKey === 'game:' + teamId` (`:393-400`) — so tuyệt đối đúng cho game; `agentId` chỉ khi `channel !== 'broadcast' && recipients.length === 1` (`:514-520`); không truyền `intent` (comment `:477`); `GameHostContext` không có `clock` (comment `:99`); compaction engine-owned (`:424`); history từ DB (`:440`).
6. **`buildToolPayload` có răng** (mutation): game dùng `getToolsForTurnWithRemote` (bỏ `buildToolPayload`) ⇒ **5 test fail** (roster advertised/empty/lede/tool set); revert collision-to-dedupe ⇒ `refuses…collides` **FAIL**.
7. **Backup v16**: `BACKUP_SCHEMA_VERSION = 16`, `scopeType` enum có literal `'game'` (`backupSchemas.ts:185`). Codes `SCHEMA_TOO_NEW`/`SCHEMA_TOO_OLD` đúng; `ImportPreviewModal` ẩn bảng lỗi khi version-only (`:204-207,296`), Alert cho TOO_OLD (`:288`). Validator đối xứng team: mỗi `chatThreads` scope `'game'` phải có `entityId ∈ aiTeamIds` và `scopeKey === 'game:<entityId>'` (`validateBackup.ts:860-868`).
8. **`chatDlp.structure.test.ts` chặn `.add` thật**: file mới thêm `db.chatMessages.add(...)` ⇒ 2/3 case fail đúng.

## Số đo

| Bộ | Kết quả |
|---|---|
| `chatDlp` 9 + `chatRepoThreadGuard` 4 + `gameChatPersistence` 6 + `chatDlp.structure` 3 | 22/22 (baseline) |
| Mutation DLP gate / thread guard / buildToolPayload / collision | FAIL đúng như trên |
| Probe e2e (saveMessage→DLP→validateBackupPayload) | **BLOCKER xác nhận**: `valid: false`, `chatMessages.grounding.citations.0.snapshotId: Invalid input` |

## Kiểm lại trên HEAD `be7608e8` (sau FIX-1 `a9395804`)

`a9395804` sửa **đúng một** lỗi thật khác: capture `[ -]?` của PAN ăn luôn dấu cách phía sau (`"411111••••••1111và"`). 3 case mới khoá đúng, giữ nguyên.

**Không liên quan D-B1**: `chatDlp.ts` byte-identical với `22352dd8`; `maskDeep` vẫn mask mọi string leaf. Lặp lại probe e2e trên đúng cây HEAD:

```
updateChatMessageGrounding({ snapshotId: '00000000-0000-4000-8000-000000000000' })
  stored: snapshotId = '00000000-0000-4000-8000-000••••••000'
  validateBackupPayload(...) → valid: false
    chatMessages.grounding.citations.0.snapshotId: Invalid input
```

Ghi chú nguyên nhân kép: UUID đó bị bắt không phải bởi PAN nữa mà bởi **`CCCD_STANDALONE_REGEX`** (`/\b(0[0-9]{2}[0-3][0-9]{2}[0-9]{6})\b/` — khớp `000000000000`), và `documentId` dạng `11111111-...` bị bắt bởi PAN. Hai regex, cùng một hậu quả ⇒ fix phải ở tầng `maskDeep` skip-key, **không** phải vá thêm regex.

`chatDlp.test.ts:112` có case "masks grounding leaves and keeps the structure" nhưng fixture chỉ có free-text — **không** có `snapshotId`/`documentId`/`publishedContentHash` ⇒ đúng khoảng trống đã cho BLOCKER lọt qua. Case cần thêm: `sanitizeGrounding(grounding hợp lệ).safeParse === true`.
