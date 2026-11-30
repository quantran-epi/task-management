/**
 * Game capability text — a LEAF module for the same reason as `gameRoster`: `gamePrompt` needs
 * `gameCapabilityPrompt` at module scope while `aiOfficeGameChat` imports `buildTurn` back.
 * Only depends on the connector config services and the db type.
 */
import type { TaskPlannerDatabase } from '../../../db';
import { getOracleToolConfig } from '../../../services/ai/oracleSqlclService';
import { getSshFsToolConfig } from '../../../services/ai/sshFsToolService';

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
