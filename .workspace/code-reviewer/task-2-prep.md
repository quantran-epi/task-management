# Task 2 — ghi chú chuẩn bị (baseline trên `e211f5c4`)

Chưa bắt đầu rà (Task 2 chưa có commit). Đây là baseline để so khi `turnAdapter.ts`/`turnPrompt.ts` land.

## 1. R2-B1 — prelude DB read phải nằm trong `prepare(slot)`

Baseline hiện tại (drawer `AIChatDrawer.tsx:1589-1955`): mọi `await` DB/config **đã** nằm trong `prepareTurn`, với `raiseIfCancelled()` giữa các chặng:
`userRowPromise` → `getNineRouterApiKey`/`getNineRouterConfig` → `compactThreadContext` → `getMessagesByThreadId` → `routeIntent` → `getGlobalConventions` → `getTask/getChangeRequest/getSystem/notes` → `debugTurnRef` → `return request`.

Rủi ro khi tách: `turnAdapter` dựng request ở thân hàm (ngoài slot) ⇒ Stop không huỷ được, và `activePending` không giữ reference ⇒ race Task 1 tái phát. Khi rà: **mọi `await` DB phải nằm giữa `prepareTurn` và `return`**, và phải có `raiseIfCancelled()` (hoặc `slot.isCancelled()`) ngay trước `return`.

Đếm hiện tại: 7 lần `raiseIfCancelled()` trong `prepareTurn`. Nếu adapter gom lại mà số checkpoint giảm ⇒ soi kỹ chặng bị mất.

## 2. R4-H1 — assert scope

- Drawer threads: `chatTabRepo.ts:51,122,194` sinh `${scopeKey}:chat:${id}`; scope gốc `buildScopeKey(type, id)` (`chatRepo.ts:42-47`) = `global` | `${type}:${entityId}`.
  ⇒ điều kiện đúng: `tab.scopeKey === input.scopeKey || tab.scopeKey.startsWith(input.scopeKey + ':chat:')`.
  **Cấm** `tab.scopeKey === input.scopeKey` tuyệt đối — sẽ loại mọi thread có hậu tố `:chat:`.
- Game: **hiện tại KHÔNG có key `game:<teamId>`**. Game dùng `conversationKeyOf({conversationId:'ai-office-game'})` → `conversation:ai-office-game` (`aiOfficeGameChat.ts:95-98`), thread `ai-office-game`, `scopeKey: 'ai-office-game'`. Nếu Task 2 DESIGN muốn `game:<teamId>` thì đó là **đổi mới**, phải có trong DESIGN và migration cho entry đang chạy — nhắc architect, đừng coi là hiện trạng.
- `conversationKeyOf` luôn thêm tiền tố `conversation:` (`conversationRuntimeRegistry.ts:16-23`) ⇒ so sánh key phải so **sau** cùng một hàm dựng, không so chuỗi thô từ hai nguồn.

## 3. Golden prompt — capture TRƯỚC refactor

Tổ hợp cần capture (raw string, byte-for-byte):
- Drawer: (a) task scope, (b) cr/system scope, (c) document scope, (d) standalone (không global conventions, `STANDALONE_ANALYSIS_PROMPT_SEGMENT` `AIChatDrawer.tsx:262`).
  Biến thể phụ đang ảnh hưởng nội dung: `globalConvText` chỉ đọc khi `!isStandaloneChat` (`:1666`), conventions segment (`buildConventionsSegment`), `ANALYSIS_PROMPT_SEGMENT` (`:251`), `referencedFilesBlock`, `graphitiSkillSegment`.
- Game: (e) `channel === 'broadcast'`, (f) channel thường + có leader/không leader (`aiOfficeGameChat.ts:211-221`).

Cách capture đề nghị: snapshot `systemMessages` (mảng `{role:'content'}`) chứ không chỉ nối chuỗi — refactor có thể đổi cách nối mà vẫn đúng.

## 4. Chưa có (để tránh rà nhầm)
`src/components/ai/runtime/turnAdapter.ts` và `turnPrompt.ts` **chưa tồn tại** trên `e211f5c4`. Baseline trên là code hiện tại của drawer/game — dùng để diff khi Task 2 land.

## 5. Đã thống nhất với coordinator (Rev 6, hướng A)

Lỗ hổng thứ tự DESIGN Rev 5: P1 đòi thread tồn tại + assert `game:<teamId>`, nhưng thread game chỉ tạo ở §5.2 (Task D). Coordinator giao architect chốt Rev 6 theo hướng A — **Task A chỉ drawer; game port sang adapter trong cùng commit Task D**.

Khi có Rev 6 + commit đầu, rà đúng 2 điểm:
- (a) Task A **không** chạm `AIOfficeGame.tsx` / `aiOfficeGameChat.ts` (diff phải rỗng cho 2 file này).
- (b) Mọi assert scope so **sau cùng một hàm dựng chuỗi** (`conversationKeyOf` / `buildScopeKey`), không so raw từ hai nguồn.

Giữ 2 chuẩn đã chốt: đếm `raiseIfCancelled()` (baseline 7) trước/sau; golden capture `systemMessages` dạng mảng `{role,content}`.

