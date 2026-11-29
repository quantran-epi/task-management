---
quick_id: 261129-gql
slug: fix-regression-docx-sau-7ebc0e31
description: Fix regression DOCX sau commit 7ebc0e31 — đúng 4 điểm reviewer REJECTED, không mở rộng phạm vi
date: 2026-11-29
---

# Quick Task 261129-gql: Fix regression DOCX sau 7ebc0e31

Mục tiêu: khôi phục đúng hành vi sau commit `7ebc0e31` — non-DOCX/PPTX export giữ content gốc, test khớp chữ ký `exportContentAsFile` mới, fence Mermaid không tag được nhận ở mọi choke point DOCX/PPTX, webp bị reject có reason rõ. Không đụng game/sketch/telegram, không thêm dependency, không push.

Patch dở hiện có trong working tree (`contentForExport` ở `aiTools.ts:5071`, 3 spy args ở `fileGenerationTool.test.ts:74/95/138`) ĐÃ ĐÚNG hướng — GIỮ LẠI, chỉ bổ sung assert khóa hành vi. Không revert mù quáng.

## Task 1: Khóa content routing và chữ ký export trong generate_file

<task type="auto">
  <name>Task 1: Giữ patch contentForExport, chuẩn hóa 3 spy, thêm assert xlsx content thật</name>
  <files>
src/services/ai/aiTools.ts
src/services/ai/__tests__/fileGenerationTool.test.ts
  </files>
  <action>
Trong `src/services/ai/aiTools.ts` case `generate_file`: giữ nguyên dòng patch dở `const contentForExport = resolvedContent ?? String(args.content ?? '');` và comment đi kèm. `resolvedContent` chỉ được gán trong nhánh `(format === 'docx' || format === 'pptx')`; mọi format khác (xlsx/csv/md/txt) phải đi content gốc `String(args.content ?? '')`. Đảm bảo cả 3 nơi dùng đều nhận `contentForExport`: lời gọi `exportPresentationAsFile` (~5099), lời gọi `exportContentAsFile` (~5118), và field `content` trong payload JSON (~5113 cho pptx, ~5133 cho phần còn lại). Không đổi chữ ký `exportContentAsFile` (đã có `db` ở args cuối), không đổi choke point trong `fileExport.ts`.

Trong `src/services/ai/__tests__/fileGenerationTool.test.ts`: giữ 3 patch args đã có — dòng ~74 spy docx nhận `(content, 'project-report.docx', 'docx', false, undefined, fakeDb)`, dòng ~96 spy ảnh nhận `(content, 'report.docx', 'docx', false, expect.any(Map), expect.anything())`, dòng ~140 spy xlsx nhận `(rawContent, 'workload-data', 'xlsx', false, undefined, fakeDb)`. Bổ sung vào test xlsx `'executes generate_file for xlsx table and respects explicit format param'`: khai báo `const rawContent = '| Task | Hours |\n| Task A | 10 |\n| Task B | 20 |'`, dùng nó cả ở args và trong `expect(exportSpy).toHaveBeenCalledWith(...)`, rồi assert thêm `expect(JSON.parse(resultStr).content).toBe(rawContent)` — spy + payload cùng khẳng định workbook nhận content thật, không phải chuỗi rỗng. Giữ nguyên `expect(result.sizeBytes).toBeGreaterThan(100)` làm bằng chứng blob XLSX có ô. Không thêm unzip workbook: spy + payload + sizeBytes đã đủ theo đề bài, giữ test nhanh.
  </action>
  <verify>
    <automated>npx vitest run src/services/ai/__tests__/fileGenerationTool.test.ts --reporter=verbose</automated>
  </verify>
  <done>
11/11 test trong file pass, trong đó ca repro `filename:'workload-data', format:'xlsx'` spy nhận đúng markdown bảng gốc, `result.content` bằng content gốc, `sizeBytes > 100`; 3 spy docx/pptx khớp chữ ký 6 args có `db` cuối; working tree giữ patch cũ, không có revert.
  </done>
</task>

## Task 2: Dùng chung contract fence Mermaid không tag + reason webp rõ

<task type="auto">
  <name>Task 2: Sửa MERMAID_FENCE_RE và caption theo contract extractMermaidBlocks; ghi rõ lý do reject webp</name>
  <files>
src/utils/documentImageResolver.ts
src/utils/__tests__/documentImageResolver.test.ts
  </files>
  <action>
Trong `src/utils/documentImageResolver.ts`: đổi const `MERMAID_FENCE_RE` (~line 151) từ `/```mermaid[ \t]*\r?\n([\s\S]*?)```/gi` sang đúng contract của `diagramSaveBridge.extractMermaidBlocks`: `/```(?:mermaid)?\s*\r?\n([\s\S]*?)```/gi`, comment ghi rõ "same contract as extractMermaidBlocks — tagged and bare fences". Trong `captionUnresolvedDiagramBlocks` (~line 486) thay regex mermaid `/```mermaid[ \t]*\r?\n[\s\S]*?```/gi` bằng cùng contract `/```(?:mermaid)?\s*\r?\n[\s\S]*?```/gi`. Giữ nguyên regex SVG, bare-mermaid fallback của `prepareDocumentImages` (~line 421) và fallback trong `captionUnresolvedDiagramBlocks` (~line 489), giữ nguyên bước `stripAnsiSequences` trước khi match. KHÔNG import `extractMermaidBlocks` từ `diagramSaveBridge`: module đó kéo `db`/`noteRepo`/`layoutStore`, và resolver đã import `stripAnsiSequences` từ module này — replica regex tại chỗ là tối giản, không thêm file, không đổi 5 consumer của `diagramSaveBridge` (aiTools, RemoteFileViewer, RemoteTerminalPanel, tests). Bare fenced block như ```\nflowchart TD...``` phải được `renderMermaidToPng` xử lý y hệt block có tag ```mermaid```.

NIT webp: giữ hành vi reject (không đổi `extensionForMime`, không thêm dependency, không raster webp). Thêm comment ngay nhánh fallback của `extensionForMime` (~line 175): webp/avif và svg+xml bị loại có chủ đích vì `docx.ImageRun`/BMP path chỉ nhận jpeg|png|gif|bmp; svg+xml đi riêng qua `SVG_DATA_IMAGE_RE` raster PNG. Comment trên cùng file (~line 5-6) đã có lý do — bổ sung reason ngắn tại hàm để reviewer không phải đoán.

Trong `src/utils/__tests__/documentImageResolver.test.ts`: import thêm `captionUnresolvedDiagramBlocks`. Thêm 1 test dùng deps inject (`render` trả fake SVG, `rasterize` trả bytes) với input fence KHÔNG TAG: `'```\nflowchart TD\n  A-->B\n```'` — assert `prepared.images.size === 1`, `prepared.markdown` chứa `![Sơ đồ](data:image/png;base64,` và không còn ```` ``` ````, `deps.render` nhận đúng code `flowchart TD\n  A-->B`. Thêm 1 test caption với cùng input untagged: `captionUnresolvedDiagramBlocks(...)` chứa `[Sơ đồ Mermaid: không thể hiển thị]` và không chứa `flowchart`. Giữ test `'accepts BMP data URL but rejects webp/SVG...'` nhưng đổi tên/case để nêu rõ reason: webp không được raster vì DOCX ImageRun chỉ nhận jpg|png|gif|bmp; vẫn assert `extensionForMime('image/webp')` null và `resolveDocumentImage(webp data URL)` null. Không đổi behavior webp.
  </action>
  <verify>
    <automated>npx vitest run src/utils/__tests__/documentImageResolver.test.ts --reporter=verbose && npx tsc --noEmit</automated>
  </verify>
  <done>
Mọi test resolver pass gồm 2 ca mới (fence không tag render thành PNG, fence không tag được caption), `captionUnresolvedDiagramBlocks` không để lọt code Mermaid thô; test webp giữ reject nhưng có reason rõ trong tên test/comment; `tsc --noEmit` sạch; không module mới, không import cycle.
  </done>
</task>

<verification>
- Chạy scoped: `npx vitest run src/services/ai/__tests__/fileGenerationTool.test.ts src/utils/__tests__/documentImageResolver.test.ts --reporter=verbose`
- Không chạy full vitest (quy tắc dự án: >1 giờ).
- `npx tsc --noEmit`, self-review diff (`git diff`), commit riêng theo convention quick task. Không push.
</verification>

<source_coverage>
| Điểm reviewer | Task | Trạng thái |
|---|---|---|
| 1. `generate_file` chỉ dùng resolvedContent cho docx/pptx; xlsx repro không rỗng | Task 1 | Covered — giữ patch + assert spy/payload |
| 2. 3 test fail do chữ ký `exportContentAsFile` thêm db | Task 1 | Covered — 6 args spy + assert content thật |
| 3. Fence Mermaid không tag trên DOCX/PPTX, tránh import cycle | Task 2 | Covered — local contract replica |
| 4. webp drop im lặng: reason rõ ở code + test | Task 2 | Covered — comment + tên test, behavior giữ nguyên |
</source_coverage>
