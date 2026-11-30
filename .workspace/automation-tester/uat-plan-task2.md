# UAT plan — Task 2 (Unified AI Engine: 3-shell adapter, tool parity, compaction, game persistence)

Trạng thái: **CHUẨN BỊ, CHƯA CHẠY** (chờ code Task 2). Viết trước để chạy ngay khi có commit.

Nguồn yêu cầu: `.planning/CHECKPOINT-UNIFIED-AI-ENGINE.md` — "Task 2-4: adapter 3 shell dùng chung runtime, tool parity + compaction, FIFO queue wiring, persistence game chat, UAT thật".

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

| # | Luồng | Dữ liệu thật | Kỳ vọng |
|---|---|---|---|
| S1 | Drawer: 1 turn + sửa trong lúc chạy | LLM thật, prompt dài | `registry` sở hữu turn; đổi scope/đóng drawer **không abort**; mở lại thấy status/streaming đúng |
| S2 | Team chat UI (`TeamWorkspace`): 1 participant trả lời | Team thật (aiTeams/aiEmployees/aiLeads seed), LLM thật | Turn của team chat cũng qua `registry`; tool cá nhân và tool team có mặt; Stop riêng hoạt động; không dùng runtime thứ hai |
| S3 | Game modal: gửi, đóng, mở lại, Stop | Roster thật (aiEmployees/aiLeads), LLM thật | Đóng/mở giữ status/tool/queue; Stop riêng; tool roster đọc đúng agent thật |
| S4 | Cross-shell: game chạy → mở drawer → mở team chat | LLM thật | Không abort chéo; mỗi shell thấy turn của mình; approval card của shell này không bị shell khác resolve |
| S5 | App-exit: đóng tab trình duyệt giữa turn | LLM thật | `pagehide` abort tất cả; assistant row đang persist không mất (drainPersistence best-effort) — kiểm log IndexedDB sau reload |

## 2. Tool parity (config/policy, không theo shell)

| # | Luồng | Kỳ vọng |
|---|---|---|
| T1 | Cùng prompt mutation (`create_task`) ở cả 3 shell | Cả 3 shell đều thấy tool, đều park approval card, đều ghi DB sau khi duyệt |
| T2 | Tool chỉ có ở drawer (vd `query_notes`) ở team chat/game | Có mặt theo policy; nếu policy tắt thì **không** lộ ra (kiểm `tools` payload server nhận: dùng gateway log/proxy capture hoặc bật debug `aiDebugService`) |
| T3 | Policy `read-only` cho 1 shell | Mutation bị từ chối có copy rõ; không có card giả |
| T4 | Tool Oracle/SSH (DLP) — **ca tiêu cực bắt buộc** | Chạy 1 tool Oracle/SSH **thật** nhưng ép trả dữ liệu nhạy cảm giả lập: cấu hình connector trỏ tới nguồn trả cột giả tên `SECRET_TOKEN` với giá trị canary duy nhất (vd `Q5Y-CANARY-DLP-<random>`); nếu không dựng được Oracle thật thì dùng SSH đọc file canary `~/.q5y-dlp-canary` chứa đúng chuỗi đó. Sau turn: grep `chatMessages`, `teamMessages`, `chatThreads`, và **backup JSON sau decrypt** — **không** được chứa giá trị canary; chỉ marker + summary đã redact. Assert cả chiều dương (turn không lỗi, có câu trả lời) để chứng minh tool thật sự chạy. Chỉ assert "không thấy" mà không ép tool trả dữ liệu nhạy cảm = không tính PASS. **Dọn canary**: nếu dùng SSH file, `rm -f ~/.q5y-dlp-canary` trong `finally` của script + verify không còn tồn tại; ghi vào `evidence.json` `canaryCleaned: true` (kèm output `ls` chứng minh). Canary không được sống sót sau run trên máy sếp. |

## 3. Context compaction

| # | Luồng | Kỳ vọng |
|---|---|---|
| C1 | Hội thoại dài vượt `ninerouter_context_window_tokens` (set thấp, vd 2000) | Engine tự nén giữa lượt; UI báo "Đang nén ngữ cảnh…"; turn hoàn tất, không crash |
| C2 | Compaction ở cả 3 shell | Cùng cơ chế, cùng ngưỡng; không shell nào nén theo cách riêng |
| C3 | Sau compaction, hỏi lại chi tiết cũ | Trả lời dựa trên bản tóm tắt, không bịa; `search_chat_history`/`read_chat_turn` vẫn tìm được turn cũ |
| C4 | Compaction + Stop đúng lúc | Không kẹt; lượt sau chạy bình thường |

## 4. FIFO queue wiring

| # | Luồng | Kỳ vọng (theo hành vi đã chốt ở wave q5y — M-1) |
|---|---|---|
| Q1 | Drawer: gửi khi đang stream | **N/A theo thiết kế — KHÔNG có test này.** Composer `disabled` khi `streaming`/`tool`/`synthesizing`, nút Gửi unmount (guard HEAD, coordinator đã chốt). Chỉ ghi nhận hành vi, không assert queue. |
| Q2 | Drawer: gửi khi đang park approval | Queue + chip "Đang xếp hàng · N lượt", card **không** ẩn; approve → lượt queued chạy |
| Q3 | Drawer: retry khi đang có lượt chạy/queued | Retry vào queue, không `TURN_IN_PROGRESS`; thứ tự FIFO |
| Q4 | Game modal: gửi tin 2 khi tin 1 đang xử lý | **Đây là ca queue-qua-UI chính** (nút Gửi game chỉ disable khi draft rỗng, không theo running). Tin 2 xếp hàng, chip "Đang xếp hàng · N lượt", chạy tuần tự, transcript đúng thứ tự |
| Q5 | Stop khi có lượt queued | Huỷ êm cả active + queued, không card lỗi, không pageerror |

Ghi chú: ca "gửi tin 2 khi stream qua UI ở drawer" **không tồn tại** và **không được thêm** — nếu thấy trong plan/ảnh cũ thì đổi N/A.

## 5. Persistence game chat (Task 2)

| # | Luồng | Kỳ vọng |
|---|---|---|
| P1 | Game chat 2 lượt → reload trang | Transcript còn (hoặc theo quyết định thiết kế: persist vào `chatMessages` với thread id game); kiểm `chatMessages` thật |
| P2 | Game chat → mở drawer cùng db | Không trộn transcript (game thread riêng) |
| P3 | Xoá lịch sử game (`clearTranscript`) | Xoá đúng scope (đã ghi pre-existing: xoá `chatMessages` + `teamMessages` của team thật, confirm-gated) — kiểm confirm + hậu quả |
| P4 | Backup/restore có transcript game | Round-trip giữ `replyToId`, thứ tự seq, cursor |

## 6. Routing hai chiều + history/search (Phase 3 nhưng UAT sớm)

| # | Luồng | Kỳ vọng |
|---|---|---|
| R1 | Gửi game chat reach agent nào? | 1 participant/broadcast đúng channel; không lẫn thread |
| R2 | Agent/leader trả lời (team run) hiện trong chat | Đúng `replyToId`, đúng thread |
| H1 | History view + search trên cả 3 shell | Tìm được turn cũ; mở đúng thread/tab |
| H2 | Seen/cursor | Cursor clamp đúng sau reload/restore |

## 7. Cổng pass

- 100% luồng ở §1–§5 PASS (bắt buộc để accept Task 2). §6 là thông tin, ghi fail nếu có nhưng không chặn accept Task 2 nếu Phase 3 chưa mở.
- Mỗi lần chạy: full 6 suite §7 vitest của wave q5y ×3 để không hồi quy, cộng suite mới của Task 2 nếu có.
- Ảnh chụp + dump IndexedDB cho mỗi luồng, lưu trong `.planning/quick/<task2-folder>/uat/`.
- Không PASS nào dựa trên mock hoặc "file tôi vừa sửa sạch" — phải full bộ.

## 8. Chuẩn bị kỹ thuật (đã dựng ở wave q5y, tái dùng)

- `uat/lib.mjs` (mẫu): `launch()`, `seed()` (endpoint/key/model + CR vào IndexedDB), `openChat()`, `send()`, `snapshot()`, `dbDump()`.
- Seed team thật cho S2/T1: `aiTeams`, `aiTeamMembers`, `aiEmployees`, `aiLeads`, `aiSkills`.
- Seed game roster cho S3: `aiEmployees` + `aiLeads` như wave q5y t4.
- Gateway: `curl -s http://localhost:3000/v1/models` để chọn alias; `POST /v1/chat/completions` thử tool-call trước khi chạy UAT.
