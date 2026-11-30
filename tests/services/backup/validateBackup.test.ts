// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { validateBackupPayload } from '../../../src/services/backup/validateBackup';
import { APP_MARKER, CURRENT_SCHEMA_VERSION } from '../../../src/services/backup/exportBackup';

const LEGACY_MESSAGE = 'Backup phiên bản cũ không còn được hỗ trợ';

describe('validateBackupPayload', () => {
  const validPayload = {
    app: APP_MARKER,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    exportedAt: '2026-09-27T10:00:00.000Z',
    tables: {
      systems: [
        {
          id: '11111111-1111-4111-8111-111111111111',
          name: 'Core System',
          code: 'CORE_SYS',
          parentId: null,
          type: 'SERVICE',
          createdAt: '2026-09-27T10:00:00.000Z',
          updatedAt: '2026-09-27T10:00:00.000Z',
        },
      ],
      changeRequests: [
        {
          id: '22222222-2222-4222-8222-222222222222',
          name: 'CR Alpha',
          code: 'CR-ALPHA',
          status: 'Open',
          type: 'NEW_FEATURE',
          targets: [{ systemId: '11111111-1111-4111-8111-111111111111' }],
          createdAt: '2026-09-27T10:00:00.000Z',
          updatedAt: '2026-09-27T10:00:00.000Z',
        },
      ],
      tasks: [
        {
          id: '33333333-3333-4333-8333-333333333333',
          crId: '22222222-2222-4222-8222-222222222222',
          name: 'Task 1',
          status: 'Open',
          progress: 0,
          priority: 'Medium',
          estimateMinutes: 60,
          createdAt: '2026-09-27T10:00:00.000Z',
          updatedAt: '2026-09-27T10:00:00.000Z',
        },
      ],
      capacityRules: [
        {
          id: '44444444-4444-4444-8444-444444444444',
          dayOfWeek: 1,
          workMinutes: 480,
        },
      ],
      capacityOverrides: [
        {
          id: '55555555-5555-4555-8555-555555555555',
          date: '2026-09-28',
          workMinutes: 0,
          note: 'Holiday',
        },
      ],
      plannedAllocations: [
        {
          id: '66666666-6666-4666-8666-666666666666',
          taskId: '33333333-3333-4333-8333-333333333333',
          date: '2026-09-28',
          allocatedMinutes: 60,
        },
      ],
    },
    counts: {
      systems: 1,
      changeRequests: 1,
      tasks: 1,
      capacityRules: 1,
      capacityOverrides: 1,
      plannedAllocations: 1,
    },
  };

  it('validates a correct current-version backup envelope successfully', () => {
    const result = validateBackupPayload(validPayload);
    expect(result.valid).toBe(true);
    expect(result.errors).toHaveLength(0);
    expect(result.envelope).toBeDefined();
    expect(result.envelope?.app).toBe(APP_MARKER);
    expect(result.envelope?.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
  });

  describe('System git links — trust boundary backup', () => {
    const withSystemLinks = (gitSourceUrl: string, gitOpsUrl?: string) => ({
      ...validPayload,
      tables: {
        ...validPayload.tables,
        systems: [
          {
            ...validPayload.tables.systems[0],
            gitSourceUrl,
            ...(gitOpsUrl !== undefined ? { gitOpsUrl } : {}),
          },
        ],
      },
    });

    it('accepts both valid git links on a system row', () => {
      const result = validateBackupPayload(
        withSystemLinks(
          'https://github.com/acme/svc.git',
          'git@github.com:acme/gitops.git'
        )
      );
      expect(result.valid).toBe(true);
      expect(result.errors).toEqual([]);
    });

    it.each([
      'javascript:alert(1)',
      'data:text/html,<script>',
      'file:///srv/repo',
      '   ',
      'a'.repeat(501),
    ])('accepts any string on a system row: %j', (value) => {
      const result = validateBackupPayload(withSystemLinks(value));
      expect(result.valid).toBe(true);
      expect(result.errors).toEqual([]);
      expect(result.envelope?.tables.systems?.[0]?.gitSourceUrl).toBe(value);
    });

    it('still accepts a legacy system row with no git link fields', () => {
      const result = validateBackupPayload(validPayload);
      expect(result.valid).toBe(true);
      expect(result.envelope?.tables.systems?.[0]?.gitSourceUrl).toBeUndefined();
    });
  });

  it('rejects non-object or null payloads', () => {
    expect(validateBackupPayload(null).valid).toBe(false);
    expect(validateBackupPayload('string').valid).toBe(false);
    expect(validateBackupPayload([]).valid).toBe(false);
  });

  it('rejects payloads with wrong app marker', () => {
    const result = validateBackupPayload({ ...validPayload, app: 'wrong-app' });
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.field === 'app')).toBe(true);
  });

  // QRN-05: v13 → v14 normalizes legacy link fields. The case guards that normalizer, not the
  // envelope number: pinning the current version here adds no coverage — a bump makes it red,
  // and three consecutive bumps (V31/V32/V33) proved nobody acts on that red.
  it('normalizes v13 link fields so an old payload still validates', () => {
    const v13 = { ...validPayload, schemaVersion: 13 };
    expect(validateBackupPayload(v13).valid).toBe(true);
  });

  describe('Phase 52 D-07 — crMilestones in backup v15', () => {
    const CR_ID = '22222222-2222-4222-8222-222222222222';
    const OTHER_CR_ID = '77777777-7777-4777-8777-777777777777';
    const MILESTONE_ID = '88888888-8888-4888-8888-888888888888';
    const NOW = '2026-09-27T10:00:00.000Z';
    const milestone = {
      id: MILESTONE_ID,
      crId: CR_ID,
      name: 'Triển khai',
      targetDate: '2026-10-01',
      createdAt: NOW,
      updatedAt: NOW,
    };

    const withMilestone = (tables: Record<string, unknown>) => ({
      ...validPayload,
      tables: {
        ...validPayload.tables,
        changeRequests: [
          ...validPayload.tables.changeRequests,
          { ...validPayload.tables.changeRequests[0], id: OTHER_CR_ID, code: 'CR-BETA', name: 'CR Beta' },
        ],
        tasks: [
          {
            ...validPayload.tables.tasks[0],
            milestoneId: MILESTONE_ID,
          },
        ],
        ...tables,
      },
    });

    it('accepts a v15 milestone linked to its own CR task', () => {
      const result = validateBackupPayload(withMilestone({ crMilestones: [milestone] }));
      expect(result.valid).toBe(true);
      expect(result.errors).toEqual([]);
      expect(result.envelope?.tables.crMilestones).toEqual([milestone]);
      expect(result.envelope?.counts.crMilestones).toBe(1);
    });

    it('normalizes a v14 payload without crMilestones instead of rejecting it', () => {
      const result = validateBackupPayload({ ...validPayload, schemaVersion: 14 });
      expect(result.valid).toBe(true);
      expect(result.errors).toEqual([]);
      // The property: a v14 payload is normalized to whatever the current envelope is.
      expect(result.envelope?.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
      expect(result.envelope?.tables.crMilestones).toEqual([]);
      expect(result.envelope?.counts.crMilestones).toBe(0);
    });

    it('rejects a task whose milestoneId belongs to another CR', () => {
      const badTask = {
        ...validPayload.tables.tasks[0],
        id: '99999999-9999-4999-8999-999999999999',
        crId: OTHER_CR_ID,
        milestoneId: MILESTONE_ID,
      };
      const result = validateBackupPayload({
        ...validPayload,
        tables: { ...validPayload.tables, tasks: [badTask], crMilestones: [milestone] },
      });
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.table === 'tasks' && e.field === 'milestoneId')).toBe(true);
    });

    it('rejects a note whose crMilestone entityId is dangling', () => {
      const result = validateBackupPayload({
        ...validPayload,
        tables: {
          ...validPayload.tables,
          crMilestones: [],
          notes: [
            {
              id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
              entityType: 'crMilestone',
              entityId: MILESTONE_ID,
              body: 'note',
              isPinned: false,
              createdAt: NOW,
              updatedAt: NOW,
            },
          ],
        },
      });
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.table === 'notes' && e.field === 'entityId')).toBe(true);
    });
  });

  it('rejects payloads with future/newer schemaVersion and codes the reason', () => {
    const result = validateBackupPayload({ ...validPayload, schemaVersion: 999 });
    expect(result.valid).toBe(false);
    // The import modal branches on this code, never on the Vietnamese copy.
    const versionError = result.errors.find((e) => e.field === 'schemaVersion');
    expect(versionError?.code).toBe('SCHEMA_TOO_NEW');
  });

  it('codes a legacy envelope as SCHEMA_TOO_OLD, distinct from a newer-app file', () => {
    const result = validateBackupPayload({ ...validPayload, schemaVersion: 12 });
    const versionError = result.errors.find((e) => e.field === 'schemaVersion');
    expect(versionError?.code).toBe('SCHEMA_TOO_OLD');
  });

  it('leaves a valid current-version payload without any envelope version code', () => {
    const result = validateBackupPayload(validPayload);
    expect(result.valid).toBe(true);
    expect(result.errors.some((e) => e.code === 'SCHEMA_TOO_NEW' || e.code === 'SCHEMA_TOO_OLD')).toBe(false);
  });

  it('names the file version for a v12 envelope and never claims legacy tables', () => {
    const result = validateBackupPayload({ ...validPayload, schemaVersion: 12 });
    expect(result.valid).toBe(false);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]?.field).toBe('schemaVersion');
    // A v12 file is CR-centric: it has no projects/milestones, so the pre-31.2 wording would
    // describe a file the user does not have.
    expect(result.errors[0]?.message).toContain('v12');
    expect(result.errors[0]?.message).toContain('thấp hơn v13');
    expect(result.errors[0]?.message).not.toContain('projects');
  });

  describe('IN-08 — no unreachable phase value', () => {
    it('refuses phaseAtEnd "error", which no writer ever produces', async () => {
      const { BackupAiTeamBatchRecordSchema } = await import(
        '../../../src/validation/backupSchemas'
      );
      const row = {
        id: 'aeaeaeae-aeae-4aea-8aea-aeaeaeaeaeae',
        teamId: '11111111-1111-4111-8111-111111111111',
        threadId: '22222222-2222-4222-8222-222222222222',
        batchIndex: 1,
        userRequest: 'x',
        leadId: '33333333-3333-4333-8333-333333333333',
        planSnapshot: { original: [] },
        planDecision: 'auto' as const,
        startedAt: '2026-09-27T10:00:00.000Z',
        abortedBy: 'none' as const,
      };

      expect(BackupAiTeamBatchRecordSchema.safeParse(row).success).toBe(true);
      expect(
        BackupAiTeamBatchRecordSchema.safeParse({ ...row, phaseAtEnd: 'ready' }).success
      ).toBe(true);
      // IN-08: the phase union dropped `error`; the schema must agree or a hand-crafted
      // payload could restore a state the app can never enter.
      expect(
        BackupAiTeamBatchRecordSchema.safeParse({ ...row, phaseAtEnd: 'error' }).success
      ).toBe(false);
    });
  });

  describe('D-49 legacy rejection', () => {
    it('rejects a payload carrying a projects table before any table validation', () => {
      const result = validateBackupPayload({
        ...validPayload,
        tables: { ...validPayload.tables, projects: [] },
      });
      expect(result.valid).toBe(false);
      expect(result.errors).toHaveLength(1);
      expect(result.errors[0]?.table).toBe('envelope');
      expect(result.errors[0]?.message).toContain(LEGACY_MESSAGE);
      expect(result.envelope).toBeUndefined();
    });

    it('rejects a payload carrying a milestones table', () => {
      const result = validateBackupPayload({
        ...validPayload,
        tables: { ...validPayload.tables, milestones: [] },
      });
      expect(result.valid).toBe(false);
      expect(result.errors[0]?.message).toContain(LEGACY_MESSAGE);
    });

    it('names the file version for a v10 envelope, without the legacy tables claim', () => {
      const result = validateBackupPayload({ ...validPayload, schemaVersion: 10 });
      expect(result.valid).toBe(false);
      const message = result.errors.find((e) => e.field === 'schemaVersion')?.message ?? '';
      expect(message).toContain('v10');
      expect(message).toContain('thấp hơn v13');
      expect(message).not.toContain('projects');
    });
  });

  it('rejects a chat tab whose type is sdlc', () => {
    const CR_ID = '22222222-2222-4222-8222-222222222222';
    const THREAD_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const TAB_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
    const result = validateBackupPayload({
      ...validPayload,
      tables: {
        ...validPayload.tables,
        chatThreads: [{
          id: THREAD_ID,
          scopeKey: `cr:${CR_ID}`,
          scopeType: 'cr',
          entityId: CR_ID,
          createdAt: '2026-09-27T10:00:00.000Z',
          updatedAt: '2026-09-27T10:00:00.000Z',
        }],
        chatTabs: [{
          id: TAB_ID,
          threadId: THREAD_ID,
          scopeKey: `cr:${CR_ID}`,
          type: 'sdlc',
          title: 'SDLC Workflow',
          order: 0,
          createdAt: '2026-09-27T10:00:00.000Z',
          updatedAt: '2026-09-27T10:00:00.000Z',
        }],
      },
    });
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.table === 'chatTabs')).toBe(true);
  });

  it('accepts a chat tab whose type is chat', () => {
    const CR_ID = '22222222-2222-4222-8222-222222222222';
    const THREAD_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const TAB_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
    const result = validateBackupPayload({
      ...validPayload,
      tables: {
        ...validPayload.tables,
        chatThreads: [{
          id: THREAD_ID,
          scopeKey: `cr:${CR_ID}`,
          scopeType: 'cr',
          entityId: CR_ID,
          createdAt: '2026-09-27T10:00:00.000Z',
          updatedAt: '2026-09-27T10:00:00.000Z',
        }],
        chatTabs: [{
          id: TAB_ID,
          threadId: THREAD_ID,
          scopeKey: `cr:${CR_ID}`,
          type: 'chat',
          title: 'Chat',
          order: 0,
          createdAt: '2026-09-27T10:00:00.000Z',
          updatedAt: '2026-09-27T10:00:00.000Z',
        }],
      },
    });
    expect(result.valid).toBe(true);
  });

  it('rejects records with invalid fields (e.g. invalid UUID, bad status)', () => {
    const invalid = {
      ...validPayload,
      tables: {
        ...validPayload.tables,
        changeRequests: [
          {
            ...validPayload.tables.changeRequests[0],
            id: 'not-a-uuid',
            status: 'UnknownStatus',
          },
        ],
      },
    };
    const result = validateBackupPayload(invalid);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.table === 'changeRequests' && e.field === 'id')).toBe(true);
    expect(result.errors.some((e) => e.table === 'changeRequests' && e.field === 'status')).toBe(true);
  });

  it('rejects a task record with no crId', () => {
    const { crId: _crId, ...withoutCrId } = validPayload.tables.tasks[0]!;
    const result = validateBackupPayload({
      ...validPayload,
      tables: { ...validPayload.tables, tasks: [withoutCrId] },
    });
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.table === 'tasks' && e.field === 'crId')).toBe(true);
  });

  it('rejects orphaned plannedAllocation referring to non-existent task', () => {
    const invalid = {
      ...validPayload,
      tables: {
        ...validPayload.tables,
        plannedAllocations: [
          {
            ...validPayload.tables.plannedAllocations[0],
            taskId: '99999999-9999-4999-8999-999999999999',
          },
        ],
      },
    };
    const result = validateBackupPayload(invalid);
    expect(result.valid).toBe(false);
    expect(
      result.errors.some((e) => e.table === 'plannedAllocations' && e.field === 'taskId')
    ).toBe(true);
  });

  it('rejects a note pointing at a CR that is not in the payload', () => {
    const result = validateBackupPayload({
      ...validPayload,
      tables: {
        ...validPayload.tables,
        notes: [
          {
            id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
            entityType: 'cr',
            entityId: '99999999-9999-4999-8999-999999999999',
            body: 'body',
            isPinned: false,
            createdAt: '2026-09-27T10:00:00.000Z',
            updatedAt: '2026-09-27T10:00:00.000Z',
          },
        ],
      },
    });
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.table === 'notes' && e.field === 'entityId')).toBe(true);
  });

  it('validates document-scoped chat thread and rejects broken or missing document reference', () => {    const NOTE_UUID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const THREAD_UUID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

    const validDocChat = {
      ...validPayload,
      tables: {
        ...validPayload.tables,
        notes: [
          {
            id: NOTE_UUID,
            title: 'Doc Note',
            body: '# Hello',
            isPinned: false,
            createdAt: '2026-09-27T10:00:00.000Z',
            updatedAt: '2026-09-27T10:00:00.000Z',
          },
        ],
        chatThreads: [
          {
            id: THREAD_UUID,
            scopeKey: `document:${NOTE_UUID}`,
            scopeType: 'document',
            entityId: NOTE_UUID,
            createdAt: '2026-09-27T10:00:00.000Z',
            updatedAt: '2026-09-27T10:00:00.000Z',
          },
        ],
      },
    };
    const validRes = validateBackupPayload(validDocChat);
    expect(validRes.valid).toBe(true);

    const missingEntityId = {
      ...validPayload,
      tables: {
        ...validPayload.tables,
        notes: [
          {
            id: NOTE_UUID,
            title: 'Doc Note',
            body: '# Hello',
            isPinned: false,
            createdAt: '2026-09-27T10:00:00.000Z',
            updatedAt: '2026-09-27T10:00:00.000Z',
          },
        ],
        chatThreads: [
          {
            id: THREAD_UUID,
            scopeKey: `document:${NOTE_UUID}`,
            scopeType: 'document',
            createdAt: '2026-09-27T10:00:00.000Z',
            updatedAt: '2026-09-27T10:00:00.000Z',
          },
        ],
      },
    };
    const missingEntityRes = validateBackupPayload(missingEntityId);
    expect(missingEntityRes.valid).toBe(false);
    expect(
      missingEntityRes.errors.some((e) => e.table === 'chatThreads' && e.field === 'entityId')
    ).toBe(true);

    const absentDocRef = {
      ...validPayload,
      tables: {
        ...validPayload.tables,
        notes: [
          {
            id: NOTE_UUID,
            title: 'Doc Note',
            body: '# Hello',
            isPinned: false,
            createdAt: '2026-09-27T10:00:00.000Z',
            updatedAt: '2026-09-27T10:00:00.000Z',
          },
        ],
        chatThreads: [
          {
            id: THREAD_UUID,
            scopeKey: 'document:cccccccc-cccc-4ccc-8ccc-cccccccccccc',
            scopeType: 'document',
            entityId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
            createdAt: '2026-09-27T10:00:00.000Z',
            updatedAt: '2026-09-27T10:00:00.000Z',
          },
        ],
      },
    };
    const absentDocRes = validateBackupPayload(absentDocRef);
    expect(absentDocRes.valid).toBe(false);
    expect(
      absentDocRes.errors.some((e) => e.table === 'chatThreads' && e.field === 'entityId')
    ).toBe(true);
  });

  describe('Phase 36 AI Office live references (D-05, D-09, D-14, D-25, T-36-07)', () => {
    const LEAD_ID = '11111111-1111-4111-8111-aaaaaaaaaaaa';
    const OTHER_LEAD_ID = '11111111-1111-4111-8111-bbbbbbbbbbbb';
    const EMPLOYEE_ID = '22222222-2222-4222-8222-aaaaaaaaaaaa';
    const TEAM_ID = '33333333-3333-4333-8333-aaaaaaaaaaaa';
    const LEAD_ROW_ID = '44444444-4444-4444-8444-aaaaaaaaaaaa';
    const EMPLOYEE_ROW_ID = '55555555-5555-4555-8555-aaaaaaaaaaaa';
    const SKILL_ID = '66666666-6666-4666-8666-aaaaaaaaaaaa';
    const VERSION_ID = '77777777-7777-4777-8777-aaaaaaaaaaaa';
    const THREAD_ID = '88888888-8888-4888-8888-aaaaaaaaaaaa';
    const MESSAGE_ID = '99999999-9999-4999-8999-aaaaaaaaaaaa';
    const NOW = '2026-11-08T12:00:00.000Z';

    const lead = { id: LEAD_ID, name: 'An', role: 'Lead', capability: 'c', persona: 'p', model: 'm', createdAt: NOW, updatedAt: NOW };
    const employee = { id: EMPLOYEE_ID, name: 'Bảo', role: 'Dev', capability: 'c', persona: 'p', model: 'm', createdAt: NOW, updatedAt: NOW };
    const skill = { id: SKILL_ID, name: 'Review', description: 'd', body: 'b', createdAt: NOW, updatedAt: NOW };
    const team = { id: TEAM_ID, name: 'Squad', leadId: LEAD_ID, status: 'active', budgetTokens: 0, createdAt: NOW, updatedAt: NOW };
    const leadRow = { id: LEAD_ROW_ID, teamId: TEAM_ID, agentId: LEAD_ID, role: 'lead', budgetTokens: 0, usedTokens: 0 };
    const employeeRow = { id: EMPLOYEE_ROW_ID, teamId: TEAM_ID, agentId: EMPLOYEE_ID, role: 'employee', budgetTokens: 0, usedTokens: 0 };
    const teamThread = { id: THREAD_ID, scopeKey: `team:${TEAM_ID}`, scopeType: 'team', entityId: TEAM_ID, createdAt: NOW, updatedAt: NOW };
    const version = { id: VERSION_ID, skillId: SKILL_ID, version: 1, status: 'approved', name: 'Review', description: 'd', body: 'b', createdAt: NOW };

    function officePayload(overrides: Record<string, unknown[]> = {}) {
      return {
        ...validPayload,
        tables: {
          ...validPayload.tables,
          aiEmployees: [employee],
          aiLeads: [lead],
          aiSkills: [skill],
          aiTeams: [team],
          aiTeamMembers: [leadRow, employeeRow],
          chatThreads: [teamThread],
          aiSkillVersions: [version],
          ...overrides,
        },
      };
    }

    it('accepts a valid AI Office payload and an empty group', () => {
      expect(validateBackupPayload(officePayload()).valid).toBe(true);

      const emptyGroup = { id: TEAM_ID, name: 'Nhóm rỗng', status: 'idle', budgetTokens: 0, createdAt: NOW, updatedAt: NOW };
      const result = validateBackupPayload(
        officePayload({ aiTeams: [emptyGroup], aiTeamMembers: [], chatThreads: [] })
      );
      expect(result.errors).toEqual([]);
      expect(result.valid).toBe(true);
    });

    it('accepts an envelope with no aiSkillVersions key', () => {
      const payload = officePayload();
      delete (payload.tables as Record<string, unknown>).aiSkillVersions;
      expect(validateBackupPayload(payload).valid).toBe(true);
    });

    it('rejects a leadId naming a missing lead', () => {
      const result = validateBackupPayload(
        officePayload({ aiLeads: [], aiTeamMembers: [], aiTeams: [{ ...team, leadId: OTHER_LEAD_ID }] })
      );
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.table === 'aiTeams' && e.field === 'leadId')).toBe(true);
    });

    it('rejects leaderLockedAt with no lead row', () => {
      const result = validateBackupPayload(
        officePayload({ aiTeamMembers: [employeeRow], aiTeams: [{ ...team, leaderLockedAt: NOW }] })
      );
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.table === 'aiTeams' && e.field === 'leadId')).toBe(true);
    });

    it('rejects a leader-locked group with no leadId', () => {
      const result = validateBackupPayload(
        officePayload({
          aiTeams: [{ id: TEAM_ID, name: 'Squad', status: 'idle', budgetTokens: 0, leaderLockedAt: NOW, createdAt: NOW, updatedAt: NOW }],
          aiTeamMembers: [],
          chatThreads: [],
        })
      );
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.table === 'aiTeams' && e.field === 'leaderLockedAt')).toBe(true);
    });

    it('rejects a member naming an unknown agent', () => {
      const result = validateBackupPayload(
        officePayload({
          aiTeamMembers: [leadRow, { ...employeeRow, agentId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' }],
        })
      );
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.table === 'aiTeamMembers' && e.field === 'agentId')).toBe(true);
    });

    it('rejects a skill version naming a missing skill', () => {
      const result = validateBackupPayload(
        officePayload({ aiSkillVersions: [{ ...version, skillId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' }] })
      );
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.table === 'aiSkillVersions' && e.field === 'skillId')).toBe(true);
    });

    it('rejects duplicate (skillId, version)', () => {
      const result = validateBackupPayload(
        officePayload({ aiSkillVersions: [version, { ...version, id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' }] })
      );
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.table === 'aiSkillVersions' && e.field === 'version')).toBe(true);
    });

    // WR-05: the number and the status are one invariant, checked in both directions.
    it('rejects an approved skill version with no number', () => {
      const { version: _dropped, ...unnumbered } = version;
      const result = validateBackupPayload(officePayload({ aiSkillVersions: [unnumbered] }));
      expect(result.valid).toBe(false);
      expect(
        result.errors.some(
          (e) =>
            e.table === 'aiSkillVersions' &&
            e.field === 'version' &&
            e.message.includes('must carry a version number')
        )
      ).toBe(true);
    });

    it('repairs a pre-39 numbered pending skill version instead of refusing the backup', () => {
      // D-14: the envelope version did not change in Phase 39, so a backup exported before it
      // still carries numbers on pending rows. Refusing it would strand the user's own backup;
      // the number is stripped on validation, exactly as the v26 Dexie upgrade does.
      const result = validateBackupPayload(
        officePayload({ aiSkillVersions: [{ ...version, status: 'pending' }] })
      );
      expect(result.errors).toEqual([]);
      expect(result.valid).toBe(true);
      expect(result.envelope?.tables.aiSkillVersions?.[0]?.version).toBeUndefined();
    });

    it('rejects an approved skill version that carries no number', () => {
      const { version: _dropped, ...unnumbered } = version;
      const result = validateBackupPayload(
        officePayload({ aiSkillVersions: [{ ...unnumbered, status: 'approved' }] })
      );
      expect(result.valid).toBe(false);
      expect(
        result.errors.some(
          (e) =>
            e.table === 'aiSkillVersions' &&
            e.field === 'version' &&
            e.message.includes('must carry a version number')
        )
      ).toBe(true);
    });

    it('accepts an unnumbered pending skill version', () => {
      const { version: _dropped, ...unnumbered } = version;
      const result = validateBackupPayload(
        officePayload({ aiSkillVersions: [{ ...unnumbered, status: 'pending' }] })
      );
      expect(result.valid).toBe(true);
    });

    it('rejects a team thread whose scope key is not exactly team:<entityId>', () => {
      const result = validateBackupPayload(
        officePayload({ chatThreads: [{ ...teamThread, scopeKey: `team:${TEAM_ID}:chat:${THREAD_ID}` }] })
      );
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.table === 'chatThreads' && e.field === 'scopeKey')).toBe(true);
    });

    it('accepts a message whose targetAgentId names a deleted employee (D-14 historical ref)', () => {
      const result = validateBackupPayload(
        officePayload({
          aiEmployees: [],
          aiTeamMembers: [leadRow],
          chatMessages: [{
            id: MESSAGE_ID,
            threadId: THREAD_ID,
            role: 'assistant',
            content: 'Instruction for a deleted employee.',
            createdAt: NOW,
            agentId: LEAD_ID,
            agentName: 'An',
            agentKind: 'lead',
            messageKind: 'instruction',
            targetAgentId: EMPLOYEE_ID,
          }],
        })
      );
      expect(result.errors).toEqual([]);
      expect(result.valid).toBe(true);
    });
  });
});
