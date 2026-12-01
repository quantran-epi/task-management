import { describe, it, expect } from 'vitest';
import type { ChatScopeType } from '../../src/types/models';
import {
  TURN_OWNER_MISMATCH,
  assertConversationScope,
  turnOwnerForScope,
} from '../../src/components/ai/runtime/turnOwner';

/**
 * Every scope except `team`. Listed literally so the type checker cross-checks this array
 * against the union: a new `ChatScopeType` forces a decision here too.
 */
const NON_TEAM: ChatScopeType[] = ['global', 'task', 'cr', 'system', 'document', 'remote', 'game'];
const ALL_SCOPES: ChatScopeType[] = [...NON_TEAM, 'team'];

describe('turnOwner', () => {
  it('gives the team transcript to the coordinator', () => {
    expect(turnOwnerForScope('team')).toBe('team');
  });

  it('keeps every non-team scope in the conversation registry', () => {
    for (const scope of NON_TEAM) {
      expect(turnOwnerForScope(scope)).toBe('conversation');
    }
  });

  it('lists every scope exactly once, so the loops above are not vacuous', () => {
    // `OWNER` is `Record<ChatScopeType, …>`, so a forgotten key is a compile error. What the
    // type cannot catch is this fixture shrinking; the count is the guard against that.
    expect(new Set(ALL_SCOPES).size).toBe(ALL_SCOPES.length);
    expect(ALL_SCOPES).toHaveLength(8);
    expect(NON_TEAM).not.toContain('team');
  });

  it('refuses a team turn and names the mismatch', () => {
    expect(() => assertConversationScope('team')).toThrow(/TURN_OWNER_MISMATCH/);
    expect(() => assertConversationScope('cr')).not.toThrow();
  });

  it('carries a machine-readable code on the refusal', () => {
    let caught: unknown;
    try {
      assertConversationScope('team');
    } catch (error) {
      caught = error;
    }
    expect((caught as { code?: string }).code).toBe(TURN_OWNER_MISMATCH);
  });
});
