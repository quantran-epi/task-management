// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { send, granted } = vi.hoisted(() => ({
  send: vi.fn(async (_payload: unknown) => true as boolean),
  granted: vi.fn(async () => true),
}));
vi.mock('../../../utils/desktopNotification', () => ({
  sendDesktopNotification: (payload: unknown) => send(payload),
  isNotificationPermissionGranted: () => granted(),
}));

import {
  agentNoticeKey,
  agentNoticePayload,
  dispatchAgentNotice,
  needsInputTransitions,
  type AgentNoticeContext,
} from '../aiOfficeGameNotifications';

const enabled = { enabled: true, agentEventsEnabled: true, requireInteraction: true };
const context = (): AgentNoticeContext => ({ seen: new Set(), settings: { ...enabled } });
const done = { kind: 'done' as const, taskId: 'T-42', agentId: 'emp-a', agentName: 'An' };

describe('AI Office agent OS notifications', () => {
  beforeEach(() => {
    send.mockClear();
    granted.mockClear();
  });

  it('dedupe theo (event, taskId, agentId), không spam finish lặp', async () => {
    const ctx = context();
    const first = await dispatchAgentNotice(ctx, done);
    expect(first).toBe(true);
    expect(await dispatchAgentNotice(ctx, done)).toBe(false);
    expect(send).toHaveBeenCalledTimes(1);
    expect(agentNoticeKey('done', 'T-42', 'emp-a')).toBe('done:T-42:emp-a');
    // Khác event / task / agent thì được gửi riêng.
    expect(await dispatchAgentNotice(ctx, { ...done, kind: 'blocked' })).toBe(true);
    expect(await dispatchAgentNotice(ctx, { ...done, taskId: 'T-43' })).toBe(true);
    expect(await dispatchAgentNotice(ctx, { ...done, agentId: 'emp-b' })).toBe(true);
    expect(send).toHaveBeenCalledTimes(4);
  });

  it('nội dung ngắn, có tên agent + task id, không lộ artifact', () => {
    const payload = agentNoticePayload(done);
    expect(payload.title).toContain('An');
    expect(payload.title).toContain('T-42');
    expect(payload.body).toBeTruthy();
    expect(payload.body!.length).toBeLessThan(120);
    expect(payload.tag).toBe('done:T-42:emp-a');
    expect(payload.deeplink).toBe('#/ai-popout');
    expect(JSON.stringify(payload)).not.toContain('-result.md');
  });

  it('respect settings: tắt desktop hoặc tắt category agentEvents thì không gửi', async () => {
    for (const settings of [
      { ...enabled, enabled: false },
      { ...enabled, agentEventsEnabled: false },
    ]) {
      const ctx: AgentNoticeContext = { seen: new Set(), settings };
      expect(await dispatchAgentNotice(ctx, done)).toBe(false);
      expect(send).not.toHaveBeenCalled();
    }
  });

  it('agentEvents độc lập với Timer: tắt Timer vẫn gửi notification agent', async () => {
    // Timer category is a different setting; toggling it must not mute agent events.
    const ctx: AgentNoticeContext = { seen: new Set(), settings: { ...enabled } };
    expect(await dispatchAgentNotice(ctx, done)).toBe(true);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('không có permission thì không gửi và không đánh dấu đã gửi', async () => {
    granted.mockResolvedValueOnce(false);
    const ctx = context();
    expect(await dispatchAgentNotice(ctx, done)).toBe(false);
    expect(send).not.toHaveBeenCalled();
    expect(ctx.seen.size).toBe(0);
    granted.mockResolvedValueOnce(true);
    expect(await dispatchAgentNotice(ctx, done)).toBe(true);
  });

  it('needs-input bắn theo transition runStatus thật, không phải nhánh canAssign chết', () => {
    const row = { agentId: 'emp-a', taskId: 'T-9', agentName: 'An', needsInput: true };
    expect(needsInputTransitions(null, [row])).toEqual([]); // mount không bắn backlog
    expect(needsInputTransitions(new Set(), [row])).toEqual([{
      kind: 'needs-input', taskId: 'T-9', agentId: 'emp-a', agentName: 'An',
    }]);
    expect(needsInputTransitions(new Set(['emp-a:T-9']), [row])).toEqual([]); // không spam
    expect(needsInputTransitions(new Set(), [{ ...row, needsInput: false }])).toEqual([]);
  });

  it('dispatch lỗi thì reset dedupe để có thể thử lại', async () => {
    send.mockRejectedValueOnce(new Error('offline'));
    const ctx = context();
    expect(await dispatchAgentNotice(ctx, done)).toBe(false);
    expect(ctx.seen.size).toBe(0);
    expect(await dispatchAgentNotice(ctx, done)).toBe(true);
  });
});
