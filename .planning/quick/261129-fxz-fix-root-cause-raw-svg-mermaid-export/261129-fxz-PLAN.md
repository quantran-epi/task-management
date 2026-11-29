---
quick_id: 261129-fxz
slug: fix-root-cause-raw-svg-mermaid-export
description: Fix root cause raw SVG/Mermaid code surviving export DOCX/PPTX
date: 2026-11-29
---

# Quick Task 261129-fxz: Fix raw SVG/Mermaid in export

Mục tiêu: DOCX/PPTX không chứa code SVG/Mermaid thô; mọi block nhận diện nhưng render fail có caption rõ ràng; mọi caller export dùng chung choke point.

## Task 1: Sửa lõi resolver

Files: `src/utils/documentImageResolver.ts`, `src/services/ai/aiTools.ts`
- `prepareDocumentImages` trả per-block status; normalize ANSI 1 lần, replace trên cùng chuỗi; dùng contract regex nhận cả fence bare; allowlist phần tử/thuộc tính trình bày an toàn (vẫn chặn style/CSS); mở rộng data URL base64.
- `generate_file` chỉ export prepared markdown, không fallback raw content.

## Task 2: Choke point export

Files: `src/utils/fileExport.ts`, `src/utils/pptxExport.ts`, `src/components/ai/ChatMessageBubble.tsx`, `src/components/notes/DocEditorPane.tsx`, `src/utils/dynamicFileSandbox.ts`
- `exportContentAsFile` / `exportPresentationAsFile` tự prepare docx/pptx (db?, idempotent PNG data URL); caller bỏ raw content; dynamic sandbox không ghi fence thô.

## Task 3: Test + verify

Files: `src/services/ai/__tests__/svgMermaidRealChromeRegression.test.ts`, `src/utils/__tests__/documentImageResolver.test.ts`
- Thêm test mixed diagram, ANSI, duplicate fence, malicious, export-content raw fence; chạy scoped vitest + `npx tsc --noEmit`; self-review; commit atomic.
