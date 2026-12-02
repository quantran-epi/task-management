import { describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { ChatTabBar, tabStatusFor, type ChatTabItem } from '../ChatTabBar';
import type { TabRuntimeStatus } from '../runtime/tabTypes';

// jsdom cannot activate dnd-kit's pointer/keyboard sensors (no layout rects), so the
// drag gesture is simulated by invoking the DndContext's onDragEnd with ids.
vi.mock('@dnd-kit/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@dnd-kit/core')>();
  return {
    ...actual,
    DndContext: ({
      children,
      onDragEnd,
    }: {
      children: ReactNode;
      onDragEnd: (event: { active: { id: string }; over: { id: string } }) => void;
    }) => (
      <>
        <button
          type="button"
          data-testid="simulate-drag"
          onClick={() => onDragEnd({ active: { id: 'chat-1' }, over: { id: 'chat-2' } })}
        />
        {children}
      </>
    ),
  };
});

describe('ChatTabBar', () => {
  const dummyTabs: ChatTabItem[] = [
    {
      id: 'chat-1',
      type: 'chat',
      title: '💬 Tra cứu Oracle',
      threadId: 'thread-chat-1',
      createdAt: '2026-10-30T00:01:00.000Z',
    },
    {
      id: 'chat-2',
      type: 'chat',
      title: '💬 Thiết kế API',
      threadId: 'thread-chat-2',
      createdAt: '2026-10-30T00:02:00.000Z',
    },
  ];

  it('render đúng các tab', () => {
    render(
      <ChatTabBar
        tabs={dummyTabs}
        activeTabId="chat-1"
        onSelectTab={vi.fn()}
        onAddTab={vi.fn()}
        onCloseTab={vi.fn()}
      />
    );

    expect(screen.getByText('💬 Tra cứu Oracle')).toBeInTheDocument();
    expect(screen.getByText('💬 Thiết kế API')).toBeInTheDocument();
  });

  it('kích hoạt onSelectTab khi click tab', () => {
    const handleSelect = vi.fn();
    render(
      <ChatTabBar
        tabs={dummyTabs}
        activeTabId="chat-1"
        onSelectTab={handleSelect}
        onAddTab={vi.fn()}
        onCloseTab={vi.fn()}
      />
    );

    fireEvent.click(screen.getByText('💬 Tra cứu Oracle'));
    expect(handleSelect).toHaveBeenCalledWith('chat-1');
  });

  it('kích hoạt onAddTab khi click nút +', () => {
    const handleAdd = vi.fn();
    render(
      <ChatTabBar
        tabs={dummyTabs}
        activeTabId="chat-1"
        onSelectTab={vi.fn()}
        onAddTab={handleAdd}
        onCloseTab={vi.fn()}
      />
    );

    fireEvent.click(screen.getByLabelText('Mở tab chat AI mới'));
    expect(handleAdd).toHaveBeenCalled();
  });

  it('kích hoạt onCloseTab khi click nút đóng tab thường', () => {
    const handleClose = vi.fn();
    render(
      <ChatTabBar
        tabs={dummyTabs}
        activeTabId="chat-1"
        onSelectTab={vi.fn()}
        onAddTab={vi.fn()}
        onCloseTab={handleClose}
      />
    );

    fireEvent.click(screen.getByLabelText('Đóng 💬 Tra cứu Oracle'));
    expect(handleClose).toHaveBeenCalledWith('chat-1');
  });

  it('gán roving tabindex: tabIndex=0 cho active tab và -1 cho tab khác', () => {
    render(
      <ChatTabBar
        tabs={dummyTabs}
        activeTabId="chat-1"
        onSelectTab={vi.fn()}
        onAddTab={vi.fn()}
        onCloseTab={vi.fn()}
      />
    );

    const tabs = screen.getAllByRole('tab');
    expect(tabs[0]).toHaveAttribute('tabIndex', '0');
    expect(tabs[1]).toHaveAttribute('tabIndex', '-1');
  });

  it('hiển thị aria-label và assistive text theo trạng thái tabStatuses', () => {
    const statuses: Record<string, TabRuntimeStatus> = {
      'chat-1': 'error',
      'chat-2': 'interrupted',
    };

    render(
      <ChatTabBar
        tabs={dummyTabs}
        activeTabId="chat-1"
        tabStatuses={statuses}
        onSelectTab={vi.fn()}
        onAddTab={vi.fn()}
        onCloseTab={vi.fn()}
      />
    );

    const chat1Tab = screen.getByRole('tab', { name: /💬 Tra cứu Oracle — Lỗi/ });
    expect(chat1Tab).toBeInTheDocument();

    const chat2Tab = screen.getByRole('tab', { name: /💬 Thiết kế API — Bị gián đoạn/ });
    expect(chat2Tab).toBeInTheDocument();
  });

  it('hỗ trợ điều hướng bàn phím ArrowRight, ArrowLeft, Home, End', () => {
    const handleSelect = vi.fn();
    render(
      <ChatTabBar
        tabs={dummyTabs}
        activeTabId="chat-1"
        onSelectTab={handleSelect}
        onAddTab={vi.fn()}
        onCloseTab={vi.fn()}
      />
    );

    const tabs = screen.getAllByRole('tab');
    tabs[0]!.focus();

    fireEvent.keyDown(tabs[0]!, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(tabs[1]);

    fireEvent.keyDown(tabs[1]!, { key: 'ArrowLeft' });
    expect(document.activeElement).toBe(tabs[0]);

    fireEvent.keyDown(tabs[0]!, { key: 'End' });
    expect(document.activeElement).toBe(tabs[1]);

    fireEvent.keyDown(tabs[1]!, { key: 'Home' });
    expect(document.activeElement).toBe(tabs[0]);
  });

  it('hỗ trợ Enter và Space để chọn tab khi focus', () => {
    const handleSelect = vi.fn();
    render(
      <ChatTabBar
        tabs={dummyTabs}
        activeTabId="chat-1"
        onSelectTab={handleSelect}
        onAddTab={vi.fn()}
        onCloseTab={vi.fn()}
      />
    );

    const tabs = screen.getAllByRole('tab');
    fireEvent.keyDown(tabs[0]!, { key: 'Enter' });
    expect(handleSelect).toHaveBeenCalledWith('chat-1');

    fireEvent.keyDown(tabs[1]!, { key: ' ' });
    expect(handleSelect).toHaveBeenCalledWith('chat-2');
  });

  it('hỗ trợ Delete và Backspace để đóng tab chat thường', () => {
    const handleClose = vi.fn();
    render(
      <ChatTabBar
        tabs={dummyTabs}
        activeTabId="chat-1"
        onSelectTab={vi.fn()}
        onAddTab={vi.fn()}
        onCloseTab={handleClose}
      />
    );

    const tabs = screen.getAllByRole('tab');
    // Tab chat thường: Delete gọi onCloseTab
    fireEvent.keyDown(tabs[0]!, { key: 'Delete' });
    expect(handleClose).toHaveBeenCalledWith('chat-1');

    // Tab chat thường: Backspace gọi onCloseTab
    fireEvent.keyDown(tabs[1]!, { key: 'Backspace' });
    expect(handleClose).toHaveBeenCalledWith('chat-2');
  });

  describe('what the badge reports (MEDIUM-2)', () => {
    const cp = { status: 'interrupted', requestId: 'r1' };

    it('a marker owned by a live turn is NOT an interruption yet', () => {
      // The window between "checkpoint written" and "runtime publishes preparing". Showing the
      // badge here drew a dismiss button that erased the running turn's only trace.
      expect(tabStatusFor(undefined, cp, true)).toBe('idle');
      expect(tabStatusFor('idle', cp, true)).toBe('idle');
    });

    it('a marker nobody owns — the app-exit case — is an interruption', () => {
      expect(tabStatusFor(undefined, cp, false)).toBe('interrupted');
      expect(tabStatusFor('idle', cp, false)).toBe('interrupted');
    });

    it('real turn state always outranks the marker', () => {
      expect(tabStatusFor('processing', cp, false)).toBe('processing');
      expect(tabStatusFor('error', cp, true)).toBe('error');
      expect(tabStatusFor(undefined, undefined, false)).toBe('idle');
      // A checkpoint that is not an interruption never paints the badge.
      expect(tabStatusFor(undefined, { status: 'streaming', requestId: 'r1' }, false)).toBe('idle');
    });
  });

  describe('interrupted marker dismiss (P3-M3 / BLOCKER + MEDIUM-1)', () => {
    const renderInterrupted = (overrides: Partial<React.ComponentProps<typeof ChatTabBar>> = {}) => {
      const handlers = {
        onSelectTab: vi.fn(),
        onCloseTab: vi.fn(),
        onDismissInterrupted: vi.fn(),
      };
      render(
        <ChatTabBar
          tabs={dummyTabs}
          activeTabId="chat-1"
          onAddTab={vi.fn()}
          tabStatuses={{ 'chat-1': 'interrupted' }}
          {...handlers}
          {...overrides}
        />
      );
      return handlers;
    };

    const dismissButton = () => screen.getByLabelText('Bỏ dấu gián đoạn của tab 💬 Tra cứu Oracle');

    it('Enter and Space on the dismiss button are not swallowed by the tab', () => {
      // The tab's own keydown used to run for ANY descendant: it called `preventDefault()`, which
      // kills the button's native click, so the marker had no keyboard way out — P3-M3 reborn.
      // jsdom has no native click synthesis, so the thing to pin is the CAUSE: nothing may call
      // preventDefault on a key pressed inside the button, and the click itself must dismiss.
      const { onDismissInterrupted, onSelectTab } = renderInterrupted();
      const btn = dismissButton();

      for (const key of ['Enter', ' ']) {
        expect(fireEvent.keyDown(btn, { key }), `${key} không được bị preventDefault`).toBe(true);
      }
      expect(onSelectTab, 'phím trên nút không được chọn tab').not.toHaveBeenCalled();

      fireEvent.click(btn);
      expect(onDismissInterrupted, 'click trên nút phải bỏ dấu').toHaveBeenCalledWith('chat-1', undefined);
      expect(onSelectTab).not.toHaveBeenCalled();
    });

    it('the marker is ONE control at ≥24×24, not a 9px ✕ beside a badge (WCAG 2.5.8)', () => {
      // Measured 9×9px before: below the 24×24 minimum, and it put a second ✕ next to the tab's
      // own close ✕. The whole cluster (badge + icon) is the button now.
      renderInterrupted();
      const btn = dismissButton();
      expect(btn).toHaveStyle({ minWidth: '24px', minHeight: '24px' });
      // Badge and icon live INSIDE the button, so there is only one ✕ per tab besides "Đóng tab".
      expect(btn.querySelector('.ant-badge')).not.toBeNull();
      expect(screen.getAllByLabelText(/Bỏ dấu gián đoạn/)).toHaveLength(1);
    });

    it('returning focus to the tab after dismiss (LOW-B)', async () => {
      // The button unmounts with the marker; without restoring focus it lands on BODY and a
      // keyboard user loses their place in the tablist.
      const { onDismissInterrupted } = renderInterrupted();
      const btn = dismissButton();
      btn.focus();
      const raf = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb: FrameRequestCallback) => {
        cb(0);
        return 0;
      });
      try {
        fireEvent.click(btn);
        expect(onDismissInterrupted).toHaveBeenCalled();
        expect(document.activeElement?.getAttribute('role'), 'focus phải về tab').toBe('tab');
      } finally {
        raf.mockRestore();
      }
    });

    it('the marker shows a warning glyph, not a second ✕ (LOW-A)', () => {
      // The tab already ends in "Đóng tab"'s ✕. Two identical glyphs meaning different things on
      // one tab was the whole finding.
      renderInterrupted();
      const btn = dismissButton();
      expect(btn.querySelector('.anticon-warning')).not.toBeNull();
      expect(btn.querySelector('.anticon-close'), 'không được có ✕ trong marker').toBeNull();
    });

    it('Delete/Backspace on the dismiss button must not close the tab', () => {
      const { onCloseTab, onDismissInterrupted } = renderInterrupted();
      const btn = dismissButton();

      fireEvent.keyDown(btn, { key: 'Delete' });
      fireEvent.keyDown(btn, { key: 'Backspace' });
      expect(onCloseTab, 'Delete trên nút không được đóng tab').not.toHaveBeenCalled();
      expect(onDismissInterrupted).not.toHaveBeenCalled();
    });

    it('the marker sits OUTSIDE the tab order on every tab (APG: one tab stop per tablist)', () => {
      // It used to be `isActive ? 0 : -1`, which put a second tab stop inside the tablist and
      // violated the APG Tabs Pattern. The known consequence is that a keyboard-only user cannot
      // Tab to the marker; its route is the one that predates P3-M3 (send another turn).
      renderInterrupted({
        tabs: [{ ...dummyTabs[0]!, id: 'chat-1' }, { ...dummyTabs[1]!, id: 'chat-2' }],
        tabStatuses: { 'chat-1': 'interrupted', 'chat-2': 'interrupted' },
      });
      const buttons = screen.getAllByLabelText(/Bỏ dấu gián đoạn/);
      expect(buttons[0]).toHaveAttribute('tabIndex', '-1');
      expect(buttons[1]).toHaveAttribute('tabIndex', '-1');
    });

    it('Arrow keys still navigate when focus is ON the tab itself', () => {
      // The guard must not swallow the tablist's own keys.
      const { onSelectTab } = renderInterrupted();
      const tabs = screen.getAllByRole('tab');
      tabs[0]!.focus();
      fireEvent.keyDown(tabs[0]!, { key: 'ArrowRight' });
      expect(document.activeElement).toBe(tabs[1]);
      fireEvent.keyDown(tabs[1]!, { key: 'Enter' });
      expect(onSelectTab).toHaveBeenCalledWith('chat-2');
    });
  });

  describe('keyboard focus ring (pre-existing LOW from 6d60b069)', () => {
    // The tab had `outline: 'none'` INLINE (it has its own active-border treatment). Inline beats
    // every author rule, so a keyboard-focused INACTIVE tab had no ring: measured `outline: none
    // 3px` with `:focus-visible` true in Chrome, light and dark. jsdom never matches
    // `:focus-visible`, so the cause is pinned where it lives — no inline outline, plus a CSS ring
    // scoped under the bar's own class.
    const css = readFileSync('src/components/ai/chatTabBar.css', 'utf8');
    // Skip the leading comment: it names the selectors it is talking about.
    const rule = css.slice(css.lastIndexOf('*/') + 2);

    it('the tab leaves `outline` unset inline, so a CSS ring can win at all', () => {
      // This is the exact line that made `p3x20` fail. Putting it back in the JSX passes every
      // other test in this file and silently kills the ring again.
      render(
        <ChatTabBar
          tabs={dummyTabs}
          activeTabId="chat-1"
          onSelectTab={vi.fn()}
          onAddTab={vi.fn()}
          onCloseTab={vi.fn()}
        />
      );
      for (const tab of screen.getAllByRole('tab')) {
        expect(tab.style.outline, 'không được set outline inline').toBe('');
      }
    });

    it('suppresses the ring before the rule that restores it', () => {
      // Same specificity ⇒ source order decides. If the suppression block moved after the
      // `:focus-visible` block, keyboard focus would be ring-less again.
      const suppressAt = rule.search(/\[role='tab'\]\s*\{\s*outline:\s*none/);
      const ringAt = rule.indexOf(':focus-visible');
      expect(suppressAt, 'phải có block outline:none trong CSS').toBeGreaterThanOrEqual(0);
      expect(ringAt, 'phải có rule focus-visible').toBeGreaterThanOrEqual(0);
      expect(suppressAt, 'outline:none phải đứng TRƯỚC').toBeLessThan(ringAt);
    });

    it('restores a visible ring on tabs and on controls inside a tab', () => {
      expect(rule, 'phải có selector cho chính tab').toMatch(/\.ai-chat-tab-bar \[role='tab'\]:focus-visible/);
      expect(rule, 'nút bên trong tab cũng phải có viền').toMatch(/\[role='tab'\] button:focus-visible/);
      expect(rule, 'viền phải thấy được').toMatch(/outline: 2px solid/);
    });

    it('paints only for keyboard focus, so a mouse click stays ring-free', () => {
      // `:focus-visible` is the whole point — a bare `:focus` would ring every clicked tab.
      expect(rule).not.toMatch(/\[role='tab'\]:focus(?!-visible)/);
    });

    it('the class the rule is scoped to is actually on the tablist', () => {
      render(
        <ChatTabBar
          tabs={dummyTabs}
          activeTabId="chat-1"
          onSelectTab={vi.fn()}
          onAddTab={vi.fn()}
          onCloseTab={vi.fn()}
        />
      );
      expect(screen.getByRole('tablist').className).toContain('ai-chat-tab-bar');
    });
  });

  describe('inline rename (D-03/SC-1)', () => {
    const renderBar = (onRenameTab = vi.fn()) => {
      render(
        <ChatTabBar
          tabs={dummyTabs}
          activeTabId="chat-1"
          onSelectTab={vi.fn()}
          onAddTab={vi.fn()}
          onCloseTab={vi.fn()}
          onRenameTab={onRenameTab}
        />
      );
      return onRenameTab;
    };

    it('mở editor khi nhấn F2 và lưu bằng Enter', () => {
      const onRenameTab = renderBar();
      const tabs = screen.getAllByRole('tab');

      fireEvent.keyDown(tabs[0]!, { key: 'F2' });
      const input = screen.getByLabelText('Đổi tên tab');
      expect(input).toHaveValue('💬 Tra cứu Oracle');

      fireEvent.change(input, { target: { value: 'Tên mới' } });
      fireEvent.keyDown(input, { key: 'Enter' });

      expect(onRenameTab).toHaveBeenCalledWith('chat-1', 'Tên mới');
      expect(screen.queryByLabelText('Đổi tên tab')).not.toBeInTheDocument();
    });

    it('mở editor bằng double-click và hủy bằng Escape', () => {
      const onRenameTab = renderBar();
      fireEvent.doubleClick(screen.getByText('💬 Tra cứu Oracle'));

      const input = screen.getByLabelText('Đổi tên tab');
      fireEvent.change(input, { target: { value: 'Không lưu' } });
      fireEvent.keyDown(input, { key: 'Escape' });

      expect(onRenameTab).not.toHaveBeenCalled();
      expect(screen.queryByLabelText('Đổi tên tab')).not.toBeInTheDocument();
    });

    it('không gọi onRenameTab khi tiêu đề rỗng hoặc không đổi', () => {
      const onRenameTab = renderBar();
      const tabs = screen.getAllByRole('tab');

      fireEvent.keyDown(tabs[0]!, { key: 'F2' });
      fireEvent.change(screen.getByLabelText('Đổi tên tab'), { target: { value: '   ' } });
      fireEvent.keyDown(screen.getByLabelText('Đổi tên tab'), { key: 'Enter' });
      expect(onRenameTab).not.toHaveBeenCalled();

      fireEvent.keyDown(tabs[0]!, { key: 'F2' });
      fireEvent.change(screen.getByLabelText('Đổi tên tab'), {
        target: { value: '💬 Tra cứu Oracle' },
      });
      fireEvent.keyDown(screen.getByLabelText('Đổi tên tab'), { key: 'Enter' });
      expect(onRenameTab).not.toHaveBeenCalled();
    });
  });

  describe('drag-and-drop & scrollable tabs', () => {
    it('mỗi tab chat thường được wire làm sortable', () => {
      render(
        <ChatTabBar
          tabs={dummyTabs}
          activeTabId="chat-1"
          onSelectTab={vi.fn()}
          onAddTab={vi.fn()}
          onCloseTab={vi.fn()}
        />
      );

      const tabs = screen.getAllByRole('tab');
      expect(tabs[0]).toHaveAttribute('aria-roledescription', 'sortable');
      expect(tabs[1]).toHaveAttribute('aria-roledescription', 'sortable');
      expect(tabs[0]).not.toHaveAttribute('aria-disabled', 'true');
      expect(tabs[1]).not.toHaveAttribute('aria-disabled', 'true');
    });

    it('kéo thả tab thường kích hoạt onReorderTabs(fromIndex, toIndex)', () => {
      const handleReorder = vi.fn();
      render(
        <ChatTabBar
          tabs={dummyTabs}
          activeTabId="chat-1"
          onSelectTab={vi.fn()}
          onAddTab={vi.fn()}
          onCloseTab={vi.fn()}
          onReorderTabs={handleReorder}
        />
      );

      // Drag chat-1 (index 0) onto chat-2 (index 1).
      fireEvent.click(screen.getByTestId('simulate-drag'));

      expect(handleReorder).toHaveBeenCalledWith(0, 1);
    });

    it('hỗ trợ cuộn chuột ngang onWheel trên container', () => {
      render(
        <ChatTabBar
          tabs={dummyTabs}
          activeTabId="chat-1"
          onSelectTab={vi.fn()}
          onAddTab={vi.fn()}
          onCloseTab={vi.fn()}
        />
      );

      const tablist = screen.getByRole('tablist');
      // Ban đầu scrollLeft = 0
      expect(tablist.scrollLeft).toBe(0);

      fireEvent.wheel(tablist, { deltaY: 50 });
      expect(tablist.scrollLeft).toBe(50);
    });

    it('nút đóng tab có flexShrink 0', () => {
      render(
        <ChatTabBar
          tabs={dummyTabs}
          activeTabId="chat-1"
          onSelectTab={vi.fn()}
          onAddTab={vi.fn()}
          onCloseTab={vi.fn()}
        />
      );

      const closeBtn = screen.getByLabelText('Đóng 💬 Tra cứu Oracle');
      expect(closeBtn).toHaveStyle({ flexShrink: 0 });
    });
  });
});
