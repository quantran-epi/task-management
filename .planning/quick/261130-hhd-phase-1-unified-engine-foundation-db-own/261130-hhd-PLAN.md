---
phase: quick
plan: 261130-hhd
type: execute
wave: 1
depends_on: []
files_modified:
  - src/services/ai/office/teamRunCoordinator.ts
  - src/db/repositories/teamTranscriptRepo.ts
  - src/services/ai/office/teamEventLog.ts
  - src/components/ai/runtime/chatTurnRuntime.ts
  - src/validation/backupSchemas.ts
  - src/services/backup/validateBackup.ts
  - src/services/backup/restoreBackup.ts
  - tests/services/ai/office/teamRunCoordinator.test.ts
  - tests/services/ai/office/dualWriteTeamMessages.test.ts
  - tests/services/ai/office/teamEventLog.test.ts
  - tests/services/backup/restoreBackup.test.ts
  - tests/services/backup/validateBackup.test.ts
autonomous: true
requirements:
  - PHASE1-DB-OWNER
  - PHASE1-POSTCONDITION
  - PHASE1-REPLY
  - PHASE1-BACKUP
  - PHASE1-BASELINE-RECONCILE
user_setup: []
must_haves:
  truths:
    - "Mọi ghi chatMessages/teamMessages/cursor/notify/ledger dùng đúng MỘT TaskPlannerDatabase owner; caller truyền instance khác bị chặn bằng DB_OWNER_MISMATCH trước khi ghi."
    - "Post-condition: mọi chat row terminal đều có teamMessages row cùng id/createdAt trong cùng transaction, kể cả patch report hiện có; race settled xoá cả hai row; seq tăng theo head của team."
    - "replyToId được normalize ('' -> undefined) và validate trước chatMessages.add; mọi refusal code giữ nguyên; phase 1 chỉ pin recovery bằng test, không đổi UI."
    - "Backup giữ replyToId, validate cross-reference id/reply trước clear, restore rebuild participants, normalize seq, clamp cursor; round-trip test xanh."
    - "6 fail baseline tại tests/services/ai/office/teamRunCoordinator.test.ts được điều tra tới root cause; contract đúng được áp dụng, không sửa assertion để che behaviour; ambiguity được báo coordinator trước khi đổi test."
    - "Targeted Vitest, tsc, scoped ESLint sạch; commit riêng từng task theo GSD; KHÔNG npm test, KHÔNG push, KHÔNG Telegram/outbox, KHÔNG đụng right panel hay UI contract phase 2."
  artifacts:
    - path: src/db/repositories/teamTranscriptRepo.ts
      provides: "DB owner guard, reply normalization/validation, atomic dual-write, projection repair helper"
      contains: "DB_OWNER_MISMATCH"
    - path: src/services/ai/office/teamRunCoordinator.ts
      provides: "One-owner call sites, report patch projection, settled-race dual delete"
      contains: "appendProjectionInTransaction"
    - path: src/services/backup/restoreBackup.ts
      provides: "Participant rebuild, seq normalization, cursor clamp inside replace transaction"
      contains: "teamParticipants"
    - path: tests/services/ai/office/dualWriteTeamMessages.test.ts
      provides: "Owner mismatch, reply validation, report projection regression"
      contains: "DB_OWNER_MISMATCH"
---

<objective>
Unblock nền tảng A+ v2, PHASE 1 ONLY, trên base commit `a2d3bca9`. Bốn trụ: (1) một DB owner cho mọi ghi liên quan transcript/log/cursor/notify/ledger, (2) post-condition chat row ⇒ log row trong cùng transaction cho MỌI terminal write, (3) `replyToId` validate/normalize trước ghi nhưng không đổi UI, (4) backup round-trip giữ reply/participants/seq/cursor. Đồng thời điều tra 6 fail baseline của `tests/services/ai/office/teamRunCoordinator.test.ts` TRƯỚC khi quyết fix. Không implement UI contract idle|working|tool|need_input, steer/queue, receipts hay status strip — đó là phase 2. Không đụng `src/components/ai/AIOfficeGame.tsx`, `src/components/ai/aiOfficeGame.css`, test right panel, Telegram/outbox.
</objective>

<execution_context>
@$HOME/.claude/gsd-core/workflows/execute-plan.md
@$HOME/.claude/gsd-core/templates/summary.md
</execution_context>

<context>
@.planning/STATE.md
@CLAUDE.md
@.planning/quick/261130-hhd-phase-1-unified-engine-foundation-db-own/
@.planning/quick/261130-frt-implement-a-v2-acceptance-replytoid-and-/261130-frt-PLAN.md
@tests/services/ai/office/teamRunCoordinator.test.ts
@src/services/ai/office/teamRunCoordinator.ts
@src/db/repositories/teamTranscriptRepo.ts
@src/services/ai/office/teamEventLog.ts
@src/components/ai/runtime/chatTurnRuntime.ts
@src/validation/backupSchemas.ts
@src/services/backup/validateBackup.ts
@src/services/backup/restoreBackup.ts
</context>

<threat_model>
ASVS level 1, high block.

- Backup import là trust boundary: payload có thể chứa duplicate id, seq trùng/âm, cursor vượt head, replyToId trỏ sang thread/team khác. Cross-check id sets và reply refs phải xảy ra trước mọi `clear()`/`bulkAdd`; snapshot rollback còn nguyên khi reject; lỗi tiếng Việt nêu rõ bảng/record.
- DB owner mismatch: `inputDb ?? db`, runtime `deps.db` hoặc test harness truyền instance khác có thể ghi chat row vào DB này, log row vào DB kia — transcript mất addressing/receipt. Mọi helper phải so sánh identity của instance, throw loud `DB_OWNER_MISMATCH`, không fallback âm thầm; khi có nhiều instance thì thread mapping lưu kèm `db.name`.
- Reply target: `replyToId` là address do client/model đưa vào. Chuẩn hoá `''`/whitespace thành `undefined` trước `chatMessages.add`; validate tồn tại, cùng thread, cùng team, không self-reply. Refusal `REPLY_TO_NOT_FOUND`, `REPLY_TO_OTHER_THREAD`, cross-team, self-reply giữ fail-fast — không silent-drop và không ghi row rồi mới reject.
- Không lưu secret: không đưa connection string, passphrase, GitHub token, plaintext reply payload hay db credential vào backup, log, error message hay test fixture. Error chỉ nêu id/code, không nội dung secret.
- Post-condition/transaction: một projection fail phải rollback cả chat row; report bị settled race phải xoá cả hai row. Không để log mồ côi hoặc bubble không có log.
</threat_model>

<baseline_observation>
Chạy `npx vitest run tests/services/ai/office/teamRunCoordinator.test.ts --reporter=dot` tại base commit `a2d3bca9`: 6 failed / 205 passed / 211 total. Reproduction mới nhất (2026-11-30):

1. `:628` "composes the employee payload with no mutation tool" — `expect(names.some(isMutationTool)).toBe(false)` nhận `true`. Blame: assertion từ 2026-11-08, trong khi `employeeTools` chuyển sang `...AI_DATABASE_TOOLS` đầy đủ ở `8a13e2c2`/`61feaef1` (plan `261129-t6s` chốt "employeeTools advertised full tools giống lead", `mutationPolicy:'approve'`). Contract conflict giữa test cũ và quyết định T6S mới.
2. `:1877` "advertises mutation tools to the lead but never to an employee (CR-04)" — cùng nguyên nhân payload employee đầy đủ. Blame assertion 2026-11-09.
3. `:1907` "Oracle read pair only when enabled" — flag team bật nhưng config chưa set mà vẫn thấy `oracle_query`. Test ghi legacy `saveOracleToolConfig` (`oracle_ai_tool_config`); `getOracleConnectionProfiles` migrate legacy row thành profile active ngay lần đọc đầu, nên `gatedAddenda` thấy config ready. Cần xác định fixture đúng (named profiles API) hay gate phải đọc legacy theo contract cũ.
4. `:2138` "uses the seam lead and model" — `createLead` thứ hai bị chặn bởi `MAX_LEADS = 1` (`src/db/repositories/aiOfficeRepo.ts:189`). Test cần seam lead object không vi phạm cap, hoặc coordinator cần chấp nhận lead override; không nới cap sản phẩm.
5. `:7591` "advertises write_doc ... no mutation tool" — `write_doc` có mặt đúng, nhưng `payloadHasMutationTool` true do full DB payload (cùng conflict T6S).
6. `:7631` "refuses create_note at runtime under a read-only turn" — timeout 15s tại `coordinator.send`; cần trace xem policy `'approve'` ở `teamRunCoordinator.ts:2543` có phải là nguồn hay script/model seam bị thiếu làm turn không settle. Không tăng timeout để che lỗi.

Task 1 phải xác nhận root cause từng cái bằng blame/test chạy đơn lẻ trước khi sửa. Với (1)(2)(5): nếu T6S full-payload là contract được chốt, chỉ được đổi fixture/assertion theo hướng pins policy runtime (`read-only` refusal, approval path) sau khi báo coordinator; TUYỆT ĐỐI không đổi assertion thành `toBe(true)` hay xoá assertion để làm test xanh. Nếu ambiguity không resolve được, dừng và hỏi coordinator.
</baseline_observation>

<tasks>

<task type="auto">
  <name>Task 1 — Reconcile 6 failing baseline tests theo contract đúng</name>
  <files>tests/services/ai/office/teamRunCoordinator.test.ts, src/services/ai/office/teamRunCoordinator.ts</files>
  <behavior>
    - Chạy từng test fail đơn lẻ bằng `npx vitest run tests/services/ai/office/teamRunCoordinator.test.ts -t '...'`, đối chiếu blame và plan `261129-t6s` trước khi đụng code.
    - `:1907` phải chứng minh được gate nhạy đúng giữa "flag bật + chưa có connection" và "flag bật + có connection named profile"; fixture legacy cần được thay bằng API profile có chủ đích nếu đó là nguồn gốc sai, không nới gate đểadvertise tool khi chưa cấu hình.
    - `:2138` phải giữ cap `MAX_LEADS = 1` của sản phẩm; lead seam là test object/coordinator option, không tạo lead thứ hai trong DB.
    - `:628`, `:1877`, `:7591`, `:7631` phải pins cùng một policy: payload employee và runtime refusal phải khớp nhau. Không đổi kỳ vọng thành "employee có mutation tool" nếu runtime vẫn read-only, và không đổi runtime thành approve nếu payload/test chốt read-only.
    - Nếu kết luận là test fixture sai (không phải behaviour), sửa fixture tối thiểu và thêm comment giải thích contract; nếu là source drift, sửa source. Mọi thay đổi test phải tăng hoặc giữ nguyên sức mạnh assertion.
  </behavior>
  <action>
    Điều tra 6 fail theo thứ tự đã liệt kê trong `<baseline_observation>`; ghi root cause + quyết định fix ngay trong summary. Áp dụng fix tối thiểu: ưu tiên source khi runtime/payload lệch contract đã chốt; chỉ sửa test khi chứng minh fixture dùng sai API hoặc tạo row vi phạm business cap. Với `:7631`, trace `coordinator.send` tới `runLoop`/`waitForReady` để tìm chính xác chỗ không settle; đừng dùng retry/tăng timeout. KHÔNG đụng helper `isMutationTool`, `payloadHasMutationTool`, `getToolsForTurn` trừ khi trace chứng minh lỗi nằm ở đó và có test bảo vệ. KHÔNG đổi UI, KHÔNG đụng right panel. Commit riêng task này theo GSD quick; message nêu rõ 6 fail baseline và contract đã chọn. Nếu bất kỳ conflict nào còn mơ hồ, dừng task và báo coordinator kèm evidence thay vì đoán.
  </action>
  <verify>
    <automated>npx vitest run tests/services/ai/office/teamRunCoordinator.test.ts --bail=1 && npx tsc --noEmit && npx eslint src/services/ai/office/teamRunCoordinator.ts tests/services/ai/office/teamRunCoordinator.test.ts</automated>
  </verify>
  <done>211/211 test trong file xanh mà không làm yếu assertion; root cause 6 fail được ghi rõ; commit riêng không push.</done>
</task>

<task type="auto">
  <name>Task 2 — DB owner duy nhất + reply normalization + post-condition chat ⇒ log</name>
  <files>src/db/repositories/teamTranscriptRepo.ts, src/services/ai/office/teamEventLog.ts, src/services/ai/office/teamRunCoordinator.ts, src/components/ai/runtime/chatTurnRuntime.ts, tests/services/ai/office/dualWriteTeamMessages.test.ts, tests/services/ai/office/teamEventLog.test.ts</files>
  <behavior>
    - Mọi helper ghi (`dualWriteTeamMessage`, `appendProjectionInTransaction`, `saveRuntimeTeamMessage`, `saveTeamMessage`, runtime `saveMessage` hook) nhận một owner DB; so sánh `===` với owner của coordinator/thread, throw `DB_OWNER_MISMATCH` trước bất kỳ `add`/`update`/`delete`/notify. Thay `inputDb ?? db` tại `src/services/ai/office/teamRunCoordinator.ts:1846,1855` bằng owner đã resolve; runtime `deps.db` tại `src/components/ai/runtime/chatTurnRuntime.ts:387-390,653-667` phải là cùng instance.
    - Thread mapping (nếu tồn tại nhiều instance như `defaultDb` và `chatWindowDb`) lưu kèm `db.name` theo threadId; lookup mapping trước khi ghi; thread chưa map thì bind lần đầu một cách rõ ràng, không âm thầm đổi owner.
    - `replyToId`: normalize `''`/whitespace thành `undefined` ở mọi entry point (`saveTeamMessage`, `saveRuntimeTeamMessage`, `dualWriteTeamMessage`, coordinator `saveMessage` hook) TRƯỚC `chatMessages.add`. Validate chéo với `chatMessages.threadId` và `teamMessages.teamId`; giữ fail-fast `REPLY_TO_NOT_FOUND`, `REPLY_TO_OTHER_THREAD`, cross-team, self-reply. Không đụng UI/queue; test pin recovery "clear quote rồi retry cùng client UUID" như contract phase 2 nhưng không implement nó.
    - Report patch tại `src/services/ai/office/teamRunCoordinator.ts:1420-1428`: khi chat row đã tồn tại nhưng `teamMessages` theo id bị thiếu, đọc row và append projection ngay trong transaction hiện có, cùng id/createdAt, seq tiếp theo từ head của team; KHÔNG tạo log row cho report đã bị settled/xoá.
    - Race settled: xoá `chatMessages` và `teamMessages` cùng id trong cùng transaction; notify chỉ sau commit. Cursor/ledger write cùng owner.
  </behavior>
  <action>
    Đọc kỹ target sites `src/db/repositories/teamTranscriptRepo.ts:199-203,249-257`, `src/services/ai/office/teamRunCoordinator.ts:1838-1847`, `src/components/ai/runtime/chatTurnRuntime.ts:387-390,653-667` trước khi sửa. Gom owner guard thành một helper nhỏ trong `src/db/repositories/teamTranscriptRepo.ts` (không tạo file mới); tái dùng cho mọi helper/repo path ở trên. Giữ nguyên payload fields (`assignmentId`, `deliversMessageId`, `attachments`, `createdAt`, `kind`, `to[]`) và transaction scope có sẵn — không nested transaction. Thêm test: (a) truyền DB khác → `DB_OWNER_MISMATCH`, không row nào tồn tại ở cả hai DB; (b) `replyToId: ''` được coi là undefined, cross-thread/self/cross-team reject trước insert; (c) report patch tạo projection bị thiếu, cùng id/createdAt, seq monotonic; (d) settled race xoá cả hai row. Dùng fake-indexeddb + `TaskPlannerDatabase` riêng như pattern hiện có. Commit riêng task này; KHÔNG push.
  </action>
  <verify>
    <automated>npx vitest run tests/services/ai/office/dualWriteTeamMessages.test.ts tests/services/ai/office/teamEventLog.test.ts tests/services/ai/office/teamRunCoordinator.test.ts --bail=1 && npx tsc --noEmit && npx eslint src/db/repositories/teamTranscriptRepo.ts src/services/ai/office/teamEventLog.ts src/services/ai/office/teamRunCoordinator.ts src/components/ai/runtime/chatTurnRuntime.ts tests/services/ai/office/dualWriteTeamMessages.test.ts tests/services/ai/office/teamEventLog.test.ts</automated>
  </verify>
  <done>Mọi terminal write có đúng một owner, reply fail-fast trước ghi, report patch không còn log mồ côi, race xoá cả hai; scoped tests/tsc/eslint xanh, commit riêng.</done>
</task>

<task type="auto">
  <name>Task 3 — Backup replyToId/participants/seq/cursor + round-trip & final gates</name>
  <files>src/validation/backupSchemas.ts, src/services/backup/validateBackup.ts, src/services/backup/restoreBackup.ts, tests/services/backup/restoreBackup.test.ts, tests/services/backup/validateBackup.test.ts</files>
  <behavior>
    - `BackupChatMessageRecordSchema` tại `src/validation/backupSchemas.ts:300-381` khai báo `replyToId` optional UUID; `BackupTeamMessageRecordSchema` giữ nguyên. Không bump schema version cho field optional.
    - `validateBackup.ts:264-269` cross-check: duplicate primary key trong `chatMessages`/`teamMessages`/`teamReadCursors` reject; reply ref sai thread/team reject; reply dangling thì normalize bỏ link, không xoá message; thông báo lỗi nêu bảng/record, không lộ secret.
    - `restoreBackup.ts:287-290,348-349`: sort log theo `(createdAt, id)` per team, gán lại seq `1..n`; clamp `lastSeq` về `[0, headSeq]`; bỏ cursor của team không còn tồn tại; rebuild `teamParticipants` từ lead/member rows trong cùng transaction thay thế bảng. Snapshot rollback vẫn đầy đủ; không đưa participants hay secret vào export envelope.
  </behavior>
  <action>
    Thêm round-trip test bắt buộc: export fixture có `chatMessages.replyToId` + `teamMessages.replyToId` → validate → restore → giữ reply quote, seq liên tục, cursor clamp, participants đúng lead/agent; fixture seq trùng/gap/cursor vượt head được normalize có kiểm soát; duplicate id hoặc cross-thread reply bị reject mà local data còn nguyên. Sau đó chạy final gates cho toàn phase: targeted Vitest của ba task (KHÔNG `npm test`), `npx tsc --noEmit`, `npx eslint` chỉ các file đã sửa. Kiểm tra `git status` không có file right panel/UI phase 2, không push, không Telegram/outbox. Commit riêng task này; gửi coordinator summary duy nhất gồm hash từng commit, file:line chính, test counts, kết quả tsc/eslint thật — kể cả lỗi pre-existing ngoài scope nếu có.
  </action>
  <verify>
    <automated>npx vitest run tests/services/backup/restoreBackup.test.ts tests/services/backup/validateBackup.test.ts tests/services/ai/office/dualWriteTeamMessages.test.ts tests/services/ai/office/teamEventLog.test.ts tests/services/ai/office/teamRunCoordinator.test.ts --bail=1 && npx tsc --noEmit && npx eslint src/validation/backupSchemas.ts src/services/backup/validateBackup.ts src/services/backup/restoreBackup.ts tests/services/backup/restoreBackup.test.ts tests/services/backup/validateBackup.test.ts</automated>
  </verify>
  <done>Backup round-trip giữ reply quote, seq/cursor/participants sạch; reject trước clear; final gates xanh và 3 commit riêng được báo cho coordinator.</done>
</task>

</tasks>
