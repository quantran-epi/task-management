---
phase: 261128-tb5
plan: 01
subsystem: ai-file-export
tags: [svg, sanitizer, docx, pptx, ai-tools, telegram, chrome-uat]

requires:
  - phase: 261128-doc-media
    provides: "Investigation evidence that image capability is endpoint/model-gated and DOCX/PPTX media pipeline exists"
  - phase: 261128-ral
    provides: "Serialized image map passed from AI tools through export into real zip media"
provides:
  - "Strict SVG whitelist validator and 2x canvas raster path inside documentImageResolver"
  - "SVG fallback contract in generate_image error, three tool descriptions, both chat prompts and Telegram capabilities"
  - "Chrome UAT harness with real DOCX/PPTX downloads and zip media inspection"
affects: [ai-chat, telegram, file-export, backup-schema-readonly]

tech-stack:
  added: []
  patterns:
    - "Validate untrusted SVG at resolver owner with DOMParser + attribute whitelist, never embed raw SVG into docx.ImageRun"
    - "Rasterized image map is keyed by the rewritten data URL so markdown references and export lookup agree"

key-files:
  created:
    - .planning/quick/261128-tb5-svg-fallback-for-docx-pptx-image-artifac/uat-261128-tb5.cjs
  modified:
    - src/utils/documentImageResolver.ts
    - src/utils/__tests__/documentImageResolver.test.ts
    - src/services/ai/aiTools.ts
    - src/services/ai/__tests__/imageGenerationTool.test.ts
    - src/components/ai/AIChatDrawer.tsx
    - src/components/ai/__tests__/referencedFilesPrompt.test.ts
    - src/services/telegram/telegramChatTurn.ts

key-decisions:
  - "Primary SVG contract is raw ```svg fence; secondary is data:image/svg+xml;base64. Both share one validator."
  - "Validator rejects all external references including url(#id) until a dedicated safe-reference filter is tested; no raw SVG reaches ImageRun."
  - "SVG namespace is injected when absent because Chrome's image decoder rejects xmlns-less SVG even though DOMParser accepts it."
  - "Mermaid SVG stays byte-identical and bypasses strict sanitizer (it emits <style>); only model/user SVG is sanitized."
  - "No new tool parameter, schema field, dependency, DOCUMENT_IMAGE_LIMITS change, or bridge/worker/PWA change."

patterns-established:
  - "After changing markdown image references, store resolved images under the new reference key; stale source keys silently drop media."

requirements-completed: []

duration: ~13min
completed: 2026-11-28
---

# Phase 261128-tb5: SVG fallback cho DOCX/PPTX image artifacts Summary

**SVG do AI chat soạn được validate whitelist rồi raster thành PNG thật trong DOCX/PPTX; đường raster cũ giữ nguyên**

## Performance

- **Duration:** ~13 min (bắt đầu 2026-11-28T14:14:10Z)
- **Tasks:** 3 (2 TDD code tasks + 1 Chrome UAT chạy như automated verification theo yêu cầu coordinator)
- **Files modified:** 7 source/test + 1 UAT harness; docs artifacts không commit.

## Accomplishments

- `sanitizeSvgForRaster` dùng DOMParser + whitelist element/attribute, chặn script, foreignObject, mọi href/src, `style`, `url()`, `@import`, JS/data/file URL, event handler, animate, iframe/embed/object/link/meta/base, DOCTYPE/ENTITY, comment và mọi node không phải element.
- `renderSvgToPng` sanitize rồi dùng `rasterizeSvg` hiện có (canvas, scale 2x, nền trắng); `data:image/svg+xml;base64` đi qua nhánh riêng, `extensionForMime('image/svg+xml')` vẫn `null`.
- Fence ```svg trong `prepareDocumentImages` được thay bằng `![SVG](data:image/png;base64,...)`; map ảnh dùng chính data URL này làm key để export DOCX/PPTX nhúng được media.
- Đường raster cũ (PNG/JPEG/GIF/BMP, attachment, http(s), Mermaid) giữ nguyên; `DOCUMENT_IMAGE_LIMITS` và mọi guard cũ không đổi.
- Tool description/error/prompt panel, standalone, Telegram cùng hợp đồng ```svg / data URL và không retry `generate_image` khi capability vắng. Key vẫn redact trước khi nối fallback.

## Task Commits

1. `5ca27247` — `test(261128-tb5)`: RED tests cho validator/raster SVG.
2. `df97d45b` — `feat(261128-tb5)`: GREEN validator + raster SVG tại resolver.
3. `126c52c6` — `test(261128-tb5)`: RED tests cho hợp đồng tool/prompt/error.
4. `75992f27` — `feat(261128-tb5)`: GREEN hợp đồng SVG trên tool/error/prompt.
5. `17e5d996` — `fix(261128-tb5)`: namespace + map key cho media thật, kèm UAT harness. Hash đầy đủ: `17e5d99658c077577556784d1f126e87f309c1a4`.

## Verification

- `npx vitest run src/utils/__tests__/documentImageResolver.test.ts src/services/ai/__tests__/imageGenerationTool.test.ts src/components/ai/__tests__/referencedFilesPrompt.test.ts --bail=1` → **3 files / 33 tests passed**.
- `npx tsc --noEmit` → sạch.
- `npx eslint` trên 7 file source/test → sạch.
- RED gates xác nhận fail trước implementation: fence SVG không tạo ảnh; description/error/prompt chưa chứa SVG.
- Không chạy full vitest suite (quy ước dự án).

## Chrome UAT

Harness: `.planning/quick/261128-tb5-svg-fallback-for-docx-pptx-image-artifac/uat-261128-tb5.cjs`; Chrome thật (`/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`), headless, dev server riêng port 5183, imports module qua Vite dev thật. Không có credentials AI thật nên `generate_image` failure được deterministic stub bằng fetch reject có key giả; mọi file export, raster, zip inspection là app code thật. `browser.close()` trong `finally` kể cả assert fail.

| Ca | Kết quả |
|----|---------|
| 1 — failure → SVG → media | Error chứa `svg`, không lộ key; DOCX có `word/media/*.png`, PPTX có `ppt/media/image-2-1.png` |
| 2 — malicious blocked | 12 vector độc hại bị chặn, `images.size === 0`, markdown giữ nguyên, fetch/raster spy không gọi; mixed doc chỉ 1 PNG trong zip |
| 3 — raster non-regression | Mermaid rewrite đúng và SVG byte-identical; PNG 1x1 giữ byte; DOCX/PPTX thật đều có media PNG; `errors: []`, không pageerror |

Kết quả JSON: `uat-261128-tb5-result.json`. Download thực: `downloads/`. Screenshot: `shots/tb5-light.png`. Dev server đã kill, port 5183 trống, không còn Chrome headless.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] SVG thiếu `xmlns` bị Chrome image decoder từ chối**
- **Found during:** Task 3 Chrome UAT
- **Issue:** DOMParser accept `<svg viewBox=...>`, nhưng `img.src = data:image/svg+xml;base64,...` onerror nên raster trả null.
- **Fix:** Inject namespace SVG khi root chưa có `xmlns` trong sanitizer.
- **Files modified:** `src/utils/documentImageResolver.ts`
- **Commit:** `17e5d996`

**2. [Rule 1 - Bug] Ảnh SVG raster bị export thành dạng text**
- **Found during:** Task 3 Chrome UAT, kiểm tra zip DOCX
- **Issue:** Map ảnh lưu key `svg:<code>` nhưng markdown đã thay bằng data URL PNG; `dynamicFileSandbox`/`pptxExport` tra cứu theo src trong markdown nên không tìm thấy ảnh.
- **Fix:** Dùng chính data URL PNG làm key trong `addImage` sau khi raster.
- **Files modified:** `src/utils/documentImageResolver.ts`
- **Commit:** `17e5d996`

**3. [Rule 3 - Blocking] Harness UAT**
- **Found during:** Task 3
- **Issue:** Vite base `/task-management/` làm dynamic import路径 404; `showSaveFilePicker` có sẵn trong headless Chrome nên không phát sinh download; closure Node không truyền vào `page.evaluate`; assertion đếm cả thư mục `word/media/`.
- **Fix:** Import qua base path, neutralize picker, truyền SVG qua arg, chỉ đếm file `.png`.
- **Files modified:** `uat-261128-tb5.cjs` (artifact harness)
- **Commit:** `17e5d996`

## Known Stubs

Không có stub trong source. Harness UAT dùng stub fetch có chủ đích để mô phỏng lỗi endpoint ảnh; đây là substitution được ghi rõ ở phần Chrome UAT.

## Threat Flags

Không cósurface mới ngoài threat model: validator nằm đúng trust boundary, không endpoint/auth/schema/file access mới.

## Issues Encountered

- Chỉ có error fallback của `generate_image` được verify trực tiếp qua fetch stub; không có model/API key thật trong môi trường UAT. Đây là substitution deterministic tương tự quick 261128-ral.
- `showSaveFilePicker` tồn tại trong headless Chrome; harness neutralize để exercise đường download thật.

## Next Phase Readiness

AI chat panel/standalone/Telegram có đường dự phòng SVG an toàn khi endpoint ảnh vắng. DOCX/PPTX luôn nhận PNG đã sanitize, không nhận SVG thô. Không có blocker.

## Self-Check: PASSED

- 7 source/test files tồn tại và diff chỉ nằm trong phạm vi plan.
- `17e5d99658c077577556784d1f126e87f309c1a4` tồn tại trong git history.
- UAT 3 ca `pass: true`, `errors: []`, zip media PNG có thật.
- Không đụng bridge/worker/PWA/package.json/Dexie/backup schema/STATE.md/ROADMAP.md của session khác.
