---
phase: 261128-ral
plan: 01
subsystem: ai-file-export
tags: [docx, pptx, images, indexeddb, backup, ai-tools, chrome-uat]

requires:
  - phase: 261128-doc-media
    provides: "Investigation evidence for image loss in generate_file/script, chat-card artifacts and slides[] PPTX"
provides:
  - "Serializable image map on ChatGeneratedFile and backup schema so DOCX/PPTX media survives reload/restore"
  - "Resolved documentImages injected into AI script sandbox; script-generated DOCX keeps word/media"
  - "BMP data-URL support with webp/SVG rejection without new dependencies"
  - "Chrome UAT evidence across DOCX/PPTX/script, reload and light/dark themes"
affects: [ai-chat, file-export, backup-restore, telegram-doc-media]

tech-stack:
  added: []
  patterns:
    - "State-owner fix: tool result serializes media -> orchestrator persists artifact -> bubble deserializes at download"
    - "Data-only sandbox injection: documentImages map without extra network/filesystem capability"

key-files:
  created: []
  modified:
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

key-decisions:
  - "Store raw base64 image entries on ChatGeneratedFile instead of re-fetching sources at download time"
  - "Declare generatedFiles[].images explicitly in Zod to avoid plain-object strip on backup restore"
  - "Allow BMP only; keep webp/SVG rejected because docx.ImageRun supports jpg|png|gif|bmp and no transcode dependency is allowed"
  - "Guide slides[] callers to markdownContent in generate_pptx tool description rather than extending slides schema"

patterns-established:
  - "Artifact payloads that must survive reload carry their own serializable data; UI download path consumes payload"
  - "Sandbox receives resolved data maps only; no new capability or timeout changes"

requirements-completed: []

duration: 45min
completed: 2026-11-28
---

# Phase 261128-ral: Fix DOCX/PPTX image artifacts Summary

**DOCX/PPTX media now survives AI chat artifacts, download buttons, reload and backup restore via a serialized image map**

## Performance

- **Duration:** ~45 min
- **Started:** 2026-11-28T12:46:58Z
- **Completed:** 2026-11-28T13:31:36Z
- **Tasks:** 3 (2 code TDD tasks + 1 Chrome UAT task executed as automated verification)
- **Files modified:** 10 source/test files (docs not committed)

## Accomplishments
- Resolved image maps now serialize into `ChatGeneratedFile.images`, survive backup parsing, and deserialize at download time.
- `generate_file` content/script branches and `generate_pptx` all return `images`; script sandbox exposes `documentImages` with resolved bytes.
- BMP data URLs accepted; webp/SVG remain blocked; no dependency/schema-version/PWA/bridge changes.
- Chrome UAT passed 8/8 download cases with real ZIP media, including reload and dark theme.

## Task Commits

1. **Task 1-3 combined code commit** - `f4ddb354` (fix; per coordinator instruction: one atomic code commit)
   - Includes RED tests and GREEN implementation for Tasks 1 and 2.

**Plan metadata commit:** skipped — coordinator instructed not to commit docs artifacts.

## Verification

- `npx vitest run src/utils/__tests__/documentImageResolver.test.ts src/utils/__tests__/dynamicFileSandbox.test.ts src/services/ai/__tests__/fileGenerationTool.test.ts --bail=1` → **3 files / 32 tests passed**
- `npx tsc --noEmit` → clean
- `npx eslint` on all 10 changed files → clean
- Scoped RED phase confirmed failures before implementation:
  - BMP resolver test failed with `expected undefined to be 'bmp'`
  - Sandbox script test failed with `ReferenceError: documentImages is not defined`
- `git diff --name-only -- src/` → exactly 10 planned files; no deletions

## Chrome UAT

Executed with Playwright Chrome headless against the already-running dev server at `http://localhost:5173/task-management/`. No real model/API credentials were available, so a local OpenAI-compatible mock endpoint on `127.0.0.1:20128` supplied deterministic tool calls; all file creation, artifact persistence, download handling and ZIP inspection used the real application runtime in Chrome.

Results (`/tmp/ral-uat/uat.log`):

| Case | Result |
|------|--------|
| DOCX via content + "Tải về" | `word/media/*.png`, `<w:drawing>` present |
| DOCX via "Lưu tệp..." | `word/media/*.png`, `<w:drawing>` present |
| PPTX via `markdownContent` | `ppt/media/image-2-1.png` present |
| DOCX via `script` using `documentImages.get(src)` | `word/media/*.png`, `<w:drawing>` present |
| DOCX after page reload | `word/media/*.png` present |
| PPTX after page reload | `ppt/media/image-2-1.png` present |
| Script DOCX after page reload | `word/media/*.png` present |
| DOCX in dark theme | `word/media/*.png` present |

Screenshots: `/tmp/ral-uat/shots/ral-light-card.png`, `/tmp/ral-uat/shots/ral-dark-card.png`. Mock server and Chrome contexts were closed after UAT.

## Files Created/Modified
- `src/types/models.ts` - Added `ChatGeneratedFileImage` and optional `images` on `ChatGeneratedFile`
- `src/utils/documentImageResolver.ts` - Added BMP support, serialize/deserialize helpers, retained all guards
- `src/validation/backupSchemas.ts` - Declared `generatedFiles[].images` so restore does not strip media
- `src/services/ai/aiTools.ts` - Return serialized images, resolve script sources, inject map into sandbox, clarify `generate_pptx` description
- `src/utils/dynamicFileSandbox.ts` - Accept/inject `images` as `documentImages`; preserve jpg mapping and 60s timeout
- `src/services/ai/aiOrchestratorLoop.ts` - Persist `parsedRes.images` into artifacts
- `src/components/ai/ChatMessageBubble.tsx` - Deserialize artifact images on download/save and pass to all export paths
- `src/utils/__tests__/documentImageResolver.test.ts` - BMP, round-trip, malformed entry, backup schema tests
- `src/utils/__tests__/dynamicFileSandbox.test.ts` - Real DOCX media generated by script using `documentImages`
- `src/services/ai/__tests__/fileGenerationTool.test.ts` - Tool result/spy/description assertions

## Decisions Made
- Kept original markdown when no image resolved, avoiding unintended Mermaid rewrite of unrelated content.
- Did not add `images` to PPTX `slides[]` schema; tool description now directs image-bearing decks to `markdownContent`.
- Combined all code into one atomic commit per coordinator instruction; docs artifacts intentionally uncommitted.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Preserve original content when no images resolve**
- **Found during:** Task 2 verification
- **Issue:** Joining script into resolver input added a trailing newline to plain DOCX content even when no images existed, breaking an existing test and changing output.
- **Fix:** Only use prepared markdown when an image map is non-empty; include script in resolver input only when present.
- **Files modified:** `src/services/ai/aiTools.ts`
- **Verification:** Scoped vitest 32/32 passed; original content assertions restored.
- **Committed in:** `f4ddb354`

**2. [Rule 3 - Blocking] Mock LLM endpoint needed CORS and single tool-call round**
- **Found during:** Task 3 Chrome UAT
- **Issue:** Initial deterministic harness failed from browser CORS and replayed the same tool call after tool results, so artifact cards never appeared.
- **Fix:** Added CORS headers and a tool-result guard to the temporary mock server in `/tmp/ral-uat/`; no repo code changed.
- **Files modified:** `/tmp/ral-uat/mock-llm.mjs` (outside repo)
- **Verification:** UAT reached all artifact cards and passed 8/8 media checks.
- **Committed in:** N/A (temporary harness only)

**3. [Rule 3 - Blocking] Harness script used markdown-with-src as map key**
- **Found during:** Task 3 Chrome UAT
- **Issue:** Initial script passed `documentImages.get('![script-image](data:...)')`; resolver map key is the bare data URL, so no image found.
- **Fix:** Harness script now uses the exact data URL string as key.
- **Files modified:** `/tmp/ral-uat/mock-llm.mjs` (outside repo)
- **Verification:** Script DOCX card generated and contained `word/media/*.png` before and after reload.
- **Committed in:** N/A (temporary harness only)

---

**Total deviations:** 3 auto-fixed (1 rule-1 correctness, 2 rule-3 harness-only)
**Impact on plan:** No scope creep; repo diff remains the 10 planned files. UAT substitution is documented above.

## Issues Encountered
- No real image model/API credentials available; used a deterministic local OpenAI-compatible mock endpoint for UAT only. All document generation/export paths were real app code.
- Console warnings observed during UAT were pre-existing Ant Design deprecations/duplicate modal-holder keys and unrelated PanelGroup warning; no page errors.

## User Setup Required
None.

## Next Phase Readiness
AI chat DOCX/PPTX downloads now carry media through artifact persistence and backup restore. No blockers. Further work should not reintroduce download-only patches; keep fixes at tool-result/artifact boundaries.

## Self-Check: PASSED

- All 10 modified source/test files exist.
- Commit `f4ddb354` exists in git history.
- SUMMARY.md exists at `.planning/quick/261128-ral-fix-docx-pptx-image-artifacts/261128-ral-SUMMARY.md`.
- `git status --short -- src/` is clean after commit.

---
*Phase: 261128-ral*
*Completed: 2026-11-28*
