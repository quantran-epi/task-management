import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, act } from '@testing-library/react';
import { AIChatDrawer } from '../../src/components/ai/AIChatDrawer';
import { TaskPlannerDatabase } from '../../src/db';
import { createChatTab, setActiveTab } from '../../src/db/repositories/chatTabRepo';
import { conversationKeyForTab } from '../../src/components/ai/runtime/tabRuntimes';
import {
  abortAllChatTurns,
  acquireSharedRegistry,
  resetSharedRegistry,
  awaitRetiredRegistries,
} from '../../src/components/ai/runtime/conversationRuntimeRegistry';
import * as nineRouterTokenService from '../../src/services/ai/nineRouterTokenService';
import * as nineRouterClient from '../../src/services/ai/nineRouterClient';

/**
 * MEDIUM-4 (`code-reviewer`): a RETRY is a turn too, and it had no checkpoint at all.
 *
 * Two symptoms, one cause: after the first turn fails the runtime sits in `error`, so
 *   1. the tab keeps reading "— Lỗi" for the whole retry (nothing clears `error` on that path),
 *   2. an app exit during the retry leaves `checkpoint === undefined`, so the remount shows the
 *      old failure instead of "Bị gián đoạn" — the one state the feature exists to report.
 */

const PROJECT_ID = '11111111-1111-4111-8111-111111111111';
const SCOPE = { type: 'cr' as const, id: PROJECT_ID, title: 'Retry Project' };
const TS = '2026-10-30T00:00:00.000Z';

vi.mock('../../src/utils/pptxExport', () => ({ exportPresentationAsFile: vi.fn() }));

describe('checkpoint around a retry (MEDIUM-4)', () => {
  let db: TaskPlannerDatabase;
  let failNext: number;
  /** Second attempt hangs (only an abort ends it) — the app-exit case needs exactly that. */
  let hangAfterFailure: boolean;

  beforeEach(async () => {
    vi.stubGlobal('fetch', vi.fn(async () => {
      throw new Error('network disabled in retry checkpoint tests');
    }));
    failNext = 1;
    hangAfterFailure = false;
    db = new TaskPlannerDatabase(`retry-ckpt-${Date.now()}-${Math.random()}`);
    await db.open();
    await db.changeRequests.add({
      id: PROJECT_ID, code: 'CR-AI-01', name: 'Retry Project', status: 'Open',
      type: 'ENHANCEMENT', targets: [], createdAt: TS, updatedAt: TS,
    });
    vi.spyOn(nineRouterTokenService, 'getNineRouterApiKey').mockResolvedValue('test-api-key');
    vi.spyOn(nineRouterTokenService, 'getNineRouterConfig').mockResolvedValue({
      endpoint: 'http://localhost:20128', defaultModel: 'gpt-4o', charLimit: 12000,
    });
    vi.spyOn(nineRouterTokenService, 'fetchAvailableModels').mockResolvedValue(['model-alpha']);
    vi.spyOn(nineRouterClient, 'streamChatEvents').mockImplementation(((options: any) => {
      const shouldFail = failNext > 0;
      if (shouldFail) failNext -= 1;
      return (async function* () {
        if (shouldFail) throw new Error('boom');
        if (hangAfterFailure) {
          // Only an abort ends this attempt, so the marker has to carry the state.
          await new Promise((_resolve, reject) => {
            options.signal?.addEventListener('abort', () => reject(new Error('aborted')));
          });
        }
        yield { type: 'text' as const, delta: 'Phản hồi sau khi thử lại' };
      })();
    }) as never);
    vi.spyOn(nineRouterClient, 'streamChatCompletion').mockImplementation((() =>
      (async function* () { /* no tokens */ })()) as never);
  });

  afterEach(async () => {
    cleanup();
    resetSharedRegistry('app-exit');
    await awaitRetiredRegistries();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    await db.delete();
  });

  const seedTab = async () => {
    const tab = await createChatTab(
      { scopeKey: `cr:${PROJECT_ID}`, scopeType: 'cr', entityId: PROJECT_ID, title: 'Tab A' },
      db
    );
    await setActiveTab(`cr:${PROJECT_ID}`, tab.id, db);
    return tab;
  };

  const submit = (text: string) => {
    fireEvent.change(screen.getByLabelText('Nội dung tin nhắn trò chuyện AI'), { target: { value: text } });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi tin nhắn' }));
  };

  it('the tab reads as working during the retry, not still failed', async () => {
    await seedTab();
    render(<AIChatDrawer open onClose={() => {}} db={db} activeScope={SCOPE} />);
    await screen.findByTestId('ai-chat-widget');

    submit('Lỗi lần đầu');
    await waitFor(() => expect(screen.getByTestId('inline-api-error-card')).toBeInTheDocument());

    fireEvent.click(screen.getByLabelText('Thử lại'));

    // The error card is rendered off `error`; leaving it set makes the retry look like a failure.
    await waitFor(() => expect(screen.queryByTestId('inline-api-error-card')).not.toBeInTheDocument());
    // And the tab badge must not read "Lỗi" while the retry is in flight.
    const tab = await screen.findByRole('tab');
    await waitFor(() => expect(tab.getAttribute('aria-label') ?? '').not.toContain('Lỗi'));
  });

  it('an app exit mid-retry keeps a checkpoint, so the remount says "Bị gián đoạn"', async () => {
    hangAfterFailure = true;
    const seeded = await seedTab();
    render(<AIChatDrawer open onClose={() => {}} db={db} activeScope={SCOPE} />);
    await screen.findByTestId('ai-chat-widget');

    submit('Lỗi rồi thử lại');
    await waitFor(() => expect(screen.getByTestId('inline-api-error-card')).toBeInTheDocument());

    fireEvent.click(screen.getByLabelText('Thử lại'));
    // PROOF the retry really reached the runtime: only then is aborting it the case under test.
    const registry = acquireSharedRegistry(db);
    await waitFor(() => expect(registry.peek(conversationKeyForTab(seeded.id))?.isRunning()).toBe(true));

    abortAllChatTurns('app-exit');
    await awaitRetiredRegistries();
    // Past the whole settlement window: an assertion taken sooner lands before `.then`/`.catch`
    // and passes for code that erases the marker straight after.
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 350)); });

    const checkpoint = (await db.chatTabs.get(seeded.id))?.checkpoint;
    expect(checkpoint?.status, 'app exit mid-retry phải để lại marker').toBe('interrupted');

    cleanup();
    resetSharedRegistry('app-exit');
    await awaitRetiredRegistries();
    render(<AIChatDrawer open onClose={() => {}} db={db} activeScope={SCOPE} />);
    const tab = await screen.findByRole('tab');
    await waitFor(() => expect(tab.getAttribute('aria-label')).toContain('Bị gián đoạn'));
  });

  it('a retry that completes clears its own checkpoint', async () => {
    await seedTab();
    render(<AIChatDrawer open onClose={() => {}} db={db} activeScope={SCOPE} />);
    await screen.findByTestId('ai-chat-widget');

    submit('Lỗi rồi thành công');
    await waitFor(() => expect(screen.getByTestId('inline-api-error-card')).toBeInTheDocument());
    fireEvent.click(screen.getByLabelText('Thử lại'));

    // The retry hangs by default in this harness; let it finish so the clear path runs.
    await waitFor(() => expect(screen.queryByTestId('inline-api-error-card')).not.toBeInTheDocument());
    // No marker left behind for a tab that is actually healthy.
    await waitFor(async () => {
      const tabs = await db.chatTabs.toArray();
      expect(tabs[0]?.checkpoint).toBeUndefined();
    });
  });
});
