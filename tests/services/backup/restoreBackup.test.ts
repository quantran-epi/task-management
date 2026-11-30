import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TaskPlannerDatabase } from '../../../src/db/index';
import { restoreBackupPayload, rollbackToSnapshot, downloadSnapshotFile } from '../../../src/services/backup/restoreBackup';
import type { BackupEnvelope, SnapshotData } from '../../../src/types/backup';
import type { ChatMessage, ChatTab, ChatThread } from '../../../src/types/models';
import * as exportBackupModule from '../../../src/services/backup/exportBackup';
import { APP_MARKER, CURRENT_SCHEMA_VERSION } from '../../../src/services/backup/exportBackup';
import { validateBackupPayload } from '../../../src/services/backup/validateBackup';

const CR_ID = '11111111-1111-4111-8111-111111111111';
const LOCAL_CR_ID = '00000000-0000-4000-8000-000000000000';

function crRecord(id: string, name: string): BackupEnvelope['tables']['changeRequests'] extends (infer T)[] | undefined ? T : never {
  return {
    id,
    name,
    code: 'CR-1',
    status: 'In Progress',
    type: 'NEW_FEATURE',
    targets: [],
    createdAt: '2026-09-27T12:00:00.000Z',
    updatedAt: '2026-09-27T12:00:00.000Z',
  } as never;
}

describe('restoreBackupPayload & rollbackToSnapshot', () => {
  let testDb: TaskPlannerDatabase;

  beforeEach(async () => {
    testDb = new TaskPlannerDatabase('TestRestoreDB_' + Math.random().toString(36).slice(2));
    await testDb.open();
  });

  afterEach(async () => {
    await testDb.delete();
  });

  const sampleBackup: BackupEnvelope = {
    app: APP_MARKER,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    exportedAt: '2026-09-27T12:00:00.000Z',
    tables: {
      changeRequests: [crRecord(CR_ID, 'Restored CR')],
      tasks: [],
      capacityRules: [
        {
          id: '44444444-4444-4444-8444-444444444444',
          dayOfWeek: 1,
          workMinutes: 480,
        },
      ],
      capacityOverrides: [],
      plannedAllocations: [],
    },
    counts: {
      changeRequests: 1,
      tasks: 0,
      capacityRules: 1,
      capacityOverrides: 0,
      plannedAllocations: 0,
    },
  };

  it('restores all tables, saves snapshot in settings, and logs to backupMetadata', async () => {
    // Populate some initial data
    await testDb.changeRequests.add(crRecord(LOCAL_CR_ID, 'Initial CR'));

    const result = await restoreBackupPayload(sampleBackup, testDb);
    expect(result.totalRestored).toBe(2);

    // Verify existing tables replaced
    const crs = await testDb.changeRequests.toArray();
    expect(crs).toHaveLength(1);
    expect(crs[0]?.name).toBe('Restored CR');

    // Verify snapshot saved in settings
    const snapshotSetting = await testDb.settings.get('last_pre_import_snapshot');
    expect(snapshotSetting).toBeDefined();
    const snapshot = snapshotSetting?.value as SnapshotData;
    expect(snapshot.tables.changeRequests).toHaveLength(1);
    expect(snapshot.tables.changeRequests?.[0]?.name).toBe('Initial CR');

    // Verify backupMetadata logged
    const logs = await testDb.backupMetadata.toArray();
    expect(logs).toHaveLength(1);
    expect(logs[0]?.recordCount).toBe(2);
  });

  it('rolls back to snapshot restoring previous state', async () => {
    // Initial data
    await testDb.changeRequests.add(crRecord(LOCAL_CR_ID, 'Pre-Restore CR'));

    // Run restore
    await restoreBackupPayload(sampleBackup, testDb);
    expect((await testDb.changeRequests.toArray())[0]?.name).toBe('Restored CR');

    // Run rollback
    const rollbackResult = await rollbackToSnapshot(testDb);
    expect(rollbackResult.success).toBe(true);

    // Check CR is back to Pre-Restore CR
    const crs = await testDb.changeRequests.toArray();
    expect(crs).toHaveLength(1);
    expect(crs[0]?.name).toBe('Pre-Restore CR');
  });

  it('rolls back the running timer through the pre-import snapshot', async () => {
    await testDb.tasks.add({
      id: '22222222-2222-4222-8222-222222222222',
      crId: CR_ID,
      name: 'Timed task',
      status: 'Open',
      priority: 'Medium',
      progress: 0,
      estimateMinutes: 60,
      workType: 'code',
      createdAt: '2026-09-26T10:00:00.000Z',
      updatedAt: '2026-09-26T10:00:00.000Z',
    } as never);
    await testDb.activeTimers.add({
      taskId: '22222222-2222-4222-8222-222222222222',
      startedAt: '2026-09-26T10:05:00.000Z',
      accumulatedMinutes: 0,
      segments: [],
    } as never);

    await restoreBackupPayload(sampleBackup, testDb);
    // The import replaces the timer table; only the snapshot can bring it back.
    expect(await testDb.activeTimers.count()).toBe(0);

    const snapshot = (await testDb.settings.get('last_pre_import_snapshot'))?.value as SnapshotData;
    expect(snapshot.tables.activeTimers).toHaveLength(1);

    await rollbackToSnapshot(testDb);
    expect(await testDb.activeTimers.count()).toBe(1);
  });

  it('restores successfully when local DB contains note attachments with Blob data (no transaction auto-commit)', async () => {
    // Add existing note and attachment with Blob data
    await testDb.notes.add({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      title: 'Local Existing Note',
      body: 'Local body',
      isPinned: false,
      createdAt: '2026-09-26T10:00:00.000Z',
      updatedAt: '2026-09-26T10:00:00.000Z',
    });
    await testDb.noteAttachments.add({
      id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      noteId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      fileName: 'test-blob.png',
      mimeType: 'image/png',
      sizeBytes: 12,
      data: new Blob(['fake-img-data'], { type: 'image/png' }),
      createdAt: '2026-09-26T10:00:00.000Z',
    });

    const result = await restoreBackupPayload(sampleBackup, testDb);
    expect(result.totalRestored).toBe(2);

    // Verify snapshot captured the attachment data
    const snapshotSetting = await testDb.settings.get('last_pre_import_snapshot');
    expect(snapshotSetting).toBeDefined();
    const snapshot = snapshotSetting?.value as SnapshotData;
    expect(snapshot.tables.noteAttachments).toHaveLength(1);
    expect(snapshot.tables.noteAttachments?.[0]?.fileName).toBe('test-blob.png');
    expect(snapshot.tables.noteAttachments?.[0]?.data).toContain('data:image/png;base64,');

    // Verify tables restored
    const crs = await testDb.changeRequests.toArray();
    expect(crs).toHaveLength(1);
    expect(crs[0]?.name).toBe('Restored CR');
  });

  it('keeps the local team log when the payload carries none (CR-03)', async () => {
    // `exportBackup` omits an empty log, so this is exactly what a valid export from a
    // machine with no transcript looks like.
    await testDb.teamMessages.add({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      teamId: LOCAL_CR_ID,
      seq: 1,
      from: 'user',
      to: ['lead'],
      content: 'local only',
      kind: 'chat',
      createdAt: '2026-09-27T12:00:00.000Z',
    });
    await testDb.teamReadCursors.add({
      id: `${LOCAL_CR_ID}:lead`,
      teamId: LOCAL_CR_ID,
      participantId: 'lead',
      lastSeq: 1,
      updatedAt: '2026-09-27T12:00:00.000Z',
    });

    await restoreBackupPayload(sampleBackup, testDb);

    expect(await testDb.teamMessages.count()).toBe(1);
    expect(await testDb.teamReadCursors.count()).toBe(1);
  });

  it('keeps the team log in the snapshot so a rollback restores it (CR-02)', async () => {
    await testDb.teamMessages.add({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      teamId: LOCAL_CR_ID,
      seq: 1,
      from: 'user',
      to: ['lead'],
      content: 'pre-import',
      kind: 'chat',
      createdAt: '2026-09-27T12:00:00.000Z',
    });
    await testDb.teamReadCursors.add({
      id: `${LOCAL_CR_ID}:lead`,
      teamId: LOCAL_CR_ID,
      participantId: 'lead',
      lastSeq: 1,
      updatedAt: '2026-09-27T12:00:00.000Z',
    });

    await restoreBackupPayload(sampleBackup, testDb);
    const snapshot = (await testDb.settings.get('last_pre_import_snapshot'))?.value as SnapshotData;
    expect(snapshot.tables.teamMessages).toHaveLength(1);
    expect(snapshot.tables.teamReadCursors).toHaveLength(1);

    await rollbackToSnapshot(testDb);
    expect(await testDb.teamMessages.count()).toBe(1);
    expect(await testDb.teamReadCursors.count()).toBe(1);
  });

  it('clears stale teamParticipants when the payload replaces the log (WR-15)', async () => {
    await testDb.teamParticipants.add({
      id: 'stale-participant',
      teamId: LOCAL_CR_ID,
      kind: 'agent',
      name: 'Gone',
      createdAt: '2026-09-27T12:00:00.000Z',
    });

    await restoreBackupPayload(
      {
        ...sampleBackup,
        tables: { ...sampleBackup.tables, teamMessages: [], teamReadCursors: [] },
      },
      testDb
    );

    expect(await testDb.teamParticipants.count()).toBe(0);
  });

  it('round-trips reply quotes, normalized seq/cursors and rebuilt participants', async () => {
    const teamId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const leadId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const agentId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
    const threadId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
    const logId = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
    const now = '2026-11-30T00:00:00.000Z';
    const base = {
      app: APP_MARKER,
      schemaVersion: CURRENT_SCHEMA_VERSION,
      exportedAt: now,
      counts: {},
    } as unknown as BackupEnvelope;
    const payload: BackupEnvelope = {
      ...base,
      tables: {
        ...sampleBackup.tables,
        chatThreads: [{ id: threadId, scopeType: 'team', entityId: teamId, scopeKey: `team:${teamId}`, title: 'Team', createdAt: now, updatedAt: now } as never],
        chatMessages: [
          { id: logId, threadId, role: 'user', content: 'quote me', createdAt: now } as never,
          { id: 'ffffffff-ffff-4fff-8fff-ffffffffffff', threadId, role: 'assistant', content: 'quoted reply', replyToId: logId, createdAt: now } as never,
        ],
        aiLeads: [{ id: leadId, name: 'Lead', role: 'Lead', capability: 'Lead', persona: 'Lead', model: 'm', createdAt: now, updatedAt: now }],
        aiEmployees: [{ id: agentId, name: 'Agent', role: 'Agent', capability: 'Agent', persona: 'Agent', model: 'm', createdAt: now, updatedAt: now }],
        aiTeams: [{ id: teamId, name: 'Team', leadId, budgetTokens: 100, createdAt: now, updatedAt: now }],
        aiTeamMembers: [
          { id: '11111111-2222-4222-8222-222222222222', teamId, agentId: leadId, role: 'lead', budgetTokens: 100, usedTokens: 0 },
          { id: '22222222-2222-4222-8222-222222222222', teamId, agentId, role: 'employee', budgetTokens: 100, usedTokens: 0 },
        ],
        aiSkills: [], aiTeamLinks: [], aiSkillVersions: [], aiTeamBatches: [], aiTeamAssignments: [],
        teamMessages: [
          { id: logId, teamId, seq: 7, from: 'user', to: [leadId], content: 'quote me', kind: 'chat', createdAt: now },
        ],
        teamReadCursors: [{ id: `${teamId}:${agentId}`, teamId, participantId: agentId, lastSeq: 99, updatedAt: now }],
      },
    };
    const validation = validateBackupPayload(payload);
    expect(validation.errors).toEqual([]);

    await restoreBackupPayload(payload, testDb);
    const rows = (await testDb.teamMessages.toArray()).sort((a, b) => a.seq - b.seq);
    expect(rows.map((row) => row.seq)).toEqual([1]);
    expect((await testDb.chatMessages.get('ffffffff-ffff-4fff-8fff-ffffffffffff'))?.replyToId).toBe(logId);
    const cursor = await testDb.teamReadCursors.get(`${teamId}:${agentId}`);
    expect(cursor?.lastSeq).toBe(1);
    const participants = await testDb.teamParticipants.where('teamId').equals(teamId).toArray();
    expect(participants.map((row) => row.kind).sort()).toEqual(['agent', 'lead']);
  });

  it('round-trips an exported envelope from a fresh DB through validateBackup', async () => {
    const exported = await exportBackupModule.exportBackupPayload(testDb);
    const validation = validateBackupPayload(exported);
    expect(validation.valid).toBe(true);
    expect(validation.errors).toHaveLength(0);
  });

  it('round-trips CR milestones through export then restore into a fresh DB', async () => {
    const now = '2026-09-27T12:00:00.000Z';
    const CR_ID = '11111111-1111-4111-8111-111111111111';
    const milestone = {
      id: '88888888-8888-4888-8888-888888888888',
      crId: CR_ID,
      name: 'Mốc triển khai',
      targetDate: '2026-10-01',
      createdAt: now,
      updatedAt: now,
    };
    await testDb.changeRequests.add(crRecord(CR_ID, 'Milestone CR'));
    await testDb.crMilestones.add(milestone);
    await testDb.tasks.add({
      id: '99999999-9999-4999-8999-999999999999',
      crId: CR_ID,
      name: 'Task in milestone',
      status: 'Open',
      priority: 'Medium',
      progress: 0,
      estimateMinutes: 60,
      milestoneId: milestone.id,
      createdAt: now,
      updatedAt: now,
    } as never);

    const exported = await exportBackupModule.exportBackupPayload(testDb);
    expect(exported.tables.crMilestones).toEqual([milestone]);
    expect(exported.counts.crMilestones).toBe(1);
    expect(validateBackupPayload(exported).valid).toBe(true);

    const targetDb = new TaskPlannerDatabase('TestRestoreMilestones_' + Math.random().toString(36).slice(2));
    try {
      await targetDb.open();
      await targetDb.crMilestones.add({ ...milestone, id: '77777777-7777-4777-8777-777777777777' });
      await restoreBackupPayload(exported, targetDb);
      expect(await targetDb.crMilestones.toArray()).toEqual([milestone]);
      expect((await targetDb.tasks.toArray())[0]?.milestoneId).toBe(milestone.id);
      const snapshot = (await targetDb.settings.get('last_pre_import_snapshot'))?.value as SnapshotData;
      expect(snapshot.tables.crMilestones).toHaveLength(1);
    } finally {
      await targetDb.delete();
    }
  });

  it('clears local milestones when restoring a v14 payload without crMilestones', async () => {
    await testDb.crMilestones.add({
      id: '88888888-8888-4888-8888-888888888888',
      crId: LOCAL_CR_ID,
      name: 'Local milestone',
      createdAt: '2026-09-27T12:00:00.000Z',
      updatedAt: '2026-09-27T12:00:00.000Z',
    });
    await restoreBackupPayload({ ...sampleBackup, schemaVersion: 14 }, testDb);
    expect(await testDb.crMilestones.count()).toBe(0);
  });

  it('restores chat tabs unchanged and rolls snapshot state back byte-for-byte', async () => {
    const localThread: ChatThread = {
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      scopeKey: 'global:chat:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      scopeType: 'global',
      title: 'Local chat',
      createdAt: '2026-09-26T10:00:00.000Z',
      updatedAt: '2026-09-26T10:00:00.000Z',
    };
    const localTab: ChatTab = {
      id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      threadId: localThread.id,
      scopeKey: 'global',
      type: 'chat',
      title: 'Local chat',
      order: 0,
      active: true,
      config: { analysisMode: true, mcpEnabled: false },
      createdAt: localThread.createdAt,
      updatedAt: localThread.updatedAt,
    };
    const localMessage: ChatMessage = {
      id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      threadId: localThread.id,
      role: 'user',
      content: 'Local history body',
      createdAt: localThread.createdAt,
    };
    await testDb.chatThreads.add(localThread);
    await testDb.chatTabs.add(localTab);
    await testDb.chatMessages.add(localMessage);

    const importedThread: ChatThread = {
      id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
      scopeKey: 'global:chat:dddddddd-dddd-4ddd-8ddd-dddddddddddd',
      scopeType: 'global',
      title: 'Imported chat',
      createdAt: '2026-09-27T12:00:00.000Z',
      updatedAt: '2026-09-27T12:00:00.000Z',
    };
    const importedTab: ChatTab = {
      id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
      threadId: importedThread.id,
      scopeKey: 'global',
      type: 'chat',
      title: 'Imported chat',
      order: 3,
      active: true,
      status: 'complete',
      config: { model: 'model-restored', analysisMode: false, knowledgeEnabled: true },
      checkpoint: {
        requestId: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
        step: 'SOLUTION',
        startedAt: '2026-09-27T12:00:00.000Z',
        status: 'interrupted',
      },
      createdAt: importedThread.createdAt,
      updatedAt: importedThread.updatedAt,
    };
    const backup: BackupEnvelope = {
      ...sampleBackup,
      tables: {
        ...sampleBackup.tables,
        chatThreads: [importedThread],
        chatMessages: [],
        chatTabs: [importedTab],
      },
      counts: { ...sampleBackup.counts, chatThreads: 1, chatMessages: 0, chatTabs: 1 },
    };

    await restoreBackupPayload(backup, testDb);
    expect(await testDb.chatTabs.toArray()).toEqual([importedTab]);

    const storedSnapshot = (await testDb.settings.get('last_pre_import_snapshot'))?.value as SnapshotData;
    expect(storedSnapshot.tables.chatTabs).toEqual([localTab]);
    expect(storedSnapshot.counts.chatTabs).toBe(1);

    await rollbackToSnapshot(testDb);
    expect(await testDb.chatThreads.toArray()).toEqual([localThread]);
    expect(await testDb.chatTabs.toArray()).toEqual([localTab]);
    expect(await testDb.chatMessages.toArray()).toEqual([localMessage]);
  });

  it('drops legacy :sdlc threads and their messages when chatTabs is absent (v11 legacy backup)', async () => {
    const SDLC_THREAD_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
    const CHAT_THREAD_ID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
    const legacyThreads: ChatThread[] = [
      {
        id: SDLC_THREAD_ID,
        scopeKey: `cr:${CR_ID}:sdlc`,
        scopeType: 'cr',
        entityId: CR_ID,
        title: 'SDLC Workflow',
        createdAt: '2026-09-27T12:00:00.000Z',
        updatedAt: '2026-09-27T12:00:00.000Z',
      },
      {
        id: CHAT_THREAD_ID,
        scopeKey: `cr:${CR_ID}:chat:${CHAT_THREAD_ID}`,
        scopeType: 'cr',
        entityId: CR_ID,
        title: 'Ordinary chat',
        createdAt: '2026-09-27T12:00:00.000Z',
        updatedAt: '2026-09-27T12:00:00.000Z',
      },
    ];
    const legacyMessages: ChatMessage[] = [
      {
        id: '11111111-1111-4111-8111-111111111112',
        threadId: SDLC_THREAD_ID,
        role: 'user',
        content: 'Legacy SDLC turn',
        createdAt: '2026-09-27T12:00:00.000Z',
      },
      {
        id: '11111111-1111-4111-8111-111111111113',
        threadId: CHAT_THREAD_ID,
        role: 'user',
        content: 'Ordinary turn',
        createdAt: '2026-09-27T12:00:00.000Z',
      },
    ];
    // v11 legacy envelope predating chatTabs: accepted without tabs, backfilled from threads.
    const legacyBackup: BackupEnvelope = {
      ...sampleBackup,
      tables: {
        ...sampleBackup.tables,
        chatThreads: legacyThreads,
        chatMessages: legacyMessages,
      },
      counts: { ...sampleBackup.counts, chatThreads: 2, chatMessages: 2 },
    };
    expect(legacyBackup.tables.chatTabs).toBeUndefined();
    expect(validateBackupPayload(legacyBackup).valid).toBe(true);

    await restoreBackupPayload(legacyBackup, testDb);

    const restoredThreads = await testDb.chatThreads.toArray();
    const restoredMessages = await testDb.chatMessages.toArray();
    const threadIds = new Set(restoredThreads.map((thread) => thread.id));

    expect(threadIds.has(SDLC_THREAD_ID)).toBe(false);
    expect(threadIds.has(CHAT_THREAD_ID)).toBe(true);
    expect(restoredMessages.map((message) => message.id)).toEqual(['11111111-1111-4111-8111-111111111113']);
    expect(restoredMessages.every((message) => threadIds.has(message.threadId))).toBe(true);

    const exported = await exportBackupModule.exportBackupPayload(testDb);
    const validation = validateBackupPayload(exported);
    expect(validation.valid).toBe(true);
    expect(validation.errors).toHaveLength(0);
  });

  it('keeps chat tabs and snapshot unchanged when a replacement write fails', async () => {
    const localThread: ChatThread = {
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      scopeKey: 'global:chat:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      scopeType: 'global',
      title: 'Safe local chat',
      createdAt: '2026-09-26T10:00:00.000Z',
      updatedAt: '2026-09-26T10:00:00.000Z',
    };
    const localTab: ChatTab = {
      id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      threadId: localThread.id,
      scopeKey: 'global',
      type: 'chat',
      title: 'Safe local chat',
      order: 0,
      active: true,
      createdAt: localThread.createdAt,
      updatedAt: localThread.updatedAt,
    };
    const previousSnapshot = { marker: 'keep-existing-snapshot' };
    await testDb.chatThreads.add(localThread);
    await testDb.chatTabs.add(localTab);
    await testDb.settings.put({ key: 'last_pre_import_snapshot', value: previousSnapshot });

    const duplicateId = '11111111-1111-4111-8111-111111111111';
    const failingBackup: BackupEnvelope = {
      ...sampleBackup,
      tables: {
        ...sampleBackup.tables,
        changeRequests: [crRecord(CR_ID, 'Restored CR'), crRecord(duplicateId, 'Duplicate CR')],
      },
      counts: { ...sampleBackup.counts, changeRequests: 2 },
    };

    await expect(restoreBackupPayload(failingBackup, testDb)).rejects.toThrow();
    expect(await testDb.chatThreads.toArray()).toEqual([localThread]);
    expect(await testDb.chatTabs.toArray()).toEqual([localTab]);
    expect((await testDb.settings.get('last_pre_import_snapshot'))?.value).toEqual(previousSnapshot);
  });

  it('performs zero writes when a legacy payload is rejected', async () => {
    await testDb.changeRequests.add(crRecord(LOCAL_CR_ID, 'Survivor CR'));
    const legacyPayload = {
      ...sampleBackup,
      tables: { ...sampleBackup.tables, projects: [] },
    } as unknown as BackupEnvelope;

    await expect(restoreBackupPayload(legacyPayload, testDb)).rejects.toThrow(
      'Backup phiên bản cũ không còn được hỗ trợ'
    );

    const crs = await testDb.changeRequests.toArray();
    expect(crs).toHaveLength(1);
    expect(crs[0]?.name).toBe('Survivor CR');
    expect(await testDb.settings.get('last_pre_import_snapshot')).toBeUndefined();
    expect(await testDb.backupMetadata.count()).toBe(0);
  });

  it('restores telegramSettings and telegramWhitelist, preserving local logs', async () => {
    // Add local existing session log that must not be cleared by restore
    await testDb.telegramSessionLogs.add({
      id: 'local-log-999',
      chatId: 'local_user',
      userMessage: 'Keep local log',
      aiResponse: 'Local log answer',
      dataScopeUsed: 'full',
      createdAt: '2026-10-20T00:00:00.000Z',
    });

    const telegramBackup: BackupEnvelope = {
      app: APP_MARKER,
      schemaVersion: CURRENT_SCHEMA_VERSION,
      exportedAt: '2026-10-20T12:00:00.000Z',
      tables: {
        tasks: [],
        capacityRules: [],
        capacityOverrides: [],
        plannedAllocations: [],
        telegramSettings: [
          {
            id: 'default',
            botToken: '',
            isEnabled: true,
            autoStartOnLaunch: false,
            defaultScope: 'pure_llm',
            maxHistoryTurns: 8,
          },
        ],
        telegramWhitelist: [
          {
            chatId: 'restored_user_1',
            name: 'Restored User',
            status: 'active',
            dataScope: 'pure_llm',
            dailyLimit: 25,
            usedToday: 2,
            lastActiveDate: '2026-10-20',
            createdAt: '2026-10-20T10:00:00.000Z',
            updatedAt: '2026-10-20T10:00:00.000Z',
          },
        ],
      },
      counts: {
        tasks: 0,
        capacityRules: 0,
        capacityOverrides: 0,
        plannedAllocations: 0,
        telegramSettings: 1,
        telegramWhitelist: 1,
      },
    };

    const res = await restoreBackupPayload(telegramBackup, testDb);
    expect(res.totalRestored).toBe(2);

    const restoredSettings = await testDb.telegramSettings.get('default');
    expect(restoredSettings?.defaultScope).toBe('pure_llm');
    expect(restoredSettings?.maxHistoryTurns).toBe(8);

    const restoredUser = await testDb.telegramWhitelist.get('restored_user_1');
    expect(restoredUser?.name).toBe('Restored User');
    expect(restoredUser?.status).toBe('active');

    // Local telegramSessionLogs must remain intact
    const logs = await testDb.telegramSessionLogs.toArray();
    expect(logs).toHaveLength(1);
    expect(logs[0]?.id).toBe('local-log-999');
  });
});

describe('downloadSnapshotFile', () => {
  it('wraps snapshot in valid BackupEnvelope and triggers download with matching filename and payload', () => {
    const triggerDownloadSpy = vi.spyOn(exportBackupModule, 'triggerDownload').mockImplementation(() => {});

    const mockSnapshot: SnapshotData = {
      timestamp: '2026-09-27T14:30:00.000Z',
      tables: {
        changeRequests: [
          {
            id: '22222222-2222-4222-8222-222222222222',
            name: 'Snapshot CR',
            code: 'CR-SNAP',
            status: 'Open',
            type: 'ENHANCEMENT',
            targets: [],
            createdAt: '2026-09-27T10:00:00.000Z',
            updatedAt: '2026-09-27T10:00:00.000Z',
          },
        ],
        tasks: [
          {
            id: '44444444-4444-4444-8444-444444444444',
            crId: '22222222-2222-4222-8222-222222222222',
            name: 'Snapshot Task',
            status: 'Open',
            priority: 'Medium',
            progress: 0,
            estimateMinutes: 60,
            createdAt: '2026-09-27T10:00:00.000Z',
            updatedAt: '2026-09-27T10:00:00.000Z',
          },
        ],
        capacityRules: [
          {
            id: '55555555-5555-4555-8555-555555555555',
            dayOfWeek: 1,
            workMinutes: 480,
          },
        ],
        capacityOverrides: [],
        plannedAllocations: [],
      },
      counts: {
        changeRequests: 1,
        tasks: 1,
        capacityRules: 1,
        capacityOverrides: 0,
        plannedAllocations: 0,
      },
    };

    downloadSnapshotFile(mockSnapshot);

    expect(triggerDownloadSpy).toHaveBeenCalledTimes(1);
    const [content, fileName] = triggerDownloadSpy.mock.calls[0] as [string, string];

    expect(fileName).toMatch(/^task-planner-snapshot-.*\.json$/);
    expect(fileName).toContain('2026-09-27T14-30-00-000Z');

    const parsed = JSON.parse(content);
    expect(parsed.app).toBe(APP_MARKER);
    expect(parsed.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(parsed.exportedAt).toBe(mockSnapshot.timestamp);
    expect(parsed.tables).toEqual(mockSnapshot.tables);
    expect(parsed.counts).toEqual(mockSnapshot.counts);

    const validationResult = validateBackupPayload(parsed);
    expect(validationResult.valid).toBe(true);
    expect(validationResult.errors).toHaveLength(0);

    triggerDownloadSpy.mockRestore();
  });
});
