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
// Real DB: the adapter's P1 thread guard and P4 history read IndexedDB, so a `{}` stub cannot
// stand in for it any more. `saveMessage` is the real repo (also DLP-gated now).
import { TaskPlannerDatabase } from '../../../db';
import { createOrGetThread } from '../../../db/repositories/chatRepo';

import {
  gameCapabilities,
  gameCapabilityPrompt,
  gameChatKey,
  parseGameOutcome,
  prepareGameChatTurn,
  readGameTurnContext,
  type GameTurnContext,
} from '../aiOfficeGameChat';
import { createTabTurnRegistry } from '../runtime/tabRuntimes';
import { resetSharedRegistry, awaitRetiredRegistries } from '../runtime/conversationRuntimeRegistry';

const TEAM_ID = '44444444-4444-4444-8444-444444444444';
let db: TaskPlannerDatabase;
let GAME_THREAD_ID: string;
let GAME_KEY: ReturnType<typeof gameChatKey>;

/** A turn through the registry, the same way the modal runs it. */
async function runGameTurn(
  registry: ReturnType<typeof createTabTurnRegistry>,
  text: string,
  ctx: Omit<GameTurnContext, 'lastUserText'>,
  clientTurnId = 't1'
): Promise<string> {
  const prepared = await prepareGameChatTurn(
    db,
    GAME_THREAD_ID,
    { ...ctx, lastUserText: text },
    clientTurnId,
    new AbortController().signal
  );
  const outcome = await registry.submit(GAME_KEY, prepared.prepare, {
    createDeps: () => prepared.deps,
    viewId: 'test-view',
    clientTurnId,
  });
  return parseGameOutcome(outcome);
}

const baseCtx = {
  teamId: TEAM_ID,
  model: 'gpt-4o',
  history: [] as Array<{ role: 'user' | 'agent'; text: string }>,
  recipients: [{ id: 'a1', name: 'An', role: 'dev' }],
  channel: 'a1',
  roster: [] as never[],
};

describe('AI Office game chat capability', () => {
  beforeEach(async () => {
    db = new TaskPlannerDatabase(`game-chat-${Date.now()}-${Math.random()}`);
    await db.open();
    await db.aiTeams.add({
      id: TEAM_ID, name: 'Team', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
    } as never);
    const thread = await createOrGetThread({ scopeType: 'game', entityId: TEAM_ID }, db);
    GAME_THREAD_ID = thread.id;
    GAME_KEY = gameChatKey(GAME_THREAD_ID);
  });

  afterEach(async () => {
    resetSharedRegistry('app-exit');
    await awaitRetiredRegistries();
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    db.close();
  });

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

  it('turn đi qua engine loop thật với system prompt + tools, history role assistant', async () => {
    const registry = createTabTurnRegistry(() => {
      throw new Error('game passes createDeps');
    });
    await runGameTurn(registry, 'có kết nối main1 không?', baseCtx);
    const options = loop.mock.calls.at(-1)?.[0];
    const messages = options?.messages as Array<{ role: string; content: string }>;
    expect(messages[0]?.role).toBe('system');
    expect(messages[0]?.content).toContain('oracle_query');
    expect(options?.tools.some((tool: { function: { name: string } }) => tool.function.name === 'oracle_query')).toBe(true);
    // `autoApprove` is a request-level flag; the loop options never carry it. What parks the
    // mutation is the presence of the shared approval hook.
    expect(typeof options?.onMutationCheck).toBe('function');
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
    const prepared = await prepareGameChatTurn(
      db,
      GAME_THREAD_ID,
      { ...baseCtx, lastUserText: 'tạo task' },
      'approve-1',
      new AbortController().signal
    );
    const started = registry.submit(GAME_KEY, prepared.prepare, {
      createDeps: () => prepared.deps,
      viewId: 'test-view',
      clientTurnId: 'approve-1',
    });
    await vi.waitFor(() => expect(registry.getViewState(GAME_KEY)?.pendingApproval?.toolName).toBe('create_task'));
    approvals.push(registry.getViewState(GAME_KEY)!.pendingApproval!.toolName);
    expect(checks).toEqual([]);
    registry.peek(GAME_KEY)?.resolveApproval(true);
    const outcome = await started;
    expect(parseGameOutcome(outcome)).toBe('đã tạo');
    expect(checks).toEqual([{ proceed: true }]);
    // The game now PERSISTS its transcript (Task D), so the user + assistant rows exist. The
    // old "never saves" pin was the React-state-only contract that persistence replaced.
    const rows = await db.chatMessages.where('threadId').equals(GAME_THREAD_ID).toArray();
    expect(rows.filter((row) => row.role === 'user').map((row) => row.content)).toContain('tạo task');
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
    expect(source).toContain('registry.getUiSignal(gameKey)');
    expect(source).not.toContain('getViewState(');
    expect(source).not.toContain('EMPTY_VIEW_STATE');
    expect(source).toContain('registry.abort(gameKey');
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

  it('hai lượt gửi liên tiếp xếp hàng: 1 chạy, 1 queued, row đúng thứ tự, Stop xoá queue', async () => {
    let releaseFirst: () => void = () => {};
    const firstHeld = new Promise<void>((resolve) => { releaseFirst = resolve; });
    const order: string[] = [];
    loop.mockImplementation((async (options: any) => {
      order.push(options.messages.at(-1)?.content ?? '?');
      if (order.length === 1) await firstHeld;
      return { fullResponse: 'ok', cleanResponse: 'ok', messages: [], tokenUsage: {}, generatedFiles: [], truncated: false, loopLimitReached: false };
    }) as never);
    const registry = createTabTurnRegistry(() => {
      throw new Error('game passes createDeps');
    });

    const first = runGameTurn(registry, 'tin một', baseCtx, 'q1');
    await vi.waitFor(() => expect(registry.getViewState(GAME_KEY)?.phase).toBe('running'));
    const second = runGameTurn(registry, 'tin hai', baseCtx, 'q2');
    // The registry serialises per key, so the second turn is queued, not started.
    await vi.waitFor(() => expect(registry.getViewState(GAME_KEY)?.queuedCount).toBe(1));
    expect(order).toEqual(['tin một']);

    releaseFirst();
    await Promise.all([first, second]);
    // Both run, in send order, and the queue drains back to empty.
    expect(order).toEqual(['tin một', 'tin hai']);
    await vi.waitFor(() => expect(registry.getViewState(GAME_KEY)?.queuedCount).toBe(0));

    const rows = await db.chatMessages.where('threadId').equals(GAME_THREAD_ID).toArray();
    const userRows = rows
      .filter((row) => row.role === 'user')
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .map((row) => row.content);
    expect(userRows).toEqual(['tin một', 'tin hai']);
  });

  it('Stop xoá lượt đang xếp hàng thay vì để nó chạy tiếp', async () => {
    let releaseFirst: () => void = () => {};
    const firstHeld = new Promise<void>((resolve) => { releaseFirst = resolve; });
    let runs = 0;
    loop.mockImplementation((async () => {
      runs += 1;
      if (runs === 1) await firstHeld;
      return { fullResponse: 'ok', cleanResponse: 'ok', messages: [], tokenUsage: {}, generatedFiles: [], truncated: false, loopLimitReached: false };
    }) as never);
    const registry = createTabTurnRegistry(() => {
      throw new Error('game passes createDeps');
    });

    const first = runGameTurn(registry, 'tin một', baseCtx, 's1');
    await vi.waitFor(() => expect(registry.getViewState(GAME_KEY)?.phase).toBe('running'));
    void runGameTurn(registry, 'tin hai', baseCtx, 's2').catch(() => {});
    await vi.waitFor(() => expect(registry.getViewState(GAME_KEY)?.queuedCount).toBe(1));

    registry.abort(GAME_KEY, 'user-stop');
    releaseFirst();
    await first;
    // The queued turn never reached the loop.
    await vi.waitFor(() => expect(registry.getViewState(GAME_KEY)?.queuedCount).toBe(0));
    expect(runs).toBe(1);
  });

  it('per-key context: two threads hold their own context (R3-HIGH-1)', async () => {
    const first = await prepareGameChatTurn(
      db, GAME_THREAD_ID, { ...baseCtx, lastUserText: 'x' }, 'h1', new AbortController().signal
    );
    const otherThread = '66666666-6666-4666-8666-666666666666';
    const second = await prepareGameChatTurn(
      db, otherThread, { ...baseCtx, lastUserText: 'y' }, 'h2', new AbortController().signal
    );
    expect(first.deps).not.toBe(second.deps);
    await first.prepare({ isCancelled: () => true }).catch(() => {});
    await second.prepare({ isCancelled: () => true }).catch(() => {});
    // Each prepare published THIS thread's context, keyed by its own conversation key.
    expect(readGameTurnContext(gameChatKey(GAME_THREAD_ID))?.lastUserText).toBe('x');
    expect(readGameTurnContext(gameChatKey(otherThread))?.lastUserText).toBe('y');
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
    const prepared = await prepareGameChatTurn(
      db,
      GAME_THREAD_ID,
      { ...baseCtx, lastUserText: 'query oracle' },
      'abort-1',
      new AbortController().signal,
      { onToolEvent: forwarded }
    );
    void registry
      .submit(GAME_KEY, prepared.prepare, {
        createDeps: () => prepared.deps,
        viewId: 'test-view',
        clientTurnId: 'abort-1',
      })
      .catch(() => {});

    await vi.waitFor(() => expect(registry.getViewState(GAME_KEY)?.toolEvents.length).toBe(1));
    expect(registry.peek(GAME_KEY)?.getStatus()).toBe('tool');
    expect(forwarded).toHaveBeenCalledWith(expect.objectContaining({ id: 'call-oracle-1', phase: 'call' }));
    expect(cancelToolCall).not.toHaveBeenCalled();

    registry.abort(GAME_KEY, 'user-stop');
    release();

    await vi.waitFor(() => expect(cancelToolCall).toHaveBeenCalledWith('call-oracle-1'));
  });

  it('releaseView không abort; registry.abort mới dừng lượt', async () => {
    loop.mockImplementation(() => new Promise(() => {}) as never);
    const registry = createTabTurnRegistry(() => {
      throw new Error('game passes createDeps');
    });
    const prepared = await prepareGameChatTurn(
      db, GAME_THREAD_ID, { ...baseCtx, lastUserText: 'treo' }, 'v1', new AbortController().signal
    );
    // The loop never settles; abort is authoritative for the runtime regardless (37.1).
    void registry.submit(GAME_KEY, prepared.prepare, {
      createDeps: () => prepared.deps,
      viewId: 'game-modal',
      clientTurnId: 'v1',
    }).catch(() => {});
    await vi.waitFor(() => expect(registry.peek(GAME_KEY)?.isRunning()).toBe(true));
    registry.releaseView(GAME_KEY, 'game-modal');
    expect(registry.peek(GAME_KEY)?.isRunning()).toBe(true);
    registry.abort(GAME_KEY, 'user-stop');
    expect(registry.peek(GAME_KEY)?.getStatus()).toBe('aborted');
    expect(registry.peek(GAME_KEY)?.isRunning()).toBe(false);
  });

  it('markdown pipeline dùng chung renderSafeMarkdown, render được heading/bold', async () => {
    const { renderSafeMarkdown } = await import('../../../utils/markdown');
    const html = renderSafeMarkdown('### main1\n**schema** sẵn');
    expect(html).toContain('<h3>main1</h3>');
    expect(html).toContain('<strong>schema</strong>');
  });

  it('CSS bubble có width/wrapping và phân biệt user/agent', () => {    const css = readFileSync('src/components/ai/aiOfficeGame.css', 'utf8');
    expect(css).toContain('max-width: min(88%, 440px)');
    expect(css).toContain('overflow-wrap: anywhere');
    expect(css).toContain('.ai-office-game__chat-msg.user { align-self: flex-end');
    expect(css).toContain('.ai-office-game__chat-msg.agent { align-self: flex-start');
  });

  it('toast clear khỏi ray bên, không dùng số copy tay (TODO-rail)', () => {
    // `right: 130px` was a hand-copied guess. Measured 191px of every toast lying under the 321px
    // rail (rail z-index 6 beats toast 5), i.e. "Đã giao assignment" was unreadable. Same class of
    // bug as the camera bar's old `312px`; both must read `--ai-office-side-w`.
    const css = readFileSync('src/components/ai/aiOfficeGame.css', 'utf8');
    const block = css.slice(css.indexOf('.ai-office-game__toasts {'), css.indexOf('.ai-office-game__toast {'));
    expect(block, 'phải dùng biến ray, không đoán số').toContain('var(--ai-office-side-w)');
    expect(block, 'không còn 130px copy tay').not.toMatch(/right:\s*\d+px/);

    // Below 900px the flex direction flips to column, so the rail is UNDER the stage and the same
    // 321px offset would throw every toast 328px into the middle of the scene.
    const narrowAt = css.indexOf('.ai-office-game__toasts { right: 8px; }');
    expect(narrowAt, '≤900px phải trả toast về mép phải').toBeGreaterThan(-1);
    const enclosingMedia = css.lastIndexOf('@media (max-width: 900px)', narrowAt);
    expect(enclosingMedia, 'không có media query 900px bao ngoài').toBeGreaterThan(-1);
    // The block must still be open at `narrowAt`: no `}` between its opening brace and here.
    expect(css.slice(enclosingMedia, narrowAt), 'khai báo phải nằm trong block 900px').not.toMatch(/\n\}/);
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
