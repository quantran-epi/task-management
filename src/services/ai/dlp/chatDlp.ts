/**
 * Chat DLP — the one write gate for drawer and game transcripts (DESIGN Rev 9c §5.1).
 *
 * `chatRepo.saveMessage` and `chatRepo.updateChatMessageGrounding` run every string leaf through
 * `sanitizeChatRow`/`sanitizeGrounding` before the row reaches IndexedDB, so there is no path
 * from a shell to a raw secret on disk. Masking is deliberate on BOTH roles: a user pasting a
 * credential into chat is exactly the leak that lands in the transcript and the backup.
 *
 * Uses `scanField` — the real scanner. `scanOutboundUserText` is a stub returning `[]`
 * (deliberately disabled in `d34e25b5`), so routing the gate through it would make the filter a
 * silent no-op.
 *
 * Ceiling (documented, not hidden): the regex cannot recognize business data a model paraphrased
 * (a customer table, a balance). The structural mitigation is that tool results are never
 * persisted — only the user's text, the model's answer, and compaction summaries reach a row.
 */
import type { ChatGeneratedFile } from '../../../types/models';
import type { ChatMessageGrounding } from '../groundedAnswerSchemas';
import type { DlpFinding } from '../../../types/dlp';
import { scanField } from '../../dlp/dlpScanner';
import { getMaskedReplacement } from '../../dlp/dlpMasker';

export type ChatDlpFieldType = 'chat_body' | 'chat_grounding' | 'chat_file';

/**
 * L2: replace scanned spans with their category masks, right to left so earlier offsets stay
 * valid. Same replacement function the scanner used to build `maskedContext`, so the mask text a
 * user sees and the one written to disk never diverge.
 */
export function redactRanges(text: string, findings: readonly DlpFinding[]): string {
  if (findings.length === 0) return text;
  let out = text;
  for (let i = findings.length - 1; i >= 0; i--) {
    const finding = findings[i]!;
    const rawSpan = text.slice(finding.startOffset, finding.endOffset);
    const replacement = getMaskedReplacement(
      finding.category,
      rawSpan,
      finding.replacementHint
    );
    out = out.slice(0, finding.startOffset) + replacement + out.slice(finding.endOffset);
  }
  return out;
}

/** Mask every known category in `text`; returns the input untouched when nothing matches. */
export function maskChatText(text: string, fieldType: ChatDlpFieldType): string {
  if (!text) return text;
  const findings = scanField({ fieldType, text });
  return redactRanges(text, findings);
}

/**
 * Mask one declared TEXT leaf. Callers name the field explicitly; nothing here walks the object.
 */
function masked(text: string): string {
  return maskChatText(text, 'chat_grounding');
}

function maskedOrNull(text: string | null): string | null {
  return text === null ? null : masked(text);
}

/**
 * DLP for persisted grounding — SCHEMA-DRIVEN, not a blind deep walk.
 *
 * A blind walk is a data-loss bug, not a stricter filter: the scanner's PAN rule matches any run
 * of 13–19 digits, which lands inside UUIDs. Masking `snapshotId`/`documentId`/`urn` yields a
 * string that `ChatMessageGroundingSchema` rejects, so the user's own backup stops validating —
 * they lose the ability to restore their own data. Identifiers are machine-read and never rendered
 * as prose, so they are out of scope for redaction by definition.
 *
 * Masked (free text a human reads): answer conclusion/confidenceReason/claims[].text/
 * citationReasons values/hypotheses text+justification/unsupportedParts, citation
 * documentTitle/sectionAnchor/citedExcerpt/relevanceReason, coverageWarnings.
 *
 * Intentionally NOT masked: every id (citationId, documentId, snapshotId, publishedContentHash,
 * pathId), `urn`/`nodeUrns`/`edgeFactKeys`/`factKey` (graph keys re-resolved by lookup),
 * `entities[].canonicalName` (must match the graph node), `mcpMetadata` (server/tool identity).
 * `conflicts[]`, `paths[]`, `coverage[]`, `stageDiagnostics[]`, `graphCounts`, `failedSeeds[]`
 * carry no free text at all — their schemas are enum/number only.
 */
export function sanitizeGrounding(grounding: ChatMessageGrounding): ChatMessageGrounding {
  const answer = grounding.answer;
  const maskedAnswer: ChatMessageGrounding['answer'] = answer
    ? answer.schemaVersion === 1
      ? {
          ...answer,
          conclusion: masked(answer.conclusion),
          claims: answer.claims.map((claim) => ({ ...claim, text: masked(claim.text) })),
          unsupportedParts: answer.unsupportedParts.map(masked),
        }
      : {
          ...answer,
          conclusion: masked(answer.conclusion),
          confidenceReason: masked(answer.confidenceReason),
          claims: answer.claims.map((claim) => ({ ...claim, text: masked(claim.text) })),
          ...(answer.citationReasons
            ? {
                citationReasons: Object.fromEntries(
                  Object.entries(answer.citationReasons).map(([id, reason]) => [id, masked(reason)])
                ),
              }
            : {}),
          hypotheses: answer.hypotheses.map((hypothesis) => ({
            ...hypothesis,
            text: masked(hypothesis.text),
            justification: masked(hypothesis.justification),
          })),
          unsupportedParts: answer.unsupportedParts.map(masked),
        }
    : null;

  return {
    ...grounding,
    answer: maskedAnswer,
    citations: grounding.citations.map((citation) => ({
      ...citation,
      documentTitle: masked(citation.documentTitle),
      sectionAnchor: maskedOrNull(citation.sectionAnchor),
      citedExcerpt: masked(citation.citedExcerpt),
      ...(citation.relevanceReason !== undefined
        ? { relevanceReason: masked(citation.relevanceReason) }
        : {}),
    })),
    coverageWarnings: grounding.coverageWarnings.map(masked),
  };
}

/**
 * Sanitize a chat row before it is written. Declared shape, not heuristics: `content` always,
 * `generatedFiles[].content`, and any `grounding` (schema-driven, see `sanitizeGrounding`).
 *
 * Deliberately NOT gated — `attachments`: those are SSH paths the tool layer re-opens verbatim, so
 * a masked path would silently stop resolving. `agentName` and `generatedFiles[].images[].alt`
 * are identity/labels that must round-trip, the same reason grounding ids are left alone.
 */
export function sanitizeChatRow<
  T extends {
    content: string;
    generatedFiles?: ChatGeneratedFile[] | undefined;
    grounding?: ChatMessageGrounding | undefined;
  },
>(row: T): T {
  const next: T = { ...row, content: maskChatText(row.content, 'chat_body') };
  if (row.generatedFiles) {
    next.generatedFiles = row.generatedFiles.map((file) => ({
      ...file,
      ...(file.content !== undefined
        ? { content: maskChatText(file.content, 'chat_file') }
        : {}),
    }));
  }
  if (row.grounding) {
    next.grounding = sanitizeGrounding(row.grounding);
  }
  return next;
}
