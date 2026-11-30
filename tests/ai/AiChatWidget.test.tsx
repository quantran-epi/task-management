import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { cleanup, render, screen, fireEvent, within } from '@testing-library/react';
import {
  AiChatWidget,
  type AiChatWidgetProps,
  type AiChatToolboxProps,
} from '../../src/components/ai/AiChatWidget';
import type { ChatMessage } from '../../src/types/models';

function makeToolbox(overrides: Partial<AiChatToolboxProps> = {}): AiChatToolboxProps {
  return {
    selectedModel: 'model-x',
    availableModels: ['model-x'],
    onModelChange: vi.fn(),
    mcpEnabled: false,
    onToggleMcpEnabled: vi.fn(),
    ...overrides,
  };
}

function makeMessage(id: string, content: string): ChatMessage {
  return {
    id,
    threadId: 'thread-1',
    role: 'user',
    content,
    createdAt: '2026-11-01T00:00:00.000Z',
  };
}

function makeProps(overrides: Partial<AiChatWidgetProps> = {}): AiChatWidgetProps {
  return {
    scope: { kind: 'chat', threadId: 'thread-1', scopeKey: 'global', label: 'General Chat: Global' },
    messages: [],
    turn: {
      status: 'idle',
      streamingText: '',
      streamingStatusLabel: null,
      pendingApproval: null,
    },
    onSubmit: vi.fn(),
    onStop: vi.fn(),
    onResolveApproval: vi.fn(),
    onRetry: vi.fn(),
    error: null,
    toolbox: makeToolbox(),
    quickPrompts: [],
    onClearThread: vi.fn(),
    emptyState: { heading: 'Sẵn sàng hỗ trợ công việc', body: 'Hỏi bất kỳ điều gì.' },
    draft: '',
    onDraftChange: vi.fn(),
    ...overrides,
  };
}

describe('AiChatWidget lifecycle and host extension points (D-01..D-06, D-19, D-22)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it('renders neutral tool-limit with warning, retry, retained tools and token-sized details', () => {
    const onRetry = vi.fn();
    render(<AiChatWidget {...makeProps({ onRetry,
      messages: [makeMessage('user', 'Narrow question')],
      turn: { status: 'tool-limit', streamingText: 'PARTIAL-NOT-AN-ANSWER',
        streamingStatusLabel: null, pendingApproval: null, toolLimitRounds: 7 },
      toolEvents: [
        { id: 'one', name: 'query_notes', phase: 'call', args: '{"query":"one"}' },
        { id: 'one', name: 'query_notes', phase: 'result', result: 'Audit result' },
        { id: 'two', name: 'retrieve_knowledge', phase: 'result', result: 'More evidence' },
      ],
    })} />);
    const tag = screen.getByText('Đã dừng thu thập bằng chứng').closest('.ant-tag');
    expect(tag).toHaveClass('ant-tag-default');
    expect(tag).not.toHaveClass('ant-tag-warning', 'ant-tag-error');
    expect(tag?.querySelector('[aria-label="stop"]')).toBeInTheDocument();
    expect(tag).toHaveStyle({ fontSize: 'var(--font-size-small)' });
    expect(screen.getByRole('alert')).toHaveClass('ant-alert-warning');
    expect(screen.getByRole('alert')).toHaveTextContent('Đã dừng thu thập bằng chứng sau 7 vòng.');
    expect(screen.queryByText('PARTIAL-NOT-AN-ANSWER')).not.toBeInTheDocument();
    expect(document.querySelector('.chat-message-assistant')).toBeNull();
    expect(screen.queryByTestId('ai-staged-loading')).not.toBeInTheDocument();
    expect(screen.queryByText('Chờ phê duyệt')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Nội dung tin nhắn trò chuyện AI')).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: /2 công cụ đã gọi/ }));
    expect(screen.getAllByRole('button', { name: /\[Công cụ\]/ })).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: /\[Công cụ\] query_notes/ }));
    expect(screen.getByText('Tham số')).toHaveStyle({ fontSize: 'var(--font-size-small)' });
    expect(screen.getByText('{"query":"one"}')).toHaveStyle({ fontSize: 'var(--font-size-small)' });
    expect(screen.getByText('Audit result')).toBeInTheDocument();
  });

  it('renders the staged indicator immediately while the turn is preparing', () => {
    render(
      <AiChatWidget
        {...makeProps({
          turn: {
            status: 'preparing',
            streamingText: '',
            streamingStatusLabel: 'Chuẩn bị ngữ cảnh',
            pendingApproval: null,
          },
        })}
      />
    );

    const indicator = screen.getByTestId('ai-staged-loading');
    expect(indicator).toBeInTheDocument();
    // R3-L2: the loader is visible but silent; the widget's single live region announces it.
    expect(indicator).not.toHaveAttribute('role', 'status');
    const live = screen.getAllByRole('status');
    expect(live).toHaveLength(1);
    expect(live[0]!.textContent).toContain('Chuẩn bị ngữ cảnh');
    expect(screen.queryByText('Truy xuất công cụ')).not.toBeInTheDocument();
    expect(screen.queryByText('Đang phản hồi')).not.toBeInTheDocument();
    expect(screen.queryByText('Chờ phê duyệt')).not.toBeInTheDocument();
  });

  it('collapses tool badges and never leaks reasoning into the DOM', () => {
    const reasoning = 'REASONING-ONLY-INVISIBLE-TOKEN';
    render(
      <AiChatWidget
        {...makeProps({
          messages: [makeMessage('m1', 'Xin chào')],
          toolEvents: [
            { id: 'call-1', name: 'query_tasks', phase: 'result', result: '{"items":[]}' },
          ],
        })}
      />
    );

    const badge = screen.getByRole('button', { name: /\[Công cụ\] query_tasks/ });
    expect(badge).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('{"items":[]}')).not.toBeInTheDocument();

    fireEvent.click(badge);
    expect(badge).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('{"items":[]}')).toBeInTheDocument();

    expect(document.body.textContent).not.toContain(reasoning);
  });

  it('renders no tool activity when there are no events', () => {
    render(<AiChatWidget {...makeProps()} />);

    expect(screen.queryByRole('button', { name: /công cụ đã gọi/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /\[Công cụ\]/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Hoạt động công cụ' })).not.toBeInTheDocument();
  });

  it('keeps one tool badge without a summary and reveals only its opt-in details', () => {
    render(
      <AiChatWidget
        {...makeProps({
          toolEvents: [
            { id: 'call-1', name: 'query_tasks', phase: 'call', args: '{"projectId":"p-1"}' },
            { id: 'call-1', name: 'query_tasks', phase: 'result', result: '{"items":[]}' },
          ],
        })}
      />
    );

    expect(screen.queryByRole('button', { name: /công cụ đã gọi/ })).not.toBeInTheDocument();
    const badges = screen.getAllByRole('button', { name: /\[Công cụ\] query_tasks/ });
    expect(badges).toHaveLength(1);
    expect(badges[0]).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('{"projectId":"p-1"}')).not.toBeInTheDocument();
    expect(screen.queryByText('{"items":[]}')).not.toBeInTheDocument();

    fireEvent.click(badges[0]!);
    expect(screen.getByText('{"projectId":"p-1"}')).toBeInTheDocument();
    expect(screen.getByText('{"items":[]}')).toBeInTheDocument();
    fireEvent.click(badges[0]!);
    expect(badges[0]).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('{"items":[]}')).not.toBeInTheDocument();
  });

  it('bounds six merged tools and toggles between the newest badge and the full list', () => {
    render(
      <AiChatWidget
        {...makeProps({
          messages: [makeMessage('m1', 'Hội thoại vẫn hiển thị')],
          toolEvents: Array.from({ length: 6 }, (_, index) => [
            { id: `call-${index}`, name: `query_${index}`, phase: 'call' as const, args: '{"limit":1}' },
            { id: `call-${index}`, name: `query_${index}`, phase: 'result' as const, result: `Kết quả ${index}` },
          ]).flat(),
        })}
      />
    );

    const summary = screen.getByRole('button', { name: /6 công cụ đã gọi.*Xem chi tiết/ });
    expect(summary).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getAllByRole('button', { name: /\[Công cụ\]/ })).toHaveLength(1);
    expect(screen.getByRole('button', { name: /\[Công cụ\] query_5/ })).toBeInTheDocument();
    expect(screen.getByText('Hội thoại vẫn hiển thị')).toBeInTheDocument();
    expect(screen.getByLabelText('Nội dung tin nhắn trò chuyện AI')).toBeInTheDocument();

    fireEvent.click(summary);
    expect(summary).toHaveAttribute('aria-expanded', 'true');
    expect(summary).toHaveTextContent('Thu gọn');
    const group = screen.getByRole('group', { name: 'Hoạt động công cụ' });
    expect(group.id).toBe(summary.getAttribute('aria-controls'));
    expect(group).toHaveStyle({ maxHeight: '160px', overflowY: 'auto', overscrollBehavior: 'contain' });
    expect(within(group).getAllByRole('button', { name: /\[Công cụ\]/ })).toHaveLength(6);
    for (const badge of within(group).getAllByRole('button')) {
      expect(badge).toHaveAttribute('aria-expanded', 'false');
    }
    expect(screen.queryByText('{"limit":1}')).not.toBeInTheDocument();
    expect(screen.queryByText('Kết quả 5')).not.toBeInTheDocument();

    fireEvent.click(within(group).getByRole('button', { name: /\[Công cụ\] query_0/ }));
    expect(screen.getByText('Kết quả 0')).toBeInTheDocument();
    expect(screen.queryByText('Kết quả 5')).not.toBeInTheDocument();
    fireEvent.click(summary);
    expect(summary).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getAllByRole('button', { name: /\[Công cụ\]/ })).toHaveLength(1);
    expect(screen.getByRole('button', { name: /\[Công cụ\] query_5/ })).toBeInTheDocument();
    expect(screen.queryByText('Kết quả 0')).not.toBeInTheDocument();
  });

  it('uses a native summary button with a scope-specific controlled group', () => {
    const toolEvents = [
      { id: 'one', name: 'query_one', phase: 'call' as const },
      { id: 'two', name: 'query_two', phase: 'call' as const },
    ];
    render(
      <>
        <AiChatWidget {...makeProps({ toolEvents })} />
        <AiChatWidget
          {...makeProps({
            scope: { kind: 'chat', threadId: 'thread-2', scopeKey: 'chat:p:cr:INTAKE', label: 'Chat' },
            toolEvents,
          })}
        />
      </>
    );

    const [first, second] = screen.getAllByRole('button', { name: /2 công cụ đã gọi/ });
    expect(first).toBeInstanceOf(HTMLButtonElement);
    expect(first).toHaveAttribute('type', 'button');
    expect(first).toHaveAttribute('aria-controls', 'tool-activity-global');
    expect(second).toHaveAttribute('aria-controls', 'tool-activity-chat-p-cr-INTAKE');
    expect(first!.parentElement?.closest('button')).toBeNull();
    expect(document.getElementById(first!.getAttribute('aria-controls')!)).toHaveAttribute('role', 'group');
    // jsdom verifies click wiring, not native Enter/Space activation; check those in a real browser.
    fireEvent.click(first!);
    expect(first).toHaveAttribute('aria-expanded', 'true');
    expect(second).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(first!);
    expect(first).toHaveAttribute('aria-expanded', 'false');
  });

  it('renders no analysis or auto-approve toggle in the toolbox', () => {
    render(<AiChatWidget {...makeProps()} />);
    expect(screen.queryByRole('button', { name: /Phân tích/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /Tự duyệt/i })).toBeNull();
    expect(screen.queryByTestId('analysis-mode-header-tag')).toBeNull();
  });

  it('renders exactly one approval control set and wires approve/reject', () => {
    const onResolveApproval = vi.fn();
    render(
      <AiChatWidget
        {...makeProps({
          onResolveApproval,
          draft: 'Giữ bản nháp',
          quickPrompts: [{ id: 'next', label: 'Gửi tiếp', prompt: 'Gửi tiếp' }],
          turn: {
            status: 'awaiting-approval',
            streamingText: '',
            streamingStatusLabel: 'Chờ phê duyệt',
            pendingApproval: { toolName: 'update_task', summary: 'Cập nhật tác vụ "A"' },
          },
        })}
      />
    );

    // The composer stays enabled while parked: the placeholder documents a typed yes/no answer
    // and the host intercepts it, so disabling the input made that path unreachable.
    const input = screen.getByLabelText('Nội dung tin nhắn trò chuyện AI');
    expect(input).not.toBeDisabled();
    expect(screen.getByRole('button', { name: 'Gửi tin nhắn' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Gửi tiếp' })).not.toBeInTheDocument();
    expect(screen.queryByTestId('ai-staged-loading')).not.toBeInTheDocument();
    expect(screen.getByText('Yêu cầu xác nhận thay đổi dữ liệu')).toBeInTheDocument();
    const approve = screen.getAllByRole('button', { name: 'Chấp thuận' });
    expect(approve).toHaveLength(1);

    fireEvent.click(approve[0]!);
    // Signature is (approved, agentId?) by design: the same widget serves team approvals.
    expect(onResolveApproval).toHaveBeenCalledWith(true, undefined);

    fireEvent.click(screen.getByRole('button', { name: 'Từ chối' }));
    expect(onResolveApproval).toHaveBeenCalledWith(false, undefined);
  });

  it('shows the queue chip only while turns are waiting', () => {
    const { rerender } = render(
      <AiChatWidget
        {...makeProps({
          turn: {
            status: 'streaming',
            streamingText: 'đang chạy',
            streamingStatusLabel: 'Đang phản hồi',
            pendingApproval: null,
            queuedCount: 2,
          },
        })}
      />
    );
    expect(screen.getByText('Đang xếp hàng · 2 lượt')).toBeInTheDocument();

    rerender(
      <AiChatWidget
        {...makeProps({
          turn: {
            status: 'streaming',
            streamingText: 'đang chạy',
            streamingStatusLabel: 'Đang phản hồi',
            pendingApproval: null,
            queuedCount: 0,
          },
        })}
      />
    );
    expect(screen.queryByText(/Đang xếp hàng/)).toBeNull();
  });

  it('keeps the queue chip and explains the parked send while an approval is open', () => {
    render(
      <AiChatWidget
        {...makeProps({
          turn: {
            status: 'awaiting-approval',
            streamingText: '',
            streamingStatusLabel: 'Chờ xác nhận hành động...',
            pendingApproval: { toolName: 'update_task', summary: 'Cập nhật tác vụ "A"' },
            queuedCount: 1,
          },
        })}
      />
    );

    expect(screen.getByText('+1')).toBeInTheDocument();
    const live = screen.getByTestId('ai-turn-status-live');
    expect(live.getAttribute('aria-live')).toBe('polite');
    expect(live.textContent).toContain('Đang chờ phê duyệt');
    expect(live.textContent).toContain('1 lượt đang xếp hàng');
    // Exactly one live region carries the state (R2-L2).
    expect(screen.getAllByRole('status')).toHaveLength(1);
    expect(screen.getByTestId('ai-mutation-approval')).toBeInTheDocument();
  });

  it('exposes exactly one live region while streaming with a queue (R3-L2)', () => {
    render(
      <AiChatWidget
        {...makeProps({
          turn: {
            status: 'streaming',
            streamingText: 'đang chạy',
            streamingStatusLabel: 'Đang phản hồi',
            pendingApproval: null,
            queuedCount: 2,
          },
        })}
      />
    );

    expect(screen.getByTestId('ai-staged-loading')).toBeInTheDocument();
    const statuses = screen.getAllByRole('status');
    expect(statuses).toHaveLength(1);
    expect(statuses[0]!.getAttribute('data-testid')).toBe('ai-turn-status-live');
    expect(statuses[0]!.textContent).toContain('2 lượt đang xếp hàng');
    // The queue chip carries the same text visually, with an accessible name (R3-L1).
    expect(screen.getByTitle('2 lượt đang xếp hàng')).toBeInTheDocument();
  });

  it('renders the sanitized inline error with retry and only the supplied messages', () => {
    const onRetry = vi.fn();
    render(
      <AiChatWidget
        {...makeProps({
          onRetry,
          messages: [makeMessage('m1', 'Chỉ tin nhắn này')],
          error: { code: 'request_failed', message: 'Không thể xử lý yêu cầu: lỗi kết nối.' },
        })}
      />
    );

    expect(screen.getByText('Chỉ tin nhắn này')).toBeInTheDocument();
    expect(screen.getByText(/Không thể xử lý yêu cầu/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('shows the host scope label and only renders quick prompts on an empty transcript', () => {
    const onSubmit = vi.fn();
    const quickPrompts = [{ id: 'qp1', label: 'Tóm tắt tiến độ', prompt: 'Tóm tắt tiến độ' }];

    const { unmount } = render(
      <AiChatWidget {...makeProps({ onSubmit, quickPrompts })} />
    );
    expect(screen.getByText('General Chat: Global')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Tóm tắt tiến độ' }));
    expect(onSubmit).toHaveBeenCalledWith('Tóm tắt tiến độ');

    unmount();
    render(
      <AiChatWidget
        {...makeProps({ quickPrompts, messages: [makeMessage('m1', 'Xin chào')] })}
      />
    );
    expect(screen.queryByRole('button', { name: 'Tóm tắt tiến độ' })).not.toBeInTheDocument();
  });

  it('D-03: collapses the toolbox when the host gives it a narrow width', async () => {
    // jsdom has no layout, so drive the observer directly with a 320px content box.
    const observers: Array<(entries: Array<{ contentRect: { width: number } }>) => void> = [];
    const Original = global.ResizeObserver;
    global.ResizeObserver = class {
      constructor(cb: (entries: Array<{ contentRect: { width: number } }>) => void) {
        observers.push(cb);
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;

    try {
      render(<AiChatWidget {...makeProps()} />);
      expect(screen.getByTestId('ai-chat-widget')).toHaveAttribute('data-compact', 'false');

      fireEvent(window, new Event('resize'));
      observers.forEach((cb) => cb([{ contentRect: { width: 320 } }]));

      // The narrowed host now renders the collapsed control presentation.
      await vi.waitFor(() => {
        expect(screen.getByTestId('ai-chat-widget')).toHaveAttribute('data-compact', 'true');
      });
      expect(screen.getByTestId('tab-compact-more-btn')).toBeInTheDocument();
    } finally {
      global.ResizeObserver = Original;
    }
  });

  it('D-03: an explicit compact prop wins over the measured width', () => {
    render(<AiChatWidget {...makeProps({ compact: true })} />);
    expect(screen.getByTestId('ai-chat-widget')).toHaveAttribute('data-compact', 'true');
    expect(screen.getByTestId('tab-compact-more-btn')).toBeInTheDocument();
  });

  it('forwards compact to the toolbox and routes clear-context to onClearThread', () => {
    const onClearThread = vi.fn();
    render(
      <AiChatWidget
        {...makeProps({
          onClearThread,
          compact: true,
          messages: [makeMessage('m1', 'Xin chào')],
        })}
      />
    );

    // compact toolbox collapses the auxiliary controls behind a dropdown/more button
    expect(screen.getByTestId('tab-compact-more-btn')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('tab-compact-more-btn'));
    fireEvent.click(screen.getByText('Đặt lại hội thoại (/clear)'));
    expect(onClearThread).toHaveBeenCalledTimes(1);
  });

  it('keeps two widgets with different scopes fully independent', () => {
    const onSubmitA = vi.fn();
    const onSubmitB = vi.fn();

    render(
      <>
        <AiChatWidget
          {...makeProps({
            onSubmit: onSubmitA,
            scope: { kind: 'chat', threadId: 't-a', scopeKey: 'scope-a', label: 'Scope A' },
            messages: [makeMessage('a1', 'Tin nhắn A')],
          })}
        />
        <AiChatWidget
          {...makeProps({
            onSubmit: onSubmitB,
            scope: { kind: 'chat', threadId: 't-b', scopeKey: 'scope-b', label: 'Scope B' },
            messages: [makeMessage('b1', 'Tin nhắn B')],
          })}
        />
      </>
    );

    expect(screen.getByText('Scope A')).toBeInTheDocument();
    expect(screen.getByText('Scope B')).toBeInTheDocument();
    expect(screen.getByText('Tin nhắn A')).toBeInTheDocument();
    expect(screen.getByText('Tin nhắn B')).toBeInTheDocument();
    expect(screen.getAllByTestId('ai-chat-widget')).toHaveLength(2);
    expect(onSubmitA).not.toHaveBeenCalled();
    expect(onSubmitB).not.toHaveBeenCalled();
  });

  it('bounds expanded artifact detail without mutating the tool result', () => {
    const longArtifact = `# SOLUTION\n${'x'.repeat(5000)}`;
    render(<AiChatWidget {...makeProps({ toolEvents: [
      { id: 'get-1', name: 'get_artifact', phase: 'result', result: JSON.stringify({ markdown: longArtifact }) },
    ] })} />);
    fireEvent.click(screen.getByRole('button', { name: /\[Công cụ\] get_artifact/ }));
    const detail = document.getElementById(
      screen.getByRole('button', { name: /\[Công cụ\] get_artifact/ }).getAttribute('aria-controls')!,
    )!;
    expect(detail.textContent!.length).toBeLessThanOrEqual(2100);
    expect(detail.textContent).toContain('…');
  });
});
