---
quick_id: 261129-fxz
slug: fix-root-cause-raw-svg-mermaid-export
status: complete
date: 2026-11-29
commit: 7ebc0e31
---

# Quick Task 261129-fxz Summary

Root cause fixed: DOCX/PPTX export now rasterizes Mermaid/SVG at choke points; failed blocks get clear captions; no raw diagram code reaches Word XML.

**Files changed**
- `src/utils/documentImageResolver.ts`: per-block status, ANSI normalization once, index-based replacement, bare Mermaid + fenced SVG, safe marker/dash attrs, comment rejection, caption helper.
- `src/utils/fileExport.ts`, `src/utils/pptxExport.ts`: shared export choke points call `prepareDocumentImages` with optional `db`; idempotent on PNG data URLs.
- `src/services/ai/aiTools.ts`: `generate_file` always ships prepared markdown.
- `src/components/ai/ChatMessageBubble.tsx`, `src/components/notes/DocEditorPane.tsx`: pass raw content through choke points with db.
- `src/utils/dynamicFileSandbox.ts`: diagram fences -> captions, not raw TextRuns.
- Tests: mixed diagrams, ANSI/duplicate fences, malicious SVG, choke-point export.

**Verification**
- `npx vitest run src/utils/__tests__/documentImageResolver.test.ts src/services/ai/__tests__/svgMermaidRealChromeRegression.test.ts`: 28/28 pass.
- `npx tsc --noEmit`: clean (pre-existing game worker errors resolved).
- Commit: `7ebc0e31` on `pre-v1.6-baseline`. No push.
