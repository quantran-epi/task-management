---
quick_id: 261129-h3z
slug: lam-media-docx-pptx-xlsx-perfect-phan-bi
title: Phân biệt SVG thật với sample code trong media pipeline DOCX/PPTX
date: 2026-11-29
status: complete
commit: 582671a0
---

# Quick Task 261129-h3z Summary

Rule `/<svg\b/i` coi mọi fence có chữ `<svg` là diagram, làm mất sample code của user. Thay bằng bộ phân loại dùng chung ở cả prepare và caption; sample code sống nguyên, SVG thật vẫn raster PNG, Mermaid có `<svg>` trong label vẫn render Mermaid.

## Changes

### Task 1 — classifier dùng chung, tách fenceRanges
- `src/utils/documentImageResolver.ts`
  - Thêm `classifyDiagramFence(code, taggedMermaid)`: tagged mermaid ưu tiên; SVG chỉ khi normalize xong BẮT ĐẦU bằng `<svg`; sau đó dòng code đầu tiên (bỏ trống/`%%`) khớp keyword Mermaid; còn lại `'none'`. Xóa hoàn toàn `/<svg\b/i` (~418, ~495).
  - Thay regex fence cũ bằng `FENCE_RE` sequential (`/^```([^\r\n]*)\r?\n([\s\S]*?)^```[ \t]*\r?$/gm`) để phân biệt chính xác label fence, tránh fence `js` nuốt fence SVG kế tiếp.
  - `fenceRanges` thu MỌI fence (kể cả 'none'); check outside-fence cho bare Mermaid và bare SVG dùng mảng này. Sample code có `<svg>...</svg>` không bị BARE_SVG_RE tách raster.
  - `captionUnresolvedDiagramBlocks`: label callback trả `null` = giữ nguyên match; fence 'none' không bị caption. Bare pattern chỉ áp dụng ngoài fence. Không đổi `sanitizeSvgForRaster`.

### Task 2 — regression tests
- `src/utils/__tests__/documentImageResolver.test.ts`: +3 assert/test — sample code giữ nguyên (`images.size===0`, render/rasterize không gọi, caption trả chuỗi gốc), SVG untagged vẫn `{kind:'svg', resolved:true}`, Mermaid label có `<svg>` đi đúng renderer.
- `src/services/ai/__tests__/svgMermaidRealChromeRegression.test.ts`: +1 test DOCX end-to-end sample `js` + SVG thật → zip có `word/media/*.png`, `word/document.xml` chứa sample escaped, không raw `<svg`.
- `src/services/ai/__tests__/fileGenerationTool.test.ts`: +1 test xlsx khoá `exportContentAsFile` nhận content gốc literal `<svg`, không prepare. Không đổi code production.

### Task 3 — verification + commit
- Scoped suite 6 file: 75/75 pass.
- `npx tsc --noEmit`: exit 0.
- 1 commit code duy nhất `582671a0` trên `pre-v1.6-baseline`; chỉ 4 path scope; không push, không đụng STATE.md/game/sketch/telegram.

## Deviations from Plan

### Auto-fixed Issues
1. **[Rule 1 — Bug] Regex fence cũ nuốt fence kế tiếp**
   - Found during: Task 2 (test DOCX mixed sample + SVG fail `images?.length === undefined`)
   - Issue: `/```(?:mermaid)?\s*\r?\n([\s\S]*?)```/gi` khớp từ opening ```js tới closing ``` của fence SVG kếNext, làm fence SVG biến mất và sample bị gộp chung.
   - Fix: thay bằng `FENCE_RE` sequential theo dòng opening/closing, dùng chung cho prepare lẫn caption.
   - Files: `src/utils/documentImageResolver.ts`, commit `582671a0`.
2. **[Rule 1 — Bug] Stale reference `fencedRanges` sau khi đổi tên biến**
   - Found during: Task 2 (`ReferenceError: fencedRanges is not defined`)
   - Issue: một check BARE_SVG_RE còn dùng tên biến cũ.
   - Fix: đổi sang `fenceRanges`.
   - Files: `src/utils/documentImageResolver.ts`, commit `582671a0`.

## Known Stubs

None.

## Threat Flags

None — sanitizer whitelist không nới, doctype/entity/script/external URL vẫn bị chặn; không thêm surface mới.

## Risks còn lại

- `FENCE_RE` yêu cầu closing fence đứng riêng một dòng (`^```[ \t]*\r?$`), đúng chuẩn Markdown; fence inline kiểu ```` ```code``` ```` trên cùng dòng vẫn không phải diagram (trước đây cũng không).
- Chưa chạy Chrome UAT trực tiếp cho luồng DOCX; bằng chứng là test zip thật trong jsdom (mock raster tại seam). MCP chrome-devtools không kết nối được trong phiên này.
- Không chạy full vitest theo quy tắc dự án (>1 giờ).
