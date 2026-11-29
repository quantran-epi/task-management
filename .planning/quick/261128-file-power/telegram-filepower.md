# Báo cáo trace: năng lực xử lý file đầu vào của AI chat TaskMate

**Ngày:** 2026-11-28
**Phạm vi:** Chỉ điều tra khả năng ĐỌC/XỬ LÝ file đầu vào (upload/attach, parse, tool, provider, giới hạn, DLP) trên AI chat/standalone/team/Telegram. Không đụng mảng tạo DOCX/PPTX/ảnh đầu ra (worker `docmedia` lo).

## TL;DR

- TaskMate hiện **không có upload file local kiểu ChatGPT**. Composer AI chat chỉ đính kèm **đường dẫn SSH remote**; nội dung file chỉ vào prompt khi model gọi tool SSH FS. Luồng local FileReader đã bị xoá có chủ đích trong quick `261128-i9x`.
- Đọc được: text/code (paging dòng) + DOCX/XLSX/PDF (progressive theo vùng). Không OCR ảnh scan, không vision/image input, không parse PPTX và không có DLP riêng cho nội dung file đầu vào.
- Surface: drawer/standalone/team dùng chung tool family `ssh_attached_file_*`; Telegram **chỉ text**, không nhận document/photo từ Bot API.
- Provider đi qua 9router OpenAI-compatible `/v1/chat/completions`; payload message `content` là string, không có content-block đa phương thức.

## 1. Hiện trạng

### 1.1 Attach / upload

- Nút “Duyệt tệp SSH từ xa” có mặt ở mọi composer AI chat; gate là `onAttachFile || onAttachFiles`, không còn là standalone-only: `src/components/ai/ChatInputBar.tsx:827-840`, `src/components/ai/ChatInputBar.tsx:937-944`.
- Browser SFTP liệt kê metadata (tên, kích thước, ngày), tìm tên bằng `find -iname | head -n 201` có `callId` cancel. Attach **không đọc nội dung**, chỉ trả path chuẩn hoá: `src/components/ai/StandaloneSshFileBrowser.tsx:103`, `:173`, `:142-180`.
- Path lưu thành `ChatMessage.attachments`; chip tin nhắn bền sau reload/backup: `src/types/models.ts:321`, `src/validation/backupSchemas.ts:332`, `e2e/aiChatSettings.spec.ts:394-466`.
- Local file input/PaperClip/`select_local_file`/FileReader/`window.confirm` đã bị xoá; guard source-level chặn regress: `.planning/quick/261128-i9x-b-attach-file-local-d-ng-ssh-attach-cho-/261128-i9x-SUMMARY.md`, `src/components/ai/__tests__/chatInputBarAttach.test.ts:8-25`.
- `@file:`/markdown `file:` vẫn được nhận diện nhưng chỉ là **identity/path** đưa vào attached set, không tự đọc file: `src/services/ai/contextGrounding.ts:445-490`, `src/components/ai/AIChatDrawer.tsx:1530-1536`.

### 1.2 Tool đọc nội dung

| Tool | Chức năng | Evidence |
|---|---|---|
| `ssh_attached_file_info` | format/size/count + gợi ý range tiếp theo | `src/services/ai/aiTools.ts:2286-2302`, `src/services/ai/sshFsToolService.ts:511-530` |
| `ssh_attached_file_search` | `find -iname` (≤200) hoặc grep nội dung | `src/services/ai/sshFsToolService.ts:535-613` |
| `ssh_attached_file_read` | text/code paging; PDF trang; XLSX sheet/ô; DOCX block | `src/services/ai/sshFsToolService.ts:624-680` |
| `ssh_read_document` | đọc toàn DOCX/XLSX/PDF rồi cắt 24k (đường cũ, vẫn advertised) | `src/services/ai/aiTools.ts:2272-2285`, `src/services/ai/sshFsToolService.ts:312-362` |
| `ssh_read_file_page`, `ssh_list_dir`, `ssh_grep_files` | text/log/config, danh sách remote, grep | `src/services/ai/aiTools.ts:2218-2268`, `src/services/ai/sshFsToolService.ts:176-306`, `:367-451` |
| `git_read` | đọc repo remote scoped (team/remote target) | `src/services/ai/aiOrchestratorLoop.ts:44-70`, `src/services/ai/office/teamTools.ts:376-429` |

- Prompt dặn model **chỉ** đọc qua 3 tool attached-file với path chính xác: `src/components/ai/AIChatDrawer.tsx:179-195`. Tool family được advertise trên standalone/dock/team, không gate bởi `isStandaloneChat`: `src/services/ai/chatTurnTools.ts:13-16`, `:154-195`, `src/services/ai/aiTools.ts:5344-5354`.
- Sanitize + chống injection: strip control chars/forge tag + `wrapField` nonce: `src/services/ai/browserFileReader.ts:14-27`, `src/services/ai/untrustedData.ts:1-36`, `src/services/ai/sshFsToolService.ts:507-509`.

### 1.3 Parse theo định dạng

| Định dạng | Hỗ trợ | Giới hạn | Evidence |
|---|---|---|---|
| txt/md/json/yaml/xml/sql/log/ts/js… | text-line paging | 500 dòng/lần | `src/services/ai/browserFileReader.ts:8-12`, `src/services/ai/sshFsToolService.ts:658-659` |
| CSV/TSV | chỉ như text thường, không parser bảng | cùng cap dòng | `src/services/ai/browserFileReader.ts:8-12` |
| DOCX | mammoth (đường cũ) + JSZip block index `word/document.xml` (đường progressive) | 200 block/lần, 24k ký tự cap | `src/services/ai/sshDocumentParser.ts:189-216`, `:270-287`, `:413-439` |
| XLSX | ExcelJS, sheet + row/col range | 200 hàng × 50 cột/lần | `src/services/ai/sshDocumentParser.ts:105-133`, `:365-390` |
| PDF | pdfjs-dist text layer, theo trang | 20 trang/lần; scan PDF có `SCAN_NOTE`, không OCR | `src/services/ai/sshDocumentParser.ts:137-164`, `:29`, `:331-355` |
| PPTX | **không đọc** (chỉ tạo đầu ra) | — | `package.json` có `pptxgenjs`, không có tool parse pptx |
| Ảnh | **không đọc nội dung cho AI**. Tool generate/attach ảnh là đầu ra hoặc gắn vào note | — | `src/services/ai/aiTools.ts:1467`, `:4517-4530`, `src/services/ai/contextGrounding.ts:324-339` |

File tối đa 10 MB ở Rust SFTP (check stat + `take(cap+1)` trước đọc): `src-tauri/src/ssh_service.rs:343-381`. Prompt/tool cap 24k ký tự cho text trích xuất: `src/services/ai/sshDocumentParser.ts:27-38`.

### 1.4 Surface và kiểm soát

- Drawer/standalone/team: cùng tool family; team chặn attachment ngoài team/task scope, fail closed `ATTACHMENT_OUT_OF_SCOPE`: `src/services/ai/office/teamRunCoordinator.ts:161-180`, `:1683-1715`. Executor so sánh path sau normalize với attached set, không fallback host/path: `src/services/ai/sshFsToolService.ts:470-500`.
- Telegram: ingress **chỉ text**. Rust `TelegramInboundPayload` có `text`, không có `document/photo/caption`; gateway chỉ emit khi `msg.text` tồn tại: `src-tauri/src/telegram_gateway.rs:16-27`, `:206-227`. Payload TS cũng chỉ text: `src/services/telegram/telegramTypes.ts:59-68`. Không có `attachedPaths/attachmentScope` trong turn Telegram: `src/services/telegram/telegramChatTurn.ts:161-166`; 3 tool attached-file bị `executeAiTool` từ chối khi thiếu attached set: `src/services/ai/aiTools.ts:2487-2509`.
- SSH legacy tool vẫn được advertise khi có config, model tự truyền path bất kỳ trên host đã cấu hình: `src/services/ai/chatTurnTools.ts:96-103`. Với remote target thì path bị confine vào repo: `src/services/ai/sshFsToolService.ts:147-169`.
- DLP: `scanOutboundUserText` hiện **disabled**, trả `[]`: `src/services/dlp/dlpScanner.ts:398-400`. DLP/publish flow chỉ áp dụng khi đẩy Markdown lên Knowledge daemon sau preview: `src/services/knowledge/publishOrchestrator.ts:94-125`; không có DLP/preview cho nội dung file đưa vào chat.

### 1.5 Provider/model

- Chat dùng endpoint OpenAI-compatible `/v1/chat/completions` qua 9router; Tauri proxy cho phép HTTPS hoặc localhost/private HTTP; body JSON string: `src/services/ai/nineRouterClient.ts:200-240`, `src-tauri/src/ai_proxy.rs:53-66`, `:83-130`.
- `ChatCompletionMessage.content` chỉ là `string | null`; không có content-array (`image_url`, `input_image`), nên **không có vision input** dù model có hỗ trợ: `src/services/ai/types.ts:14-36`.
- Model lấy từ `/v1/models` do người dùng cấu hình; whitelist device/Telegram là tên model, không phải capability flag: `src/services/ai/nineRouterClient.ts:80-126`, `src/services/telegram/telegramDevicePolicy.ts:87-94`.

## 2. Gap so với trải nghiệm ChatGPT

1. **Không kéo-thả/chọn file local trực tiếp**. Phải có SSH host + base path, file phải nằm trên remote. Với người dùng chỉ có file trên máy Tauri, trải nghiệm này xa kiểu ChatGPT.
2. **Không image/vision**: gửi ảnh cho AI đọc nội dung/OCR là không được; ảnh hiện chỉ là artifact đầu ra hoặc attachment note.
3. **Không OCR scan/PDF ảnh**: `SCAN_NOTE` chỉ báo “có thể là ảnh scan, không hỗ trợ OCR”.
4. **Không PPTX input**, CSV không có parser bảng (chỉ text).
5. **Không auto-index/dùng nhiều file cùng lúc như upload**: model phải gọi tool từng path/range; nếu path nằm ngoài attached set thì từ chối.
6. **Telegram không có file**: không document/photo ingress, không downloadFile, không tool gắn path Telegram.
7. **DLP cho file input chưa có**: sanitize chống prompt injection có, nhưng scan dữ liệu nhạy cảm không chạy ở luồng chat.
8. **Context cap nhỏ** (24k ký tự/tool result) nên tài liệu lớn cần nhiều vòng tool; dễ bị tool-loop dài.

## 3. Phương án đề xuất (xếp theo effort/risk/value)

### A. Quick win, rủi ro thấp

1. **Thêm CSV/XLSX-like parsing cho CSV/TSV vào `sshDocumentParser`** — dùng luôn text path, tách delimiter, trả row index. Effort thấp, value trung bình, risk thấp. Giữ cap hiện tại.
2. **Thêm tool `read_note_attachment_text` cho note attachment có caption/text** (không phải ảnh) hoặc cho phép đọc metadata + body note đã lưu. Effort thấp, value trung bình, không thêm dependency.
3. **Hiện rõ capability trong UI**: nhãn “SSH path”, tooltip giải thích không upload local, không OCR, ≤10 MB. Effort rất thấp, risk thấp, value UX cao.
4. **Thu hẹp legacy `ssh_read_document`/SSH path tự do**: khi có attached set, ưu tiên `ssh_attached_file_*`; nếu không có target/attachment, từ chối path host-wide. Giảm bề mặt đọc ngoài scope, risk thấp—trung bình (có thể break script cũ).

### B. Trung hạn, value cao

5. **Local desktop file attach có chủ đích (Tauri-native)**: dùng native dialog chọn file → copy vào một staging directory do app quản lý (IndexedDB Blob hoặc `appDataDir`) → sinh **local identity** (URI/path) → dùng chung `AttachmentScope` hiện tại nhưng executor đọc local thay vì SSH. Không travel file bytes qua prompt; parse vẫn dùng mammoth/exceljs/pdfjs có sẵn. Effort trung bình, value rất cao (đây là gap lớn nhất), risk trung bình: cần thiết kế lại scope, cap, DLP và backup (không export bytes file).
   - Điểm nối: `ChatInputBar.tsx:827-840` (nút), `AIChatDrawer.tsx:1520-1536` (attached set), `sshFsToolService.ts:470-500` (validate), `sshDocumentParser.ts` (parser).
   - Gợi ý giữ abstraction: `AttachmentScope` thành discriminated union `{kind:"ssh", path}` | `{kind:"local", id}`; model vẫn chỉ thấy identity, không thấy host/path tuỳ ý.
6. **Vision input có capability gate**: mở rộng `ChatCompletionMessage.content` thành content-block, chỉ khi provider/model được cấu hình là multimodal. Ảnh đính kèm local/Telegram resize + base64 data URL; DLP/preview trước khi gửi. Effort trung bình—cao, value cao, risk cao (payload lớn, chi phí, privacy). Không làm khi provider hiện tại không hỗ trợ.
   - Điểm nối: `src/services/ai/types.ts:14-36`, `src/services/ai/nineRouterClient.ts:200-240`, `src/services/ai/untrustedData.ts:1-36`.
7. **Telegram file ingress**: mở rộng Rust `TelegramInboundPayload` + polling để nhận `document`/`photo`, `getFile`/download bounded (≤10 MB), lưu staging, rồi dùng chung local attach scope. Effort trung bình—cao, value trung bình—cao, risk cao (Bot API, quota, privacy, preview/DLP). Phải có admin scope gate như mutation: `src/services/telegram/telegramMutationSession.ts:312`.

### C. Dài hạn, rủi ro cao

8. **OCR local**: Tauri-side hoặc WASM OCR cho PDF scan/ảnh. Repo đã có embedding ONNX cho knowledge stack nhưng chưa có OCR; cần dependency mới hoặc daemon. Effort cao, risk cao, value trung bình—cao. Chỉ nên làm sau khi có local attach + DLP.
9. **ChatGPT-style workspace files**: index toàn bộ thư mục người dùng chọn, semantic search + citations, auto-attach theo câu hỏi. Trùng một phần knowledge stack hiện có; cần đánh giá trước khi xây lại.

## 4. Khuyến nghị

Sếp nên đi theo trình tự: **(3) UI honesty → (1) CSV parse → (4) siết legacy SSH → (5) local desktop attach có DLP → (6/7) vision/Telegram → (8) OCR**. Lợi ích lớn nhất là (5): biến “chỉ SSH path” thành “chọn file trên máy” mà vẫn giữ local-first, không server runtime, tận dụng parser/tool family có sẵn. Không nên thêm OCR hay vision trước khi có DLP cho file input.

## 5. Tài liệu/artifact liên quan

- `.planning/quick/261126-r13-sua-thiet-ke-261126-qag-claude-code-styl/CLAUDE-STYLE-ATTACH-DESIGN.md` — progressive SSH attach design (standalone-only ban đầu).
- `.planning/quick/261126-rfx-implement-ssh-attached-file-progressive-/261126-rfx-PLAN.md` — override: core reader shared standalone/dock/team.
- `.planning/quick/261128-i9x-b-attach-file-local-d-ng-ssh-attach-cho-/261128-i9x-SUMMARY.md` — lý do bỏ local FileReader attach.
- `docs/traces/ai-chat-and-telegram-trace.md`, `docs/traces/unified-ai-chat-pipeline.md` — pipeline chat/Telegram (không nhắc upload file).
- `e2e/aiChatSettings.spec.ts:394-584` — E2E attach SSH, tool family, team scope refusal.

## 6. Ghi chú phạm vi

- Không đánh giá output DOCX/PPTX/generate_image; worker `docmedia` đang xử lý riêng.
- Báo cáo này chỉ điều tra, không sửa code production, không commit.
