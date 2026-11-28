import React, { useMemo } from 'react';
import { Card, Badge, Button, Empty, List, Checkbox, Tag, Space, Dropdown, useMessage, EmptyImageSimple, ListItem, Text } from '../ui';
import { useTaskMenuItems } from '../../hooks/useTaskMenuItems';
import { useLiveQuery } from 'dexie-react-hooks';
import type { AttentionTaskItem } from '../../types/dashboard';
import type { Task, TaskPriority, TaskStatus } from '../../types/models';
import type { TaskPlannerDatabase } from '../../db';
import { updateTaskStatus } from '../../db/repositories/taskRepo';
import { InlineStatusTag } from '../tasks/InlineStatusTag';
import { formatMinutes } from '../../utils/time';

export interface AttentionTodayListProps {
  items: AttentionTaskItem[];
  onTaskClick: (taskId: string) => void;
  onViewAllTasks: () => void;
  db?: TaskPlannerDatabase;
  crMap?: Map<string, string>;
}

const PRIORITY_COLORS: Record<TaskPriority, string> = {
  Urgent: '#ff4d4f',
  High: '#fa8c16',
  Medium: 'var(--accent)',
  Low: 'var(--fg-secondary)',
};

const PRIORITY_LABELS: Record<TaskPriority, string> = {
  Urgent: 'Khẩn cấp',
  High: 'Cao',
  Medium: 'Trung bình',
  Low: 'Thấp',
};

export const AttentionTodayList: React.FC<AttentionTodayListProps> = ({
  items,
  onTaskClick,
  onViewAllTasks,
  db,
  crMap,
}) => {
  const message = useMessage();
  const { getTaskMenuItems, reminderModal, contextHolder } = useTaskMenuItems({
    db,
    onOpenDrawer: (id) => onTaskClick(id),
  });
  const changeRequests = useLiveQuery(
    async () => {
      if (!db) return [];
      return db.changeRequests.toArray();
    },
    [db],
    []
  );

  const internalCrMap = useMemo(() => {
    if (crMap) return crMap;
    return new Map<string, string>((changeRequests ?? []).map((cr) => [cr.id, cr.code || cr.name]));
  }, [changeRequests, crMap]);

  const handleToggleDone = async (task: Task) => {
    const nextStatus: TaskStatus = task.status === 'Done' ? 'Open' : 'Done';
    try {
      await updateTaskStatus(task.id, nextStatus, db);
      message.success({ content: 'Đã cập nhật trạng thái', duration: 1.5 });
    } catch {
      message.error({ content: 'Không thể cập nhật trạng thái', duration: 2 });
    }
  };

  return (
    <Card
      title={
        <Space size={8}>
          <span style={{ fontSize: 16, fontWeight: 600 }}>Tác vụ cần chú ý</span>
          <Badge
            count={items.length}
            overflowCount={99}
            style={{ backgroundColor: items.length > 0 ? 'var(--accent)' : '#d9d9d9' }}
          />
        </Space>
      }
      extra={
        <Button type="link" onClick={onViewAllTasks} style={{ padding: 0 }}>
          Xem tất cả tác vụ
        </Button>
      }
      data-testid="attention-today-card"
      styles={{ body: { padding: '8px 16px' } }}
    >
      <div
        data-testid="attention-list-body"
        style={{ maxHeight: 360, overflowY: 'auto' }}
      >
        {items.length === 0 ? (
          <Empty
            image={EmptyImageSimple}
            description="Tuyệt vời! Bạn không có tác vụ quá hạn, đến hạn hôm nay hay lịch phân bổ nào còn dở dang."
            style={{ padding: '32px 0' }}
          />
        ) : (
          <List
            dataSource={items}
            renderItem={(item) => (
              <Dropdown
                key={item.task.id}
                menu={{
                  items: [
                    {
                      key: 'open',
                      label: 'Mở chi tiết',
                      onClick: (e) => { e.domEvent.stopPropagation(); onTaskClick(item.task.id); },
                    },
                    {
                      key: 'toggle',
                      label: item.task.status === 'Done' ? 'Đánh dấu chưa xong' : 'Đánh dấu đã xong',
                      onClick: (e) => { e.domEvent.stopPropagation(); void handleToggleDone(item.task); },
                    },
                    ...getTaskMenuItems(item.task),
                  ],
                }}
                trigger={['contextMenu']}
              >
              <ListItem
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '10px 0',
                  gap: 'var(--gap-12)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--gap-10)', flex: 1, minWidth: 0 }}>
                  <Checkbox
                    checked={item.task.status === 'Done'}
                    onChange={() => handleToggleDone(item.task)}
                    aria-label={`Đánh dấu hoàn thành cho ${item.task.name}`}
                  />
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--gap-2)', flex: 1, minWidth: 0 }}>
                    <Text
                      ellipsis
                      delete={item.task.status === 'Done' || item.task.status === 'Cancelled'}
                      style={{
                        cursor: 'pointer',
                        fontWeight: 500,
                        color: item.task.status === 'Done' ? undefined : 'var(--accent)',
                      }}
                      onClick={() => onTaskClick(item.task.id)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onTaskClick(item.task.id);
                        }
                      }}
                      aria-label={`Mở chi tiết tác vụ ${item.task.name}`}
                    >
                      {item.task.name}
                    </Text>
                    {item.task.crId && internalCrMap.get(item.task.crId) && (
                      <Text
                        type="secondary"
                        ellipsis={{ tooltip: internalCrMap.get(item.task.crId) }}
                        style={{ fontSize: 'var(--font-size-xs)', lineHeight: 1.2 }}
                      >
                        {internalCrMap.get(item.task.crId)}
                      </Text>
                    )}
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--gap-4)', alignItems: 'center', marginTop: 2 }}>
                      {item.category === 'overdue' && (
                        <Tag color="error" style={{ margin: 0 }}>
                          Quá hạn {item.daysOverdue ?? 0} ngày
                        </Tag>
                      )}
                      {item.category === 'due-today' && (
                        <>
                          <Tag color="processing" style={{ margin: 0 }}>
                            Đến hạn hôm nay
                          </Tag>
                          {item.task.priority && (
                            <Tag
                              bordered={false}
                              style={{
                                color: PRIORITY_COLORS[item.task.priority],
                                backgroundColor: `color-mix(in srgb, ${PRIORITY_COLORS[item.task.priority]} 9%, transparent)`,
                                fontWeight: 600,
                                margin: 0,
                                fontSize: 'var(--font-size-xs)',
                              }}
                            >
                              {PRIORITY_LABELS[item.task.priority] || item.task.priority}
                            </Tag>
                          )}
                        </>
                      )}
                      {item.category === 'scheduled-today' && (
                        <Tag color="cyan" style={{ margin: 0 }}>
                          Lên lịch {formatMinutes(item.scheduledMinutes ?? 0)}
                        </Tag>
                      )}
                    </div>
                  </div>
                </div>
                <div style={{ flexShrink: 0 }}>
                  <InlineStatusTag
                    taskId={item.task.id}
                    status={item.task.status}
                    estimateMinutes={item.task.estimateMinutes}
                    db={db}
                  />
                </div>
              </ListItem>
              </Dropdown>
            )}
          />
        )}
      </div>
      {reminderModal}
      {contextHolder}
    </Card>
  );
};
