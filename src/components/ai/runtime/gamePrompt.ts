/**
 * Game prompt assembly (Task D, DESIGN Rev 9 §5 mục 3).
 *
 * Pulled out of `aiOfficeGameChat.prepareGameChatTurn` unchanged in substance: capability text,
 * channel addressing, the leader rule, and the roster snapshot. It lives here so the game turn's
 * prompt is a pure function of `GameHostContext`, sitting beside `turnPrompt` — the drawer's
 * equivalent — instead of inside a module that also owned the runtime wiring.
 */
// Imports point at the LEAF modules, never `aiOfficeGameChat` — that file imports `buildTurn`
// back, so importing it here would close the cycle turnAdapter → gamePrompt → aiOfficeGameChat.
import { GAME_BROADCAST_CHANNEL } from './gameRoster';
import { gameCapabilityPrompt, type GameCapability } from './gameCapability';
import { gameRosterSnapshot, type GameRosterEntry } from './gameRoster';

export interface GameRecipient {
  id: string;
  name: string;
  role: string;
}

export { GAME_BROADCAST_CHANNEL };

export interface GamePromptInput {
  capability: GameCapability;
  channel: string;
  recipients: readonly GameRecipient[];
  roster: readonly GameRosterEntry[];
}

/** One `{role, content}` per system block, in the order the pre-refactor game sent them. */
export function gamePrompt(input: GamePromptInput): Array<{ role: 'system'; content: string }> {
  const names = input.recipients
    .map((agent) => `${agent.id} (${agent.name} · ${agent.role})`)
    .join(', ');
  const leader = input.roster.find((agent) => agent.isLead);
  return [
    gameCapabilityPrompt(input.capability),
    input.channel === GAME_BROADCAST_CHANNEL
      ? `Tin này gửi tới toàn bộ roster: ${names}. Gắn tên agent khi trả lời cho từng người.`
      : `Tin này gửi tới ${names}. Trả lời với tư cách agent này.`,
    leader
      ? `Leader duy nhất: ${leader.name} (${leader.id}). Leader quản lý/chia việc; agent báo cáo/hỏi input qua send_message; brainstorm chỉ khi leader mời.`
      : 'Không có leader trong roster; không tự tạo leader và không dispatch thay leader.',
    `Hiện trạng roster: ${gameRosterSnapshot(input.roster)}. Dùng capability/skill và trạng thái bận/rảnh/xếp hàng để phối hợp; không random, không bịa kỹ năng, không đọc ledger team.`,
  ].map((content) => ({ role: 'system' as const, content }));
}
