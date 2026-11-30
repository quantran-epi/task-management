/**
 * Golden-prompt capture harness (Task A, DESIGN Rev 6 §2).
 *
 * Purpose: record the drawer's ORDINARY system prompt for four scope shapes so the adapter
 * refactor can be proven byte-identical (`turnAdapter.golden.test.ts`). This file is committed
 * on purpose: after the refactor the same harness must still produce the same output, and a
 * diff means the adapter changed behaviour.
 *
 * Deterministic inputs only:
 *   - clock pinned with vi.setSystemTime (dayjs() and getTodayDateString() both read it)
 *   - Dexie is fake-indexeddb from tests/setup.ts, seeded identically every run
 *   - conventions/Graphiti/MCP are stubbed to empty so the fixture holds only the prompt shape
 *
 * Run (capture or compare):
 *   npx vitest run --config /tmp/vitest-shim/foreign-form.config.mts \
 *     tests/ai/__fixtures__/drawerPromptHarness.test.ts
 * With CAPTURE_DRAWER_PROMPT=1 the run writes drawerPrompt.golden.ts.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import fs from 'node:fs';
import path from 'node:path';
import { AIChatDrawer } from '../../../src/components/ai/AIChatDrawer';
import { TaskPlannerDatabase } from '../../../src/db';
import { createChatTab, setActiveTab } from '../../../src/db/repositories/chatTabRepo';
import { useLayoutStore } from '../../../src/workbench/store/layoutStore';
import * as nineRouterTokenService from '../../../src/services/ai/nineRouterTokenService';
import * as nineRouterClient from '../../../src/services/ai/nineRouterClient';
import * as conventionService from '../../../src/services/conventionService';
import * as graphitiRules from '../../../src/services/ai/graphitiRules';
import * as mcpClient from '../../../src/services/ai/mcpClient';
import { setGroundedTurnTestHooks, clearGroundedTurnTestHooks } from '../../../src/services/ai/groundedTurnDeps';

vi.mock('../../../src/utils/pptxExport', () => ({ exportPresentationAsFile: vi.fn() }));

export const GOLDEN_CLOCK = {
  iso: '2026-01-15T09:30:00',
  todayStr: '2026-01-15',
  weekday: 'Thursday',
  time: '09:30',
} as const;

const TASK_ID = '11111111-1111-4111-8111-111111111111';
const CR_ID = '22222222-2222-4222-8222-222222222222';
const REMOTE_SSH_ID = 'golden-ssh-config';
const REMOTE_REPO = '/srv/golden-repo';
const REMOTE_BRANCH = 'main';
const SCOPE_KEYS = {
  task: `task:${TASK_ID}`,
  cr: `cr:${CR_ID}`,
  global: 'global',
  remote: `remote:${REMOTE_SSH_ID}`,
} as const;

export type GoldenCase = {
  name: 'task' | 'cr' | 'global' | 'global-standalone' | 'remote';
  systemMessages: Array<{ role: string; content: string }>;
  toolNames: string[];
};

export type GoldenFixture = {
  sourceCommit: string;
  clock: typeof GOLDEN_CLOCK;
  cases: GoldenCase[];
};

let db: TaskPlannerDatabase;
let payloads: any[];

const submit = (text: string) => {
  fireEvent.change(screen.getByLabelText('Nội dung tin nhắn trò chuyện AI'), {
    target: { value: text },
  });
  const send = screen.queryByLabelText('Gửi tin nhắn');
  if (send) fireEvent.click(send);
};

/** Seed everything the prompt builder reads. Identical for every case and every run. */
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
  name: GoldenCase['name'];
  scope: { type: 'task' | 'cr' | 'global' | 'remote'; id?: string; title?: string };
  scopeKey: string;
  standalone?: boolean;
  remote?: boolean;
  prompt: string;
}> = [
  { name: 'task', scope: { type: 'task', id: TASK_ID, title: 'Golden Task' }, scopeKey: SCOPE_KEYS.task, prompt: 'Tóm tắt task này' },
  { name: 'cr', scope: { type: 'cr', id: CR_ID, title: 'Golden Change Request' }, scopeKey: SCOPE_KEYS.cr, prompt: 'Tóm tắt CR này' },
  { name: 'global', scope: { type: 'global' }, scopeKey: SCOPE_KEYS.global, prompt: 'Chào bạn' },
  { name: 'global-standalone', scope: { type: 'global' }, scopeKey: SCOPE_KEYS.global, standalone: true, prompt: 'Chào bạn' },
  { name: 'remote', scope: { type: 'remote', id: REMOTE_SSH_ID, title: 'Golden Remote' }, scopeKey: SCOPE_KEYS.remote, remote: true, prompt: 'Đọc file chính' },
];

describe('drawer golden prompt capture', () => {
  beforeEach(async () => {
    // Fake ONLY Date: Dexie transactions schedule on setTimeout, and freezing those makes
    // its micro-task orchestration deadlock (TransactionInactiveError). The prompt reads the
    // clock through dayjs()/getTodayDateString(), so Date is the only thing that must be pinned.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(GOLDEN_CLOCK.iso));

    payloads = [];
    clearGroundedTurnTestHooks();
    setGroundedTurnTestHooks({
      runGroundedTurn: async (input) => ({ kind: 'operational', routedQuery: input.query }),
    });

    // Every dynamic prompt fragment is pinned empty so the fixture captures prompt SHAPE only:
    // real conventions/Graphiti bytes belong to their own suites, not this golden.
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
    vi.spyOn(nineRouterTokenService, 'fetchAvailableModels').mockResolvedValue(['gpt-4o']);
    vi.spyOn(nineRouterClient, 'streamChatEvents').mockImplementation(((options: any) => {
      payloads.push(options.payload);
      return (async function* () {
        yield { type: 'text' as const, delta: 'golden answer' };
      })();
    }) as never);
    vi.spyOn(nineRouterClient, 'streamChatCompletion').mockImplementation((() =>
      (async function* () {
        /* no tokens */
      })()) as never);

    db = new TaskPlannerDatabase(`golden-prompt-${Date.now()}-${Math.random()}`);
    await db.open();
    await seedDb(db);
    useLayoutStore.setState({
      activeRemoteConfigId: null,
      activeRemoteRepoPath: '',
      activeRemoteBranch: '',
    });
  });

  afterEach(async () => {
    cleanup();
    clearGroundedTurnTestHooks();
    vi.useRealTimers();
    vi.restoreAllMocks();
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    db.close();
  });

  async function captureCase(spec: (typeof CASES)[number]): Promise<GoldenCase> {
    payloads = [];
    if (spec.remote) {
      useLayoutStore.setState({
        activeRemoteConfigId: REMOTE_SSH_ID,
        activeRemoteRepoPath: REMOTE_REPO,
        activeRemoteBranch: REMOTE_BRANCH,
      });
    }
    const tab = await createChatTab(
      {
        scopeType: spec.scope.type,
        scopeKey: spec.scopeKey,
        ...(spec.scope.id ? { entityId: spec.scope.id } : {}),
        title: `Golden ${spec.name}`,
      },
      db
    );
    await setActiveTab(spec.scopeKey, tab.id, db);

    const view = render(
      <AIChatDrawer
        open
        onClose={() => {}}
        db={db}
        activeScope={spec.scope}
        {...(spec.standalone ? { isStandaloneChat: true } : {})}
      />
    );
    submit(spec.prompt);
    await waitFor(() => expect(payloads.length).toBeGreaterThan(0), { timeout: 10000 });

    const payload = payloads[0];
    const result: GoldenCase = {
      name: spec.name,
      systemMessages: (payload.messages as Array<{ role: string; content: string }>)
        .filter((m) => m.role === 'system')
        .map((m) => ({ role: m.role, content: m.content })),
      toolNames: (payload.tools as Array<{ function: { name: string } }>)
        .map((t) => t.function.name)
        .sort(),
    };
    view.unmount();
    useLayoutStore.setState({
      activeRemoteConfigId: null,
      activeRemoteRepoPath: '',
      activeRemoteBranch: '',
    });
    return result;
  }

  it('runs the conventions resolvers for global but never for standalone (Rev 8d)', async () => {
    const globalConvs = vi.mocked(conventionService.getGlobalConventions);
    const repoConvs = vi.mocked(conventionService.loadMultiRepoConventions);

    globalConvs.mockClear();
    repoConvs.mockClear();
    await captureCase(CASES.find((c) => c.name === 'global')!);
    expect(globalConvs).toHaveBeenCalled();
    expect(globalConvs.mock.calls.length).toBeGreaterThan(0);

    globalConvs.mockClear();
    repoConvs.mockClear();
    await captureCase(CASES.find((c) => c.name === 'global-standalone')!);
    // Standalone must not touch either conventions source: the resolver is skipped entirely.
    expect(globalConvs).not.toHaveBeenCalled();
    expect(repoConvs).not.toHaveBeenCalled();
  });

  it('captures or matches the five drawer prompt shapes', async () => {
    const cases: GoldenCase[] = [];
    for (const spec of CASES) cases.push(await captureCase(spec));

    const fixturePath = path.join(__dirname, 'drawerPrompt.golden.ts');
    const wantCapture = process.env.CAPTURE_DRAWER_PROMPT === '1';

    if (wantCapture) {
      const sourceCommit = process.env.GOLDEN_SOURCE_COMMIT ?? 'unknown';
      const fixture: GoldenFixture = { sourceCommit, clock: GOLDEN_CLOCK, cases };
      const body =
        `/** GENERATED by drawerPromptHarness.test.ts — do not edit by hand.\n` +
        ` * Source commit: ${sourceCommit} (captured BEFORE the turnAdapter refactor).\n` +
        ` * Regenerate: CAPTURE_DRAWER_PROMPT=1 GOLDEN_SOURCE_COMMIT=<sha> npx vitest run <this file>\n` +
        ` */\n` +
        `import type { GoldenFixture } from './drawerPromptHarness.test';\n\n` +
        `export const GOLDEN_CLOCK = ${JSON.stringify(GOLDEN_CLOCK, null, 2)} as const;\n\n` +
        `export const DRAWER_PROMPT_GOLDEN: GoldenFixture = ${JSON.stringify(fixture, null, 2)};\n`;
      fs.writeFileSync(fixturePath, body, 'utf8');
      // eslint-disable-next-line no-console
      console.log(`[golden] wrote ${fixturePath} (${cases.length} cases)`);
      return;
    }

    if (!fs.existsSync(fixturePath)) {
      throw new Error(
        `Missing ${fixturePath}. Run with CAPTURE_DRAWER_PROMPT=1 GOLDEN_SOURCE_COMMIT=<sha> first.`
      );
    }
    const existing = (await import(/* @vite-ignore */ fixturePath)) as {
      DRAWER_PROMPT_GOLDEN: GoldenFixture;
    };
    expect(existing.DRAWER_PROMPT_GOLDEN.cases).toEqual(cases);
  });
});
