# Task 3.1 — DLP cho đường ghi team/office (design)

Trạng thái: **CHỐT** (solution-architect Rev 9d + coordinator đo). Ngày 2026-12-01.

## Vì sao

Wave Task 2 đã push (`c8497be8`) gate DLP cho drawer + game. Đường **team/office** thì chưa:
`teamTranscriptRepo.ts` ghi `chatMessages` raw, và `teamEventLog.ts:163` ghi `teamMessages` raw.
**Cả hai bảng đều vào backup** (`restoreBackup.ts:59`, `exportBackup.ts:224`), nên tin nhắn agent
chứa PAN vào backup dạng plaintext.

Đây là lỗ **duy nhất còn lại** sau wave, và nó **không phải regression** của wave (đã annotate
`// ponytail: Task 3 — team về một cửa ghi` từ trước). Nhưng nó là lỗ bảo mật trong code đã push ⇒
làm ngay, không chờ Task 3 đầy đủ.

## Quyết định

**(a) Mask `teamMessages.content`.** Đúng ý DLP. Agent đọc tin đồng đội sẽ thấy
`411111••••••1111` thay vì raw. Nhất quán với H1 (drawer cũng chỉ giữ bản đã mask).

**(b) Làm ngay, task riêng `Task 3.1`**, không gộp vào Task D (đã push).

## Cơ chế

1. **Sanitize một lần ở đầu hàm** tại 3 creation site, dùng **cùng chuỗi** cho chat row + log row:
   - `saveTeamMessage` (`teamTranscriptRepo.ts:142`)
   - `dualWriteTeamMessage` (`:268`) — hiện truyền `input.content` raw cho `appendTeamMessageRow` (`:302`), PHẢI sửa
   - `insertReportMessage` (`:405`)
2. **`appendTeamMessageRow` (`teamEventLog.ts:163`) tự sanitize `content`** — choke point duy nhất,
   phủ `appendMessage` (`:171`) là đường log-only **không có chat row** (nếu bỏ, vẫn rò qua `teamMessages`).
3. **`supersedeTeamMessage` (`:434`) KHÔNG sanitize** — row đọc từ DB đã mask; sanitize lại là double-mask.
4. **Đường runtime (`teamRunCoordinator.ts:1866-1975`) KHÔNG đụng** — nó gọi `chatRepo.saveMessage`
   (đã gate) rồi projection với `row.content` (đã mask).
5. Dùng **`maskChatText`** (không viết hàm mask mới) để idempotence chỉ có một nguồn.
6. **Không clamp.** `TeamMessage.content` là `z.string()` không max (`backupSchemas.ts:900`); cấm copy
   helper clamp của grounding vào đây (sẽ cắt cụt tin nhắn team).

## Idempotence — đo, không đoán

`maskChatText(maskChatText(x, f), f) === maskChatText(x, f)` đúng cho 8 dạng input × 3 field type.
Nên (2) an toàn dù `appendProjectionInTransaction` truyền chuỗi đã mask. **Pin thành test** để lần sau
ai thêm rule phá idempotence thì đỏ ngay.

## Structure test

`chatDlp.structure.test.ts`: mở rộng detector + `EXPECTED` sang `teamMessages`
(`teamEventLog.ts` thành site mới). Note `ponytail` chỉ còn cho restore/delete.

## Test hành vi (không chỉ assert cấu trúc)

- PAN vào `saveTeamMessage` ⇒ cả `chatMessages` và `teamMessages` đã mask, **và**
  `chat.content === log.content` (hai projection một nguồn).
- PAN vào `appendMessage` (log-only, không có chat row) ⇒ `teamMessages` đã mask.
- `dualWriteTeamMessage` với PAN ⇒ chat row và log row **giống nhau** và đều mask.
- `supersedeTeamMessage` trên row đã có ⇒ content **không đổi** (không double-mask).
- Idempotence: `maskChatText` 2 lần === 1 lần (8 × 3 mẫu).

## Trần

Task này chỉ đóng leak **về sau**. Row raw đã ghi trước đó **không** được làm sạch; backup cũ vẫn
chứa raw. Restore là trusted path (§5.1) nên restore không sanitize. Backlog: "quét legacy team rows"
để sếp quyết riêng. **Đừng** tuyên bố "đã sạch dữ liệu cũ".
