import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, configure, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { AIChatDrawer } from '../../src/components/ai/AIChatDrawer';
import { TaskPlannerDatabase } from '../../src/db/index';
import {
  setGroundedTurnTestHooks,
  clearGroundedTurnTestHooks,
} from '../../src/services/ai/groundedTurnDeps';
import type { GroundedTurnResult } from '../../src/services/ai/groundedTurn';
import type { ChatMessageGrounding } from '../../src/services/ai/groundedAnswerSchemas';
import { KNOWLEDGE_SERVER_EMPTY_NOTICE } from '../../src/services/ai/knowledgeOutcome';
import {
  createOrGetThread,
  getMessagesByThreadId,
  saveMessage,
} from '../../src/db/repositories/chatRepo';
import * as orchestrator from '../../src/services/ai/aiOrchestratorLoop';
import * as nineRouterTokenService from '../../src/services/ai/nineRouterTokenService';
import * as nineRouterClient from '../../src/services/ai/nineRouterClient';

vi.mock('../../src/utils/pptxExport', () => ({
  exportPresentationAsFile: vi.fn(),
}));

// This suite mounts the whole drawer (tabs + Dexie + AntD). Running merged with five other
// suites on one worker stretches first paint past Testing Library's 1s default, so `findBy*`
// timed out only in the merged run. Raise THIS file's async budget, not the global default.
configure({ asyncUtilTimeout: 5000 });

/**
 * Grounding reachable from the AI Chat drawer AFTER 261126-diw (`38fcd9ed`) removed the
 * grounded submit pipeline. The drawer now always submits through the orchestrator loop, so
 * this suite pins exactly the two surviving contracts:
 *
 *   1. RENDER path — a persisted `grounding` renders the grounded card family and its CTAs
 *      reach the live drawer callbacks (synthesize from stored evidence, retry, settings,
 *      citations, seed entities, knowledge server-empty notice).
 *   2. SUBMIT path — one turn = one orchestrator dispatch, and Stop/close/scope-change
 *      ownership of that turn.
 *
 * Behaviours the old suite asserted but the code no longer has (grounded routing on submit,
 * `clarify_intent`, `routedScope` chips produced by a turn) are documented in
 * `.workspace/implement-worker/test-cleanup-round.md`; the components behind them are still
 * covered by `GroundedAnswerCard.test.tsx` (#23, #24).
 */
describe('AIChatDrawer grounded rendering and turn ownership', () => {
  let testDb: TaskPlannerDatabase;

  const submitMessage = (text: string) => {
    const input = screen.getByLabelText('Nội dung tin nhắn trò chuyện AI');
    fireEvent.change(input, { target: { value: text } });
    const send = screen.queryByLabelText('Gửi tin nhắn');
    if (send) fireEvent.click(send);
    else fireEvent.keyDown(input, { key: 'Enter', metaKey: true });
  };

  const validGroundedAnswer: ChatMessageGrounding = {
    schemaVersion: 1,
    authority: 'server',
    outcome: 'READY',
    answer: {
      schemaVersion: 1,
      language: 'vi',
      conclusion: 'Quy trình CYTP1002 hoàn tất bước xác thực OTP. Khách hàng xác thực OTP qua SMS [S1].',
      claims: [
        {
          id: 'C1',
          text: 'Khách hàng xác thực OTP qua SMS.',
          classification: 'DIRECT',
          citationIds: ['S1'],
          pathId: null,
        },
      ],
      unsupportedParts: [],
    },
    citations: [
      {
        citationId: 'S1',
        documentId: '10000000-0000-4000-8000-000000000001',
        documentTitle: 'CYTP1002 Đặc tả',
        sectionAnchor: 'Section 1',
        lineStart: 1,
        lineEnd: 5,
        authority: 'server',
        evidenceClass: 'OBSERVED',
        snapshotId: 'gsnap_11111111',
        publishedContentHash: 'a'.repeat(64),
        citedExcerpt: 'Khách hàng xác thực OTP qua SMS.',
      },
    ],
    paths: [],
    conflicts: [],
    scope: {
      setIds: ['10000000-0000-4000-8000-000000000002'],
      routedScope: {
        domain: 'CoreBanking',
        environment: 'Production',
        version: 'v1.0',
        comparisonMode: 'single',
      },
    },
    modalityDiagnostics: {
      fulltext: { status: 'ok', latencyMs: 5, itemCount: 1 },
      vector: { status: 'ok', latencyMs: 10, itemCount: 1 },
      graph: { status: 'ok', latencyMs: 8, itemCount: 0 },
    },
    coverageWarnings: [],
    fallbackReason: 'NONE',
    routerVersion: 'router-v1',
    promptVersion: 'grounded-v1',
    modelId: 'gpt-4o',
    createdAt: '2026-10-11T10:00:00.000Z',
  };

  const seedThread = () => createOrGetThread({ scopeType: 'global' }, testDb);

  const seedAssistantGrounding = async (grounding: ChatMessageGrounding) => {
    const thread = await seedThread();
    const assistantMessage = await saveMessage(
      { threadId: thread.id, role: 'assistant', content: '', grounding },
      testDb
    );
    return { thread, assistantMessage };
  };

  /** Orchestrator stand-in: one dispatch per turn, everything else is the drawer's own. */
  const loopSpy = (impl?: (options: any) => Promise<any>) =>
    vi.spyOn(orchestrator, 'runAiOrchestratorLoop').mockImplementation(
      (impl ??
        (async () => ({
          fullResponse: 'Đã xử lý yêu cầu.',
          cleanResponse: 'Đã xử lý yêu cầu.',
          messages: [],
          tokenUsage: {},
          generatedFiles: [],
          truncated: false,
          loopLimitReached: false,
        }))) as never
    );

  beforeEach(async () => {
    testDb = new TaskPlannerDatabase('TestGroundedWiring_' + Math.random().toString(36).slice(2));
    await testDb.open();
    clearGroundedTurnTestHooks();
    vi.spyOn(nineRouterTokenService, 'getNineRouterApiKey').mockResolvedValue('test-api-key');
    vi.spyOn(nineRouterTokenService, 'getNineRouterConfig').mockResolvedValue({
      endpoint: 'http://localhost:20128',
      defaultModel: 'gpt-4o',
      charLimit: 12000,
    });
    vi.spyOn(nineRouterTokenService, 'fetchAvailableModels').mockResolvedValue(['gpt-4o']);
    // Ordinary chat falls through the router into the tool loop; no case here needs the
    // grounded routing pipeline the drawer no longer calls.
    setGroundedTurnTestHooks({
      runGroundedTurn: async (input) => ({ kind: 'operational', routedQuery: input.query }),
    });
  });

  afterEach(async () => {
    cleanup();
    clearGroundedTurnTestHooks();
    vi.restoreAllMocks();
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    testDb.close();
  });

  describe('render path of a persisted grounding', () => {
    it('READY renders the grounded card and a citation chip opens the quick preview', async () => {
      await seedAssistantGrounding(validGroundedAnswer);
      render(<AIChatDrawer open onClose={() => {}} db={testDb} />);

      await waitFor(() => {
        expect(screen.getByText(/Khách hàng xác thực OTP qua SMS/)).toBeInTheDocument();
        expect(screen.getAllByText('[1]')[0]).toBeInTheDocument();
      });

      fireEvent.click(screen.getAllByText('[1]')[0]!);
      await waitFor(() => {
        expect(screen.getByText('Xem nhanh tài liệu')).toBeInTheDocument();
      });
    });

    it('MODEL_UNAVAILABLE renders EvidenceOnlyCard and synthesizes from stored evidence', async () => {
      const evidenceOnly: ChatMessageGrounding = {
        ...validGroundedAnswer,
        outcome: 'MODEL_UNAVAILABLE',
        answer: null,
      };
      const { thread, assistantMessage } = await seedAssistantGrounding(evidenceOnly);
      const synthMock = vi.fn().mockResolvedValue({
        kind: 'grounded_answer',
        grounding: validGroundedAnswer,
      } as GroundedTurnResult);
      setGroundedTurnTestHooks({
        runGroundedTurn: async (input) => ({ kind: 'operational', routedQuery: input.query }),
        synthesizeFromStoredEvidence: synthMock,
      });

      render(<AIChatDrawer open onClose={() => {}} db={testDb} />);
      fireEvent.click(await screen.findByText('Tạo câu trả lời từ bằng chứng'));

      await waitFor(() => expect(synthMock).toHaveBeenCalledTimes(1));
      // The stored evidence row is upgraded in place — no new assistant row.
      await waitFor(async () => {
        const rows = await getMessagesByThreadId(thread.id, testDb);
        const target = rows.find((row) => row.id === assistantMessage.id);
        expect(target?.grounding?.outcome).toBe('READY');
      });
      expect(await screen.findByText(/Khách hàng xác thực OTP qua SMS/)).toBeInTheDocument();
    });

    it('synthesis without a configured model surfaces a config error instead of failing silently', async () => {
      vi.spyOn(nineRouterTokenService, 'getNineRouterApiKey').mockResolvedValue('');
      const onOpenSettings = vi.fn();
      const synthMock = vi.fn();
      setGroundedTurnTestHooks({
        runGroundedTurn: async (input) => ({ kind: 'operational', routedQuery: input.query }),
        synthesizeFromStoredEvidence: synthMock,
      });
      await seedAssistantGrounding({
        ...validGroundedAnswer,
        outcome: 'MODEL_UNAVAILABLE',
        answer: null,
      });

      render(
        <AIChatDrawer open onClose={() => {}} onOpenSettings={onOpenSettings} db={testDb} />
      );
      fireEvent.click(await screen.findByText('Tạo câu trả lời từ bằng chứng'));

      await waitFor(() => {
        expect(screen.getByText('Không thể tạo câu trả lời từ bằng chứng')).toBeInTheDocument();
        expect(
          screen.getByText('Chưa cấu hình đầy đủ API Key, endpoint hoặc mô hình 9router.')
        ).toBeInTheDocument();
      });
      expect(synthMock).not.toHaveBeenCalled();

      fireEvent.click(screen.getByText('Cài đặt'));
      expect(onOpenSettings).toHaveBeenCalledTimes(1);
    });

    it('INVALID_GROUNDED_OUTPUT retry re-sends the last prompt through the orchestrator', async () => {
      const run = loopSpy();
      await seedAssistantGrounding({
        ...validGroundedAnswer,
        outcome: 'INVALID_GROUNDED_OUTPUT',
        answer: null,
      });

      render(<AIChatDrawer open onClose={() => {}} db={testDb} />);
      // The retry reuses the tab's last submitted text; seed it through a real turn first so
      // the button has something to resend.
      submitMessage('Lỗi đầu ra');
      await waitFor(() => expect(run).toHaveBeenCalledTimes(1));

      fireEvent.click(await screen.findByText('Thử lại'));
      await waitFor(() => expect(run).toHaveBeenCalledTimes(2));
      const lastMessages = run.mock.calls[1]?.[0]?.messages as Array<{ role: string; content: string }>;
      expect(lastMessages.some((m) => m.role === 'user' && m.content === 'Lỗi đầu ra')).toBe(true);
    });

    it('"Tra cứu lại" re-sends the last prompt as a fresh turn', async () => {
      const run = loopSpy();
      // The CTA lives on the outcome card; a structured answer short-circuits into the compact
      // answer bubble, so this pins the no-answer branch.
      await seedAssistantGrounding({
        ...validGroundedAnswer,
        outcome: 'INVALID_GROUNDED_OUTPUT',
        answer: null,
      });
      render(<AIChatDrawer open onClose={() => {}} db={testDb} />);

      // A real turn gives the tab the `lastSubmittedText` the CTA reuses.
      submitMessage('CYTP1002 là gì?');
      await waitFor(() => expect(run).toHaveBeenCalledTimes(1));

      fireEvent.click(await screen.findByText('Tra cứu lại'));
      await waitFor(() => expect(run).toHaveBeenCalledTimes(2));
      const messages = run.mock.calls[1]?.[0]?.messages as Array<{ role: string; content: string }>;
      expect(messages.at(-1)).toEqual({ role: 'user', content: 'CYTP1002 là gì?' });
    });

    it('NEEDS_CLARIFICATION candidate chip re-sends the resolved URN through the send path', async () => {
      const run = loopSpy();
      const ambiguity = (citations: ChatMessageGrounding['citations']) => ({
        ...validGroundedAnswer,
        outcome: 'NEEDS_CLARIFICATION' as const,
        answer: null,
        citations,
      });
      const candidates = [
        {
          citationId: 'S1',
          documentId: '10000000-0000-4000-8000-000000000001',
          documentTitle: 'CYTP1002 Spec V1',
          sectionAnchor: 'Section 1',
          lineStart: 1,
          lineEnd: 5,
          authority: 'server' as const,
          evidenceClass: 'OBSERVED' as const,
          snapshotId: 'gsnap_11111111',
          publishedContentHash: 'a'.repeat(64),
          citedExcerpt: 'Khách hàng xác thực OTP qua SMS.',
        },
      ];
      await seedAssistantGrounding(ambiguity(candidates));

      render(<AIChatDrawer open onClose={() => {}} db={testDb} />);

      fireEvent.click(await screen.findByText('CYTP1002 Spec V1'));

      await waitFor(() => expect(run).toHaveBeenCalledTimes(1));
      const messages = run.mock.calls[0]?.[0]?.messages as Array<{ role: string; content: string }>;
      // The chip sends the candidate's identifier, never its display label. NOTE: for a
      // persisted citation that identifier is `sectionAnchor`, not a document URN — the chip
      // builder prefers the anchor (ChatMessageBubble:755-758). Reported to coordinator as a
      // separate quality concern; this test pins today's wiring, not the anchor choice.
      expect(messages.at(-1)?.content).toBe('Section 1');
      expect(messages.at(-1)?.content).not.toBe('CYTP1002 Spec V1');
    });

    it('NO_EVIDENCE refinement chip fills the composer and never auto-sends', async () => {
      const run = loopSpy();
      await seedAssistantGrounding({
        ...validGroundedAnswer,
        outcome: 'NO_EVIDENCE',
        answer: null,
        coverageWarnings: ['Mở rộng phạm vi tìm kiếm'],
      });

      render(<AIChatDrawer open onClose={() => {}} db={testDb} />);

      fireEvent.click(await screen.findByText('Mở rộng phạm vi tìm kiếm'));

      await waitFor(() =>
        expect(
          (screen.getByLabelText('Nội dung tin nhắn trò chuyện AI') as HTMLTextAreaElement).value
        ).toBe('Mở rộng phạm vi tìm kiếm')
      );
      // UI-SPEC: a refinement populates the input for the user to edit — no turn starts.
      // Flush one macrotask so an accidental auto-send (which resolves asynchronously) is
      // observable — otherwise `not.toHaveBeenCalled()` can pass before the send even starts.
      // An accidental auto-send is observable only after the whole send prelude runs (thread
      // read, config, compaction, intent route, tools) — measured ~70ms with a mutation that
      // called handleSendTurn. A single macrotask flushed too early and passed falsely, so give
      // the assertion a bounded window instead of a fixed tick.
      // ponytail: 500ms ceiling ≈ 7× the measured prelude; raise it if the prelude grows (it is
      // a negative assert, so a too-small window silently weakens the test).
      const deadline = Date.now() + 500;
      while (Date.now() < deadline && run.mock.calls.length === 0) {
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      expect(run).not.toHaveBeenCalled();
    });

    it('ERROR_AUTH repair CTA opens settings', async () => {
      const onOpenSettings = vi.fn();
      await seedAssistantGrounding({
        ...validGroundedAnswer,
        outcome: 'ERROR_AUTH',
        answer: null,
      });

      render(
        <AIChatDrawer open onClose={() => {}} onOpenSettings={onOpenSettings} db={testDb} />
      );
      fireEvent.click(await screen.findByText('Cài đặt'));
      expect(onOpenSettings).toHaveBeenCalledTimes(1);
    });

    it('LOCAL_FALLBACK_SYNTHESIS renders the local-only banner and never a server notice', async () => {
      // A structured answer takes the compact answer branch, so the banner-bearing card is
      // only reachable with `answer: null` — same shape the pre-removal pipeline persisted.
      const local: ChatMessageGrounding = {
        ...validGroundedAnswer,
        authority: 'local',
        outcome: 'LOCAL_FALLBACK_SYNTHESIS',
        answer: null,
        citations: [],
        paths: null,
        conflicts: null,
        scope: null,
        modalityDiagnostics: null,
        routerVersion: null,
        fallbackReason: 'SERVER_ABSENT',
      };
      await seedAssistantGrounding(local);

      render(<AIChatDrawer open onClose={() => {}} db={testDb} />);
      await waitFor(() => {
        expect(
          screen.getByText(/Chỉ tìm từ khoá trên Markdown đã lập chỉ mục cục bộ/)
        ).toBeInTheDocument();
      });
      expect(screen.queryByText(KNOWLEDGE_SERVER_EMPTY_NOTICE)).toBeNull();
    });

    it('does not invent the knowledge server-empty notice for a normal grounded answer', async () => {
      await seedAssistantGrounding(validGroundedAnswer);
      render(<AIChatDrawer open onClose={() => {}} db={testDb} />);
      await screen.findByText(/Khách hàng xác thực OTP qua SMS/);
      expect(screen.queryByText(KNOWLEDGE_SERVER_EMPTY_NOTICE)).toBeNull();
    });
  });

  describe('server-empty notice on the live tool-event path', () => {
    it('a NO_PUBLISHED_SETS retrieve_knowledge result adds exactly one canonical notice row', async () => {
      const thread = await seedThread();
      const run = loopSpy(async (options: any) => {
        options.onToolCall?.({ id: 'call-1', name: 'retrieve_knowledge', args: { query: 'OTP' } });
        options.onToolResult?.('call-1', JSON.stringify({ outcome: 'NO_PUBLISHED_SETS' }), 3);
        // A second result for the same turn must not duplicate the notice.
        options.onToolResult?.('call-1', JSON.stringify({ outcome: 'NO_PUBLISHED_SETS' }), 3);
        return {
          fullResponse: 'Đã kiểm tra tri thức.',
          cleanResponse: 'Đã kiểm tra tri thức.',
          messages: [],
          tokenUsage: {},
          generatedFiles: [],
          truncated: false,
          loopLimitReached: false,
        };
      });

      render(<AIChatDrawer open onClose={() => {}} db={testDb} />);
      submitMessage('Kiến thức về OTP');

      await waitFor(() => expect(run).toHaveBeenCalledTimes(1));
      await waitFor(() => {
        expect(screen.getByText(KNOWLEDGE_SERVER_EMPTY_NOTICE)).toBeInTheDocument();
      });

      const rows = await getMessagesByThreadId(thread.id, testDb);
      expect(
        rows.filter((row) => row.role === 'system' && row.content === KNOWLEDGE_SERVER_EMPTY_NOTICE)
      ).toHaveLength(1);
    });
  });

  describe('find-related from a seed entity', () => {
    const seedEntity = {
      urn: 'urn:plannermate:corebanking:DatabaseObject:MAIN1.EVT_EVENT' as const,
      canonicalName: 'MAIN1.EVT_EVENT',
      kind: 'DatabaseObject' as const,
      snapshotId: '10000000-0000-4000-8000-000000000001',
      evidenceClass: 'OBSERVED' as const,
    };

    const seedGrounding: ChatMessageGrounding = {
      ...validGroundedAnswer,
      outcome: 'SEED_ONLY',
      answer: null,
      citations: [],
      entities: [seedEntity],
      graphCounts: { entity: 1, edge: 0, path: 0 },
      createdAt: '2026-10-24T10:00:00.000Z',
    };

    const seedRows = async () => {
      const thread = await seedThread();
      const userMessage = await saveMessage(
        { threadId: thread.id, role: 'user', content: 'MAIN1.EVT_EVENT là gì?' },
        testDb
      );
      const assistantMessage = await saveMessage(
        { threadId: thread.id, role: 'assistant', content: '', grounding: seedGrounding },
        testDb
      );
      return { thread, userMessage, assistantMessage };
    };

    it('appends the fixed follow-up turn and leaves the source rows byte-for-byte unchanged', async () => {
      const { thread, userMessage, assistantMessage } = await seedRows();
      const beforeUser = JSON.stringify(userMessage);
      const beforeAssistant = JSON.stringify(assistantMessage);
      const run = loopSpy();

      render(<AIChatDrawer open onClose={() => {}} db={testDb} />);
      fireEvent.click(await screen.findByRole('button', { name: 'Tìm liên quan' }));

      await waitFor(() => expect(run).toHaveBeenCalledTimes(1));
      const messages = run.mock.calls[0]?.[0]?.messages as Array<{ role: string; content: string }>;
      expect(messages.at(-1)).toEqual({
        role: 'user',
        content: 'Tìm mọi quan hệ liên quan đến MAIN1.EVT_EVENT',
      });

      await waitFor(async () => {
        const rows = await getMessagesByThreadId(thread.id, testDb);
        const userRows = rows.filter((row) => row.role === 'user');
        expect(userRows).toHaveLength(2);
        expect(userRows[1]?.content).toBe('Tìm mọi quan hệ liên quan đến MAIN1.EVT_EVENT');
      });
      const rows = await getMessagesByThreadId(thread.id, testDb);
      expect(JSON.stringify(rows.find((row) => row.id === userMessage.id))).toBe(beforeUser);
      expect(JSON.stringify(rows.find((row) => row.id === assistantMessage.id))).toBe(
        beforeAssistant
      );
    });

    it('repeated clicks while the follow-up turn is pending start no second turn', async () => {
      await seedRows();
      const gate: { release?: () => void } = {};
      const run = loopSpy(
        () =>
          new Promise((resolve) => {
            gate.release = () =>
              resolve({
                fullResponse: 'xong',
                cleanResponse: 'xong',
                messages: [],
                tokenUsage: {},
                generatedFiles: [],
                truncated: false,
                loopLimitReached: false,
              });
          })
      );

      render(<AIChatDrawer open onClose={() => {}} db={testDb} />);
      fireEvent.click(await screen.findByRole('button', { name: 'Tìm liên quan' }));
      await waitFor(() => expect(run).toHaveBeenCalledTimes(1));

      const pending = screen.getByRole('button', { name: /Tìm liên quan/ });
      expect(pending).toBeDisabled();
      fireEvent.click(pending);
      expect(run).toHaveBeenCalledTimes(1);

      gate.release?.();
      // The card re-enables only after the follow-up turn settles and the transcript re-reads;
      // wait on the durable rows first so this is not a 1s poll on a derived UI flag.
      await waitFor(async () => {
        const threads = await testDb.chatThreads.toArray();
        const rows = threads[0] ? await getMessagesByThreadId(threads[0].id, testDb) : [];
        expect(rows.filter((row) => row.role === 'assistant')).toHaveLength(2);
      });
      await waitFor(() =>
        expect(screen.getByRole('button', { name: /Tìm liên quan/ })).toBeEnabled()
      );
    });

    it('a manually typed message still reaches the loop verbatim', async () => {
      await seedRows();
      const run = loopSpy();

      render(<AIChatDrawer open onClose={() => {}} db={testDb} />);
      // The seeded SEED_ONLY card must be on screen before the count is meaningful.
      await screen.findByTestId('grounded-bubble');
      const groundedBubblesBefore = screen.queryAllByTestId('grounded-bubble').length;
      submitMessage('MAIN1.EVT_EVENT được dùng ở đâu?');

      await waitFor(() => expect(run).toHaveBeenCalledTimes(1));
      const messages = run.mock.calls[0]?.[0]?.messages as Array<{ role: string; content: string }>;
      expect(messages.at(-1)).toEqual({
        role: 'user',
        content: 'MAIN1.EVT_EVENT được dùng ở đâu?',
      });
      // A typed send starts a normal turn and adds no grounded card of its own (the seeded
      // SEED_ONLY card is still on screen, so compare counts rather than absence).
      expect(screen.queryAllByTestId('grounded-bubble')).toHaveLength(groundedBubblesBefore);
    });
  });

  describe('turn ownership', () => {
    it('closing and unmounting the drawer never abort the running turn (requirement 8)', async () => {
      const signals: AbortSignal[] = [];
      vi.spyOn(nineRouterClient, 'streamChatEvents').mockImplementation(((options: any) => {
        signals.push(options.signal);
        return (async function* () {
          await new Promise<void>(() => {});
          yield { type: 'text' as const, delta: 'never' };
        })();
      }) as never);

      const { rerender, unmount } = render(
        <AIChatDrawer open onClose={() => {}} db={testDb} />
      );
      submitMessage('CYTP1002 là gì?');
      await waitFor(() => expect(signals).toHaveLength(1));

      rerender(<AIChatDrawer open={false} onClose={() => {}} db={testDb} />);
      expect(signals[0]?.aborted).toBe(false);

      unmount();
      expect(signals[0]?.aborted).toBe(false);
    });

    it('a scope change releases the view alias without aborting the turn', async () => {
      const signals: AbortSignal[] = [];
      vi.spyOn(nineRouterClient, 'streamChatEvents').mockImplementation(((options: any) => {
        signals.push(options.signal);
        return (async function* () {
          await new Promise<void>(() => {});
          yield { type: 'text' as const, delta: 'never' };
        })();
      }) as never);

      const { rerender } = render(
        <AIChatDrawer open onClose={() => {}} db={testDb} activeScope={{ type: 'task', id: 'task-1' }} />
      );
      submitMessage('CYTP1002 là gì?');
      await waitFor(() => expect(signals).toHaveLength(1));

      rerender(
        <AIChatDrawer open onClose={() => {}} db={testDb} activeScope={{ type: 'cr', id: 'proj-1' }} />
      );
      expect(signals[0]?.aborted).toBe(false);
    });

    it('Stop ends the turn with no error card and no assistant row', async () => {
      vi.spyOn(nineRouterClient, 'streamChatEvents').mockImplementation((() =>
        (async function* () {
          await new Promise<void>(() => {});
          yield { type: 'text' as const, delta: 'never' };
        })()) as never);

      render(<AIChatDrawer open onClose={() => {}} db={testDb} />);
      submitMessage('CYTP1002 là gì?');
      await waitFor(() =>
        expect(screen.getByLabelText('Dừng sinh phản hồi')).toBeInTheDocument()
      );

      fireEvent.click(screen.getByLabelText('Dừng sinh phản hồi'));
      await waitFor(() =>
        expect(screen.getByLabelText('Nội dung tin nhắn trò chuyện AI')).not.toBeDisabled()
      );

      expect(screen.queryByTestId('inline-api-error-card')).toBeNull();
      const threads = await testDb.chatThreads.toArray();
      const rows = threads[0] ? await getMessagesByThreadId(threads[0].id, testDb) : [];
      expect(rows.filter((row) => row.role === 'assistant')).toHaveLength(0);
    });
  });
});
