import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { pendingApprovalKey } from '../../../services/ai/office/teamRunCoordinator';

const src = readFileSync('src/components/ai/AIOfficeGame.tsx', 'utf8');

describe('approval card identity — conversationId::toolCallId', () => {
  it('same agent, different conversation or tool call => different key; team fallback stable', () => {
    const base = pendingApprovalKey({ conversationId: 'conv-1', toolCallId: 'call-1', teamId: 'team-1' });
    expect(base).toBe('conv-1::call-1');
    expect(pendingApprovalKey({ conversationId: 'conv-2', toolCallId: 'call-1', teamId: 'team-1' })).not.toBe(base);
    expect(pendingApprovalKey({ conversationId: 'conv-1', toolCallId: 'call-2', teamId: 'team-1' })).not.toBe(base);
    const fallback = pendingApprovalKey({ toolCallId: 'call-1', teamId: 'team-1' });
    expect(fallback).toBe('team:team-1::call-1');
    expect(pendingApprovalKey({ toolCallId: 'call-1', teamId: 'team-1' })).toBe(fallback);
    expect(pendingApprovalKey({ toolCallId: 'call-2', teamId: 'team-1' })).not.toBe(fallback);
  });

  it('render keyed by snapshot key; action still resolves by agentId', () => {
    const map = src.slice(src.indexOf('coordinatorApprovals.map((entry) => ('), src.indexOf('{coordinatorPlan && ('));
    expect(map).toContain('key={entry.key}');
    expect(map).not.toContain('key={entry.agentId}');
    expect(map).toContain('resolveApproval(false, entry.agentId)');
    expect(map).toContain('resolveApproval(true, entry.agentId)');
    expect(map).toContain('aria-label={`Xác nhận thay đổi của ${entry.agentId}`}');
  });
});
