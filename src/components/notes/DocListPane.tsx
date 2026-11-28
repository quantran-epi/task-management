import React, { useState, useMemo } from 'react';
import { SearchInput, Select, Typography, Empty, Tag, Dropdown, Button, Tooltip, EmptyImageSimple } from '../ui';
import type { MenuProps } from 'antd';
import { useDocWorkerSearch } from '../../hooks/useDocWorkerSearch';
import { PushpinFilled, PushpinOutlined, FolderOutlined, FolderFilled, PlusOutlined, DeleteOutlined, MoreOutlined, FileTextOutlined, FormOutlined, UndoOutlined } from '../ui/icon';
import type { Note } from '../../types/models';
import type { DocumentPublishStatus } from '../../db/repositories/documentSetRepo';
import { matchesDocSearch } from '../../utils/docSearch';
import { DocPublishBadge } from '../knowledge/DocPublishBadge';
import { foldForSearch, searchIncludes } from '../../utils/searchText';

const { Text } = Typography;

export type DocSortOption = 'updatedAt' | 'title' | 'createdAt';

export interface DocListPaneProps {
  notes: Note[];
  selectedDocId?: string | null | undefined;
  activeFilter?: string | undefined;
  onSelectDoc: (doc: Note) => void;
  onTogglePin?: ((doc: Note) => void) | undefined;
  onMoveToFolder?: ((doc: Note) => void) | undefined;
  onDeleteDoc?: ((doc: Note) => void) | undefined;
  onRestoreDoc?: ((doc: Note) => void) | undefined;
  currentFolder?: Note | null | undefined;
  folderPath?: Note[] | undefined;
  onNavigateFolder?: ((folderId: string) => void) | undefined;
  onCreateDoc?: (() => void) | undefined;
  publishStatuses?: Readonly<Record<string, DocumentPublishStatus>> | undefined;
  compactPublishBadges?: boolean | undefined;
  entityNames?: Map<string, string> | undefined;
}

export const DocListPane: React.FC<DocListPaneProps> = ({
  notes,
  selectedDocId,
  activeFilter,
  onSelectDoc,
  onTogglePin,
  onMoveToFolder,
  onDeleteDoc,
  onRestoreDoc,
  currentFolder,
  folderPath,
  onNavigateFolder,
  onCreateDoc,
  publishStatuses,
  compactPublishBadges,
  entityNames,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [sortBy, setSortBy] = useState<DocSortOption>('updatedAt');
  const [entityFilter, setEntityFilter] = useState<'all' | 'standalone' | 'task' | 'cr' | 'system' | 'crMilestone'>('all');

  const { matchIds } = useDocWorkerSearch(notes, searchTerm);

  // Filter and sort documents
  const filteredAndSortedDocs = useMemo(() => {
    let result = [...notes];

    // Filter by entity type when in quick notes mode
    if (activeFilter === 'quick_notes') {
      if (entityFilter === 'standalone') {
        result = result.filter((n) => !n.entityType);
      } else if (entityFilter !== 'all') {
        result = result.filter((n) => n.entityType === entityFilter);
      }
    }

    // Filter by search term
    if (searchTerm.trim()) {
      const lower = foldForSearch(searchTerm);
      if (matchIds !== null) {
        const idSet = new Set(matchIds);
        result = result.filter((n) => {
          if (idSet.has(n.id)) return true;
          // also search entity name if available
          if (n.entityType && n.entityId && entityNames) {
            const entName = entityNames.get(`${n.entityType}:${n.entityId}`) ?? '';
            if (searchIncludes(entName, lower)) return true;
          }
          return false;
        });
      } else {
        result = result.filter((n) => {
          if (matchesDocSearch(searchTerm, n)) return true;
          if (n.entityType && n.entityId && entityNames) {
            const entName = entityNames.get(`${n.entityType}:${n.entityId}`) ?? '';
            if (searchIncludes(entName, lower)) return true;
          }
          return false;
        });
      }
    }

    // Sort
    result.sort((a, b) => {
      // Pinned notes always on top
      if (a.isPinned !== b.isPinned) {
        return a.isPinned ? -1 : 1;
      }
      if (sortBy === 'title') {
        return (a.title || '').localeCompare(b.title || '');
      }
      if (sortBy === 'createdAt') {
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      }
      // default: updatedAt descending
      return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
    });

    return result;
  }, [notes, searchTerm, sortBy, matchIds, activeFilter, entityFilter, entityNames]);

  const getItemMenuItems = (doc: Note): MenuProps['items'] => {
    if (doc.deletedAt) {
      return [
        ...(onRestoreDoc
          ? [
              {
                key: 'restore',
                label: 'Khôi phục tài liệu',
                icon: <UndoOutlined style={{ color: '#16a34a' }} />,
                onClick: () => onRestoreDoc(doc),
              },
            ]
          : []),
        {
          key: 'delete',
          label: 'Xóa vĩnh viễn',
          danger: true,
          icon: <DeleteOutlined />,
          onClick: () => onDeleteDoc?.(doc),
        },
      ];
    }

    return [
      {
        key: 'pin',
        label: doc.isPinned ? 'Bỏ ghim' : 'Ghim lên đầu',
        icon: doc.isPinned ? <PushpinOutlined /> : <PushpinFilled />,
        onClick: () => onTogglePin?.(doc),
      },
      ...(onMoveToFolder
        ? [
            {
              key: 'move',
              label: 'Chuyển thư mục',
              icon: <FolderOutlined />,
              onClick: () => onMoveToFolder(doc),
            },
          ]
        : []),
      {
        type: 'divider',
      },
      {
        key: 'delete',
        label: 'Chuyển vào thùng rác',
        danger: true,
        icon: <DeleteOutlined />,
        onClick: () => onDeleteDoc?.(doc),
      },
    ];
  };

  const getCleanSnippet = (body: string): string => {
    if (!body) return 'Không có nội dung';
    // Strip markdown headings, tags, image syntax for snippet preview
    const clean = body
      .replace(/^#{1,6}\s+.+$/gm, '')
      .replace(/!\[.*?\]\(.*?\)/g, '')
      .replace(/\[\[.*?\]\]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    return clean || 'Không có nội dung xem trước';
  };

  return (
    <div
      className="doc-list-pane"
      style={{
        width: 300,
        minWidth: 260,
        maxWidth: 380,
        flexShrink: 0,
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        backgroundColor: 'var(--bg-elev)',
        borderRight: '1px solid var(--border)',
      }}
    >
      {/* Header with Search and Sort */}
      <div style={{ padding: '12px 12px 8px 12px', display: 'flex', flexDirection: 'column', gap: 'var(--gap-8)' }}>
        {/* Optional Current Folder Scope Indicator with Breadcrumbs */}
        {currentFolder && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '6px 10px',
              backgroundColor: 'rgba(232, 161, 58, 0.16)',
              borderRadius: 'var(--radius-control)',
              border: '1px solid rgba(232, 161, 58, 0.16)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--gap-6)', minWidth: 0, flex: 1 }}>
              <FolderFilled style={{ color: 'var(--warning)', fontSize: 15, flexShrink: 0 }} />
              <div
                style={{
                  fontWeight: 600,
                  fontSize: 'var(--font-size-small)',
                  color: 'var(--warning)',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 'var(--gap-4)',
                }}
              >
                {folderPath && folderPath.length > 1 ? (
                  folderPath.map((item, idx) => {
                    const isLast = idx === folderPath.length - 1;
                    return (
                      <React.Fragment key={item.id}>
                        {idx > 0 && <span style={{ color: 'var(--warning)', opacity: 0.6 }}>/</span>}
                        {isLast ? (
                          <span style={{ fontWeight: 700 }} title={item.title}>
                            {item.title}
                          </span>
                        ) : (
                          <span
                            role="button"
                            tabIndex={0}
                            onClick={() => onNavigateFolder?.(item.id)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') onNavigateFolder?.(item.id);
                            }}
                            style={{ cursor: 'pointer', textDecoration: 'underline' }}
                            title={`Đi tới thư mục ${item.title}`}
                          >
                            {item.title}
                          </span>
                        )}
                      </React.Fragment>
                    );
                  })
                ) : (
                  <span title={currentFolder.title || 'Thư mục'}>{currentFolder.title || 'Thư mục'}</span>
                )}
              </div>
            </div>
            {onCreateDoc && (
              <Button
                size="small"
                type="primary"
                icon={<PlusOutlined />}
                onClick={onCreateDoc}
                style={{
                  fontSize: 'var(--font-size-xs)',
                  height: 24,
                  padding: '0 8px',
                  backgroundColor: 'var(--warning)',
                  borderColor: 'var(--warning)',
                  flexShrink: 0,
                  marginLeft: 6,
                }}
              >
                Tạo
              </Button>
            )}
          </div>
        )}

        <SearchInput
          placeholder="Tìm trong danh sách..."
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
        />
        {activeFilter === 'quick_notes' && (
          <Select
            size="small"
            value={entityFilter}
            onChange={(val) => setEntityFilter(val)}
            style={{ width: '100%' }}
            options={[
              { value: 'all', label: 'Tất cả liên kết' },
              { value: 'standalone', label: 'Độc lập' },
              { value: 'task', label: 'Tác vụ (Task)' },
              { value: 'cr', label: 'CR' },
              { value: 'system', label: 'Hệ thống' },
              { value: 'crMilestone', label: 'Mốc triển khai' },
            ]}
          />
        )}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text type="secondary" style={{ fontSize: 'var(--font-size-xs)' }}>
            {filteredAndSortedDocs.length} tài liệu
          </Text>
          <Select
            size="small"
            value={sortBy}
            onChange={(val) => setSortBy(val)}
            style={{ width: 140 }}
            options={[
              { value: 'updatedAt', label: 'Thời gian cập nhật' },
              { value: 'title', label: 'Tiêu đề' },
              { value: 'createdAt', label: 'Ngày tạo' },
            ]}
          />
        </div>
      </div>

      {/* Document List */}
      <div
        style={{
          flex: 1,
          overflowY: 'auto',
          padding: '4px 8px 12px 8px',
          display: 'flex',
          flexDirection: 'column',
          gap: 'var(--gap-6)',
        }}
      >
        {filteredAndSortedDocs.length === 0 ? (
          <div style={{ marginTop: 48, textAlign: 'center', padding: '0 16px' }}>
            <Empty
              image={EmptyImageSimple}
              description={
                currentFolder
                  ? `Thư mục "${currentFolder.title}" chưa có tài liệu`
                  : activeFilter === 'quick_notes'
                    ? 'Chưa có ghi chú nhanh nào'
                    : 'Chưa có tài liệu nào'
              }
            />
            {onCreateDoc && (
              <Button
                type="primary"
                icon={<PlusOutlined />}
                onClick={onCreateDoc}
                style={{ marginTop: 12, backgroundColor: 'var(--accent)' }}
              >
                {currentFolder
                  ? `Tạo tài liệu trong "${currentFolder.title}"`
                  : activeFilter === 'quick_notes'
                    ? 'Tạo ghi chú nhanh mới'
                    : 'Tạo tài liệu mới'}
              </Button>
            )}
          </div>
        ) : (
          filteredAndSortedDocs.map((doc) => {
            const isSelected = selectedDocId === doc.id;
            const snippet = getCleanSnippet(doc.body);
            const isQuickNote = doc.type === 'quick_note';

            return (
              <Dropdown key={doc.id} menu={{ items: getItemMenuItems(doc) ?? [] }} trigger={['contextMenu']}>
              <div
                role="button"
                tabIndex={0}
                onClick={() => onSelectDoc(doc)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectDoc(doc);
                  }
                }}
                style={{
                  padding: '10px 12px',
                  borderRadius: 'var(--radius-control)',
                  cursor: 'pointer',
                  backgroundColor: isSelected ? 'var(--accent-soft)' : 'var(--bg-island)',
                  border: '1px solid var(--border)',
                  borderLeft: isSelected ? '3px solid var(--accent)' : '3px solid transparent',
                  boxShadow: isSelected ? '0 1px 3px rgba(79, 70, 229, 0.1)' : 'none',
                  transition: 'all 0.15s ease',
                  position: 'relative',
                }}
              >
                {/* Title row */}
                <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 'var(--gap-6)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--gap-6)', minWidth: 0, flex: 1 }}>
                    {isQuickNote ? (
                      <FormOutlined style={{ fontSize: 13, color: '#faad14' }} />
                    ) : (
                      <FileTextOutlined style={{ fontSize: 13, color: 'var(--accent)' }} />
                    )}
                    <span
                      style={{
                        fontWeight: 600,
                        fontSize: 13,
                        color: isSelected ? 'var(--accent)' : 'var(--fg)',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {doc.title || 'Không tiêu đề'}
                    </span>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--gap-2)' }}>
                    {doc.isPinned && <PushpinFilled style={{ color: 'var(--accent)', fontSize: 'var(--font-size-xs)' }} />}
                    {doc.deletedAt && onRestoreDoc && (
                      <Tooltip title="Khôi phục tài liệu">
                        <Button
                          type="text"
                          size="small"
                          icon={<UndoOutlined style={{ color: '#16a34a', fontSize: 'var(--font-size-small)' }} />}
                          onClick={(e) => {
                            e.stopPropagation();
                            onRestoreDoc(doc);
                          }}
                          style={{ width: 22, height: 22, padding: 0 }}
                        />
                      </Tooltip>
                    )}
                    <Dropdown menu={{ items: getItemMenuItems(doc) ?? [] }} trigger={['click']}>
                      <span
                        role="button"
                        tabIndex={0}
                        onClick={(e) => e.stopPropagation()}
                        onKeyDown={(e) => e.stopPropagation()}
                        style={{
                          cursor: 'pointer',
                          padding: '0 4px',
                          color: 'var(--fg-secondary)',
                          fontSize: 'var(--font-size-small)',
                        }}
                      >
                        <MoreOutlined />
                      </span>
                    </Dropdown>
                  </div>
                </div>

                {isQuickNote && doc.entityType && (
                  <div style={{ marginTop: 2 }}>
                    <Tag color="purple" style={{ margin: 0, fontSize: 10, padding: '0 4px', lineHeight: '18px', maxWidth: '100%' }}>
                      {doc.entityType}: {entityNames?.get(`${doc.entityType}:${doc.entityId}`) || doc.entityId}
                    </Tag>
                  </div>
                )}

                {/* Snippet (2 lines max) */}
                <div
                  style={{
                    fontSize: 'var(--font-size-small)',
                    color: 'var(--fg-secondary)',
                    marginTop: 4,
                    lineHeight: '1.4',
                    display: '-webkit-box',
                    WebkitLineClamp: 2,
                    WebkitBoxOrient: 'vertical',
                    overflow: 'hidden',
                  }}
                >
                  {snippet}
                </div>

                {/* Footer metadata: Tags & Date */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    marginTop: 8,
                    fontSize: 'var(--font-size-xs)',
                    color: 'var(--fg-faint)',
                  }}
                >
                  <div style={{ display: 'flex', gap: 'var(--gap-4)', flexWrap: 'wrap', maxWidth: '70%' }}>
                    {doc.tags?.slice(0, 2).map((t) => (
                      <Tag key={t} style={{ margin: 0, fontSize: 10, padding: '0 4px', borderRadius: 4 }}>
                        #{t}
                      </Tag>
                    ))}
                    {(doc.tags?.length || 0) > 2 && (
                      <span style={{ fontSize: 10 }}>+{(doc.tags?.length || 0) - 2}</span>
                    )}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--gap-4)' }}>
                    <DocPublishBadge status={publishStatuses?.[doc.id]} compact={compactPublishBadges} />
                    <span>{new Date(doc.updatedAt).toLocaleDateString('vi-VN')}</span>
                  </div>
                </div>
              </div>
              </Dropdown>
            );
          })
        )}
      </div>
    </div>
  );
};
