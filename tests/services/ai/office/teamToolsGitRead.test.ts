// @vitest-environment node
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TaskPlannerDatabase } from '../../../../src/db/index';
import {
  TEAM_TOOL_DEFINITIONS,
  executeTeamTool,
  type TeamToolContext,
} from '../../../../src/services/ai/office/teamTools';
import { ensureTeamThread } from '../../../../src/db/repositories/teamTranscriptRepo';
import { isMutationTool } from '../../../../src/services/ai/aiTools';
import { SSH_CONFIGS_SETTING_KEY } from '../../../../src/types/ssh';
import { generateId } from '../../../../src/utils/uuid';
import { execRemoteCommand, execRemoteCommandStream } from '../../../../src/services/sshService';
import {
  resetRemoteClaudeProbeCache,
  runRemoteExplore,
} from '../../../../src/services/remoteExploreService';

/**
 * Phase 42 D-08: `execRemoteCommand` is the seam where a command string becomes observable.
 * Only that one export is replaced — `getSshConfigById` stays real so it reads the seeded
 * `db.settings` row, and `getSshSecret` returns null outside Tauri. Phase 43 adds the stream seam
 * for `explore_repo`.
 */
vi.mock('../../../../src/services/sshService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../../src/services/sshService')>();
  return {
    ...actual,
    execRemoteCommand: vi.fn(),
    execRemoteCommandStream: vi.fn(),
  };
});

/**
 * Phase 44: `runRemoteExplore` is wrapped (not replaced) so its real watchdog behavior still
 * drives every explore_repo case, while its deps argument becomes observable for the timeoutMs
 * wiring assertions. All other exports stay real via the spread.
 */
vi.mock('../../../../src/services/remoteExploreService', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('../../../../src/services/remoteExploreService')>();
  return {
    ...actual,
    runRemoteExplore: vi.fn(actual.runRemoteExplore),
  };
});

describe('teamTools git_read — definition, repo resolution, mutation class (AIO-READ-04, D-06, D-07, D-09)', () => {
  let db: TaskPlannerDatabase;
  let teamId: string;
  let threadId: string;
  let agentId: string;
  let repoSystemId: string;
  let bareSystemId: string;
  let emptyTeamId: string;

  const ctx = (overrides: Partial<TeamToolContext> = {}): TeamToolContext => ({
    db,
    teamId,
    threadId,
    agentId,
    ...overrides,
  });

  /**
   * Creates a separate team whose ONLY link is a CR targeting `targetSystemIds`. The systems
   * themselves are seeded in `beforeEach`; this helper only wires the CR -> team link seam.
   * Returns the new teamId so a case can address it via `ctx({ teamId })`.
   */
  async function seedCrLinkedTeam(targetSystemIds: string[]): Promise<string> {
    const now = new Date().toISOString();
    const crId = generateId();
    const newTeamId = generateId();
    await db.changeRequests.add({
      id: crId,
      name: 'CR liên kết',
      code: `CR-${crId.slice(0, 6)}`,
      status: 'Open',
      type: 'ENHANCEMENT',
      targets: targetSystemIds.map((systemId) => ({ systemId })),
      createdAt: now,
      updatedAt: now,
    });
    await db.aiTeams.add({
      id: newTeamId,
      name: 'Nhóm CR',
      leadId: generateId(),
      budgetTokens: 0,
      createdAt: now,
      updatedAt: now,
    });
    await db.aiTeamLinks.add({
      id: generateId(),
      teamId: newTeamId,
      itemType: 'cr',
      itemId: crId,
      createdAt: now,
    });
    return newTeamId;
  }

  beforeEach(async () => {
    // WR-09: `mockReset`, not `clearAllMocks`. `clearAllMocks` maps to `mockClear`, which keeps
    // implementations and therefore keeps any `mockResolvedValueOnce` a case queued but did not
    // consume — the leftover would be silently consumed by a later case and point the failure
    // at the wrong assertion.
    vi.mocked(execRemoteCommand).mockReset();
    vi.mocked(execRemoteCommandStream).mockReset();
    // Clear call history only — the real implementation is preserved so the watchdog still runs.
    vi.mocked(runRemoteExplore).mockClear();
    // The probe cache is per SSH profile and would otherwise leak between cases.
    resetRemoteClaudeProbeCache();

    db = new TaskPlannerDatabase('TestGitRead_' + Math.random().toString(36).slice(2));
    await db.open();

    const now = new Date().toISOString();
    teamId = generateId();
    agentId = generateId();
    await db.aiTeams.add({
      id: teamId,
      name: 'Nhóm Review',
      leadId: generateId(),
      budgetTokens: 0,
      createdAt: now,
      updatedAt: now,
    });
    threadId = (await ensureTeamThread(teamId, db)).id;

    const sshConfigId = generateId();
    await db.settings.put({
      key: SSH_CONFIGS_SETTING_KEY,
      value: [
        {
          id: sshConfigId,
          name: 'Dev',
          host: '10.0.0.5',
          port: 22,
          username: 'git',
          authType: 'password',
          createdAt: now,
          updatedAt: now,
        },
      ],
    });

    repoSystemId = generateId();
    await db.systems.add({
      id: repoSystemId,
      name: 'Hệ thống lõi',
      code: 'CORE',
      parentId: null,
      type: 'SERVICE',
      sshConfigId,
      remoteRepoPath: '/srv/repo',
      defaultBaseBranch: 'main',
      createdAt: now,
      updatedAt: now,
    });
    await db.aiTeamLinks.add({
      id: generateId(),
      teamId,
      itemType: 'system',
      itemId: repoSystemId,
      createdAt: now,
    });

    // Linked but with no SSH profile and no repo path — the NO_LINKED_REPO case that must not
    // be misreported as SYSTEM_NOT_LINKED (T-42-02).
    bareSystemId = generateId();
    await db.systems.add({
      id: bareSystemId,
      name: 'Hệ thống chưa cấu hình',
      code: 'BARE',
      parentId: null,
      type: 'SERVICE',
      createdAt: now,
      updatedAt: now,
    });
    await db.aiTeamLinks.add({
      id: generateId(),
      teamId,
      itemType: 'system',
      itemId: bareSystemId,
      createdAt: now,
    });

    // A second team with no linked system at all, so the first team's repo link cannot leak in.
    emptyTeamId = generateId();
    await db.aiTeams.add({
      id: emptyTeamId,
      name: 'Nhóm rỗng',
      leadId: generateId(),
      budgetTokens: 0,
      createdAt: now,
      updatedAt: now,
    });
  });

  afterEach(async () => {
    await db.delete();
  });

  it('advertises git_read with a fixed eight-action enum and no command-string parameter', () => {
    const def = TEAM_TOOL_DEFINITIONS.find((tool) => tool.function.name === 'git_read');
    expect(def).toBeDefined();

    const params = def!.function.parameters;
    expect(params.properties.action.enum).toEqual([
      'branches',
      'status',
      'log',
      'diff_summary',
      'diff_file',
      'read_file',
      'tree',
      'grep',
    ]);
    expect(params.required).toEqual(['action']);
    // No extra key that could carry a command string, `-c`, `--output` or `--ext-diff`.
    // Repo context keys (repoPath/folder/repo/workingDir/remotePath/sshConfigId/repoDir) are
    // path/config selectors, never shell fragments — they let git_read work without a link.
    expect(Object.keys(params.properties).sort()).toEqual([
      'action',
      'base',
      'branch',
      'caseSensitive',
      'dirPath',
      'filePath',
      'folder',
      'limit',
      'literal',
      'offset',
      'path',
      'pattern',
      'remotePath',
      'repo',
      'repoPath',
      'sshConfigId',
      'systemId',
      'target',
      'workingDir',
    ]);
  });

  it('is not mutation-classified, so it never parks an approval card (D-09)', () => {
    expect(isMutationTool('git_read')).toBe(false);
  });

  it('refuses SYSTEM_NOT_LINKED for a systemId outside the team links', async () => {
    const res = JSON.parse(
      await executeTeamTool(
        'git_read',
        { action: 'status', systemId: 'not-a-linked-id' },
        ctx()
      )
    );
    expect(res).toMatchObject({ refused: true, code: 'SYSTEM_NOT_LINKED' });
  });

  it('refuses NO_LINKED_REPO for a team with no linked system at all', async () => {
    const res = JSON.parse(
      await executeTeamTool('git_read', { action: 'status' }, ctx({ teamId: emptyTeamId }))
    );
    expect(res).toMatchObject({ refused: true, code: 'NO_LINKED_REPO' });
  });

  it('refuses NO_LINKED_REPO — not SYSTEM_NOT_LINKED — for a linked but repo-less system', async () => {
    const res = JSON.parse(
      await executeTeamTool('git_read', { action: 'status', systemId: bareSystemId }, ctx())
    );
    expect(res).toMatchObject({ refused: true, code: 'NO_LINKED_REPO' });
  });

  it('NO_LINKED_REPO message tells the user how to supply a repo path or link one', async () => {
    const res = JSON.parse(
      await executeTeamTool('git_read', { action: 'status' }, ctx({ teamId: emptyTeamId }))
    );
    expect(res).toMatchObject({ refused: true, code: 'NO_LINKED_REPO' });
    expect(res.message).toContain('tên/path repo');
    expect(res.message).toContain('Settings/Team');
  });

  it('git_read with an explicit folder works without any repo link', async () => {
    // The team has NO link — a folder named by the user/agent is a valid context source.
    // The system row still supplies the SSH config; the tool must not refuse.
    vi.mocked(execRemoteCommand).mockResolvedValueOnce({
      stdout: '## main\n', stderr: '', exitStatus: 0, finishReason: 'complete',
    } as any);
    const res = JSON.parse(
      await executeTeamTool(
        'git_read',
        { action: 'status', folder: '/srv/repo' },
        ctx({ teamId: emptyTeamId, loopCallId: 'call-explicit-no-link' })
      )
    );
    expect(res.refused).toBeUndefined();
    expect(res.repoPath).toBe('/srv/repo');
    const call = vi.mocked(execRemoteCommand).mock.calls.at(-1)!;
    expect(call[1]).toContain("git -C '/srv/repo'");
    expect(call[3]).toBe('call-explicit-no-link');
  });

  it('git_read with a repo folder NAME resolves the matching system without a link', async () => {
    vi.mocked(execRemoteCommand).mockResolvedValueOnce({
      stdout: '', stderr: '', exitStatus: 0, finishReason: 'complete',
    } as any);
    const res = JSON.parse(
      await executeTeamTool(
        'git_read',
        { action: 'status', repo: 'repo' },
        ctx({ teamId: emptyTeamId, loopCallId: 'call-by-name' })
      )
    );
    expect(res.refused).toBeUndefined();
    expect(res.repoPath).toBe('/srv/repo');
    expect(vi.mocked(execRemoteCommand).mock.calls.at(-1)![3]).toBe('call-by-name');
  });

  // ---------------------------------------------------------------------------------------
  // Review 74a26d9f — W1..W4: resolver accepts any valid clue, but never guesses
  // ---------------------------------------------------------------------------------------

  /** Adds a second repo-bearing system (with its own SSH config) to the catalog. */
  async function addRepoSystem(name: string, code: string, repoPath: string): Promise<string> {
    const now = new Date().toISOString();
    const configId = generateId();
    const settings = await db.settings.get(SSH_CONFIGS_SETTING_KEY);
    await db.settings.put({
      key: SSH_CONFIGS_SETTING_KEY,
      value: [
        ...((settings?.value as Array<Record<string, unknown>>) ?? []),
        {
          id: configId,
          name: `${name} config`,
          host: '10.0.0.6',
          port: 22,
          username: 'git',
          authType: 'password',
          createdAt: now,
          updatedAt: now,
        },
      ],
    });
    const systemId = generateId();
    await db.systems.add({
      id: systemId,
      name,
      code,
      parentId: null,
      type: 'SERVICE',
      sshConfigId: configId,
      remoteRepoPath: repoPath,
      createdAt: now,
      updatedAt: now,
    });
    return systemId;
  }

  it('W2: grep path is a pathspec only — repo resolves from sshConfigId, call id preserved', async () => {
    // A call with sshConfigId + grep pathspec must not treat `path` as a repo selector. Give the
    // config a default remote path so `sshConfigId` alone can name the repo (like a no-link call).
    const configId = (await db.systems.get(repoSystemId))!.sshConfigId!;
    const settings = await db.settings.get(SSH_CONFIGS_SETTING_KEY);
    await db.settings.put({
      key: SSH_CONFIGS_SETTING_KEY,
      value: ((settings?.value as Array<Record<string, unknown>>) ?? []).map((c) =>
        c.id === configId ? { ...c, defaultRemotePath: '/srv/repo' } : c
      ),
    });
    queue({
      stdout: 'main:src/app.ts\u00001\u0000export const hit = 1;\n',
      stderr: '###EXIT 0',
      exitStatus: 0,
    });
    const res = JSON.parse(
      await executeTeamTool(
        'git_read',
        { action: 'grep', sshConfigId: configId, path: 'src', pattern: 'export' },
        ctx({ teamId: emptyTeamId, loopCallId: 'call-grep-pathspec' })
      )
    );
    expect(res.refused).toBeUndefined();
    expect(res.repoPath).toBe('/srv/repo');
    expect(res.path).toContain('src');
    expect(res.hits).toHaveLength(1);
    const call = vi.mocked(execRemoteCommand).mock.calls.at(-1)!;
    expect(call[1]).toContain("git -C '/srv/repo'");
    // The pathspec is confined and passed to git grep, never used as `git -C` root.
    expect(call[1]).toContain("'src'");
    expect(call[3]).toBe('call-grep-pathspec');
  });

  it('W3: an unknown absolute path with exactly one SSH config runs without a link', async () => {
    // Empty team, one SSH config, no system row for /srv/newrepo — the tool must still run.
    queue('## main\n');
    const res = JSON.parse(
      await executeTeamTool(
        'git_read',
        { action: 'status', repoPath: '/srv/newrepo' },
        ctx({ teamId: emptyTeamId, loopCallId: 'call-fullpath' })
      )
    );
    expect(res.refused).toBeUndefined();
    expect(res.repoPath).toBe('/srv/newrepo');
    expect(vi.mocked(execRemoteCommand).mock.calls.at(-1)![1]).toContain("git -C '/srv/newrepo'");
    expect(vi.mocked(execRemoteCommand).mock.calls.at(-1)![3]).toBe('call-fullpath');
  });

  it('W3: an unknown absolute path with several SSH configs refuses with the id list', async () => {
    await addRepoSystem('Other', 'OTHER', '/srv/other');
    const res = JSON.parse(
      await executeTeamTool(
        'git_read',
        { action: 'status', repoPath: '/srv/newrepo' },
        ctx({ teamId: emptyTeamId })
      )
    );
    expect(res).toMatchObject({ refused: true, code: 'INVALID_ARGUMENT' });
    expect(res.message).toContain('sshConfigId');
    const ids = (await (async () => {
      const settings = await db.settings.get(SSH_CONFIGS_SETTING_KEY);
      return ((settings?.value as Array<{ id: string }>) ?? []).map((c) => c.id);
    })());
    for (const id of ids) expect(res.message).toContain(id);
    expect(execRemoteCommand).not.toHaveBeenCalled();
  });

  it('W4: two systems with the same path tail refuse INVALID_ARGUMENT instead of first-match', async () => {
    await addRepoSystem('Core mirror', 'CORE-MIRROR', '/backup/repo');
    // 'repo' is the tail of both /srv/repo and /backup/repo — a silent `.find()` would pick one.
    const res = JSON.parse(
      await executeTeamTool('git_read', { action: 'status', repo: 'repo' }, ctx())
    );
    expect(res).toMatchObject({ refused: true, code: 'INVALID_ARGUMENT' });
    expect(res.message).toContain('/srv/repo');
    expect(res.message).toContain('/backup/repo');
    expect(execRemoteCommand).not.toHaveBeenCalled();
  });

  it('W1: branch is a revision, never a repo hint; repoHints from context resolve uniquely', async () => {
    // A branch named like a repo tail must NOT select a repo on its own (the old W1 bug).
    const emptyRes = JSON.parse(
      await executeTeamTool(
        'git_read',
        { action: 'status', branch: 'repo' },
        ctx({ teamId: emptyTeamId })
      )
    );
    expect(emptyRes).toMatchObject({ refused: true, code: 'NO_LINKED_REPO' });

    // An explicit conversation hint resolves the repo without a link.
    queue('## main\n');
    const hinted = JSON.parse(
      await executeTeamTool(
        'git_read',
        { action: 'status' },
        ctx({ teamId: emptyTeamId, repoHints: ['CORE'], loopCallId: 'call-repohint' })
      )
    );
    expect(hinted.refused).toBeUndefined();
    expect(hinted.repoPath).toBe('/srv/repo');
    expect(vi.mocked(execRemoteCommand).mock.calls.at(-1)![3]).toBe('call-repohint');
  });

  it('extractRepoHintsFromText matches only known catalog terms, no substring false positives', async () => {
    const { extractRepoHintsFromText } = await import(
      '../../../../src/services/ai/office/teamTools'
    );
    const all = await db.systems.toArray();
    // Mentioned code + tail + full path; "COREX" must NOT match code "CORE".
    const hints = extractRepoHintsFromText(
      'Hãy check git của CORE rồi /srv/repo, bỏ qua COREX và repo không liên quan',
      all
    );
    expect(hints).toEqual(expect.arrayContaining(['CORE', '/srv/repo', 'repo']));
    expect(hints).not.toContain('COREX');
    // No mention -> no hint. Branch-like short tokens never become hints.
    expect(extractRepoHintsFromText('check main', all)).toEqual([]);
  });

  it('repoHints from a recent-turn mention resolve an unlinked repo and keep the call id', async () => {
    queue('## main\n');
    const res = JSON.parse(
      await executeTeamTool(
        'git_read',
        { action: 'status' },
        ctx({
          teamId: emptyTeamId,
          repoHints: ['Hệ thống lõi'],
          loopCallId: 'call-conversation-hint',
        })
      )
    );
    expect(res.refused).toBeUndefined();
    expect(res.repoPath).toBe('/srv/repo');
    expect(vi.mocked(execRemoteCommand).mock.calls.at(-1)![3]).toBe('call-conversation-hint');
  });

  it('ambiguous repoHints (two systems with the same tail) refuse INVALID_ARGUMENT with options', async () => {
    const now = new Date().toISOString();
    const duplicateId = generateId();
    await db.systems.add({
      id: duplicateId,
      name: 'Hệ thống lõi bản sao',
      code: 'CORE2',
      parentId: null,
      type: 'SERVICE',
      sshConfigId: (await db.systems.get(repoSystemId))!.sshConfigId!,
      remoteRepoPath: '/backup/repo',
      createdAt: now,
      updatedAt: now,
    });
    const res = JSON.parse(
      await executeTeamTool(
        'git_read',
        { action: 'status' },
        ctx({ teamId: emptyTeamId, repoHints: ['repo'] })
      )
    );
    expect(res).toMatchObject({ refused: true, code: 'INVALID_ARGUMENT' });
    expect(res.message).toContain('/srv/repo');
    expect(res.message).toContain('/backup/repo');
    expect(execRemoteCommand).not.toHaveBeenCalled();
  });

  it('explicit systemId wins over sshConfigId default remote path', async () => {
    const now = new Date().toISOString();
    const sshConfigId = (await db.systems.get(repoSystemId))!.sshConfigId!;
    await db.settings.put({
      key: SSH_CONFIGS_SETTING_KEY,
      value: [
        {
          id: sshConfigId,
          name: 'Dev',
          host: '10.0.0.5',
          port: 22,
          username: 'git',
          authType: 'password',
          createdAt: now,
          updatedAt: now,
          defaultRemotePath: '/srv/default',
        },
      ],
    });
    queue('## main\n');
    const res = JSON.parse(
      await executeTeamTool(
        'git_read',
        { action: 'status', sshConfigId, systemId: repoSystemId },
        ctx({ loopCallId: 'call-system-wins' })
      )
    );
    expect(res.refused).toBeUndefined();
    expect(res.repoPath).toBe('/srv/repo');
    expect(vi.mocked(execRemoteCommand).mock.calls.at(-1)![3]).toBe('call-system-wins');
  });

  it('refuses INVALID_ARGUMENT for an action outside the enum', async () => {
    const res = JSON.parse(
      await executeTeamTool('git_read', { action: 'not_an_action' }, ctx())
    );
    expect(res).toMatchObject({ refused: true, code: 'INVALID_ARGUMENT' });
  });

  // ---------------------------------------------------------------------------------------
  // CR-target repos — a linked CR's targets are git-readable repos for the team
  // ---------------------------------------------------------------------------------------

  it('resolves git_read from a CR target when the team has no direct system link', async () => {
    const crTeamId = await seedCrLinkedTeam([repoSystemId]);
    queue('main\0refs/heads/main\n');

    const parsed = JSON.parse(
      await executeTeamTool(
        'git_read',
        { action: 'branches', systemId: repoSystemId },
        ctx({ teamId: crTeamId })
      )
    );

    expect(parsed.systemId).toBe(repoSystemId);
    expect(parsed.repoPath).toBe('/srv/repo');
    expect(vi.mocked(execRemoteCommand).mock.calls.at(-1)![1]).toContain("git -C '/srv/repo'");
  });

  it('uses a lone CR-target repo as the single-usable fallback without systemId', async () => {
    const crTeamId = await seedCrLinkedTeam([repoSystemId]);
    queue('main\0refs/heads/main\n');

    const parsed = JSON.parse(
      await executeTeamTool('git_read', { action: 'branches' }, ctx({ teamId: crTeamId }))
    );

    expect(parsed.systemId).toBe(repoSystemId);
    expect(parsed.repoPath).toBe('/srv/repo');
    expect(vi.mocked(execRemoteCommand).mock.calls.at(-1)![1]).toContain("git -C '/srv/repo'");
  });

  it('deduplicates a system seen both directly and as a CR target (no false ambiguity)', async () => {
    // The main team already links `repoSystemId` directly in beforeEach. Add a CR target for the
    // same id; without dedupe the usable set would hold two entries and refuse INVALID_ARGUMENT.
    await db.changeRequests.add({
      id: generateId(),
      name: 'CR trùng lặp',
      code: 'CR-DUP',
      status: 'Open',
      type: 'ENHANCEMENT',
      targets: [{ systemId: repoSystemId }],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    await db.aiTeamLinks.add({
      id: generateId(),
      teamId,
      itemType: 'cr',
      itemId: (
        await db.changeRequests.toCollection().last()
      )!.id,
      createdAt: new Date().toISOString(),
    });
    queue('main\0refs/heads/main\n');

    const parsed = JSON.parse(
      await executeTeamTool('git_read', { action: 'branches' }, ctx())
    );

    expect(parsed.systemId).toBe(repoSystemId);
    expect(parsed.repoPath).toBe('/srv/repo');
  });

  it('deduplicates a system that is a target of two linked CRs', async () => {
    const now = new Date().toISOString();
    const newTeamId = generateId();
    await db.aiTeams.add({
      id: newTeamId,
      name: 'Nhóm hai CR',
      leadId: generateId(),
      budgetTokens: 0,
      createdAt: now,
      updatedAt: now,
    });
    for (const code of ['CR-A', 'CR-B']) {
      const crId = generateId();
      await db.changeRequests.add({
        id: crId,
        name: code,
        code,
        status: 'Open',
        type: 'ENHANCEMENT',
        targets: [{ systemId: repoSystemId }],
        createdAt: now,
        updatedAt: now,
      });
      await db.aiTeamLinks.add({
        id: generateId(),
        teamId: newTeamId,
        itemType: 'cr',
        itemId: crId,
        createdAt: now,
      });
    }
    queue('main\0refs/heads/main\n');

    const parsed = JSON.parse(
      await executeTeamTool('git_read', { action: 'branches' }, ctx({ teamId: newTeamId }))
    );

    expect(parsed.systemId).toBe(repoSystemId);
    expect(parsed.repoPath).toBe('/srv/repo');
  });

  it('a multi-target CR still requires systemId: naming one resolves, the other refuses', async () => {
    const crTeamId = await seedCrLinkedTeam([bareSystemId, repoSystemId]);

    queue('main\0refs/heads/main\n');
    const named = JSON.parse(
      await executeTeamTool(
        'git_read',
        { action: 'branches', systemId: repoSystemId },
        ctx({ teamId: crTeamId })
      )
    );
    expect(named.systemId).toBe(repoSystemId);
    expect(named.repoPath).toBe('/srv/repo');

    const bare = JSON.parse(
      await executeTeamTool(
        'git_read',
        { action: 'branches', systemId: bareSystemId },
        ctx({ teamId: crTeamId })
      )
    );
    expect(bare).toMatchObject({ refused: true, code: 'NO_LINKED_REPO' });
  });

  it('a multi-target CR without systemId refuses INVALID_ARGUMENT', async () => {
    const crTeamId = await seedCrLinkedTeam([repoSystemId]);
    // Add a second, distinct repo-configured system as another target so usable.length === 2.
    const secondId = generateId();
    const now = new Date().toISOString();
    await db.systems.add({
      id: secondId,
      name: 'Hệ thống khác',
      code: 'OTHER',
      parentId: null,
      type: 'SERVICE',
      sshConfigId: (await db.systems.get(repoSystemId))!.sshConfigId!,
      remoteRepoPath: '/srv/other',
      createdAt: now,
      updatedAt: now,
    });
    const cr = (await db.changeRequests.toCollection().last())!;
    await db.changeRequests.update(cr.id, {
      targets: [...cr.targets, { systemId: secondId }],
    });

    const res = JSON.parse(
      await executeTeamTool('git_read', { action: 'branches' }, ctx({ teamId: crTeamId }))
    );
    expect(res).toMatchObject({ refused: true, code: 'INVALID_ARGUMENT' });
    expect(execRemoteCommand).not.toHaveBeenCalled();
  });

  it('a CR target lacking repo config refuses NO_LINKED_REPO, not SYSTEM_NOT_LINKED', async () => {
    const crTeamId = await seedCrLinkedTeam([bareSystemId]);
    const res = JSON.parse(
      await executeTeamTool(
        'git_read',
        { action: 'branches', systemId: bareSystemId },
        ctx({ teamId: crTeamId })
      )
    );
    expect(res).toMatchObject({ refused: true, code: 'NO_LINKED_REPO' });
  });

  it('an id that is neither a direct link nor any linked CR target refuses SYSTEM_NOT_LINKED', async () => {
    const crTeamId = await seedCrLinkedTeam([repoSystemId]);
    const res = JSON.parse(
      await executeTeamTool(
        'git_read',
        { action: 'branches', systemId: 'unknown-id' },
        ctx({ teamId: crTeamId })
      )
    );
    expect(res).toMatchObject({ refused: true, code: 'SYSTEM_NOT_LINKED' });
  });

  it('a CR target from a different team does not leak into an empty team', async () => {
    await seedCrLinkedTeam([repoSystemId]);
    const res = JSON.parse(
      await executeTeamTool(
        'git_read',
        { action: 'branches', systemId: repoSystemId },
        ctx({ teamId: emptyTeamId })
      )
    );
    expect(res).toMatchObject({ refused: true, code: 'SYSTEM_NOT_LINKED' });
  });

  it('explore_repo resolves a CR target through the shared resolver when the CLI probe succeeds', async () => {
    const crTeamId = await seedCrLinkedTeam([repoSystemId]);
    queue({ stdout: '/usr/local/bin/claude\n', stderr: '', exitStatus: 0 });

    vi.mocked(execRemoteCommandStream).mockImplementation(
      async (_config, _command, _sessionId, onData, onExit) => {
        onData({
          sessionId: 's',
          stream: 'stdout',
          line: '{"is_error":false,"result":"Điểm vào: src/orders/index.ts:12"}',
        });
        onExit({ sessionId: 's', exitStatus: 0, error: null });
        return async () => {};
      }
    );

    const raw = await executeTeamTool(
      'explore_repo',
      { question: 'luồng đơn hàng' },
      ctx({ teamId: crTeamId })
    );
    const parsed = JSON.parse(raw);
    expect(parsed.systemId).toBe(repoSystemId);
    expect(parsed.repoPath).toBe('/srv/repo');
    expect(parsed.report).toContain(OPEN);
    expect(parsed.report).toContain(CLOSE);
  });

  // ---------------------------------------------------------------------------------------
  // Block A — every action wraps its result (AIO-READ-05, D-11)
  // ---------------------------------------------------------------------------------------

  const OPEN = 'DỮ LIỆU KHÔNG ĐÁNG TIN — BẮT ĐẦU';
  const CLOSE = 'KẾT THÚC DỮ LIỆU KHÔNG ĐÁNG TIN';

  /** A full mocked remote result; a bare string means a clean exit-0 stdout. */
  type MockRes = { stdout: string; stderr: string; exitStatus: number };

  /** Queues exactly the responses the case consumes — no more, no fewer. */
  function queue(...responses: Array<string | MockRes>) {
    for (const res of responses) {
      vi.mocked(execRemoteCommand).mockResolvedValueOnce(
        typeof res === 'string' ? { stdout: res, stderr: '', exitStatus: 0 } : res
      );
    }
  }

  /**
   * `read_file` page 1 costs two remote calls: the NUL probe (exit 0 = binary, 1 = text) and
   * then the pager pass that yields both the page and the `###TOTAL` line.
   */
  function queuePage(lines: string[], totalLines: number) {
    queue(
      { stdout: '', stderr: '', exitStatus: 1 },
      {
        stdout: `${lines.join('\n')}${lines.length ? '\n' : ''}###TOTAL ${totalLines}\n`,
        // The pager reports its source's status out-of-band; a missing marker is now a
        // failure, so every page fixture must carry one.
        stderr: '###EXIT 0',
        exitStatus: 0,
      }
    );
  }

  /** The page-1 probe plus a pager pass whose source failed with `exitStatus`. */
  function queueFailingSource(stderr: string, exitStatus = 128) {
    queue(
      { stdout: '', stderr, exitStatus: 1 },
      { stdout: '###TOTAL 0\n', stderr: `${stderr}\n###EXIT ${exitStatus}`, exitStatus: 0 }
    );
  }

  // The `%x1e`/`%x00` record layout `parseCommitLog` expects.
  const LOG_OUT =
    '\x1e<sha>\0<short>\0Lan\0 2026-11-01 10:00:00 +0700\0sửa lỗi' +
    '\x1e<sha2>\0<s2>\0Bình\0 2026-10-30 09:00:00 +0700\0thêm test';

  const WRAP_CASES: Array<{
    action: string;
    args: Record<string, unknown>;
    outputs: Array<string | MockRes>;
  }> = [
    {
      action: 'branches',
      args: {},
      outputs: ['main\0refs/heads/main\norigin/main\0refs/remotes/origin/main\n'],
    },
    // WR-06: the `-z` shapes the parsers actually consume. A newline/`\t` fixture passed only
    // because the assertion was a substring match, so a parser regression would go unnoticed.
    { action: 'status', args: {}, outputs: [' M src/app.ts\0?? new.txt\0'] },
    { action: 'log', args: {}, outputs: [LOG_OUT] },
    {
      action: 'diff_summary',
      args: { base: 'main', target: 'feature/x' },
      // rev-parse, log, --numstat, --name-status — in that order.
      outputs: ['<sha>\n', LOG_OUT, '3\t1\tsrc/app.ts\0', 'M\0src/app.ts\0'],
    },
    {
      action: 'diff_file',
      args: { base: 'main', target: 'feature/x', filePath: 'src/app.ts' },
      outputs: ['diff --git a/src/app.ts b/src/app.ts\n+const x = 1;\n'],
    },
    {
      action: 'read_file',
      args: { branch: 'main', filePath: 'src/app.ts' },
      // Page 1: binary probe (exit 1 = text), then the pager pass with the `###TOTAL` line.
      outputs: [
        { stdout: '', stderr: '', exitStatus: 1 },
        {
          stdout: '1: export const x = 1;\n###TOTAL 1\n',
          stderr: '###EXIT 0',
          exitStatus: 0,
        },
      ],
    },
    {
      action: 'tree',
      args: { branch: 'main' },
      // WR-03: `ls-tree -z` — NUL-terminated records.
      outputs: [
        '100644 blob abc1234    42\tsrc/app.ts\u0000' +
          '040000 tree def5678    -\tsrc/lib\u0000',
      ],
    },
    {
      action: 'grep',
      args: { pattern: 'export' },
      // `-z` NUL-separates the FIELDS of one record; the newline ends the record.
      outputs: [
        {
          stdout: 'main:src/app.ts\u00001\u0000export const x = 1;\n',
          stderr: '###EXIT 0',
          exitStatus: 0,
        },
      ],
    },
  ];

  /**
   * WR-08: asserts the payload is actually ENCLOSED, not merely that both tag phrases appear
   * somewhere. Every opening tag mints a nonce; the block only closes at a closing tag carrying
   * that SAME nonce. A handler that emitted both tags empty and put the payload outside them
   * would pass a `toContain` check and fail this one.
   */
  function expectEnclosed(raw: string, payload: string) {
    const blocks: Array<{ open: number; close: number }> = [];
    let cursor = 0;
    for (;;) {
      const open = raw.indexOf(OPEN, cursor);
      if (open === -1) break;
      const nonceMatch = /— ([0-9a-f-]{8})\]/.exec(raw.slice(open, open + 200));
      expect(nonceMatch).not.toBeNull();
      const nonce = nonceMatch![1]!;
      const closeTag = `[${CLOSE}`;
      let close = raw.indexOf(closeTag, open);
      // Advance to the closing tag that actually carries this block's nonce.
      while (close !== -1 && !raw.slice(close, close + 200).includes(nonce)) {
        close = raw.indexOf(closeTag, close + 1);
      }
      expect(close).toBeGreaterThan(open);
      blocks.push({ open, close });
      cursor = close + 1;
    }
    expect(blocks.length).toBeGreaterThan(0);

    const payloadIndex = raw.indexOf(payload);
    expect(payloadIndex).toBeGreaterThanOrEqual(0);
    const enclosing = blocks.filter((b) => payloadIndex > b.open && payloadIndex < b.close);
    expect(enclosing).toHaveLength(1);
  }

  for (const testCase of WRAP_CASES) {
    it(`${testCase.action} encloses its payload and labels it GIT ${testCase.action} /srv/repo`, async () => {
      queue(...testCase.outputs);

      const raw = await executeTeamTool(
        'git_read',
        { action: testCase.action, ...testCase.args },
        ctx()
      );

      expect(raw).toContain(OPEN);
      expect(raw).toContain(CLOSE);
      expect(raw).toContain(`GIT ${testCase.action} /srv/repo`);

      const parsed = JSON.parse(raw);
      expect(parsed.systemId).toBe(repoSystemId);
      expect(parsed.repoPath).toBe('/srv/repo');

      // The payload of each action, asserted to sit INSIDE the nonce-matched block. Each entry
      // names the FIRST wrapped field of that action, which is the block `expectEnclosed` reads.
      const payloadByAction: Record<string, string> = {
        branches: 'main',
        status: 'src/app.ts',
        log: 'sửa lỗi',
        diff_summary: 'sửa lỗi',
        diff_file: '+const x = 1;',
        read_file: 'export const x = 1;',
        tree: 'src/app.ts',
        grep: 'export const x = 1;',
      };
      expectEnclosed(raw, payloadByAction[testCase.action]!);

      // WR-06: the parsed fields are asserted exactly (each wrapped field carries the raw value
      // on its own line), so a parser that regressed to garbage fails here instead of sneaking
      // through the substring enclosure check above.
      if (testCase.action === 'status') {
        expect(parsed.uncommittedFiles).toHaveLength(2);
        expect(parsed.uncommittedFiles[0].path).toContain('\nsrc/app.ts\n');
        expect(parsed.uncommittedFiles[1].path).toContain('\nnew.txt\n');
      }
      if (testCase.action === 'diff_summary') {
        expect(parsed.files).toHaveLength(1);
        expect(parsed.files[0].path).toContain('\nsrc/app.ts\n');
        expect(parsed.files[0]).toMatchObject({ status: 'modified', additions: 3, deletions: 1 });
      }
      if (testCase.action === 'tree') {
        const titles = parsed.nodes.map((n: { title: string }) => n.title);
        expect(titles).toHaveLength(2);
        expect(titles[0]).toContain('\nsrc/lib\n');
        expect(titles[1]).toContain('\nsrc/app.ts\n');
      }
    });
  }

  // ---------------------------------------------------------------------------------------
  // Block B — shell payloads are escaped, never interpolated (AIO-READ-04, T-42-01)
  // ---------------------------------------------------------------------------------------

  // The exact adversarial string from src/services/__tests__/gitRemoteService.test.ts:45.
  const EVIL = "'; rm -rf /; echo '";

  it('escapes a filePath payload in diff_file — whole command string, no containment check', async () => {
    queue('diff --git a/x b/x\n');

    await executeTeamTool(
      'git_read',
      { action: 'diff_file', base: 'main', target: 'feature/x', filePath: EVIL },
      ctx()
    );

    const cmd = vi.mocked(execRemoteCommand).mock.calls.at(-1)![1];
    // Pinned to a literal, independent of `escapeShellArg`, so a handler that concatenates a
    // raw value produces a different string and fails.
    expect(cmd).toBe(
      "git -C '/srv/repo' -c core.fsmonitor=false --no-pager --literal-pathspecs diff --no-ext-diff --no-textconv --end-of-options " +
        "'main..feature/x' -- ''\\''; rm -rf /; echo '\\'''"
    );
  });

  it('read_file never interpolates a branch payload into the working-tree command', async () => {
    queuePage(['1: export const x = 1;'], 1);

    await executeTeamTool(
      'git_read',
      { action: 'read_file', branch: EVIL, filePath: 'src/app.ts' },
      ctx()
    );

    // read_file serves the CURRENT WORKING TREE (owner decision 2026-11-17): no `cat-file`
    // and no `<ref>:<path>` object spec is built, so an adversarial branch cannot reach the
    // shell at all. The only path in the command is the confined file path.
    const commands = vi.mocked(execRemoteCommand).mock.calls.map((call) => call[1]);
    expect(commands).toHaveLength(2);
    expect(commands.join('\n')).not.toContain('rm -rf /');
    expect(commands[0]).toContain("realpath -- '/srv/repo/src/app.ts'");
    expect(commands[0]).toContain('cat -- "$target"');
  });

  it('escapes a branch payload in log', async () => {
    queue(LOG_OUT);

    await executeTeamTool('git_read', { action: 'log', branch: EVIL }, ctx());

    const cmd = vi.mocked(execRemoteCommand).mock.calls.at(-1)![1];
    // WR-07: pinned literal. Options precede `--end-of-options`; the branch follows it.
    expect(cmd).toBe(
      // WR-05 normalizes `limit` through `escapeShellArg`, so the value is quoted. The quote is
      // the point (a limit must never build a shell token), not cosmetic drift.
      "git -C '/srv/repo' -c core.fsmonitor=false --no-pager log -n '20' --format='%x1e%H%x00%h%x00%an%x00%ad%x00%s' " +
        "--date=iso --end-of-options ''\\''; rm -rf /; echo '\\'''"
    );
  });

  it('escapes a base payload in diff_summary — the range is one escaped argument', async () => {
    queue('<sha>\n', LOG_OUT, '3\t1\tsrc/app.ts\n', 'M\tsrc/app.ts\n');

    await executeTeamTool(
      'git_read',
      { action: 'diff_summary', base: EVIL, target: 'main' },
      ctx()
    );

    const calls = vi.mocked(execRemoteCommand).mock.calls;
    expect(calls).toHaveLength(4);
    // Third call is `diff --numstat <range>`.
    expect(calls.at(-2)![1]).toBe(
      "git -C '/srv/repo' -c core.fsmonitor=false --no-pager diff --numstat -z -M --no-ext-diff --no-textconv " +
        "--end-of-options ''\\''; rm -rf /; echo '\\''..main'"
    );
  });

  it('turns a git failure into a GIT_READ_FAILED refusal with the stderr wrapped, never a throw', async () => {
    vi.mocked(execRemoteCommand).mockResolvedValueOnce({
      stdout: '',
      stderr: 'fatal: bad revision',
      exitStatus: 128,
    });

    // `resolves`, never the rejection matcher: a git throw must become a refusal value.
    const promise = executeTeamTool('git_read', { action: 'status' }, ctx());
    await expect(promise).resolves.toBeTypeOf('string');
    const raw = await promise;
    const parsed = JSON.parse(raw);

    // CR-03: infrastructure failure, not an argument mistake — `INVALID_ARGUMENT` sent the
    // model into an endless retry loop instead of surfacing the failure.
    expect(parsed).toMatchObject({ refused: true, code: 'GIT_READ_FAILED' });
    // AIO-READ-05: remote stderr is repo-controlled text on a `role: 'tool'` channel.
    expect(parsed.message).toContain(OPEN);
    expect(parsed.message).toContain(CLOSE);
    expectEnclosed(parsed.message, 'fatal: bad revision');
  });

  // ---------------------------------------------------------------------------------------
  // Block C — confinement: the inputs a prompt-injected reviewer actually tries (CR-01/CR-02,
  // WR-11). These are the security boundary of the phase; Block B only proves shell escaping.
  // ---------------------------------------------------------------------------------------

  it('uses the default branch for an explicitly empty log branch', async () => {
    queue(LOG_OUT);
    const res = JSON.parse(await executeTeamTool('git_read', { action: 'log', branch: '' }, ctx()));
    expect(res.branch).toBe('main');
    expect(vi.mocked(execRemoteCommand).mock.calls[0]![1]).toContain("--end-of-options 'main'");
  });

  it('refuses a non-string log branch without running git', async () => {
    const res = JSON.parse(await executeTeamTool('git_read', { action: 'log', branch: 42 }, ctx()));
    expect(res).toMatchObject({ refused: true, code: 'INVALID_ARGUMENT' });
    expect(execRemoteCommand).not.toHaveBeenCalled();
  });

  it.each(['read_file', 'diff_file'])('%s preserves filename whitespace instead of selecting a different file', async (action) => {
    let currentPath = '';
    vi.mocked(execRemoteCommand).mockImplementation(async (_config, command) => {
      // `read_file` page 1: the binary probe, then the pager pass.
      if (command.includes('od -An -tx1')) return { stdout: '', stderr: '', exitStatus: 1 };
      // The working-tree reader canonicalizes via realpath; diff_file passes a git
      // pathspec. Both must carry the exact bytes of the requested path, whitespace
      // included, or the shell selects a different file.
      const exact =
        command.includes(`realpath -- '/srv/repo/${currentPath}'`) ||
        command.includes(`-- '${currentPath}'`);
      if (command.includes('###TOTAL')) {
        return {
          stdout: `1: ${exact ? 'EXACT-FILE' : 'OTHER-FILE'}\n###TOTAL 1\n`,
          stderr: '###EXIT 0', exitStatus: 0,
        };
      }
      return { stdout: exact ? 'EXACT-FILE' : 'OTHER-FILE', stderr: '', exitStatus: 0 };
    });
    for (const filePath of [' spaced.txt ', 'spaced.txt']) {
      currentPath = filePath;
      const res = JSON.parse(await executeTeamTool('git_read', {
        action, branch: 'main', base: 'main', target: 'feature/x', filePath,
      }, ctx()));
      expect(res[action === 'read_file' ? 'content' : 'diff']).toContain('EXACT-FILE');
      expect(res.filePath).toContain(`\n${filePath}\n`);
    }
  });

  it('refuses a log branch beginning with "-" and never runs git (CR-01)', async () => {
    const res = JSON.parse(
      await executeTeamTool(
        'git_read',
        { action: 'log', branch: '--output=/home/git/.ssh/authorized_keys' },
        ctx()
      )
    );
    expect(res).toMatchObject({ refused: true, code: 'INVALID_ARGUMENT' });
    // The write vector: git must never be handed the argument at all.
    expect(execRemoteCommand).not.toHaveBeenCalled();
  });

  it('refuses a diff base beginning with "-" and never runs git (CR-01)', async () => {
    const res = JSON.parse(
      await executeTeamTool(
        'git_read',
        { action: 'diff_summary', base: '--output=/tmp/x', target: 'main' },
        ctx()
      )
    );
    expect(res).toMatchObject({ refused: true, code: 'INVALID_ARGUMENT' });
    expect(execRemoteCommand).not.toHaveBeenCalled();
  });

  it('refuses a read_file branch beginning with "-" and never runs git (CR-01)', async () => {
    const res = JSON.parse(
      await executeTeamTool(
        'git_read',
        { action: 'read_file', branch: '--output=/tmp/x', filePath: 'README' },
        ctx()
      )
    );
    expect(res).toMatchObject({ refused: true, code: 'INVALID_ARGUMENT' });
    expect(execRemoteCommand).not.toHaveBeenCalled();
  });

  it('refuses a tree branch beginning with "-" and never runs git (CR-01)', async () => {
    const res = JSON.parse(
      await executeTeamTool('git_read', { action: 'tree', branch: '--output=/tmp/x' }, ctx())
    );
    expect(res).toMatchObject({ refused: true, code: 'INVALID_ARGUMENT' });
    expect(execRemoteCommand).not.toHaveBeenCalled();
  });

  it('refuses a read_file path that escapes the repository (CR-02, WR-05)', async () => {
    const res = JSON.parse(
      await executeTeamTool(
        'git_read',
        { action: 'read_file', branch: 'main', filePath: '../../../home/git/.ssh/id_rsa' },
        ctx()
      )
    );
    // WR-05: the model's argument was rejected — an infrastructure code would make it retry.
    expect(res).toMatchObject({ refused: true, code: 'INVALID_ARGUMENT' });
    // The `cat` fallback is the escape hatch; it must never be reached.
    const commands = vi.mocked(execRemoteCommand).mock.calls.map((call) => call[1]);
    expect(commands.some((cmd) => cmd.includes('cat --'))).toBe(false);
  });

  it('refuses a tree dirPath that escapes the repository (CR-02, WR-05)', async () => {
    const res = JSON.parse(
      await executeTeamTool('git_read', { action: 'tree', branch: 'main', dirPath: '../..' }, ctx())
    );
    expect(res).toMatchObject({ refused: true, code: 'INVALID_ARGUMENT' });
    expect(execRemoteCommand).not.toHaveBeenCalled();
  });

  it('refuses a malformed grep pattern as INVALID_ARGUMENT, not infrastructure', async () => {
    // grep is ONE remote call: git's stderr plus the out-of-band exit marker.
    queue({
      stdout: '',
      stderr: "fatal: -e option, 'a[': brackets ([ ]) not balanced\n###EXIT 128",
      exitStatus: 0,
    });

    const res = JSON.parse(
      await executeTeamTool(
        'git_read',
        { action: 'grep', branch: 'main', pattern: 'a[' },
        ctx()
      )
    );

    // GIT_READ_FAILED would make the model retry the same bad pattern forever.
    expect(res).toMatchObject({ refused: true, code: 'INVALID_ARGUMENT' });
  });

  it('refuses a grep path that escapes the repository (CR-02, WR-05)', async () => {
    const res = JSON.parse(
      await executeTeamTool(
        'git_read',
        { action: 'grep', branch: 'main', pattern: 'secret', path: '../../../etc' },
        ctx()
      )
    );
    // Same confinement as `tree`/`read_file`: the model's argument was rejected, so the code
    // is INVALID_ARGUMENT and no remote command runs.
    expect(res).toMatchObject({ refused: true, code: 'INVALID_ARGUMENT' });
    expect(execRemoteCommand).not.toHaveBeenCalled();
  });

  it('a bad branch never triggers a ref lookup: read_file reads only the working tree', async () => {
    // The source (working-tree canonicalize+cat) fails, not a `git cat-file` ref lookup.
    // read_file deliberately ignores `branch`, so a typo cannot select another version.
    queueFailingSource("fatal: invalid object name 'mian'.");

    const res = JSON.parse(
      await executeTeamTool(
        'git_read',
        { action: 'read_file', branch: 'mian', filePath: 'src/app.ts' },
        ctx()
      )
    );
    expect(res).toMatchObject({ refused: true, code: 'GIT_READ_FAILED' });
    const commands = vi.mocked(execRemoteCommand).mock.calls.map((call) => call[1]);
    expect(commands).toHaveLength(2);
    expect(commands.join('\n')).not.toContain('cat-file');
    expect(commands.join('\n')).not.toContain('mian');
  });

  it('reads an untracked working-tree file directly, with no ref fallback pass', async () => {
    // One source: the working tree. Page 1 costs exactly two calls (NUL probe + pager).
    queuePage(['1: export const untracked = 1;'], 1);

    const res = JSON.parse(
      await executeTeamTool(
        'git_read',
        { action: 'read_file', branch: 'main', filePath: 'untracked.ts' },
        ctx()
      )
    );
    expect(res.content).toContain('export const untracked = 1;');
    const commands = vi.mocked(execRemoteCommand).mock.calls.map((call) => call[1]);
    expect(commands).toHaveLength(2);
    const catSnippet = commands.find((cmd) => cmd.includes('cat --'))!;
    expect(catSnippet).toContain("root=$(realpath -- '/srv/repo' && printf /) || exit 1;");
    expect(catSnippet).toContain("target=$(realpath -- '/srv/repo/untracked.ts' && printf /) || exit 1;");
    expect(catSnippet).toContain('case "$target" in "${root%/}/"*) cat -- "$target" ;; *) exit 77 ;; esac');
  });

  it('a ref that deleted a path cannot override the working-tree content', async () => {
    // The owner decision makes the working tree the single source: no `git cat-file`, no
    // "exists on disk, but not in ref" branch, so stale committed bytes never leak in.
    queuePage(['1: current working-tree content'], 1);

    const res = JSON.parse(
      await executeTeamTool(
        'git_read',
        { action: 'read_file', branch: 'feature/x', filePath: 'gone.txt' },
        ctx()
      )
    );
    expect(res.content).toContain('current working-tree content');
    const commands = vi.mocked(execRemoteCommand).mock.calls.map((call) => call[1]);
    expect(commands.join('\n')).not.toContain('cat-file');
    expect(commands.some((cmd) => cmd.includes('cat --'))).toBe(true);
  });

  // ---------------------------------------------------------------------------------------
  // Block D — paging and search (D-01, D-02). `read_file` returns ONE page and says how much
  // is left; `grep` locates code without reading files, and no hits is a success.
  // ---------------------------------------------------------------------------------------

  it('read_file returns one page with a truthful total and a nextOffset', async () => {
    queuePage(['1: line one', '2: line two'], 10);

    const res = JSON.parse(
      await executeTeamTool(
        'git_read',
        { action: 'read_file', branch: 'main', filePath: 'src/app.ts', limit: 2 },
        ctx()
      )
    );

    expect(res).toMatchObject({
      offset: 1,
      limit: 2,
      linesRead: 2,
      totalLines: 10,
      hasMore: true,
      isBinary: false,
      nextOffset: 3,
    });
    expect(res.content).toContain('1: line one');
    // Only the requested page — the whole blob must never come back in one call.
    expect(res.content).not.toContain('3:');
  });

  it('read_file on the last page omits nextOffset', async () => {
    // Page 1 probes for binary content; a later page does not, so this is one remote call.
    queue({ stdout: '9: nine\n10: ten\n###TOTAL 10\n', stderr: '###EXIT 0', exitStatus: 0 });

    const res = JSON.parse(
      await executeTeamTool(
        'git_read',
        { action: 'read_file', branch: 'main', filePath: 'src/app.ts', offset: 9, limit: 2 },
        ctx()
      )
    );

    expect(res).toMatchObject({ offset: 9, linesRead: 2, totalLines: 10, hasMore: false });
    expect(res).not.toHaveProperty('nextOffset');
    expect(vi.mocked(execRemoteCommand).mock.calls).toHaveLength(1);
  });

  it('read_file returns empty content for a binary page instead of dumping bytes', async () => {
    // The page-1 probe exits 0 when a NUL byte is present — no pager pass follows.
    queue({ stdout: '', stderr: '', exitStatus: 0 });

    const res = JSON.parse(
      await executeTeamTool(
        'git_read',
        { action: 'read_file', branch: 'main', filePath: 'logo.png' },
        ctx()
      )
    );

    expect(res).toMatchObject({ isBinary: true, content: '', linesRead: 0, hasMore: false });
    expect(vi.mocked(execRemoteCommand).mock.calls).toHaveLength(1);
  });

  it('grep with no matches returns an empty hit list, not a refusal', async () => {
    // `git grep` exits 1 when nothing matches. That is a successful empty result.
    queue({ stdout: '', stderr: '###EXIT 1\n', exitStatus: 0 });

    const res = JSON.parse(
      await executeTeamTool('git_read', { action: 'grep', pattern: 'nothingMatchesMe' }, ctx())
    );

    expect(res.refused).toBeUndefined();
    expect(res.hits).toEqual([]);
    expect(res.truncated).toBe(false);
    expect(vi.mocked(execRemoteCommand).mock.calls[0]![1]).toContain('--end-of-options');
  });

  it('grep refuses a missing pattern without running git', async () => {
    const res = JSON.parse(await executeTeamTool('git_read', { action: 'grep' }, ctx()));
    expect(res).toMatchObject({ refused: true, code: 'INVALID_ARGUMENT' });
    expect(execRemoteCommand).not.toHaveBeenCalled();
  });

  it('grep refuses a branch beginning with "-" and never runs git (CR-01)', async () => {
    const res = JSON.parse(
      await executeTeamTool(
        'git_read',
        { action: 'grep', pattern: 'x', branch: '--output=/tmp/x' },
        ctx()
      )
    );
    expect(res).toMatchObject({ refused: true, code: 'INVALID_ARGUMENT' });
    expect(execRemoteCommand).not.toHaveBeenCalled();
  });

  // ---------------------------------------------------------------------------------------
  // Block E — explore_repo (43-04 D-03). The second read tier: a remote model reads the repo
  // and returns a capped report. A remote without the CLI must refuse BEFORE any stream opens.
  // ---------------------------------------------------------------------------------------

  it('explore_repo refuses REMOTE_CLAUDE_UNAVAILABLE and never streams when the CLI is absent', async () => {
    queue({ stdout: '', stderr: '', exitStatus: 1 });

    const res = JSON.parse(
      await executeTeamTool('explore_repo', { question: 'luồng đơn hàng ở đâu' }, ctx())
    );

    expect(res).toMatchObject({ refused: true, code: 'REMOTE_CLAUDE_UNAVAILABLE' });
    expect(execRemoteCommandStream).not.toHaveBeenCalled();
    // The probe is the only remote call: no repo read was attempted either.
    expect(vi.mocked(execRemoteCommand).mock.calls).toHaveLength(1);
    expect(vi.mocked(execRemoteCommand).mock.calls[0]![1]).toContain('command -v claude');
  });

  it('explore_repo returns a wrapped, capped report when the remote run succeeds', async () => {
    // Probe exit 0 = the CLI is installed.
    queue({ stdout: '/usr/local/bin/claude\n', stderr: '', exitStatus: 0 });

    let seenCommand = '';
    vi.mocked(execRemoteCommandStream).mockImplementation(
      async (_config, command, _sessionId, onData, onExit) => {
        seenCommand = command;
        onData({
          sessionId: 's',
          stream: 'stdout',
          line: '{"is_error":false,"result":"Điểm vào: src/orders/index.ts:12"}',
        });
        onExit({ sessionId: 's', exitStatus: 0, error: null });
        return async () => {};
      }
    );

    const raw = await executeTeamTool(
      'explore_repo',
      { question: 'luồng đơn hàng đi qua những module nào' },
      ctx()
    );
    const parsed = JSON.parse(raw);

    expect(parsed).toMatchObject({
      action: 'explore_repo',
      systemId: repoSystemId,
      repoPath: '/srv/repo',
      model: 'haiku',
      outcome: 'success',
      truncated: false,
    });
    expect(parsed.report).toContain(OPEN);
    expect(parsed.report).toContain(CLOSE);
    expect(parsed.report).toContain('GIT explore_repo /srv/repo');
    expectEnclosed(parsed.report, 'src/orders/index.ts:12');

    // The command runs in the resolved repo and carries the CLI contract.
    expect(seenCommand).toContain("cd -- '/srv/repo' && claude -p");
    expect(seenCommand).toContain('--allowedTools Read,Grep,Glob');
    expect(seenCommand).toContain('--max-turns 20');
  });

  it('explore_repo refuses INVALID_ARGUMENT for a missing question without touching the remote', async () => {
    const res = JSON.parse(await executeTeamTool('explore_repo', {}, ctx()));

    expect(res).toMatchObject({ refused: true, code: 'INVALID_ARGUMENT' });
    expect(execRemoteCommand).not.toHaveBeenCalled();
    expect(execRemoteCommandStream).not.toHaveBeenCalled();
  });

  it('explore_repo falls back to the default model instead of echoing an unusable id', async () => {
    queue({ stdout: '/usr/local/bin/claude\n', stderr: '', exitStatus: 0 });
    let seenCommand = '';
    vi.mocked(execRemoteCommandStream).mockImplementation(
      async (_config, command, _sessionId, onData, onExit) => {
        seenCommand = command;
        onData({ sessionId: 's', stream: 'stdout', line: '{"is_error":false,"result":"ok"}' });
        onExit({ sessionId: 's', exitStatus: 0, error: null });
        return async () => {};
      }
    );

    const parsed = JSON.parse(
      await executeTeamTool(
        'explore_repo',
        { question: 'x', model: 'bad model; rm -rf /' },
        ctx()
      )
    );

    expect(parsed.model).toBe('haiku');
    expect(seenCommand).not.toContain('rm -rf');
  });

  it('explore_repo falls back when the model id is option-shaped', async () => {
    queue({ stdout: '/usr/local/bin/claude\n', stderr: '', exitStatus: 0 });
    let seenCommand = '';
    vi.mocked(execRemoteCommandStream).mockImplementation(
      async (_config, command, _sessionId, onData, onExit) => {
        seenCommand = command;
        onData({ sessionId: 's', stream: 'stdout', line: '{"is_error":false,"result":"ok"}' });
        onExit({ sessionId: 's', exitStatus: 0, error: null });
        return async () => {};
      }
    );

    const parsed = JSON.parse(
      await executeTeamTool('explore_repo', { question: 'x', model: '--output-format' }, ctx())
    );

    // MODEL_ID_REGEX allows a leading `-`, so the guard is explicit: `--model --output-format`
    // is an option-shaped value, not a model.
    expect(parsed.model).toBe('haiku');
    expect(seenCommand).toContain(`--model 'haiku'`);
  });

  // Review B: git_read used to call execRemoteCommand without the 4th `callId` argument,
  // so Rust registered `local-*` and the Drawer's cancel by model call id returned false.
  // Every action — including fallback probes — must carry the exact model id.
  for (const testCase of WRAP_CASES) {
    it(`${testCase.action} forwards loopCallId to the final execRemoteCommand call`, async () => {
      queue(...testCase.outputs);
      await executeTeamTool(
        'git_read',
        { action: testCase.action, ...testCase.args },
        ctx({ loopCallId: 'call-model-77' })
      );
      const calls = vi.mocked(execRemoteCommand).mock.calls;
      expect(calls.length).toBeGreaterThan(0);
      expect(calls.at(-1)![3]).toBe('call-model-77');
    });
  }

  it('every remote call of read_file fallback path carries loopCallId (review B)', async () => {
    // Simulate the path that used to run extra fallback commands with a dropped id.
    queuePage(['1: export const untracked = 1;'], 1);
    await executeTeamTool(
      'git_read',
      { action: 'read_file', branch: 'main', filePath: 'untracked.ts' },
      ctx({ loopCallId: 'call-model-77' })
    );
    for (const call of vi.mocked(execRemoteCommand).mock.calls) {
      expect(call[3]).toBe('call-model-77');
    }
  });

  it('explore_repo forwards the model call id and never passes a timeout', async () => {
    queue({ stdout: '/usr/local/bin/claude\n', stderr: '', exitStatus: 0 });
    vi.mocked(execRemoteCommandStream).mockImplementation(
      async (_config, _command, _sessionId, onData, onExit) => {
        onData({ sessionId: 's', stream: 'stdout', line: '{"is_error":false,"result":"ok"}' });
        onExit({ sessionId: 's', exitStatus: 0, error: null });
        return async () => {};
      }
    );

    await executeTeamTool(
      'explore_repo',
      { question: 'x', timeoutSeconds: 900 },
      { ...ctx(), loopCallId: 'call-model-77' }
    );
    const deps = vi.mocked(runRemoteExplore).mock.calls.at(-1)?.[3];
    expect(deps?.callId).toBe('call-model-77');
    expect('timeoutMs' in (deps ?? {})).toBe(false);
  });
});
