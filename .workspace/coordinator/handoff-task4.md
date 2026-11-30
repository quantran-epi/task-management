# Handoff — Task 4 (team → registry): điều kiện tiên quyết

Trạng thái: **KHÔNG làm đêm 2026-12-01**. Đã có 2 lần architect nói rõ (Rev 9e).

## Vì sao không làm

`teamRunCoordinator.ts` (4791 dòng) sở hữu vòng đời turn qua **ba cổng**:
`scheduler.acquire`, `leadTurnChain`, `agentDeferreds` — cộng `assignmentControllers`,
`retiredAssignmentIds`, `finalizeAttempt`. Đưa turn vào `ConversationRuntimeRegistry` sẽ là
**owner thứ hai** cho cùng một turn (vỡ §0.2 Task 2 design + post-condition Phase 1
"chat row ⇒ log row trong cùng transaction"), và tạo 3 lớp serialize tranh nhau
(registry per-key + scheduler + leadTurnChain) với thứ tự không ai định nghĩa.

## Phải chốt TRƯỚC khi viết design

**Scheduler bị registry THAY hay chỉ BỌC?**

- *Thay*: registry phải học `acquire/release`, giới hạn concurrency theo team, fairness giữa agent.
  Đây là rewrite ~1500 dòng logic coordinator. Rủi ro: team run là feature đang dùng.
- *Bọc*: scheduler vẫn owner; registry chỉ biết "một turn đang chạy cho key này". Cần định nghĩa
  ai thắng khi registry nói busy mà scheduler nói free (hoặc ngược lại). Ít rủi ro hơn, nhưng
  phải chứng minh được registry không phải owner thứ hai — nghĩa là `releaseView`/`abort` phải
  đi qua coordinator, không đi thẳng registry.

## Bằng chứng cần có trước khi chọn

1. Đo số turn đồng thời tối đa thực tế trong 1 team (scheduler hiện cho bao nhiêu).
2. Bảng: với mỗi method của registry (`submit`, `releaseView`, `abort`, `abortAll`), coordinator
   tương ứng làm gì, và nếu cả hai cùng làm thì ai thắng.
3. Test post-condition "chat row ⇒ log row" phải **giữ xanh** qua cả hai hướng.

## Việc đã xong thay thế (đừng làm lại)

- Task 3.1 (`d8eef052`): DLP gate một cửa cho team/office — 5 creation site + choke point.
- Task 3.5 (`a5424a6d`): `saveRuntimeTeamMessage` gate cả `content` + `generatedFiles[].content` + `grounding`
  (trước đó 2 field sau raw ⇒ leak vào backup).
- Task 3.2/3.3: UI game shell (Clear disabled nhìn thấy được, header 2 hàng ở 560px).
- Task 3.4: ImportPreviewModal phân biệt TOO_OLD/TOO_NEW/hỏng thật, envelope không in "N/A",
  nhãn lỗi tiếng Việt, message TOO_OLD đúng nghĩa (một nguồn `MIN_SUPPORTED_BACKUP_SCHEMA_VERSION`).
