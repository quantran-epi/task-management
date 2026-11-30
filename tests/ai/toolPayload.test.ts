/**
 * Task B: one payload builder for both shells (DESIGN Rev 8c §3).
 *
 * The parity claim is what matters: for the same config, `shell:'drawer'` and `shell:'game'`
 * must advertise the SAME DB/SSH/Oracle tools. The only legitimate differences are the game's
 * allowlisted extra tools and the intent pruning both already share.
 */
import { describe, it, expect } from 'vitest';
import {
  GAME_EXTRA_TOOL_HANDLERS,
  buildToolPayload,
  ExtraToolNotAllowlistedError,
  ExtraToolCollidesWithBaseError,
  assertExtraToolHandlersAllowlisted,
  assertExtraToolKeySetMatches,
} from '../../src/components/ai/runtime/toolPayload';
import type { AiToolDefinition } from '../../src/services/ai/aiTools';
import type { IntentLabel } from '../../src/services/ai/intentRouter';

const names = (tools: readonly AiToolDefinition[]) =>
  tools.map((tool) => tool.function.name).sort();

/** A stand-in for `gameRosterToolDefinition()` — same allowlisted name, minimal shape. */
const rosterTool = (): AiToolDefinition => ({
  type: 'function',
  function: {
    name: 'office_roster',
    description: 'roster',
    parameters: { type: 'object', properties: {}, required: [] },
  },
});

const BASE = {
  effectiveAnalysisMode: true,
  globalSshConfigReady: true,
  oracleConfigReady: true,
  hasRemoteTarget: false,
  standaloneCapability: false,
  intent: null as IntentLabel | null,
};

describe('buildToolPayload', () => {
  it('returns the identical tool set for both shells on the same config', () => {
    const drawer = buildToolPayload({ ...BASE, shell: 'drawer', dynamicMcpTools: [] });
    const game = buildToolPayload({ ...BASE, shell: 'game', dynamicMcpTools: [] });
    expect(names(game)).toEqual(names(drawer));
  });

  it('adds only the allowlisted extra tools, keeping the base set intact', () => {
    const base = buildToolPayload({ ...BASE, shell: 'drawer', dynamicMcpTools: [] });
    const game = buildToolPayload({
      ...BASE,
      shell: 'game',
      dynamicMcpTools: [],
      extraTools: [rosterTool()],
    });
    expect(names(game)).toEqual([...names(base), 'office_roster'].sort());
  });

  it('applies the same intent pruning for both shells', () => {
    const input = { ...BASE, intent: 'overdue' as IntentLabel, dynamicMcpTools: [] };
    const drawer = buildToolPayload({ ...input, shell: 'drawer' });
    const game = buildToolPayload({ ...input, shell: 'game' });
    expect(names(drawer)).toEqual(names(game));
  });

  it('refuses an extra tool whose name collides with the base payload', () => {
    // The realistic collision: a configured MCP server exposes `office_roster`. Extra handlers
    // run BEFORE `dispatchAiToolCall`, so appending it would show the MCP card but run the game
    // handler. The payload builder refuses the turn instead.
    const mcpRoster: AiToolDefinition = {
      type: 'function',
      function: { name: 'office_roster', description: 'from mcp', parameters: { type: 'object', properties: {} } },
    };
    expect(() =>
      buildToolPayload({
        ...BASE,
        // Analysis mode filters dynamic MCP tools down to the read-only allowlist;
        // `office_roster` is not on it, so the collision only exists when the filter is off.
        effectiveAnalysisMode: false,
        shell: 'game',
        dynamicMcpTools: [mcpRoster],
        extraTools: [rosterTool()],
      })
    ).toThrow('EXTRA_TOOL_COLLIDES_WITH_BASE: office_roster');
    expect(() =>
      buildToolPayload({
        ...BASE,
        effectiveAnalysisMode: false,
        shell: 'game',
        dynamicMcpTools: [mcpRoster],
        extraTools: [rosterTool()],
      })
    ).toThrow(ExtraToolCollidesWithBaseError);
  });

  it('still appends an extra tool whose name is absent from the base payload', () => {
    const base = buildToolPayload({ ...BASE, shell: 'drawer', dynamicMcpTools: [] });
    expect(names(base)).not.toContain('office_roster');
    const game = buildToolPayload({
      ...BASE,
      shell: 'game',
      dynamicMcpTools: [],
      extraTools: [rosterTool()],
    });
    expect(names(game)).toContain('office_roster');
    expect(game).toHaveLength(base.length + 1);
  });

  it('refuses an extra tool whose name is not allowlisted even if it duplicates a base name', () => {
    const base = buildToolPayload({ ...BASE, shell: 'drawer', dynamicMcpTools: [] });
    const colliding = base[0]!;
    expect(() =>
      buildToolPayload({
        ...BASE,
        shell: 'game',
        dynamicMcpTools: [],
        extraTools: [
          { ...rosterTool(), function: { ...rosterTool().function, name: colliding.function.name } },
        ],
      })
    ).toThrow(ExtraToolNotAllowlistedError);
  });

  it('refuses an extra tool whose name is not allowlisted', () => {
    expect(() =>
      buildToolPayload({
        ...BASE,
        shell: 'game',
        dynamicMcpTools: [],
        extraTools: [
          { ...rosterTool(), function: { ...rosterTool().function, name: 'delete_everything' } },
        ],
      })
    ).toThrow(ExtraToolNotAllowlistedError);
  });

  it('declares office_roster as the only game-owned handler today', () => {
    expect(Object.keys(GAME_EXTRA_TOOL_HANDLERS)).toEqual(['office_roster']);
  });

  it('refuses a set comparison defeated by a comma in a handler name (B-LOW-1)', () => {
    // `['a','b']` and `['a,b']` used to compare equal through join(','). A handler key can
    // legitimately be any string, so the comparison must be element-wise.
    const toolA = {
      type: 'function' as const,
      function: { name: 'a', description: '', parameters: { type: 'object' as const, properties: {} } },
    };
    const toolB = {
      type: 'function' as const,
      function: { name: 'b', description: '', parameters: { type: 'object' as const, properties: {} } },
    };
    expect(() =>
      assertExtraToolKeySetMatches([toolA, toolB], { 'a,b': () => '' } as Record<string, () => string>)
    ).toThrow(ExtraToolNotAllowlistedError);
  });

  it('refuses a duplicated extra tool instead of advertising two cards (B-LOW-2)', () => {
    expect(() => assertExtraToolKeySetMatches([rosterTool(), rosterTool()], { office_roster: () => '' }))
      .toThrow('EXTRA_TOOL_DUPLICATE: office_roster');
    // The bare builder must refuse it too: a caller that passes no handlers never reaches the
    // key-set check, and two identical cards would still be advertised.
    expect(() =>
      buildToolPayload({ ...BASE, shell: 'game', dynamicMcpTools: [], extraTools: [rosterTool(), rosterTool()] })
    ).toThrow('EXTRA_TOOL_DUPLICATE: office_roster');
  });

  it('refuses an allowlisted handler whose tool set differs from the handler set', () => {
    expect(() =>
      assertExtraToolKeySetMatches([rosterTool()], { office_roster: () => '' })
    ).not.toThrow();
    expect(() => assertExtraToolKeySetMatches([rosterTool()], {})).toThrow(
      ExtraToolNotAllowlistedError
    );
    expect(() =>
      assertExtraToolKeySetMatches([], { office_roster: () => '' })
    ).toThrow(ExtraToolNotAllowlistedError);
  });

  it('refuses an unlisted handler name', () => {
    expect(() =>
      assertExtraToolHandlersAllowlisted({ mystery_tool: () => '' })
    ).toThrow('EXTRA_TOOL_NOT_ALLOWLISTED: mystery_tool');
  });

  it('keeps SSH and Oracle gating identical across shells for a disabled config', () => {
    const input = {
      ...BASE,
      globalSshConfigReady: false,
      oracleConfigReady: false,
      dynamicMcpTools: [],
    };
    expect(names(buildToolPayload({ ...input, shell: 'game' }))).toEqual(
      names(buildToolPayload({ ...input, shell: 'drawer' }))
    );
  });

  it('advertises the Oracle connector tools when the connector is ready (parity port)', () => {
    // Ported from the removed `gameToolsForTurn(capability)` helper: that function was the second
    // place building a game payload, which is exactly the parity hole `buildToolPayload` closes.
    const ready = buildToolPayload({
      ...BASE,
      shell: 'game',
      dynamicMcpTools: [],
      globalSshConfigReady: true,
      oracleConfigReady: true,
    });
    expect(names(ready)).toEqual(
      expect.arrayContaining(['oracle_query', 'oracle_describe', 'oracle_list_connections'])
    );
    expect(names(ready)).toEqual(
      expect.arrayContaining(['query_tasks', 'get_item_details', 'query_notes'])
    );
    // The removed helper's case also pinned the payload DEPTH, not just a few names.
    expect(names(ready).length).toBeGreaterThan(30);
  });

  it('keeps the standalone capability set identical across shells', () => {
    const input = { ...BASE, standaloneCapability: true, dynamicMcpTools: [] };
    const drawer = buildToolPayload({ ...input, shell: 'drawer' });
    const game = buildToolPayload({ ...input, shell: 'game' });
    expect(names(drawer)).toEqual(names(game));
    // The capability set is the 6 builtins + the 2 history tools + gated addenda for a fully
    // configured SSH/Oracle environment; NEVER the full DB tool catalog.
    expect(drawer.every((tool) => tool.function.name !== 'create_task')).toBe(true);
  });
});
