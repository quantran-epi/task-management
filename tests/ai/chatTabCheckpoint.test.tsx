import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup, act } from '@testing-library/react';
import { AIChatDrawer } from '../../src/components/ai/AIChatDrawer';
import { TaskPlannerDatabase } from '../../src/db';
import { getOrCreateActiveChatTab } from '../../src/db/repositories/chatTabRepo';
import * as nineRouterTokenService from '../../src/services/ai/nineRouterTokenService';
import * as orchestrator from '../../src/services/ai/aiOrchestratorLoop';
import * as mcpClient from '../../src/services/ai/mcpClient';
import * as graphitiMcpClient from '../../src/services/ai/graphitiMcpClient';
import { conversationKeyForTab } from '../../src/components/ai/runtime/tabRuntimes';
import {
  abortAllChatTurns,
  acquireSharedRegistry,
  resetSharedRegistry,
  awaitRetiredRegistries,
} from '../../src/components/ai/runtime/conversationRuntimeRegistry';

/**
 * Phase 3 §5.3. `ChatTab.checkpoint` existed in the model, in backup, and in `updateChatTab`'s
 * patch type — with zero production writers. After an app exit mid-turn the runtime is gone,
 * the user row is persisted and no assistant row exists, so the transcript read as "the model
 * never answered". The checkpoint is the only surviving trace.
 *
 * It can only REPORT a cut: there is no half assistant transcript to resume from.
 */

const SCOPE_KEY = 'global';

/** A loop that never finishes on its own: the turn is only ever ended by an abort. */
const hangForever = () =>
  vi.spyOn(orchestrator, 'runAiOrchestratorLoop').mockImplementation(
    (options) =>
      new Promise((_resolve, reject) => {
        options.signal?.addEventListener('abort', () =>
          reject(Object.assign(new Error('TURN_ABORTED:app-exit'), { name: 'TurnAbortedError' }))
        );
      }) as never
  );

const sendIn = async (text: string) => {
  const composer = await screen.findByLabelText('Nội dung tin nhắn trò chuyện AI');
  fireEvent.change(composer, { target: { value: text } });
  fireEvent.click(screen.getByRole('button', { name: 'Gửi tin nhắn' }));
};

describe('chat tab checkpoint (app exit mid-turn)', () => {
  let db: TaskPlannerDatabase;

  beforeEach(async () => {
    vi.clearAllMocks();
    localStorage.clear();
    vi.stubGlobal('fetch', vi.fn(async () => {
      throw new Error('network disabled in checkpoint tests');
    }));
    vi.spyOn(graphitiMcpClient, 'getGraphitiMcpToolDefinitions').mockResolvedValue([]);
    vi.spyOn(mcpClient, 'discoverAllMcpTools').mockResolvedValue([]);
    vi.spyOn(mcpClient, 'discoverGatedMcpTools').mockResolvedValue([]);
    vi.spyOn(nineRouterTokenService, 'getNineRouterApiKey').mockResolvedValue('test-key');
    vi.spyOn(nineRouterTokenService, 'getNineRouterConfig').mockResolvedValue({
      endpoint: 'https://example.invalid',
      defaultModel: 'model-x',
      charLimit: 12000,
    });
    db = new TaskPlannerDatabase('test-chat-tab-checkpoint-' + Math.random().toString(36).slice(2));
    await db.open();
  });

  afterEach(async () => {
    cleanup();
    resetSharedRegistry('app-exit');
    await awaitRetiredRegistries();
    vi.unstubAllGlobals();
    await db.delete();
  });

  const onlyTab = async () => (await db.chatTabs.toArray())[0]!;

  const send = async (text: string) => {
    const composer = await screen.findByLabelText('Nội dung tin nhắn trò chuyện AI');
    fireEvent.change(composer, { target: { value: text } });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi tin nhắn' }));
  };

  it('writes the checkpoint BEFORE the turn starts, and the cut survives a remount', async () => {
    const loop = hangForever();
    try {
      await getOrCreateActiveChatTab({ scopeKey: SCOPE_KEY, scopeType: 'global' }, db);
      render(<AIChatDrawer open onClose={vi.fn()} db={db} activeScope={{ type: 'global' }} />);
      await screen.findByTestId('ai-chat-widget');
      await send('Việc sẽ bị cắt');

      // The marker is on the row while the turn is still running, not only after it dies.
      // `buildTurn` runs before the write, so it lands a beat after the click.
      await waitFor(async () => expect((await onlyTab()).checkpoint?.status).toBe('interrupted'));
      const running = await onlyTab();
      expect(running.checkpoint?.requestId).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
      );

      // App exit: the runtime is aborted and dropped, exactly what a window close does.
      abortAllChatTurns('app-exit');
      await awaitRetiredRegistries();
      // WAIT past the settlement window before asserting. The rejection is delivered on a later
      // microtask/timer; asserting immediately lands BEFORE `.catch` runs, so the old test was
      // green while the code under test was busy deleting the very marker it checked. A real
      // app exit has no "next tick" to race — the process is gone — so this delay is the honest
      // simulation of "the marker had every chance to be erased".
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 350)); });
      await waitFor(async () => expect((await onlyTab()).checkpoint?.status).toBe('interrupted'));
      cleanup();
      resetSharedRegistry('app-exit');
      await awaitRetiredRegistries();

      // Remount on the same db: the turn is gone, the trace is not.
      render(<AIChatDrawer open onClose={vi.fn()} db={db} activeScope={{ type: 'global' }} />);
      const tab = await screen.findByRole('tab');
      await waitFor(() => expect(tab.getAttribute('aria-label')).toContain('Bị gián đoạn'));
      // Reporting only: no assistant row was fabricated to make the transcript look finished.
      const rows = await db.chatMessages.toArray();
      expect(rows.filter((row) => row.role === 'assistant')).toHaveLength(0);
    } finally {
      loop.mockRestore();
    }
  });

  it('app exit while the turn is STREAMING (started, not preparing) still reports the cut', async () => {
    // The path that matters most, and the one the older test could not reach: an abort of a turn
    // already inside `start()` RESOLVES `{ phase: 'aborted' }` — it does not throw — so the host
    // sees it in `.then`, not in `.catch`. An implementation that only guards the rejection path
    // looks correct and still erases the marker in the common case.
    const loop = hangForever();
    try {
      await getOrCreateActiveChatTab({ scopeKey: SCOPE_KEY, scopeType: 'global' }, db);
      render(<AIChatDrawer open onClose={vi.fn()} db={db} activeScope={{ type: 'global' }} />);
      await screen.findByTestId('ai-chat-widget');
      await send('Việc đang stream thì app tắt');

      // PROOF the turn really started: the runtime reports running. Aborting before this point
      // would take the queue/prepare path (rejection) and prove nothing about the streaming path.
      const registry = acquireSharedRegistry(db);
      const key = conversationKeyForTab((await onlyTab()).id);
      await waitFor(() => expect(registry.peek(key)?.isRunning()).toBe(true));

      abortAllChatTurns('app-exit');
      await awaitRetiredRegistries();
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 350)); });

      expect((await onlyTab()).checkpoint?.status, 'app-exit khi đang stream vẫn phải giữ marker').toBe('interrupted');

      cleanup();
      resetSharedRegistry('app-exit');
      await awaitRetiredRegistries();
      render(<AIChatDrawer open onClose={vi.fn()} db={db} activeScope={{ type: 'global' }} />);
      const tab = await screen.findByRole('tab');
      await waitFor(() => expect(tab.getAttribute('aria-label')).toContain('Bị gián đoạn'));
    } finally {
      loop.mockRestore();
    }
  });

  it('marks the tab before the turn is queued, so an exit in that window is still covered', async () => {
    // Order, not timing: the checkpoint must be on the row by the moment `submit` runs. A write
    // placed after `submit` leaves exactly the app-exit window this feature exists to cover.
    const loop = hangForever();
    let checkpointAtSubmit: string | undefined;
    const registry = acquireSharedRegistry(db);
    const submitSpy = vi.spyOn(registry, 'submit');
    try {
      await getOrCreateActiveChatTab({ scopeKey: SCOPE_KEY, scopeType: 'global' }, db);
      render(<AIChatDrawer open onClose={vi.fn()} db={db} activeScope={{ type: 'global' }} />);
      await screen.findByTestId('ai-chat-widget');
      submitSpy.mockImplementationOnce((() => {
        // Read the durable row the instant the turn is admitted.
        return db.chatTabs.toArray().then((tabs) => {
          checkpointAtSubmit = tabs[0]?.checkpoint?.status;
        }) as never;
      }) as never);
      await send('Việc kiểm tra thứ tự');

      await waitFor(() => expect(submitSpy).toHaveBeenCalled());
      await waitFor(() => expect(checkpointAtSubmit).toBe('interrupted'));
    } finally {
      submitSpy.mockRestore();
      loop.mockRestore();
    }
  });

  it('clears the checkpoint when the turn completes', async () => {
    // Mock the loop seam, not the network: `streamChatEvents` still drags the grounded prelude
    // (fetch-backed intent router) into the test and the turn ends in `catch` instead of
    // completing — which would pass this assertion through the WRONG branch.
    const loop = vi.spyOn(orchestrator, 'runAiOrchestratorLoop').mockResolvedValue({
      fullResponse: 'Xong.',
      cleanResponse: 'Xong.',
      messages: [],
      tokenUsage: {},
      generatedFiles: [],
      truncated: false,
    } as never);
    try {
      await getOrCreateActiveChatTab({ scopeKey: SCOPE_KEY, scopeType: 'global' }, db);
    render(<AIChatDrawer open onClose={vi.fn()} db={db} activeScope={{ type: 'global' }} />);
    await screen.findByTestId('ai-chat-widget');
    await send('Việc chạy xong');

    await waitFor(async () => expect((await onlyTab()).checkpoint).toBeUndefined());
    // The turn really completed: an assistant row exists, so the clear came from `.then`.
    // Persistence lands after the outcome, so this is awaited separately.
    await waitFor(async () =>
      expect((await db.chatMessages.toArray()).filter((row) => row.role === 'assistant')).toHaveLength(1)
    );
    // The badge is derived from a live Dexie read, so it clears a beat after the row does.
    await waitFor(async () => {
      const tab = await screen.findByRole('tab');
      expect(tab.getAttribute('aria-label') ?? '').not.toContain('Bị gián đoạn');
    });
    } finally {
      loop.mockRestore();
    }
  });

  it('clears the checkpoint when the user stops the turn (a Stop is not an interruption)', async () => {
    const loop = hangForever();
    try {
      await getOrCreateActiveChatTab({ scopeKey: SCOPE_KEY, scopeType: 'global' }, db);
      render(<AIChatDrawer open onClose={vi.fn()} db={db} activeScope={{ type: 'global' }} />);
      await screen.findByTestId('ai-chat-widget');
      await send('Việc sẽ bị dừng');
      await waitFor(async () => expect((await onlyTab()).checkpoint?.status).toBe('interrupted'));

      fireEvent.click(await screen.findByRole('button', { name: 'Dừng sinh phản hồi' }));

      // Either early-return branch of the catch must still clear it — a stale marker would show
      // "gián đoạn" on a tab the user deliberately stopped.
      await waitFor(async () => expect((await db.chatTabs.toArray())[0]!.checkpoint).toBeUndefined());
    } finally {
      loop.mockRestore();
    }
  });

  it('a turn in flight does not paint "Bị gián đoạn", and its marker cannot be dismissed (MEDIUM-2)', async () => {
    // The marker is written BEFORE the turn is queued, but `processing` only appears once the
    // runtime publishes `preparing`. In that window the tab used to read "Bị gián đoạn" and offer
    // a dismiss button that erased the marker of the turn that was about to run.
    const loop = hangForever();
    try {
      await getOrCreateActiveChatTab({ scopeKey: SCOPE_KEY, scopeType: 'global' }, db);
      render(<AIChatDrawer open onClose={vi.fn()} db={db} activeScope={{ type: 'global' }} />);
      await screen.findByTestId('ai-chat-widget');
      await send('Lượt đang chạy');

      // The marker really exists while the turn is alive — that is what makes this window real.
      await waitFor(async () => expect((await onlyTab()).checkpoint?.status).toBe('interrupted'));
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 250)); });

      const tab = await screen.findByRole('tab');
      expect(tab.getAttribute('aria-label'), 'lượt đang chạy không phải gián đoạn').not.toContain('Bị gián đoạn');
      // And there is no dismiss control to erase a live turn's marker with.
      expect(screen.queryByLabelText(/Bỏ dấu gián đoạn/)).toBeNull();
      expect((await onlyTab()).checkpoint?.status, 'marker vẫn còn của lượt đang chạy').toBe('interrupted');
    } finally {
      loop.mockRestore();
    }
  });

  it('a RETRY in flight does not paint "Bị gián đoạn" either (MEDIUM-2, retry path)', async () => {
    // The retry writes its own checkpoint before `registry.retry`, so it opens the same window as
    // the send path: the marker exists, no runtime status has been published yet, and the tab used
    // to read "Bị gián đoạn" with a dismiss button for a turn that was about to run.
    vi.spyOn(orchestrator, 'runAiOrchestratorLoop').mockRejectedValue(new Error('boom'));
    await getOrCreateActiveChatTab({ scopeKey: SCOPE_KEY, scopeType: 'global' }, db);
    render(<AIChatDrawer open onClose={vi.fn()} db={db} activeScope={{ type: 'global' }} />);
    await screen.findByTestId('ai-chat-widget');
    await send('Lượt lỗi');
    // Wait for the failure card: retry only exists on a failed turn.
    const retryBtn = await screen.findByLabelText('Thử lại', undefined, { timeout: 5000 });

    // Hang the retry so the window stays open long enough to look at.
    const registry = acquireSharedRegistry(db);
    let releaseRetry: (value: never) => void = () => {};
    const retrySpy = vi.spyOn(registry, 'retry').mockImplementation(
      () => new Promise((_resolve, reject) => { releaseRetry = (v: never) => reject(v); })
    );
    try {
      fireEvent.click(retryBtn);
      // The retry's own checkpoint must exist in this window — otherwise the assertion is empty.
      await waitFor(async () => {
        const tab = await onlyTab();
        expect(tab.checkpoint?.status).toBe('interrupted');
      });
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 250)); });

      const tab = await screen.findByRole('tab');
      expect(tab.getAttribute('aria-label'), 'retry đang chạy không phải gián đoạn').not.toContain('Bị gián đoạn');
      expect(screen.queryByLabelText(/Bỏ dấu gián đoạn/)).toBeNull();
      // PROOF the injected retry is the path under test, not a leftover from the first turn.
      expect(retrySpy).toHaveBeenCalledTimes(1);
    } finally {
      await act(async () => { releaseRetry(new Error('TURN_ABORTED:user-stop') as never); });
      retrySpy.mockRestore();
    }
  });

  it('a LIVE turn keeps the badge off even when no runtime status is published (MEDIUM-2 wiring)', async () => {
    // The earlier case can pass on the runtime's own `processing` status alone, never touching
    // the live-id set. This one removes BOTH status sources for the tab, leaving `liveTurnIdsRef`
    // as the only thing that can distinguish "turn in flight" from "app-exit leftover".
    const loop = hangForever();
    try {
      await getOrCreateActiveChatTab({ scopeKey: SCOPE_KEY, scopeType: 'global' }, db);
      render(<AIChatDrawer open onClose={vi.fn()} db={db} activeScope={{ type: 'global' }} />);
      await screen.findByTestId('ai-chat-widget');
      await send('Lượt đang chạy');
      await waitFor(async () => expect((await onlyTab()).checkpoint?.status).toBe('interrupted'));

      // Nothing published: the runtime reports idle, the per-view cache holds no status.
      const registry = acquireSharedRegistry(db);
      const realPeek = registry.peek.bind(registry);
      const peekSpy = vi.spyOn(registry, 'peek').mockImplementation((key) => {
        const entry = realPeek(key);
        return entry ? ({ ...entry, getStatus: () => 'idle' } as typeof entry) : entry;
      });
      try {
        await act(async () => { await new Promise((resolve) => setTimeout(resolve, 150)); });
        const tab = await screen.findByRole('tab');
        expect(tab.getAttribute('aria-label'), 'turn sống + không status ⇒ không phải gián đoạn').not.toContain('Bị gián đoạn');
        expect(screen.queryByLabelText(/Bỏ dấu gián đoạn/)).toBeNull();
      } finally {
        peekSpy.mockRestore();
      }
    } finally {
      loop.mockRestore();
    }
  });

  it('leaves no checkpoint when registry.submit throws before any turn runs (LOW-5)', async () => {
    // `materialize` can throw synchronously (deps unresolvable). Nothing starts, so no terminal
    // callback fires — the marker written before `submit` would outlive the attempt and the tab
    // would read "Bị gián đoạn" forever for a turn that never existed.
    await getOrCreateActiveChatTab({ scopeKey: SCOPE_KEY, scopeType: 'global' }, db);
    render(<AIChatDrawer open onClose={vi.fn()} db={db} activeScope={{ type: 'global' }} />);
    await screen.findByTestId('ai-chat-widget');
    const registry = acquireSharedRegistry(db);
    const submitSpy = vi.spyOn(registry, 'submit').mockImplementation(() => {
      throw new Error('runtime deps unresolved');
    });
    try {
      await send('Việc không khởi động được');
      // PROOF the injected throw is the path under test: the spy really was the call that ran.
      // Without this the assertion below could pass on a turn that never even reached `submit`.
      await waitFor(() => expect(submitSpy).toHaveBeenCalledTimes(1));
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 400)); });
      expect((await onlyTab()).checkpoint).toBeUndefined();
      // The text is not lost: admission settled false, so the composer keeps it.
      await waitFor(() =>
        expect((screen.getByLabelText('Nội dung tin nhắn trò chuyện AI') as HTMLTextAreaElement).value).toBe(
          'Việc không khởi động được'
        )
      );
    } finally {
      submitSpy.mockRestore();
    }
  });

  it('writes no checkpoint when the send is refused before a turn exists (no API key)', async () => {    // The refusal is a SEND-PATH one now: it returns `false` before `registry.submit`, so no
    // turn is created and no marker may be left behind (a marker would read as "cut mid-turn"
    // on the next launch, for a turn that never started).
    vi.spyOn(nineRouterTokenService, 'getNineRouterApiKey').mockResolvedValue('');
    await getOrCreateActiveChatTab({ scopeKey: SCOPE_KEY, scopeType: 'global' }, db);
    render(<AIChatDrawer open onClose={vi.fn()} db={db} activeScope={{ type: 'global' }} />);
    await screen.findByTestId('ai-chat-widget');
    await send('Việc bị từ chối');

    await waitFor(async () => expect((await onlyTab()).checkpoint).toBeUndefined());
    // And the message is still the user's to send after they add a key.
    await waitFor(() =>
      expect((screen.getByLabelText('Nội dung tin nhắn trò chuyện AI') as HTMLTextAreaElement).value).toBe(
        'Việc bị từ chối'
      )
    );
  });
});

/**
 * HIGH-1: the checkpoint is ONE slot per tab, shared by every turn that runs on it. A parked turn
 * and a queued turn overlap, so "clear on finish" must mean "clear MINE", not "clear the slot".
 */
describe('checkpoint ownership (one slot, several turns)', () => {
  let db: TaskPlannerDatabase;

  beforeEach(async () => {
    db = new TaskPlannerDatabase('test-checkpoint-owner-' + Math.random().toString(36).slice(2));
    await db.open();
  });

  afterEach(async () => {
    await db.delete();
  });

  it('a finished turn leaves another turn’s marker untouched', async () => {
    const { clearChatTabCheckpointIfOwned } = await import('../../src/db/repositories/chatTabRepo');
    const tab = await getOrCreateActiveChatTab({ scopeKey: 'global', scopeType: 'global' }, db);
    await db.chatTabs.update(tab.id, {
      checkpoint: { requestId: 'turn-B', step: 'streaming', startedAt: '2026-12-02T01:00:00Z', status: 'interrupted' },
    });

    expect(await clearChatTabCheckpointIfOwned(tab.id, 'turn-A', db)).toBe(false);
    expect((await db.chatTabs.get(tab.id))?.checkpoint?.requestId).toBe('turn-B');

    // And the real owner can still clear it.
    expect(await clearChatTabCheckpointIfOwned(tab.id, 'turn-B', db)).toBe(true);
    expect((await db.chatTabs.get(tab.id))?.checkpoint).toBeUndefined();
  });
});

describe('interrupted marker has a way out (P3-M3)', () => {
  // The marker used to offer nothing but "send another turn", which starts an LLM call. The
  // dismiss is a plain row write, so it can be exercised end-to-end in jsdom without the 3D view.
  it('a dismiss button on the tab clears the checkpoint and the label', async () => {
    const db = new TaskPlannerDatabase('test-dismiss-' + Math.random().toString(36).slice(2));
    await db.open();
    const loop = hangForever();
    try {
      await getOrCreateActiveChatTab({ scopeKey: SCOPE_KEY, scopeType: 'global' }, db);
      render(<AIChatDrawer open onClose={vi.fn()} db={db} activeScope={{ type: 'global' }} />);
      await screen.findByTestId('ai-chat-widget');
      await sendIn('Việc sẽ bị cắt');
      await waitFor(async () => expect((await db.chatTabs.toArray())[0]!.checkpoint?.status).toBe('interrupted'));

      // App exit leaves the marker in place (that is the feature), then the tab must show it.
      abortAllChatTurns('app-exit');
      await awaitRetiredRegistries();
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 350)); });
      cleanup();
      resetSharedRegistry('app-exit');
      await awaitRetiredRegistries();

      render(<AIChatDrawer open onClose={vi.fn()} db={db} activeScope={{ type: 'global' }} />);
      const tab = await screen.findByRole('tab');
      await waitFor(() => expect(tab.getAttribute('aria-label')).toContain('Bị gián đoạn'));

      // The control must exist and must be reachable by name — a marker with no way out was the
      // whole finding.
      const dismiss = await screen.findByRole('button', { name: /Bỏ dấu gián đoạn/ });
      fireEvent.click(dismiss);

      await waitFor(async () => expect((await db.chatTabs.toArray())[0]!.checkpoint).toBeUndefined());
      await waitFor(() => expect(tab.getAttribute('aria-label')).not.toContain('Bị gián đoạn'));
      // Dismissing must not start anything or fake a row into the transcript.
      expect((await db.chatMessages.toArray()).filter((row) => row.role === 'assistant')).toHaveLength(0);
    } finally {
      loop.mockRestore();
      await db.delete();
    }
  });

  it('dismiss clears only the marker the tab SHOWS — a newer turn’s marker survives (LOW-1)', async () => {
    // A blind `{ checkpoint: undefined }` passes the test above too. It also erases a marker that
    // a newer turn wrote between the render and the click, losing that turn's only trace.
    const db = new TaskPlannerDatabase('test-dismiss-owned-' + Math.random().toString(36).slice(2));
    await db.open();
    const loop = hangForever();
    try {
      await getOrCreateActiveChatTab({ scopeKey: SCOPE_KEY, scopeType: 'global' }, db);
      render(<AIChatDrawer open onClose={vi.fn()} db={db} activeScope={{ type: 'global' }} />);
      await screen.findByTestId('ai-chat-widget');
      await sendIn('Việc sẽ bị cắt');
      await waitFor(async () => expect((await db.chatTabs.toArray())[0]!.checkpoint?.status).toBe('interrupted'));

      abortAllChatTurns('app-exit');
      await awaitRetiredRegistries();
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 350)); });
      cleanup();
      resetSharedRegistry('app-exit');
      await awaitRetiredRegistries();

      const tabId = (await db.chatTabs.toArray())[0]!.id;
      const RENDERED_REQUEST_ID = (await db.chatTabs.get(tabId))!.checkpoint!.requestId;
      render(<AIChatDrawer open onClose={vi.fn()} db={db} activeScope={{ type: 'global' }} />);
      await waitFor(() =>
        expect(screen.getByRole('tab').getAttribute('aria-label')).toContain('Bị gián đoạn')
      );

      // Another turn takes the slot AFTER the drawer rendered its dismiss button. Do not await:
      // the live query must not get a chance to re-render the button with the NEW id — that is
      // exactly the race this test is about.
      const dismiss = await screen.findByRole('button', { name: /Bỏ dấu gián đoạn/ });
      void db.chatTabs.update(tabId, {
        checkpoint: { requestId: 'turn-B', step: 'streaming', startedAt: '2026-12-02T01:00:00Z', status: 'interrupted' },
      });

      // The marker the button was rendered with is the one it must clear. Spying on the real
      // helper proves the requestId travelled through the render (a repo-level test alone would
      // pass even if the drawer re-read the row at click time and cleared the NEW marker).
      const repo = await import('../../src/db/repositories/chatTabRepo');
      const spy = vi.spyOn(repo, 'clearChatTabCheckpointIfOwned');
      fireEvent.click(dismiss);
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 250)); });

      expect(spy, 'phải clear đúng requestId đã render').toHaveBeenCalledWith(tabId, RENDERED_REQUEST_ID, db);
      expect(
        (await db.chatTabs.get(tabId))?.checkpoint?.requestId,
        'marker của lượt khác phải còn'
      ).toBe('turn-B');
      spy.mockRestore();
    } finally {
      loop.mockRestore();
      await db.delete();
    }
  });
});
