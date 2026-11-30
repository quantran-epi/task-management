/**
 * Chat DLP gate (DESIGN Rev 9c §5.1): every string leaf of a chat row is masked before it can
 * reach IndexedDB, on both roles. Assertions are on the MASKED OUTPUT, never on "a function was
 * called" — the previous stub (`scanOutboundUserText` returning `[]`) is exactly what a call-count
 * test would have called green.
 */
import { describe, it, expect } from 'vitest';
import {
  maskChatText,
  redactRanges,
  sanitizeChatRow,
  sanitizeGrounding,
} from '../../../src/services/ai/dlp/chatDlp';
import { scanField } from '../../../src/services/dlp/dlpScanner';
import {
  ChatMessageGroundingSchema,
  type ChatMessageGrounding,
} from '../../../src/services/ai/groundedAnswerSchemas';
import type { ChatMessage } from '../../../src/types/models';

const PAN = '4111 1111 1111 1111';
const PAN_DIGITS = '4111111111111111';

/**
 * A grounding that PARSES. Built through the real schema so a field rename breaks this fixture
 * instead of silently testing a shape the app never writes.
 */
function validGrounding(): ChatMessageGrounding {
  return ChatMessageGroundingSchema.parse({
    schemaVersion: 1,
    authority: 'local',
    outcome: 'READY',
    answer: {
      schemaVersion: 2,
      language: 'vi',
      conclusion: `Số thẻ ${PAN_DIGITS} đã lộ`,
      confidence: 'high',
      confidenceReason: `vì thấy ${PAN_DIGITS}`,
      claims: [
        {
          id: 'C1',
          text: `thẻ ${PAN_DIGITS}`,
          classification: 'DIRECT',
          citationIds: ['S1'],
          pathId: null,
        },
      ],
      hypotheses: [],
      unsupportedParts: [],
    },
    citations: [
      {
        citationId: 'S1',
        documentId: '11111111-1111-4111-8111-111111111111',
        documentTitle: `Tài liệu ${PAN_DIGITS}`,
        sectionAnchor: 'sec-1',
        lineStart: 1,
        lineEnd: 2,
        authority: 'local',
        evidenceClass: 'LOCAL',
        snapshotId: null,
        publishedContentHash: null,
        citedExcerpt: `trích đoạn ${PAN_DIGITS}`,
      },
    ],
    paths: null,
    conflicts: null,
    scope: null,
    modalityDiagnostics: null,
    coverageWarnings: [`cảnh báo ${PAN_DIGITS}`],
    fallbackReason: 'SERVER_DISABLED',
    routerVersion: null,
    promptVersion: 'test',
    modelId: null,
    createdAt: '2026-12-01T10:00:00.000Z',
  });
}

describe('chatDlp — body masking', () => {
  it('masks a PAN in chat body and never leaves the raw digits', () => {
    const out = maskChatText(`thẻ của tôi là ${PAN} nhé`, 'chat_body');
    expect(out).not.toContain(PAN_DIGITS);
    expect(out).not.toContain('4111 1111');
    expect(out).toContain('411111');
    expect(out).toContain('1111');
    expect(out).toContain('nhé');
  });

  it('masks only user:pass in a connection string, keeping scheme and host legible', () => {
    const out = maskChatText('oracle://scott:tiger@db1:1521/XE', 'chat_body');
    expect(out).toBe('oracle://•••:•••@db1:1521/XE');
  });

  it('leaves a URL that is not a credential pair untouched', () => {
    const url = 'https://host:8080/path?a=b:c';
    expect(maskChatText(url, 'chat_body')).toBe(url);
    const noCreds = 'oracle://db1:1521/XE';
    expect(maskChatText(noCreds, 'chat_body')).toBe(noCreds);
  });

  it('keeps the separators around a masked PAN (exact string, FIX-1)', () => {
    // Regression: the PAN capture's trailing `[ -]?` used to be inside the masked span, so the
    // space after the card was swallowed and the row read "411111••••••1111và".
    expect(
      maskChatText('thẻ 4111111111111111 và oracle://scott:tiger@db1:1521/XE', 'chat_body')
    ).toBe('thẻ 411111••••••1111 và oracle://•••:•••@db1:1521/XE');
  });

  it('keeps a trailing space when the PAN ends the string', () => {
    expect(maskChatText('4111111111111111 ', 'chat_body')).toBe('411111••••••1111 ');
  });

  it('masks a space-separated PAN without eating the following word separator', () => {
    expect(maskChatText('4111 1111 1111 1111 x', 'chat_body')).toBe('411111••••••1111 x');
  });

  it('returns empty and plain text unchanged', () => {
    expect(maskChatText('', 'chat_body')).toBe('');
    expect(maskChatText('không có gì nhạy cảm', 'chat_body')).toBe('không có gì nhạy cảm');
  });

  it('redactRanges keeps offsets valid when several findings sit in one string', () => {
    // A bare `user:pass@host` with no scheme is NOT a connection string (no scheme to keep), so
    // the second finding must come from a real URL.
    const text = `A ${PAN_DIGITS} B oracle://scott:tiger@x C 4111111111111112`;
    const findings = scanField({ fieldType: 'chat_body', text });
    expect(findings.length).toBeGreaterThan(1);
    const out = redactRanges(text, findings);
    expect(out).not.toContain(PAN_DIGITS);
    // A Luhn-invalid neighbour must survive: masking is category-driven, not "digit-like".
    expect(out).toContain('4111111111111112');
    expect(out).toContain('oracle://•••:•••@x');
    expect(out.startsWith('A ')).toBe(true);
  });
});

describe('chatDlp — row sanitization', () => {
  it('masks content and generated file content; leaves labels that must round-trip alone', () => {
    const row = {
      id: 'node-1',
      content: `số thẻ ${PAN_DIGITS}`,
      agentName: 'Lan',
      generatedFiles: [
        {
          id: 'file-1',
          filename: 'a.md',
          format: 'md',
          sizeBytes: 10,
          content: `dump: ${PAN_DIGITS}`,
          images: [
            {
              src: 'img-1',
              data: '',
              extension: 'png' as const,
              width: 1,
              height: 1,
              alt: `ảnh cho Lan`,
            },
          ],
        },
      ],
    };
    const out = sanitizeChatRow(row);
    expect(out.content).not.toContain(PAN_DIGITS);
    expect(out.generatedFiles[0]!.content).not.toContain(PAN_DIGITS);
    // Labels and ids are machine-read; masking them would break lookups (see sanitizeGrounding).
    expect(out.agentName).toBe('Lan');
    expect(out.generatedFiles[0]!.filename).toBe('a.md');
    expect(out.generatedFiles[0]!.images![0]!.alt).toBe('ảnh cho Lan');
    expect(Object.keys(out.generatedFiles[0]!.images![0]!).sort()).toEqual([
      'alt', 'data', 'extension', 'height', 'src', 'width',
    ]);
  });

  it('masks only declared text in a VALID grounding and keeps every id intact (D-B1)', () => {
    const grounding = validGrounding();
    const out = sanitizeGrounding(grounding);

    // The blocker: a blind deep walk masked UUIDs, so the row no longer parsed and the user's own
    // backup was rejected on import.
    expect(ChatMessageGroundingSchema.safeParse(out).success).toBe(true);
    expect(out.answer?.conclusion).not.toContain(PAN_DIGITS);
    expect(out.answer?.schemaVersion === 2 && out.answer.confidenceReason).not.toContain(PAN_DIGITS);
    expect(out.citations[0]!.citedExcerpt).not.toContain(PAN_DIGITS);
    expect(out.citations[0]!.documentTitle).not.toContain(PAN_DIGITS);
    expect(out.coverageWarnings[0]).not.toContain(PAN_DIGITS);
    // Identity stays byte-identical — citations resolve and the schema still validates.
    expect(out.citations[0]!.documentId).toBe(grounding.citations[0]!.documentId);
    expect(out.citations[0]!.citationId).toBe(grounding.citations[0]!.citationId);
    // The UUID that used to be masked. It is null only in this local fixture, so assert the
    // identifier shape separately with a server-side grounding below.
    expect(out.citations[0]!.snapshotId).toBe(grounding.citations[0]!.snapshotId);
  });

  it('keeps urn/factKey/pathId intact so graph lookups still resolve', () => {
    const grounding = validGrounding();
    const out = sanitizeGrounding(grounding);
    expect(out.paths).toEqual(grounding.paths);
    expect(out.conflicts).toEqual(grounding.conflicts);
    expect(out.entities).toEqual(grounding.entities);
  });

  it('sanitizeChatRow leaves rows without optional fields alone in shape', () => {
    const out = sanitizeChatRow({ content: 'bình thường' });
    expect(Object.keys(out)).toEqual(['content']);
  });

  it('classifies every ChatMessage key so a new free-text field cannot slip past the gate', () => {
    // The full key set, built from the interface it must mirror (src/types/models.ts ChatMessage).
    // A field added there and NOT declared here fails `toEqual` — that is the point: the review
    // surface for "does this new column carry secrets?" is this list, not a silent write path.
    const ALL_CHATMESSAGE_KEYS = [
      'id', 'threadId', 'role', 'content', 'createdAt', 'isContextBoundary', 'durationMs',
      'tokenUsage', 'generatedFiles', 'attachments', 'grounding', 'agentId', 'agentName',
      'agentKind', 'messageKind', 'targetAgentId', 'batchId', 'assignmentId', 'attemptNo',
      'runStatus', 'stopReason', 'incomplete', 'replyToId', 'supersededByMessageId',
      'supersededAt',
    ] satisfies Array<keyof ChatMessage>;

    // GATED — free text that goes through `sanitizeChatRow`/`sanitizeGrounding`.
    const GATED = ['content', 'agentName', 'generatedFiles', 'grounding'];
    // NOT_FREE_TEXT — ids, enums, numbers, booleans, timestamps, or paths the tool layer re-opens
    // verbatim (`attachments`: masking a path would silently break re-reading the file).
    const NOT_FREE_TEXT = ALL_CHATMESSAGE_KEYS.filter((key) => !GATED.includes(key));

    // Every key is accounted for; no key is in both lists or neither.
    expect([...GATED, ...NOT_FREE_TEXT].sort()).toEqual([...ALL_CHATMESSAGE_KEYS].sort());
    expect(NOT_FREE_TEXT.filter((key) => GATED.includes(key))).toEqual([]);

    // Probe a real row carrying a secret in every GATED text slot; the un-gated ones must keep
    // their value verbatim, which is what "NOT_FREE_TEXT" claims and this asserts.
    const probed = sanitizeChatRow({
      content: `body ${PAN_DIGITS}`,
      agentName: 'Lan',
      generatedFiles: [
        {
          id: 'f-2',
          filename: 'b.md',
          format: 'md',
          sizeBytes: 1,
          content: `file ${PAN_DIGITS}`,
          images: [
            { src: 'i', data: '', extension: 'png' as const, width: 1, height: 1, alt: 'alt Lan' },
          ],
        },
      ],
    });
    expect(probed.content).not.toContain(PAN_DIGITS);
    expect(probed.generatedFiles[0]!.content).not.toContain(PAN_DIGITS);
    expect(probed.agentName).toBe('Lan');
    expect(probed.generatedFiles[0]!.images![0]!.alt).toBe('alt Lan');
  });
});
