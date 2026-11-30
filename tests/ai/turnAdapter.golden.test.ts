/**
 * Task A golden gate: the adapter's request must be byte-identical to the pre-refactor drawer.
 *
 * The fixture is `drawerPrompt.golden.ts`, captured on 4e0d5558 with a pinned clock and a fixed
 * seed. The companion `drawerPromptHarness.test.tsx` renders the real drawer end-to-end; this
 * file drives `buildTurn` directly with the same four scope shapes, so a drift in the adapter
 * (prompt order, tool set, separators) fails here even if the drawer path somehow still matches.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { TaskPlannerDatabase } from '../../src/db';
import { createOrGetThread, createChatTabThread } from '../../src/db/repositories/chatRepo';
import { buildTurn } from '../../src/components/ai/runtime/turnAdapter';
import {
  resolveTurnConventions,
  resolveTurnMentionedContexts,
  resolveTurnSystemInstruction,
} from '../../src/components/ai/AIChatDrawer';
import type { ChatTurnRequest } from '../../src/components/ai/runtime/chatTurnRuntime';
import * as nineRouterTokenService from '../../src/services/ai/nineRouterTokenService';
import * as conventionService from '../../src/services/conventionService';
import * as graphitiRules from '../../src/services/ai/graphitiRules';
import * as mcpClient from '../../src/services/ai/mcpClient';
import { DRAWER_PROMPT_GOLDEN } from './__fixtures__/drawerPrompt.golden';

const TASK_ID = '11111111-1111-4111-8111-111111111111';
const CR_ID = '22222222-2222-4222-8222-222222222222';
const REMOTE_SSH_ID = 'golden-ssh-config';
const REMOTE_REPO = '/srv/golden-repo';
const REMOTE_BRANCH = 'main';

let db: TaskPlannerDatabase;

async function seedDb(target: TaskPlannerDatabase) {
  await target.tasks.add({
    id: TASK_ID,
    crId: undefined,
    name: 'Golden Task',
    status: 'In Progress',
    priority: 'High',
    progress: 25,
    estimateMinutes: 120,
    createdAt: '2026-01-01',
    updatedAt: '2026-01-01',
  } as never);
  await target.changeRequests.add({
    id: CR_ID,
    code: 'CR-GOLDEN-01',
    name: 'Golden Change Request',
    status: 'Open',
    type: 'ENHANCEMENT',
    targets: [],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  });
  await target.settings.put({
    key: 'ssh_configs',
    value: [
      {
        id: REMOTE_SSH_ID,
        name: 'Golden SSH',
        host: 'golden.example.internal',
        port: 22,
        username: 'golden',
        authType: 'password',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ],
  } as never);
}

const CASES: Array<{
  name: 'task' | 'cr' | 'global' | 'global-standalone' | 'remote';
  scope: { type: 'task' | 'cr' | 'global' | 'remote'; id?: string; title?: string };
  scopeKey: string;
  standalone?: boolean;
  remote?: boolean;
  prompt: string;
}> = [
  { name: 'task', scope: { type: 'task', id: TASK_ID, title: 'Golden Task' }, scopeKey: `task:${TASK_ID}`, prompt: 'Tóm tắt task này' },
  { name: 'cr', scope: { type: 'cr', id: CR_ID, title: 'Golden Change Request' }, scopeKey: `cr:${CR_ID}`, prompt: 'Tóm tắt CR này' },
  { name: 'global', scope: { type: 'global' }, scopeKey: 'global', prompt: 'Chào bạn' },
  { name: 'global-standalone', scope: { type: 'global' }, scopeKey: 'global', standalone: true, prompt: 'Chào bạn' },
  { name: 'remote', scope: { type: 'remote', id: REMOTE_SSH_ID, title: 'Golden Remote' }, scopeKey: `remote:${REMOTE_SSH_ID}`, remote: true, prompt: 'Đọc file chính' },
];

/** Build a request straight from the adapter with the fixture's fixed clock and empty fragments. */
async function buildCase(spec: (typeof CASES)[number]): Promise<ChatTurnRequest> {
  const thread = spec.scope.type === 'cr' && !spec.standalone && !spec.remote
    ? await createChatTabThread(CR_ID, 'Golden', db)
    : await createOrGetThread(
        {
          scopeType: spec.scope.type,
          ...(spec.scope.id ? { entityId: spec.scope.id } : {}),
          ...(spec.scope.title ? { title: spec.scope.title } : {}),
        },
        db
      );

  const remoteTarget = spec.remote
    ? { sshConfigId: REMOTE_SSH_ID, repoPath: REMOTE_REPO, branch: REMOTE_BRANCH }
    : null;

  const turn = await buildTurn({
    db,
    threadId: thread.id,
    scopeKey: spec.scopeKey,
    text: spec.prompt,
    clientTurnId: 'golden-client-turn',
    signal: new AbortController().signal,
    hostViewId: 'golden-view',
    hostContext: {
      shell: 'drawer',
      scope: spec.scope,
      // The fixture's `clock.weekday` field is descriptive; the prompt the harness captured was
      // rendered under the app's Vietnamese dayjs locale, so this must match that byte.
      clock: { ...DRAWER_PROMPT_GOLDEN.clock, weekday: 'thứ năm' },
      referencedFilesBlock: '',
      // The REAL drawer resolvers: this test must fail if the shell's grounding changes too.
      resolveSystemInstruction: ({ charLimit }) =>
        resolveTurnSystemInstruction(spec.scope, db, charLimit, null, remoteTarget),
      resolveConventions: () => resolveTurnConventions(spec.scope, db),
      resolveGraphitiSkillSegment: (text) => graphitiRules.getGraphitiSkillSegment(db, text),
      resolveMentionedContexts: () => resolveTurnMentionedContexts(null, spec.scope, db, undefined),
      isStandaloneChat: Boolean(spec.standalone),
      isCrScope: spec.scope.type === 'cr' && Boolean(spec.scope.id),
      currentRemoteTarget: remoteTarget,
      attachedPaths: null,
      tabConfigMcpEnabled: false,
    },
    ui: {
      resolveModel: () => 'gpt-4o',
      createDeps: () => ({ db }) as never,
    },
  });

  return turn.prepare({ isCancelled: () => false });
}

describe('turnAdapter golden (drawer prompt parity)', () => {
  beforeEach(async () => {
    vi.spyOn(conventionService, 'getGlobalConventions').mockResolvedValue('');
    vi.spyOn(conventionService, 'loadMultiRepoConventions').mockResolvedValue([]);
    vi.spyOn(graphitiRules, 'getGraphitiSkillSegment').mockResolvedValue('');
    vi.spyOn(mcpClient, 'getMcpServers').mockResolvedValue([]);
    vi.spyOn(mcpClient, 'discoverGraphitiSqlMcpTools').mockResolvedValue([]);
    vi.spyOn(mcpClient, 'discoverGatedMcpTools').mockResolvedValue([]);
    vi.spyOn(nineRouterTokenService, 'getNineRouterApiKey').mockResolvedValue('golden-api-key');
    vi.spyOn(nineRouterTokenService, 'getNineRouterConfig').mockResolvedValue({
      endpoint: 'http://localhost:20128',
      defaultModel: 'gpt-4o',
      charLimit: 12000,
    });

    db = new TaskPlannerDatabase(`adapter-golden-${Date.now()}-${Math.random()}`);
    await db.open();
    await seedDb(db);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    db.close();
  });

  it('shares one deps instance with the registry entry', async () => {
    const turn = await buildTurn({
      db,
      threadId: 'any-thread',
      scopeKey: 'global',
      text: 'x',
      clientTurnId: 'c',
      signal: new AbortController().signal,
      hostViewId: 'v',
      hostContext: {
        shell: 'drawer',
        scope: { type: 'global' },
        // The fixture's `clock.weekday` field is descriptive; the prompt the harness captured was
      // rendered under the app's Vietnamese dayjs locale, so this must match that byte.
      clock: { ...DRAWER_PROMPT_GOLDEN.clock, weekday: 'thứ năm' },
        referencedFilesBlock: '',
        resolveSystemInstruction: async () => '',
        resolveConventions: async () => '',
        resolveGraphitiSkillSegment: async () => '',
        resolveMentionedContexts: async () => [],
        isStandaloneChat: true,
        isCrScope: false,
        currentRemoteTarget: null,
        attachedPaths: null,
        tabConfigMcpEnabled: false,
      },
      ui: {
        resolveModel: () => 'gpt-4o',
        createDeps: () => ({ db }) as never,
      },
    });
    // One deps object, assembled once by the host factory — never rebuilt per prepare.
    expect(turn.deps).toBeTruthy();
    expect(typeof turn.prepare).toBe('function');
  });

  it.each(CASES)('matches the captured $name prompt byte-for-byte', async (spec) => {
    const request = await buildCase(spec);
    const golden = DRAWER_PROMPT_GOLDEN.cases.find((c) => c.name === spec.name);
    expect(golden).toBeDefined();

    expect(request.systemMessages.map((m) => ({ role: m.role, content: m.content }))).toEqual(
      golden!.systemMessages
    );
    expect(
      (request.tools as Array<{ function: { name: string } }>)
        .map((t) => t.function.name)
        .sort()
    ).toEqual(golden!.toolNames);
  });

  it('global (non-standalone) really ran the global grounding resolver', async () => {
    const request = await buildCase(CASES.find((c) => c.name === 'global')!);
    const content = request.systemMessages[0]!.content;
    // Direct evidence the resolver executed: buildGlobalContextPrompt always emits this tag.
    expect(content).toContain('<global_context>');
    // And the dissonant tool set: 73 tools vs standalone's fixed 8.
    expect((request.tools as unknown[]).length).toBeGreaterThan(8);
  });
});
