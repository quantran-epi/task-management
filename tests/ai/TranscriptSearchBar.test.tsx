import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React from 'react';
import { cleanup, render, screen, fireEvent } from '@testing-library/react';
import { AiChatWidget, type AiChatWidgetProps, type AiChatToolboxProps } from '../../src/components/ai/AiChatWidget';
import type { ChatMessage } from '../../src/types/models';
import * as chatRepo from '../../src/db/repositories/chatRepo';
import { TranscriptSearchBar, searchCountLabel } from '../../src/components/ai/TranscriptSearchBar';

/**
 * Q1a (DESIGN-PHASE3 §3.2): find-in-transcript is a HIGHLIGHT over rows already in props, never a
 * filter and never a second DB read. Both of those are load-bearing: filtering would break the
 * list's scroll pinning and its IntersectionObserver read cursor, and re-reading the thread would
 * double open cost on a long transcript.
 */

const message = (id: string, content: string, role: ChatMessage['role'] = 'user'): ChatMessage => ({
  id,
  threadId: 'thread-1',
  role,
  content,
  createdAt: '2026-12-01T09:00:00.000Z',
});

const MESSAGES = [
  message('m1', 'Lập kế hoạch cho hoá đơn tháng 12'),
  message('m2', 'Đã xong báo cáo tuần', 'assistant'),
  message('m3', 'Hoá đơn nào còn thiếu?'),
  message('m4', 'Không liên quan', 'assistant'),
];

const toolbox: AiChatToolboxProps = {
  selectedModel: 'model-x',
  availableModels: ['model-x'],
  mcpEnabled: false,
  onToggleMcpEnabled: vi.fn(),
};

const props = (over: Partial<AiChatWidgetProps> = {}): AiChatWidgetProps => ({
  scope: { kind: 'chat', threadId: 'thread-1', scopeKey: 'global', label: 'Chat' },
  messages: MESSAGES,
  turn: { status: 'idle', streamingText: '', streamingStatusLabel: null, pendingApproval: null },
  onSubmit: vi.fn(),
  onStop: vi.fn(),
  onResolveApproval: vi.fn(),
  onRetry: vi.fn(),
  error: null,
  toolbox,
  quickPrompts: [],
  onClearThread: vi.fn(),
  emptyState: { heading: 'H', body: 'B' },
  draft: '',
  onDraftChange: vi.fn(),
  ...over,
});

const searchBox = () => screen.getByLabelText('Tìm trong hội thoại') as HTMLInputElement;
const count = () => screen.getByTestId('transcript-search-count').textContent ?? '';

describe('TranscriptSearchBar — find in the transcript already on screen', () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => cleanup());

  it('counts matches through Vietnamese normalization, without filtering the list', () => {
    render(<AiChatWidget {...props()} />);
    // "hoa don" (no diacritics) must find "hoá đơn".
    fireEvent.change(searchBox(), { target: { value: 'hoa don' } });
    expect(count()).toBe('2 kết quả');

    // Every row is still rendered: the match is a tint, not a filter.
    expect(screen.getAllByTestId('transcript-search-bar')).toHaveLength(1);
    for (const msg of MESSAGES) {
      expect(document.querySelector(`[data-chat-message-id="${msg.id}"]`), msg.id).not.toBeNull();
    }
    const matches = [...document.querySelectorAll('[data-search-match="true"]')].map((el) =>
      el.getAttribute('data-chat-message-id')
    );
    expect(matches).toEqual(['m1', 'm3']);
  });

  it('↑/↓ move the active match and wrap; the count shows the position', () => {
    const scrolled: Element[] = [];
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function scroll(this: Element) { scrolled.push(this); };
    try {
      render(<AiChatWidget {...props()} />);
      fireEvent.change(searchBox(), { target: { value: 'hoa don' } });
      expect(count()).toBe('2 kết quả');

      fireEvent.click(screen.getByRole('button', { name: 'Kết quả sau' }));
      expect(count()).toBe('1/2 kết quả');
      expect(scrolled.at(-1)?.getAttribute('data-chat-message-id')).toBe('m1');

      fireEvent.click(screen.getByRole('button', { name: 'Kết quả sau' }));
      expect(count()).toBe('2/2 kết quả');
      expect(scrolled.at(-1)?.getAttribute('data-chat-message-id')).toBe('m3');

      // Wraps forward.
      fireEvent.click(screen.getByRole('button', { name: 'Kết quả sau' }));
      expect(count()).toBe('1/2 kết quả');
      // Backwards from the first wraps to the last.
      fireEvent.click(screen.getByRole('button', { name: 'Kết quả trước' }));
      expect(count()).toBe('2/2 kết quả');
      expect(scrolled.at(-1)?.getAttribute('data-chat-message-id')).toBe('m3');
    } finally {
      Element.prototype.scrollIntoView = original;
    }
  });

  it('Enter and Shift+Enter step without touching the composer send path', () => {
    const onSubmit = vi.fn();
    render(<AiChatWidget {...props({ onSubmit })} />);
    fireEvent.change(searchBox(), { target: { value: 'báo cáo' } });
    fireEvent.keyDown(searchBox(), { key: 'Enter' });
    expect(count()).toBe('1/1 kết quả');
    expect(onSubmit, 'Enter trong ô tìm không được gửi tin').toHaveBeenCalledTimes(0);
  });

  it('says so in Vietnamese when nothing matches', () => {
    render(<AiChatWidget {...props()} />);
    fireEvent.change(searchBox(), { target: { value: 'không có gì khớp' } });
    expect(count()).toBe('Không tìm thấy');
    expect((screen.getByRole('button', { name: 'Kết quả sau' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('clearing restores the normal view', () => {
    render(<AiChatWidget {...props()} />);
    fireEvent.change(searchBox(), { target: { value: 'hoa don' } });
    fireEvent.click(screen.getByRole('button', { name: 'Xoá tìm kiếm' }));

    expect(searchBox().value).toBe('');
    expect(count()).toBe('');
    expect(document.querySelectorAll('[data-search-match]')).toHaveLength(0);
    // And the rows were never removed in the first place.
    expect(document.querySelectorAll('[data-chat-message-id]')).toHaveLength(MESSAGES.length);
  });

  it('never re-reads the thread — the search reads only the messages prop', async () => {
    const spy = vi.spyOn(chatRepo, 'getMessagesByThreadId');
    render(<AiChatWidget {...props()} />);

    fireEvent.change(searchBox(), { target: { value: 'hoa don' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kết quả sau' }));
    fireEvent.click(screen.getByRole('button', { name: 'Xoá tìm kiếm' }));
    await Promise.resolve();

    expect(spy, 'tìm kiếm không được đọc DB lần hai').toHaveBeenCalledTimes(0);
    spy.mockRestore();
  });

  it('Escape clears the query and does not bubble to the host (P3-M1)', () => {
    // The game closes its whole chat modal on Escape. Swallowing it here is what keeps a search
    // clear from destroying the conversation behind it.
    const onHostEscape = vi.fn();
    render(
      <div onKeyDown={(event) => { if (event.key === 'Escape') onHostEscape(); }}>
        <TranscriptSearchBar
          rows={MESSAGES}
          getText={(msg) => msg.content}
          getId={(msg) => msg.id}
          value="hoa don"
          activeMatchId={null}
          onQueryChange={() => {}}
          onActiveMatchChange={() => {}}
        />
      </div>
    );
    fireEvent.keyDown(searchBox(), { key: 'Escape' });
    expect(onHostEscape, 'Escape trong ô tìm không được đóng modal').not.toHaveBeenCalled();
  });

  it('Escape still clears the query after the input changed type (P3-M1 + P3-L5)', () => {
    function Host() {
      const [value, setValue] = React.useState('hoa don');
      return (
        <TranscriptSearchBar
          rows={MESSAGES}
          getText={(msg) => msg.content}
          getId={(msg) => msg.id}
          value={value}
          activeMatchId={null}
          onQueryChange={setValue}
          onActiveMatchChange={() => {}}
        />
      );
    }
    render(<Host />);
    fireEvent.keyDown(searchBox(), { key: 'Escape' });
    expect(searchBox().value, 'Escape phải xoá từ khoá').toBe('');
  });

  it('does not paint Chrome’s native clear ✕ beside our own (P3-L5)', () => {
    // `type="search"` makes Chrome add its own ✕: two affordances for one action, and the native
    // one is not our button, so it is unreachable to the keyboard/screen-reader contract we test.
    render(<AiChatWidget {...props()} />);
    expect(searchBox().getAttribute('type')).toBe('text');
    expect(searchBox().getAttribute('role')).toBe('searchbox');
  });

  it('the clear button says what it clears visually, not a bare "Xoá" (P3-L3)', () => {
    // The game modal has another "Xoá" button on screen at the same time; a second one reading the
    // same word is ambiguous. The visible label disambiguates; the accessible name stays explicit.
    render(<AiChatWidget {...props()} />);
    fireEvent.change(searchBox(), { target: { value: 'hoa don' } });
    const clear = screen.getByRole('button', { name: 'Xoá tìm kiếm' });
    expect(clear.textContent).toBe('Xoá tìm');
  });

  it('keeps its full count sentence as the accessible name when the visible label is compact (P3-M5)', () => {
    // At 375px the modal leaves the bar 154px; "2 kết quả" + "Xoá tìm" overflowed it by 49px.
    // Under 200px the painted label is "2/2" and the clear button a ✕ — same numbers, no words —
    // but a screen reader must still hear the sentence.
    render(<AiChatWidget {...props()} />);
    fireEvent.change(searchBox(), { target: { value: 'hoa don' } });
    const count = screen.getByTestId('transcript-search-count');
    expect(count.textContent).toBe('2 kết quả');
    expect(count.getAttribute('aria-label'), 'tên đọc luôn đầy đủ').toBe('2 kết quả');
    // Advancing updates both forms together, never one without the other.
    fireEvent.click(screen.getByRole('button', { name: 'Kết quả sau' }));
    expect(count.textContent).toBe('1/2 kết quả');
    expect(count.getAttribute('aria-label')).toBe('Kết quả 1 trên 2');
    expect(screen.getByRole('button', { name: 'Xoá tìm kiếm' }).getAttribute('aria-label')).toBe('Xoá tìm kiếm');
  });

  it('the control group may shrink and wrap instead of overflowing its host (P3-M5)', () => {
    // Measured overflow 61px at 375px when the group was `0 0 auto` + nowrap. The values are the
    // fix, not incidental styling: shrinking and wrapping is what keeps every control inside.
    render(<AiChatWidget {...props()} />);
    const bar = screen.getByTestId('transcript-search-bar');
    const group = bar.children[1] as HTMLElement;
    expect(group.style.flex).toBe('0 1 auto');
    expect(group.style.minWidth).toBe('0px');
    expect(group.style.flexWrap).toBe('wrap');
  });

  it('paints the compact count only when narrow, and never loses the spoken sentence (P3-M5)', () => {
    // The branch that 375px actually takes. Testing the pure function is the only way to pin it
    // here: jsdom reports every element 0px wide, so the ResizeObserver in the bar never fires.
    expect(searchCountLabel(2, -1, true)).toEqual({ visible: '2/2', aria: '2 kết quả' });
    expect(searchCountLabel(2, 0, true)).toEqual({ visible: '1/2', aria: 'Kết quả 1 trên 2' });
    expect(searchCountLabel(10, 9, true)).toEqual({ visible: '10/10', aria: 'Kết quả 10 trên 10' });
    expect(searchCountLabel(0, -1, true)).toEqual({ visible: '0', aria: 'Không tìm thấy kết quả' });
    // Wide hosts keep the words, and the spoken form is identical in both modes.
    expect(searchCountLabel(2, -1, false)).toEqual({ visible: '2 kết quả', aria: '2 kết quả' });
    expect(searchCountLabel(2, 0, false)).toEqual({ visible: '1/2 kết quả', aria: 'Kết quả 1 trên 2' });
    expect(searchCountLabel(0, -1, false)).toEqual({ visible: 'Không tìm thấy', aria: 'Không tìm thấy kết quả' });
  });

  it('the input keeps a usable width floor instead of collapsing (P3-H2)', () => {
    // Measured at 14px wide in a 900px docked drawer and at 375px in the game modal: flex with
    // `minWidth: 0` let the three buttons take the row first. The floor plus `flexWrap` makes a
    // narrow host wrap the buttons below the input.
    render(<AiChatWidget {...props()} />);
    const input = searchBox();
    expect(input.style.minWidth).toBe('84px');
    expect(input.style.flexGrow === '' || input.style.flexGrow === '1').toBe(true);
  });

  it('renders no search bar for an empty transcript', () => {
    render(<AiChatWidget {...props({ messages: [] })} />);
    expect(screen.queryByTestId('transcript-search-bar')).toBeNull();
  });

  it('the host owns the text — it is a controlled input, not a second source of truth', () => {
    // The bar must show exactly what the host says. An uncontrolled input would keep its own
    // copy, and the host resetting the search (game channel switch) would leave the two apart.
    function Host() {
      const [value, setValue] = React.useState('hoa don');
      return (
        <>
          <button type="button" onClick={() => setValue('')}>host-reset</button>
          <span data-testid="host-value">{value}</span>
          <TranscriptSearchBar
            rows={MESSAGES}
            getText={(msg) => msg.content}
            getId={(msg) => msg.id}
            value={value}
            activeMatchId={null}
            onQueryChange={setValue}
            onActiveMatchChange={() => {}}
          />
        </>
      );
    }
    render(<Host />);
    expect(searchBox().value).toBe('hoa don');
    expect(count()).toBe('2 kết quả');

    // Host resets: the input follows, without the user touching it.
    fireEvent.click(screen.getByRole('button', { name: 'host-reset' }));
    expect(searchBox().value).toBe('');
    expect(count()).toBe('');

    // And the user's typing flows back to the host.
    fireEvent.change(searchBox(), { target: { value: 'báo cáo' } });
    expect(screen.getByTestId('host-value').textContent).toBe('báo cáo');
  });
});
