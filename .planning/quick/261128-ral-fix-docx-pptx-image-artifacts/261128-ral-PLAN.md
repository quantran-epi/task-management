---
phase: 261128-ral
plan: 01
type: execute
wave: 1
depends_on: []
files_modified:
  - src/types/models.ts
  - src/utils/documentImageResolver.ts
  - src/validation/backupSchemas.ts
  - src/services/ai/aiTools.ts
  - src/utils/dynamicFileSandbox.ts
  - src/services/ai/aiOrchestratorLoop.ts
  - src/components/ai/ChatMessageBubble.tsx
  - src/utils/__tests__/documentImageResolver.test.ts
  - src/utils/__tests__/dynamicFileSandbox.test.ts
  - src/services/ai/__tests__/fileGenerationTool.test.ts
autonomous: false
requirements: []
user_setup: []
must_haves:
  truths:
    - "Khi AI tạo DOCX/PPTX có ảnh (data URL, attachment, URL, mermaid), thẻ file trong chat giữ lại map ảnh — bấm 'Tải về' hoặc 'Lưu tệp...' vẫn ra file có word/media hoặc ppt/media"
    - "generate_file với script (docx/pptx) nhận được map ảnh đã resolve; script dùng documentImages.get(src) tạo được ảnh thật trong file"
    - "generate_pptx dạng slides[] hoặc ghi rõ ở tool description: muốn ảnh thì dùng markdownContent với ![alt](src); không im lặng rớt ảnh"
    - "Resolver chấp nhận BMP (định dạng docx hỗ trợ sẵn), vẫn chặn webp/SVG vì docx.ImageRun không nhận và không thêm dependency"
    - "Backup/restore không làm rơi trường images của generatedFiles (plain z.object strip key không khai báo)"
    - "Không đụng bridge scripts, worker filepower source, PWA, schema version Dexie, dependency mới, full vitest suite; scoped tests + tsc + eslint + Chrome UAT xong"
  artifacts:
    - path: src/types/models.ts
      provides: "ChatGeneratedFileImage (src, base64 data, extension, width, height, alt?) + ChatGeneratedFile.images optional"
    - path: src/utils/documentImageResolver.ts
      provides: "serializeDocumentImages / deserializeDocumentImages + BMP mime/data-URL support; giữ nguyên mọi guard hiện có"
    - path: src/validation/backupSchemas.ts
      provides: "generatedFiles[].images declared optional trong Zod schema để restore không strip"
    - path: src/services/ai/aiTools.ts
      provides: "generate_file / generate_pptx result kèm images serialized; nhánh script resolve rồi truyền ảnh vào sandbox; generate_pptx description hướng slides[] sang markdownContent"
    - path: src/utils/dynamicFileSandbox.ts
      provides: "executeDynamicFileScript nhận images?: DocumentImageMap và expose documentImages cho script; docx.ImageRun dùng type 'bmp'/'png'/'jpg'/'gif'"
    - path: src/services/ai/aiOrchestratorLoop.ts
      provides: "ChatGeneratedFile nhận parsedRes.images cho cả generate_file / generate_code_file / generate_pptx"
    - path: src/components/ai/ChatMessageBubble.tsx
      provides: "handleDownloadGeneratedFile deserialize file.images rồi truyền vào script/export DOCX/PPTX"
  key_links:
    - from: "src/services/ai/aiTools.ts#generate_file"
      to: "src/utils/dynamicFileSandbox.ts#executeDynamicFileScript"
      via: "4th arg DocumentImageMap, expose documentImages trong AsyncFunction"
      pattern: "documentImages"
    - from: "src/services/ai/aiOrchestratorLoop.ts#generatedFiles"
      to: "src/components/ai/ChatMessageBubble.tsx#handleDownloadGeneratedFile"
      via: "ChatGeneratedFile.images serialized -> deserializeDocumentImages -> export...AsFile(..., images)"
      pattern: "deserializeDocumentImages"
    - from: "src/validation/backupSchemas.ts#generatedFiles"
      to: "src/types/models.ts#ChatGeneratedFile"
      via: "images optional array, cùng shape base64"
      pattern: "generatedFiles"
---

<objective>
Sửa luồng DOCX/PPTX có ảnh từ AI chat: ảnh bị rơi ở 3 chỗ — nhánh `generate_file` + `script`, artifact `ChatGeneratedFile` (card tải lại không có map), và `generate_pptx` dạng `slides[]`. Giữ map ảnh theo artifact, truyền vào script/sandbox, khai báo trường mới trong backup schema, bổ sung BMP (định dạng docx vốn hỗ trợ). Không thêm dependency, không đổi Dexie schema.

Purpose: Sửa tại owner của state — tool tạo file gắn ảnh vào payload, orchestrator lưu payload, bubble tiêu thụ payload — thay vì vá riêng lẻ ở nút tải. Bằng chứng gốc: `.planning/quick/261128-doc-media/telegram-docmedia.md` (gap 1-4).

Output: DOCX/PPTX tải lại từ chat card giữ media thật; scoped tests xanh; Chrome UAT xong; 1 commit.

**Ruled out (tuyệt đối không đụng):** bridge scripts, worker filepower source, PWA/GitHub Pages, Dexie version/schema bump, package.json/lock, file CSS/theme khác, quick task đang mở của session khác, `.planning/STATE.md`. Không chạy full vitest suite (>1 tiếng). Không branch/worktree/fetch/push mới.
</objective>

<execution_context>
@$HOME/.claude/gsd-core/workflows/execute-plan.md
@$HOME/.claude/gsd-core/templates/summary.md
</execution_context>

<context>
@/Users/tranducquan/Working/Personal/task-management/CLAUDE.md
@.planning/STATE.md
@.planning/quick/261128-doc-media/telegram-docmedia.md
@src/types/models.ts
@src/utils/documentImageResolver.ts
@src/validation/backupSchemas.ts
@src/services/ai/aiTools.ts
@src/utils/dynamicFileSandbox.ts
@src/services/ai/aiOrchestratorLoop.ts
@src/components/ai/ChatMessageBubble.tsx
</context>

<tasks>

<task type="auto" tdd="true">
  <name>Task 1: Payload ảnh serializable + BMP + backup schema</name>
  <files>src/types/models.ts, src/utils/documentImageResolver.ts, src/validation/backupSchemas.ts, src/utils/__tests__/documentImageResolver.test.ts</files>
  <behavior>
    - serializeDocumentImages(new Map()) → undefined; map có 1 ảnh → array 1 entry {src, data(base64 không prefix), extension, width, height, alt?}
    - deserializeDocumentImages(entries) → Map với key = src, data = Uint8Array khớp byte gốc, extension/width/height/alt giữ nguyên; entry extension lạ hoặc base64 hỏng → bỏ qua, không ném
    - data:image/bmp;base64,... resolve thành extension 'bmp'; extensionForMime('image/bmp') === 'bmp'; extensionForMime('image/webp') === null (ponytail ceiling: docx.ImageRun chỉ nhận jpg|png|gif|bmp, không transcode)
    - backupSchemas generatedFiles[].images là z.array(z.object({src,data,extension enum,width,height,alt?})).optional() — parse/roundtrip không strip key images
    - Mọi guard cũ của resolver (file:/javascript:/data:text/html, 10MB/20MB/20 ảnh, 10s fetch, mermaid) vẫn giữ nguyên
  </behavior>
  <action>
    Chỉ đụng 4 file. Trong `src/types/models.ts`, thêm `export interface ChatGeneratedFileImage { src: string; data: string; extension: 'png' | 'jpeg' | 'gif' | 'bmp'; width: number; height: number; alt?: string }` (data = base64 thuần, không prefix) và `images?: ChatGeneratedFileImage[] | undefined` trên `ChatGeneratedFile` — dùng `exactOptionalPropertyTypes` đúng chuẩn dự án.

    Trong `src/utils/documentImageResolver.ts`: mở rộng `DocumentImageExtension` thành `'png'|'jpeg'|'gif'|'bmp'`; `DATA_IMAGE_RE` nhận thêm `bmp`; `extensionForMime` map `image/bmp` → `'bmp'`. Giữ nguyên comment ponytail, thêm một dòng ngắn ghi rõ webp/SVG bị loại vì `docx.ImageRun` không nhận và không thêm dependency transcode. Export 2 helper thuần dùng chung base64 helpers có sẵn: `serializeDocumentImages(images?: Map<string, ResolvedDocumentImage>): ChatGeneratedFileImage[] | undefined` (empty → undefined; alt chỉ đưa vào khi có) và `deserializeDocumentImages(entries?: ChatGeneratedFileImage[]): Map<string, ResolvedDocumentImage> | undefined` (validate extension bằng allowlist, try/catch quanh decode, skip entry hỏng). Không đổi `prepareDocumentImages`, `resolveDocumentImage`, limits hay Mermaid path.

    Trong `src/validation/backupSchemas.ts`, tại block `generatedFiles` (khoảng line 320), khai báo `images: z.array(z.object({ src: z.string(), data: z.string(), extension: z.enum(['png','jpeg','gif','bmp']), width: z.number(), height: z.number(), alt: z.string().optional() })).optional()` — precedent WR-10: plain z.object strip key không khai báo. Không đổi schema version hay field khác.

    Trong `src/utils/__tests__/documentImageResolver.test.ts`, thêm test cho BMP data URL, round-trip serialize/deserialize, entry hỏng bị skip, và webp null. Dùng fixture PNG 1x1 có sẵn trong file; không thêm dependency. Giữ nguyên mọi test cũ.
  </action>
  <verify>
    <automated>npx vitest run src/utils/__tests__/documentImageResolver.test.ts --bail=1</automated>
  </verify>
  <done>Resolver test xanh gồm test mới; type/resolver/backup schema khớp shape; không đụng guard cũ, không schema version bump, không dependency mới.</done>
</task>

<task type="auto" tdd="true">
  <name>Task 2: Wire ảnh qua tool result, artifact, sandbox và nút tải</name>
  <files>src/services/ai/aiTools.ts, src/utils/dynamicFileSandbox.ts, src/services/ai/aiOrchestratorLoop.ts, src/components/ai/ChatMessageBubble.tsx, src/services/ai/__tests__/fileGenerationTool.test.ts, src/utils/__tests__/dynamicFileSandbox.test.ts</files>
  <behavior>
    - generate_file docx/pptx (content path) trả JSON có images = serialized map; result cũ vẫn giữ success/filename/format/sizeBytes/content
    - generate_file + script (docx/pptx): resolve ảnh từ script + args.content, truyền map vào executeDynamicFileScript; script dùng documentImages.get(src) + docx.ImageRun tạo zip có word/media
    - generate_pptx result có images; tool description của generate_pptx nói rõ slides[] không nhận ảnh, dùng markdownContent với ![alt](src)
    - ChatGeneratedFile từ aiOrchestratorLoop có images cho generate_file/generate_code_file/generate_pptx; message cũ không có images vẫn đi đường cũ
    - handleDownloadGeneratedFile deserialize file.images rồi truyền vào executeDynamicFileScript / exportPresentationAsFile / exportContentAsFile ở đối số images cuối
    - Test spy xác nhận map truyền đúng; test zip xác nhận media thật; test script cũ không truyền images vẫn chạy
  </behavior>
  <action>
    Chỉ đụng 6 file, sửa từng hunk nhỏ — không refactor ngoài phạm vi.

    1. `src/services/ai/aiTools.ts`: import `serializeDocumentImages`. Trong `case 'generate_file'`, chuẩn bị `resolvedImages` như hiện tại cho content; khi `args.script` và format docx/pptx, gọi `prepareDocumentImages([String(args.content ?? ''), String(args.script)].join('\n'), db)` để lấy map (bỏ qua nếu rỗng), rồi `executeDynamicFileScript(String(args.script), format, String(args.filename), resolvedImages)`. Thêm `...(imageEntries ? { images: imageEntries } : {})` vào JSON result của cả 3 nhánh (script, pptx, docx). Trong `case 'generate_pptx'`, thêm cùng field từ `pptxImages`. Cập nhật description của tool generate_pptx (khoảng aiTools.ts:1874-1910): giữ nguyên phần markdownContent/data URL/generate_image, bổ sung một câu ngắn: với `slides[]` thì không truyền ảnh được, dùng `markdownContent` kèm `![alt](src)`; KHÔNG thêm field images vào schema slides. Không đổi categorize tool/mutation gate.

    2. `src/utils/dynamicFileSandbox.ts`: `executeDynamicFileScript(script, format, _filename?, images?: DocumentImageMap)`; thêm `'documentImages'` vào danh sách tham số AsyncFunction và truyền `images` tương ứng (không inject network/fs — chỉ map dữ liệu đã resolve). Đổi biểu thức type ảnh hiện tại thành giữ `jpeg -> 'jpg'`, còn lại dùng trực tiếp extension (`bmp` hợp lệ với docx). Giữ sanitizeScript, 60s timeout, mọi nhánh result, helper markdown cũ nguyên vẹn.

    3. `src/services/ai/aiOrchestratorLoop.ts`: tại khối tạo `ChatGeneratedFile` dùng chung cho generate_file/generate_code_file/generate_pptx (khoảng line 554), thêm `...(Array.isArray((parsedRes as any).images) ? { images: (parsedRes as any).images } : {})`. Không đổi id/content/slideCount hay logic image artifact của generate_image.

    4. `src/components/ai/ChatMessageBubble.tsx`: import `deserializeDocumentImages`; trong `handleDownloadGeneratedFile` (khoảng line 1007), sau khi có `resolvedContent`, `const images = deserializeDocumentImages(file.images)` rồi truyền `images` vào `executeDynamicFileScript(resolvedContent, format, file.filename, images)`, `exportPresentationAsFile(resolvedContent, file.filename, undefined, false, images)`, `exportContentAsFile(resolvedContent, file.filename, format, false, images)`. Không import db, không re-fetch URL, không đổi UI/card/tooltip; message cũ thiếu images vẫn export như trước.

    5. Test: `src/utils/__tests__/dynamicFileSandbox.test.ts` thêm 1 test script dùng `documentImages.get(src)` tạo `docx.ImageRun` rồi mở zip bằng JSZip (pattern có sẵn) assert `word/media/`. `src/services/ai/__tests__/fileGenerationTool.test.ts` thêm test: spy `executeDynamicFileScript` để assert map được truyền ở nhánh script; assert `images` trong kết quả generate_file/generate_pptx có base64; assert description generate_pptx chứa 'markdownContent' và 'slides'. Giữ nguyên mọi test cũ, kể cả test xlsx không resolve ảnh.
  </action>
  <verify>
    <automated>npx vitest run src/services/ai/__tests__/fileGenerationTool.test.ts src/utils/__tests__/dynamicFileSandbox.test.ts src/utils/__tests__/documentImageResolver.test.ts --bail=1</automated>
  </verify>
  <done>3 file test xanh; spy chứng minh map đi từ tool → sandbox → result → artifact → nút tải; zip test có word/media thật; script cũ và xlsx path không đổi hành vi.</done>
</task>

<task type="checkpoint:human-verify" gate="blocking">
  <name>Task 3: Chrome UAT tải lại DOCX/PPTX có ảnh</name>
  <what-built>Payload giữ ảnh, script dùng được documentImages, generate_pptx hướng markdownContent, resolver nhận BMP. Scoped tests + tsc + eslint đã chạy ở verification.</what-built>
  <how-to-verify>
    1. `npm run dev`, mở app trong Chrome (light theme), vào AI chat; nhờ AI: "tạo ảnh bằng generate_image rồi tạo DOCX có ảnh đó bằng markdownContent".
    2. Trên card file, bấm "Tải về", mở file bằng zip viewer / unzip: phải có `word/media/` và ảnh hiển thị trong tài liệu. Làm lại với "Lưu tệp...".
    3. Làm tương tự cho PPTX: nhờ AI tạo deck qua `markdownContent` có `![alt](data:...)`; tải về, kiểm tra `ppt/media/`.
    4. Nhờ AI tạo DOCX bằng `script` dùng `documentImages.get(src)` (src = data URL từ generate_image); tải về, kiểm tra vẫn có `word/media/`.
    5. Refresh trang, bấm lại "Tải về" trên card cũ: ảnh vẫn còn (payload đã lưu, không chỉ có trong blob lúc tạo).
    6. Đổi dark theme, lặp bước 2 (chỉ cần 1 DOCX) để chắc card/button vẫn dùng được. Chụp 1 ảnh light + 1 dark của card.
    7. `git status`: chỉ 10 file trong files_modified + artifact quick này thay đổi; bridge scripts, worker filepower, STATE.md, package.json nguyên vẹn.
  </how-to-verify>
  <resume-signal>Gõ "approved" nếu mọi file tải về đều có media và sau refresh vẫn còn; hoặc nêu rõ bước nào rớt ảnh để sửa tiếp.</resume-signal>
</task>

</tasks>

<threat_model>
## Trust Boundaries

| Boundary | Description |
|----------|-------------|
| AI-generated script → AsyncFunction sandbox | Script do model viết, chạy trong browser; lần này thêm map ảnh dưới dạng dữ liệu |
| http(s) image URL → fetch trong resolver | Nội dung/redirect từ bên ngoài, đã có guard protocol/content-type/size/timeout |
| Backup JSON → Zod restore | generatedFiles.images là payload do user/backup cung cấp, phải khai báo để không strip và không tin extension lạ |

## STRIDE Threat Register

| Threat ID | Category | Component | Disposition | Mitigation Plan |
|-----------|----------|-----------|-------------|-----------------|
| T-ral-01 | Tampering | `executeDynamicFileScript` với `documentImages` | mitigate | Inject duy nhất `DocumentImageMap` (Uint8Array đã resolve); giữ sanitizeScript, AsyncFunction không có fs/network mới, timeout 60s; script vẫn không đọc được db hay token. |
| T-ral-02 | Information disclosure | resolver fetch http(s) | mitigate | Giữ nguyên `credentials:'omit'`, `no-referrer`, 10s timeout, allowlist protocol, chặn `file:`/`javascript:`/`data:text/html`, cap 10MB/20MB/20 ảnh — không nới guard khi thêm BMP. |
| T-ral-03 | Tampering | `images` trong backup import | mitigate | Zod enum extension + `z.string()` base64; deserialize skip entry extension lạ/base64 hỏng; không chạy decode ngoài try/catch. |
| T-ral-SC | Tampering | npm/pip/cargo installs | accept | Không cài package nào; docx/pptxgenjs/jszip đã có trong package.json. Không có artifact `[ASSUMED]`/`[SUS]`/`[SLOP]` cần checkpoint. |
</threat_model>

<verification>
Chạy scoped, TUYỆT ĐỐI không chạy full vitest suite (>1 tiếng):

1. `npx vitest run src/utils/__tests__/documentImageResolver.test.ts src/utils/__tests__/dynamicFileSandbox.test.ts src/services/ai/__tests__/fileGenerationTool.test.ts --bail=1`
2. `npx tsc --noEmit` — chỉ xử lý lỗi do diff này sinh ra.
3. `npx eslint src/types/models.ts src/utils/documentImageResolver.ts src/validation/backupSchemas.ts src/services/ai/aiTools.ts src/utils/dynamicFileSandbox.ts src/services/ai/aiOrchestratorLoop.ts src/components/ai/ChatMessageBubble.tsx src/utils/__tests__/documentImageResolver.test.ts src/utils/__tests__/dynamicFileSandbox.test.ts src/services/ai/__tests__/fileGenerationTool.test.ts`
4. `git diff --stat` và `git diff` từng hunk: chỉ 10 file trong files_modified; không đụng bridge scripts, worker filepower, PWA, package.json, Dexie schema, STATE.md.
5. Chrome UAT Task 3 xong (light + dark, tải lại sau refresh).
6. Commit chỉ file trong files_modified + artifact `261128-ral`; kiểm tra `git status` trước khi add. Không fetch/push, không branch/worktree mới.
</verification>

<success_criteria>
- DOCX/PPTX tải từ chat card (trước và sau refresh) có media thật; script branch dùng `documentImages` được; slides[] có hướng dẫn markdownContent rõ trong tool description.
- BMP resolve được; webp/SVG vẫn loại, không dependency mới.
- Scoped tests xanh, tsc/eslint sạch, Chrome light/dark verify xong, 1 commit.
- Zero file ngoài phạm vi, zero schema version bump, zero đụng bridge/worker/PWA/session khác.
</success_criteria>

<output>
Tạo `.planning/quick/261128-ral-fix-docx-pptx-image-artifacts/261128-ral-SUMMARY.md` khi thực hiện xong.
</output>
