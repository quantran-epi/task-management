import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  channelChatMatches,
  chatEscapeAction,
  chatRowMatchStyle,
  compactChatHistory,
  gameChatRowId,
  gameChatRowText,
  projectGameChatHistory,
  sourceResetsSearchOnThreadChange,
  switchChatChannel,
  type GameChatMessage,
} from '../../src/components/ai/aiOfficeGameModel';
import { readFileSync } from 'node:fs';

const DRAWER_SRC = readFileSync('src/components/ai/AIChatDrawer.tsx', 'utf8');

/**
 * MEDIUM-2's ordering rule, pinned as source because jsdom cannot observe it: the live set must
 * gain the turn id BEFORE the checkpoint write wakes the live query. An `add` on the line after
 * `await markCheckpoint` leaves a window where the row says "interrupted" and no live turn owns
 * it — the exact flicker the set exists to prevent.
 */
function addsBeforeCheckpointWrite(
  source: string,
  addCall: string,
  writeCall: string
): boolean {
  // Search each occurrence of the write; every one reachable by that add must come after it.
  const addAt = source.indexOf(addCall);
  if (addAt < 0) return false;
  const writeAt = source.indexOf(writeCall, addAt);
  if (writeAt < 0) return false;
  return addAt < writeAt;
}

describe('live turn registration (MEDIUM-2)', () => {
  it('send path registers the turn id before the checkpoint write', () => {
    expect(
      addsBeforeCheckpointWrite(
        DRAWER_SRC,
        'liveTurnIdsRef.current.add(clientTurnId);',
        'await markCheckpoint({'
      ),
      'add phải đứng trước await markCheckpoint'
    ).toBe(true);
  });

  it('retry path registers the turn id before its checkpoint write', () => {
    expect(
      addsBeforeCheckpointWrite(
        DRAWER_SRC,
        'liveTurnIdsRef.current.add(retryTurnId);',
        'await writeCheckpoint({'
      ),
      'add phải đứng trước await writeCheckpoint'
    ).toBe(true);
  });

  it('both paths unregister their own id', () => {
    expect(DRAWER_SRC).toContain('liveTurnIdsRef.current.delete(clientTurnId);');
    expect(DRAWER_SRC).toContain('liveTurnIdsRef.current.delete(retryTurnId);');
  });
});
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

describe('game chat search — what a hit may paint (P3-M2 / P3-L4)', () => {
  it('never overrides the USER row’s own fill — that fill is how "mine" reads', () => {
    // `.ai-office-game__chat-msg.user` owns `--accent-soft`. The old code set `--bg-elev` on every
    // hit, so the user's rows stopped looking like theirs (measured #e4ecff → #f7f8fa).
    for (const active of [false, true]) {
      const style = chatRowMatchStyle('user', true, active);
      expect(style, 'row user khớp phải có dấu nhận diện').toBeDefined();
      expect(style?.background, 'row user không được đổi nền').toBeUndefined();
      expect(style?.boxShadow).toMatch(/var\(--accent/);
    }
  });

  it('gives the AGENT row a tint over its own fill, not a flat slab', () => {
    // A plain `--bg-elev` measured 1.06:1 against the log — invisible. A `color-mix` with the
    // row's own fill is what makes the tint depend on the theme instead of erasing it.
    expect(chatRowMatchStyle('agent', true, false)?.background).toContain('color-mix');
    expect(chatRowMatchStyle('agent', true, true)?.background).toContain('color-mix');
    expect(chatRowMatchStyle('agent', true, true)?.background).not.toBe(chatRowMatchStyle('agent', true, false)?.background);
  });

  it('the tint is strong enough to be seen — 28% plain / 36% active (P3-L4)', () => {
    // Measured against the log: 10% → 1.22:1 (light) / 1.09:1 (dark), i.e. the same invisibility
    // as the 1.06:1 slab this replaced. 28% → 1.58 / 1.53, 36% → 1.78 / 1.80. Pinned so a silent
    // dial-back to 10/14 fails here instead of only in a browser.
    expect(chatRowMatchStyle('agent', true, false)?.background).toContain('28%');
    expect(chatRowMatchStyle('agent', true, true)?.background).toContain('36%');
  });

  it('marks the active hit differently from a plain hit, on both roles', () => {
    expect(chatRowMatchStyle('user', true, false)?.boxShadow).not.toBe(chatRowMatchStyle('user', true, true)?.boxShadow);
    expect(chatRowMatchStyle('agent', true, false)?.boxShadow).not.toBe(chatRowMatchStyle('agent', true, true)?.boxShadow);
  });

  it('paints nothing when the row did not match', () => {
    expect(chatRowMatchStyle('user', false, false)).toBeUndefined();
    expect(chatRowMatchStyle('agent', false, false)).toBeUndefined();
  });

  it('reset the search when the thread is cleared, not only on a channel switch (LOW-3)', () => {
    // `clearTranscript` swaps `gameThreadId` and leaves `chatChannel` alone, so a channel-only
    // dep kept the old query alive and tinted the new (possibly empty) thread's rows.
    const src = readFileSync('src/components/ai/AIOfficeGame.tsx', 'utf8');
    expect(sourceResetsSearchOnThreadChange(src), 'effect reset tìm kiếm phải phụ thuộc gameThreadId').toBe(true);
  });
});

describe('Escape in the game chat — one press clears, the next closes (P3-M1)', () => {
  it('swallows Escape while a query is live, so the FIRST press does not close the modal', () => {
    // Measured at HEAD: Escape closed the modal with the query still in it. The game listens in
    // CAPTURE, before the event ever reaches the input, so the input's `stopPropagation` is dead
    // weight here — the decision has to be made at the capture listener.
    expect(chatEscapeAction({ tagName: 'INPUT', id: '', value: 'hoa don' })).toBe('swallow');
  });

  it('closes on the second Escape, when the query is already empty', () => {
    expect(chatEscapeAction({ tagName: 'INPUT', id: '', value: '' })).toBe('close');
  });

  it('closes when focus is not in a search input at all', () => {
    expect(chatEscapeAction({ tagName: 'BODY', id: '', value: undefined })).toBe('close');
    expect(chatEscapeAction({ tagName: 'TEXTAREA', id: '', value: 'draft' })).toBe('close');
    expect(chatEscapeAction(null)).toBe('close');
  });

  it('keeps the NeedInput behaviour: blur the field, never close the modal', () => {
    expect(chatEscapeAction({ tagName: 'INPUT', id: 'need-input-7', value: 'abc' })).toBe('blur-need-input');
    expect(chatEscapeAction({ tagName: 'INPUT', id: 'need-input-7', value: '' })).toBe('blur-need-input');
  });
});
