/**
 * Game roster primitives — a LEAF module on purpose.
 *
 * `turnAdapter` and `runtime/gamePrompt` need the roster tool definition, the snapshot helper and
 * the broadcast channel constant at module scope. `aiOfficeGameChat` imports `buildTurn` back, so
 * taking these from `aiOfficeGameChat` would create the cycle
 * `turnAdapter → aiOfficeGameChat → turnAdapter` and blow up as `undefined is not a function`
 * depending on evaluation order. Nothing here imports from `components/ai/*`.
 *
 * `aiOfficeGameChat` re-exports all of it, so existing call sites and tests keep their imports.
 */

/** Game-owned read-only roster tool — status + real capability/skill, never the team ledger. */
export const GAME_ROSTER_TOOL = 'office_roster';

/** The channel name that addresses the whole roster at once. */
export const GAME_BROADCAST_CHANNEL = 'broadcast';

export interface GameRosterEntry {
  id: string;
  name: string;
  role: string;
  state: 'idle' | 'walking' | 'sitting' | 'working';
  queue: number;
  capability?: string | undefined;
  skill?: string | undefined;
  isLead?: boolean | undefined;
}

export function gameRosterToolDefinition() {
  return {
    type: 'function' as const,
    function: {
      name: GAME_ROSTER_TOOL,
      description:
        'Liệt kê roster văn phòng: trạng thái bận/rảnh, số việc xếp hàng, capability/kỹ năng thật và leader duy nhất. Dùng để phân việc hợp lý.',
      parameters: { type: 'object' as const, properties: {}, required: [] as string[] },
    },
  };
}

export function gameRosterSnapshot(entries: readonly GameRosterEntry[]): string {
  return JSON.stringify({ leader: entries.find((e) => e.isLead)?.id ?? null, agents: entries });
}
