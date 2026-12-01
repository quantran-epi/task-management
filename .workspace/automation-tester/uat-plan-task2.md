# UAT plan — Task 2 (Unified AI Engine: adapter drawer, tool parity, compaction, game persistence)

Trạng thái: **CHUẨN BỊ, CHƯA CHẠY**. Chia **2 đợt** theo DESIGN Rev 6: **đợt 1 = Task A–C (chỉ drawer)**, **đợt 2 = Task D–E (game + DLP + backup)**.

Nguồn yêu cầu: `.planning/CHECKPOINT-UNIFIED-AI-ENGINE.md`. Thứ tự thực thi A→B→C→D→E (`.workspace/implement-worker/task2-plan.md`).

## 0b. Chia đợt theo DESIGN Rev 6 (quan trọng — thay đổi so bản trước)

Rev 6 (chốt bởi coordinator sau khi code-reviewer bắt lỗi thứ tự): **game port sang adapter dời từ Task A sang Task D**. Vì vậy UAT chạy **2 đợt**, trong đợt 1 vẫn kiểm từng task commit:

| Đợt | Chạy khi | Phạm vi UAT | Không được assert |
|---|---|---|---|
| **1 — Task A** | Task A commit | S1, S4 (một phần — game vẫn đường cũ), S5, Q2, Q3 (drawer) | Không test `buildTurn` cho game (Rev 6 — nhánh game **không** route qua adapter ở Task A); không test prompt game golden |
| **1 — Task B** | Task B commit | thêm T1–T3 (drawer) | T4 DLP (thuộc D), "cả 3 shell" |
| **1 — Task C** | Task C commit | thêm C1, C3, C4 (drawer) | C2 (compaction game — dời D) |
| **2 — Task D** | Task D commit (persist + DLP + backup v16 + clear/cascade + port game) | **Toàn bộ phần game**: S2, S3, T1 (đủ 3 shell), T2, **T4 DLP canary**, T5, C2, P1–P4, Q4, Q5 | — |
| **2 — Task E** | Task E commit | R1–R2, H1–H2, Q4 chốt lần cuối | — |

Hệ quả cụ thể so bản plan cũ:
- §1 S2/S3 (team chat + game shell) — **chuyển sang đợt 2**; đợt 1 chỉ S1/S4/S5.
- §2 T1 "cùng prompt ở cả 3 shell" — **tách**: đợt 1 chỉ drawer; "cả 3 shell" chỉ assert được từ Task D.
- §3 C2 "compaction ở cả 3 shell" — **đợt 2** (trước đó game chạy heuristic cũ 600ms, không cùng cơ chế).
- §4 Q4 (game chat gửi tin 2 khi tin 1 đang xử lý) — **đợt 2**; đợt 1 chỉ Q2/Q3 drawer.
- §5 P1–P6 — **đợt 2** (P1 chỉ pass khi có thread `game` thật; thread chỉ tồn tại từ Task D).

## 0a. Gateway/model check — bắt buộc trước MỌI lần UAT

Script `gateway-check.mjs` (Playwright không cần browser; HTTP thuần) chạy **đầu mỗi run**, fail sớm nếu alias sai model:

```
node .workspace/automation-tester/scripts/gateway-check.mjs
```

Nó phải:
1. `GET {GW}/v1/models` với `Authorization: Bearer $ANTHROPIC_AUTH_TOKEN` — in danh sách id, warn nếu model được duyệt không có trong list.
2. `POST {GW}/v1/chat/completions` `{model: alias, stream: false, messages:[{role:'user',content:'reply OK'}], max_tokens: 600}` — **dump `response.model`** (model thật Gateway trả về) và **fail exit 1** nếu không khớp model được duyệt:
   - `cc-high` phải trả model chứa `deepseek-v4-1-flash`
   - `cc-low`/`cc-medium`: **cấm** (hiện → `gemini-3.8-flash-n`; nếu gateway được sửa và trả lại `hy4-flash-free` thì mới dùng lại, sau khi cập nhật plan)
3. In `alias → response.model` + `usage` để lưu kèm bằng chứng mỗi run (ghi vào `evidence.json` của run).
4. Cho phép override `Q5Y_MODEL`/`Q5Y_EXPECT_MODEL`; nếu `Q5Y_MODEL` là alias lạ thì chỉ cảnh báo `EXPECTED_MODEL_UNKNOWN` và vẫn dump model thật.
5. **Pin cứng: mọi run Task 2 phải đặt `Q5Y_EXPECT_MODEL` tường minh** (không dựa vào default map). Từ 2026-11-30 gateway remap `cc-low`/`cc-medium` → `gemini-3.8-flash-n` (**ngoài duyệt**) nên **chỉ dùng**:
   ```
   Q5Y_MODEL=cc-high Q5Y_EXPECT_MODEL=deepseek-v4.1-flash ...
   ```
   `Q5Y_EXPECT_MODEL` không khớp ⇒ exit 1, không chạy UAT. `uat/lib.mjs` còn có `assertApprovedModel()` trong mọi script `t*.mjs` ⇒ alias khác `cc-high` throw trước khi mở browser. Alias Claude (`cc-*`) có thể bị gateway remap bất cứ lúc nào; không bao giờ để alias mặc định trỏ model ngoài danh sách duyệt. Dòng `alias → resolvedModel → expected` phải có trong `evidence.json` của **từng** run.

Sự cố glm ở wave q5y xảy ra vì không có bước này — mọi run Task 2 phải bắt đầu bằng nó, và ảnh/log bằng chứng phải chứa dòng `alias → model`.

## 0. Nguyên tắc bắt buộc (giống wave q5y)

- **Không mock**: app thật (`npm run dev`), Chrome thật (Playwright `channel: 'chrome'`), IndexedDB thật `PersonalTaskPlannerDB`, LLM thật qua gateway OpenAI-compatible, tool thật (`create_task`… ghi DB thật).
- **Model**: chỉ `cc-high` (`deepseek-v4-1-flash-1017` = duyệt `deepseek-v4.1-flash`). Từ 2026-11-30 `cc-low`/`cc-medium` bị gateway remap sang `gemini-3.8-flash-n` (ngoài duyệt) và bị `assertApprovedModel()` chặn trước khi mở browser. Xác nhận bằng `response.model`. Override chỉ khi có phê duyệt tường minh (`Q5Y_MODEL_EXPLICIT_OK=1`).
- Rev test = commit mới nhất của nhánh, worktree **sạch** (vì working tree chính có thể chứa `form.tsx` WIP). Shorthand: `git worktree add /tmp/q5y-t2 <rev> --detach` + symlink `node_modules` + config vitest riêng (mẫu đã dùng ở wave q5y).
- Mỗi luồng: kết quả nhị phân + ảnh chụp + trích DB làm bằng chứng. Không báo PASS khi không có bằng chứng.
- Dọn: kill dev server (5173), 9router (20128), Chrome/Playwright, `git worktree remove` sau mỗi lần chạy.

## 1. Ba shell — cùng engine, cùng hành vi

Cột "Đợt" theo Rev 6: game/team shell chỉ test được từ D.

| # | Luồng | Đợt | Dữ liệu thật | Kỳ vọng |
|---|---|---|---|---|
| S1 | Drawer: 1 turn + sửa trong lúc chạy | A | LLM thật, prompt dài | `registry` sở hữu turn; đổi scope/đóng drawer **không abort**; mở lại thấy status/streaming đúng |
| S2 | Team chat UI (`TeamWorkspace`): 1 participant trả lời | **D** | Team thật (aiTeams/aiEmployees/aiLeads seed), LLM thật | Turn của team chat cũng qua `registry`; tool cá nhân và tool team có mặt; Stop riêng hoạt động; không dùng runtime thứ hai |
| S3 | Game modal: gửi, đóng, mở lại, Stop | **D** | Roster thật (aiEmployees/aiLeads), LLM thật | Đóng/mở giữ status/tool/queue; Stop riêng; tool roster đọc đúng agent thật |
| S4 | Cross-shell: game chạy → mở drawer → mở team chat | A (một phần: game đường cũ không abort drawer) / **D** (đầy đủ) | LLM thật | Không abort chéo; mỗi shell thấy turn của mình; approval card của shell này không bị shell khác resolve |
| S5 | App-exit: đóng tab trình duyệt giữa turn | A | LLM thật | `pagehide` abort tất cả; assistant row đang persist không mất (drainPersistence best-effort) — kiểm log IndexedDB sau reload |

## 2. Tool parity (config/policy, không theo shell)

Đợt: T1–T3 drawer ở A/B; "cả 3 shell" và T4 DLP chỉ đủ nghĩa từ **D**.

| # | Luồng | Đợt | Kỳ vọng |
|---|---|---|---|
| T1 | Cùng prompt mutation (`create_task`) ở cả 3 shell | A (drawer) / **D** (đủ 3) | Cả 3 shell đều thấy tool, đều park approval card, đều ghi DB sau khi duyệt |
| T2 | Tool chỉ có ở drawer (vd `query_notes`) ở team chat/game | B/D | Có mặt theo policy; nếu policy tắt thì **không** lộ ra (kiểm `tools` payload server nhận: dùng gateway log/proxy capture hoặc bật debug `aiDebugService`) |
| T3 | Policy `read-only` cho 1 shell | B | Mutation bị từ chối có copy rõ; không có card giả |
| T4 | DLP tại cửa ghi chat — **ca tiêu cực bắt buộc** | **D** | Xem §2a. |
| T5 | Backup v16 round-trip | **D** | Xem §2b. |

## 2a. T4 — DLP canary phải chứng minh mask THẬT

**Bối cảnh đã xác minh trong code (không phải giả định):**
- `src/services/dlp/dlpScanner.ts:416-419` — `scanOutboundUserText()` là **stub trả `[]`**, comment `// DLP disabled` (vô hiệu ở `d34e25b5`).
- Cửa ghi chat mới `src/services/ai/dlp/chatDlp.ts` dùng `scanField` (scanner thật) trong `chatRepo.saveMessage` / `updateChatMessageGrounding`.
- ⇒ Nếu gate đi qua `scanOutboundUserText`, DLP là **no-op mà test vẫn xanh**. Canary dưới đây phải phân biệt được hai trường hợp đó.

**Format mask thật (đọc từ `dlpMasker.ts`):**
- PAN: `maskPan` (`dlpMasker.ts:12-20`) → giữ 6 số đầu + 4 số cuối, `middle = '•'.repeat(max(4, len-10))`. Với 16 số ⇒ **6 bullet**: `411111••••••1111`. Assert chính xác chuỗi này, KHÔNG assert 4 bullet.
- `getMaskedReplacement('PAN', …)` **strip non-digit** trước khi mask ⇒ input có dấu cách/gạch (`4111 1111 1111 1111`) ra replacement **không còn** khoảng trắng. Canary dùng số liền nên không dính.
- Conn string: `getMaskedReplacement('CREDENTIAL', …, 'CONN_STRING')` → `•••:•••`, giữ `scheme://` và `@host`.

| Bước | Thao tác (Chrome thật + IndexedDB thật) | Kỳ vọng |
|---|---|---|
| D-1 | Gõ vào drawer: `thẻ 4111111111111111` và `oracle://scott:tiger@db1:1521/XE`, gửi | Turn hoàn tất, có câu trả lời (chiều dương — chứng minh luồng chạy thật) |
| D-2 | Đọc **row thật** trong `chatMessages` (thread đó) | content **không** chứa `4111111111111111`; **không** chứa `tiger`; **có đúng** `411111••••••1111`; **có** `•••:•••` |
| D-3 | UI transcript | Hiển thị bản đã mask (mask ở cửa ghi ⇒ hiển thị cũng mask — đánh đổi có chủ đích). Ghi ảnh. |
| D-4 | Ca âm (không over-mask): gõ `https://host:8080/path?a=b:c` và `oracle://db1:1521/XE` | **Giữ nguyên** trong row — không có `user:pass@` nên regex `CONN_STRING_CREDENTIAL_REGEX` không khớp |
| D-5 | Backup sau decrypt | cũng không chứa `4111111111111111` / `tiger` |
| D-6 | (tuỳ chọn, nếu dựng được) tool Oracle/SSH thật trả cột `SECRET_TOKEN` = `Q5Y-CANARY-DLP-<random>`; nếu dùng file SSH `~/.q5y-dlp-canary` thì `rm -f` trong `finally` + `canaryCleaned: true` + output `ls` | tool result không vào `chatMessages`; canary không tồn tại sau run |

Chỉ assert "không thấy" mà không ép dữ liệu nhạy cảm đi qua cửa ghi = **không tính PASS**. Nếu D-2 ra raw `4111111111111111` ⇒ **BLOCKER** (DLP no-op).

## 2b. T5 — Backup v16

| Bước | Kỳ vọng |
|---|---|
| Export từ app mới | envelope `schemaVersion: 16`; `chatThreads` có thread scope `'game'` với `scopeKey === 'game:<teamId>'` |
| Import file **15** cũ | OK (enum chỉ mở rộng, không phá) |
| Giả lập file **16** đưa vào app cũ | **reject ở envelope**, message chứa `16`, KHÔNG báo "dữ liệu hỏng" / danh sách row lỗi |
| `ImportPreviewModal` | Alert "phiên bản app mới hơn" |
| Round-trip game transcript | `replyToId`, thứ tự seq, cursor giữ nguyên |

## 3. Context compaction

Đợt: C1/C3/C4 ở **C** (drawer); C2 (cả 3 shell) và compaction game ở **D**.

| # | Luồng | Đợt | Kỳ vọng |
|---|---|---|---|
| C1 | Hội thoại dài vượt `ninerouter_context_window_tokens` (set thấp, vd 2000) | C | Engine tự nén giữa lượt; UI báo "Đang nén ngữ cảnh…"; turn hoàn tất, không crash |
| C2 | Compaction ở cả 3 shell | **D** | Cùng cơ chế, cùng ngưỡng; không shell nào nén theo cách riêng (trước D game vẫn heuristic cũ 600ms) |
| C3 | Sau compaction, hỏi lại chi tiết cũ | C | Trả lời dựa trên bản tóm tắt, không bịa; `search_chat_history`/`read_chat_turn` vẫn tìm được turn cũ |
| C4 | Compaction + Stop đúng lúc | C | Không kẹt; lượt sau chạy bình thường |

## 4. FIFO queue wiring

Đợt: Q2/Q3 ở **A** (drawer). Q1 chỉ ghi nhận. Q4/Q5 ở **D/E** (game composer + queue game).

| # | Luồng | Đợt | Kỳ vọng (theo hành vi đã chốt ở wave q5y — M-1) |
|---|---|---|---|
| Q1 | Drawer: gửi khi đang stream | **N/A** | **N/A theo thiết kế — KHÔNG có test này.** Composer `disabled` khi `streaming`/`tool`/`synthesizing`, nút Gửi unmount (guard HEAD, coordinator đã chốt). Chỉ ghi nhận hành vi, không assert queue. |
| Q2 | Drawer: gửi khi đang park approval | A | Queue + chip "Đang xếp hàng · N lượt", card **không** ẩn; approve → lượt queued chạy |
| Q3 | Drawer: retry khi đang có lượt chạy/queued | A | Retry vào queue, không `TURN_IN_PROGRESS`; thứ tự FIFO |
| Q4 | Game modal: gửi tin 2 khi tin 1 đang xử lý | **D/E** | **Đây là ca queue-qua-UI chính** (nút Gửi game chỉ disable khi draft rỗng, không theo running). Tin 2 xếp hàng, chip "Đang xếp hàng · N lượt", chạy tuần tự, transcript đúng thứ tự |
| Q5 | Stop khi có lượt queued | **D** (game) / A (drawer retry queue) | Huỷ êm cả active + queued, không card lỗi, không pageerror |

Ghi chú: ca "gửi tin 2 khi stream qua UI ở drawer" **không tồn tại** và **không được thêm** — nếu thấy trong plan/ảnh cũ thì đổi N/A.

## 5. Persistence game chat (Task 2 — toàn bộ ở đợt D)

| # | Luồng | Đợt | Kỳ vọng |
|---|---|---|---|
| P1 | Game chat 1 lượt → đọc `chatMessages` | D | **Đúng 2 row** (user + assistant), `threadId` = thread `game:<teamId>`; thread `team:<teamId>` **không** có row mới |
| P2 | Reload / đóng-mở lại modal | D | Transcript đọc từ DB, không mất |
| P3 | Clear lịch sử game | D | Row + thread `game:<teamId>` mất, thread `team:<teamId>` **còn**; assert `clearGameChatThread` được gọi, `clearGameTeamTranscript` **không** |
| P4 | `deleteTeam` | D | Cascade xoá **cả hai** thread (`game:` + `team:`), không row mồ côi (`threadId` trỏ thread không tồn tại) |
| P5 | Game chat → mở drawer cùng db | D | Không trộn transcript (game thread riêng) |
| P6 | Backup/restore có transcript game | D | Round-trip giữ `replyToId`, thứ tự seq, cursor; `schemaVersion` 16 (chi tiết §2b) |

## 6. Routing hai chiều + history/search (Phase 3 nhưng UAT sớm — đợt E)

| # | Luồng | Đợt | Kỳ vọng |
|---|---|---|---|
| R1 | Gửi game chat reach agent nào? | E | 1 participant/broadcast đúng channel; không lẫn thread |
| R2 | Agent/leader trả lời (team run) hiện trong chat | E | Đúng `replyToId`, đúng thread |
| H1 | History view + search trên cả 3 shell | E | Tìm được turn cũ; mở đúng thread/tab |
| H2 | Seen/cursor | E | Cursor clamp đúng sau reload/restore |

## 7. Cổng pass

- **Đợt 1 — A**: S1, S4 (phần drawer), S5, Q2, Q3 PASS. Không assert gì về game qua adapter.
- **Đợt 1 — B**: thêm T1–T3 (drawer) PASS.
- **Đợt 1 — C**: thêm C1, C3, C4 PASS.
- **Đợt 2 — D**: 100% phần game §1–§5 PASS — S2, S3, T1 (đủ 3 shell), T2, T4 **DLP canary (§2a)**, T5 **backup v16 (§2b)**, C2, P1–P6, Q4, Q5. Đây là cổng bắt buộc để accept Task 2.
- **Timeout**: file tự khai báo `configure({asyncUtilTimeout: 5000})`; runner/global **không** đặt. Đã xác nhận đây là liều chống flake khi gộp suite (Task 1 Mốc 4).
- **Đợt 2 — E**: §6 thông tin — fail không chặn accept nếu Phase 3 chưa mở.
- Mỗi lần chạy: `run-q5y-suites.sh <rev>` (6 suite chuẩn GỘP ×3 + regression ×2) để không hồi quy, cộng suite mới của Task 2 nếu có. Runner **không** đặt `asyncUtilTimeout` global.
- Ảnh chụp + dump IndexedDB cho mỗi luồng, lưu trong `.planning/quick/<task2-folder>/uat/`.
- Không PASS nào dựa trên mock hoặc "file tôi vừa sửa sạch" — phải full bộ.

## 8. Chuẩn bị kỹ thuật (đã dựng ở wave q5y + Mốc 4, tái dùng)

- `scripts/run-uat-final.sh <rev>` — worktree + vite 5173 + t0..t8, tự dọn. `scripts/run-q5y-suites.sh <rev>` — 6 suite gộp ×3 + regression 111 ×2.
- `uat/lib.mjs` (mẫu): `launch()`, `seed()` (endpoint/key/model + CR vào IndexedDB), `openChat()`, `send()`, `snapshot()`, `dbDump()`, `assertApprovedModel()`.
- Seed team thật cho S2/T1: `aiTeams`, `aiTeamMembers`, `aiEmployees`, `aiLeads`, `aiSkills`.
- Seed game roster cho S3: `aiEmployees` + `aiLeads` như wave q5y t4.
- Gateway: `curl -s http://localhost:3000/v1/models` để chọn alias; `POST /v1/chat/completions` thử tool-call trước khi chạy UAT.
