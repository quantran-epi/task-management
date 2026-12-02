import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import type { ChatScopeType } from '../../src/types/models';
import {
  TURN_OWNER_MISMATCH,
  assertConversationScope,
  isChatScopeType,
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

  describe('isChatScopeType — the whitelist both untrusted readers use', () => {
    it('accepts every scope in the union and nothing else', () => {
      for (const scope of ALL_SCOPES) expect(isChatScopeType(scope)).toBe(true);
      expect(isChatScopeType('TEAM')).toBe(false);
      expect(isChatScopeType('')).toBe(false);
      expect(isChatScopeType('constructor')).toBe(false);
    });

    it('rejects non-strings without throwing', () => {
      // Comes from `JSON.parse` of localStorage and from a URL query, so it can be anything.
      for (const value of [undefined, null, 1, {}, [], true]) {
        expect(isChatScopeType(value)).toBe(false);
      }
    });

    it('both untrusted readers actually call it, instead of casting', () => {
      // The guard is worth nothing if the call sites go back to `as ChatScopeType`. Pinned at the
      // source because neither reader is reachable from jsdom (one is a Tauri popout window, one
      // is a `useState` initializer behind `localStorage`).
      const context = readFileSync('src/context/AIChatContext.tsx', 'utf8');
      const popout = readFileSync('src/views/AIPopoutView.tsx', 'utf8');
      expect(context).toContain('isChatScopeType(parsed.type)');
      expect(popout.match(/isChatScopeType\(/g)?.length ?? 0).toBeGreaterThanOrEqual(3);
      // Strip comments: the popout's own comment quotes the cast it replaced.
      const code = (src: string) => src.replace(/\/\/.*$/gm, '');
      expect(code(context)).not.toMatch(/\bas ChatScopeType\b/);
      expect(code(popout)).not.toMatch(/\bas ChatScopeType\b/);
    });
  });
});
