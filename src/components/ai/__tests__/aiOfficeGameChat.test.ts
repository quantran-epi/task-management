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
const saveMessage = vi.hoisted(() => vi.fn(async () => ({ id: 'no-op' } as any)));
vi.mock('../../../db/repositories/chatRepo', () => ({ saveMessage }));

import {
  createGameChatTurn,
  gameCapabilities,
  gameCapabilityPrompt,
  gameToolsForTurn,
} from '../aiOfficeGameChat';

const db = {} as Parameters<typeof gameCapabilities>[0];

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

  it('turn đi qua engine loop thật với system prompt + tools, history role assistant', async () => {
    const turn = await createGameChatTurn(db, {
      history: [{ role: 'agent', text: 'chào' }],
      recipients: [{ id: 'a1', name: 'An', role: 'dev' }],
      channel: 'a1',
    });
    await turn.start('có kết nối main1 không?');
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
    let markApproval: () => void = () => undefined;
    const approvalSeen = new Promise<void>((resolve) => { markApproval = resolve; });
    const checks: any[] = [];
    loop.mockImplementationOnce(async (options: any) => {
      const check = await options.onMutationCheck('create_task', { title: 'x' });
      checks.push(check);
      return { fullResponse: 'đã tạo', cleanResponse: 'đã tạo', messages: [], tokenUsage: {}, generatedFiles: [], truncated: false, loopLimitReached: false };
    });
    const turn = await createGameChatTurn(db, {
      history: [], recipients: [{ id: 'a1', name: 'An', role: 'dev' }], channel: 'a1',
    }, { onAwaitingApproval: (info) => { approvals.push(info.toolName); markApproval(); } });
    const started = turn.start('tạo task');
    await approvalSeen;
    expect(approvals).toEqual(['create_task']);
    expect(checks).toEqual([]);
    turn.resolveApproval(true);
    expect(await started).toBe('đã tạo');
    expect(checks).toEqual([{ proceed: true }]);
    expect(saveMessage).not.toHaveBeenCalled();
  });

  it('component render tên agent + markdown pipeline, không in id thô', () => {
    const source = readFileSync('src/components/ai/AIOfficeGame.tsx', 'utf8');
    expect(source).toContain("import { MarkdownContentRenderer } from './ChatMessageBubble'");
    expect(source).toContain('<MarkdownContentRenderer content={message.text} />');
    expect(source).toContain('chatAuthor(message.agentId)');
    expect(source).not.toContain("{message.agentId ?? 'Văn phòng'}");
    expect(source).toContain('createGameChatTurn(');
    expect(source).toContain('chatApproval &&');
    expect(source).toContain('resolveApproval(true)');
    expect(source).not.toContain('streamChatCompletion({');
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
});
