import type { ChatScopeType } from '../../../types/models';

/** Which owner admits a turn for this chat scope. `team` is coordinator-only, forever. */
export type TurnOwner = 'conversation' | 'team';

/**
 * Total map (not a switch with a default): adding a `ChatScopeType` becomes a compile error
 * here rather than a silent route to the conversation registry.
 */
const OWNER: Record<ChatScopeType, TurnOwner> = {
  global: 'conversation',
  task: 'conversation',
  cr: 'conversation',
  system: 'conversation',
  document: 'conversation',
  remote: 'conversation',
  game: 'conversation',
  // The team transcript is owned by `teamRunCoordinator` (scheduler + leadTurnChain +
  // per-agent runtimes). Handing it to the conversation registry would create a SECOND
  // owner for one turn and break "chat row ⇒ log row in one transaction".
  team: 'team',
};

export function turnOwnerForScope(type: ChatScopeType): TurnOwner {
  return OWNER[type];
}

/**
 * Whitelist for the two places that read a scope TYPE from outside the app (the popout window's
 * URL hash and the persisted `planner:ai_chat_scope`), both of which used to `as ChatScopeType` a
 * string nobody validated. Derived from `OWNER` so it cannot drift from the union.
 */
const SCOPE_TYPES: ReadonlySet<string> = new Set(Object.keys(OWNER));

export function isChatScopeType(value: unknown): value is ChatScopeType {
  return typeof value === 'string' && SCOPE_TYPES.has(value);
}

/**
 * Admission, not shape: a scope whose turn this shell may own. `isChatScopeType('team')` is true —
 * the team transcript EXISTS and is a valid ChatScopeType — but the drawer must never create a tab
 * for it, because `teamRunCoordinator` owns that transcript. Opening one here let `/clear` delete
 * the team's visible messages and could persist a scope row the backup validator rejects.
 */
export function isConversationScopeType(value: unknown): value is ChatScopeType {
  return isChatScopeType(value) && OWNER[value] === 'conversation';
}

export interface TrustedScope {
  type: ChatScopeType;
  id?: string | undefined;
  title?: string | undefined;
}

/** The persisted `planner:ai_chat_scope` value. Any JSON can be in there; admission is ours. */
export function parsePersistedScope(raw: string | null | undefined): TrustedScope | null {
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object') return null;
  const candidate = parsed as Partial<TrustedScope>;
  if (!isConversationScopeType(candidate.type)) return null;
  return {
    type: candidate.type,
    id: typeof candidate.id === 'string' ? candidate.id : undefined,
    title: typeof candidate.title === 'string' ? candidate.title : undefined,
  };
}

/** `?scopeType=…&scopeId=…&scopeTitle=…` from the popout's URL hash. */
export function parseScopeFromHash(hash: string): TrustedScope | null {
  const pick = (name: string): string | undefined => {
    const match = hash.match(new RegExp(`[?&]${name}=([^&]+)`));
    if (!match?.[1]) return undefined;
    try {
      return decodeURIComponent(match[1]);
    } catch {
      return undefined; // malformed escape is as untrusted as the value itself
    }
  };
  const type = pick('scopeType');
  if (!isConversationScopeType(type)) return null;
  return { type, id: pick('scopeId'), title: pick('scopeTitle') };
}

export const TURN_OWNER_MISMATCH = 'TURN_OWNER_MISMATCH';

// ponytail: no drawer shell renders a coordinator-owned team turn, so there is no router here —
// add one when a real path opens team chat inside the drawer (`openChat({type:'team'})`).
/** Shell-side guard: refuse before `registry.submit`, so no queue entry is ever created. */
export function assertConversationScope(type: ChatScopeType): void {
  if (OWNER[type] === 'team') {
    const error = new Error(`${TURN_OWNER_MISMATCH}: ${type} is owned by the team coordinator`);
    (error as Error & { code: string }).code = TURN_OWNER_MISMATCH;
    throw error;
  }
}
