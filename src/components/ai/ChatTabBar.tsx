import React, { useRef, useState, useEffect, useCallback } from 'react';
import { CloseOutlined, LeftOutlined, MessageOutlined, PlusOutlined, ReloadOutlined, RightOutlined, WarningOutlined } from '../ui/icon';
import {
  DndContext,
  closestCenter,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  horizontalListSortingStrategy,
  useSortable,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Badge, Input, Tooltip, useAntdToken, type AntdToken } from '../ui';
import './chatTabBar.css';
import type { TabRuntimeStatus } from './runtime/tabTypes';

export type ChatTabType = 'chat';

export interface ChatTabItem {
  id: string; // uuid của chat thread
  type: ChatTabType;
  title: string;
  threadId: string;
  createdAt: string;
  /**
   * The checkpoint this tab was RENDERED with. Passed back on dismiss so the host clears the
   * marker the user saw, not whatever took the slot since — a tab slot is shared between turns
   * (LOW-1).
   */
  interruptedRequestId?: string | undefined;
}

export interface ChatTabBarProps {
  tabs: ChatTabItem[];
  activeTabId: string;
  onSelectTab: (tabId: string) => void;
  onAddTab: () => void;
  onCloseTab: (tabId: string) => void;
  onRenameTab?: (tabId: string, title: string) => void;
  onReorderTabs?: (fromIndex: number, toIndex: number) => void;
  tabStatuses?: Record<string, TabRuntimeStatus>;
  /** Clear the "bị gián đoạn" marker for one tab (P3-M3: the marker needs a way out). */
  onDismissInterrupted?: (tabId: string, requestId: string | undefined) => void;
}

const STATUS_TEXT: Record<Exclude<TabRuntimeStatus, 'idle'>, string> = {
  error: 'Lỗi',
  interrupted: 'Bị gián đoạn',
  processing: 'Đang xử lý',
  stale: 'Cần cập nhật',
  complete: 'Hoàn tất',
};

/**
 * What a tab's badge should say (MEDIUM-2).
 *
 * The checkpoint is written before the turn is queued, so between that write and the runtime
 * publishing `preparing` the row says "interrupted" while a turn is very much alive. Only a turn
 * that is NOT live may surface the marker — and because the live set is in memory, an app exit
 * (which kills the process with it) leaves the marker showing again, which is the point.
 */
export function tabStatusFor(
  turnStatus: TabRuntimeStatus | undefined,
  checkpoint: { status?: string | undefined; requestId: string } | undefined,
  isLive: boolean
): TabRuntimeStatus {
  if (turnStatus && turnStatus !== 'idle') return turnStatus;
  return checkpoint?.status === 'interrupted' && !isLive ? 'interrupted' : 'idle';
}

interface SortableChatTabItemProps {
  tab: ChatTabItem;
  index: number;
  isActive: boolean;
  resolvedStatus: TabRuntimeStatus;
  statusText?: string | undefined;
  ariaLabel: string;
  editingTabId: string | null;
  editingValue: string;
  setEditingValue: (val: string) => void;
  commitEditing: (tab: ChatTabItem) => void;
  cancelEditing: () => void;
  startEditing: (tab: ChatTabItem) => void;
  onSelectTab: (id: string) => void;
  onCloseTab: (id: string) => void;
  onRenameTab?: ((id: string, title: string) => void) | undefined;
  onDismissInterrupted?: ((id: string, requestId: string | undefined) => void) | undefined;
  tabRef: (el: HTMLDivElement | null) => void;
  onKeyDown: (e: React.KeyboardEvent<HTMLDivElement>) => void;
  token: AntdToken;
}

function SortableChatTabItem({
  tab,
  isActive,
  resolvedStatus,
  statusText,
  ariaLabel,
  editingTabId,
  editingValue,
  setEditingValue,
  commitEditing,
  cancelEditing,
  startEditing,
  onSelectTab,
  onCloseTab,
  onRenameTab,
  onDismissInterrupted,
  tabRef,
  onKeyDown,
  token,
}: SortableChatTabItemProps) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: tab.id });

  const renderStatusIndicator = () => {
    if (resolvedStatus === 'processing') {
      return <Badge status="accent" style={{ flexShrink: 0 }} />;
    }
    if (resolvedStatus === 'error') {
      return <Badge status="danger" style={{ flexShrink: 0 }} />;
    }
    if (resolvedStatus === 'interrupted') {
      // A yellow dot alone told nobody anything: the words existed only in a 1×1 sr-only span.
      // The tooltip is the visible half, and it says what actually happened (no silent promise
      // of resuming — there is no half transcript to resume from).
      //
      // P3-M3: the marker needed its own way out. The WHOLE cluster is the button, not a 9×9
      // glyph beside the badge — that makes the target the whole marker, ≥24×24 per WCAG 2.5.8.
      // The glyph is a warning sign, NOT a ✕: the tab already ends in "Đóng tab"'s ✕, and two
      // identical glyphs meaning different things on one tab is what LOW-A was about.
      const marker = (
        <>
          <Badge status="warning" />
          <WarningOutlined style={{ fontSize: 10, color: token.colorWarning }} />
        </>
      );
      const clusterStyle: React.CSSProperties = {
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 'var(--gap-2)',
        flexShrink: 0,
        padding: 0,
        margin: 0,
        lineHeight: 1,
      };
      return onDismissInterrupted ? (
        <button
          type="button"
          // -1 is deliberate, not an oversight: APG's Tabs Pattern keeps the tablist at ONE tab
          // stop, so a control inside a tab never joins the page tab order (the existing "Đóng
          // tab" button works the same way). Consequence: a keyboard-only user cannot Tab to this
          // marker; the route left open is the one that existed before P3-M3 — send another turn
          // on the tab. Pointer and screen-reader (AX tree) users can activate it.
          tabIndex={-1}
          aria-label={`Bỏ dấu gián đoạn của tab ${tab.title}`}
          title="Lượt trước bị cắt khi ứng dụng đóng — không tự chạy lại. Bấm để bỏ dấu."
          onPointerDown={(e) => {
            e.stopPropagation();
            e.preventDefault();
          }}
          onClick={(e) => {
            e.stopPropagation();
            // The button unmounts with the marker, so focus would fall to BODY and a keyboard
            // user would lose their place. Hand it back to the tab AFTER React removes the node.
            const tabEl = e.currentTarget.closest<HTMLElement>('[role="tab"]');
            onDismissInterrupted(tab.id, tab.interruptedRequestId);
            requestAnimationFrame(() => tabEl?.focus());
          }}
          style={{
            ...clusterStyle,
            // 24×24 minimum (WCAG 2.5.8). The tab is 32px tall, so this fits without stretching it.
            minWidth: 24,
            minHeight: 24,
            border: 'none',
            background: 'transparent',
            cursor: 'pointer',
            color: token.colorWarning,
          }}
        >
          {marker}
        </button>
      ) : (
        <span style={clusterStyle} title="Lượt trước bị cắt khi ứng dụng đóng — không tự chạy lại">
          <Badge status="warning" />
          <ReloadOutlined style={{ fontSize: 10, color: token.colorWarning }} />
        </span>
      );
    }
    if (resolvedStatus === 'stale') {
      return <Badge status="warning" style={{ flexShrink: 0 }} />;
    }
    if (resolvedStatus === 'complete') {
      return <Badge status="success" style={{ flexShrink: 0 }} />;
    }
    return <MessageOutlined style={{ fontSize: 'var(--font-size-xs)', color: token.colorTextTertiary, flexShrink: 0 }} />;
  };

  const style: React.CSSProperties = {
    height: 32,
    padding: '0 8px 0 10px',
    backgroundColor: isActive ? token.colorBgContainer : 'transparent',
    color: isActive ? token.colorText : token.colorTextSecondary,
    fontWeight: isActive ? 600 : 500,
    fontSize: 'var(--font-size-small)',
    display: 'flex',
    alignItems: 'center',
    gap: 'var(--gap-5)',
    cursor: 'pointer',
    borderTopLeftRadius: 8,
    borderTopRightRadius: 8,
    border: isActive
      ? `1px solid ${token.colorBorderSecondary}`
      : '1px solid transparent',
    borderTop: isActive
      ? `2px solid ${token.colorPrimary}`
      : '2px solid transparent',
    borderBottom: isActive ? `1px solid ${token.colorBgContainer}` : undefined,
    marginBottom: isActive ? -1 : 0,
    maxWidth: 200,
    minWidth: 60,
    flex: '1 1 140px',
    position: 'relative',
    transition,
    transform: CSS.Translate.toString(transform),
    zIndex: isDragging ? 99 : (isActive ? 2 : 1),
    // `outline: none` lives in `chatTabBar.css`, NOT here: an inline value beats any rule,
    // including `:focus-visible`, which left a keyboard-focused inactive tab with no ring.
    opacity: isDragging ? 0.4 : 1,
    boxSizing: 'border-box',
    touchAction: 'none',
  };

  return (
    <div
      ref={(node) => {
        setNodeRef(node);
        tabRef(node);
      }}
      id={`chat-tab-${tab.id}`}
      {...attributes}
      {...listeners}
      role="tab"
      aria-selected={isActive}
      aria-label={ariaLabel}
      aria-description="Dùng phím Delete hoặc Backspace để đóng tab"
      tabIndex={isActive ? 0 : -1}
      onClick={() => onSelectTab(tab.id)}
      onDoubleClick={() => {
        if (onRenameTab) startEditing(tab);
      }}
      onKeyDown={onKeyDown}
      style={style}
    >
      {renderStatusIndicator()}

      {editingTabId === tab.id ? (
        <Input
          size="small"
          autoFocus
          aria-label="Đổi tên tab"
          value={editingValue}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          onChange={(e) => setEditingValue(e.target.value)}
          onPressEnter={() => commitEditing(tab)}
          onBlur={() => commitEditing(tab)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              e.stopPropagation();
              cancelEditing();
            }
          }}
          style={{ flex: 1, minWidth: 60, height: 22, fontSize: 'var(--font-size-small)' }}
        />
      ) : (
        <span
          style={{
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
            flex: 1,
            minWidth: 0,
            pointerEvents: 'none',
          }}
          title={tab.title}
        >
          {tab.title}
        </span>
      )}

      {/* Visually hidden status text for assistive technology */}
      {statusText && (
        <span
          style={{
            position: 'absolute',
            width: 1,
            height: 1,
            padding: 0,
            margin: -1,
            overflow: 'hidden',
            clip: 'rect(0, 0, 0, 0)',
            border: 0,
          }}
        >
          {statusText}
        </span>
      )}

      {/* Nút đóng tab */}
      <button
        type="button"
        tabIndex={-1}
        aria-label={`Đóng ${tab.title}`}
        onClick={(e) => {
          e.stopPropagation();
          onCloseTab(tab.id);
        }}
        onPointerDown={(e) => {
          e.stopPropagation();
        }}
        style={{
          width: 16,
          height: 16,
          padding: 0,
          border: 'none',
          borderRadius: '50%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: 10,
          color: token.colorTextQuaternary,
          backgroundColor: 'transparent',
          flexShrink: 0,
          transition: 'background-color 0.15s, color 0.15s',
        }}
        onMouseEnter={(e) => {
          e.currentTarget.style.backgroundColor = token.colorFillSecondary;
          e.currentTarget.style.color = token.colorText;
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.backgroundColor = 'transparent';
          e.currentTarget.style.color = token.colorTextQuaternary;
        }}
      >
        <CloseOutlined style={{ fontSize: 9 }} />
      </button>
    </div>
  );
}

export const ChatTabBar: React.FC<ChatTabBarProps> = ({
  tabs,
  activeTabId,
  onSelectTab,
  onAddTab,
  onCloseTab,
  onRenameTab,
  onReorderTabs,
  tabStatuses,
  onDismissInterrupted,
}) => {
  const { token } = useAntdToken();
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const tabElementsRef = useRef<(HTMLDivElement | null)[]>([]);
  const [editingTabId, setEditingTabId] = useState<string | null>(null);
  const [editingValue, setEditingValue] = useState('');
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 5,
      },
    })
  );

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (over && active.id !== over.id) {
      const fromIndex = tabs.findIndex((t) => t.id === active.id);
      const toIndex = tabs.findIndex((t) => t.id === over.id);
      if (fromIndex !== -1 && toIndex !== -1) {
        onReorderTabs?.(fromIndex, toIndex);
      }
    }
  };

  // Escape unmounts the input, which also fires blur; the flag stops blur from committing.
  const cancelRef = useRef(false);

  // Scroll overflow check
  const checkScrollOverflow = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const { scrollLeft, scrollWidth, clientWidth } = el;
    setCanScrollLeft(scrollLeft > 1);
    setCanScrollRight(scrollLeft + clientWidth < scrollWidth - 1);
  }, []);

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    checkScrollOverflow();
    const handleScroll = () => checkScrollOverflow();
    el.addEventListener('scroll', handleScroll, { passive: true });

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => checkScrollOverflow());
      resizeObserver.observe(el);
    }

    return () => {
      el.removeEventListener('scroll', handleScroll);
      resizeObserver?.disconnect();
    };
  }, [checkScrollOverflow, tabs.length]);

  // Auto-scroll active tab into view
  useEffect(() => {
    const activeIndex = tabs.findIndex((t) => t.id === activeTabId);
    if (activeIndex >= 0 && tabElementsRef.current[activeIndex]) {
      tabElementsRef.current[activeIndex]?.scrollIntoView({
        behavior: 'smooth',
        block: 'nearest',
        inline: 'nearest',
      });
    }
  }, [activeTabId, tabs]);

  const handleScrollLeft = () => {
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollBy({ left: -150, behavior: 'smooth' });
    }
  };

  const handleScrollRight = () => {
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollBy({ left: 150, behavior: 'smooth' });
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (scrollContainerRef.current && e.deltaY !== 0) {
      scrollContainerRef.current.scrollLeft += e.deltaY;
    }
  };

  const startEditing = (tab: ChatTabItem) => {
    cancelRef.current = false;
    setEditingTabId(tab.id);
    setEditingValue(tab.title);
  };

  const cancelEditing = () => {
    cancelRef.current = true;
    setEditingTabId(null);
    setEditingValue('');
  };

  const commitEditing = (tab: ChatTabItem) => {
    if (cancelRef.current) return;
    cancelRef.current = true;
    const next = editingValue.trim();
    setEditingTabId(null);
    setEditingValue('');
    if (!next || next === tab.title) return;
    onRenameTab?.(tab.id, next);
  };

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'flex-end',
        position: 'relative',
        backgroundColor: token.colorFillAlter,
        borderBottom: `1px solid ${token.colorBorderSecondary}`,
        width: '100%',
        boxSizing: 'border-box',
        flexShrink: 0,
      }}
    >
      {/* Nút cuộn trái */}
      {canScrollLeft && (
        <button
          type="button"
          aria-label="Cuộn tab sang trái"
          onClick={handleScrollLeft}
          style={{
            height: 28,
            width: 20,
            padding: 0,
            border: 'none',
            background: token.colorFillAlter,
            color: token.colorTextSecondary,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
            flexShrink: 0,
            zIndex: 10,
            marginBottom: 2,
            transition: 'color 0.15s',
          }}
        >
          <LeftOutlined style={{ fontSize: 10 }} />
        </button>
      )}

      {/* Container cuộn danh sách tab */}
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragEnd={handleDragEnd}
      >
        <div
          ref={scrollContainerRef}
          role="tablist"
          className="ai-chat-tab-bar"
          aria-label="Thanh tab hội thoại AI"
          onWheel={handleWheel}
          style={{
            display: 'flex',
            alignItems: 'flex-end',
            gap: 'var(--gap-2)',
            padding: '6px 4px 0 6px',
            overflowX: 'auto',
            scrollbarWidth: 'none',
            userSelect: 'none',
            flex: 1,
            boxSizing: 'border-box',
          }}
        >
          <SortableContext
            items={tabs.map((t) => t.id)}
            strategy={horizontalListSortingStrategy}
          >
            {tabs.map((tab, index) => {
              const isActive = tab.id === activeTabId;
              const resolvedStatus: TabRuntimeStatus = tabStatuses?.[tab.id] ?? 'idle';

              const statusText = resolvedStatus !== 'idle' ? STATUS_TEXT[resolvedStatus] : undefined;
              const ariaLabel = statusText ? `${tab.title} — ${statusText}` : tab.title;

              const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
                if (editingTabId === tab.id) return;
                // The tab owns arrows/F2/Delete for the tablist, but a focusable child (the
                // dismiss button) must keep its own Enter/Space/Delete. Without this guard the
                // `preventDefault()` below kills the button's native click, so the interrupted
                // marker has no keyboard way out — the exact P3-M3 bug, back again.
                if (e.target !== e.currentTarget) return;
                if (e.key === 'F2') {
                  if (onRenameTab) {
                    e.preventDefault();
                    startEditing(tab);
                  }
                } else if (e.key === 'ArrowRight') {
                  e.preventDefault();
                  const nextIndex = (index + 1) % tabs.length;
                  tabElementsRef.current[nextIndex]?.focus();
                } else if (e.key === 'ArrowLeft') {
                  e.preventDefault();
                  const prevIndex = (index - 1 + tabs.length) % tabs.length;
                  tabElementsRef.current[prevIndex]?.focus();
                } else if (e.key === 'Home') {
                  e.preventDefault();
                  tabElementsRef.current[0]?.focus();
                } else if (e.key === 'End') {
                  e.preventDefault();
                  tabElementsRef.current[tabs.length - 1]?.focus();
                } else if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectTab(tab.id);
                } else if (e.key === 'Delete' || e.key === 'Backspace') {
                  e.preventDefault();
                  onCloseTab(tab.id);
                }
              };

              return (
                <SortableChatTabItem
                  key={tab.id}
                  tab={tab}
                  index={index}
                  isActive={isActive}
                  resolvedStatus={resolvedStatus}
                  statusText={statusText}
                  ariaLabel={ariaLabel}
                  editingTabId={editingTabId}
                  editingValue={editingValue}
                  setEditingValue={setEditingValue}
                  commitEditing={commitEditing}
                  cancelEditing={cancelEditing}
                  startEditing={startEditing}
                  onSelectTab={onSelectTab}
                  onCloseTab={onCloseTab}
                  onRenameTab={onRenameTab}
                  onDismissInterrupted={onDismissInterrupted}
                  tabRef={(el) => {
                    tabElementsRef.current[index] = el;
                  }}
                  onKeyDown={handleKeyDown}
                  token={token}
                />
              );
            })}
          </SortableContext>
        </div>
      </DndContext>

      {/* Nút cuộn phải */}
      {canScrollRight && (
        <button
          type="button"
          aria-label="Cuộn tab sang phải"
          onClick={handleScrollRight}
          style={{
            height: 28,
            width: 20,
            padding: 0,
            border: 'none',
            background: token.colorFillAlter,
            color: token.colorTextSecondary,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
            flexShrink: 0,
            zIndex: 10,
            marginBottom: 2,
            transition: 'color 0.15s',
          }}
        >
          <RightOutlined style={{ fontSize: 10 }} />
        </button>
      )}

      {/* Nút [+] Tạo tab chat thường mới */}
      <Tooltip title="Mở tab chat AI mới">
        <button
          type="button"
          aria-label="Mở tab chat AI mới"
          onClick={onAddTab}
          style={{
            width: 26,
            height: 26,
            borderRadius: '50%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            border: 'none',
            background: 'transparent',
            color: token.colorTextSecondary,
            cursor: 'pointer',
            marginLeft: 2,
            marginRight: 6,
            marginBottom: 3,
            flexShrink: 0,
            transition: 'background-color 0.15s, color 0.15s',
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.backgroundColor = token.colorFillSecondary;
            e.currentTarget.style.color = token.colorPrimary;
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.backgroundColor = 'transparent';
            e.currentTarget.style.color = token.colorTextSecondary;
          }}
        >
          <PlusOutlined style={{ fontSize: 'var(--font-size-xs)' }} />
        </button>
      </Tooltip>
    </div>
  );
};
