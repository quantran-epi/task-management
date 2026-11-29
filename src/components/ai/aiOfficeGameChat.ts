/**
 * Game chat adapter. Shares the drawer's AI engine/tool payload (including configured
 * Oracle connectors) but owns its own thread/history — no team assignment or chat data.
 */
import type { TaskPlannerDatabase } from '../../db';
import { getOracleToolConfig } from '../../services/ai/oracleSqlclService';
import { getSshFsToolConfig } from '../../services/ai/sshFsToolService';
import { getToolsForTurnWithRemote } from '../../services/ai/chatTurnTools';
import { runAiOrchestratorLoop } from '../../services/ai/aiOrchestratorLoop';
import { getNineRouterApiKey, getNineRouterConfig } from '../../services/ai/nineRouterTokenService';

export interface GameCapability {
  oracleReady: boolean;
  sshReady: boolean;
}

/** Readiness is config existence only; never expose connection strings or credentials. */
export async function gameCapabilities(db: TaskPlannerDatabase): Promise<GameCapability> {
  const [oracle, ssh] = await Promise.all([
    getOracleToolConfig(db).catch(() => null),
    getSshFsToolConfig(db).catch(() => null),
  ]);
  return {
    oracleReady: Boolean(oracle?.sshConfigId && oracle?.connectionString),
    sshReady: Boolean(ssh?.sshConfigId),
  };
}

/** Explicit capability text so the model never claims "no database access" when tools exist. */
export function gameCapabilityPrompt(capability: GameCapability): string {
  const oracle = capability.oracleReady
    ? 'Có kết nối Oracle được cấu hình: oracle_list_connections / oracle_query / oracle_describe là tools thật, dùng chúng khi cần schema hoặc dữ liệu main1/main. Không nói là thiếu credentials/mạng khi connector đã sẵn.'
    : 'Chưa cấu hình kết nối Oracle. Nếu được hỏi về Oracle, nói rõ chưa có connector được cấu hình trong phiên này.';
  const ssh = capability.sshReady
    ? 'Có cấu hình SSH FS; dùng ssh_read_tools khi cần đọc repo.'
    : 'Chưa cấu hình SSH FS cho phiên này.';
  return [
    'Bạn là trợ lý trong Văn phòng AI của TaskMate. Trả lời bằng Markdown, ngắn gọn, đúng sự thật.',
    'Chỉ dùng công cụ được cung cấp trong payload này; không bịa dữ liệu hay từ chối capability có thật.',
    oracle,
    ssh,
    'Game chat chỉ dùng chung engine/tools/capability với AI chat; không đọc assignment hay ledger của nhóm.',
  ].join('\n');
}

/** Same payload gate as the drawer, without any team flag or shared chat history. */
export function gameToolsForTurn(capability: GameCapability) {
  return getToolsForTurnWithRemote({
    effectiveAnalysisMode: true,
    standaloneCapability: true,
    globalSshConfigReady: capability.sshReady,
    hasRemoteTarget: false,
    oracleConfigReady: capability.oracleReady,
  });
}

export interface GameChatTurnInput {
  db: TaskPlannerDatabase;
  prompt: string;
  history: readonly { role: 'user' | 'agent'; text: string; agentId?: string | undefined }[];
  recipients: readonly { id: string; name: string; role: string }[];
  channel: string;
  onDelta?: (delta: string) => void;
}

/** One real engine turn with game-owned transcript. Returns plain text for markdown rendering. */
export async function runGameChatTurn(input: GameChatTurnInput): Promise<string> {
  const [apiKey, config, capability] = await Promise.all([
    getNineRouterApiKey(input.db),
    getNineRouterConfig(input.db),
    gameCapabilities(input.db),
  ]);
  if (!apiKey?.trim()) throw new Error('Chưa cấu hình API Key AI trong Cài đặt.');
  const names = input.recipients.map((agent) => `${agent.id} (${agent.name} · ${agent.role})`).join(', ');
  const system = [
    gameCapabilityPrompt(capability),
    input.channel === 'broadcast'
      ? `Tin này gửi tới toàn bộ roster: ${names}. Gắn tên agent khi trả lời cho từng người.`
      : `Tin này gửi tới ${names}. Trả lời với tư cách agent này.`,
  ].join('\n\n');
  const outcome = await runAiOrchestratorLoop({
    endpoint: config.endpoint,
    apiKey,
    model: config.defaultModel,
    messages: [
      { role: 'system', content: system },
      ...input.history.map((turn) => ({ role: turn.role === 'agent' ? 'assistant' as const : 'user' as const, content: turn.text })),
      { role: 'user', content: input.prompt },
    ],
    tools: gameToolsForTurn(capability),
    db: input.db,
    ...(input.onDelta ? { onTextChunk: input.onDelta } : {}),
  });
  return outcome.cleanResponse.trim() || 'Không có phản hồi từ engine AI.';
}
