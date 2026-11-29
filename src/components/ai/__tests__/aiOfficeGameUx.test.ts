import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import {
  ONBOARD_KEY,
  appendTimelineEvent,
  pickQuickAssignment,
  phaseFromKey,
  toastBatch,
} from '../aiOfficeGameModel';
import type { GameAgentView, TimelineEvent } from '../aiOfficeGameModel';

const agent = (id: string, active?: string): GameAgentView => ({
  id, name: id, role: 'dev', color: '#123456', initials: id.slice(0, 2).toUpperCase(),
  ...(active ? { active: {
    assignmentId: active, batchId: 'b', task: 't', runStatus: 'running' as const,
    tools: ['file_read'], category: 'code' as const, desk: 0,
  } } : {}),
});

describe('UX vòng 2 logic — RED', () => {
  it('onboard key riêng của app, không dùng key sketch', () => {
    expect(ONBOARD_KEY).toBe('taskmate-ai-office-onboard-v1');
    expect(ONBOARD_KEY).not.toContain('sketch022');
  });

  it('giao nhanh chọn task chưa nhận + leader duy nhất, không random idle', () => {
    const tasks = [{ id: 'T1', task: 'file_read', batchId: 'b' }, { id: 'T2', task: 'review', batchId: 'b' }];
    const leader: GameAgentView = { ...agent('lead'), isLead: true };
    const picked = pickQuickAssignment(tasks, [agent('busy', 'ACTIVE'), agent('free'), leader], new Set(['T1']));
    expect(picked).toEqual({ taskId: 'T2', agentId: 'lead' });
    expect(pickQuickAssignment(tasks, [agent('busy', 'ACTIVE'), agent('free')], new Set())).toBeNull();
  });

  it('timeline giữ tối đa 6 event mới nhất', () => {
    let events: TimelineEvent[] = [];
    for (let i = 0; i < 10; i += 1) events = appendTimelineEvent(events, { id: `E${i}`, kind: 'assign', at: i });
    expect(events).toHaveLength(6);
    expect(events.map((e) => e.id)).toEqual(['E4', 'E5', 'E6', 'E7', 'E8', 'E9']);
  });

  it('toast tối đa 3, tự hết hạn sau 3.2s', () => {
    const at = 1000;
    let toasts = toastBatch([], { id: 'a', kind: 'success', text: 'A', at }, at);
    toasts = toastBatch(toasts, { id: 'b', kind: 'queue', text: 'B', at }, at + 100);
    toasts = toastBatch(toasts, { id: 'c', kind: 'error', text: 'C', at }, at + 200);
    toasts = toastBatch(toasts, { id: 'd', kind: 'success', text: 'D', at }, at + 300);
    expect(toasts.map((t) => t.id)).toEqual(['b', 'c', 'd']);
    expect(toasts.every((t) => t.at >= at + 300 - 3200)).toBe(true);
    expect(toastBatch(toasts, { id: 'e', kind: 'success', text: 'E', at: at + 4000 }, at + 4000).map((t) => t.id)).toEqual(['e']);
  });

  it('phím 1/2/3 đổi tab, bỏ qua phím khác', () => {
    expect(phaseFromKey('Digit1')).toBe('assign');
    expect(phaseFromKey('Digit2')).toBe('track');
    expect(phaseFromKey('Digit3')).toBe('result');
    expect(phaseFromKey('Digit4')).toBe('all');
    expect(phaseFromKey('KeyF')).toBeNull();
  });

  it('badge luôn giữ identity thật, idleLine chỉ sống trong bubble', () => {
    const src = fs.readFileSync('src/components/ai/AIOfficeGame.tsx', 'utf8');
    expect(src).toContain('runtime.badgeLabel.textContent = runtime.name;');
    expect(src).not.toContain('runtime.badgeLabel.textContent = full ? label : runtime.name;');
    expect(src).toContain('bubbleText(runtime)');
  });
});

describe('persistent game session — RED', () => {
  it('snapshot/restore giữ run, queue, finished, results qua đóng/mở modal', async () => {
    const { encodeGameSession, decodeGameSession } = await import('../aiOfficeGameModel');
    const state = {
      localRuns: [{ agentId: 'a', assignmentId: 'T1', task: 't', tools: ['file_read'], category: 'code' as const, desk: 0 }],
      followUps: { a: [{ id: 'T2', task: 't2', batchId: 'b' }] },
      finished: ['T0'],
      results: [{ id: 'T0', agent: 'a', tool: 'file_read', artifact: 't0.md' }],
    };
    const restored = decodeGameSession(encodeGameSession(state));
    expect(restored).toEqual(state);
    expect(decodeGameSession(null)).toBeNull();
  });
});

describe('broadcast attribution + hydrate fallback — RED review v3', () => {
  it('mỗi recipient có response riêng với agentId thật', async () => {
    const { attributeBroadcastReply } = await import('../aiOfficeGameModel');
    const result = attributeBroadcastReply(
      'Cả hai cùng làm việc nhé.',
      [{ id: 'emp-alpha', name: 'Alpha Dev' }, { id: 'emp-beta', name: 'Beta QA' }]
    );
    expect(result).toHaveLength(2);
    expect(result.map((m) => m.agentId)).toEqual(['emp-alpha', 'emp-beta']);
    expect(result.map((m) => m.text)).toEqual(['Cả hai cùng làm việc nhé. Alpha Dev.', 'Cả hai cùng làm việc nhé. Beta QA.']);
  });

  it('hydrate failure vẫn mark hydrated để save không bị bỏ qua', () => {
    const fs = require('node:fs') as typeof import('node:fs');
    const src = fs.readFileSync('src/components/ai/AIOfficeGame.tsx', 'utf8');
    expect(src).toMatch(/\.catch\(\(\) => \{[^}]*hydratedRef\.current = true[^}]*\}\)/);
  });
});

describe('chat modal v2 — RED design mới', () => {
  it('draft giữ khi switch channel', async () => {
    const { switchChatChannel } = await import('../aiOfficeGameModel');
    const state = { draft: 'Viết tiếp nhé', history: { 'emp-alpha': [{ role: 'user' as const, text: 'A' }] }, channel: 'emp-alpha' };
    const next = switchChatChannel(state, 'broadcast');
    expect(next.draft).toBe('Viết tiếp nhé');
    expect(next.channel).toBe('broadcast');
    expect(next.history).toBe(state.history);
  });

  it('clear chỉ xoá history channel hiện tại, không đụng task/result', async () => {
    const { clearChatHistoryOnly } = await import('../aiOfficeGameModel');
    const state = {
      history: { 'emp-alpha': [{ role: 'user' as const, text: 'A' }], broadcast: [{ role: 'user' as const, text: 'B' }] },
      session: { localRuns: [], followUps: {}, finished: ['T0'], results: [{ id: 'T0', agent: 'emp-alpha', tool: 'file_read', artifact: 't0.md' }] },
    };
    const next = clearChatHistoryOnly(state, 'emp-alpha');
    expect(next.history['emp-alpha']).toEqual([]);
    expect(next.history.broadcast).toHaveLength(1);
    expect(next.session).toEqual(state.session);
  });
});

describe('auto compact — review v4', () => {
  it('tự gom khi vượt ngưỡng, giữ summary + vài tin gần đây', async () => {
    const { compactChatHistory } = await import('../aiOfficeGameModel');
    const messages = Array.from({ length: 12 }, (_, i) => ({ role: (i % 2 ? 'user' : 'agent') as 'user' | 'agent', text: `M${i}` }));
    const result = compactChatHistory(messages, 8);
    expect(result.length).toBeLessThan(messages.length);
    expect(result[0]?.text).toContain('Tóm tắt');
    expect(result[0]?.text).toContain('M0');
    expect(result.slice(1).map((m) => m.text)).toEqual(['M9', 'M10', 'M11']);
  });

  it('dưới ngưỡng giữ nguyên, không compact', async () => {
    const { compactChatHistory } = await import('../aiOfficeGameModel');
    const messages = [{ role: 'user' as const, text: 'A' }];
    expect(compactChatHistory(messages, 8)).toBe(messages);
  });
});

describe('compact không lồng marker', () => {
  it('compact lặp không nhân đôi markersummary', async () => {
    const { compactChatHistory } = await import('../aiOfficeGameModel');
    const messages = Array.from({ length: 20 }, (_, i) => ({ role: (i % 2 ? 'user' : 'agent') as 'user' | 'agent', text: `M${i}` }));
    const once = compactChatHistory(messages, 8);
    const twice = compactChatHistory(once, 8);
    expect(twice.filter((m) => m.text.startsWith('### Tóm tắt'))).toHaveLength(1);
    expect(twice[0]!.text.length).toBeLessThan(1400);
  });
});
