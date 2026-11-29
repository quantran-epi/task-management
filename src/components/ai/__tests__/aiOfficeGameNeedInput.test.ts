import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TaskPlannerDatabase } from '../../../db';
import { clearNeedInputQuestion, recordNeedInputQuestion, transitionAssignment } from '../../../db/repositories/aiTeamRunRepo';
import { BackupAiTeamAssignmentRecordSchema } from '../../../validation/backupSchemas';

const uuid = '11111111-1111-4111-8111-111111111111';
const questionId = '22222222-2222-4222-8222-222222222222';
const row = {
  id: uuid,
  batchId: '33333333-3333-4333-8333-333333333333',
  agentId: '44444444-4444-4444-8444-444444444444',
  agentName: 'Agent',
  model: 'local',
  task: 'do work',
  runStatus: 'running' as const,
  stopReason: 'none' as const,
  attemptNo: 1,
  incomplete: false,
  queuedAt: new Date().toISOString(),
};

describe('office flow v3 — NeedInput structured correlation', () => {
  let db: TaskPlannerDatabase;
  beforeEach(() => { db = new TaskPlannerDatabase(`TestDB_v3o_need_${Math.random()}`); });
  afterEach(async () => { await db.delete(); });

  it('recordNeedInputQuestion: running→needs-input, second call không ghi đè, queued fallback, done từ chối', async () => {
    await db.aiTeamAssignments.add(row);
    expect(await recordNeedInputQuestion(uuid, questionId, db)).toBe(true);
    const updated = await db.aiTeamAssignments.get(uuid);
    expect(updated?.needInputMessageId).toBe(questionId);
    expect(updated?.runStatus).toBe('running');

    const pendingId = '88888888-8888-4888-8888-888888888888';
    await db.aiTeamAssignments.add({ ...row, id: pendingId, runStatus: 'running', needInputMessageId: questionId });
    expect(await recordNeedInputQuestion(pendingId, '33333333-3333-4333-8333-333333333333', db)).toBe(false);
    expect((await db.aiTeamAssignments.get(pendingId))?.needInputMessageId).toBe(questionId);

    // Cùng attempt không thay câu hỏi đã có.
    const q2 = '77777777-7777-4777-8777-777777777777';
    expect(await recordNeedInputQuestion(uuid, q2, db)).toBe(false);
    expect((await db.aiTeamAssignments.get(uuid))?.needInputMessageId).toBe(questionId);

    const queuedId = '55555555-5555-4555-8555-555555555555';
    await db.aiTeamAssignments.add({ ...row, id: queuedId, runStatus: 'queued' });
    expect(await recordNeedInputQuestion(queuedId, questionId, db)).toBe(true);
    expect((await db.aiTeamAssignments.get(queuedId))?.runStatus).toBe('queued');

    const doneId = '66666666-6666-4666-8666-666666666666';
    await db.aiTeamAssignments.add({ ...row, id: doneId, runStatus: 'done' });
    expect(await recordNeedInputQuestion(doneId, questionId, db)).toBe(false);
    expect((await db.aiTeamAssignments.get(doneId))?.needInputMessageId).toBeUndefined();

    // Reply thành công clear field; clear lần 2 no-op; status vẫn running.
    await clearNeedInputQuestion(uuid, db);
    expect((await db.aiTeamAssignments.get(uuid))?.needInputMessageId).toBeUndefined();
    await clearNeedInputQuestion(uuid, db);
    expect((await db.aiTeamAssignments.get(uuid))?.runStatus).toBe('running');
    expect(await transitionAssignment(uuid, 'running', 'done', {}, db)).toBeTruthy();
  });

  it('backup v15 chấp nhận có/không needInputMessageId', () => {
    expect(BackupAiTeamAssignmentRecordSchema.safeParse(row).success).toBe(true);
    expect(BackupAiTeamAssignmentRecordSchema.safeParse({ ...row, needInputMessageId: questionId }).success).toBe(true);
  });

  it('writer ghi field khi agent gửi cho user; UI đọc field đó', () => {
    const coordinator = readFileSync('src/services/ai/office/teamRunCoordinator.ts', 'utf8');
    expect(coordinator).toContain("to.includes(USER_PARTICIPANT_ID)");
    expect(coordinator).toContain("await recordNeedInputQuestion(active.assignmentId, logRow.id, db);");
    expect(coordinator).not.toContain('questionId');
    const ui = readFileSync('src/components/ai/AIOfficeGame.tsx', 'utf8');
    expect(ui).toContain('row?.needInputMessageId');
    expect(ui).not.toContain('row?.reportMessageId');
    expect(ui).toContain('needInputMessageId');
    const schema = readFileSync('src/db/schema.ts', 'utf8');
    expect(schema).toContain('export const SCHEMA_V32');
  });
});
