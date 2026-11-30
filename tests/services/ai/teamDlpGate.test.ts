/**
 * Task 3.1 — the team/office write paths pass the same DLP gate as drawer and game.
 *
 * Both tables land in the backup (`restoreBackup.ts` / `exportBackup.ts`), so a raw PAN in either
 * one is a plaintext leak. These are BEHAVIOUR tests against the real repositories: asserting the
 * source contains `maskChatText` (the structure test) does not prove the string that reaches
 * IndexedDB was actually masked.
 */
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TaskPlannerDatabase } from '../../../src/db';
import {
  dualWriteTeamMessage,
  insertReportMessage,
  saveTeamMessage,
  saveRuntimeTeamMessage,
  supersedeTeamMessage,
} from '../../../src/db/repositories/teamTranscriptRepo';
import { appendMessage } from '../../../src/services/ai/office/teamEventLog';
import { maskChatText, type ChatDlpFieldType } from '../../../src/services/ai/dlp/chatDlp';
import { ChatMessageGroundingSchema } from '../../../src/services/ai/groundedAnswerSchemas';
import { validGrounding } from './__fixtures__/validGrounding';

const TEAM_ID = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
const THREAD_ID = 'bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb';
const NOW = '2026-12-01T10:00:00.000Z';
const PAN = '4111111111111111';
const RAW = `gửi thẻ ${PAN} cho tôi`;

let db: TaskPlannerDatabase;

beforeEach(async () => {
  db = new TaskPlannerDatabase(`team-dlp-${Math.random()}`);
  await db.open();
  await db.chatThreads.add({
    id: THREAD_ID,
    scopeKey: `team:${TEAM_ID}`,
    scopeType: 'team',
    entityId: TEAM_ID,
    createdAt: NOW,
    updatedAt: NOW,
  } as never);
});

afterEach(async () => {
  await db.delete();
});

/** Every persisted row in BOTH text tables, flattened for a raw-secret sweep. */
async function allText(): Promise<string> {
  const chats = await db.chatMessages.toArray();
  const logs = await db.teamMessages.toArray();
  return JSON.stringify([chats.map((row) => row.content), logs.map((row) => row.content)]);
}

describe('team transcript DLP gate', () => {
  it('saveTeamMessage masks the chat row', async () => {
    const saved = await saveTeamMessage({ threadId: THREAD_ID, role: 'user', content: RAW }, db);
    expect(saved.content).not.toContain(PAN);
    expect((await allText()).includes(PAN)).toBe(false);
  });

  it('dualWriteTeamMessage writes the SAME masked string to chat row and log row', async () => {
    const { chat, log } = await dualWriteTeamMessage(
      { threadId: THREAD_ID, role: 'user', content: RAW, teamId: TEAM_ID, from: 'user', to: ['lead'] },
      db
    );
    expect(chat.content).not.toContain(PAN);
    expect(log?.content).toBe(chat.content);
    expect(await allText()).not.toContain(PAN);
  });

  it('appendMessage (log-only, no chat row) masks the routing row', async () => {
    const { message } = await appendMessage(
      { teamId: TEAM_ID, from: 'user', to: ['lead'], content: RAW },
      db
    );
    expect(message.content).not.toContain(PAN);
    expect(await db.teamMessages.count()).toBe(1);
    expect(await allText()).not.toContain(PAN);
  });

  it('insertReportMessage masks the report row', async () => {
    const row = await insertReportMessage(
      {
        id: 'report-1',
        threadId: THREAD_ID,
        content: RAW,
        createdAt: NOW,
        agentId: 'agent-1',
        agentName: 'Lan',
      },
      db
    );
    expect(row.content).not.toContain(PAN);
    expect(await allText()).not.toContain(PAN);
  });

  it('saveRuntimeTeamMessage masks both its chat row and its projection', async () => {
    await saveRuntimeTeamMessage(
      { threadId: THREAD_ID, role: 'assistant', content: RAW, teamId: TEAM_ID, from: 'agent', to: ['user'] },
      db
    );
    expect(await db.chatMessages.count()).toBe(1);
    expect(await db.teamMessages.count()).toBe(1);
    expect(await allText()).not.toContain(PAN);
  });

  it('supersedeTeamMessage does not double-mask an already-gated row', async () => {
    const row = await insertReportMessage(
      { id: 'report-2', threadId: THREAD_ID, content: RAW, createdAt: NOW, agentId: 'a', agentName: 'Lan' },
      db
    );
    const maskedOnce = row.content;
    // A double mask would turn `411111••••••1111` into something with extra bullets.
    const superseded = await supersedeTeamMessage('report-2', 'report-3', db);
    expect(superseded?.content).toBe(maskedOnce);
  });
});

describe('saveRuntimeTeamMessage gates all three row fields (Task 3.5)', () => {
  const FILE_WITH_PAN = {
    id: 'file-1',
    filename: 'a.txt',
    format: 'txt',
    sizeBytes: 10,
    content: `thẻ ${PAN}`,
  };

  it('masks generatedFiles[].content, not just content', async () => {
    const row = await saveRuntimeTeamMessage(
      {
        threadId: THREAD_ID,
        role: 'assistant',
        content: 'đính kèm đây',
        teamId: TEAM_ID,
        from: 'agent',
        to: ['user'],
        generatedFiles: [FILE_WITH_PAN],
      },
      db
    );
    expect(JSON.stringify(row)).not.toContain(PAN);
    expect((await allText()).includes(PAN)).toBe(false);
    // The file itself survives; only its text carrier changed.
    expect(row.generatedFiles?.[0]?.filename).toBe('a.txt');
  });

  it('masks grounding AND keeps it parseable (the D-B2 lesson)', async () => {
    const row = await saveRuntimeTeamMessage(
      {
        threadId: THREAD_ID,
        role: 'assistant',
        content: 'kết quả',
        teamId: TEAM_ID,
        from: 'agent',
        to: ['user'],
        grounding: validGrounding(),
      },
      db
    );
    expect(JSON.stringify(row)).not.toContain(PAN);
    expect(ChatMessageGroundingSchema.safeParse(row.grounding).success).toBe(true);
    expect((await allText()).includes(PAN)).toBe(false);
  });

  it('does not touch a clean row', async () => {
    const row = await saveRuntimeTeamMessage(
      {
        threadId: THREAD_ID,
        role: 'assistant',
        content: 'không có gì nhạy cảm',
        teamId: TEAM_ID,
        from: 'agent',
        to: ['user'],
        generatedFiles: [
          { id: 'f2', filename: 'b.md', format: 'md', sizeBytes: 3, content: 'nội dung sạch' },
        ],
      },
      db
    );
    expect(row.content).toBe('không có gì nhạy cảm');
    expect(row.generatedFiles?.[0]?.content).toBe('nội dung sạch');
  });
});

describe('maskChatText idempotence (pins the appendTeamMessageRow double-pass)', () => {
  const samples = [
    `thẻ ${PAN} và oracle://scott:tiger@db1:1521/XE`,
    'số thẻ 1 4111111111111111',
    'em a@b.co nhé',
    'CCCD 001203012345 x',
    'mã 14111111111111113 x',
    '4111111111110000',
    `kết thúc ${PAN}`,
    'v1 4111111111111111',
  ];
  const fieldTypes: ChatDlpFieldType[] = ['chat_body', 'chat_grounding', 'chat_file'];

  it('masking twice equals masking once for every sample and field type', () => {
    for (const type of fieldTypes) {
      for (const sample of samples) {
        const once = maskChatText(sample, type);
        expect(maskChatText(once, type)).toBe(once);
      }
    }
  });
});
