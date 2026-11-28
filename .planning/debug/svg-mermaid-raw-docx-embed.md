---
status: resolved
trigger: "Nhiệm vụ từ Telegram 951666430: 'Svg và mermaid diagram vẫn nhúng trực tiếp code vào file docx được gen ra, không fix được à'. Worker svgfix trước đó fix luồng fallback generate_image fail → SVG (commit 18a80421) nhưng sếp báo SVG VÀ Mermaid vẫn ra raw code trong DOCX."
created: 2026-11-29
updated: 2026-11-29
resolved: 2026-11-29
---

# SVG và Mermaid vẫn ra raw code trong DOCX

## Symptoms

- Expected mọi path tạo DOCX từ AI chat (`generate_file`, markdown → docx, data URL SVG, fence ```svg, fence ```mermaid, artifact re-download): zip DOCX có `word/media/*.png`; `word/document.xml` KHÔNG chứa `<svg`, ```mermaid`, ` flowchart`, `data:image/svg`.
- Actual: SVG VÀ Mermaid diagram vẫn nhúng trực tiếp code vào file DOCX được gen ra. Fix trước (`18a80421`) không triệt để.
- Timeline: `18a80421` fix fallback `generate_image` fail → SVG, UAT cũ pass (`20fcacac`); thực tế vẫn fail.
- Reproduction: trace TẤT CẢ path tạo DOCX từ AI chat, tự reproduce bằng Chrome thật + inspect zip. KHÔNG tin UAT cũ.

## Constraints / scope

- Dùng scientific method; fix tại owner chung, KHÔNG vá từng chỗ.
- Viết RED test cho từng path trước khi fix; fix xong chạy scoped tsc/eslint; Chrome UAT thật; inspect zip; commit riêng KHÔNG push.
- Tránh sửa file của 2 worker đang chạy: `aichat-ui` và `aicat`.
- Báo cáo: root cause `file:line`, hash commit, bằng chứng zip. Tiếng Việt ngắn.

## Root Cause

Hai lỗi cùng nằm ở owner chung `src/utils/documentImageResolver.ts` (`prepareDocumentImages` + `sanitizeSvgForRaster`), nên mọi path DOCX/PPTX đều dính:

1. `sanitizeSvgForRaster` (dòng ~75-82): walker loại bỏ MỌI node không phải element/document. SVG do model/Mermaid tạo ra thường có whitespace text node (pretty-print) và nội dung `<text>...</text>`. Sanitizer trả `null` → `renderSvgToPng` trả `null` → fence ```svg / bare `<svg>` KHÔNG được rewrite → DOCX parser ghi nguyên code SVG vào `word/document.xml`. Đây là lý do fix `18a80421` "pass" unit test nhưng fail thực tế: test cũ只用 SVG một dòng, không có whitespace/text node.
2. `prepareDocumentImages` (dòng ~395 cũ): ảnh Mermaid được lưu vào map với key `mermaid:${code}`, nhưng markdown được rewrite thành `![Sơ đồ](data:image/png;base64,...)`. DOCX/PPTX exporter lookup `images.get(src)` theo src=data URL → miss → `<w:drawing>` không được tạo, ảnh không bao giờ vào `word/media/`. Marker/fence được thay nhưng ảnh biến mất.

## Evidence (real Chrome, 2026-11-29)

Reproduce bằng harness tạm import module thật qua Vite, chạy trong Google Chrome thật, inject rasterizer chỉ ở seam test (jsdom/CI) còn UAT Chrome dùng rasterizer canvas + Mermaid render thật. Stub endpoint ảnh cho 2 luồng success/fail.

Trước fix:
- PATH A (generate_image success, STUB endpoint trả PNG 1x1): `word/media/` rỗng.
- PATH B (generate_image fail STUB 503 → fallback ```svg): artifact giữ nguyên ```svg, zip `media=[]`, XML có raw SVG.
- PATH B2 (bare `<svg>`): zip `media=[]`.
- PATH C (```mermaid): artifact rewrite data URL nhưng `images=1` key `mermaid:flowchart...`, zip `media=[]`.

Sau fix (all real Chrome, real canvas/Mermaid):
- PATH A (STUB success): `word/media/2115a1d881432165b3be8d5059cd4a2ba1c0f58e.png`; no `<svg`/fence/`data:image/svg`.
- PATH B (STUB fail → ```svg): `word/media/2dd8f14cbda4b10a27165466d89f4daf6fc24417.png`; no raw SVG/fence.
- PATH B2 (bare `<svg>`): `word/media/2dd8f14cbda4b10a27165466d89f4daf6fc24417.png`.
- PATH C (```mermaid DOCX): `word/media/5f31a8aa5296c56a570f56f640af92f1916f803f.png`; no ```mermaid/` flowchart`.
- PATH C2 (```mermaid PPTX): `ppt/media/image-2-1.png`.

Ghi chú stub/thật: generate_image success + fail dùng stub endpoint (máy không có model ảnh riêng); SVG fence/bare + Mermaid dùng rasterizer canvas thật trong Chrome; DOCX/PPTX zip bằng exporter thật.

## Fix

- `documentImageResolver.ts`: cho phép text node whitespace và text trong `<text>/<tspan>/<title>/<desc>`; vẫn chặn script/foreignObject/style/attribute nguy hiểm.
- `documentImageResolver.ts`: key ảnh Mermaid bằng data URL đã rewrite để khớp `images.get(src)` trong exporter.

## Verification

- RED test: `src/services/ai/__tests__/svgMermaidRealChromeRegression.test.ts` — 5 cases, all fail trước fix.
- Scoped vitest: 7 files / 67 tests pass (resolver, fileExport, dynamicSandbox, svgFallbackExport, fileGeneration, teamTools.fileGeneration, regression mới).
- `npx tsc --noEmit`: pass. `npx eslint` scoped: pass.
- Real Chrome UAT: tất cả path có `word/media/*.png` / `ppt/media/*.png`, XML sạch raw code.
- Không push.

## Resolution

- root_cause: Sanitizer reject whitespace/text SVG nodes nên SVG fence/bare không rasterize; Mermaid ảnh lưu sai key nên exporter không tìm thấy media.
- fix: Allow safe SVG text nodes; key Mermaid image by rewritten data URL.
- status: resolved.
