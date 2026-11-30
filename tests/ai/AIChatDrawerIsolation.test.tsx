// Measured flake (~1/10 for the composer-draft case) exists on e211f5c4, i.e. BEFORE Task A:
// the drawer needs more than the 1s default for a few async preludes under load.
configure({ asyncUtilTimeout: 5000 });

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, configure, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { AIChatDrawer } from '../../src/components/ai/AIChatDrawer';
import { TaskPlannerDatabase } from '../../src/db';
import {
  createChatTab,
  listTabsByScope,
  setActiveTab,
} from '../../src/db/repositories/chatTabRepo';
import {
  acquireSharedRegistry,
  conversationKeyOf,
} from '../../src/components/ai/runtime/conversationRuntimeRegistry';
import type { ChatTurnRuntimeDeps } from '../../src/components/ai/runtime/chatTurnRuntime';
import * as nineRouterTokenService from '../../src/services/ai/nineRouterTokenService';
import * as nineRouterClient from '../../src/services/ai/nineRouterClient';
import * as contextCompaction from '../../src/services/ai/contextCompaction';
import {
  clearGroundedTurnTestHooks,
  setGroundedTurnTestHooks,
} from '../../src/services/ai/groundedTurnDeps';

vi.mock('../../src/utils/pptxExport', () => ({
  exportPresentationAsFile: vi.fn(),
}));

const PROJECT_ID = '11111111-1111-4111-8111-111111111111';
const SCOPE = { type: 'cr' as const, id: PROJECT_ID, title: 'Isolation Project' };
const SCOPE_KEY = `cr:${PROJECT_ID}`;
const CHAT_ONE = '💬 Cuộc trò chuyện #1';
const CHAT_TWO = '💬 Cuộc trò chuyện #2';

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

vi.mock('../../src/components/ui/message', () => ({
  useMessage: () => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() }),
}));

describe('AIChatDrawer multi-tab isolation', () => {
  let db: TaskPlannerDatabase;
  let streamSignals: AbortSignal[];
  let streamPayloads: any[];

  const seedTabs = async (config?: Record<string, unknown>) => {
    const first = await createChatTab(
      {
        scopeType: 'cr',
        scopeKey: SCOPE_KEY,
        entityId: PROJECT_ID,
        title: CHAT_ONE,
        ...(config ? { config: config as never } : {}),
      },
      db
    );
    const second = await createChatTab(
      {
        scopeType: 'cr',
        scopeKey: SCOPE_KEY,
        entityId: PROJECT_ID,
        title: CHAT_TWO,
        ...(config ? { config: config as never } : {}),
      },
      db
    );
    await setActiveTab(SCOPE_KEY, first.id, db);
    return { first, second };
  };

  const openTab = async (title: string) => {
    const tab = await screen.findByRole('tab', { name: new RegExp(escape(title)) });
    fireEvent.click(tab);
    await waitFor(() =>
      expect(screen.getByRole('tab', { name: new RegExp(escape(title)) })).toHaveAttribute(
        'aria-selected',
        'true'
      )
    );
  };

  const submit = (text: string) => {
    fireEvent.change(screen.getByLabelText('Nội dung tin nhắn trò chuyện AI'), {
      target: { value: text },
    });
    // Another tab may be mid-stream: chat input stays typeable, so answer a prompt there or send.
    const send = screen.queryByLabelText('Gửi tin nhắn');
    if (send) fireEvent.click(send);
    else fireEvent.keyDown(screen.getByLabelText('Nội dung tin nhắn trò chuyện AI'), { key: 'Enter', metaKey: true });
  };

  beforeEach(async () => {
    streamSignals = [];
    streamPayloads = [];
    clearGroundedTurnTestHooks();
    // Ordinary chat falls through the grounded router into the tool loop.
    setGroundedTurnTestHooks({
      runGroundedTurn: async (input) => ({ kind: 'operational', routedQuery: input.query }),
    });
    db = new TaskPlannerDatabase(`isolation-${Date.now()}-${Math.random()}`);
    await db.open();
    await db.changeRequests.add({
      id: PROJECT_ID,
        code: 'CR-AI-01',
      name: 'Isolation Project',
      status: 'Open',
        type: 'ENHANCEMENT',
        targets: [],
      createdAt: '2026-10-30T00:00:00.000Z',
      updatedAt: '2026-10-30T00:00:00.000Z',
    });
    vi.spyOn(nineRouterTokenService, 'getNineRouterApiKey').mockResolvedValue('test-api-key');
    vi.spyOn(nineRouterTokenService, 'getNineRouterConfig').mockResolvedValue({
      endpoint: 'http://localhost:20128',
      defaultModel: 'gpt-4o',
      charLimit: 12000,
    });
    vi.spyOn(nineRouterTokenService, 'fetchAvailableModels').mockResolvedValue([
      'model-alpha',
      'model-beta',
    ]);
    vi.spyOn(nineRouterClient, 'streamChatCompletion').mockImplementation(
      (async function* () {
        /* no tokens */
      }) as never
    );
  });

  afterEach(async () => {
    cleanup();
    clearGroundedTurnTestHooks();
    vi.restoreAllMocks();
    // Turn tails and tab writes land asynchronously; closing first surfaces them as a
    // post-teardown Dexie DatabaseClosedError instead of a clean run.
    await new Promise<void>((resolve) => setTimeout(resolve, 25));
    db.close();
  });

  /** Deps for a foreign surface (game modal) parking a card on the shared registry. */
  const gameDeps = (): ChatTurnRuntimeDeps => ({
    runLoop: (async (options: any) => {
      await options.onMutationCheck('create_task', { name: 'Việc game' });
      return { fullResponse: 'xong', tokenUsage: {} };
    }) as never,
    saveMessage: (async () => ({ id: '', threadId: 'ai-office-game', role: 'user', content: '', createdAt: '' })) as never,
    describeMutation: async () => 'Tạo task game',
    db: {} as TaskPlannerDatabase,
  });

  const hangStream = () => {
    vi.spyOn(nineRouterClient, 'streamChatEvents').mockImplementation(((options: any) => {
      streamPayloads.push(options.payload);
      streamSignals.push(options.signal);
      return (async function* () {
        await new Promise<void>(() => {});
        yield { type: 'text' as const, delta: 'never' };
      })();
    }) as never);
  };

  it('seeds per-tab runtimes so tab badges show real per-tab status', async () => {
    await seedTabs({ analysisMode: true });
    hangStream();
    render(<AIChatDrawer open onClose={() => {}} db={db} activeScope={SCOPE} />);

    await openTab(CHAT_ONE);
    submit('Tab A request');

    await waitFor(() => expect(streamSignals).toHaveLength(1));
    await waitFor(() =>
      expect(
        screen.getByRole('tab', { name: new RegExp(`${escape(CHAT_ONE)} — Đang xử lý`) })
      ).toBeInTheDocument()
    );
    expect(
      screen.queryByRole('tab', { name: new RegExp(`${escape(CHAT_TWO)} — `) })
    ).toBeNull();
  });

  it('streams concurrently in two tabs without aborting the first request', async () => {
    await seedTabs({ analysisMode: true });
    hangStream();
    render(<AIChatDrawer open onClose={() => {}} db={db} activeScope={SCOPE} />);

    await openTab(CHAT_ONE);
    submit('Tab A request');
    await waitFor(() => expect(streamSignals).toHaveLength(1));

    await openTab(CHAT_TWO);
    submit('Tab B request');
    await waitFor(() => expect(streamSignals).toHaveLength(2));

    expect(streamSignals[0]?.aborted).toBe(false);
    expect(streamSignals[1]?.aborted).toBe(false);
  });

  it('stop aborts only the active tab request', async () => {
    await seedTabs({ analysisMode: true });
    hangStream();
    render(<AIChatDrawer open onClose={() => {}} db={db} activeScope={SCOPE} />);

    await openTab(CHAT_ONE);
    submit('Tab A request');
    await waitFor(() => expect(streamSignals).toHaveLength(1));

    await openTab(CHAT_TWO);
    submit('Tab B request');
    await waitFor(() => expect(streamSignals).toHaveLength(2));

    fireEvent.click(screen.getByLabelText('Dừng sinh phản hồi'));

    await waitFor(() => expect(streamSignals[1]?.aborted).toBe(true));
    expect(streamSignals[0]?.aborted).toBe(false);
  });

  it('unmounting the drawer leaves every tab request running', async () => {
    await seedTabs({ analysisMode: true });
    hangStream();
    const { unmount } = render(
      <AIChatDrawer open onClose={() => {}} db={db} activeScope={SCOPE} />
    );

    await openTab(CHAT_ONE);
    submit('Tab A request');
    await waitFor(() => expect(streamSignals).toHaveLength(1));

    await openTab(CHAT_TWO);
    submit('Tab B request');
    await waitFor(() => expect(streamSignals).toHaveLength(2));

    unmount();
    expect(streamSignals[0]?.aborted).toBe(false);
    expect(streamSignals[1]?.aborted).toBe(false);
  });

  it('keeps a composer draft per tab across tab switches', async () => {
    await seedTabs({ analysisMode: true });
    render(<AIChatDrawer open onClose={() => {}} db={db} activeScope={SCOPE} />);

    await openTab(CHAT_ONE);
    fireEvent.change(screen.getByLabelText('Nội dung tin nhắn trò chuyện AI'), {
      target: { value: 'Draft only in tab A' },
    });

    await openTab(CHAT_TWO);
    // The composer is re-keyed to the new tab's runtime after the durable tab/thread read
    // resolves, so the blank value arrives on a later tick than the tab's aria-selected.
    await waitFor(() =>
      expect(
        (screen.getByLabelText('Nội dung tin nhắn trò chuyện AI') as HTMLTextAreaElement).value
      ).toBe('')
    );

    await openTab(CHAT_ONE);
    await waitFor(() =>
      expect(
        (screen.getByLabelText('Nội dung tin nhắn trò chuyện AI') as HTMLTextAreaElement).value
      ).toBe('Draft only in tab A')
    );
  });

  it('persists the model per tab in ChatTab.config and resolves it after reopen', async () => {
    const { first, second } = await seedTabs({ analysisMode: true });
    const firstRender = render(
      <AIChatDrawer open onClose={() => {}} db={db} activeScope={SCOPE} />
    );
    await openTab(CHAT_ONE);

    // Refresh resolves the active tab's model from the live catalog and persists it durably.
    fireEvent.click(screen.getByLabelText('Làm mới danh sách mô hình'));
    await waitFor(async () => {
      const row = await db.chatTabs.get(first.id);
      expect(row?.config?.model).toBe('model-alpha');
    });
    const other = await db.chatTabs.get(second.id);
    expect(other?.config?.model).not.toBe('model-alpha');

    firstRender.unmount();

    hangStream();
    render(<AIChatDrawer open onClose={() => {}} db={db} activeScope={SCOPE} />);
    await openTab(CHAT_ONE);
    submit('Model after reopen');
    await waitFor(() => expect(streamPayloads).toHaveLength(1));
    expect(streamPayloads[0]?.model).toBe('model-alpha');
  });

  it('sends a non-empty model on the first turn of a fresh tab', async () => {
    await seedTabs({ analysisMode: true });
    hangStream();
    render(<AIChatDrawer open onClose={() => {}} db={db} activeScope={SCOPE} />);

    await openTab(CHAT_ONE);
    submit('First turn');
    await waitFor(() => expect(streamPayloads).toHaveLength(1));
    expect(streamPayloads[0]?.model).toBeTruthy();
    expect(streamPayloads[0]?.model).not.toBe('');
  });

  it('renders the error card only for the tab that failed', async () => {
    await seedTabs({ analysisMode: true });
    vi.spyOn(nineRouterClient, 'streamChatEvents').mockImplementation((() =>
      (async function* () {
        throw new Error('boom');
      })()) as never);
    vi.spyOn(nineRouterClient, 'streamChatCompletion').mockImplementation(
      (async function* () {
        throw new Error('boom');
      }) as never
    );

    render(<AIChatDrawer open onClose={() => {}} db={db} activeScope={SCOPE} />);
    await openTab(CHAT_ONE);
    submit('Failing turn');

    await waitFor(() =>
      expect(screen.getAllByTestId('inline-api-error-card')).toHaveLength(1)
    );

    await openTab(CHAT_TWO);
    expect(screen.queryByTestId('inline-api-error-card')).toBeNull();

    await openTab(CHAT_ONE);
    await waitFor(() =>
      expect(screen.getAllByTestId('inline-api-error-card')).toHaveLength(1)
    );
  });

  it('keeps mutation confirmation owned by its own tab', async () => {
    await seedTabs();
    let call = 0;
    vi.spyOn(nineRouterClient, 'streamChatEvents').mockImplementation((() => {
      call += 1;
      if (call === 1) {
        return (async function* () {
          yield {
            type: 'tool_calls' as const,
            calls: [
              {
                id: 'call_iso_task',
                type: 'function',
                function: {
                  name: 'create_task',
                  arguments: JSON.stringify({ name: 'Tác vụ cách ly tab' }),
                },
              },
            ],
          };
        })();
      }
      return (async function* () {
        yield { type: 'text' as const, delta: 'Đã tạo tác vụ cách ly.' };
      })();
    }) as never);

    render(<AIChatDrawer open onClose={() => {}} db={db} activeScope={SCOPE} />);
    await openTab(CHAT_ONE);
    submit('Tạo task');

    await waitFor(() =>
      expect(screen.getByTestId('ai-mutation-approval')).toBeInTheDocument()
    );

    await openTab(CHAT_TWO);
    expect(screen.queryByTestId('ai-mutation-approval')).toBeNull();

    await openTab(CHAT_ONE);
    await waitFor(() =>
      expect(screen.getByTestId('ai-mutation-approval')).toBeInTheDocument()
    );

    fireEvent.click(screen.getByRole('button', { name: 'Chấp thuận' }));
    await waitFor(() =>
      expect(screen.getByText(/Đã tạo tác vụ cách ly/i)).toBeInTheDocument()
    );
  });

  it('never commits assistant output for a request superseded mid-stream', async () => {
    await seedTabs({ analysisMode: true });
    vi.spyOn(nineRouterClient, 'streamChatEvents').mockImplementation(((options: any) => {
      streamSignals.push(options.signal);
      return (async function* () {
        await new Promise<void>((resolve) => setTimeout(resolve, 40));
        yield { type: 'text' as const, delta: 'late output' };
      })();
    }) as never);

    render(<AIChatDrawer open onClose={() => {}} db={db} activeScope={SCOPE} />);
    await openTab(CHAT_ONE);
    submit('Stop me');

    await waitFor(() => expect(screen.getByLabelText('Dừng sinh phản hồi')).toBeInTheDocument());
    fireEvent.click(screen.getByLabelText('Dừng sinh phản hồi'));

    await new Promise<void>((resolve) => setTimeout(resolve, 150));

    const tab = (await listTabsByScope(SCOPE_KEY, db)).find((row) => row.title === CHAT_ONE);
    const messages = await db.chatMessages.where('threadId').equals(tab!.threadId).toArray();
    expect(messages.filter((msg) => msg.role === 'assistant')).toHaveLength(0);
    expect(messages.filter((msg) => msg.role === 'user')).toHaveLength(1);
  });

  it('cancels a turn stopped inside the send prelude and never starts the loop', async () => {
    await seedTabs();
    const streamSpy = vi.spyOn(nineRouterClient, 'streamChatEvents');
    streamSpy.mockImplementation(((() => {
      return (async function* () {
        yield { type: 'text' as const, delta: 'must never appear' };
      })();
    }) as never));

    render(<AIChatDrawer open onClose={() => {}} db={db} activeScope={SCOPE} />);
    await openTab(CHAT_ONE);
    submit('Stop while staging');

    // The prelude paints the staged state (and therefore the Stop control) before the runtime
    // starts; stopping here must cancel the staged turn, not start it and discard the output.
    await waitFor(() => expect(screen.getByLabelText('Dừng sinh phản hồi')).toBeInTheDocument());
    fireEvent.click(screen.getByLabelText('Dừng sinh phản hồi'));

    // Let the cancelled prelude settle before teardown; an unawaited write after db.close()
    // surfaces as an unhandled DatabaseClosedError rather than a test failure.
    await waitFor(() => expect(screen.queryByLabelText('Dừng sinh phản hồi')).toBeNull());
    await new Promise<void>((resolve) => setTimeout(resolve, 50));

    expect(streamSpy).not.toHaveBeenCalled();
    const tab = (await listTabsByScope(SCOPE_KEY, db)).find((row) => row.title === CHAT_ONE);
    const messages = await db.chatMessages.where('threadId').equals(tab!.threadId).toArray();
    expect(messages.filter((msg) => msg.role === 'assistant')).toHaveLength(0);
  });

  it('never transmits a cancelled prelude when a newer send supersedes it', async () => {
    await seedTabs();

    // Hold the first send inside its prelude until the test says otherwise.
    let releaseFirstKey: () => void = () => {};
    const firstKeyHeld = new Promise<void>((resolve) => {
      releaseFirstKey = resolve;
    });
    let keyCalls = 0;
    vi.spyOn(nineRouterTokenService, 'getNineRouterApiKey').mockImplementation(async () => {
      keyCalls += 1;
      if (keyCalls === 1) await firstKeyHeld;
      return 'test-api-key';
    });

    const payloads: any[] = [];
    vi.spyOn(nineRouterClient, 'streamChatEvents').mockImplementation(((options: any) => {
      payloads.push(options.payload);
      return (async function* () {
        yield { type: 'text' as const, delta: 'Xong' };
      })();
    }) as never);

    render(<AIChatDrawer open onClose={() => {}} db={db} activeScope={SCOPE} />);
    await openTab(CHAT_ONE);
    submit('Lượt bị hủy');

    await waitFor(() => expect(screen.getByLabelText('Dừng sinh phản hồi')).toBeInTheDocument());
    fireEvent.click(screen.getByLabelText('Dừng sinh phản hồi'));
    await waitFor(() => expect(screen.getByLabelText('Gửi tin nhắn')).toBeInTheDocument());

    // A second send must not revive the cancelled prelude: its token is already gone.
    submit('Lượt thay thế');
    releaseFirstKey();

    await waitFor(() => expect(payloads).toHaveLength(1));
    // The cancelled send never reaches the transport; the replacement is the turn that runs.
    const sent = payloads[0].messages as Array<{ role: string; content: string }>;
    const userTurns = sent.filter((msg) => msg.role === 'user');
    expect(userTurns[userTurns.length - 1]!.content).toBe('Lượt thay thế');
  });

  it('approval answered by text clears the card on every alias of the conversation', async () => {
    await seedTabs();
    let call = 0;
    vi.spyOn(nineRouterClient, 'streamChatEvents').mockImplementation((() => {
      call += 1;
      if (call === 1) {
        return (async function* () {
          yield {
            type: 'tool_calls' as const,
            calls: [{
              id: 'call_alias_approval',
              type: 'function',
              function: { name: 'create_task', arguments: JSON.stringify({ name: 'Việc cách ly' }) },
            }],
          };
        })();
      }
      return (async function* () {
        yield { type: 'text' as const, delta: 'Đã tạo xong.' };
      })();
    }) as never);

    render(<AIChatDrawer open onClose={() => {}} db={db} activeScope={SCOPE} />);
    await openTab(CHAT_ONE);
    submit('Tạo task');
    await waitFor(() => expect(screen.getByTestId('ai-mutation-approval')).toBeInTheDocument());

    // Trả lời "có" bằng text, không bấm nút: card phải biến mất và lượt tiếp tục.
    submit('có');
    await waitFor(() => expect(screen.queryByTestId('ai-mutation-approval')).toBeNull());
    await waitFor(() => expect(screen.getByText(/Đã tạo xong/)).toBeInTheDocument());
  });

  it('never resolves a card parked by another surface on the shared registry', async () => {
    await seedTabs();
    hangStream();
    render(<AIChatDrawer open onClose={() => {}} db={db} activeScope={SCOPE} />);
    await openTab(CHAT_ONE);

    // Another shell (the game modal) parks a card on the SAME shared registry.
    const registry = acquireSharedRegistry(db);
    const gameKey = conversationKeyOf({ conversationId: 'ai-office-game' });
    void registry.submit(
      gameKey,
      async () => ({
        threadId: 'ai-office-game', scopeKey: 'ai-office-game', text: 'tạo task',
        autoApprove: false, model: 'm', endpoint: 'http://localhost', apiKey: 'k',
        systemMessages: [], history: [], tools: [],
      }),
      { createDeps: () => gameDeps() }
    ).catch(() => {});
    await waitFor(() => expect(registry.peek(gameKey)?.getStatus()).toBe('awaiting-approval'));

    // The user types a confirmation in the drawer, which owns no such card.
    submit('có');
    await new Promise<void>((resolve) => setTimeout(resolve, 20));

    expect(registry.peek(gameKey)?.getStatus()).toBe('awaiting-approval');
    registry.abort(gameKey, 'user-stop');
  });

  it('still owns a parked card after a remount (R2-M2)', async () => {
    await seedTabs();
    let call = 0;
    vi.spyOn(nineRouterClient, 'streamChatEvents').mockImplementation((() => {
      call += 1;
      if (call === 1) {
        return (async function* () {
          yield {
            type: 'tool_calls' as const,
            calls: [{
              id: 'call_remount_approval',
              type: 'function',
              function: { name: 'create_task', arguments: JSON.stringify({ name: 'Việc remount' }) },
            }],
          };
        })();
      }
      return (async function* () {
        yield { type: 'text' as const, delta: 'Đã xử lý sau remount.' };
      })();
    }) as never);

    const first = render(<AIChatDrawer open onClose={() => {}} db={db} activeScope={SCOPE} />);
    await openTab(CHAT_ONE);
    submit('Tạo task');
    await waitFor(() => expect(screen.getByTestId('ai-mutation-approval')).toBeInTheDocument());
    // Remount: the drawer's send-populated alias set is empty, but the tab (and its card) remain.
    first.unmount();

    render(<AIChatDrawer open onClose={() => {}} db={db} activeScope={SCOPE} />);
    await openTab(CHAT_ONE);
    await waitFor(() => expect(screen.getByTestId('ai-mutation-approval')).toBeInTheDocument());

    submit('có');
    await waitFor(() => expect(screen.queryByTestId('ai-mutation-approval')).toBeNull());
    await waitFor(() => expect(screen.getByText(/Đã xử lý sau remount/)).toBeInTheDocument());
  });

  it('queues a send behind a parked approval, keeps the card and shows the user row', async () => {
    await seedTabs();
    let call = 0;
    vi.spyOn(nineRouterClient, 'streamChatEvents').mockImplementation(((options: any) => {
      call += 1;
      if (call === 1) {
        return (async function* () {
          yield {
            type: 'tool_calls' as const,
            calls: [{
              id: 'call_parked_send',
              type: 'function',
              function: { name: 'create_task', arguments: JSON.stringify({ name: 'Việc chờ' }) },
            }],
          };
        })();
      }
      const text = String(options.payload.messages.at(-1)?.content ?? '');
      return (async function* () {
        yield { type: 'text' as const, delta: `trả lời cho ${text}` };
      })();
    }) as never);

    render(<AIChatDrawer open onClose={() => {}} db={db} activeScope={SCOPE} />);
    await openTab(CHAT_ONE);
    submit('Tạo task');
    await waitFor(() => expect(screen.getByTestId('ai-mutation-approval')).toBeInTheDocument());

    // Second send while parked: queued, card stays, user row appears immediately.
    submit('Lượt hai');
    await waitFor(() => expect(screen.getByText('Lượt hai')).toBeInTheDocument());
    // The queued row is painted once, and the parked card survives the send.
    expect(screen.getAllByText('Lượt hai')).toHaveLength(1);
    expect(screen.getByTestId('ai-mutation-approval')).toBeInTheDocument();
    // Parked + queued: the chip collapses to "+1" so the header tag row never overflows.
    expect(screen.getByText('+1')).toBeInTheDocument();
    expect(screen.getByTestId('ai-turn-status-live').textContent).toContain('1 lượt đang xếp hàng');

    fireEvent.click(screen.getByRole('button', { name: 'Chấp thuận' }));
    await waitFor(() => expect(screen.getByText(/trả lời cho Lượt hai/)).toBeInTheDocument());
  });

  it('keeps the replacement turn visible when the cancelled prelude returns late', async () => {
    await seedTabs();

    // Park the first turn inside P3 compaction rather than at the api-key read. The prelude's
    // P1 thread guard adds an await before P2, so a Stop now wins that race every time and the
    // turn would bail before reaching the key read — leaving turn 2 to park forever. A flag (not
    // a call count) gates the hold: the cancelled turn never reaches P3, so a count would make
    // the LIVE turn park instead.
    let releaseFirstCompaction: () => void = () => {};
    const firstCompactionHeld = new Promise<void>((resolve) => {
      releaseFirstCompaction = resolve;
    });
    let holdCompaction = true;
    let compactionEntered = false;
    vi.spyOn(contextCompaction, 'compactThreadContext').mockImplementation((async () => {
      if (!holdCompaction) return;
      compactionEntered = true;
      await firstCompactionHeld;
    }) as never);

    let releaseStream: () => void = () => {};
    const streamHeld = new Promise<void>((resolve) => {
      releaseStream = resolve;
    });
    vi.spyOn(nineRouterClient, 'streamChatEvents').mockImplementation(((options: any) => {
      streamPayloads.push(options.payload);
      return (async function* () {
        await streamHeld;
        yield { type: 'text' as const, delta: 'Đang trả lời thay thế' };
      })();
    }) as never);

    render(<AIChatDrawer open onClose={() => {}} db={db} activeScope={SCOPE} />);
    await openTab(CHAT_ONE);
    submit('Lượt bị hủy');
    // Stop only once the prelude is provably parked inside P3. Clicking on a timer relied on Stop
    // winning a race it sometimes loses, which is what made this case flaky.
    await waitFor(() => expect(compactionEntered).toBe(true));
    fireEvent.click(screen.getByLabelText('Dừng sinh phản hồi'));
    await waitFor(() => expect(screen.getByLabelText('Gửi tin nhắn')).toBeInTheDocument());

    // From here only the cancelled turn stays parked.
    holdCompaction = false;
    submit('Lượt thay thế');
    // The replacement reaches the transport while the cancelled prelude is still parked.
    await waitFor(() => expect(streamPayloads).toHaveLength(1));

    // Now let the stale prelude unwind. It must not touch the live turn's indicators: the live
    // Stop control and tab stay, and no error card appears on the live turn.
    releaseFirstCompaction();
    await waitFor(() => expect(screen.getByLabelText('Dừng sinh phản hồi')).toBeInTheDocument());
    await waitFor(() => expect(screen.getByRole('tab', { name: /Lượt|Đang xử lý/ })).toBeInTheDocument());
    expect(screen.queryByTestId('inline-api-error-card')).toBeNull();
    expect(screen.queryByTestId('ai-mutation-approval')).toBeNull();

    releaseStream();
    await waitFor(() =>
      expect(screen.getByText('Đang trả lời thay thế')).toBeInTheDocument()
    );
  });
});
