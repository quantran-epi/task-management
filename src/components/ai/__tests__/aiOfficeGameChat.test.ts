import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../../services/ai/oracleSqlclService', () => ({
  getOracleToolConfig: vi.fn(async () => ({ sshConfigId: 'ssh-main', connectionString: 'oracle://main1' })),
}));
vi.mock('../../../services/ai/sshFsToolService', () => ({
  getSshFsToolConfig: vi.fn(async () => ({ sshConfigId: 'ssh-main' })),
}));
vi.mock('../../../services/ai/nineRouterTokenService', () => ({
  getNineRouterApiKey: vi.fn(async () => 'real-key'),
  getNineRouterConfig: vi.fn(async () => ({
    endpoint: 'http://localhost:20128', defaultModel: 'gpt-4o', charLimit: 12000, contextWindowTokens: 200000,
  })),
}));
const loop = vi.hoisted(() => vi.fn(async (_options?: any) => ({
  fullResponse: 'ok', cleanResponse: '**main1** có schema', messages: [], tokenUsage: {}, generatedFiles: [], truncated: false, loopLimitReached: false,
})));
vi.mock('../../../services/ai/aiOrchestratorLoop', () => ({ runAiOrchestratorLoop: loop }));
const cancelToolCall = vi.hoisted(() => vi.fn(async (_callId: string) => true));
vi.mock('../../../services/sshService', () => ({ cancelToolCall }));
const saveMessage = vi.hoisted(() => vi.fn(async () => ({ id: 'no-op' } as any)));
vi.mock('../../../db/repositories/chatRepo', () => ({ saveMessage }));

import {
  GAME_CHAT_KEY,
  gameCapabilities,
  gameCapabilityPrompt,
  gameTurnHolder,
  gameToolsForTurn,
  prepareGameChatTurn,
} from '../aiOfficeGameChat';
import { createTabTurnRegistry } from '../runtime/tabRuntimes';
import { resetSharedRegistry, awaitRetiredRegistries } from '../runtime/conversationRuntimeRegistry';

const db = {} as Parameters<typeof gameCapabilities>[0];

/** A turn through the registry, the same way the modal runs it. */
async function runGameTurn(
  registry: ReturnType<typeof createTabTurnRegistry>,
  text: string,
  ctx: Omit<Parameters<typeof prepareGameChatTurn>[1], 'lastUserText'>,
  clientTurnId = 't1'
): Promise<string> {
  const prepared = prepareGameChatTurn(db, { ...ctx, lastUserText: text }, clientTurnId);
  const outcome = await registry.submit(GAME_CHAT_KEY, prepared.prepare, {
    createDeps: () => prepared.deps,
    viewId: 'test-view',
    clientTurnId,
  });
  return prepared.parseOutcome(outcome);
}

const baseCtx = {
  history: [] as Array<{ role: 'user' | 'agent'; text: string }>,
  recipients: [{ id: 'a1', name: 'An', role: 'dev' }],
  channel: 'a1',
  roster: [] as never[],
  conversationId: 'ai-office-game',
};

describe('AI Office game chat capability', () => {
  it('prompt nói rõ Oracle/SSH thật, không phủ nhận capability', async () => {
    const capability = await gameCapabilities(db);
    expect(capability).toEqual({ oracleReady: true, sshReady: true });
    const prompt = gameCapabilityPrompt(capability);
    expect(prompt).toContain('oracle_list_connections / oracle_query / oracle_describe là tools thật');
    expect(prompt).toContain('main1');
    expect(prompt).not.toContain('không có credentials');
    const none = gameCapabilityPrompt({ oracleReady: false, sshReady: false });
    expect(none).toContain('Chưa cấu hình kết nối Oracle');
  });

  it('tool payload dùng chung gate của drawer thường (full list + Oracle)', async () => {
    const capability = await gameCapabilities(db);
    const names = gameToolsForTurn(capability).map((tool) => tool.function.name);
    expect(names).toContain('oracle_query');
    expect(names).toContain('oracle_describe');
    expect(names).toContain('oracle_list_connections');
    expect(names).toContain('query_tasks');
    expect(names).toContain('get_item_details');
    expect(names).toContain('query_notes');
    expect(names.length).toBeGreaterThan(30);
  });

  afterEach(async () => {
    resetSharedRegistry('app-exit');
    await awaitRetiredRegistries();
  });

  it('turn đi qua engine loop thật với system prompt + tools, history role assistant', async () => {
    const registry = createTabTurnRegistry(() => {
      throw new Error('game passes createDeps');
    });
    await runGameTurn(registry, 'có kết nối main1 không?', {
      ...baseCtx,
      history: [{ role: 'agent', text: 'chào' }],
    });
    const options = loop.mock.calls.at(-1)?.[0];
    const messages = options?.messages as Array<{ role: string; content: string }>;
    expect(messages[0]?.role).toBe('system');
    expect(messages[0]?.content).toContain('oracle_query');
    expect(messages).toContainEqual({ role: 'assistant', content: 'chào' });
    expect(options?.tools.some((tool: { function: { name: string } }) => tool.function.name === 'oracle_query')).toBe(true);
    expect(typeof options?.onMutationCheck).toBe('function');
    expect(options?.autoApprove).toBeUndefined();
  });

  it('mutation tool đi approval chung, không bị deny cứng; resolve xong thì tiếp tục', async () => {
    const approvals: string[] = [];
    const checks: any[] = [];
    loop.mockImplementationOnce(async (options: any) => {
      const check = await options.onMutationCheck('create_task', { title: 'x' });
      checks.push(check);
      return { fullResponse: 'đã tạo', cleanResponse: 'đã tạo', messages: [], tokenUsage: {}, generatedFiles: [], truncated: false, loopLimitReached: false };
    });
    const registry = createTabTurnRegistry(() => {
      throw new Error('game passes createDeps');
    });
    const prepared = prepareGameChatTurn(db, { ...baseCtx, lastUserText: 'tạo task' }, 'approve-1');
    const started = registry.submit(GAME_CHAT_KEY, prepared.prepare, {
      createDeps: () => prepared.deps,
      viewId: 'test-view',
      clientTurnId: 'approve-1',
    });
    await vi.waitFor(() => expect(registry.getViewState(GAME_CHAT_KEY)?.pendingApproval?.toolName).toBe('create_task'));
    approvals.push(registry.getViewState(GAME_CHAT_KEY)!.pendingApproval!.toolName);
    expect(checks).toEqual([]);
    registry.peek(GAME_CHAT_KEY)?.resolveApproval(true);
    const outcome = await started;
    expect(prepared.parseOutcome(outcome)).toBe('đã tạo');
    expect(checks).toEqual([{ proceed: true }]);
    expect(saveMessage).not.toHaveBeenCalled();
  });

  it('component render tên agent + markdown pipeline, không in id thô', () => {
    const source = readFileSync('src/components/ai/AIOfficeGame.tsx', 'utf8');
    expect(source).toContain("import { MarkdownContentRenderer } from './ChatMessageBubble'");
    expect(source).toContain('<MarkdownContentRenderer content={message.text} />');
    expect(source).toContain('chatAuthor(message.agentId)');
    expect(source).not.toContain("{message.agentId ?? 'Văn phòng'}");
    expect(source).not.toContain('createGameChatTurn(');
    expect(source).not.toContain('chatApproval');
    expect(source).not.toContain('gameChatRef');
    // R2-M1: layout signal only — the modal must not subscribe to per-token streaming text.
    expect(source).toContain('getUiSignal(GAME_CHAT_KEY)');
    expect(source).not.toContain('getViewState(GAME_CHAT_KEY)');
    expect(source).not.toContain('EMPTY_VIEW_STATE');
    expect(source).toContain('registry.abort(GAME_CHAT_KEY');
    expect(source).not.toContain('streamChatCompletion({');
  });

  it('hai lượt liên tiếp dùng đúng roster của lượt mình (holder module-scoped)', async () => {
    const seen: string[] = [];
    loop.mockImplementation(async (options: any) => {
      const result = await options.executeToolFn('office_roster', {}, db, new AbortController().signal, {}, 'call-1');
      seen.push(String(result));
      return { fullResponse: 'ok', cleanResponse: 'ok', messages: [], tokenUsage: {}, generatedFiles: [], truncated: false, loopLimitReached: false };
    });
    const registry = createTabTurnRegistry(() => {
      throw new Error('game passes createDeps');
    });
    const rosterA = [{ id: 'a1', name: 'An', role: 'dev', state: 'idle' as const, queue: 0 }];
    const rosterB = [{ id: 'a2', name: 'Bình', role: 'qa', state: 'working' as const, queue: 2 }];

    await runGameTurn(registry, 'one', { ...baseCtx, roster: rosterA }, 'r1');
    // No component remount in between: the second turn is a pure registry submit.
    await runGameTurn(registry, 'two', { ...baseCtx, roster: rosterB }, 'r2');

    expect(JSON.parse(seen[0]!).agents[0].id).toBe('a1');
    expect(JSON.parse(seen[1]!).agents[0].id).toBe('a2');
    expect(seen.some((entry) => entry.includes('GAME_TURN_CONTEXT_MISSING'))).toBe(false);
  });

  it('hai createGameTurnDeps qua prepare dùng chung một module holder', () => {
    const first = prepareGameChatTurn(db, { ...baseCtx, lastUserText: 'x' }, 'h1');
    const second = prepareGameChatTurn(db, { ...baseCtx, lastUserText: 'y' }, 'h2');
    expect(first.deps).not.toBe(second.deps);
    expect(typeof gameTurnHolder.set).toBe('function');
    gameTurnHolder.set({ ...baseCtx, lastUserText: 'set-by-test' });
    expect(gameTurnHolder.current?.lastUserText).toBe('set-by-test');
  });

  it('Stop huỷ tool đang chạy theo call id thật, kể cả khi host có hook (D-M1/R2-H1)', async () => {
    cancelToolCall.mockClear();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    loop.mockImplementationOnce(async (options: any) => {
      // The real loop reports each model tool call; the game keeps its own id index.
      options.onToolCall({ id: 'call-oracle-1', name: 'oracle_query', args: { sql: 'select 1' } });
      await gate;
      return {
        fullResponse: 'ok', cleanResponse: 'ok', messages: [], tokenUsage: {},
        generatedFiles: [], truncated: false, loopLimitReached: false,
      };
    });
    const registry = createTabTurnRegistry(() => {
      throw new Error('game passes createDeps');
    });
    // Mirror production: AIOfficeGame always passes a hook (for the conflict banner). It must
    // compose with the tracker, never replace it (R2-H1).
    const forwarded = vi.fn();
    const prepared = prepareGameChatTurn(db, { ...baseCtx, lastUserText: 'query oracle' }, 'abort-1', {
      onToolEvent: forwarded,
    });
    void registry
      .submit(GAME_CHAT_KEY, prepared.prepare, {
        createDeps: () => prepared.deps,
        viewId: 'test-view',
        clientTurnId: 'abort-1',
      })
      .catch(() => {});

    await vi.waitFor(() => expect(registry.getViewState(GAME_CHAT_KEY)?.toolEvents.length).toBe(1));
    expect(registry.peek(GAME_CHAT_KEY)?.getStatus()).toBe('tool');
    expect(forwarded).toHaveBeenCalledWith(expect.objectContaining({ id: 'call-oracle-1', phase: 'call' }));
    expect(cancelToolCall).not.toHaveBeenCalled();

    registry.abort(GAME_CHAT_KEY, 'user-stop');
    release();

    await vi.waitFor(() => expect(cancelToolCall).toHaveBeenCalledWith('call-oracle-1'));
  });

  it('releaseView không abort; registry.abort mới dừng lượt', async () => {
    loop.mockImplementation(() => new Promise(() => {}) as never);
    const registry = createTabTurnRegistry(() => {
      throw new Error('game passes createDeps');
    });
    const prepared = prepareGameChatTurn(db, { ...baseCtx, lastUserText: 'treo' }, 'v1');
    // The loop never settles; abort is authoritative for the runtime regardless (37.1).
    void registry.submit(GAME_CHAT_KEY, prepared.prepare, {
      createDeps: () => prepared.deps,
      viewId: 'game-modal',
      clientTurnId: 'v1',
    }).catch(() => {});
    await vi.waitFor(() => expect(registry.peek(GAME_CHAT_KEY)?.isRunning()).toBe(true));
    registry.releaseView(GAME_CHAT_KEY, 'game-modal');
    expect(registry.peek(GAME_CHAT_KEY)?.isRunning()).toBe(true);
    registry.abort(GAME_CHAT_KEY, 'user-stop');
    expect(registry.peek(GAME_CHAT_KEY)?.getStatus()).toBe('aborted');
    expect(registry.peek(GAME_CHAT_KEY)?.isRunning()).toBe(false);
  });

  it('markdown pipeline dùng chung renderSafeMarkdown, render được heading/bold', async () => {
    const { renderSafeMarkdown } = await import('../../../utils/markdown');
    const html = renderSafeMarkdown('### main1\n**schema** sẵn');
    expect(html).toContain('<h3>main1</h3>');
    expect(html).toContain('<strong>schema</strong>');
  });

  it('CSS bubble có width/wrapping và phân biệt user/agent', () => {
    const css = readFileSync('src/components/ai/aiOfficeGame.css', 'utf8');
    expect(css).toContain('max-width: min(88%, 440px)');
    expect(css).toContain('overflow-wrap: anywhere');
    expect(css).toContain('.ai-office-game__chat-msg.user { align-self: flex-end');
    expect(css).toContain('.ai-office-game__chat-msg.agent { align-self: flex-start');
  });

  it('approval card dùng token có thật và đủ tương phản ở cả 2 theme (B1/M5)', () => {
    const css = readFileSync('src/components/ai/aiOfficeGame.css', 'utf8');
    // `--warning-bg` was never defined; a hardcoded #fffbe6 kept light-mode text unreadable in dark.
    expect(css).not.toContain('--warning-bg');
    expect(css).not.toContain('#fffbe6');
    expect(css).toContain('.ai-office-game__status.blocked { color: var(--danger');
    expect(css).toContain('color: var(--fg-strong');
    expect(css).toContain('.ai-office-game__chat-actions .ai-office-game__chat-stop');
  });
});
