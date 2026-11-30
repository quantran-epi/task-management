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
 * Mask one declared TEXT leaf, then clamp to that field's schema `max`.
 *
 * Clamping is not cosmetic: masking can make a string LONGER (`maskPan` on a 13-digit PAN emits
 * 14 chars; an email mask adds one; a connection-string mask four). A field already at its max
 * would then fail `ChatMessageGroundingSchema` and take the whole backup with it. Truncating after
 * masking is safe — the head of a PAN mask is the deliberately-visible BIN.
 */
function masked(text: string, max: number): string {
  const out = maskChatText(text, 'chat_grounding');
  return out.length > max ? out.slice(0, max) : out;
}

function maskedOrNull(text: string | null, max: number): string | null {
  return text === null ? null : masked(text, max);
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
 * documentTitle/sectionAnchor/citedExcerpt/relevanceReason/setMemberships[].setName,
 * entities[].canonicalName, conflicts[].scopeProof.environment+version, coverageWarnings.
 *
 * Intentionally NOT masked: every id (citationId, documentId, snapshotId, publishedContentHash,
 * pathId, setId, conflictId), `urn`/`nodeUrns`/`edgeFactKeys`/`factKey` (graph keys re-resolved by
 * lookup), `mcpMetadata` (server/tool identity). `paths[]`, `coverage[]`, `stageDiagnostics[]`,
 * `graphCounts`, `failedSeeds[]` genuinely carry no free text — enum/number only. NOTE
 * `conflicts[]` is NOT in that list: `scopeProof.environment`/`version` are free text.
 */
export function sanitizeGrounding(grounding: ChatMessageGrounding): ChatMessageGrounding {
  const answer = grounding.answer;
  const maskedAnswer: ChatMessageGrounding['answer'] = answer
    ? answer.schemaVersion === 1
      ? {
          ...answer,
          conclusion: masked(answer.conclusion, 1200),
          claims: answer.claims.map((claim) => ({ ...claim, text: masked(claim.text, 800) })),
          unsupportedParts: answer.unsupportedParts.map((part) => masked(part, 300)),
        }
      : {
          ...answer,
          conclusion: masked(answer.conclusion, 12000),
          confidenceReason: masked(answer.confidenceReason, 500),
          claims: answer.claims.map((claim) => ({ ...claim, text: masked(claim.text, 1000) })),
          ...(answer.citationReasons
            ? {
                citationReasons: Object.fromEntries(
                  Object.entries(answer.citationReasons).map(([id, reason]) => [
                    id,
                    masked(reason, 1000),
                  ])
                ),
              }
            : {}),
          hypotheses: answer.hypotheses.map((hypothesis) => ({
            ...hypothesis,
            text: masked(hypothesis.text, 1000),
            justification: masked(hypothesis.justification, 500),
          })),
          unsupportedParts: answer.unsupportedParts.map((part) => masked(part, 500)),
        }
    : null;

  return {
    ...grounding,
    answer: maskedAnswer,
    citations: grounding.citations.map((citation) => ({
      ...citation,
      documentTitle: masked(citation.documentTitle, 400),
      sectionAnchor: maskedOrNull(citation.sectionAnchor, 256),
      citedExcerpt: masked(citation.citedExcerpt, 16000),
      ...(citation.relevanceReason !== undefined
        ? { relevanceReason: masked(citation.relevanceReason, 1000) }
        : {}),
      // `setId` stays (uuid key); only the human label is text.
      ...(citation.setMemberships
        ? {
            setMemberships: citation.setMemberships.map((membership) => ({
              ...membership,
              setName: masked(membership.setName, 200),
            })),
          }
        : {}),
    })),
    coverageWarnings: grounding.coverageWarnings.map((warning) => masked(warning, 300)),
    // Rendered on SeedEntityCard and fed back into a later turn; `urn` is the lookup key.
    ...(grounding.entities
      ? {
          entities: grounding.entities.map((entity) => ({
            ...entity,
            canonicalName: masked(entity.canonicalName, 200),
          })),
        }
      : {}),
    // The one conflict sub-object with free text: environment/version are shown by
    // ScopeVariationCard and GraphPathCard. `factKey`/`conflictId` stay.
    ...(grounding.conflicts
      ? {
          conflicts: grounding.conflicts.map((group) =>
            group.scopeProof
              ? {
                  ...group,
                  scopeProof: {
                    ...group.scopeProof,
                    environment: maskedOrNull(group.scopeProof.environment, 32),
                    version: maskedOrNull(group.scopeProof.version, 32),
                  },
                }
              : group
          ),
        }
      : {}),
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
