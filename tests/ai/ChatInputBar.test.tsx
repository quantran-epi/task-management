import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useState, useRef } from 'react';
import { act, render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { ChatInputBar } from '../../src/components/ai/ChatInputBar';
import { TaskPlannerDatabase } from '../../src/db';
import { extractMentionedEntityIds } from '../../src/services/ai/contextGrounding';
import { renderUserMessageWithMentions } from '../../src/components/ai/ChatMessageBubble';
import * as timerPopoutUtils from '../../src/utils/timerPopout';

const mockInvoke = vi.fn();
vi.mock('@tauri-apps/api/core', () => ({
  invoke: (...args: any[]) => mockInvoke(...args),
}));

describe('ChatInputBar - Mentions & Command Palette', () => {
  let db: TaskPlannerDatabase;

  beforeEach(async () => {
    vi.clearAllMocks();
    db = new TaskPlannerDatabase(`test-chat-input-${Date.now()}-${Math.random()}`);

    await db.changeRequests.bulkAdd([
      {
        id: 'proj-1',
        code: 'CR-101',
        name: 'Task Management App',
        status: 'In Progress',
        type: 'ENHANCEMENT',
        targets: [],
        jiraEpicKey: 'PROJ-101',
        createdAt: '2026-10-01',
        updatedAt: '2026-10-01',
      },
      {
        id: 'proj-2',
        code: 'CR-102',
        name: 'Infrastructure & DevOps',
        status: 'Pending',
        type: 'ENHANCEMENT',
        targets: [],
        createdAt: '2026-10-01',
        updatedAt: '2026-10-01',
      },
    ]);

    await db.tasks.bulkAdd([
      {
        id: 'task-1',
        name: 'Fix authentication token expiry',
        status: 'Open',
        priority: 'High',
        jiraKey: 'AUTH-12',
        crId: 'proj-1',
        progress: 0,
        estimateMinutes: 60,
        createdAt: '2026-10-01',
        updatedAt: '2026-10-01',
      },
      {
        id: 'task-2',
        name: 'Design command palette UI',
        status: 'In Progress',
        priority: 'Medium',
        crId: 'proj-1',
        progress: 25,
        estimateMinutes: 90,
        createdAt: '2026-10-01',
        updatedAt: '2026-10-01',
      },
    ]);
  });

  it('does not scan task, CR, or document corpora before mention search starts', async () => {
    const taskRead = vi.spyOn(db.tasks, 'toArray');
    const crRead = vi.spyOn(db.changeRequests, 'toArray');
    const noteRead = vi.spyOn(db.notes, 'toArray');

    render(<ChatInputBar onSubmit={vi.fn()} db={db} />);
    await new Promise((resolve) => setTimeout(resolve, 30));

    expect(taskRead).not.toHaveBeenCalled();
    expect(crRead).not.toHaveBeenCalled();
    expect(noteRead).not.toHaveBeenCalled();
  });

  it('renders mentions textarea and submit button', () => {
    render(<ChatInputBar onSubmit={vi.fn()} db={db} />);

    const textarea = screen.getByLabelText('Nội dung tin nhắn trò chuyện AI');
    expect(textarea).toBeInTheDocument();
    expect(screen.getByLabelText('Gửi tin nhắn')).toBeInTheDocument();
  });

  it('triggers onClear callback when typing /clear and clicking send', () => {
    const handleClear = vi.fn();
    const handleSubmit = vi.fn();

    render(<ChatInputBar onSubmit={handleSubmit} onClear={handleClear} db={db} />);

    const textarea = screen.getByLabelText('Nội dung tin nhắn trò chuyện AI');
    fireEvent.change(textarea, { target: { value: '/clear' } });
    fireEvent.click(screen.getByLabelText('Gửi tin nhắn'));

    expect(handleClear).toHaveBeenCalledTimes(1);
    expect(handleSubmit).not.toHaveBeenCalled();
    // A clear command wipes the composer, unlike a refused send.
    expect(textarea).toHaveValue('');
  });

  it('keeps the draft when the host refuses a send, and clears it on admission', async () => {
    const refuse = vi.fn().mockReturnValue(false);
    const { rerender } = render(<ChatInputBar onSubmit={refuse} db={db} />);
    const composer = screen.getByLabelText('Nội dung tin nhắn trò chuyện AI') as HTMLTextAreaElement;

    fireEvent.change(composer, { target: { value: 'Tin nhắn bị từ chối' } });
    fireEvent.click(screen.getByLabelText('Gửi tin nhắn'));
    expect(refuse).toHaveBeenCalledWith('Tin nhắn bị từ chối');
    expect(composer.value).toBe('Tin nhắn bị từ chối');

    // A promise that resolves `false` is a refusal too.
    const asyncRefuse = vi.fn().mockResolvedValue(false);
    rerender(<ChatInputBar onSubmit={asyncRefuse} db={db} />);
    fireEvent.change(composer, { target: { value: 'Tin nhắn async bị từ chối' } });
    fireEvent.click(screen.getByLabelText('Gửi tin nhắn'));
    await act(async () => {});
    expect(composer.value).toBe('Tin nhắn async bị từ chối');

    // Admission (`true` / `void`) clears — the pre-fix behaviour must survive.
    const accept = vi.fn().mockReturnValue(true);
    rerender(<ChatInputBar onSubmit={accept} db={db} />);
    fireEvent.change(composer, { target: { value: 'Tin nhắn được nhận' } });
    fireEvent.click(screen.getByLabelText('Gửi tin nhắn'));
    expect(composer.value).toBe('');
  });

  it('does not wipe text typed while an async submit is being admitted', async () => {
    let admit: (ok: boolean) => void = () => {};
    const slow = vi.fn(() => new Promise<boolean>((resolve) => { admit = resolve; }));
    render(<ChatInputBar onSubmit={slow} db={db} />);
    const composer = screen.getByLabelText('Nội dung tin nhắn trò chuyện AI') as HTMLTextAreaElement;

    fireEvent.change(composer, { target: { value: 'Tin nhắn cũ' } });
    fireEvent.click(screen.getByLabelText('Gửi tin nhắn'));
    // The user is already typing the next message before the host answers.
    fireEvent.change(composer, { target: { value: 'Tin nhắn mới' } });
    await act(async () => { admit(true); });

    expect(composer.value).toBe('Tin nhắn mới');
  });

  it('submits regular messages on Cmd+Enter', () => {
    const handleSubmit = vi.fn();

    render(<ChatInputBar onSubmit={handleSubmit} db={db} />);

    const textarea = screen.getByLabelText('Nội dung tin nhắn trò chuyện AI');
    fireEvent.change(textarea, { target: { value: 'Phân tích tiến độ @[Fix auth](task:task-1)' } });
    fireEvent.keyDown(textarea, { key: 'Enter', metaKey: true });

    expect(handleSubmit).toHaveBeenCalledWith('Phân tích tiến độ @[Fix auth](task:task-1)');
  });

  it('does not submit while an IME composition is active', () => {
    const handleSubmit = vi.fn();

    render(<ChatInputBar onSubmit={handleSubmit} db={db} />);

    const textarea = screen.getByLabelText('Nội dung tin nhắn trò chuyện AI');
    fireEvent.change(textarea, { target: { value: 'nhập tiếng Việt' } });
    fireEvent.keyDown(textarea, { key: 'Enter', metaKey: true, isComposing: true });

    expect(handleSubmit).not.toHaveBeenCalled();
    expect(textarea).toHaveValue('nhập tiếng Việt');
  });

  it('keeps IME preedit intact when controlled draft updates are coalesced', () => {
    vi.useFakeTimers();
    try {
      const onDraftChange = vi.fn();
      function ControlledHarness() {
        const [rendered, setRendered] = useState('');
        const latest = useRef('');
        const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
        const handleChange = (next: string) => {
          onDraftChange(next);
          latest.current = next;
          if (timer.current) clearTimeout(timer.current);
          // Mirror useTabRuntimes: registry patch lands in React after ~50ms.
          timer.current = setTimeout(() => setRendered(latest.current), 50);
        };
        return (
          <ChatInputBar
            onSubmit={vi.fn()}
            db={db}
            value={rendered}
            onValueChange={handleChange}
          />
        );
      }

      render(<ControlledHarness />);
      const textarea = screen.getByLabelText('Nội dung tin nhắn trò chuyện AI') as HTMLTextAreaElement;

      fireEvent.compositionStart(textarea, { data: 'c' });
      fireEvent.change(textarea, { target: { value: 'c' } });
      act(() => { vi.advanceTimersByTime(50); });
      fireEvent.change(textarea, { target: { value: 'co' } });
      act(() => { vi.advanceTimersByTime(50); });
      fireEvent.change(textarea, { target: { value: 'có' } });
      act(() => { vi.advanceTimersByTime(50); });
      fireEvent.compositionEnd(textarea, { data: 'có', target: { value: 'có' } });
      act(() => { vi.advanceTimersByTime(50); });

      expect(textarea.value).toBe('có');
      // Intermediate preedit states must never reach the parent; only the committed value.
      expect(onDraftChange).toHaveBeenCalledTimes(1);
      expect(onDraftChange).toHaveBeenCalledWith('có');
    } finally {
      vi.useRealTimers();
    }
  });

  it('submits document mentions with @doc: syntax', () => {
    const handleSubmit = vi.fn();

    render(<ChatInputBar onSubmit={handleSubmit} db={db} />);

    const textarea = screen.getByLabelText('Nội dung tin nhắn trò chuyện AI');
    fireEvent.change(textarea, { target: { value: 'Tóm tắt @[Core Banking](doc:doc-1)' } });
    fireEvent.keyDown(textarea, { key: 'Enter', metaKey: true });

    expect(handleSubmit).toHaveBeenCalledWith('Tóm tắt @[Core Banking](doc:doc-1)');
  });

  it('renders default placeholder without @file reference', () => {
    render(<ChatInputBar onSubmit={vi.fn()} db={db} />);

    const textarea = screen.getByPlaceholderText('Hỏi AI... (@, #, /)');
    expect(textarea).toBeInTheDocument();
    expect(textarea).not.toHaveAttribute('placeholder', expect.stringContaining('@file'));
  });

  it('does not display file hint option or trigger file autocomplete when typing @', async () => {
    render(<ChatInputBar onSubmit={vi.fn()} db={db} />);

    const textarea = screen.getByLabelText('Nội dung tin nhắn trò chuyện AI') as HTMLTextAreaElement;
    textarea.focus();
    fireEvent.change(textarea, { target: { value: '@', selectionStart: 1, selectionEnd: 1 } });
    fireEvent.keyUp(textarea, { key: '@', keyCode: 50 });

    // Should not contain any file autocomplete hint
    expect(screen.queryByText(/Tham chiếu tập tin máy tính/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/@file/i)).not.toBeInTheDocument();

    // Documents hint and tasks should be available
    await waitFor(() => {
      expect(document.querySelector('.ant-mentions-dropdown')).toBeInTheDocument();
      expect(screen.getByText(/Tham chiếu tài liệu tri thức... \(@doc:\)/i)).toBeInTheDocument();
      expect(screen.getByText('Fix authentication token expiry')).toBeInTheDocument();
    });
  });

  it('does not trigger file path completion or show file sandbox warning when typing @file', async () => {
    render(<ChatInputBar onSubmit={vi.fn()} db={db} />);

    const textarea = screen.getByLabelText('Nội dung tin nhắn trò chuyện AI');
    fireEvent.change(textarea, { target: { value: '@file' } });

    // In web mode previously this rendered a warning about desktop Tauri
    expect(screen.queryByText(/Autocomplete tập tin máy tính/i)).not.toBeInTheDocument();
    expect(mockInvoke).not.toHaveBeenCalledWith('complete_local_path', expect.anything());
  });

  // 8f16826d removed local file attach from the composer: there is no paperclip, and the
  // `/file` command is gone, so the attach entry point is the remote SSH browser only. These
  // two cases used to drive the deleted local picker; they now pin its absence, which is the
  // contract that keeps a Tauri path from being reintroduced unnoticed.
  it('offers no local file picker in a Tauri app', async () => {
    vi.spyOn(timerPopoutUtils, 'isTauriApp').mockReturnValue(true);
    mockInvoke.mockResolvedValue('/Users/admin/docs/report.pdf');

    const handleAttach = vi.fn();
    render(<ChatInputBar onSubmit={vi.fn()} onAttachFile={handleAttach} db={db} />);

    expect(screen.queryByLabelText('Tham chiếu tập tin')).toBeNull();
    // The remaining attach entry point is the SSH browser, not a local file dialog.
    expect(screen.getByLabelText('Duyệt tệp SSH từ xa')).toBeInTheDocument();
    expect(mockInvoke).not.toHaveBeenCalledWith('select_local_file');
  });

  it('submits /file as ordinary text instead of opening a picker', async () => {
    vi.spyOn(timerPopoutUtils, 'isTauriApp').mockReturnValue(true);
    mockInvoke.mockResolvedValue('/Users/admin/notes.txt');

    const handleAttach = vi.fn();
    const handleSubmit = vi.fn();
    render(
      <ChatInputBar onSubmit={handleSubmit} onAttachFile={handleAttach} db={db} />
    );

    const textarea = screen.getByLabelText('Nội dung tin nhắn trò chuyện AI');
    fireEvent.change(textarea, { target: { value: '/file' } });
    fireEvent.click(screen.getByLabelText('Gửi tin nhắn'));

    await waitFor(() => expect(handleSubmit).toHaveBeenCalledWith('/file'));
    expect(mockInvoke).not.toHaveBeenCalledWith('select_local_file');
    expect(handleAttach).not.toHaveBeenCalled();
  });

  it('opens fullscreen modal on expand button click, syncs draft, and allows send directly', async () => {
    const handleSubmit = vi.fn();
    render(<ChatInputBar onSubmit={handleSubmit} db={db} />);

    const textarea = screen.getByLabelText('Nội dung tin nhắn trò chuyện AI');
    fireEvent.change(textarea, { target: { value: 'Prompt dài cần chỉnh sửa kỹ' } });

    const expandBtn = screen.getByLabelText('Mở rộng soạn thảo');
    expect(expandBtn).toBeInTheDocument();
    fireEvent.click(expandBtn);

    // Modal should be opened with a tall scratchpad in a real dialog.
    const dialog = screen.getByRole('dialog');
    expect(dialog).toBeInTheDocument();
    expect(within(dialog).getByText('Soạn thảo tin nhắn AI toàn màn hình')).toBeInTheDocument();
    const modalTextarea = within(dialog).getByLabelText('Soạn thảo tin nhắn mở rộng');
    expect(modalTextarea).toHaveValue('Prompt dài cần chỉnh sửa kỹ');
    expect(Number(modalTextarea.getAttribute('rows'))).toBeGreaterThanOrEqual(15);

    // Edit in modal
    fireEvent.change(modalTextarea, { target: { value: 'Prompt dài đã được bổ sung thêm chi tiết' } });

    // Send from modal directly
    const sendBtn = within(screen.getByRole('dialog')).getByRole('button', { name: /Gửi ngay/i });
    fireEvent.click(sendBtn);

    expect(handleSubmit).toHaveBeenCalledWith('Prompt dài đã được bổ sung thêm chi tiết');
  });

  it('applies text back to input when clicking Xong in fullscreen modal', async () => {
    render(<ChatInputBar onSubmit={vi.fn()} db={db} />);

    const expandBtn = screen.getByLabelText('Mở rộng soạn thảo');
    fireEvent.click(expandBtn);

    const modalTextarea = within(screen.getByRole('dialog')).getByLabelText('Soạn thảo tin nhắn mở rộng');
    fireEvent.change(modalTextarea, { target: { value: 'Soạn thảo xong đóng lại' } });

    const applyBtn = within(screen.getByRole('dialog')).getByRole('button', { name: /Xong \(Lưu vào ô chat\)/i });
    fireEvent.click(applyBtn);

    const textarea = screen.getByLabelText('Nội dung tin nhắn trò chuyện AI');
    expect(textarea).toHaveValue('Soạn thảo xong đóng lại');
  });
});

describe('extractMentionedEntityIds', () => {
  it('extracts task and CR IDs from markdown links and shorthand', () => {
    const text = 'Kiểm tra @[Fix auth](task:task-123) và #[DevOps Infra](cr:proj-999) cùng @task:task-456';
    const result = extractMentionedEntityIds(text);

    expect(result.taskIds).toEqual(['task-123', 'task-456']);
    expect(result.crIds).toEqual(['proj-999']);
  });

  it('extracts document IDs from @doc:uuid (Title) and @[Title](doc:uuid)', () => {
    const text = 'Tra cứu @doc:doc-123 (Architecture Doc) và @[Runbook](doc:doc-456)';
    const result = extractMentionedEntityIds(text);

    expect(result.docIds).toEqual(['doc-123', 'doc-456']);
  });

  it('returns empty arrays when no mentions exist', () => {
    const text = 'Tin nhắn bình thường không chứa tag';
    const result = extractMentionedEntityIds(text);

    expect(result.taskIds).toEqual([]);
    expect(result.crIds).toEqual([]);
  });

  it('deduplicates duplicate IDs', () => {
    const text = '@[Task 1](task:t-1) xem lại @[Task 1](task:t-1) và @task:t-1';
    const result = extractMentionedEntityIds(text);

    expect(result.taskIds).toEqual(['t-1']);
  });
});

describe('renderUserMessageWithMentions', () => {
  it('returns plain string when no mentions present', () => {
    const rendered = renderUserMessageWithMentions('Xin chào');
    expect(rendered).toBe('Xin chào');
  });

  it('renders pills for task, CR, and document mentions', () => {
    const { container } = render(
      <div>{renderUserMessageWithMentions('Xem @[Fix auth](task:t-1), #[Dự án](cr:p-1) và @[Sổ tay kiến trúc](doc:d-1)')}</div>
    );

    expect(container.textContent).toContain('Fix auth');
    expect(container.textContent).toContain('#Dự án');
    expect(container.textContent).toContain('Sổ tay kiến trúc');
  });
});
