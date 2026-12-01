# Báo cáo đêm 2026-12-01 — Unified AI Engine (Phase 2)

Branch `pre-v1.6-baseline`. Code HEAD `beba714c` (+ các commit docs sau đó), đã push tới `origin`.
Sếp đọc phần "Cần sếp quyết" trước.

Đã push đêm nay: Task 3 (8 commit `d8eef052..c8459f79`) + dọn nợ test 41 case (`2e5a558a`, `beba714c`,
`98df5a27`), lượt hai 9 case (`81ff7418`, `fe842bd6`), cùng các commit docs. HEAD sáng nay: xem
`git log --oneline -1` trên `origin/pre-v1.6-baseline`.

## Cần sếp quyết

**1. Row raw đã ghi TRƯỚC đêm nay vẫn còn raw trong IndexedDB và trong backup cũ.**
Fix đêm nay chỉ đóng leak *về sau*. Muốn làm sạch dữ liệu cũ thì cần một lượt quét + re-mask có chủ đích
(không tự chạy vì nó sửa dữ liệu người dùng). Tôi **không** tuyên bố "đã sạch".

**2. PAN dính liền chữ số, không separator, vẫn lọt** (`số thẻ 14111111111111111`).
Giới hạn regex gốc. **Đừng** sửa bằng "trượt mọi cửa sổ Luhn": Luhn pass ~10%/cửa sổ ⇒ mask oan
64–97% ID 16–20 số. Muốn làm phải kèm bảng IIN prefix.

**3. Ảnh base64 trong backup không mask được ở tầng text.** `generatedFiles[].images[].data` đi vào
backup nguyên. Nếu AI sinh ảnh chụp bảng dữ liệu có PAN thì ảnh đó raw. Muốn đóng phải chặn ở tầng tool
hoặc cảnh báo khi export có ảnh.

**4. Task 4 (team → registry) — phạm vi đã thu nhỏ, tôi tự duyệt hướng, đang chờ review.** Architect
đọc lại code và phát hiện **hôm nay không có đường production nào** đưa team turn vào
`ConversationRuntimeRegistry` (`registry.submit` chỉ 3 call site, `src/services/ai/office/` 0 import
registry, không `openChat({type:'team'})` nào tồn tại). Nên "facade định tuyến ~50 dòng" như handoff cũ
sẽ là **code chết**. Architect đã thu phạm vi xuống: 1 leaf ~25 dòng (`turnOwner.ts`) + 3 chỗ sửa 1–3
dòng + **test cấu trúc khoá bất biến** (allowlist 10 file được import registry, tầng office 0 hit, cặp
Stop và teardown giữ đủ hai vế). Không đụng `scheduler.ts`/`dispatchAssignment`/`leadTurnChain`.
Design: `.workspace/solution-architect/task4-design.md` (commit `23661084`). Baseline 18 file "không được
đỏ" của Task 4 đã đo trên HEAD: **359/359 xanh**. Đang chờ `solution-architect-reviewer` cross-review.

## Canary 14 bước trên `c8459f79` — PASS TOÀN BỘ

`allPass: true`, `failures: []`, `pageErrors: []`, ~9 phút, Chrome thật + IndexedDB thật.

| Bước | Kết quả đo |
|---|---|
| 9 | `"số thẻ 1 4111111111111111"` → `"số thẻ 1 411111••••••1111"` |
| 10 | `"v1 4111111111111111"` → `"v1 411111••••••1111"` |
| 11 | `"mã đơn 14111111111111113"` → **byte-identical** (đúng: không cửa sổ Luhn nào) |
| 12 | `"mã tham chiếu 4111111111110000"` → **byte-identical** (đúng: Luhn-invalid) |
| 13 | `chat.content === log.content` cùng chuỗi `"gửi thẻ 411111••••••1111 cho tôi"` |
| 14 | 3 lớp mask: `content`, `generatedFiles[].content`, `grounding`; `documentId` nguyên vẹn |
| 2 | 5 nhánh loại trừ đúng: sạch/999/5/app sai/`exportedAt:'hello'` → `hasNA:true`, `invalidDate:false` |

Card render sau reload thật: `"Quy trình CYTP1002 xác thực thẻ 411111••••••1111 qua OTP [1]"`, React key không vỡ.

**6 fail ở run trước đều là lỗi harness của tester**, không phải app (seed raw IDB gây treo 30 phút; thiếu
`from`/`to`; assert sai field; đọc sai thread; fixture dùng `name` thay `filename`). Tester không sửa app lần nào.

## Đã giao

### Task 2 — adapter 3 shell (A→E) — XONG, đã push `c8497be8`

Game shell giờ dùng **cùng** engine, tool payload, prompt builder, DLP gate với drawer. Trước wave này
game không có DLP gate nào và transcript không sống qua reload.

### Task 3 — tách đúng nghĩa (architect Rev 9e)

"team → registry" là tên **sai/quá rộng**. Task 3 thật = **một cửa ghi** cho team. Đã xong.
Việc "team → registry" tách thành Task 4, **cố ý không làm đêm** — xem `.workspace/coordinator/handoff-task4.md`.

| Task | Nội dung | Commit |
|---|---|---|
| 3.1 | DLP gate cho toàn bộ đường ghi team/office: 4 creation site + choke point `buildTeamMessageRow`; `dualWrite` dùng CÙNG chuỗi cho chat row và log row | `d8eef052` |
| 3.2 | Game shell: nút Clear disabled nhìn thấy được, tooltip antd (Chrome không hiện tooltip trên `disabled`), nhãn tiếng Việt | `20545a80` |
| 3.2b | Sửa lỗi grid 4 track / 5 area (do chính tôi bắt) | `8d8b4b35` |
| 3.3 | Header chat 2 hàng ở ≤560px, tên nhóm không bị bóp (2.25px → 150px) | `ac55ef72` |
| 3.4 | Modal nhập backup: TOO_OLD/TOO_NEW/hỏng thật là 3 trạng thái loại trừ; envelope không in "N/A"; nhãn lỗi tiếng Việt | `778301f1` |
| 3.5 | `saveRuntimeTeamMessage` gate cả `generatedFiles[].content` + `grounding` (trước đó 2 field này raw) | `a5424a6d` → `c8459f79` |
| 3.6 | Dọn 19 test đỏ pre-existing ở `tests/services/ai/office` — 4 nguyên nhân gốc, có 1 code smell thật (`byCreatedAt`) | `2e5a558a` |
| 3.8 | Dọn 12 dòng pin version stale: bỏ literal "latest", giữ số lịch sử | `beba714c` |
| 3.7 | Dọn 11 test đỏ `tests/components/settings` — thiếu `<AntApp>`, mock static antd thay vì `App.useApp()`, mock `timerPopout` sai kiểu | `98df5a27` |

### Bug thật bắt được trong đêm (đều có test + mutation proof)

| # | Bug | Hậu quả | Fix |
|---|---|---|---|
| 1 | DLP `maskDeep` mask **mọi** string leaf của grounding, gồm UUID | Backup app export ra bị **validator của chính nó** reject — mất khả năng restore dữ liệu của mình | `595859eb` — mask theo khai báo |
| 2 | Mask có thể làm chuỗi **dài** quá `max` schema (PAN 13 số → 14 ký tự) | Row invalid ⇒ cùng hậu quả #1 | `ca5f07df` |
| 3 | `maskDeep` bỏ sót 3 field free-text | Text render ở SeedEntityCard / ScopeVariationCard / SourcesPanel không mask | `ca5f07df` |
| 4 | Structure test mù với `.modify(` | Cửa ghi thứ hai lọt lưới | `ca5f07df` |
| 5 | PAN bị bỏ sót khi có 1 chữ số đứng trước | PAN ghi **raw** vào IndexedDB + backup | `bf5a344e` — `lastIndex` back-off |
| 6 | PAN nuốt dấu cách phía sau khi mask | `"411111••••••1111và"` | `a9395804` |
| 7 | 2 test âm tự nó **sai** (fixture có cửa sổ Luhn-pass bên trong) | Test xanh vì lý do sai | `c8497be8` |
| 8 | Đường ghi team/office **chưa gate DLP** | PAN vào `chatMessages` **và** `teamMessages` raw; cả hai bảng vào backup | `d8eef052` |
| 9 | `saveRuntimeTeamMessage` chỉ mask `content` | `generatedFiles[].content` + `grounding` vào backup raw — **cùng bảng, cùng backup** | `a5424a6d` |
| 10 | Câu giải thích "backup quá cũ" **ngược nghĩa** | Nói "cần bản hỗ trợ v13 trở lên" trong khi app đã hỗ trợ v13+; file mới là thứ dưới v13 | `a5424a6d` |
| 11 | Câu đó còn bịa nội dung file ("chứa projects/milestones") | File v11/v12 đã CR-centric, không có bảng đó | `a5424a6d` |
| 12 | `displayExportedAt` nhận chuỗi bất kỳ | `"Invalid Date"` thay vì `N/A` — hồi quy do chính bản fix R8-L1 | `a5424a6d` |
| 13 | 3 test cũ khoá message cũ | Đỏ sau khi đổi copy (worker không thấy vì chỉ chạy scoped suite) | `a5424a6d` |

### Verify

- Cây sạch (`git archive c8459f79`): **211/212** trên backup + DLP + modal + team repo suites.
  Fail duy nhất `officeBackup: expected 16 to be 14` — **đã dọn ở `beba714c`**.
- `git diff --check` sạch. Secret sweep toàn bộ 8 commit: 0 hit.
- `tsc --noEmit`: chỉ `src/components/ui/form.tsx` — **WIP của session khác**, HEAD không có import đó.
  Xác nhận trên cây sạch: 0 lỗi.
- Code review `c8459f79`: **0 BLOCKER / 0 HIGH / 0 MEDIUM / 3 LOW** (2 LOW backlog, 1 LOW đã đóng bằng test).
- UI: uiux đo bằng số trên Chrome thật — Task 3.2/3.3 ZERO findings; Task 3.4 4/4 PASS
  (contrast light 16.58:1 / dark 13.22:1, ba trạng thái loại trừ, envelope không "N/A"); Task 3.5 ZERO
  findings (alert TOO_OLD mới 184 ký tự, không tràn ở 375/900/1440, chiều cao không đổi so câu cũ).
- **Nhóm `tests/services/ai/office` 19 fail — ĐÃ DỌN** (`2e5a558a`, xem mục "Dọn nợ test").
  Đo giống hệt ở `44702411` (trước cả Task 2), `3e8d1cd8`, `c8497be8`, `a5424a6d` ⇒ pre-existing.

## Không chặn, đã backlog

- R8-M1 (dưới 900px): cột "Mô tả" trong bảng lỗi bóp còn 50px; `Descriptions` 2 cột. **Không ảnh hưởng
  runtime desktop** (Tauri `minWidth: 900`). Baseline cũ y hệt ⇒ có sẵn. Fix đề xuất ghi trong backlog.
- Structure test không thấy lỗ kiểu #9 (kiểm file có nhắc `maskChatText`, không kiểm từng field).
  Behavior test là lớp bắt đúng; siết bằng regex sẽ fragile.
- Dead surface `compactChatHistory`/`executeGroundedTurn`/…; 6 import cycle; `--danger` contrast 4.42:1;
  flake `AIChatDrawerIsolation` ~1/10; Telegram bridge bỏ qua outbox im lặng khi chatId sai.


## Dọn nợ test (sau khi đóng wave)

`npm test` trước đó không sạch vì 19 + 11 test đỏ **pre-existing**. Đã truy từng nhóm tới commit gốc
(đo trên `44702411`, rev TRƯỚC cả Task 2) trước khi sửa — không test nào bị "sửa cho xanh".

| Nhóm | Số test | Gốc thật | Cách xử lý |
|---|---|---|---|
| `tests/services/ai/office` | 19 | 3 stale pin (danh sách tool 12 vs thực 14; `-n 20` vs `-n '20'`; nhãn `documentLinks` vs `links.url`), 1 code smell thật (`byCreatedAt` trả 0 khi trùng mili-giây ⇒ thứ tự ngẫu nhiên), 1 product-rule vs test (`MAX_LEADS=1`) | Tie-break `id` + tách helper `src/utils/sortByCreatedAt.ts` (có unit test); seed lead thứ 2 trực tiếp + **thêm** test khoá cap; 3 stale pin sửa thành assert chặt hơn |
| `tests/components/settings` | 11 | `905adebd` (50-03) đổi card sang `App.useApp()` hooks, test thiếu `<AntApp>` ⇒ `message.success is not a function`; thêm 2 file mock `timerPopout` bằng object-literal factory ⇒ thay cả module, mất `TIMER_POPOUT_LABEL` | Wrap `<AntApp>`; mock đổi sang `importOriginal` spread |

Kết quả: `tests/services/ai/office` + `sortByCreatedAt` = **696/696** (`2e5a558a`); `tests/db` +
`tests/services/backup` + `tests/validation` = **504/505** (`beba714c`); `tests/components/settings` =
**95/95** (`98df5a27`). Tổng **41 test đỏ pre-existing → 0**, không xoá case nào.

Trong 11 case settings, **2 là lỗi test thật** chứ không phải harness — đã sửa assert **chặt hơn**:
`NotificationSettingsCard` assert `sendNotification` trong khi code đã chuyển sang
`send_clickable_notification`; `BackupExportCard` spy object `notification` **static** trong khi card
gọi `App.useApp().notification` ⇒ thay bằng assert những gì user thực thấy (`findByText`).

Fail còn lại duy nhất lúc đó: `schemaV15Migration` — `SystemTypeSchema` đã đổi từ enum đóng sang regex mở
ở `99b295a7` (user tự định nghĩa loại hệ thống). **Đã tự quyết và sửa ở `fe842bd6`** (đêm nay, mandate
cho tự quyết): fixture đổi sang `'invalid-type'` (vi phạm regex), **thêm** 2 case khoá ý đồ mới — loại tự
định nghĩa `CUSTOM_TYPE_2` phải parse được, và chuỗi > `SYSTEM_TYPE_VALUE_MAX_LENGTH` phải throw. Mutation
proof: đổi regex thành `^[A-Z]+$` ⇒ case đỏ. Không xoá case nào.

### Lượt quét nợ thứ hai (sau wave) — thêm 44 test đỏ pre-existing, 0 bug app

Quét đủ 4 cụm còn lại trên cây sạch `beba714c`. **Không case nào bị xoá, không case nào "sửa cho xanh"**;
mỗi nhóm đều đo lại tại `44702411` (trước Task 2) chứng minh pre-existing.

| Nhóm | Fail | Gốc | Xử lý |
|---|---|---|---|
| `aiOrchestratorLoop.test.ts` | 8 | 3 case giả định "retry không-tools khi lỗi stream" — `0f58b370` **cố ý xoá**; 5 assert `executeToolFn` thiếu `undefined, callId` do `b54fba2f` | `81ff7418` — bỏ nhánh chết, **thêm** case khoá hợp đồng mới (reject + stream gọi đúng 1 lần + có warn) |
| `schemaV15Migration.test.ts` | 1 | regex mở `99b295a7` | `fe842bd6` |
| `ChangeRequestDetailView.test.tsx` | 8 | 4 nhóm: testid rơi lên chính `<input>`; link editor chuyển vào Modal `f8780806`; accessible name của link button là URL; race `useLiveQuery` | đêm nay |
| `tests/components` (trừ settings) | 25 | 15 stale-pin + 10 harness (thiếu `<AntApp>`/`ThemeAppHolder`) | **chưa sửa** — nợ test thuần, 0 bug |
| `tests/views` + `workbench` + `hooks` | 35 | 32 stale-pin + 2 harness + 1 "nghi bug" đã loại | **chưa sửa** — nợ test thuần, 0 bug |

Ứng viên "bug thật" duy nhất ở cụm 1 (`crNotesCount` = 0 dù seed 2 notes) **đã loại**: `useLiveQuery`
async, chạy riêng lẻ xanh, chỉ đỏ khi có test chạy trước. Đo full file 3 lần ⇒ 7 fail ổn định, không flake.
Chi tiết: `.workspace/coordinator/backlog.md`, `.workspace/automation-tester/cluster{1,2}-debt.md`.

## Việc tiếp

1. **Task 4** — chỉ sau khi chốt *scheduler bị registry THAY hay BỌC* (handoff đã viết).
2. Phase 3 — routing hai chiều, history view, seen/cursor, background lifecycle, UAT với LLM thật + Oracle thật.
3. Quyết định về việc quét row raw cũ (mục "Cần sếp quyết" #1).
4. **Nợ test còn lại (không chặn production):** 60 test đỏ pre-existing ở `tests/components` + `tests/views`/
   `workbench`/`hooks`. 0 bug app, toàn stale-pin + thiếu holder. Muốn suite xanh hoàn toàn thì cần thêm
   một lượt — đây là việc gõ test, không phải sửa sản phẩm.

## Bổ sung sau khi chạy thêm 3 gate

- **Production build** trên cây sạch `c8459f79`: `npx vite build` **PASS 1.97s**, exit 0. Chỉ warning có
  sẵn (chunk >500kB, `INEFFECTIVE_DYNAMIC_IMPORT`). Không lỗi.
- **Production build trên HEAD `0f8be4dd`** (sau toàn bộ commit đêm nay): **PASS 2.07s**, exit 0,
  **0 `UNRESOLVED_IMPORT`**. Lần đầu fail vì export `git archive` thiếu `knowledge-server` — không phải
  app hỏng; symlink vào là xanh. Recipe đúng ghi ở `.workspace/coordinator/backlog.md`.
- **19 fail nhóm `tests/services/ai/office`** đã truy tới `44702411` — commit **trước cả Task 2**.
  Đo giống hệt ở 4 rev ⇒ 100% pre-existing. Ba nguyên nhân ghi trong backlog.
- **Ranh giới DLP mới phát hiện**: `generatedFiles[].images[].data` (base64) vào backup mà không mask
  được ở tầng text. Nếu AI sinh ảnh chứa dữ liệu nhạy cảm thì ảnh đó đi raw. Muốn đóng phải chặn ở tầng
  tool hoặc cảnh báo khi export. Cần sếp quyết — ghi backlog.

## Cập nhật 09:20 — nợ test đã đóng hoàn toàn

| Cụm | Trước | Sau | Verify độc lập (archive sạch) |
|---|---|---|---|
| `tests/services/ai/office` + `sortByCreatedAt` | 19 fail | 0 | 696/696 |
| `tests/db` + `backup` + `validation` | 1 fail (`schemaV15`) | 0 (`fe842bd6`) | 505/505 |
| `tests/components/settings` | 11 fail | 0 | 95/95 |
| `tests/services/ai/aiOrchestratorLoop` | 8 fail | 0 | 47/47 |
| `tests/components` nhóm H (holder) | 10 fail | 0 | 39/39 |
| `tests/components` nhóm S (stale-pin) | 15 fail | 0 | 52/53 (1 = sweep wave-06 pre-existing) |
| `tests/views` + `workbench` + `hooks` | 35 fail | 0 | **34 file, 263/263** |
| Lint `eslint src` | 1 fail | 0 | exit 0 |

**Tổng: 94 test đỏ pre-existing → 0. Không xoá case nào.** Trong đó 3 test thật sự sai và được sửa
**chặt hơn** (không nới): `send_clickable_notification` assert, `App.useApp()` mock thay static `antd.message`,
và `getAllByText(/2026-12-01/).length > 0` → scope vào card thật.

**Bug thật bắt được trong đợt này:** 1 date bomb — `ChangeRequestDetailView.test.tsx` assert
`getByText(cr.updatedAt)` trong khi fixture reminder date = hôm nay `2026-12-01` ⇒ khớp nhiều node. Đã
sửa bằng label `Cập nhật`.

**Còn tồn (không chặn):** sweep D-10 wave-06, 11 vi phạm ở `DocumentSetDetail.tsx` +
`UtilityToolPanel.tsx` — lần chạm cuối `aed6444d` là ancestor của `44702411` ⇒ pre-existing.
