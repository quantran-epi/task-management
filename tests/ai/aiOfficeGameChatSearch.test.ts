import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  channelChatMatches,
  compactChatHistory,
  gameChatRowId,
  gameChatRowText,
  projectGameChatHistory,
  switchChatChannel,
  type GameChatMessage,
} from '../../src/components/ai/aiOfficeGameModel';
import * as chatRepo from '../../src/db/repositories/chatRepo';

/**
 * Phase 3 §3.2 option (b): search inside the channel currently shown.
 *
 * The pure part is tested here; the component lives in `AIOfficeGame`, which cannot mount in
 * jsdom (three.js/WebGL). Keeping the matching logic in the model means the one thing that can be
 * wrong — which channel is searched and what counts as a match — is testable.
 */

const rows: Record<string, GameChatMessage[]> = {
  broadcast: [
    { role: 'user', text: 'Lập kế hoạch cho hoá đơn tháng 12', id: 'b1' },
    { role: 'agent', text: 'Đã xong báo cáo tuần', agentId: 'emp-a', id: 'b2' },
  ],
  'emp-a': [
    { role: 'user', text: 'Lập kế hoạch cho hoá đơn tháng 12', id: 'b1' },
    { role: 'agent', text: 'Hoá đơn nào còn thiếu?', agentId: 'emp-a', id: 'a1' },
  ],
};

describe('game chat search — current channel only', () => {
  beforeEach(() => vi.clearAllMocks());

  it('matches with diacritics optional, inside the named channel', () => {
    expect([...channelChatMatches(rows, 'broadcast', 'hoa don')!]).toEqual(['b1']);
    // The agent channel has a DIFFERENT second row; searching it must see that one, not broadcast's.
    expect([...channelChatMatches(rows, 'emp-a', 'hoa don')!]).toEqual(['b1', 'a1']);
  });

  it('never crosses channels', () => {
    // "báo cáo tuần" exists only on broadcast. Asking the agent channel must find nothing.
    expect(channelChatMatches(rows, 'emp-a', 'báo cáo tuần')?.size).toBe(0);
    expect([...channelChatMatches(rows, 'broadcast', 'báo cáo tuần')!]).toEqual(['b2']);
  });

  it('passes a name that does not exist as an empty set, not a crash', () => {
    expect(channelChatMatches(rows, 'emp-zzz', 'hoa don')?.size).toBe(0);
  });

  it('no query (or whitespace) ⇒ null, so nothing is tinted', () => {
    expect(channelChatMatches(rows, 'broadcast', '')).toBeNull();
    expect(channelChatMatches(rows, 'broadcast', '   ')).toBeNull();
  });

  it('switching channel does not change the query — the results simply recompute', () => {
    const switched = switchChatChannel({ draft: 'nháp', history: rows, channel: 'broadcast' }, 'emp-a');
    expect(switched.channel).toBe('emp-a');
    expect([...channelChatMatches(switched.history as Record<string, GameChatMessage[]>, switched.channel, 'hoa don')!])
      .toEqual(['b1', 'a1']);
  });

  it('skips projected rows that lost their id (compacted history) instead of counting them', () => {
    // `compactChatHistory` produces a summary row with no id; it must never be a match target.
    const compacted = compactChatHistory(
      Array.from({ length: 14 }, (_, i) => ({ role: 'user' as const, text: `hoá đơn ${i}` }))
    );
    expect(compacted.every((row) => gameChatRowId(row) === undefined)).toBe(true);
    expect(channelChatMatches({ c: [...compacted] }, 'c', 'hoa don')?.size).toBe(0);
  });

  it('reads only the projected rows — no DB access on search', async () => {
    const spy = vi.spyOn(chatRepo, 'getMessagesByThreadId');
    channelChatMatches(rows, 'broadcast', 'hoa don');
    await Promise.resolve();
    expect(spy).toHaveBeenCalledTimes(0);
    spy.mockRestore();
  });

  it('row accessors are the projection’s own fields', () => {
    const projected = projectGameChatHistory(
      [
        { id: 'u1', role: 'user', content: 'câu hỏi về hoá đơn', createdAt: '2026-12-01T09:00:00Z' },
        { id: 'a1', role: 'assistant', content: 'trả lời', agentId: 'emp-a', createdAt: '2026-12-01T09:01:00Z' },
      ],
      ['emp-a']
    );
    const channel = projected.broadcast!;
    expect(channel.map(gameChatRowId)).toEqual(['u1', 'a1']);
    expect(channel.map(gameChatRowText)).toEqual(['câu hỏi về hoá đơn', 'trả lời']);
    expect([...channelChatMatches(projected, 'broadcast', 'hoa don')!]).toEqual(['u1']);
  });
});
