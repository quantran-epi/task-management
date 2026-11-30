/**
 * Fixtures shared by the chat/team DLP tests. `validGrounding()` builds through the REAL schema,
 * so a field rename breaks the fixture instead of silently testing a shape the app never writes.
 */
import {
  ChatMessageGroundingSchema,
  type ChatMessageGrounding,
} from '../../../../src/services/ai/groundedAnswerSchemas';

export const PAN_DIGITS = '4111111111111111';

export function validGrounding(): ChatMessageGrounding {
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
        setMemberships: [
          { setId: '22222222-2222-4222-8222-222222222222', setName: `bộ ${PAN_DIGITS}` },
        ],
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
