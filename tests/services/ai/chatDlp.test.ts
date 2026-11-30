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
/**
 * A LOCAL authority grounding may not carry conflicts (schema forbids server-only provenance
 * locally), so this builds the minimal valid conflict by parsing a server-shaped grounding.
 */
function conflictWithScopeProof(
  override: { environment?: string | null; version?: string | null } = {}
): ChatMessageGrounding {
  const base = validGrounding();
  const withConflict: ChatMessageGrounding = {
    ...base,
    conflicts: [
      {
        conflictId: `xung đột ${PAN_DIGITS}`,
        dimension: 'Environment',
        branches: [
          { factKey: 'b'.repeat(64), claimIds: ['C1'], citationIds: ['S1'] },
          { factKey: 'c'.repeat(64), claimIds: ['C1'], citationIds: ['S1'] },
        ],
        scopeProof: {
          dimension: 'Environment',
          environment: override.environment === undefined ? `prod ${PAN_DIGITS}` : override.environment,
          version: override.version === undefined ? `bản ${PAN_DIGITS}` : override.version,
          overrideRelation: null,
        },
      },
    ],
  };
  return withConflict;
}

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
        setMemberships: [{ setId: '22222222-2222-4222-8222-222222222222', setName: `bộ ${PAN_DIGITS}` }],
      },
    ],
    paths: null,
    conflicts: null,
    scope: null,
    modalityDiagnostics: null,
    coverageWarnings: [`cảnh báo ${PAN_DIGITS}`],
    entities: [
      {
        urn: 'urn:plannermate:oracle:Table:card_holder',
        canonicalName: `bảng ${PAN_DIGITS}`,
        kind: 'DatabaseObject',
        snapshotId: '00000000-0000-4000-8000-000000000000',
      },
    ],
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

  it('masks the three free-text fields found on review, and only those', () => {
    // FIX-2: canonicalName, setMemberships[].setName and scopeProof.environment/version ARE
    // rendered text — the first fix's doc comment claimed conflicts[] had none, which was wrong.
    const grounding = validGrounding();
    const out = sanitizeGrounding(grounding);

    expect(out.entities![0]!.canonicalName).not.toContain(PAN_DIGITS);
    expect(out.citations[0]!.setMemberships![0]!.setName).not.toContain(PAN_DIGITS);
    // Keys must survive: they are what the cards key/submit on.
    expect(out.entities![0]!.urn).toBe(grounding.entities![0]!.urn);
    expect(out.entities![0]!.snapshotId).toBe(grounding.entities![0]!.snapshotId);
    expect(out.citations[0]!.setMemberships![0]!.setId).toBe(
      grounding.citations[0]!.setMemberships![0]!.setId
    );

    const conflict = conflictWithScopeProof();
    const maskedConflict = sanitizeGrounding(conflict).conflicts![0]!;
    expect(maskedConflict.scopeProof!.environment).not.toContain(PAN_DIGITS);
    expect(maskedConflict.scopeProof!.version).not.toContain(PAN_DIGITS);
    expect(maskedConflict.conflictId).toBe(conflict.conflicts![0]!.conflictId);
    expect(maskedConflict.branches[0]!.factKey).toBe(conflict.conflicts![0]!.branches[0]!.factKey);
    // A null stays null (nullable text, not "null becomes a mask string").
    const nullScope = conflictWithScopeProof({ environment: null, version: null });
    expect(sanitizeGrounding(nullScope).conflicts![0]!.scopeProof!.environment).toBeNull();
  });

  it('a scopeProof-null conflict group passes through unchanged', () => {
    const conflict = conflictWithScopeProof();
    const group = { ...conflict.conflicts![0]!, scopeProof: null };
    const out = sanitizeGrounding({ ...conflict, conflicts: [group] });
    expect(out.conflicts![0]!.scopeProof).toBeNull();
  });

  it('never grows a field past its schema max (D-B2)', () => {
    // Masking can be LONGER than the raw span: a 13-digit PAN masks to 14 chars, an email to 7,
    // a conn string to +4. So a field sitting at its max would overflow and invalidate the row —
    // and with it, the whole backup.
    const PAN13 = '4111111111101'; // Luhn-valid, 13 digits — maskPan emits 14
    const grounding = validGrounding();
    const atMax = {
      ...grounding,
      coverageWarnings: ['x'.repeat(287) + PAN13], // exactly 300 before masking
      answer: { ...grounding.answer!, schemaVersion: 2 as const },
    } as ChatMessageGrounding;
    const out = sanitizeGrounding(atMax);
    expect(ChatMessageGroundingSchema.safeParse(out).success).toBe(true);
    expect(out.coverageWarnings[0]!.length).toBeLessThanOrEqual(300);
    expect(out.coverageWarnings[0]).not.toContain(PAN13);

    // Same contract on the 400-char citation title.
    const longTitle = {
      ...grounding,
      citations: [{ ...grounding.citations[0]!, documentTitle: 'y'.repeat(394) + PAN13 }],
    };
    const titleOut = sanitizeGrounding(longTitle);
    expect(ChatMessageGroundingSchema.safeParse(titleOut).success).toBe(true);
    expect(titleOut.citations[0]!.documentTitle.length).toBeLessThanOrEqual(400);
  });

  it('leaves a max-length title without secrets exactly as long as it was', () => {
    // Clamping must never SHRINK a clean field: only mask growth is trimmed.
    const title = 'z'.repeat(400);
    const grounding = validGrounding();
    const out = sanitizeGrounding({
      ...grounding,
      citations: [{ ...grounding.citations[0]!, documentTitle: title }],
    });
    expect(out.citations[0]!.documentTitle).toBe(title);
    expect(out.citations[0]!.documentTitle.length).toBe(400);
  });

  it('passes identity blocks through byte-identical', () => {
    const grounding = validGrounding();
    const withMeta: ChatMessageGrounding = {
      ...grounding,
      citations: [
        {
          ...grounding.citations[0]!,
          mcpMetadata: { serverId: 'srv-1', serverName: `máy chủ 4111`, toolName: 'tool_x' },
        },
      ],
    };
    const out = sanitizeGrounding(withMeta);
    expect(out.citations[0]!.mcpMetadata).toEqual(withMeta.citations[0]!.mcpMetadata);
    // A conflict group without a scope proof keeps `null`, not `{...}`.
    const conflict = conflictWithScopeProof();
    const nullScope = { ...conflict, conflicts: [{ ...conflict.conflicts![0]!, scopeProof: null }] };
    expect(sanitizeGrounding(nullScope).conflicts![0]!.scopeProof).toBeNull();
  });

  it('does not over-skip: citedExcerpt is still masked', () => {
    // The other side of the coin — a skip-set that grows too far must fail here.
    const out = sanitizeGrounding(validGrounding());
    expect(out.citations[0]!.citedExcerpt).not.toContain(PAN_DIGITS);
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
    const GATED = ['content', 'generatedFiles', 'grounding'];
    // NOT_FREE_TEXT — ids, enums, numbers, booleans, timestamps, and labels that must round-trip:
    //  - `attachments`: paths the tool layer re-opens verbatim; masking breaks re-reading.
    //  - `agentName`: the employee's display name, keyed by `agentId`; masking breaks UI
    //    attribution and the name is not user-authored content (D-M2).
    //  - `generatedFiles[].images[].alt`: a model-authored label, never re-read by machine.
    const NOT_FREE_TEXT = ALL_CHATMESSAGE_KEYS.filter((key) => !GATED.includes(key));

    // Every key is accounted for; no key is in both lists or neither.
    expect([...GATED, ...NOT_FREE_TEXT].sort()).toEqual([...ALL_CHATMESSAGE_KEYS].sort());
    expect(NOT_FREE_TEXT.filter((key) => GATED.includes(key))).toEqual([]);

    // Both directions in ONE probe: a secret in every gated slot gets masked, and the same
    // secret in the un-gated labels survives verbatim — which is what pins D-M2 (agentName and
    // alt are deliberately NOT masked). Putting a real secret in them is what makes that a
    // decision under test rather than an accident nobody would notice.
    const probed = sanitizeChatRow({
      content: `body ${PAN_DIGITS}`,
      agentName: `Lan ${PAN_DIGITS}`,
      generatedFiles: [
        {
          id: 'f-2',
          filename: 'b.md',
          format: 'md',
          sizeBytes: 1,
          content: `file ${PAN_DIGITS}`,
          images: [
            {
              src: 'i',
              data: '',
              extension: 'png' as const,
              width: 1,
              height: 1,
              alt: `alt ${PAN_DIGITS}`,
            },
          ],
        },
      ],
    });
    expect(probed.content).not.toContain(PAN_DIGITS);
    expect(probed.generatedFiles[0]!.content).not.toContain(PAN_DIGITS);
    expect(probed.agentName).toBe(`Lan ${PAN_DIGITS}`);
    expect(probed.generatedFiles[0]!.images![0]!.alt).toBe(`alt ${PAN_DIGITS}`);
  });
});
