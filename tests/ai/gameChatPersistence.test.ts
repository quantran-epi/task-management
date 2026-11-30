/**
 * Game transcript persistence (DESIGN Rev 9c §5.1–5.3): the DB is the only transcript store, and
 * the write path is DLP-gated end to end. Drives the real `saveMessage`/`getMessagesByThreadId`
 * against fake-indexeddb — a mock would prove nothing about what actually lands on disk.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { TaskPlannerDatabase } from '../../src/db';
import {
  createOrGetThread,
  getMessagesByThreadId,
  saveMessage,
  updateChatMessageGrounding,
  ThreadMissingError,
} from '../../src/db/repositories/chatRepo';
import { clearGameChatThread } from '../../src/components/ai/aiOfficeGameFlow';
import { deleteTeam } from '../../src/db/repositories/aiTeamRepo';
import { exportBackupPayload } from '../../src/services/backup/exportBackup';
import { validateBackupPayload } from '../../src/services/backup/validateBackup';
import { sanitizeGrounding } from '../../src/services/ai/dlp/chatDlp';
import {
  ChatMessageGroundingSchema,
  type ChatMessageGrounding,
} from '../../src/services/ai/groundedAnswerSchemas';

const TEAM_ID = '77777777-7777-4777-8777-777777777777';
const OTHER_TEAM_ID = '88888888-8888-4888-8888-888888888888';
const PAN = '4111111111111111';

let db: TaskPlannerDatabase;

beforeEach(async () => {
  db = new TaskPlannerDatabase(`game-persist-${Date.now()}-${Math.random()}`);
  await db.open();
});

afterEach(() => {
  db.close();
});

describe('game chat persistence', () => {
  it('creates one game thread per team and reuses it', async () => {
    const a = await createOrGetThread({ scopeType: 'game', entityId: TEAM_ID }, db);
    const b = await createOrGetThread({ scopeType: 'game', entityId: TEAM_ID }, db);
    expect(a.scopeType).toBe('game');
    expect(a.scopeKey).toBe(`game:${TEAM_ID}`);
    expect(b.id).toBe(a.id);
  });

  it('masks secrets on the way in and reads back the masked row', async () => {
    const thread = await createOrGetThread({ scopeType: 'game', entityId: TEAM_ID }, db);
    const saved = await saveMessage(
      {
        threadId: thread.id,
        role: 'user',
        content: `kết nối oracle://scott:tiger@db1/XE với thẻ ${PAN}`,
      },
      db
    );
    expect(saved.content).toBe('kết nối oracle://•••:•••@db1/XE với thẻ 411111••••••1111');
    const [row] = await getMessagesByThreadId(thread.id, db);
    expect(row?.content).not.toContain('tiger');
    expect(row?.content).not.toContain(PAN);
  });

  it('refuses to write into a deleted thread instead of leaving an orphan row', async () => {
    const thread = await createOrGetThread({ scopeType: 'game', entityId: TEAM_ID }, db);
    await db.chatThreads.delete(thread.id);
    await expect(
      saveMessage({ threadId: thread.id, role: 'user', content: 'mồ côi' }, db)
    ).rejects.toBeInstanceOf(ThreadMissingError);
    expect(await db.chatMessages.where('threadId').equals(thread.id).count()).toBe(0);
  });

  it('masks grounding written after the fact', async () => {
    const thread = await createOrGetThread({ scopeType: 'game', entityId: TEAM_ID }, db);
    const row = await saveMessage({ threadId: thread.id, role: 'assistant', content: 'ok' }, db);
    await updateChatMessageGrounding(
      row.id,
      {
        schemaVersion: 1,
        authority: 'local',
        outcome: 'READY',
        answer: null,
        citations: [],
        paths: null,
        conflicts: null,
        scope: null,
        modalityDiagnostics: null,
        coverageWarnings: [`cảnh báo số thẻ ${PAN}`],
        fallbackReason: 'SERVER_DISABLED',
        routerVersion: null,
        promptVersion: 'test',
        modelId: null,
        createdAt: new Date().toISOString(),
      },
      db
    );
    const reread = await db.chatMessages.get(row.id);
    expect(JSON.stringify(reread?.grounding)).not.toContain(PAN);
  });
});

describe('grounding survives the DLP gate and the backup round-trip (D-B1)', () => {
  // A UUID-shaped id must survive masking. The date part of v4 uuids is `4000`/`8000`, and the
  // PAN/CCCD rules match any 13–19 digit run, so a blind deep walk corrupted real rows.
  const DOC_ID = '11111111-1111-4111-8111-111111111111';

  function groundingWithIds(): ChatMessageGrounding {
    return ChatMessageGroundingSchema.parse({
      schemaVersion: 1,
      authority: 'local',
      outcome: 'READY',
      answer: {
        schemaVersion: 2,
        language: 'vi',
        conclusion: 'Số thẻ 4111111111111111 đã lộ',
        confidence: 'high',
        confidenceReason: 'thấy trong log',
        claims: [
          {
            id: 'C1',
            text: 'thẻ 4111111111111111',
            classification: 'DIRECT',
            citationIds: ['L1'],
            pathId: null,
          },
        ],
        hypotheses: [],
        unsupportedParts: [],
      },
      citations: [
        {
          citationId: 'L1',
          documentId: DOC_ID,
          documentTitle: 'Tài liệu 4111111111111111',
          sectionAnchor: 'sec-1',
          lineStart: 1,
          lineEnd: 2,
          authority: 'local',
          evidenceClass: 'LOCAL',
          snapshotId: null,
          publishedContentHash: null,
          citedExcerpt: 'trích 4111111111111111',
        },
      ],
      paths: null,
      conflicts: null,
      scope: null,
      modalityDiagnostics: null,
      coverageWarnings: [],
      fallbackReason: 'SERVER_DISABLED',
      routerVersion: null,
      promptVersion: 'test',
      modelId: null,
      createdAt: '2026-12-01T10:00:00.000Z',
    });
  }

  it('sanitizeGrounding keeps the shape valid and the ids byte-identical', () => {
    const grounding = groundingWithIds();
    const out = sanitizeGrounding(grounding);
    expect(ChatMessageGroundingSchema.safeParse(out).success).toBe(true);
    expect(out.citations[0]!.documentId).toBe(DOC_ID);
    expect(out.answer?.conclusion).not.toContain('4111111111111111');
  });

  it('a masked grounding still exports and validates as a restorable backup', async () => {
    // The BLOCKER end to end: before the fix, this row failed `ChatMessageGroundingSchema` on
    // import, so the user's own backup was rejected.
    // The backup validator requires a game thread's entityId to exist as an aiTeams row.
    const now = new Date().toISOString();
    await db.aiTeams.add({
      id: TEAM_ID,
      name: 'Team',
      budgetTokens: 1000,
      createdAt: now,
      updatedAt: now,
    } as never);
    const thread = await createOrGetThread({ scopeType: 'game', entityId: TEAM_ID }, db);
    const row = await saveMessage(
      { threadId: thread.id, role: 'assistant', content: 'ok' },
      db
    );
    await updateChatMessageGrounding(row.id, groundingWithIds(), db);

    const stored = await db.chatMessages.get(row.id);
    expect(ChatMessageGroundingSchema.safeParse(stored?.grounding).success).toBe(true);

    const payload = await exportBackupPayload(db);
    const validation = validateBackupPayload(payload);
    expect(validation.valid).toBe(true);
    expect(validation.errors).toEqual([]);
    // The UUID is what makes citations resolve; it must be present verbatim in the export.
    // (A local citation carries no snapshot id; that path is covered where `snapshotId` is set.)
    expect(JSON.stringify(payload)).toContain(DOC_ID);
  });
});

describe('clear and cascade — scoped to the game thread only', () => {
  it('clearGameChatThread deletes the game thread and its rows, not the team thread', async () => {
    const gameThread = await createOrGetThread({ scopeType: 'game', entityId: TEAM_ID }, db);
    const teamThread = await createOrGetThread({ scopeType: 'team', entityId: TEAM_ID }, db);
    await saveMessage({ threadId: gameThread.id, role: 'user', content: 'game' }, db);
    await saveMessage({ threadId: teamThread.id, role: 'user', content: 'team' }, db);

    const deleted = await clearGameChatThread(db, TEAM_ID);
    expect(deleted).toBe(1);
    expect(await db.chatThreads.get(gameThread.id)).toBeUndefined();
    expect(await db.chatMessages.where('threadId').equals(gameThread.id).count()).toBe(0);
    // The team transcript is a different store/purpose and must survive.
    expect(await db.chatThreads.get(teamThread.id)).toBeDefined();
    expect(await db.chatMessages.where('threadId').equals(teamThread.id).count()).toBe(1);
  });

  it('deleting a team cascades both its team and game threads', async () => {
    const now = new Date().toISOString();
    await db.aiTeams.add({
      id: TEAM_ID,
      name: 'Team',
      createdAt: now,
      updatedAt: now,
    } as never);
    await db.aiTeams.add({
      id: OTHER_TEAM_ID,
      name: 'Other',
      createdAt: now,
      updatedAt: now,
    } as never);
    const gameThread = await createOrGetThread({ scopeType: 'game', entityId: TEAM_ID }, db);
    const teamThread = await createOrGetThread({ scopeType: 'team', entityId: TEAM_ID }, db);
    const otherGame = await createOrGetThread({ scopeType: 'game', entityId: OTHER_TEAM_ID }, db);
    await saveMessage({ threadId: gameThread.id, role: 'user', content: 'a' }, db);
    await saveMessage({ threadId: teamThread.id, role: 'user', content: 'b' }, db);
    await saveMessage({ threadId: otherGame.id, role: 'user', content: 'c' }, db);

    await deleteTeam(TEAM_ID, db);

    expect(await db.chatThreads.get(gameThread.id)).toBeUndefined();
    expect(await db.chatThreads.get(teamThread.id)).toBeUndefined();
    expect(await db.chatMessages.where('threadId').equals(gameThread.id).count()).toBe(0);
    expect(await db.chatMessages.where('threadId').equals(teamThread.id).count()).toBe(0);
    // Another team's game chat is untouched.
    expect(await db.chatThreads.get(otherGame.id)).toBeDefined();
    expect(await db.chatMessages.where('threadId').equals(otherGame.id).count()).toBe(1);
  });
});
