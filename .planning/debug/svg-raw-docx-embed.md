---
status: resolved
trigger: "Bug từ Telegram 951666412: Fallback svg khi model tạo ảnh không khả dụng, nhúng vào file docx fail rồi, ko có ảnh trong file mà thay vào đó là đoạn code svg trong file, sửa triệt để đi, phải hoàn hảo"
created: 2026-11-28
updated: 2026-11-28
---

# SVG fallback bị ghi dưới dạng code thô trong DOCX/PPTX

## Symptoms (từ request, không tự suy diễn thành sự thật)

- Expected: khi `generate_image` không khả dụng, AI dùng SVG fallback; DOCX/PPTX phải chứa ảnh PNG thật (zip `word/media/*.png`, `ppt/media/*.png`), markdown không chứa `<svg` hay `data:image/svg`.
- Actual: DOCX không có ảnh, thay vào đó là đoạn code SVG dạng text.
- Timeline: đã có worker `261128-tb5` commit `5ca27247`, `df97d45b`, `126c52c6`, `75992f27`, `17e5d996` (whitelist + raster SVG → PNG, UAT stub) nhưng lỗi vẫn tái diễn trong thực tế.
- Reproduction: yêu cầu AI tạo tài liệu có ảnh khi endpoint/model ảnh không khả dụng → AI sinh SVG fallback → tải DOCX/PPTX về → zip có code SVG thay vì media PNG.

## Constraints

- Không vá víu; fix đúng owner quyết định embed image: resolver / image paths / `exportContentAsFile` / AI tool contract / serialization.
- Kiểm tra cả PPTX.
- Viết test RED trước (assert DOCX zip có `word/media/*.png`, markdown KHÔNG chứa `<svg`/`data:image/svg`), sau đó GREEN + `tsc`/`eslint` scoped + Chrome UAT thật với endpoint ảnh stub fail deterministic, không dùng credentials.
- Chỉ commit scope SVG fallback + test/evidence; KHÔNG push.
- Tránh xung đột: `task-management-ctximpl` đang sửa context menu (DocListPane/SystemTable/tests); gradient idle.
- Báo cáo: hash commit, kết quả zip inspection, `file:line` root cause. Tiếng Việt ngắn.

## Current Focus

- hypothesis: confirmed — tool artifact `content` giữ raw `args.content` trong khi blob export dùng markdown đã raster; re-download dùng content gốc + map key data URL nên fence `svg` bị parser ghi thành text. Thêm: sanitizer chặn `url(#id)` gradient và bare `<svg>` không được raster.
- next_action: done — fix tại owner + GREEN test + Chrome UAT.

## Resolution

- root_cause: `aiTools.ts` `generate_file`/`generate_pptx` trả `content: String(args.content)` chưa rewrite vào `ChatGeneratedFile`, trong khi blob export dùng `contentForExport` (SVG đã raster thành PNG). `ChatMessageBubble.handleDownloadGeneratedFile` re-export từ `file.content` gốc → DOCX parser ghi fence ```svg thành text, map ảnh (key data URL) không khớp. `documentImageResolver.sanitizeSvgForRaster` cũng chặn `url(#id)` (gradient AI hay dùng) và `prepareDocumentImages` không xử lý bare `<svg>` inline.
- fix: trả `contentForExport` trong tool result (`aiTools.ts:5112`, `:5131`); cho phép `url(#id)` nội bộ có id được định nghĩa trong SVG (`documentImageResolver.ts:59-100`); raster bare inline `<svg>` trong `prepareDocumentImages` (`documentImageResolver.ts:413-430`); thêm 4 test end-to-end tool→artifact→zip + 2 test resolver.
- verification: RED `svgFallbackExport.test.ts` fail (`result.content` chứa `<svg`), GREEN 4/4; scoped 6 files 58/58 pass thêm 2 test mới (23/23 resolver+export); tsc không lỗi trong file scope (lỗi còn lại pre-existing ở `NotesPopoutView`/`CRExplorerMilestones`); eslint sạch; Chrome UAT thật `uat.cjs` exit 0, `errors: []`, DOCX `word/media/*.png`, PPTX `ppt/media/image-2-1.png`, XML/zip không `<svg`. Endpoint ảnh stub fail deterministic, không credentials.
- specialist_review: none — không có skill mapping cho hint general trong session này (không có Agent tool để dispatch).
- commit: `20fcacac` trên `pre-v1.6-baseline`, KHÔNG push. Zip inspection: DOCX `word/media/addf542f96f0d60749695b95fd761e0f7526e3ae.png`, PPTX `ppt/media/image-2-1.png`.
