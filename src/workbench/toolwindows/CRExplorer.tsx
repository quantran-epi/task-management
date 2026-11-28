import React, { useCallback, useMemo, useState } from 'react';
import { Tree, SearchInput, Button, Empty, Tag, Typography, Dropdown, Modal, Input, useMessage, useTaskMateModal } from '../../components/ui';
import type { MenuProps } from 'antd';
import { InboxOutlined, PlusOutlined, ThunderboltOutlined, ToolOutlined, BugOutlined, FolderOutlined, FolderOpenOutlined, FileTextOutlined, ExportOutlined, EditOutlined, DeleteOutlined, CloudServerOutlined, CodeOutlined, RocketOutlined, FlagOutlined } from '../../components/ui/icon';
import { useLiveQuery } from 'dexie-react-hooks';
import { db as defaultDb, type TaskPlannerDatabase } from '../../db';
import {
  getAllChangeRequests,
  createChangeRequest,
  updateChangeRequest,
  deleteChangeRequest,
} from '../../db/repositories/changeRequestRepo';
import { getAllSystems } from '../../db/repositories/systemRepo';
import { useSystemActions } from '../hooks/useSystemActions';
import { useTaskMenuItems } from '../../hooks/useTaskMenuItems';
import { useLayoutStore } from '../store/layoutStore';
import { ChangeRequestModal } from '../../components/changeRequests/ChangeRequestModal';
import { TaskDrawer } from '../../components/tasks/TaskDrawer';
import type { DataNode } from 'antd/es/tree';
import type { ChangeRequest, CrMilestone, CrStatus, CrType, Task } from '../../types/models';
import { deleteCrMilestoneWithCascade, updateCrMilestone } from '../../db/repositories/crMilestoneRepo';
import { foldForSearch, searchIncludes } from '../../utils/searchText';

export interface CRExplorerProps {
  db?: TaskPlannerDatabase | undefined;
  onSelectChangeRequest?: ((changeRequestId: string | null) => void) | undefined;
}

export const UNGROUPED_MILESTONE_KEY = 'ungrouped';

export const CR_TYPE_ICON: Record<CrType, React.ReactNode> = {
  NEW_FEATURE: <ThunderboltOutlined style={{ color: 'var(--accent)' }} />,
  ENHANCEMENT: <ToolOutlined style={{ color: '#52c41a' }} />,
  BUGFIX: <BugOutlined style={{ color: '#faad14' }} />,
};

export const CR_FOLDER_COLOR: Record<CrType, string> = {
  NEW_FEATURE: '#e11d48',
  ENHANCEMENT: '#f43f5e',
  BUGFIX: '#dc2626',
};

const STATUS_TAG_COLORS: Record<CrStatus, string> = {
  Open: 'default',
  Pending: 'gold',
  'In Progress': 'processing',
  Done: 'success',
  Cancelled: 'default',
};

const MUTED_ROW_STYLE: React.CSSProperties = {
  fontSize: 'var(--font-size-small)',
  color: 'var(--fg-subtle, #8c8f9c)',
  fontStyle: 'normal',
};

function MutedRow({ label }: { label: string }) {
  return <span style={MUTED_ROW_STYLE}>{label}</span>;
}

function TaskLeafTitle({ task, ...rest }: { task: Task } & React.HTMLAttributes<HTMLSpanElement>) {
  return (
    <span {...rest} style={{ display: 'inline-flex', alignItems: 'center', width: '100%', minWidth: 0, gap: 'var(--gap-6)' }}>
      <Typography.Text ellipsis style={{ flex: 1, minWidth: 0, fontSize: 'var(--font-size-ui)', lineHeight: 1.2 }}>
        {task.name}
      </Typography.Text>
    </span>
  );
}

export function CRExplorer({ db = defaultDb, onSelectChangeRequest }: CRExplorerProps) {
  const { modal, contextHolder } = useTaskMateModal();
  const message = useMessage();
  const [searchQuery, setSearchQuery] = useState('');
  const [crModalOpen, setCrModalOpen] = useState(false);
  const [crModalTargets, setCrModalTargets] = useState<Array<{ systemId: string }>>([]);
  const [editingCR, setEditingCR] = useState<ChangeRequest | null>(null);
  const [expandedKeys, setExpandedKeys] = useState<React.Key[]>([]);
  const [drawerTaskId, setDrawerTaskId] = useState<string | null>(null);
  const [editingMilestone, setEditingMilestone] = useState<CrMilestone | null>(null);
  const [milestoneName, setMilestoneName] = useState('');

  const openTab = useLayoutStore((s) => s.openTab);
  const { openGit, openTerminal, disabledReason } = useSystemActions();

  const changeRequests = useLiveQuery(() => getAllChangeRequests(db), [db]) ?? [];
  const tasks = useLiveQuery(() => db.tasks.toArray(), [db]) ?? [];
  const milestones = useLiveQuery(() => db.crMilestones.toArray(), [db]) ?? [];
  const systems = useLiveQuery(() => getAllSystems(db), [db]) ?? [];
  const systemMap = useMemo(() => new Map(systems.map((s) => [s.id, s])), [systems]);
  const milestoneMap = useMemo(() => new Map(milestones.map((m) => [m.id, m])), [milestones]);

  const crKeys = useMemo(() => changeRequests.map((cr) => `cr:${cr.id}`), [changeRequests]);

  const openCrDetail = (cr: ChangeRequest) => {
    onSelectChangeRequest?.(cr.id);
    openTab({
      id: `cr-${cr.id}`,
      title: cr.code || cr.name,
      viewType: 'cr_detail',
      closable: true,
      params: { changeRequestId: cr.id },
    });
  };

  const openTaskInsight = useCallback((task: Task) => {
    openTab({
      id: `task-${task.id}`,
      title: task.name,
      viewType: 'insight',
      closable: true,
      params: { itemType: 'task', itemId: task.id },
    });
  }, [openTab]);

  const openMilestoneDetail = useCallback((milestone: CrMilestone) => {
    openTab({
      id: `cr-milestone-${milestone.id}`,
      title: milestone.name,
      viewType: 'cr_milestone_detail',
      closable: true,
      params: { milestoneId: milestone.id },
    });
  }, [openTab]);

  const getMilestoneMenu = useCallback(
    (milestone: CrMilestone): NonNullable<MenuProps['items']> => [
      {
        key: 'open-detail',
        icon: <ExportOutlined style={{ color: 'var(--accent, #3871e1)' }} />,
        label: 'Xem chi tiết mốc',
        onClick: () => openMilestoneDetail(milestone),
      },
      {
        key: 'rename',
        icon: <EditOutlined />,
        label: 'Đổi tên',
        onClick: () => {
          setEditingMilestone(milestone);
          setMilestoneName(milestone.name);
        },
      },
      {
        key: 'delete',
        icon: <DeleteOutlined style={{ color: 'var(--danger, #c54e58)' }} />,
        danger: true,
        label: 'Xóa mốc',
        onClick: () => {
          modal.confirm({
            title: `Xóa mốc «${milestone.name}»?`,
            content: 'Tác vụ trong mốc chuyển về «Chưa gán mốc»; tác vụ và ghi chú vẫn được giữ lại.',
            okText: 'Xóa',
            okType: 'danger',
            cancelText: 'Hủy',
            onOk: async () => {
              try {
                await deleteCrMilestoneWithCascade(milestone.id, db);
                message.success('Đã xóa mốc');
              } catch {
                message.error('Không thể xóa mốc');
              }
            },
          });
        },
      },
    ],
    [db, message, modal, openMilestoneDetail]
  );

  const saveMilestoneName = async () => {
    if (!editingMilestone) return;
    const trimmed = milestoneName.trim();
    if (!trimmed) {
      message.error('Nhập tên mốc');
      return;
    }
    try {
      await updateCrMilestone(editingMilestone.id, { name: trimmed }, db);
      message.success('Đã đổi tên mốc');
      setEditingMilestone(null);
    } catch {
      message.error('Không thể đổi tên mốc');
    }
  };

  const { getTaskMenuItems, reminderModal, contextHolder: taskMenuContextHolder } = useTaskMenuItems({
    db,
    onOpenDrawer: setDrawerTaskId,
  });

  const getExplorerTaskMenuItems = useCallback(
    (task: Task): NonNullable<MenuProps['items']> => [
      {
        key: 'open-detail',
        icon: <ExportOutlined style={{ color: 'var(--accent, #3871e1)' }} />,
        label: 'Xem chi tiết',
        onClick: () => openTaskInsight(task),
      },
      ...getTaskMenuItems(task),
    ],
    [getTaskMenuItems, openTaskInsight]
  );

  const systemActionItems = (cr: ChangeRequest): NonNullable<MenuProps['items']> => {
    const targets = cr.targets
      .map((t) => ({ target: t, system: systemMap.get(t.systemId) }))
      .filter((entry) => entry.system);
    if (targets.length === 0) return [];

    const makeAction = (kind: 'git' | 'terminal'): MenuProps['items'] => {
      const open = kind === 'git' ? openGit : openTerminal;
      const label = kind === 'git' ? 'Mở Git' : 'Mở Terminal';
      const icon = kind === 'git' ? <CloudServerOutlined /> : <CodeOutlined />;
      if (targets.length === 1) {
        const system = targets[0]!.system!;
        const reason = disabledReason(system);
        return [{
          key: `open-${kind}`,
          icon,
          label,
          disabled: !!reason,
          ...(reason ? { title: reason } : {}),
          onClick: () => open(system),
        }];
      }
      return [{
        key: `open-${kind}`,
        icon,
        label,
        children: targets.map(({ system: maybeSystem }) => {
          const system = maybeSystem!;
          const reason = disabledReason(system);
          return {
            key: `${kind}:${system.id}`,
            label: `${system.code} — ${system.name}`,
            disabled: !!reason,
            ...(reason ? { title: reason } : {}),
            onClick: () => open(system),
          };
        }),
      }];
    };

    return [...(makeAction('git') ?? []), ...(makeAction('terminal') ?? [])];
  };

  const getCrMenu = (cr: ChangeRequest): MenuProps['items'] => [
    {
      key: 'open-detail',
      icon: <ExportOutlined style={{ color: 'var(--accent, #3871e1)' }} />,
      label: 'Mở CR Detail',
      onClick: () => openCrDetail(cr),
    },
    {
      key: 'create-cr',
      icon: <RocketOutlined style={{ color: 'var(--accent, #3871e1)' }} />,
      label: 'Tạo CR',
      onClick: () => {
        setEditingCR(null);
        setCrModalTargets(cr.targets);
        setCrModalOpen(true);
      },
    },
    ...(systemActionItems(cr) ?? []),
    {
      key: 'edit',
      icon: <EditOutlined />,
      label: 'Sửa',
      onClick: () => {
        setEditingCR(cr);
        setCrModalTargets(cr.targets);
        setCrModalOpen(true);
      },
    },
    { type: 'divider' },
    {
      key: 'delete',
      icon: <DeleteOutlined style={{ color: 'var(--danger, #c54e58)' }} />,
      danger: true,
      label: 'Xóa',
      onClick: () => {
        modal.confirm({
          title: `Xóa Change Request '${cr.code || cr.name}'?`,
          content: 'Toàn bộ tác vụ con liên quan sẽ bị xóa vĩnh viễn.',
          okText: 'Xóa vĩnh viễn',
          okType: 'danger',
          cancelText: 'Hủy',
          onOk: async () => {
            try {
              await deleteChangeRequest(cr.id, db);
              message.success('Đã xóa Change Request');
            } catch {
              message.error('Không thể xóa Change Request');
            }
          },
        });
      },
    },
  ];

  const treeData = useMemo<DataNode[]>(() => {
    const q = foldForSearch(searchQuery);
    const matches = (value: string | undefined) => Boolean(q) && Boolean(value) && searchIncludes(value!, q);
    const taskNode = (task: Task): DataNode => ({
      key: `task:${task.id}`,
      title: (
        <Dropdown menu={{ items: getExplorerTaskMenuItems(task) }} trigger={['contextMenu']}>
          <TaskLeafTitle task={task} />
        </Dropdown>
      ),
      icon: <FileTextOutlined style={{ color: 'var(--fg-muted, #6c707e)' }} />,
      isLeaf: true,
    });

    return changeRequests
      .map((cr) => {
        const crTasks = tasks.filter((t) => t.crId === cr.id);
        const crMatches = !q || matches(cr.name) || matches(cr.code);
        const visibleTasks = crMatches ? crTasks : crTasks.filter((t) => matches(t.name));
        if (!crMatches && visibleTasks.length === 0) return null;

        const crMilestones = milestones.filter((m) => m.crId === cr.id);
        const validMilestoneIds = new Set(crMilestones.map((m) => m.id));
        // Stale milestoneId (deleted milestone or moved CR) falls into the ungrouped bucket,
        // matching taskRepo's invariant repair on reload.
        const ungroupedTasks = visibleTasks.filter((t) => !t.milestoneId || !validMilestoneIds.has(t.milestoneId));

        const milestoneNodes: DataNode[] = crMilestones
          .map((milestone) => {
            const groupTasks = visibleTasks.filter((t) => t.milestoneId === milestone.id);
            if (!crMatches && groupTasks.length === 0 && !matches(milestone.name)) return null;
            return {
              key: `milestone:${milestone.id}`,
              title: (
                <Dropdown menu={{ items: getMilestoneMenu(milestone) ?? [] }} trigger={['contextMenu']}>
                  <span
                    data-testid={`cr-explorer-node-milestone-${milestone.id}`}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 'var(--gap-6)', minWidth: 0, flex: 1 }}
                  >
                    <Typography.Text ellipsis style={{ flex: 1, minWidth: 0, fontSize: 'var(--font-size-ui)', lineHeight: 1.2 }}>
                      {milestone.name}
                    </Typography.Text>
                    {milestone.targetDate && (
                      <span style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--font-size-small)', color: 'var(--fg-muted, #6c707e)' }}>
                        {milestone.targetDate}
                      </span>
                    )}
                    <span style={{ fontSize: 'var(--font-size-small)', color: 'var(--fg-muted, #6c707e)' }}>{groupTasks.length}</span>
                  </span>
                </Dropdown>
              ),
              icon: <FlagOutlined style={{ color: 'var(--accent, #3871e1)' }} />,
              children: groupTasks.length > 0
                ? groupTasks.map(taskNode)
                : [{ key: `empty-milestone:${milestone.id}`, title: <MutedRow label="Chưa có tác vụ" />, isLeaf: true, selectable: false }],
            };
          })
          .filter(Boolean) as DataNode[];

        if (ungroupedTasks.length > 0) {
          milestoneNodes.push({
            key: `milestone:${UNGROUPED_MILESTONE_KEY}:${cr.id}`,
            title: <MutedRow label="Chưa gán mốc" />,
            icon: <InboxOutlined style={{ color: 'var(--fg-muted, #6c707e)' }} />,
            children: ungroupedTasks.map(taskNode),
          });
        }

        const children: DataNode[] = milestoneNodes.length > 0
          ? milestoneNodes
          : visibleTasks.length > 0
            ? visibleTasks.map(taskNode) // CR with no milestones keeps the current flat layout.
            : [{ key: `empty-tasks:${cr.id}`, title: <MutedRow label="Chưa có tác vụ" />, isLeaf: true, selectable: false }];

        return {
          key: `cr:${cr.id}`,
          title: (
            <Dropdown menu={{ items: getCrMenu(cr) ?? [] }} trigger={['contextMenu']}>
              <div style={{ display: 'inline-flex', alignItems: 'center', width: '100%', minWidth: 0, gap: 'var(--gap-6)' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 'var(--gap-6)', minWidth: 0, flex: 1 }}>
                  {cr.code && (
                    <Tag
                      color="blue"
                      style={{ margin: 0, padding: '0 4px', fontSize: 'var(--font-size-small)', lineHeight: '16px', fontFamily: "'JetBrains Mono', monospace" }}
                    >
                      {cr.code}
                    </Tag>
                  )}
                  <Typography.Text ellipsis strong style={{ fontSize: 'var(--font-size-ui)', lineHeight: 1.2 }}>
                    {cr.name}
                  </Typography.Text>
                </span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 'var(--gap-4)', flexShrink: 0 }}>
                  <Tag color={STATUS_TAG_COLORS[cr.status] || 'default'} style={{ margin: 0, fontSize: 'var(--font-size-small)', lineHeight: '16px' }}>
                    {cr.status}
                  </Tag>
                  <span style={{ fontSize: 'var(--font-size-small)', color: 'var(--fg-muted, #6c707e)' }}>{crTasks.length}</span>
                </span>
              </div>
            </Dropdown>
          ),
          icon: ({ expanded }: { expanded?: boolean }) => {
            const color = CR_FOLDER_COLOR[cr.type] || '#e11d48';
            return expanded ? (
              <FolderOpenOutlined style={{ color }} />
            ) : (
              <FolderOutlined style={{ color }} />
            );
          },
          children,
        };
      })
      .filter(Boolean) as DataNode[];
  }, [changeRequests, tasks, milestones, searchQuery, systemMap, getExplorerTaskMenuItems, getMilestoneMenu]);

  const handleSelect = (selectedKeys: React.Key[]) => {
    const key = selectedKeys[0]?.toString();
    if (!key) return;

    if (key.startsWith('cr:')) {
      const cr = changeRequests.find((c) => c.id === key.slice(3));
      if (cr) openCrDetail(cr);
      return;
    }
    if (key.startsWith('milestone:')) {
      const [, id] = key.split(':');
      const milestone = id ? milestoneMap.get(id) : undefined;
      if (milestone) openMilestoneDetail(milestone);
      return;
    }
    if (key.startsWith('task:')) {
      const task = tasks.find((t) => t.id === key.slice(5));
      if (task) openTaskInsight(task);
    }
  };

  // Collapse-aware search: reveal CR + milestone parents when a nested task/name matches.
  const searchKeys = useMemo(() => {
    if (!searchQuery.trim()) return null;
    const keys = [...crKeys];
    for (const node of treeData) {
      for (const child of node.children ?? []) {
        keys.push(String(child.key));
        for (const grandChild of child.children ?? []) keys.push(String(grandChild.key));
      }
    }
    return keys;
  }, [searchQuery, treeData, crKeys]);

  const effectiveExpandedKeys = searchKeys ?? expandedKeys;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
      {contextHolder}
      {taskMenuContextHolder}
      {reminderModal}
      {/* Header strip */}
      <div
        style={{
          padding: 8,
          borderBottom: '1px solid var(--border, #e9eaee)',
          display: 'flex',
          alignItems: 'center',
          gap: 'var(--gap-6)',
        }}
      >
        <SearchInput
          placeholder="Lọc CR, tác vụ..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          style={{ flex: 1 }}
        />
        <Button
          type="primary"
          size="small"
          icon={<PlusOutlined />}
          onClick={() => {
            setEditingCR(null);
            setCrModalTargets([]);
            setCrModalOpen(true);
          }}
          data-testid="cr-explorer-btn-new-cr"
          style={{ height: 24, padding: '0 8px', fontSize: 'var(--font-size-small)' }}
        >
          Tạo CR
        </Button>
      </div>

      {/* Tree */}
      <div style={{ flex: 1, minHeight: 0, overflow: 'auto', padding: '4px 6px' }}>
        {treeData.length > 0 ? (
          <Tree
            motion={false as any}
            showIcon
            blockNode
            treeData={treeData}
            expandedKeys={effectiveExpandedKeys}
            onExpand={(keys) => setExpandedKeys(keys)}
            onSelect={handleSelect}
            style={{ background: 'transparent', fontSize: 'var(--font-size-ui)' }}
          />
        ) : (
          <Empty
            image={<InboxOutlined style={{ fontSize: 28, color: 'var(--fg-muted, #6c707e)' }} />}
            description={
              <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--gap-4)' }}>
                <span style={{ fontSize: 16, fontWeight: 600 }}>Chưa có Change Request nào</span>
                <span style={{ fontSize: 'var(--font-size-small)', color: 'var(--fg-muted, #6c707e)' }}>
                  Tạo CR đầu tiên để bắt đầu.
                </span>
              </div>
            }
            style={{ marginTop: 24 }}
          >
            <Button
              type="primary"
              size="small"
              icon={<PlusOutlined />}
              onClick={() => {
                setEditingCR(null);
                setCrModalTargets([]);
                setCrModalOpen(true);
              }}
            >
              Tạo Change Request
            </Button>
          </Empty>
        )}
      </div>

      <ChangeRequestModal
        open={crModalOpen}
        changeRequest={editingCR}
        initialTargets={crModalTargets}
        onClose={() => setCrModalOpen(false)}
        onSave={async (values) => {
          if (editingCR) {
            await updateChangeRequest(editingCR.id, values as any, db);
            message.success('Đã cập nhật Change Request');
          } else {
            await createChangeRequest(values as any, db);
            message.success('Đã tạo Change Request mới');
          }
          setCrModalOpen(false);
        }}
        db={db}
      />

      <TaskDrawer
        taskId={drawerTaskId}
        open={drawerTaskId !== null}
        onClose={() => setDrawerTaskId(null)}
        db={db}
      />

      <Modal
        title="Đổi tên mốc"
        open={editingMilestone !== null}
        onCancel={() => setEditingMilestone(null)}
        onOk={() => void saveMilestoneName()}
        okText="Lưu"
        cancelText="Hủy"
        destroyOnClose
      >
        <Input
          autoFocus
          data-testid="cr-explorer-milestone-rename-input"
          value={milestoneName}
          maxLength={120}
          onChange={(e) => setMilestoneName(e.target.value)}
          onPressEnter={() => void saveMilestoneName()}
        />
      </Modal>
    </div>
  );
}

export default CRExplorer;
