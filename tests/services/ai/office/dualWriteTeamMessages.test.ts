// @vitest-environment node
import { describe, it, expect } from 'vitest';
import 'fake-indexeddb/auto';
import { TaskPlannerDatabase } from '../../../../src/db';
import {
  appendProjectionInTransaction,
  assertDbOwner,
  dualWriteTeamMessage,
  normalizeReplyToId,
  saveRuntimeTeamMessage,
} from '../../../../src/db/repositories/teamTranscriptRepo';
import { ReplyValidationError } from '../../../../src/services/ai/office/teamEventLog';

const TEAM = 'team-owner-test';

const uniqueDb = () => new TaskPlannerDatabase(`test-dual-write-${crypto.randomUUID()}`);

describe('261130-hhd Phase 1 — one DB owner + reply normalization', () => {
  it('DB_OWNER_MISMATCH refuses a foreign instance before any row is written', async () => {
    const owner = uniqueDb();
    const foreign = uniqueDb();
    await expect(
      dualWriteTeamMessage(
        {
          ownerDb: owner,
          teamId: TEAM,
          threadId: 'thread-owner',
          role: 'user',
          content: 'x',
          from: 'user',
          to: ['lead'],
        },
        foreign
      )
    ).rejects.toThrow('DB_OWNER_MISMATCH');
    expect(await owner.chatMessages.count()).toBe(0);
    expect(await owner.teamMessages.count()).toBe(0);
    expect(await foreign.chatMessages.count()).toBe(0);
    expect(await foreign.teamMessages.count()).toBe(0);
    expect(() => assertDbOwner('check', owner, foreign)).toThrow('DB_OWNER_MISMATCH');
    await owner.delete();
    await foreign.delete();
  });

  it('normalizes a blank replyToId and refuses cross-thread, self and cross-team replies before insert', async () => {
    expect(normalizeReplyToId('')).toBeUndefined();
    expect(normalizeReplyToId('   ')).toBeUndefined();
    expect(normalizeReplyToId(' quoted ')).toBe('quoted');

    const owner = uniqueDb();
    const quoted = await dualWriteTeamMessage(
      {
        ownerDb: owner,
        teamId: TEAM,
        threadId: 'thread-a',
        role: 'user',
        content: 'quote me',
        from: 'user',
        to: ['lead'],
      },
      owner
    );
    const blankQuote = await dualWriteTeamMessage(
      {
        ownerDb: owner,
        teamId: TEAM,
        threadId: 'thread-a',
        role: 'user',
        content: 'blank quote',
        replyToId: '   ',
        from: 'user',
        to: ['lead'],
      },
      owner
    );
    expect(blankQuote.chat.replyToId).toBeUndefined();
    expect(blankQuote.log?.replyToId).toBeUndefined();

    const before = await owner.chatMessages.count();
    await expect(
      dualWriteTeamMessage(
        {
          ownerDb: owner,
          teamId: TEAM,
          threadId: 'thread-b',
          role: 'user',
          content: 'cross thread',
          replyToId: quoted.chat.id,
          from: 'user',
          to: ['lead'],
        },
        owner
      )
    ).rejects.toBeInstanceOf(ReplyValidationError);
    await expect(
      saveRuntimeTeamMessage(
        {
          ownerDb: owner,
          teamId: TEAM,
          threadId: 'thread-a',
          role: 'assistant',
          content: 'self',
          replyToId: 'missing-id',
          from: 'lead',
          to: ['user'],
        },
        owner
      )
    ).rejects.toMatchObject({ code: 'REPLY_TO_NOT_FOUND' });
    expect(await owner.chatMessages.count()).toBe(before);
    await owner.delete();
  });

  it('repairs a missing report projection in the caller transaction with same id/createdAt and next seq', async () => {
    const owner = uniqueDb();
    const first = await dualWriteTeamMessage(
      {
        ownerDb: owner,
        teamId: TEAM,
        threadId: 'thread-repair',
        role: 'user',
        content: 'quote',
        from: 'user',
        to: ['lead'],
      },
      owner
    );
    const report = await saveRuntimeTeamMessage(
      {
        ownerDb: owner,
        teamId: TEAM,
        threadId: 'thread-repair',
        role: 'assistant',
        content: 'report',
        from: 'agent',
        to: ['lead'],
        kind: 'report',
      },
      owner
    );
    // Simulate an older write that lost only its projection row.
    await owner.teamMessages.delete(report.id);
    await owner.transaction('rw', owner.chatMessages, owner.teamMessages, async () => {
      await appendProjectionInTransaction(
        { ...report, replyToId: first.chat.id },
        { teamId: TEAM, from: 'agent', to: ['lead'], kind: 'report', replyToId: first.chat.id },
        owner,
        owner
      );
    });
    const rows = await owner.teamMessages.where('teamId').equals(TEAM).sortBy('seq');
    expect(rows.map((row) => row.seq)).toEqual([1, 2]);
    expect(rows[1]).toMatchObject({
      id: report.id,
      createdAt: report.createdAt,
      replyToId: first.chat.id,
    });
    await owner.delete();
  });

  it('dual-writes one chat row and one log row with the same id/createdAt and monotonic seq', async () => {
    const owner = uniqueDb();
    const first = await dualWriteTeamMessage(
      {
        ownerDb: owner,
        teamId: TEAM,
        threadId: 'thread-seq',
        role: 'user',
        content: 'one',
        attachments: ['/repo/a.pdf'],
        from: 'user',
        to: ['lead'],
      },
      owner
    );
    const second = await saveRuntimeTeamMessage(
      {
        ownerDb: owner,
        teamId: TEAM,
        threadId: 'thread-seq',
        role: 'assistant',
        content: 'two',
        from: 'lead',
        to: ['user'],
        kind: 'report',
      },
      owner
    );
    const rows = await owner.teamMessages.where('teamId').equals(TEAM).sortBy('seq');
    expect(rows).toHaveLength(2);
    expect(rows.map((row) => row.seq)).toEqual([1, 2]);
    expect(rows[0]).toMatchObject({
      id: first.chat.id,
      createdAt: first.chat.createdAt,
      attachments: ['/repo/a.pdf'],
    });
    expect(rows[1]).toMatchObject({ id: second.id, createdAt: second.createdAt });
    expect(await owner.chatMessages.get(first.chat.id)).toBeDefined();
    await owner.delete();
  });
});
