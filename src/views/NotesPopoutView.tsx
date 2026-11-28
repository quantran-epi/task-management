import React, { useState, useEffect, useMemo } from 'react';
import { SearchInput, Button, Space, Tag, Empty, Popconfirm, Tooltip, Card, useAntdToken, useMessage, EmptyImageSimple, Text } from '../components/ui';
import { PlusOutlined, PushpinFilled, PushpinOutlined, EditOutlined, DeleteOutlined, PaperClipOutlined, CloseCircleOutlined, CloseOutlined } from '../components/ui/icon';
import { useLiveQuery } from 'dexie-react-hooks';
import { db as defaultDb, type TaskPlannerDatabase } from '../db';
import type { Note, NoteEntityType } from '../types/models';
import { deleteNote, updateNote } from '../db/repositories/noteRepo';
import { renderSafeMarkdown } from '../utils/markdown';
import { readNoteMarkdown } from '../utils/noteBody';
import { NoteEditor } from '../components/notes/NoteEditor';
import { NoteDetailModal } from '../components/notes/NoteDetailModal';
import { QuickNoteEntry } from '../components/notes/QuickNoteEntry';
import {
  isTauriApp,
  isNotesWindowAlwaysOnTop,
  setNotesWindowAlwaysOnTop,
  NOTES_FILTER_EVENT,
  closeCurrentNotesPopoutWindow,
  type NotesFilterParams,
} from '../utils/notesPopout';
import { matchesDocSearch } from '../utils/docSearch';
import { VirtualizedList } from '../workbench/virtual/VirtualizedList';

const GEOMETRY_STORAGE_KEY = 'planner:notes_popout_geometry';

export interface NotesPopoutViewProps {
  db?: TaskPlannerDatabase | undefined;
}

export const NotesPopoutView: React.FC<NotesPopoutViewProps> = ({ db = defaultDb }) => {
  const { token } = useAntdToken();
  const message = useMessage();
  const [searchText, setSearchText] = useState<string>('');
  const [pinned, setPinned] = useState<boolean>(true);
  const [isTauri] = useState<boolean>(() => isTauriApp());
  const [activeFilter, setActiveFilter] = useState<NotesFilterParams | null>(null);
  const [editorOpen, setEditorOpen] = useState<boolean>(false);
  const [editingNote, setEditingNote] = useState<Note | null>(null);
  const [selectedNote, setSelectedNote] = useState<Note | null>(null);

  // 1. Parse initial query parameters from window.location.hash
  useEffect(() => {
    if (typeof window !== 'undefined' && window.location.hash) {
      const match = window.location.hash.match(/[?&]entityType=([^&]+)&entityId=([^&]+)/);
      if (match && match[1] && match[2]) {
        setActiveFilter({
          entityType: decodeURIComponent(match[1]),
          entityId: decodeURIComponent(match[2]),
        });
      }
    }
  }, []);

  // 2. Tauri event listener for filter changes and geometry clamping/persistence
  useEffect(() => {
    let unlistenFilter: (() => void) | undefined;
    let unlistenMoved: (() => void) | undefined;
    let unlistenResized: (() => void) | undefined;

    if (isTauri) {
      isNotesWindowAlwaysOnTop().then((state) => setPinned(state));

      // Import Tauri APIs
      Promise.all([
        import('@tauri-apps/api/event'),
        import('@tauri-apps/api/webviewWindow'),
        import('@tauri-apps/api/window'),
      ]).then(([{ listen }, { getCurrentWebviewWindow }, { PhysicalPosition, PhysicalSize, currentMonitor }]) => {
        const win = getCurrentWebviewWindow();

        // Listen for filter updates emitted by main window
        listen<NotesFilterParams>(NOTES_FILTER_EVENT, (event) => {
          setActiveFilter(event.payload);
        }).then((unsub) => {
          unlistenFilter = unsub;
        });

        // Restore clamped geometry from localStorage (D-23)
        try {
          const raw = localStorage.getItem(GEOMETRY_STORAGE_KEY);
          if (raw) {
            const saved = JSON.parse(raw);
            if (saved.width && saved.height) {
              win.setSize(new PhysicalSize(saved.width, saved.height)).catch(() => {});
            }
            if (typeof saved.x === 'number' && typeof saved.y === 'number') {
              // Clamp position to monitor bounds
              currentMonitor().then((monitor) => {
                if (monitor) {
                  const monX = monitor.position.x;
                  const monY = monitor.position.y;
                  const monW = monitor.size.width;
                  const monH = monitor.size.height;
                  const clampedX = Math.max(monX, Math.min(saved.x, monX + monW - 100));
                  const clampedY = Math.max(monY, Math.min(saved.y, monY + monH - 100));
                  win.setPosition(new PhysicalPosition(clampedX, clampedY)).catch(() => {});
                }
              }).catch(() => {});
            }
            if (typeof saved.alwaysOnTop === 'boolean') {
              win.setAlwaysOnTop(saved.alwaysOnTop).catch(() => {});
              setPinned(saved.alwaysOnTop);
            }
          }
        } catch {
          // Ignore parse errors
        }

        // Save geometry on move and resize
        const saveGeometry = async () => {
          try {
            const pos = await win.outerPosition();
            const size = await win.outerSize();
            const aot = await win.isAlwaysOnTop();
            localStorage.setItem(
              GEOMETRY_STORAGE_KEY,
              JSON.stringify({
                x: pos.x,
                y: pos.y,
                width: size.width,
                height: size.height,
                alwaysOnTop: aot,
              })
            );
          } catch {
            // Ignore
          }
        };

        win.onMoved(() => {
          void saveGeometry();
        }).then((u) => {
          unlistenMoved = u;
        });

        win.onResized(() => {
          void saveGeometry();
        }).then((u) => {
          unlistenResized = u;
        });
      });
    }

    return () => {
      unlistenFilter?.();
      unlistenMoved?.();
      unlistenResized?.();
    };
  }, [isTauri]);

  const handleTogglePin = async () => {
    const next = !pinned;
    setPinned(next);
    if (isTauri) {
      await setNotesWindowAlwaysOnTop(next);
      try {
        const raw = localStorage.getItem(GEOMETRY_STORAGE_KEY);
        const existing = raw ? JSON.parse(raw) : {};
        localStorage.setItem(
          GEOMETRY_STORAGE_KEY,
          JSON.stringify({ ...existing, alwaysOnTop: next })
        );
      } catch {
        // Ignore
      }
    }
  };

  // 3. Live query for notes
  const allNotes = useLiveQuery(
    async () => {
      const records = await db.notes.toArray();
      const quickNotes = records.filter((note) => note.type === 'quick_note' && !note.deletedAt);
      return quickNotes.sort((a, b) => {
        if (a.isPinned !== b.isPinned) {
          return a.isPinned ? -1 : 1;
        }
        return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
      });
    },
    [db]
  );

  // 4. Live query for attachments
  const allAttachments = useLiveQuery(
    async () => {
      return await db.noteAttachments.toArray();
    },
    [db]
  );

  const noteAttachmentMeta = useMemo(() => {
    const counts = new Map<string, number>();
    const searchTexts = new Map<string, string[]>();

    allAttachments?.forEach((att) => {
      counts.set(att.noteId, (counts.get(att.noteId) || 0) + 1);
      const list = searchTexts.get(att.noteId) || [];
      if (att.fileName) list.push(att.fileName.toLowerCase());
      if (att.caption) list.push(att.caption.toLowerCase());
      searchTexts.set(att.noteId, list);
    });

    return { counts, searchTexts };
  }, [allAttachments]);

  // Entity label map
  const entityNames = useLiveQuery(
    async () => {
      const map = new Map<string, string>();
      const [tasks, changeRequests, systems, milestones] = await Promise.all([
        db.tasks.toArray(),
        db.changeRequests.toArray(),
        db.systems.toArray(),
        db.crMilestones.toArray(),
      ]);

      tasks.forEach((t) => map.set(`task:${t.id}`, t.name));
      changeRequests.forEach((c) => map.set(`cr:${c.id}`, c.name));
      systems.forEach((s) => map.set(`system:${s.id}`, s.name));
      milestones.forEach((m) => map.set(`crMilestone:${m.id}`, m.name));
      return map;
    },
    [db]
  );

  // Filtered notes
  const filteredNotes = useMemo(() => {
    if (!allNotes) return [];

    return allNotes.filter((note) => {
      // Entity filter
      if (activeFilter?.entityType && activeFilter?.entityId) {
        if (
          note.entityType?.toLowerCase() !== activeFilter.entityType.toLowerCase() ||
          note.entityId !== activeFilter.entityId
        ) {
          return false;
        }
      }

      // Search text
      if (!searchText.trim()) return true;

      const attTexts = noteAttachmentMeta.searchTexts.get(note.id) || [];
      return matchesDocSearch(searchText, note, attTexts);
    });
  }, [allNotes, searchText, activeFilter, noteAttachmentMeta]);

  const handleDelete = async (id: string) => {
    try {
      await deleteNote(id, db);
      message.success('Đã xóa ghi chú');
    } catch {
      message.error('Không thể xóa ghi chú');
    }
  };

  const handleToggleNotePin = async (note: Note) => {
    try {
      await updateNote(note.id, { isPinned: !note.isPinned }, db);
    } catch {
      message.error('Không thể thay đổi ghim');
    }
  };

  const currentEntityLabel = activeFilter
    ? entityNames?.get(`${activeFilter.entityType?.toLowerCase()}:${activeFilter.entityId}`) ||
      activeFilter.entityType
    : null;

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        height: '100vh',
        background: token.colorBgContainer,
        overflow: 'hidden',
      }}
    >
      {/* Top Header Bar */}
      <div
        style={{
          padding: '10px 14px',
          borderBottom: `1px solid ${token.colorBorderSecondary}`,
          display: 'flex',
          flexDirection: 'column',
          gap: 'var(--gap-8)',
          background: token.colorBgElevated,
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <Text strong style={{ fontSize: 14 }}>
            Ghi chú nhanh ({filteredNotes.length})
          </Text>
          <Space size={4}>
            {isTauri && (
              <Tooltip title={pinned ? 'Bỏ ghim cửa sổ trên cùng' : 'Ghim cửa sổ luôn trên cùng'}>
                <Button
                  size="small"
                  type={pinned ? 'primary' : 'text'}
                  icon={pinned ? <PushpinFilled /> : <PushpinOutlined />}
                  onClick={() => void handleTogglePin()}
                />
              </Tooltip>
            )}
            <Button
              type="primary"
              size="small"
              icon={<PlusOutlined />}
              onClick={() => {
                setEditingNote(null);
                setEditorOpen(true);
              }}
            >
              Thêm
            </Button>
            <Tooltip title="Đóng cửa sổ">
              <Button
                type="text"
                size="small"
                icon={<CloseOutlined />}
                onClick={() => void closeCurrentNotesPopoutWindow()}
                aria-label="Đóng cửa sổ"
              />
            </Tooltip>
          </Space>
        </div>

        <SearchInput
          placeholder="Tìm nội dung, ảnh, ghi chú..."
          value={searchText}
          onChange={(e) => setSearchText(e.target.value)}
        />

        {activeFilter && (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <Tag color="purple" style={{ margin: 0, maxWidth: 280 }} closable={false}>
              Đang lọc: {currentEntityLabel}
            </Tag>
            <Button
              type="link"
              size="small"
              icon={<CloseCircleOutlined />}
              onClick={() => setActiveFilter(null)}
              style={{ padding: 0, height: 'auto', fontSize: 'var(--font-size-small)' }}
            >
              Xem tất cả
            </Button>
          </div>
        )}
      </div>

      <div style={{ padding: '10px 12px 0' }}>
        <QuickNoteEntry
          {...(activeFilter
            ? {
                defaultEntityType: activeFilter.entityType as NoteEntityType,
                defaultEntityId: activeFilter.entityId,
              }
            : {})}
          db={db}
        />
      </div>

      {/* Virtualized Notes List */}
      <div style={{ flex: 1, minHeight: 0, padding: '10px 12px 12px', display: 'flex', flexDirection: 'column' }}>
        {filteredNotes.length === 0 ? (
          <Empty
            image={EmptyImageSimple}
            description={searchText.trim() ? 'Không tìm thấy ghi chú phù hợp' : 'Không có ghi chú nào'}
            style={{ marginTop: 40 }}
          />
        ) : (
          <VirtualizedList
            items={filteredNotes}
            estimateSize={() => 150}
            height="100%"
            overscan={4}
            role="listbox"
            aria-label="Danh sách ghi chú nhanh"
            renderItem={(note) => {
              const attCount = noteAttachmentMeta.counts.get(note.id) || 0;
            const entityLabel =
              note.entityType && note.entityId
                ? entityNames?.get(`${note.entityType.toLowerCase()}:${note.entityId}`) || note.entityType
                : null;

            return (
              <Card
                size="small"
                style={{
                  borderLeft: note.isPinned ? '3px solid var(--accent)' : undefined,
                  background: note.isPinned ? 'var(--accent-soft)' : 'var(--bg-island)',
                  marginBottom: 'var(--gap-10)',
                }}
                styles={{ body: { padding: '10px 12px' } }}
                role="button"
                tabIndex={0}
                onClick={() => setSelectedNote(note)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    setSelectedNote(note);
                  }
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 4 }}>
                  <Space size={4} wrap>
                    {note.isPinned && (
                      <Tag color="blue" icon={<PushpinFilled style={{ fontSize: 10 }} />}>
                        Ghim
                      </Tag>
                    )}
                    {note.title ? (
                      <Text strong style={{ fontSize: 13 }}>
                        {note.title}
                      </Text>
                    ) : (
                      <Text type="secondary" italic style={{ fontSize: 'var(--font-size-small)' }}>
                        (Không tiêu đề)
                      </Text>
                    )}
                    {entityLabel && (
                      <Tag color="purple" style={{ fontSize: 10 }}>
                        {entityLabel}
                      </Tag>
                    )}
                    {attCount > 0 && (
                      <Tag icon={<PaperClipOutlined />} style={{ fontSize: 10 }}>
                        {attCount}
                      </Tag>
                    )}
                  </Space>

                  <Space size={2}>
                    <Tooltip title={note.isPinned ? 'Bỏ ghim' : 'Ghim'}>
                      <Button
                        type="text"
                        size="small"
                        icon={
                          note.isPinned ? (
                            <PushpinFilled style={{ color: 'var(--accent)', fontSize: 'var(--font-size-small)' }} />
                          ) : (
                            <PushpinOutlined style={{ fontSize: 'var(--font-size-small)' }} />
                          )
                        }
                        onClick={(event) => {
                          event.stopPropagation();
                          void handleToggleNotePin(note);
                        }}
                      />
                    </Tooltip>
                    <Tooltip title="Chỉnh sửa">
                      <Button
                        type="text"
                        size="small"
                        icon={<EditOutlined style={{ fontSize: 'var(--font-size-small)' }} />}
                        onClick={(event) => {
                          event.stopPropagation();
                          setEditingNote(note);
                          setEditorOpen(true);
                        }}
                      />
                    </Tooltip>
                    <Popconfirm
                      title="Xóa ghi chú này?"
                      onConfirm={() => void handleDelete(note.id)}
                      okText="Xóa"
                      cancelText="Hủy"
                    >
                      <Button
                        type="text"
                        danger
                        size="small"
                        icon={<DeleteOutlined style={{ fontSize: 'var(--font-size-small)' }} />}
                        onClick={(event) => event.stopPropagation()}
                      />
                    </Popconfirm>
                  </Space>
                </div>

                <div
                  style={{
                    fontSize: 'var(--font-size-small)',
                    color: 'var(--fg-secondary)',
                    maxHeight: 140,
                    overflowY: 'auto',
                    whiteSpace: 'pre-wrap',
                    lineHeight: '1.5',
                  }}
                  dangerouslySetInnerHTML={{ __html: renderSafeMarkdown(readNoteMarkdown(note.body)) }}
                />
              </Card>
            );
            }}
          />
        )}
      </div>

      <NoteDetailModal
        open={Boolean(selectedNote)}
        note={selectedNote}
        onClose={() => setSelectedNote(null)}
        onEdit={(note) => {
          setSelectedNote(null);
          setEditingNote(note);
          setEditorOpen(true);
        }}
        db={db}
      />

      {editorOpen && (
        <NoteEditor
          open={editorOpen}
          onClose={() => {
            setEditorOpen(false);
            setEditingNote(null);
          }}
          note={editingNote}
          defaultEntityType={activeFilter?.entityType as NoteEntityType | undefined}
          defaultEntityId={activeFilter?.entityId}
          db={db}
        />
      )}
    </div>
  );
};
