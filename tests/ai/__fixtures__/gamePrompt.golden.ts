/**
 * Game prompt golden (Task D, DESIGN Rev 9c §5.5): two combinations, broadcast and directed.
 *
 * Source of truth is the PRE-REFACTOR game prompt at commit `4e0d5558`, captured by reading the
 * old `prepareGameChatTurn` assembly. The fixture below is that text, so a drift in `gamePrompt`
 * order/wording/separation fails here instead of silently changing what the model is told.
 */
import type { GameCapability } from '../../../src/components/ai/runtime/gameCapability';
import { gamePrompt } from '../../../src/components/ai/runtime/gamePrompt';
import type { GameRosterEntry } from '../../../src/components/ai/runtime/gameRoster';

/** Every readiness combination the old code could produce, asserted as its own block below. */
export const GAME_CAPABILITY_GOLDEN: GameCapability = { oracleReady: true, sshReady: true };

const ROSTER: GameRosterEntry[] = [
  { id: 'emp-1', name: 'Lan', role: 'dev', state: 'idle', queue: 0, isLead: true, skill: 'sql' },
  { id: 'emp-2', name: 'Minh', role: 'qa', state: 'working', queue: 2 },
];

const CAPABILITY_TEXT =
  'Bạn là trợ lý trong Văn phòng AI của TaskMate. Trả lời bằng Markdown, ngắn gọn, đúng sự thật.\n'
  + 'Chỉ dùng công cụ được cung cấp trong payload này; không bịa dữ liệu hay từ chối capability có thật.\n'
  + 'Có kết nối Oracle được cấu hình: oracle_list_connections / oracle_query / oracle_describe là tools thật, dùng chúng khi cần schema hoặc dữ liệu main1/main. Không nói là thiếu credentials/mạng khi connector đã sẵn.\n'
  + 'Có cấu hình SSH FS; dùng ssh_read_tools khi cần đọc repo.\n'
  + 'Game chat chỉ dùng chung engine/tools/capability với AI chat; không đọc assignment hay ledger của nhóm.';

const ROSTER_SNAPSHOT =
  'Hiện trạng roster: {"leader":"emp-1","agents":[{"id":"emp-1","name":"Lan","role":"dev","state":"idle","queue":0,"isLead":true,"skill":"sql"},{"id":"emp-2","name":"Minh","role":"qa","state":"working","queue":2}]}. Dùng capability/skill và trạng thái bận/rảnh/xếp hàng để phối hợp; không random, không bịa kỹ năng, không đọc ledger team.';

/** `broadcast`: names every recipient, asks the model to attribute per agent. */
export const GAME_PROMPT_GOLDEN = {
  sourceCommit: '4e0d5558',
  capability: GAME_CAPABILITY_GOLDEN,
  roster: ROSTER,
  broadcast: [
    { role: 'system', content: CAPABILITY_TEXT },
    {
      role: 'system',
      content:
        'Tin này gửi tới toàn bộ roster: emp-1 (Lan · dev), emp-2 (Minh · qa). Gắn tên agent khi trả lời cho từng người.',
    },
    {
      role: 'system',
      content:
        'Leader duy nhất: Lan (emp-1). Leader quản lý/chia việc; agent báo cáo/hỏi input qua send_message; brainstorm chỉ khi leader mời.',
    },
    { role: 'system', content: ROSTER_SNAPSHOT },
  ],
  directed: [
    { role: 'system', content: CAPABILITY_TEXT },
    { role: 'system', content: 'Tin này gửi tới emp-1 (Lan · dev). Trả lời với tư cách agent này.' },
    {
      role: 'system',
      content:
        'Leader duy nhất: Lan (emp-1). Leader quản lý/chia việc; agent báo cáo/hỏi input qua send_message; brainstorm chỉ khi leader mời.',
    },
    { role: 'system', content: ROSTER_SNAPSHOT },
  ],
} as const;

/** Asserted in `turnAdapter.golden.test.ts`; exported here so the fixture stays data-only. */
export function assertGamePromptGolden(): void {
  const broadcast = gamePrompt({
    capability: GAME_CAPABILITY_GOLDEN,
    channel: 'broadcast',
    recipients: [
      { id: 'emp-1', name: 'Lan', role: 'dev' },
      { id: 'emp-2', name: 'Minh', role: 'qa' },
    ],
    roster: ROSTER,
  });
  const directed = gamePrompt({
    capability: GAME_CAPABILITY_GOLDEN,
    channel: 'emp-1',
    recipients: [{ id: 'emp-1', name: 'Lan', role: 'dev' }],
    roster: ROSTER,
  });
  if (JSON.stringify(broadcast) !== JSON.stringify(GAME_PROMPT_GOLDEN.broadcast)) {
    throw new Error('GAME_PROMPT_GOLDEN.broadcast drifted');
  }
  if (JSON.stringify(directed) !== JSON.stringify(GAME_PROMPT_GOLDEN.directed)) {
    throw new Error('GAME_PROMPT_GOLDEN.directed drifted');
  }
}
