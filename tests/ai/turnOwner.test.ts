import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import type { ChatScopeType } from '../../src/types/models';
import {
  TURN_OWNER_MISMATCH,
  assertConversationScope,
  isChatScopeType,
  isConversationScopeType,
  parsePersistedScope,
  parseScopeFromHash,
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

  describe('admission = shape AND owner', () => {
    it('shape accepts every scope in the union — team included', () => {
      // `team` is a real ChatScopeType with a real transcript; refusing it at SHAPE level would
      // be wrong. The registry simply is not the shell that owns it.
      for (const scope of ALL_SCOPES) expect(isChatScopeType(scope)).toBe(true);
      expect(isChatScopeType('TEAM')).toBe(false);
      expect(isChatScopeType('')).toBe(false);
      expect(isChatScopeType('constructor')).toBe(false);
      for (const value of [undefined, null, 1, {}, [], true]) {
        expect(isChatScopeType(value)).toBe(false);
      }
    });

    it('admission refuses exactly the coordinator-owned scopes', () => {
      // MEDIUM from code-reviewer: the first cut derived the whitelist from `Object.keys(OWNER)`,
      // which INCLUDES `team` — so it admitted the one scope the drawer must never own. Adopting
      // the team thread let `/clear` delete the team's visible messages.
      for (const scope of NON_TEAM) expect(isConversationScopeType(scope)).toBe(true);
      expect(isConversationScopeType('team')).toBe(false);
      for (const value of [undefined, null, 'TEAM', 'nope', 1, {}, []]) {
        expect(isConversationScopeType(value)).toBe(false);
      }
    });
  });

  describe('parsePersistedScope — the localStorage reader', () => {
    it('admits a normal scope and drops team', () => {
      expect(parsePersistedScope(JSON.stringify({ type: 'cr', id: 'c1', title: 'CR' }))).toEqual({
        type: 'cr',
        id: 'c1',
        title: 'CR',
      });
      expect(parsePersistedScope(JSON.stringify({ type: 'team', id: 't1' }))).toBeNull();
    });

    it('survives anything a corrupted store can hold', () => {
      for (const raw of [null, undefined, '', 'not json', '{', '[]', '[]', '{"type":null}', '{"type":1}', '"team"']) {
        expect(parsePersistedScope(raw)).toBeNull();
      }
    });

    it('keeps only string id/title, never a nested object', () => {
      expect(parsePersistedScope('{"type":"task","id":{"a":1},"title":[1]}')).toEqual({
        type: 'task',
        id: undefined,
        title: undefined,
      });
    });
  });

  describe('parseScopeFromHash — the popout reader', () => {
    it('reads and decodes all three fields', () => {
      expect(parseScopeFromHash('#/ai?scopeType=cr&scopeId=c1&scopeTitle=CR%20m%E1%BB%9Bi')).toEqual({
        type: 'cr',
        id: 'c1',
        title: 'CR mới',
      });
    });

    it('drops team and unknown types', () => {
      expect(parseScopeFromHash('?scopeType=team&scopeId=t1')).toBeNull();
      expect(parseScopeFromHash('?scopeType=nope&scopeId=x')).toBeNull();
      expect(parseScopeFromHash('')).toBeNull();
      expect(parseScopeFromHash('#/ai')).toBeNull();
    });

    it('treats a malformed percent-escape as untrusted, not as a crash', () => {
      expect(parseScopeFromHash('?scopeType=%E0%A4%A&scopeId=c1')).toBeNull();
      expect(parseScopeFromHash('?scopeType=cr&scopeId=%E0%A4%A')).toEqual({
        type: 'cr',
        id: undefined,
        title: undefined,
      });
    });
  });

  describe('call sites', () => {
    // Neither reader is reachable from jsdom (one is behind localStorage, the other a Tauri popout
    // window), so the wiring is pinned at the source: the cast must be gone and the parse helper
    // must be the thing called.
    const code = (path: string) => readFileSync(path, 'utf8').replace(/\/\/.*$/gm, '');
    it('the drawer refuses durable work on a non-admitted scope, not just the turn', () => {
      // The scope keeps its identity so the send path can refuse it with a toast (the honest
      // answer) — but bootstrap and `/clear` write durably, so they check admission too.
      // Behaviour is pinned in `teamScopeAdmission.test.tsx`; this pins that the checks exist.
      const drawer = code('src/components/ai/AIChatDrawer.tsx');
      expect(drawer).toContain('const scopeAdmitted = isConversationScopeType(currentScope.type)');
      expect(drawer).toContain('if (!scopeAdmitted) return;');
      expect(drawer).toContain('if (!open || !scopeAdmitted ||');
      expect(drawer, 'handleClearContext phải chặn scope không được nhận').toMatch(
        /if \(!scopeAdmitted\) \{\s*appMessage\.error\([^)]*không xoá/
      );
    });

    it('both persisted readers call a parse helper and never cast the type', () => {
      const context = code('src/context/AIChatContext.tsx');
      const popout = code('src/views/AIPopoutView.tsx');
      expect(context).toContain('parsePersistedScope(');
      expect(popout).toContain('parseScopeFromHash(');
      expect(context).not.toMatch(/\bas ChatScopeType\b/);
      expect(popout).not.toMatch(/\bas ChatScopeType\b/);
    });
  });
});
