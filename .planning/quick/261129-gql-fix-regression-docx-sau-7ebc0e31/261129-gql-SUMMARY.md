# Quick Task 261129-gql Summary

Fix 4 điểm reviewer REJECTED sau commit `7ebc0e31`: non-DOCX export giữ content gốc, chữ ký `exportContentAsFile` có `db`, fence Mermaid không tag được xử lý tại mọi choke point DOCX/PPTX, webp reject có reason rõ. Không dependency mới, không push, không đụng game/sketch/telegram.

## Commits

| Task | Hash | Message |
|------|------|---------|
| 1 | `0ba3b5cb` | `fix(261129-gql): keep original content for non-document exports` |
| 2 | `c03b0a27` | `fix(261129-gql): handle untagged Mermaid fences and document webp rejection` |
| 3 | `2a48b1c4` | `fix(261129-gql): route untagged SVG fences through SVG raster path` |

## Files

- `src/services/ai/aiTools.ts` — giữ `contentForExport = resolvedContent ?? String(args.content ?? '')`; dùng ở cả 3 nơi (pptx export, generic export, payload `content`). Patch dở trong working tree được giữ, không revert.
- `src/services/ai/__tests__/fileGenerationTool.test.ts` — 3 spy khớp chữ ký 6 args có `db` cuối; test xlsx repro dùng `rawContent` cho cả args/spy/payload, giữ `sizeBytes > 100`.
- `src/utils/documentImageResolver.ts` — `MERMAID_FENCE_RE` và regex caption đổi sang `/```(?:mermaid)?\s*\r?\n([\s\S]*?)```/gi` cùng contract `extractMermaidBlocks`; comment reason webp tại `extensionForMime`; phân loại fence không tag theo nội dung (`<svg\b` → `kind: 'svg'`) ở cả `prepareDocumentImages` và `captionUnresolvedDiagramBlocks`.
- `src/utils/__tests__/documentImageResolver.test.ts` — import `captionUnresolvedDiagramBlocks`; test fence không tag render PNG và caption; test fence không tag chứa SVG đi đường raster SVG (mermaid render không được gọi) + caption SVG; tên test webp nêu rõ lý do `docx.ImageRun` chỉ nhận jpg|png|gif|bmp.

## Verification

- `npx vitest run src/services/ai/__tests__/fileGenerationTool.test.ts --reporter=verbose` — 10/10 pass. Plan ghi 11/11 nhưng file thực có 10 test; không có test nào bị bỏ sót.
- `npx vitest run src/utils/__tests__/documentImageResolver.test.ts --reporter=verbose` — 23/23 pass sau commit 2 (trước commit 3).
- `npx vitest run <5 file theo coordinator> --reporter=dot` — 60/60 pass, exit 0, sau commit 3. 5 file: `documentImageResolver.test.ts`, `fileGenerationTool.test.ts`, `svgMermaidRealChromeRegression.test.ts`, `fileExport.test.ts`, `pptxExport.test.ts`.
- `npx tsc --noEmit` — lần đầu (trước commit 3) exit 1 với 1 lỗi pre-existing `src/components/ai/aiOfficeGameModel.ts(554,10): TS6133 'cachedNavEdge' declared but never read` từ worker `261129-bva`; không sửa, nằm ngoài 4 file target. Lần chạy lại sau commit 3: exit 0, 0 lỗi (worker khác đã sửa lỗi đó). Không chạy full vitest theo quy tắc dự án.
- Self-review `git diff`: sạch trên 4 file target sau commit; `git diff --diff-filter=D HEAD~1 HEAD` không có deletion ngoài ý muốn.

## Deviations

- Plan nói 11/11 test cho Task 1 — thực tế 10 test trong file; đây là sai số đếm trong PLAN, không phải thiếu test. Không tạo test thừa chỉ để đạt con số.
- Coordinator self-review phát hiện regression sau commit 2: regex Mermaid mới khớp cả fence không tag chứa `<svg>`, khiến SVG đi nhầm `renderMermaidToPng` và caption sai nhãn. Đã fix ở commit 3 bằng phân loại theo nội dung; không mở rộng phạm vi file.
- Lần đầu `tsc --noEmit` có lỗi pre-existing ở `aiOfficeGameModel.ts` (ngoài scope), không sửa; lần chạy lại đã sạch.

## Risk còn lại

- Regex replica `/```(?:mermaid)?\s*\r?\n...```/gi` là bản sao contract của `diagramSaveBridge.extractMermaidBlocks`, không import trực tiếp để tránh kéo `db`/`noteRepo`/`layoutStore` và import cycle. Nếu contract bên bridge đổi trong tương lai, phải cập nhật đồng thời 2 chỗ trong resolver, kèm rule phân loại SVG untagged.
- Phân loại untagged dùng `/<svg\b/i` trên nội dung; một fence có chữ `<svg` trong prose/comment Mermaid có thể bị coi là SVG. Đây là trade-off có chủ đích để ưu tiên đường raster SVG an toàn; test hiện tại phủ 2 nhánh.
- `\s*` (theo đúng PLAN) rộng hơn `[ \t]*` cũ: một fence có trailing newline kiểu ```mermaid\n\ncode``` vẫn khớp; đây là hành vi mong muốn theo contract bridge.
- webp/avif vẫn bị drop (không raster) — đúng thiết kế, chỉ rõ reason bằng comment + tên test. Nếu sau này cần webp trong DOCX, phải thêm bước raster sang PNG có kiểm soát.
- Chưa chạy UAT Chrome theo yêu cầu vì plan chỉ định scoped vitest + tsc + self-review; runtime MCP chrome-devtools không kết nối được trong phiên này.
