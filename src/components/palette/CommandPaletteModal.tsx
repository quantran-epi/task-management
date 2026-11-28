import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Modal, SearchInput, List, Tag, Typography, Space, Empty, Button, Tooltip, ListItem } from '../ui';
import { CheckSquareOutlined, ProjectOutlined, ApartmentOutlined, FileTextOutlined, PlusOutlined, CalendarOutlined, BarChartOutlined, SettingOutlined, DashboardOutlined, QuestionCircleOutlined, RobotOutlined } from '../ui/icon';
import { useAIChat } from '../../context/AIChatContext';
import { useLiveQuery } from 'dexie-react-hooks';
import { db as defaultDb, type TaskPlannerDatabase } from '../../db';
import { useLayoutStore } from '../../workbench/store/layoutStore';
import { VirtualizedList } from '../../workbench/virtual/VirtualizedList';
import type { NavigateFunction } from '../../types/navigation';
import type { Task, ChangeRequest, System, Note } from '../../types/models';
import { foldForSearch, searchIncludes } from '../../utils/searchText';

const { Text } = Typography;

export interface CommandPaletteModalProps {
  open: boolean;
  onClose: () => void;
  onNavigate: NavigateFunction;
  onOpenTask?: (taskId: string) => void;
  onOpenCr?: (changeRequest: ChangeRequest) => void;
  onOpenSystem?: (system: System) => void;
  onOpenNote?: (note: Note) => void;
  onCreateTask?: (taskName?: string) => void;
  db?: TaskPlannerDatabase;
}

export interface PaletteItem {
  id: string;
  category: 'view' | 'action' | 'task' | 'cr' | 'system' | 'note';
  title: string;
  subtitle?: string;
  icon: React.ReactNode;
  action: () => void;
}

export const CHEATSHEET_ENTRIES = [
  { prefix: '>', name: 'Màn hình', desc: 'Chỉ tìm các trang / màn hình chức năng', example: '> tasks, > planner' },
  { prefix: '@', name: 'Tác vụ', desc: 'Chỉ tìm kiếm danh sách công việc', example: '@ họp sprint, @ refactor' },
  { prefix: '#', name: 'CR & Hệ thống', desc: 'Chỉ tìm kiếm danh sách Change Request & hệ thống', example: '# tokenization, # core banking' },
  { prefix: '!', name: 'Ghi chú', desc: 'Chỉ tìm kiếm ghi chú và nội dung đính kèm', example: '! auth, ! api' },
  { prefix: '+', name: 'Tạo việc', desc: 'Tạo ngay một tác vụ mới với tên đã nhập', example: '+ Soạn hợp đồng quý 4' },
  { prefix: '?', name: 'Trợ lý AI', desc: 'Mở Trợ lý AI hoặc hỏi nhanh câu hỏi', example: '? làm sao tối ưu tuần này' },
];

export const CommandPaletteModal: React.FC<CommandPaletteModalProps> = ({
  open,
  onClose,
  onNavigate,
  onOpenTask,
  onOpenCr,
  onOpenSystem,
  onOpenNote,
  onCreateTask,
  db = defaultDb,
}) => {
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [showCheatsheet, setShowCheatsheet] = useState(false);
  const inputRef = useRef<import('antd').InputRef>(null);
  const { openChat } = useAIChat();
  const openTab = useLayoutStore((s) => s.openTab);

  useEffect(() => {
    if (open) {
      setQuery('');
      setSelectedIndex(0);
      setShowCheatsheet(false);
      setTimeout(() => inputRef.current?.focus(), 50);
    }
  }, [open]);

  // Live queries for tasks, CRs, systems, notes
  const tasks = useLiveQuery<Task[]>(() => db.tasks.toArray(), [db]) ?? [];
  const changeRequests = useLiveQuery<ChangeRequest[]>(() => db.changeRequests.toArray(), [db]) ?? [];
  const systems = useLiveQuery<System[]>(() => db.systems.toArray(), [db]) ?? [];
  const notes = useLiveQuery<Note[]>(() => db.notes.toArray(), [db]) ?? [];

  // Static Views and Actions
  const staticItems = useMemo<PaletteItem[]>(() => {
    return [
      {
        id: 'view-dashboard',
        category: 'view',
        title: 'Tổng quan (Dashboard)',
        subtitle: 'Chuyển đến màn hình chính',
        icon: <DashboardOutlined style={{ color: 'var(--accent)' }} />,
        action: () => {
          onNavigate('dashboard');
          onClose();
        },
      },
      {
        id: 'view-tasks',
        category: 'view',
        title: 'Công việc (Tasks)',
        subtitle: 'Xem và quản lý tất cả nhiệm vụ',
        icon: <CheckSquareOutlined style={{ color: '#52c41a' }} />,
        action: () => {
          onNavigate('tasks');
          onClose();
        },
      },
      {
        id: 'view-cr-explorer',
        category: 'view',
        title: 'Change Request & Hệ thống',
        subtitle: 'Danh mục hệ thống và các CR đang chạy',
        icon: <ProjectOutlined style={{ color: '#fa8c16' }} />,
        action: () => {
          openTab({
            id: 'systems',
            title: 'Danh mục hệ thống',
            viewType: 'systems',
            closable: true,
          });
          onClose();
        },
      },
      {
        id: 'view-planner',
        category: 'view',
        title: 'Lập kế hoạch tuần (Planner)',
        subtitle: 'Phân bổ giờ và công suất tuần',
        icon: <CalendarOutlined style={{ color: '#722ed1' }} />,
        action: () => {
          onNavigate('planner');
          onClose();
        },
      },
      {
        id: 'view-analytics',
        category: 'view',
        title: 'Báo cáo & Thống kê (Analytics)',
        subtitle: 'Biểu đồ tiến độ, năng suất và phân tích',
        icon: <BarChartOutlined style={{ color: '#13c2c2' }} />,
        action: () => {
          onNavigate('analytics');
          onClose();
        },
      },
      {
        id: 'view-notes',
        category: 'view',
        title: 'Ghi chú nhanh (Notes)',
        subtitle: 'Xem danh sách ghi chú và tệp đính kèm',
        icon: <FileTextOutlined style={{ color: '#eb2f96' }} />,
        action: () => {
          onNavigate('notes');
          onClose();
        },
      },
      {
        id: 'view-settings',
        category: 'view',
        title: 'Cài đặt (Settings)',
        subtitle: 'Cấu hình công suất, sao lưu và thông báo',
        icon: <SettingOutlined style={{ color: 'var(--fg-secondary)' }} />,
        action: () => {
          onNavigate('settings');
          onClose();
        },
      },
      {
        id: 'action-open-ai',
        category: 'action',
        title: 'Trợ lý AI (AI Chat)',
        subtitle: 'Mở cửa sổ trợ lý AI phân tích và hỗ trợ (Cmd+J)',
        icon: <RobotOutlined style={{ color: '#722ed1' }} />,
        action: () => {
          onClose();
          openChat();
        },
      },
      {
        id: 'action-create-task',
        category: 'action',
        title: 'Tạo công việc mới',
        subtitle: 'Mở cửa sổ thêm nhanh tác vụ',
        icon: <PlusOutlined style={{ color: 'var(--accent)' }} />,
        action: () => {
          onClose();
          onCreateTask?.();
        },
      },
    ];
  }, [onNavigate, onClose, onCreateTask]);

  // Dynamic search items with prefix filtering
  const filteredItems = useMemo<PaletteItem[]>(() => {
    const raw = query.trim();
    const q = foldForSearch(raw);

    // Check prefixes
    const isViewOnly = q.startsWith('>') || q.startsWith('/');
    const isTaskOnly = q.startsWith('@');
    const isCrOnly = q.startsWith('#');
    const isNoteOnly = q.startsWith('!');
    const isCreateOnly = q.startsWith('+');
    const isAiOnly = (q.startsWith('?') && q.length > 1) || q.startsWith('ai ');

    let cleanQuery = q;
    if (isViewOnly || isTaskOnly || isCrOnly || isNoteOnly || isCreateOnly) {
      cleanQuery = q.slice(1).trim();
    } else if (isAiOnly) {
      cleanQuery = q.startsWith('?') ? q.slice(1).trim() : q.slice(3).trim();
    }

    // AI shortcut
    if (isAiOnly) {
      const prompt = raw.startsWith('?') ? raw.slice(1).trim() : raw.slice(3).trim();
      return [
        {
          id: 'action-ai-prompt',
          category: 'action',
          title: prompt ? `Hỏi Trợ lý AI: "${prompt}"` : 'Mở Trợ lý AI (Cmd+J)',
          subtitle: prompt ? 'Gửi trực tiếp tới Trợ lý AI ở ngữ cảnh Toàn cục' : 'Nhấn Enter để mở cửa sổ trò chuyện AI',
          icon: <RobotOutlined style={{ color: '#722ed1' }} />,
          action: () => {
            onClose();
            openChat({ type: 'global' }, prompt || undefined);
          },
        },
      ];
    }

    // Quick create shortcut
    if (isCreateOnly) {
      const taskName = raw.slice(1).trim();
      return [
        {
          id: 'action-quick-create-prefix',
          category: 'action',
          title: taskName ? `Tạo công việc: "${taskName}"` : 'Tạo công việc mới (gõ tiếp tên)',
          subtitle: 'Nhấn Enter để tạo nhanh',
          icon: <PlusOutlined style={{ color: '#52c41a' }} />,
          action: () => {
            if (taskName) {
              onClose();
              onCreateTask?.(taskName);
            }
          },
        },
      ];
    }

    const taskItems: PaletteItem[] = tasks.map((t) => ({
      id: `task-${t.id}`,
      category: 'task',
      title: t.name,
      subtitle: `${t.status} • ${t.priority} ${t.jiraKey ? `• [${t.jiraKey}]` : ''}`,
      icon: <CheckSquareOutlined style={{ color: t.status === 'Done' ? '#52c41a' : 'var(--accent)' }} />,
      action: () => {
        onClose();
        onNavigate('insight', { type: 'task', id: t.id });
      },
    }));

    const crItems: PaletteItem[] = changeRequests.map((cr) => ({
      id: `cr-${cr.id}`,
      category: 'cr',
      title: cr.code || cr.name,
      subtitle: `Change Request • ${cr.name}`,
      icon: <ProjectOutlined style={{ color: '#fa8c16' }} />,
      action: () => {
        onClose();
        if (onOpenCr) {
          onOpenCr(cr);
          return;
        }
        openTab({
          id: `cr-${cr.id}`,
          title: cr.code || cr.name,
          viewType: 'cr_detail',
          closable: true,
          params: { changeRequestId: cr.id },
        });
      },
    }));

    const systemItems: PaletteItem[] = systems.map((sys) => ({
      id: `system-${sys.id}`,
      category: 'system',
      title: sys.code || sys.name,
      subtitle: `Hệ thống • ${sys.name}`,
      icon: <ApartmentOutlined style={{ color: '#722ed1' }} />,
      action: () => {
        onClose();
        if (onOpenSystem) {
          onOpenSystem(sys);
          return;
        }
        openTab({
          id: `system-${sys.id}`,
          title: sys.name,
          viewType: 'system_detail',
          closable: true,
          params: { systemId: sys.id },
        });
      },
    }));

    const noteItems: PaletteItem[] = notes.map((n) => ({
      id: `note-${n.id}`,
      category: 'note',
      title: n.title || (n.body.length > 50 ? n.body.slice(0, 50) + '...' : n.body),
      subtitle: 'Ghi chú',
      icon: <FileTextOutlined style={{ color: '#eb2f96' }} />,
      action: () => {
        onClose();
        if (onOpenNote) {
          onOpenNote(n);
        } else {
          onNavigate('notes');
        }
      },
    }));

    // Filter by specific prefix
    if (isViewOnly) {
      if (!cleanQuery) return staticItems;
      return staticItems.filter((i) => searchIncludes(i.title, cleanQuery) || (i.subtitle && searchIncludes(i.subtitle, cleanQuery)));
    }

    if (isTaskOnly) {
      if (!cleanQuery) return taskItems.slice(0, 10);
      return taskItems.filter((i) => searchIncludes(i.title, cleanQuery) || (i.subtitle && searchIncludes(i.subtitle, cleanQuery)));
    }

    if (isCrOnly) {
      const combined = [...crItems, ...systemItems];
      if (!cleanQuery) return combined.slice(0, 10);
      return combined.filter((i) => searchIncludes(i.title, cleanQuery) || (i.subtitle && searchIncludes(i.subtitle, cleanQuery)));
    }

    if (isNoteOnly) {
      if (!cleanQuery) return noteItems.slice(0, 10);
      return noteItems.filter((i) => searchIncludes(i.title, cleanQuery) || (i.subtitle && searchIncludes(i.subtitle, cleanQuery)));
    }

    // Default global search
    const all = [...staticItems, ...taskItems, ...crItems, ...systemItems, ...noteItems];

    if (!cleanQuery) {
      return [...staticItems, ...taskItems.slice(0, 5), ...crItems.slice(0, 3)];
    }

    const matched = all.filter(
      (item) =>
        searchIncludes(item.title, cleanQuery) ||
        (item.subtitle && searchIncludes(item.subtitle, cleanQuery))
    );

    if (cleanQuery.length > 0) {
      const quickCreate: PaletteItem = {
        id: 'action-quick-create',
        category: 'action',
        title: `Tạo công việc: "${raw}"`,
        subtitle: 'Nhấn Enter để tạo nhanh',
        icon: <PlusOutlined style={{ color: '#52c41a' }} />,
        action: () => {
          onClose();
          onCreateTask?.(raw);
        },
      };
      return [quickCreate, ...matched];
    }

    return matched;
  }, [query, staticItems, tasks, changeRequests, systems, notes, onClose, onOpenTask, onOpenCr, onOpenSystem, onOpenNote, onNavigate, onCreateTask, openTab]);

  // Keep selected index within bounds
  useEffect(() => {
    if (selectedIndex >= filteredItems.length) {
      setSelectedIndex(Math.max(0, filteredItems.length - 1));
    }
  }, [filteredItems.length, selectedIndex]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (showCheatsheet) {
      if (e.key === 'Escape') {
        setShowCheatsheet(false);
      }
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((prev) => (prev + 1) % Math.max(1, filteredItems.length));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((prev) => (prev - 1 + filteredItems.length) % Math.max(1, filteredItems.length));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const current = filteredItems[selectedIndex];
      if (current) {
        current.action();
      }
    }
  };

  const getCategoryTag = (cat: PaletteItem['category']) => {
    switch (cat) {
      case 'view':
        return <Tag color="blue">Màn hình</Tag>;
      case 'action':
        return <Tag color="green">Thao tác</Tag>;
      case 'task':
        return <Tag color="cyan">Tác vụ</Tag>;
      case 'cr':
        return <Tag color="orange">Change Request</Tag>;
      case 'system':
        return <Tag color="purple">Hệ thống</Tag>;
      case 'note':
        return <Tag color="magenta">Ghi chú</Tag>;
      default:
        return null;
    }
  };

  const isAskingCheatsheet = query.trim() === '?' || showCheatsheet;

  return (
    <Modal
      open={open}
      onCancel={onClose}
      footer={null}
      closable={false}
      destroyOnClose
      width={660}
      style={{ top: 80 }}
      styles={{
        body: { padding: '12px' },
      }}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--gap-10)' }}>
        {/* Search input bar */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--gap-8)' }}>
          <SearchInput
            ref={inputRef}
            size="large"
            placeholder="Tìm công việc, CR, hệ thống, màn hình, lệnh... (gõ '?' để xem cú pháp)"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedIndex(0);
            }}
            onKeyDown={handleKeyDown}
            aria-label="Tìm kiếm lệnh toàn cục"
            allowClear
            style={{ flex: 1 }}
          />
          <Tooltip title={isAskingCheatsheet ? 'Đóng hướng dẫn' : 'Bảng tra cứu cú pháp (?)'}>
            <Button
              type={isAskingCheatsheet ? 'primary' : 'default'}
              icon={<QuestionCircleOutlined />}
              onClick={() => setShowCheatsheet((prev) => !prev)}
              aria-label="Hướng dẫn cú pháp"
            />
          </Tooltip>
        </div>

        {/* Quick prefix filter buttons */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--gap-6)', flexWrap: 'wrap' }}>
          <Text type="secondary" style={{ fontSize: 'var(--font-size-small)', marginRight: 2 }}>
            Bộ lọc nhanh:
          </Text>
          <Tag
            color={query.startsWith('>') ? 'blue' : 'default'}
            style={{ cursor: 'pointer', margin: 0 }}
            onClick={() => setQuery('> ')}
          >
            &gt; Màn hình
          </Tag>
          <Tag
            color={query.startsWith('@') ? 'cyan' : 'default'}
            style={{ cursor: 'pointer', margin: 0 }}
            onClick={() => setQuery('@ ')}
          >
            @ Tác vụ
          </Tag>
          <Tag
            color={query.startsWith('#') ? 'orange' : 'default'}
            style={{ cursor: 'pointer', margin: 0 }}
            onClick={() => setQuery('# ')}
          >
            # Dự án
          </Tag>
          <Tag
            color={query.startsWith('!') ? 'magenta' : 'default'}
            style={{ cursor: 'pointer', margin: 0 }}
            onClick={() => setQuery('! ')}
          >
            ! Ghi chú
          </Tag>
          <Tag
            color={query.startsWith('+') ? 'green' : 'default'}
            style={{ cursor: 'pointer', margin: 0 }}
            onClick={() => setQuery('+ ')}
          >
            + Tạo việc
          </Tag>
        </div>

        {/* Main Content: Cheatsheet or Filtered List */}
        {isAskingCheatsheet ? (
          <div
            style={{
              maxHeight: 380,
              overflowY: 'auto',
              padding: '8px 4px',
              backgroundColor: 'var(--bg-elev)',
              borderRadius: 'var(--radius-control)',
              border: '1px solid var(--border)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, padding: '0 8px' }}>
              <Text strong style={{ fontSize: 14 }}>
                📖 Hướng dẫn cú pháp Command Palette
              </Text>
              <Button size="small" type="text" onClick={() => { setShowCheatsheet(false); if (query === '?') setQuery(''); }}>
                Đóng hướng dẫn
              </Button>
            </div>

            <List
              size="small"
              dataSource={CHEATSHEET_ENTRIES}
              renderItem={(item) => (
                <ListItem
                  style={{
                    cursor: 'pointer',
                    padding: '8px 12px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                  }}
                  onClick={() => {
                    setQuery(`${item.prefix} `);
                    setShowCheatsheet(false);
                    inputRef.current?.focus();
                  }}
                >
                  <Space size="middle">
                    <kbd
                      style={{
                        padding: '2px 8px',
                        border: '1px solid var(--border)',
                        borderRadius: 4,
                        background: 'var(--bg-island)',
                        fontWeight: 600,
                        fontSize: 13,
                        color: 'var(--accent)',
                      }}
                    >
                      {item.prefix}
                    </kbd>
                    <div>
                      <Text strong>{item.name}</Text>
                      <div>
                        <Text type="secondary" style={{ fontSize: 'var(--font-size-small)' }}>
                          {item.desc}
                        </Text>
                      </div>
                    </div>
                  </Space>
                  <Text code style={{ fontSize: 'var(--font-size-small)' }}>
                    {item.example}
                  </Text>
                </ListItem>
              )}
            />
          </div>
        ) : (
          <>
            {filteredItems.length === 0 ? (
              <Empty description="Không tìm thấy kết quả phù hợp" style={{ margin: '24px 0' }} />
            ) : (
              <VirtualizedList
                items={filteredItems}
                height={380}
                estimateSize={() => 56}
                scrollToIndex={selectedIndex}
                role="listbox"
                aria-label="Kết quả tìm kiếm lệnh"
                renderItem={(item, idx) => {
                  const isSelected = idx === selectedIndex;
                  return (
                    <ListItem
                      key={item.id}
                      onClick={() => item.action()}
                      onMouseEnter={() => setSelectedIndex(idx)}
                      style={{
                        cursor: 'pointer',
                        padding: '8px 12px',
                        borderRadius: 'var(--radius-control)',
                        backgroundColor: isSelected ? 'var(--accent-soft)' : 'transparent',
                        transition: 'background-color 0.15s ease',
                        borderBottom: '1px solid var(--border)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                      }}
                    >
                      <Space style={{ overflow: 'hidden' }}>
                        <span style={{ fontSize: 18, display: 'flex', alignItems: 'center' }}>
                          {item.icon}
                        </span>
                        <div style={{ display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
                          <Text strong style={{ fontSize: 14 }}>
                            {item.title}
                          </Text>
                          {item.subtitle && (
                            <Text type="secondary" style={{ fontSize: 'var(--font-size-small)' }}>
                              {item.subtitle}
                            </Text>
                          )}
                        </div>
                      </Space>
                      <div>{getCategoryTag(item.category)}</div>
                    </ListItem>
                  );
                }}
              />
            )}
          </>
        )}

        {/* Footer info bar */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            paddingTop: 8,
            borderTop: '1px solid var(--border)',
            fontSize: 'var(--font-size-small)',
            color: 'var(--fg-secondary)',
          }}
        >
          <Space size="middle">
            <span>
              <kbd style={{ padding: '2px 4px', border: '1px solid var(--border)', borderRadius: 4, background: 'var(--bg-elev)' }}>
                ↑
              </kbd>{' '}
              <kbd style={{ padding: '2px 4px', border: '1px solid var(--border)', borderRadius: 4, background: 'var(--bg-elev)' }}>
                ↓
              </kbd>{' '}
              để chuyển
            </span>
            <span>
              <kbd style={{ padding: '2px 4px', border: '1px solid var(--border)', borderRadius: 4, background: 'var(--bg-elev)' }}>
                Enter
              </kbd>{' '}
              để chọn
            </span>
            <span>
              <kbd style={{ padding: '2px 4px', border: '1px solid var(--border)', borderRadius: 4, background: 'var(--bg-elev)' }}>
                Esc
              </kbd>{' '}
              để đóng
            </span>
          </Space>
          <Button
            type="link"
            size="small"
            style={{ padding: 0, fontSize: 'var(--font-size-small)' }}
            onClick={() => setShowCheatsheet((prev) => !prev)}
          >
            {isAskingCheatsheet ? 'Đóng hướng dẫn' : 'Xem phím tắt (?)'}
          </Button>
        </div>
      </div>
    </Modal>
  );
};
