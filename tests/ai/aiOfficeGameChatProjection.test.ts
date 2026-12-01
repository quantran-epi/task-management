import { describe, it, expect } from 'vitest';
import {
  attributeBroadcastReply,
  compactChatHistory,
  projectGameChatHistory,
  type GameChatMessage,
} from '../../src/components/ai/aiOfficeGameModel';

/**
 * Phase 3 §4.3 prerequisite + §11.2: the game chat projection dropped the row id, so no read
 * cursor could exist (a cursor speaks in message ids). `id` is OPTIONAL because three producers
 * share the shape and only the DB projection has a real row id.
 */

const row = (over: Partial<{ id: string; role: string; content: string; agentId: string }> = {}) => ({
  id: 'msg-1',
  role: 'user',
  content: 'Xin chào',
  ...over,
});

describe('game chat projection keeps the durable row id', () => {
  it('carries the id on user AND agent rows', () => {
    const next = projectGameChatHistory(
      [
        row({ id: 'u1', role: 'user', content: 'câu hỏi' }),
        row({ id: 'a1', role: 'assistant', content: 'trả lời', agentId: 'emp-a' }),
      ],
      ['emp-a']
    );

    // A cursor that only saw agent rows would jump backwards on the user's own next message.
    expect(next.broadcast!.map((m) => m.id)).toEqual(['u1', 'a1']);
    expect(next['emp-a']!.map((m) => m.id)).toEqual(['u1', 'a1']);
  });

  it('drops rows with no text and roles the chat does not render', () => {
    const next = projectGameChatHistory(
      [
        row({ id: 'u1', role: 'user', content: '   ' }),
        row({ id: 's1', role: 'system', content: 'bỏ qua' }),
        row({ id: 'u2', role: 'user', content: 'thật' }),
      ],
      []
    );
    expect(next.broadcast!.map((m) => m.id)).toEqual(['u2']);
  });

  it('keeps the pre-existing channel split: user rows everywhere, agent rows only on their tab', () => {
    const next = projectGameChatHistory(
      [
        row({ id: 'u1', role: 'user', content: 'chung' }),
        row({ id: 'a1', role: 'assistant', content: 'của A', agentId: 'emp-a' }),
      ],
      ['emp-a', 'emp-b']
    );
    expect(next['emp-a']!.map((m) => m.id)).toEqual(['u1', 'a1']);
    expect(next['emp-b']!.map((m) => m.id)).toEqual(['u1']);
  });

  it('the other two producers still satisfy the shape — this line is the optionality proof', () => {
    const attributed = attributeBroadcastReply('trl', [{ id: 'emp-a', name: 'An' }]);
    const compacted = compactChatHistory(
      Array.from({ length: 14 }, (_, i) => ({ role: 'user' as const, text: `t${i}` }))
    );
    // If `id` were required, THIS assignment stops compiling: neither producer has one and
    // neither may be changed (the design forbids touching `attributeBroadcastReply`).
    const mixed: readonly GameChatMessage[] = [...attributed, ...compacted];
    expect(mixed).toHaveLength(5); // 1 attributed + (1 summary + last 3) compacted
    expect(mixed.every((m) => m.id === undefined)).toBe(true);
  });
});
