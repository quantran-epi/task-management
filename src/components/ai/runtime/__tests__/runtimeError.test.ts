import { describe, it, expect, vi } from 'vitest';
import { createChatTurnRuntime, classifyTurnError } from '../chatTurnRuntime';
import { NineRouterClientError } from '../../../../services/ai/nineRouterClient';

describe('turn error classification', () => {
  it('classifies typed provider config errors without leaking secrets', () => {
    const result = classifyTurnError(new NineRouterClientError('REMOTE_ERROR', 'HTTP 401: invalid key', 401));
    expect(result.code).toBe('provider_rejected');
    expect(result.message).toContain('invalid key');
    expect(result.message).not.toContain('apiKey=');
  });

  it('classifies network errors with setup guidance', () => {
    const result = classifyTurnError(new NineRouterClientError('NETWORK_ERROR', 'fetch failed'));
    expect(result.code).toBe('provider_unreachable');
    expect(result.message).toContain('Cài đặt AI');
  });

  it('keeps generic tool failures generic', () => {
    const result = classifyTurnError(new Error('secret tool stack trace'));
    expect(result.code).toBe('request_failed');
    expect(result.message).not.toContain('secret');
  });

  it('publishes classified error through the runtime callback', async () => {
    const onError = vi.fn();
    const runtime = createChatTurnRuntime({
      db: {} as any,
      onError,
      runLoop: vi.fn().mockRejectedValue(new NineRouterClientError('NETWORK_ERROR', 'fetch failed')),
      saveMessage: vi.fn(),
      describeMutation: vi.fn(),
    });
    const outcome = await runtime.start({
      threadId: 't', scopeKey: 's', text: 'create docx', autoApprove: false,
      persistUserMessage: false,
      model: 'm', endpoint: 'http://localhost:20128', apiKey: 'k',
      systemMessages: [], history: [], tools: [],
    });
    expect(outcome.phase).toBe('error');
    expect(outcome.error?.code).toBe('provider_unreachable');
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ code: 'provider_unreachable' }));
  });
});
