/**
 * Tool payload parity (DESIGN Rev 8c §3, Task B).
 *
 * One pure function builds the advertised tool list for BOTH shells, so "drawer and game see the
 * same DB/SSH/Oracle tools for the same config" is a property of the code, not of two call sites
 * that must be kept in sync by hand. It is a thin wrapper: `getToolsForTurnWithRemote` keeps its
 * signature (many tests pin it), and the only difference between shells is the game's extra tools
 * and the intent pruning both already use.
 */
import {
  getToolsForTurnWithRemote,
  type RemoteTurnToolOptions,
} from '../../../services/ai/chatTurnTools';
import type { AiToolDefinition } from '../../../services/ai/aiTools';

/**
 * Extra tool handlers are game-owned and dispatched BEFORE `dispatchAiToolCall`. The allowlist is
 * what stops a handler from silently shadowing a same-named TaskMate DB tool: a name that is not
 * declared here is refused outright, so a future `office_roster` in `AI_DATABASE_TOOLS` still
 * reaches the DB path unless someone deliberately adds it here.
 */
export const GAME_EXTRA_TOOL_HANDLERS: Readonly<Record<string, true>> = Object.freeze({
  office_roster: true,
});

export class ExtraToolNotAllowlistedError extends Error {
  constructor(name: string) {
    super(`EXTRA_TOOL_NOT_ALLOWLISTED: ${name}`);
    this.name = 'ExtraToolNotAllowlistedError';
  }
}

/** The same extra tool advertised twice would render two cards and run one handler. */
export class ExtraToolDuplicateError extends Error {
  constructor(name: string) {
    super(`EXTRA_TOOL_DUPLICATE: ${name}`);
    this.name = 'ExtraToolDuplicateError';
  }
}

/**
 * An extra tool whose name already exists in the base payload. Refused rather than deduped:
 * extra handlers run BEFORE `dispatchAiToolCall`, so letting the MCP card through while the
 * game handler answers would advertise one thing and run another.
 */
export class ExtraToolCollidesWithBaseError extends Error {
  constructor(name: string) {
    super(`EXTRA_TOOL_COLLIDES_WITH_BASE: ${name}`);
    this.name = 'ExtraToolCollidesWithBaseError';
  }
}

/** Throws for any extra tool definition whose name is not in the declared allowlist. */
export function assertExtraToolsAllowlisted(tools: readonly AiToolDefinition[] | undefined): void {
  for (const tool of tools ?? []) {
    if (!Object.hasOwn(GAME_EXTRA_TOOL_HANDLERS, tool.function.name)) {
      throw new ExtraToolNotAllowlistedError(tool.function.name);
    }
  }
}

/** Throws for any registered extra handler whose name is not in the declared allowlist. */
export function assertExtraToolHandlersAllowlisted(
  handlers: Readonly<Record<string, unknown>> | undefined
): void {
  for (const name of Object.keys(handlers ?? {})) {
    if (!Object.hasOwn(GAME_EXTRA_TOOL_HANDLERS, name)) {
      throw new ExtraToolNotAllowlistedError(name);
    }
  }
}

/**
 * `extraTools` advertises what the handlers can answer. A tool with no handler is a dead card in
 * the prompt; a handler with no tool is unreachable. Requiring the same key set keeps them honest.
 */
export function assertExtraToolKeySetMatches(
  tools: readonly AiToolDefinition[] | undefined,
  handlers: Readonly<Record<string, unknown>> | undefined
): void {
  const toolNames = (tools ?? []).map((tool) => tool.function.name);
  // A duplicated name would pass a join() comparison by accident (`a,a` vs `a`) — compare sets,
  // then refuse the duplicate explicitly instead of silently advertising two cards.
  const uniqueToolNames = [...new Set(toolNames)].sort();
  if (uniqueToolNames.length !== toolNames.length) {
    const seen = new Set<string>();
    for (const name of toolNames) {
      if (seen.has(name)) throw new ExtraToolDuplicateError(name);
      seen.add(name);
    }
  }
  const handlerNames = Object.keys(handlers ?? {}).sort();
  // Element-wise, never `join(',')`: a handler literally named `a,b` used to compare equal to
  // two handlers named `a` and `b`.
  const sameLength = uniqueToolNames.length === handlerNames.length;
  const sameNames = sameLength && uniqueToolNames.every((name, i) => name === handlerNames[i]);
  if (!sameNames) {
    throw new ExtraToolNotAllowlistedError(
      `KEY_SET_MISMATCH tools=[${uniqueToolNames.join(',')}] handlers=[${handlerNames.join(',')}]`
    );
  }
}

export interface ToolPayloadInput extends RemoteTurnToolOptions {
  /** Which shell is asking. Today only the game adds extra tools; parity is the point. */
  shell: 'drawer' | 'game';
  /** Game-owned tools (roster). Must be allowlisted; deduped against the base payload. */
  extraTools?: AiToolDefinition[];
}

export function buildToolPayload(input: ToolPayloadInput): AiToolDefinition[] {
  const { shell: _shell, extraTools, ...remoteOptions } = input;
  void _shell;

  const base = getToolsForTurnWithRemote(remoteOptions);
  if (!extraTools || extraTools.length === 0) return base;

  assertExtraToolsAllowlisted(extraTools);
  // Refuse a duplicate here too: `assertExtraToolKeySetMatches` runs in the adapter only when the
  // caller passes handlers, so a bare `buildToolPayload` call could otherwise ship two cards.
  const seenExtras = new Set<string>();
  for (const tool of extraTools) {
    if (seenExtras.has(tool.function.name)) throw new ExtraToolDuplicateError(tool.function.name);
    seenExtras.add(tool.function.name);
  }

  // Refuse a name collision instead of deduping: extra handlers dispatch BEFORE
  // `dispatchAiToolCall`, so a base tool (e.g. an MCP server advertising `office_roster`) would
  // render one card while the game handler answers it. Blocking here is the only pre-`runLoop`
  // gate, so no turn can ever run with a mismatched payload.
  const baseNames = new Set(base.map((tool) => tool.function.name));
  for (const tool of extraTools) {
    if (baseNames.has(tool.function.name)) {
      throw new ExtraToolCollidesWithBaseError(tool.function.name);
    }
  }
  return [...base, ...extraTools];
}
