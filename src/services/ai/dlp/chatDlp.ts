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

/** Walk a structured value, masking every string leaf. Arrays and objects keep their shape. */
function maskDeep<T>(value: T, fieldType: ChatDlpFieldType): T {
  if (typeof value === 'string') return maskChatText(value, fieldType) as unknown as T;
  if (Array.isArray(value)) {
    return value.map((item) => maskDeep(item, fieldType)) as unknown as T;
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      out[key] = maskDeep(item, fieldType);
    }
    return out as unknown as T;
  }
  return value;
}

/**
 * The grounded update path reuses this so a legacy row's grounding cannot carry a secret either.
 * Declared shape: answer conclusion/claims/hypotheses/unsupportedParts, every citation label and
 * excerpt, coverage warnings.
 */
export function sanitizeGrounding(grounding: ChatMessageGrounding): ChatMessageGrounding {
  return maskDeep(grounding, 'chat_grounding');
}

/**
 * Sanitize a chat row before it is written. Declared shape, not heuristics: `content` always,
 * `agentName`, `generatedFiles[].content` and their image alts, and any `grounding`.
 *
 * Deliberately NOT gated — `attachments`: those are SSH paths the tool layer re-opens verbatim, so
 * a masked path would silently stop resolving. They come from file pickers, not free prose.
 */
export function sanitizeChatRow<
  T extends {
    content: string;
    generatedFiles?: ChatGeneratedFile[] | undefined;
    grounding?: ChatMessageGrounding | undefined;
    agentName?: string | undefined;
  },
>(row: T): T {
  const next: T = { ...row, content: maskChatText(row.content, 'chat_body') };
  // An agent's display name is free text written into the row, so it goes through the same gate.
  // Nothing round-trips on it (attribution reads `agentId`), so masking costs nothing.
  if (row.agentName) next.agentName = maskChatText(row.agentName, 'chat_body');
  if (row.generatedFiles) {
    next.generatedFiles = row.generatedFiles.map((file) => ({
      ...file,
      ...(file.content !== undefined
        ? { content: maskChatText(file.content, 'chat_file') }
        : {}),
      ...(file.images
        ? {
            images: file.images.map((image) => ({
              ...image,
              ...(image.alt !== undefined
                ? { alt: maskChatText(image.alt, 'chat_file') }
                : {}),
            })),
          }
        : {}),
    }));
  }
  if (row.grounding) {
    next.grounding = sanitizeGrounding(row.grounding);
  }
  return next;
}
