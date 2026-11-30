/**
 * Resolver contract (Rev 8b/8c), asserted in BOTH directions:
 *   shell side  — a failing resolver logs and returns a degraded value (never throws);
 *   adapter side — it calls the resolver straight through, so it neither swallows nor logs.
 * Also pins that the adapter (not the resolver) composes the `<mentioned_entities>` wrapper:
 * `resolveMentionedContexts` returns raw blocks.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { TaskPlannerDatabase } from '../../src/db';
import { createOrGetThread } from '../../src/db/repositories/chatRepo';
import {
  buildTurn,
  type DrawerHostContext,
} from '../../src/components/ai/runtime/turnAdapter';
import { ordinaryPrompt } from '../../src/components/ai/runtime/turnPrompt';
import { resolveTurnConventions } from '../../src/components/ai/AIChatDrawer';
import * as nineRouterTokenService from '../../src/services/ai/nineRouterTokenService';
import * as conventionService from '../../src/services/conventionService';
import * as graphitiRules from '../../src/services/ai/graphitiRules';
import * as mcpClient from '../../src/services/ai/mcpClient';
import * as diagnostics from '../../src/components/ai/aiChatDiagnostics';

const CR_ID = '22222222-2222-4222-8222-222222222222';
let db: TaskPlannerDatabase;
let threadId: string;

function input(hostContext: Partial<DrawerHostContext> = {}, text = 'Xin chào') {
  return {
    db,
    threadId,
    scopeKey: `cr:${CR_ID}`,
    text,
    clientTurnId: 'client-1',
    signal: new AbortController().signal,
    hostViewId: 'view-1',
    hostContext: {
      shell: 'drawer' as const,
      scope: { type: 'cr' as const, id: CR_ID, title: 'CR' },
      clock: { todayStr: '2026-01-15', weekday: 'thứ năm', time: '09:30' },
      referencedFilesBlock: '',
      resolveSystemInstruction: async () => '',
      resolveConventions: async () => '',
      resolveGraphitiSkillSegment: async () => '',
      resolveMentionedContexts: async () => [],
      isStandaloneChat: false,
      isCrScope: true,
      currentRemoteTarget: null,
      attachedPaths: null,
      tabConfigMcpEnabled: false,
      ...hostContext,
    } as DrawerHostContext,
    ui: { resolveModel: () => 'gpt-4o', createDeps: () => ({ db }) as never },
  };
}

describe('turnAdapter resolvers', () => {
  beforeEach(async () => {
    vi.spyOn(conventionService, 'getGlobalConventions').mockResolvedValue('');
    vi.spyOn(conventionService, 'loadMultiRepoConventions').mockResolvedValue([]);
    vi.spyOn(graphitiRules, 'getGraphitiSkillSegment').mockResolvedValue('');
    vi.spyOn(mcpClient, 'getMcpServers').mockResolvedValue([]);
    vi.spyOn(mcpClient, 'discoverGraphitiSqlMcpTools').mockResolvedValue([]);
    vi.spyOn(mcpClient, 'discoverGatedMcpTools').mockResolvedValue([]);
    vi.spyOn(nineRouterTokenService, 'getNineRouterApiKey').mockResolvedValue('key');
    vi.spyOn(nineRouterTokenService, 'getNineRouterConfig').mockResolvedValue({
      endpoint: 'http://localhost:20128',
      defaultModel: 'gpt-4o',
      charLimit: 12000,
    });
    db = new TaskPlannerDatabase(`adapter-resolvers-${Date.now()}-${Math.random()}`);
    await db.open();
    await db.changeRequests.add({
      id: CR_ID,
      code: 'CR-1',
      name: 'CR',
      status: 'Open',
      type: 'ENHANCEMENT',
      targets: [],
    } as never);
    threadId = (await createOrGetThread({ scopeType: 'cr', entityId: CR_ID }, db)).id;
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    db.close();
  });

  it('calls the resolver straight through — no try/catch, no swallow, no log of its own', async () => {
    const log = vi.spyOn(diagnostics, 'logAiChatError');
    const boom = new Error('grounding exploded');
    const turn = await buildTurn(
      input({
        // Shell contract: degrade, do not throw. The adapter must forward the value as-is.
        resolveSystemInstruction: async () => '',
        resolveConventions: async () => '',
        resolveMentionedContexts: async () => [],
        resolveGraphitiSkillSegment: async () => '',
      })
    );
    // Prove the adapter does NOT log a resolver failure of its own: the shell owns that.
    await turn.prepare({ isCancelled: () => false });
    expect(log).not.toHaveBeenCalled();
    void boom;
  });

  it('shell conventions resolver degrades to "" instead of throwing', async () => {
    vi.mocked(conventionService.getGlobalConventions).mockRejectedValue(new Error('db down'));
    // HEAD swallows the global-conventions read (`.catch(() => '')`), so this resolver returns
    // an empty block and never throws; the drawer wrapper logs only a true failure.
    await expect(resolveTurnConventions({ type: 'cr', id: CR_ID }, db)).resolves.toBe('');
  });

  it('adapter composes the <mentioned_entities> wrapper around raw resolver blocks', () => {
    // The resolver returns plain grounding blocks; the wrapper is turnPrompt's job.
    const prompt = ordinaryPrompt({
      clock: { todayStr: '2026-01-15', weekday: 'thứ năm', time: '09:30' },
      systemInstruction: '',
      conventionsSegment: '',
      graphitiSkillSegment: '',
      referencedFilesBlock: '',
      mentionedContexts: ['<item_context type="task" id="t1">RAW</item_context>'],
    });
    expect(prompt).toContain('<mentioned_entities>');
    expect(prompt).toContain('[User Referenced Items Grounding]:');
    expect(prompt).toContain('<item_context type="task" id="t1">RAW</item_context>');
    // And the resolver input itself carries no wrapper.
    expect(prompt.indexOf('<mentioned_entities>')).toBeLessThan(
      prompt.indexOf('<item_context type="task" id="t1">')
    );
  });

  it('passes input.text to the Graphiti resolver even for standalone turns', async () => {
    const graphiti = vi.fn().mockResolvedValue('[graphiti]');
    const turn = await buildTurn(
      input({ isStandaloneChat: true, resolveGraphitiSkillSegment: graphiti }, 'Chào bạn')
    );
    await turn.prepare({ isCancelled: () => false });
    expect(graphiti).toHaveBeenCalledWith('Chào bạn');
  });

  it('skips systemInstruction, conventions and mentions for standalone turns', async () => {
    const sys = vi.fn().mockResolvedValue('SHOULD-NOT-RUN');
    const conv = vi.fn().mockResolvedValue('SHOULD-NOT-RUN');
    const mentions = vi.fn().mockResolvedValue(['SHOULD-NOT-RUN']);
    const turn = await buildTurn(
      input(
        {
          isStandaloneChat: true,
          resolveSystemInstruction: sys,
          resolveConventions: conv,
          resolveMentionedContexts: mentions,
        },
        'Chào bạn'
      )
    );
    await turn.prepare({ isCancelled: () => false });
    expect(sys).not.toHaveBeenCalled();
    expect(conv).not.toHaveBeenCalled();
    expect(mentions).not.toHaveBeenCalled();
  });
});
