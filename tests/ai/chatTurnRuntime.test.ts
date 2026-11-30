import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TaskPlannerDatabase } from '../../src/db';
import { clearThreadMessages, createOrGetThread, saveMessage, getMessagesByThreadId } from '../../src/db/repositories/chatRepo';
import type { ChatMessage, ChatTokenUsage } from '../../src/types/models';
import {
  createChatTurnRuntime,
  type ChatTurnApprovalInfo,
  type ChatTurnRequest,
  type ChatTurnRuntimeDeps,
  type ChatTurnStatus,
  type ChatTurnToolEvent,
} from '../../src/components/ai/runtime/chatTurnRuntime';
import { runAiOrchestratorLoop, type AiOrchestratorLoopOptions } from '../../src/services/ai/aiOrchestratorLoop';
import type { ChatCompletionMessage } from '../../src/services/ai/types';

const mockStreamChatEvents = vi.hoisted(() => vi.fn());
// IN-06: `propose_skill_version` is not a local DB tool, so the loop dispatches it to the
// dynamic-MCP path. Stub that path so the test proves the read-only gate let the call through
// to dispatch instead of passing on the "unknown MCP tool" error string. IN-05: the stub is
// the fall-through — it is not a team-tool handler, so do not read it as one.
const mockExecuteDynamicMcpTool = vi.hoisted(() =>
  vi.fn(async () => JSON.stringify({ versionId: 'version-1' }))
);
vi.mock('../../src/services/ai/mcpClient', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/services/ai/mcpClient')>()),
  executeDynamicMcpTool: mockExecuteDynamicMcpTool,
}));
// WR-09: keep the real module and override only the stream. A wholesale replacement left
// `redactApiKey` (imported by `aiTools`) undefined, so a tool-failure path would throw
// `TypeError: redactApiKey is not a function` and look like a runtime bug.
vi.mock('../../src/services/ai/nineRouterClient', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/services/ai/nineRouterClient')>()),
  streamChatEvents: mockStreamChatEvents,
}));

const SCOPE_KEY = 'project:11111111-1111-4111-8111-111111111111';

function makeRequest(overrides: Partial<ChatTurnRequest> = {}): ChatTurnRequest {
  return {
    threadId: '',
    scopeKey: SCOPE_KEY,
    text: 'Xin chào',
    autoApprove: false,
    model: 'model-x',
    endpoint: 'https://example.invalid/v1',
    apiKey: 'sk-secret-key',
    systemMessages: [{ role: 'system', content: 'Bạn là trợ lý.' }],
    history: [],
    tools: [],
    ...overrides,
  };
}

interface LoopScript {
  (options: AiOrchestratorLoopOptions): Promise<{
    fullResponse: string;
    tokenUsage: ChatTokenUsage;
    truncated?: boolean;
    loopLimitReached?: boolean;
  }>;
}

describe('chatTurnRuntime lifecycle (D-19, D-21, D-22)', () => {
  let db: TaskPlannerDatabase;
  let threadId: string;
  let statuses: ChatTurnStatus[];
  let deltas: string[];
  let errors: { code: string; message: string }[];
  let approvals: ChatTurnApprovalInfo[];
  let completed: { content: string; tokenUsage: ChatTokenUsage }[];

  const runtimeWith = (
    runLoop: LoopScript,
    extra: Partial<ChatTurnRuntimeDeps> = {}
  ) => {
    const deps = {
      runLoop: runLoop as unknown as ChatTurnRuntimeDeps['runLoop'],
      saveMessage,
      describeMutation: async () => 'Cập nhật tác vụ "A"',
      db,
      onStatus: (s: ChatTurnStatus) => statuses.push(s),
      onDelta: (t: string) => deltas.push(t),
      onError: (e: { code: string; message: string }) => errors.push(e),
      onAwaitingApproval: (i: ChatTurnApprovalInfo) => approvals.push(i),
      onCompleted: (m: { content: string; tokenUsage: ChatTokenUsage }) => completed.push(m),
      ...extra,
    } as ChatTurnRuntimeDeps;
    return createChatTurnRuntime(deps);
  };

  const messageRows = async () => getMessagesByThreadId(threadId, db);
  const assistantRows = async (): Promise<ChatMessage[]> =>
    (await messageRows()).filter((m) => m.role === 'assistant');
  const userRows = async (): Promise<ChatMessage[]> =>
    (await messageRows()).filter((m) => m.role === 'user');

  beforeEach(async () => {
    db = new TaskPlannerDatabase(`test-turn-${Date.now()}-${Math.random()}`);
    const thread = await createOrGetThread({ scopeType: 'cr', entityId: 'p-1' }, db);
    threadId = thread.id;
    statuses = [];
    deltas = [];
    errors = [];
    approvals = [];
    completed = [];
  });

  afterEach(async () => {
    await db.delete();
  });

  it.each([3, 3.9, 1])(
    'keeps tool-limit runtime-only, retains audit, and retries (override %s)', async (maxToolRounds) => {
      const events: unknown[] = [];
      let calls = 0;
      const rounds = Math.max(1, Math.floor(maxToolRounds));
      const runtime = runtimeWith(async (options) => {
        expect(options.maxLoops).toBe(rounds);
        calls++;
        if (calls > 1) return { fullResponse: 'Complete', tokenUsage: {} };
        options.onTextChunk?.('partial secret-provider-detail');
        options.onToolCall?.({ id: 'audit', name: 'query_notes', args: {} });
        options.onToolResult?.('audit', '{"found":true}', 4);
        return { fullResponse: 'partial secret-provider-detail', tokenUsage: {}, loopLimitReached: true };
      }, { onToolEvent: (event) => events.push(event) });
      expect(runtime.getToolLimitRounds()).toBeNull();
      const first = await runtime.start(makeRequest({ threadId, maxToolRounds }));
      expect(first.phase).toBe('tool-limit');
      expect(first.error?.code).toBe('tool_limit');
      expect(first.error?.message).toContain(`sau ${rounds} vòng`);
      expect(first.error?.message).not.toContain('secret-provider-detail');
      expect(first.content).toBeUndefined();
      expect(runtime.getStatus()).toBe('tool-limit');
      expect(runtime.getToolLimitRounds()).toBe(rounds);
      expect(runtime.isRunning()).toBe(false);
      expect(events).toHaveLength(2);
      expect(errors).toEqual([]);
      expect(completed).toEqual([]);
      expect(await assistantRows()).toHaveLength(0);
      expect(await userRows()).toHaveLength(1);
      const second = await runtime.retry();
      expect(second.phase).toBe('complete');
      expect(second.userMessageId).toBe(first.userMessageId);
      expect(runtime.getToolLimitRounds()).toBeNull();
      expect(await userRows()).toHaveLength(1);
      expect(await assistantRows()).toHaveLength(1);
    },
  );

  it('passes no round ceiling to the loop when the request sets none', async () => {
    // The production hosts never set `maxToolRounds`, so the loop must receive no `maxLoops`
    // at all — a default ceiling here is what stopped a long repo-reading turn mid-evidence.
    let seen: AiOrchestratorLoopOptions | undefined;
    const runtime = runtimeWith(async (options) => {
      seen = options;
      return { fullResponse: 'Done', tokenUsage: {} };
    });
    const outcome = await runtime.start(makeRequest({ threadId }));
    expect(outcome.phase).toBe('complete');
    expect(seen).toBeDefined();
    expect('maxLoops' in (seen as AiOrchestratorLoopOptions)).toBe(false);
    expect(runtime.getToolLimitRounds()).toBeNull();
  });

  it('publishes preparing before the injected saveMessage resolves', async () => {
    let resolveUserRow: ((message: ChatMessage) => void) | undefined;
    let calls = 0;
    const blockedSave = ((input: Parameters<ChatTurnRuntimeDeps['saveMessage']>[0], target: TaskPlannerDatabase) => {
      calls += 1;
      if (calls > 1) return saveMessage(input, target);
      return new Promise<ChatMessage>((resolve) => {
        resolveUserRow = resolve;
      });
    }) as unknown as ChatTurnRuntimeDeps['saveMessage'];

    const runtime = runtimeWith(
      async () => ({ fullResponse: 'ok', tokenUsage: {} }),
      { saveMessage: blockedSave }
    );

    const pending = runtime.start(makeRequest({ threadId }));
    expect(statuses).toEqual(['preparing']);
    expect(runtime.getStatus()).toBe('preparing');

    resolveUserRow?.({
      id: 'user-row-1',
      threadId,
      role: 'user',
      content: 'Xin chào',
      createdAt: new Date().toISOString(),
    });
    await pending;
    expect(statuses).toEqual(['preparing', 'complete']);
  });

  it('moves through preparing, streaming, tool, synthesizing, complete', async () => {
    const runtime = runtimeWith(async (options) => {
      options.onTextChunk?.('hello');
      options.onToolCall?.({ id: 'call-1', name: 'query_tasks', args: {} });
      options.onToolResult?.('call-1', '{"items":[]}', 12);
      options.onStatusChange?.('Đang tổng hợp câu trả lời hoàn chỉnh...');
      return { fullResponse: 'hello', tokenUsage: { totalTokens: 3 } };
    });

    const outcome = await runtime.start(makeRequest({ threadId }));

    expect(outcome.phase).toBe('complete');
    expect(statuses).toEqual(['preparing', 'streaming', 'tool', 'synthesizing', 'complete']);
  });

  it('keeps autoApprove precedence with the always-on analysis tool set', async () => {
    let checkedResult: { proceed: boolean } | undefined;
    const runtime = runtimeWith(async (options) => {
      checkedResult = await options.onMutationCheck?.('update_task', { id: 't-1' });
      return { fullResponse: 'updated turn', tokenUsage: {} };
    });

    await runtime.start(makeRequest({ threadId, autoApprove: true }));

    expect(checkedResult?.proceed).toBe(true);
    expect(statuses).not.toContain('awaiting-approval');
    expect(approvals).toHaveLength(0);
  });

  it('proceeds with autoApprove and never publishes awaiting-approval', async () => {
    let checkedResult: { proceed: boolean } | undefined;
    const runtime = runtimeWith(async (options) => {
      checkedResult = await options.onMutationCheck?.('update_task', { id: 't-1' });
      return { fullResponse: 'updated', tokenUsage: {} };
    });

    await runtime.start(makeRequest({ threadId, autoApprove: true }));

    expect(checkedResult?.proceed).toBe(true);
    expect(statuses).not.toContain('awaiting-approval');
  });

  it('refuses a second approval in the same turn instead of overwriting the first resolver', async () => {
    let firstResult: { proceed: boolean } | undefined;
    let secondResult: { proceed: boolean; cancellationResult?: string } | undefined;
    const runtime = runtimeWith(async (options) => {
      const pending = options.onMutationCheck?.('update_task', { id: 't-1' });
      // First card is still parked; a second check must be refused, not overwrite it.
      secondResult = await options.onMutationCheck?.('create_note', { title: 'x', body: 'y' });
      await waitForStatus(() => statuses.includes('awaiting-approval'));
      runtime.resolveApproval(true);
      firstResult = await pending;
      return { fullResponse: 'ok', tokenUsage: {} };
    });
    expect((await runtime.start(makeRequest({ threadId }))).phase).toBe('complete');
    expect(firstResult?.proceed).toBe(true);
    expect(secondResult?.proceed).toBe(false);
    expect(secondResult?.cancellationResult).toContain('APPROVAL_ALREADY_PENDING');
    expect(approvals).toHaveLength(1);
  });

  it('waits on explicit approval, resumes on approve, and persists nothing on reject', async () => {
    let checkedResult: { proceed: boolean; cancellationResult?: string } | undefined;

    const approveRuntime = runtimeWith(async (options) => {
      checkedResult = await options.onMutationCheck?.('update_task', { id: 't-1' });
      return { fullResponse: 'đã cập nhật', tokenUsage: {} };
    });
    const approveTurn = approveRuntime.start(makeRequest({ threadId }));
    await waitForStatus(() => statuses.includes('awaiting-approval'));
    expect(approvals[0]).toMatchObject({
      toolName: 'update_task',
      summary: 'Cập nhật tác vụ "A"',
      conversationId: 'project:11111111-1111-4111-8111-111111111111',
    });
    approveRuntime.resolveApproval(true);
    await approveTurn;
    expect(checkedResult?.proceed).toBe(true);
    expect(await assistantRows()).toHaveLength(1);

    statuses = [];
    deltas = [];
    const rejectRuntime = runtimeWith(async (options) => {
      checkedResult = await options.onMutationCheck?.('update_task', { id: 't-1' });
      return { fullResponse: 'đã cập nhật', tokenUsage: {} };
    });
    const rejectTurn = rejectRuntime.start(makeRequest({ threadId, text: 'Lần hai' }));
    await waitForStatus(() => statuses.includes('awaiting-approval'));
    rejectRuntime.resolveApproval(false);
    const outcome = await rejectTurn;
    expect(outcome.phase).toBe('cancelled');
    expect(outcome.cancellationResult).toContain('từ chối');
    expect(checkedResult?.proceed).toBe(false);
    expect(await assistantRows()).toHaveLength(1);
  });

  it('aborting mid-stream persists no assistant message and leaves existing messages untouched', async () => {
    const existing = await saveMessage(
      { threadId, role: 'user', content: 'tin nhắn cũ' },
      db
    );
    const before = await messageRows();

    const runtime = runtimeWith(async (options) => {
      options.onTextChunk?.('partial ');
      return await new Promise((_resolve, reject) => {
        options.signal?.addEventListener('abort', () => {
          const err = new Error('aborted');
          err.name = 'AbortError';
          reject(err);
        });
      }) as never;
    });

    const turn = runtime.start(makeRequest({ threadId }));
    await waitForStatus(() => statuses.includes('streaming'));
    runtime.abort();
    const outcome = await turn;

    expect(outcome.phase).toBe('aborted');
    expect(await assistantRows()).toHaveLength(0);
    const after = await messageRows();
    expect(after.find((m) => m.id === existing.id)?.content).toBe('tin nhắn cũ');
    expect(after).toHaveLength(before.length + 1); // only the new user row
  });

  it.each(['user', 'assistant'] as const)('clear chờ save %s đang chạy trước khi xóa', async (role) => {
    let release!: () => void;
    let started = false;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const runtime = runtimeWith(async () => ({ fullResponse: 'Cũ', tokenUsage: {} }), {
      saveMessage: async (input, target) => {
        if (input.role === role) { started = true; await gate; }
        return saveMessage(input, target);
      },
    });
    const pending = runtime.start(makeRequest({ threadId }));
    await waitForStatus(() => started);
    runtime.abort();
    let cleared = false;
    const clear = runtime.drainPersistence().then(async () => {
      await clearThreadMessages(threadId, db);
      cleared = true;
    });
    await Promise.resolve();
    expect(cleared).toBe(false);
    release();
    await clear;
    expect((await pending).phase).toBe('aborted');
    expect(await messageRows()).toEqual([]);
    expect(completed).toEqual([]);
  });

  it('clear không chờ provider và bỏ reply đến muộn', async () => {
    let release!: () => void;
    let started = false;
    const runtime = runtimeWith(async (options) => {
      started = true;
      await new Promise<void>((resolve) => { release = resolve; });
      options.onTextChunk?.('Muộn');
      return { fullResponse: 'Muộn', tokenUsage: {} };
    });
    const pending = runtime.start(makeRequest({ threadId }));
    await waitForStatus(() => started);
    runtime.abort();
    await runtime.drainPersistence();
    await clearThreadMessages(threadId, db);
    release();
    expect((await pending).phase).toBe('aborted');
    expect(await messageRows()).toEqual([]);
    expect(deltas).toEqual([]);
  });

  it('sanitizes provider errors into a fixed message with no key, auth header or stack', async () => {
    const runtime = runtimeWith(async (options) => {
      void options;
      const err = new Error(
        'Authorization: Bearer sk-secret-key apiKey=sk-secret-key\n    at streamChatEvents (x.ts:1:1)'
      );
      throw err;
    });

    const outcome = await runtime.start(makeRequest({ threadId }));

    expect(outcome.phase).toBe('error');
    expect(runtime.getStatus()).toBe('error');
    expect(errors).toHaveLength(1);
    const message = errors[0]?.message ?? '';
    expect(message).not.toContain('sk-secret-key');
    expect(message).not.toContain('Authorization');
    expect(message).not.toContain('at streamChatEvents');
    expect(message).toContain('Thử lại');
  });

  it('retry after an error reuses the original user message id', async () => {
    let call = 0;
    const runtime = runtimeWith(async () => {
      call += 1;
      if (call === 1) throw new Error('boom');
      return { fullResponse: 'thành công', tokenUsage: {} };
    });

    const first = await runtime.start(makeRequest({ threadId }));
    expect(first.phase).toBe('error');
    expect(await userRows()).toHaveLength(1);

    const second = await runtime.retry();
    expect(second.phase).toBe('complete');
    expect(second.userMessageId).toBe(first.userMessageId);
    expect(await userRows()).toHaveLength(1);
  });

  it('forwards maxTokens unchanged through start and retry', async () => {
    const limits: number[] = [];
    const runtime = runtimeWith(async (options) => {
      limits.push(options.maxTokens!);
      return { fullResponse: 'partial', tokenUsage: {}, truncated: true };
    });
    const first = await runtime.start(makeRequest({ threadId, maxTokens: 2048 }));
    const retry = await runtime.retry();
    expect(limits).toEqual([2048, 2048]);
    expect(retry.userMessageId).toBe(first.userMessageId);
    expect(await userRows()).toHaveLength(1);
    expect(await assistantRows()).toHaveLength(0);
  });

  it('omits own maxTokens key when unset on start and retry', async () => {
    const seen: AiOrchestratorLoopOptions[] = [];
    const runtime = runtimeWith(async (options) => {
      seen.push(options);
      return { fullResponse: 'partial', tokenUsage: {}, truncated: true };
    });
    await runtime.start(makeRequest({ threadId }));
    await runtime.retry();
    expect(seen).toHaveLength(2);
    for (const options of seen) expect(Object.hasOwn(options, 'maxTokens')).toBe(false);
  });

  it.each([0, -1, NaN, Infinity, -Infinity])('does not forward invalid maxTokens %s', async (maxTokens) => {
    const runtime = runtimeWith(async (options) => {
      expect(Object.hasOwn(options, 'maxTokens')).toBe(false);
      return { fullResponse: 'ok', tokenUsage: {} };
    });
    expect((await runtime.start(makeRequest({ threadId, maxTokens }))).phase).toBe('complete');
  });

  it('rejects truncated output before persistence and retries original user identity', async () => {
    const existing = await saveMessage({ threadId, role: 'assistant', content: 'Approved content' }, db);
    let calls = 0;
    const runtime = runtimeWith(async (options) => {
      calls += 1;
      if (calls === 1) {
        options.onTextChunk?.('partial Authorization: Bearer sk-secret-key');
        return {
          fullResponse: 'partial Authorization: Bearer sk-secret-key\n    at provider.ts:1',
          tokenUsage: { totalTokens: 12 },
          truncated: true,
        };
      }
      return { fullResponse: 'Complete answer', tokenUsage: {}, truncated: false };
    });

    const first = await runtime.start(makeRequest({ threadId }));
    expect(first.phase).toBe('error');
    expect(first.content).toBeUndefined();
    expect(first.error?.code).toBe('truncated');
    expect(runtime.getStatus()).toBe('error');
    expect(runtime.isRunning()).toBe(false);
    expect(errors).toEqual([first.error]);
    expect(first.error?.message).toContain('giới hạn độ dài');
    expect(first.error?.message).toContain('không được lưu');
    expect(first.error?.message).toContain('Thử lại');
    expect(first.error?.message).not.toMatch(/sk-secret-key|Authorization|provider\.ts/);
    expect(await assistantRows()).toEqual([existing]);
    expect(completed).toHaveLength(0);

    const retry = await runtime.retry();
    expect(retry.phase).toBe('complete');
    expect(retry.userMessageId).toBe(first.userMessageId);
    expect(await userRows()).toHaveLength(1);
    expect((await assistantRows()).map((row) => row.content)).toEqual(['Approved content', 'Complete answer']);
    expect(completed).toHaveLength(1);
  });

  it('keeps abort precedence over a truncated result', async () => {
    const runtime = runtimeWith(async () => {
      runtime.abort();
      return { fullResponse: 'partial', tokenUsage: {}, truncated: true };
    });
    expect((await runtime.start(makeRequest({ threadId }))).phase).toBe('aborted');
    expect(errors).toHaveLength(0);
    expect(await assistantRows()).toHaveLength(0);
  });

  it('keeps mutation-decline precedence over a truncated result', async () => {
    const runtime = runtimeWith(async (options) => {
      await options.onMutationCheck?.('update_task', { id: 't-1' });
      return { fullResponse: 'partial', tokenUsage: {}, truncated: true };
    });
    const pending = runtime.start(makeRequest({ threadId }));
    await waitForStatus(() => statuses.includes('awaiting-approval'));
    runtime.resolveApproval(false);
    expect((await pending).phase).toBe('cancelled');
    expect(errors).toHaveLength(0);
    expect(await assistantRows()).toHaveLength(0);
  });

  it('prepares the artifact patch before awaiting approval and forwards the real diff payload', async () => {
    const proposal = {
      proposalId: 'proposal-1',
      target: 'note' as const,
      id: 'note-1',
      version: 3,
      sectionId: '1.2',
      sectionTitle: 'Ki\xe1\xba\xbfn tr\xc3\xbac',
      baseHash: 'a'.repeat(64),
      baseMarkdown: '# SOLUTION',
      diffText: '@@ -1,1 +1,2 @@\n N\xe1\xbb\x99i dung\n+D\xc3\xb2ng m\xe1\xbb\x9bi',
      addedLines: 1,
      removedLines: 0,
      patchedMarkdown: '# SOLUTION\nD\xc3\xb2ng m\xe1\xbb\x9bi',
    };
    const preparePatch = vi.fn().mockResolvedValue(proposal);
    const approveRuntime = runtimeWith(
      async (options) => {
        await options.onMutationCheck?.('patch_artifact_section', { target: 'note', id: 'note-1', sectionId: '1.2' });
        return { fullResponse: 'ok', tokenUsage: {} };
      },
      { preparePatch }
    );
    const turn = approveRuntime.start(makeRequest({ threadId }));
    await waitForStatus(() => statuses.includes('awaiting-approval'));
    expect(preparePatch).toHaveBeenCalledTimes(1);
    expect(approvals[0]?.patch).toEqual(proposal);
    approveRuntime.resolveApproval(true);
    expect((await turn).phase).toBe('complete');
  });

  it('never lets autoApprove bypass an artifact patch decision', async () => {
    const preparePatch = vi.fn().mockResolvedValue({
      proposalId: 'proposal-2',
      target: 'note' as const,
      id: 'note-1',
      version: 1,
      sectionId: '1',
      sectionTitle: 'SOLUTION',
      baseHash: 'b'.repeat(64),
      baseMarkdown: '# SOLUTION',
      diffText: '@@ -1,1 +1,2 @@\n # SOLUTION\n+x',
      addedLines: 1,
      removedLines: 0,
      patchedMarkdown: '# SOLUTION\nx',
    });
    const runtime = runtimeWith(
      async (options) => {
        await options.onMutationCheck?.('patch_artifact_section', { target: 'note', id: 'note-1', sectionId: '1' });
        return { fullResponse: 'ok', tokenUsage: {} };
      },
      { preparePatch }
    );
    const turn = runtime.start(makeRequest({ threadId, autoApprove: true }));
    await waitForStatus(() => statuses.includes('awaiting-approval'));
    runtime.resolveApproval(true);
    expect((await turn).phase).toBe('complete');
  });

  it('keeps ordinary mutation auto-approve unchanged while artifact patches still wait', async () => {
    let checked: { proceed: boolean } | undefined;
    const runtime = runtimeWith(
      async (options) => {
        checked = await options.onMutationCheck?.('update_task', { id: 't-1' });
        return { fullResponse: 'ok', tokenUsage: {} };
      },
      { preparePatch: vi.fn() }
    );
    await runtime.start(makeRequest({ threadId, autoApprove: true }));
    expect(checked?.proceed).toBe(true);
    expect(statuses).not.toContain('awaiting-approval');
  });

  it('returns a prepared refusal immediately as the tool result without parking', async () => {
    const refusal = { refused: true as const, code: 'SECTION_DRIFT' as const, message: 'da thay doi' };
    let checked: { proceed: boolean; cancellationResult?: string } | undefined;
    const runtime = runtimeWith(
      async (options) => {
        checked = await options.onMutationCheck?.('patch_artifact_section', { target: 'note', id: 'note-1', sectionId: '1.2' });
        return { fullResponse: 'ok', tokenUsage: {} };
      },
      { preparePatch: vi.fn().mockResolvedValue(refusal) }
    );
    await runtime.start(makeRequest({ threadId }));
    expect(checked?.proceed).toBe(false);
    expect(JSON.parse(checked?.cancellationResult ?? '{}')).toEqual(refusal);
    expect(statuses).not.toContain('awaiting-approval');
  });

  it('parks two patch calls in order and keeps a rejected patch from cancelling later artifacts', async () => {
    const proposals = [1, 2].map((index) => ({
      proposalId: `proposal-${index}`,
      target: 'note' as const,
      id: 'note-1',
      version: 1,
      sectionId: `1.${index}`,
      sectionTitle: `Muc ${index}`,
      baseHash: String(index).repeat(64),
      baseMarkdown: '# SOLUTION',
      diffText: `@@ -1,1 +1,2 @@\n # SOLUTION\n+x${index}`,
      addedLines: 1,
      removedLines: 0,
      patchedMarkdown: `# SOLUTION\nx${index}`,
    }));
    const preparePatch = vi.fn()
      .mockResolvedValueOnce(proposals[0])
      .mockResolvedValueOnce(proposals[1]);
    const seen: string[] = [];
    const runtime = runtimeWith(
      async (options) => {
        for (const sectionId of ['1.1', '1.2']) {
          const result = await options.onMutationCheck?.('patch_artifact_section', { target: 'note', id: 'note-1', sectionId });
          seen.push(result?.proceed ? 'proceed' : 'cancel');
        }
        return { fullResponse: 'sau khi xu ly', tokenUsage: {} };
      },
      {
        preparePatch,
        onAwaitingApproval: (info: ChatTurnApprovalInfo) => approvals.push(info),
      }
    );
    const turn = runtime.start(makeRequest({ threadId }));
    await waitForStatus(() => approvals.length === 1);
    runtime.resolveApproval(false);
    await waitForStatus(() => approvals.length === 2);
    runtime.resolveApproval(true);
    const outcome = await turn;

    expect(seen).toEqual(['cancel', 'proceed']);
    expect(approvals.map((entry) => entry.patch?.proposalId)).toEqual(['proposal-1', 'proposal-2']);
    expect(outcome.phase).toBe('complete');
    expect(await assistantRows()).toHaveLength(1);
  });

  it('abort releases a parked patch turn', async () => {
    const runtime = runtimeWith(
      async (options) => {
        await options.onMutationCheck?.('patch_artifact_section', { target: 'note', id: 'note-1', sectionId: '1.2' });
        return { fullResponse: 'never', tokenUsage: {} };
      },
      {
        preparePatch: vi.fn().mockResolvedValue({
          proposalId: 'proposal-abort',
          target: 'note' as const,
          id: 'note-1',
          version: 1,
          sectionId: '1.2',
          sectionTitle: 'Muc',
          baseHash: 'c'.repeat(64),
          baseMarkdown: '# SOLUTION',
          diffText: '@@ -1,1 +1,2 @@\n # SOLUTION\n+x',
          addedLines: 1,
          removedLines: 0,
          patchedMarkdown: '# SOLUTION\nx',
        }),
      }
    );
    const turn = runtime.start(makeRequest({ threadId }));
    await waitForStatus(() => statuses.includes('awaiting-approval'));
    runtime.abort();
    expect((await turn).phase).toBe('aborted');
    expect(await assistantRows()).toHaveLength(0);
  });

  it('describes an approved patch and returns the cached proposal instead of recomputing', async () => {
    const proposal = {
      proposalId: 'proposal-cached',
      target: 'note' as const,
      id: 'note-1',
      version: 2,
      sectionId: '1.1',
      sectionTitle: 'Muc tieu',
      baseHash: 'd'.repeat(64),
      baseMarkdown: '# SOLUTION',
      diffText: '@@ -1,1 +1,2 @@\n # SOLUTION\n+x',
      addedLines: 1,
      removedLines: 0,
      patchedMarkdown: '# SOLUTION\nx',
    };
    const returned: string[] = [];
    const runtime = runtimeWith(
      async (options) => {
        options.onToolCall?.({ id: 'call-patch-1', name: 'patch_artifact_section', args: { target: 'note', id: 'note-1', sectionId: '1.1' } });
        const check = await options.onMutationCheck?.('patch_artifact_section', { target: 'note', id: 'note-1', sectionId: '1.1' });
        expect(check?.proceed).toBe(true);
        const raw = await options.executeToolFn?.('patch_artifact_section', { target: 'note', id: 'note-1', sectionId: '1.1' }, db, undefined, undefined);
        returned.push(raw ?? '');
        return { fullResponse: 'done', tokenUsage: {} };
      },
      { preparePatch: vi.fn().mockResolvedValue(proposal) }
    );
    const turn = runtime.start(makeRequest({ threadId }));
    await waitForStatus(() => statuses.includes('awaiting-approval'));
    runtime.resolveApproval(true);
    await turn;
    expect(returned).toHaveLength(1);
    expect(JSON.parse(returned[0]!)).toEqual(proposal);
  });

  it('261126-q7j: chat history dispatch uses request.threadId, never the model-supplied selector', async () => {
    const own = await saveMessage(
      { threadId, role: 'user', content: 'Bí mật Q7J thuộc thread này' },
      db
    );
    let toolResult = '';
    const runtime = runtimeWith(async (options) => {
      toolResult = (await options.executeToolFn?.(
        'read_chat_turn',
        { turnId: own.id, threadId: 'model-chosen-foreign-thread' },
        db,
        undefined,
        undefined
      )) ?? '';
      return { fullResponse: 'Đã đọc', tokenUsage: {} };
    });
    await runtime.start(makeRequest({ threadId }));
    const parsed = JSON.parse(toolResult);
    expect(parsed.turnId).toBe(own.id);
    expect(parsed.content).toContain('Bí mật Q7J thuộc thread này');
    expect(parsed.refused).toBeUndefined();
  });

  it('parks an unsolicited patch call in Analysis Mode instead of hard-blocking it', async () => {
    let checked: { proceed: boolean } | undefined;
    const preparePatch = vi.fn().mockResolvedValue({
      proposalId: 'proposal-analysis',
      target: 'note' as const,
      id: 'note-1',
      version: 1,
      sectionId: '1.1',
      sectionTitle: 'Muc tieu',
      baseHash: 'e'.repeat(64),
      baseMarkdown: '# SOLUTION',
      diffText: '@@ -1,1 +1,2 @@\n # SOLUTION\n+x',
      addedLines: 1,
      removedLines: 0,
      patchedMarkdown: '# SOLUTION\nx',
    });
    const runtime = runtimeWith(
      async (options) => {
        checked = await options.onMutationCheck?.('patch_artifact_section', { target: 'note', id: 'note-1', sectionId: '1.1' });
        return { fullResponse: 'read only', tokenUsage: {} };
      },
      { preparePatch }
    );
    const turn = runtime.start(makeRequest({ threadId }));
    await waitForStatus(() => statuses.includes('awaiting-approval'));
    runtime.resolveApproval(true);
    await turn;
    expect(checked?.proceed).toBe(true);
    expect(preparePatch).toHaveBeenCalledTimes(1);
  });

  it('rejects a second concurrent start with TURN_IN_PROGRESS and writes no message', async () => {
    const gate: { release?: () => void } = {};
    const runtime = runtimeWith(async (options) => {
      options.onTextChunk?.('x');
      await new Promise<void>((resolve) => {
        gate.release = resolve;
      });
      return { fullResponse: 'x', tokenUsage: {} };
    });

    const first = runtime.start(makeRequest({ threadId }));
    await waitForStatus(() => statuses.includes('streaming'));
    const rowsBeforeSecond = await messageRows();

    await expect(runtime.start(makeRequest({ threadId, text: 'lần hai' }))).rejects.toThrow(
      'TURN_IN_PROGRESS'
    );
    expect(await messageRows()).toHaveLength(rowsBeforeSecond.length);

    gate.release?.();
    await first;
  });

  it('persists exactly one assistant message with stripped content and accumulated usage', async () => {
    const runtime = runtimeWith(async (options) => {
      const usage: ChatTokenUsage = {};
      options.onUsage?.({ promptTokens: 10, completionTokens: 5, totalTokens: 15 });
      options.onUsage?.({ promptTokens: 2, completionTokens: 3, totalTokens: 5 });
      usage.promptTokens = 12;
      usage.completionTokens = 8;
      usage.totalTokens = 20;
      options.onTextChunk?.('Câu trả lời');
      return {
        fullResponse: '<thinking>suy luận nội bộ</thinking>Câu trả lời',
        tokenUsage: usage,
      };
    });

    const outcome = await runtime.start(makeRequest({ threadId }));
    expect(outcome.phase).toBe('complete');

    const assistants = await assistantRows();
    expect(assistants).toHaveLength(1);
    expect(assistants[0]?.content).toBe('Câu trả lời');
    expect(assistants[0]?.content).not.toContain('suy luận nội bộ');
    expect(assistants[0]?.tokenUsage).toEqual({
      promptTokens: 12,
      completionTokens: 8,
      totalTokens: 20,
    });
    expect(completed).toHaveLength(1);
    expect(deltas.join('')).toContain('Câu trả lời');
  });

  // WR-09: the loop's cache-less total must not overwrite the cache-inclusive per-round sum.
  it('keeps cache tokens when the loop result omits them (WR-09)', async () => {
    const runtime = runtimeWith(async (options) => {
      options.onUsage?.({
        promptTokens: 10,
        completionTokens: 5,
        totalTokens: 15,
        cacheReadTokens: 40,
        cacheCreationTokens: 2,
      });
      options.onTextChunk?.('Câu trả lời');
      return {
        fullResponse: 'Câu trả lời',
        tokenUsage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
      };
    });

    await runtime.start(makeRequest({ threadId }));

    const assistants = await assistantRows();
    expect(assistants[0]?.tokenUsage?.cacheReadTokens).toBe(40);
    expect(assistants[0]?.tokenUsage?.cacheCreationTokens).toBe(2);
  });

  it('explicit Stop cancels registry tools via onAbort BEFORE aborting the local loop', async () => {
    const order: string[] = [];
    const runtime = runtimeWith(async (options) => {
      options.onTextChunk?.('partial ');
      return await new Promise((_resolve, reject) => {
        options.signal?.addEventListener('abort', () => {
          order.push('controller-abort');
          const err = new Error('aborted');
          err.name = 'AbortError';
          reject(err);
        });
      }) as never;
    }, {
      onAbort: () => { order.push('cancel-registry'); },
    });

    const turn = runtime.start(makeRequest({ threadId }));
    await waitForStatus(() => statuses.includes('streaming'));
    runtime.abort();
    runtime.abort(); // repeated Stop must be idempotent on the registry
    await turn;

    expect(order).toEqual(['cancel-registry', 'controller-abort']);
  });

  it('late loop callbacks after Stop must not resurrect the active streaming indicator', async () => {
    let fireLate!: () => void;
    let release!: () => void;
    const late = new Promise<void>((resolve) => { fireLate = resolve; });
    const runtime = runtimeWith(async (options) => {
      options.onTextChunk?.('partial ');
      await new Promise<void>((resolve) => { release = resolve; });
      // The unwinding loop keeps reporting tool/synthesis work after its controller was aborted.
      options.onToolCall?.({ id: 'late-call', name: 'query_notes', args: {} });
      options.onStatusChange?.('Đang tổng hợp thông tin...');
      options.onToolResult?.('late-call', '{"found":true}', 10);
      fireLate();
      return { fullResponse: 'partial ', tokenUsage: {} } as never;
    });

    const turn = runtime.start(makeRequest({ threadId }));
    await waitForStatus(() => statuses.includes('streaming'));
    runtime.abort();
    expect(runtime.getStatus()).toBe('aborted');
    release();
    await late;

    expect(runtime.getStatus()).toBe('aborted');
    expect(statuses[statuses.length - 1]).toBe('aborted');
    expect(statuses.slice(statuses.indexOf('aborted') + 1)).not.toContain('tool');
    expect(statuses.slice(statuses.indexOf('aborted') + 1)).not.toContain('synthesizing');
    expect((await turn).phase).toBe('aborted');
  });
});

describe('chatTurnRuntime team seams (D-07, D-12, D-13, D-19, D-21)', () => {
  let db: TaskPlannerDatabase;
  let threadId: string;
  let statuses: ChatTurnStatus[];
  let approvals: ChatTurnApprovalInfo[];

  const runtimeWith = (runLoop: LoopScript, extra: Partial<ChatTurnRuntimeDeps> = {}) => {
    const deps = {
      runLoop: runLoop as unknown as ChatTurnRuntimeDeps['runLoop'],
      saveMessage,
      describeMutation: async () => 'Cập nhật tác vụ "A"',
      db,
      onStatus: (s: ChatTurnStatus) => statuses.push(s),
      onAwaitingApproval: (i: ChatTurnApprovalInfo) => approvals.push(i),
      ...extra,
    } as ChatTurnRuntimeDeps;
    return createChatTurnRuntime(deps);
  };

  const messageRows = async () => getMessagesByThreadId(threadId, db);

  beforeEach(async () => {
    db = new TaskPlannerDatabase(`test-turn-team-${Date.now()}-${Math.random()}`);
    const thread = await createOrGetThread({ scopeType: 'cr', entityId: 'p-1' }, db);
    threadId = thread.id;
    statuses = [];
    approvals = [];
  });

  afterEach(async () => {
    await db.delete();
  });

  it('writes no user row and exactly one assistant row when persistUserMessage is false', async () => {
    const runtime = runtimeWith(async () => ({ fullResponse: 'báo cáo', tokenUsage: {} }));
    const outcome = await runtime.start(makeRequest({ threadId, persistUserMessage: false }));

    expect(outcome.phase).toBe('complete');
    expect(outcome.userMessageId).toBeNull();
    const rows = await messageRows();
    expect(rows.filter((row) => row.role === 'user')).toHaveLength(0);
    expect(rows.filter((row) => row.role === 'assistant')).toHaveLength(1);
  });

  it('refuses every mutation under mutationPolicy read-only without parking', async () => {
    let checked: { proceed: boolean; cancellationResult?: string } | undefined;
    const runtime = runtimeWith(async (options) => {
      checked = await options.onMutationCheck?.('update_task', { id: 't-1' });
      return { fullResponse: 'không ghi', tokenUsage: {} };
    });

    await runtime.start(makeRequest({ threadId, mutationPolicy: 'read-only', autoApprove: true }));

    expect(checked?.proceed).toBe(false);
    expect(JSON.parse(checked?.cancellationResult ?? '{}')).toMatchObject({
      cancelled: true,
      code: 'READ_ONLY_EMPLOYEE',
    });
    expect(statuses).not.toContain('awaiting-approval');
    expect(approvals).toHaveLength(0);
  });

  it('refuses an artifact patch under read-only before the artifact branch', async () => {
    const preparePatch = vi.fn();
    let checked: { proceed: boolean; cancellationResult?: string } | undefined;
    const runtime = runtimeWith(
      async (options) => {
        checked = await options.onMutationCheck?.('patch_artifact_section', { target: 'note', id: 'note-1', sectionId: '1.1' });
        return { fullResponse: 'không ghi', tokenUsage: {} };
      },
      { preparePatch }
    );

    await runtime.start(makeRequest({ threadId, mutationPolicy: 'read-only' }));

    expect(checked?.proceed).toBe(false);
    expect(preparePatch).not.toHaveBeenCalled();
    expect(statuses).not.toContain('awaiting-approval');
  });

  // 39-04 D-04/D-05: `propose_skill_version` is not mutation-classified, so a read-only
  // employee turn must neither refuse it nor park it. Driven through the REAL loop, because
  // the runtime hook refuses unconditionally — the gate that decides is `isMutationTool`.
  it('lets propose_skill_version through a read-only turn without refusing or parking', async () => {
    mockStreamChatEvents.mockReset();
    mockExecuteDynamicMcpTool.mockClear();
    let round = 0;
    mockStreamChatEvents.mockImplementation(async function* () {
      round += 1;
      if (round === 1) {
        yield {
          type: 'tool_calls',
          calls: [{
            id: 'call-propose',
            type: 'function',
            function: { name: 'propose_skill_version', arguments: '{"name":"A"}' },
          }],
        };
      } else {
        yield { type: 'text', delta: 'Đã đề xuất.' };
      }
    });

    const toolEvents: ChatTurnToolEvent[] = [];
    const runtime = runtimeWith(
      (options) => runAiOrchestratorLoop(options),
      { onToolEvent: (event: ChatTurnToolEvent) => toolEvents.push(event) }
    );

    const outcome = await runtime.start(
      makeRequest({ threadId, mutationPolicy: 'read-only', tools: [] })
    );

    const result = toolEvents.find((event) => event.phase === 'result');
    expect(result?.name).toBe('propose_skill_version');
    // IN-05: this proves the read-only gate does not refuse `propose_skill_version` and the
    // call reaches the MCP dispatcher. `executeDynamicMcpTool` is the fall-through, so this
    // is NOT coverage of `executeTeamTool` or of a team-tool handler.
    expect(mockExecuteDynamicMcpTool).toHaveBeenCalledWith(
      'propose_skill_version',
      { name: 'A' },
      expect.anything(),
      expect.anything()
    );
    expect(JSON.parse(result?.result ?? '{}')).toEqual({ versionId: 'version-1' });
    expect(result?.result ?? '').not.toContain('error');
    expect(result?.result ?? '').not.toContain('READ_ONLY_EMPLOYEE');
    expect(result?.result ?? '').not.toContain('refused');
    expect(statuses).not.toContain('awaiting-approval');
    expect(approvals).toHaveLength(0);
    expect(outcome.phase).toBe('complete');
  });

  it('still parks a lead mutation under the default policy', async () => {
    const runtime = runtimeWith(async (options) => {
      await options.onMutationCheck?.('update_task', { id: 't-1' });
      return { fullResponse: 'ok', tokenUsage: {} };
    });
    const turn = runtime.start(makeRequest({ threadId, mutationPolicy: 'approve' }));
    await waitForStatus(() => statuses.includes('awaiting-approval'));
    expect(approvals).toHaveLength(1);
    runtime.resolveApproval(true);
    expect((await turn).phase).toBe('complete');
  });

  it('persists all four attribution fields into the stored assistant row', async () => {
    const runtime = runtimeWith(async () => ({ fullResponse: 'báo cáo', tokenUsage: {} }));
    await runtime.start(makeRequest({
      threadId,
      persistUserMessage: false,
      agentId: 'agent-1',
      agentName: 'Lan',
      agentKind: 'employee',
      messageKind: 'report',
    }));

    const [row] = (await messageRows()).filter((m) => m.role === 'assistant');
    expect(row).toMatchObject({
      agentId: 'agent-1',
      agentName: 'Lan',
      agentKind: 'employee',
      messageKind: 'report',
    });
  });

  it('reports cumulative monotonically non-decreasing usage after each round', async () => {
    const seen: ChatTokenUsage[] = [];
    const runtime = runtimeWith(
      async (options) => {
        options.onUsage?.({ promptTokens: 10, completionTokens: 5, totalTokens: 15 });
        options.onUsage?.({ promptTokens: 2, completionTokens: 3, totalTokens: 5 });
        return { fullResponse: 'ok', tokenUsage: { totalTokens: 20 } };
      },
      { onUsage: (usage: ChatTokenUsage) => seen.push({ ...usage }) }
    );

    await runtime.start(makeRequest({ threadId }));

    expect(seen).toHaveLength(2);
    expect(seen[0]).toEqual({ promptTokens: 10, completionTokens: 5, totalTokens: 15 });
    expect(seen[1]).toEqual({ promptTokens: 12, completionTokens: 8, totalTokens: 20 });
    for (let i = 1; i < seen.length; i += 1) {
      expect(seen[i]!.totalTokens!).toBeGreaterThanOrEqual(seen[i - 1]!.totalTokens!);
    }
  });

  it('forwards beforeToolRound into the loop bound to the turn signal', async () => {
    const rounds: number[] = [];
    const signals: AbortSignal[] = [];
    let loopSignal: AbortSignal | undefined;
    const steer: ChatCompletionMessage[] = [
      { role: 'user', content: '[Chỉ đạo từ người dùng] đổi hướng' },
    ];
    let returned: ChatCompletionMessage[] | void = undefined;
    const runtime = runtimeWith(async (options) => {
      loopSignal = options.signal;
      expect(typeof options.beforeToolRound).toBe('function');
      returned = await options.beforeToolRound?.(2);
      return { fullResponse: 'ok', tokenUsage: {} };
    });

    await runtime.start(makeRequest({
      threadId,
      beforeToolRound: async (round, signal) => {
        rounds.push(round);
        signals.push(signal);
        return steer;
      },
    }));

    expect(rounds).toEqual([2]);
    expect(signals[0]).toBe(loopSignal);
    // The hook merges its drain with anything injected, so the array is rebuilt.
    expect(returned).toEqual(steer);
  });

  // 37.1 §4.2: `beforeToolRound` is the ONE way a message reaches a running turn. There is
  // no second injection channel, so a request without a hook gets none — no hidden buffer.
  it('omits the round hook when the request has none', async () => {
    let loopOptions: AiOrchestratorLoopOptions | undefined;
    const runtime = runtimeWith(async (options) => {
      loopOptions = options;
      return { fullResponse: 'ok', tokenUsage: {} };
    });

    await runtime.start(makeRequest({ threadId }));

    expect(Object.hasOwn(loopOptions!, 'beforeToolRound')).toBe(false);
  });

  // Phase 47 D-13: the explicit remote scope target must reach the loop options so the
  // loop-internal dispatch fallback can use it when no host executeToolFn is supplied.
  it('forwards request.remoteTarget into loop options', async () => {
    const target = { sshConfigId: 'ssh-prod', repoPath: '/srv/repo', branch: 'feature/x' };
    let loopOptions: AiOrchestratorLoopOptions | undefined;
    const runtime = runtimeWith(async (options) => {
      loopOptions = options;
      return { fullResponse: 'ok', tokenUsage: {} };
    });

    await runtime.start(makeRequest({ threadId, remoteTarget: target }));

    expect((loopOptions as any).remoteTarget).toEqual(target);
  });
});

async function waitForStatus(predicate: () => boolean, timeoutMs = 2000): Promise<void> {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) throw new Error('waitForStatus timed out');
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}
