import React from 'react';
import { Checkbox, Tag, Button, Tooltip, Dropdown, useMessage, Text } from '../ui';
import type { MenuProps } from 'antd';
import { CalendarOutlined, FolderOutlined, FlagOutlined, EyeInvisibleOutlined, CheckOutlined } from '../ui/icon';
import type { AlertNotificationItem } from '../../types/notifications';
import type { TaskPlannerDatabase } from '../../db';
import type { TaskStatus } from '../../types/models';
import { updateTaskStatus } from '../../db/repositories/taskRepo';
import { completeReminderAlert } from '../../db/repositories/notificationRepo';

export interface NotificationItemRowProps {
  item: AlertNotificationItem;
  onItemClick: (item: AlertNotificationItem) => void;
  onDismiss: (item: AlertNotificationItem) => void;
  db?: TaskPlannerDatabase | undefined;
}

export const NotificationItemRow: React.FC<NotificationItemRowProps> = ({
  item,
  onItemClick,
  onDismiss,
  db,
}) => {
  const message = useMessage();
  const handleToggleDone = async (e: { stopPropagation: () => void }) => {
    e.stopPropagation();
    if (!item.task) return;
    const nextStatus: TaskStatus = item.task.status === 'Done' ? 'Open' : 'Done';
    try {
      await updateTaskStatus(item.task.id, nextStatus, db);
      message.success('Đã cập nhật trạng thái');
    } catch {
      message.error('Không thể cập nhật trạng thái');
    }
  };

  const handleCompleteReminder = async (e: { stopPropagation: () => void }) => {
    e.stopPropagation();
    try {
      await completeReminderAlert(item.id, db);
      message.success('Đã hoàn thành nhắc nhở');
    } catch {
      message.error('Không thể hoàn thành nhắc nhở');
    }
  };

  const renderLeading = () => {
    if (item.category === 'reminder') {
      return (
        <Tooltip title="Đánh dấu đã xong nhắc nhở">
          <Button
            type="text"
            shape="circle"
            size="small"
            icon={<CheckOutlined style={{ color: 'var(--success)' }} />}
            onClick={handleCompleteReminder}
            aria-label={`Đã xong nhắc nhở ${item.title}`}
            style={{ width: 22, height: 22, minWidth: 22, padding: 0 }}
          />
        </Tooltip>
      );
    }
    if (item.entityType === 'task' && item.task) {
      return (
        <Checkbox
          checked={item.task.status === 'Done'}
          onChange={handleToggleDone}
          aria-label={`Đánh dấu hoàn thành cho ${item.task.name}`}
        />
      );
    }
    if (item.entityType === 'capacity') {
      return <CalendarOutlined style={{ color: 'var(--warning)', fontSize: 16 }} />;
    }
    if (item.entityType === 'cr') {
      return <FolderOutlined style={{ color: 'var(--accent)', fontSize: 16 }} />;
    }
    if (item.entityType === 'system') {
      return <FlagOutlined style={{ color: 'var(--accent)', fontSize: 16 }} />;
    }
    return null;
  };

  const renderTrailing = () => {
    if (item.entityType === 'capacity') {
      return (
        <Button
          type="link"
          size="small"
          onClick={(e) => {
            e.stopPropagation();
            onItemClick(item);
          }}
          style={{ padding: '0 4px' }}
        >
          Xem lịch
        </Button>
      );
    }

    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--gap-4)' }}>
        {item.category === 'reminder' && (
          <Tooltip title="Đánh dấu đã xong nhắc nhở">
            <Button
              type="text"
              size="small"
              icon={<CheckOutlined style={{ color: 'var(--success)' }} />}
              onClick={handleCompleteReminder}
              style={{ padding: '0 6px', color: 'var(--success)' }}
            >
              Đã xong
            </Button>
          </Tooltip>
        )}
        {item.canDismiss && (
          <Button
            type="text"
            size="small"
            icon={<EyeInvisibleOutlined />}
            onClick={(e) => {
              e.stopPropagation();
              onDismiss(item);
            }}
            style={{ padding: '0 4px', color: 'var(--fg-secondary)' }}
          >
            Bỏ qua
          </Button>
        )}
      </div>
    );
  };

  const menuItems: NonNullable<MenuProps['items']> = [
    {
      key: 'open',
      label: 'Mở chi tiết',
      onClick: (e) => { e.domEvent.stopPropagation(); onItemClick(item); },
    },
    ...(item.category === 'reminder'
      ? [{
          key: 'complete-reminder',
          label: 'Đã xong nhắc nhở',
          onClick: (e: Parameters<NonNullable<MenuProps['onClick']>>[0]) => { e.domEvent.stopPropagation(); void handleCompleteReminder(e.domEvent); },
        }]
      : item.task
        ? [{
            key: 'toggle',
            label: item.task.status === 'Done' ? 'Đánh dấu chưa xong' : 'Đánh dấu đã xong',
            onClick: (e: Parameters<NonNullable<MenuProps['onClick']>>[0]) => { e.domEvent.stopPropagation(); void handleToggleDone(e.domEvent); },
          }]
        : []),
    ...(item.canDismiss
      ? [{
          key: 'dismiss',
          label: 'Bỏ qua',
          onClick: (e: Parameters<NonNullable<MenuProps['onClick']>>[0]) => { e.domEvent.stopPropagation(); onDismiss(item); },
        }]
      : []),
  ];

  return (
    <Dropdown menu={{ items: menuItems }} trigger={['contextMenu']}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '10px 12px',
          borderBottom: '1px solid var(--border)',
          gap: 'var(--gap-12)',
          width: '100%',
          boxSizing: 'border-box',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 'var(--gap-10)', flex: 1, minWidth: 0 }}>
          <div style={{ marginTop: 2, flexShrink: 0 }}>{renderLeading()}</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--gap-2)', flex: 1, minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--gap-6)', flexWrap: 'wrap' }}>
              <Text
                strong
                ellipsis
                style={{
                  cursor: 'pointer',
                  color: item.task?.status === 'Done' ? undefined : 'var(--fg)',
                }}
                delete={item.task?.status === 'Done'}
                onClick={() => onItemClick(item)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onItemClick(item);
                }
                }}
                aria-label={`Chi tiết ${item.title}`}
              >
                {item.title}
              </Text>
              <Tag color={item.tagColor} style={{ margin: 0, fontSize: 'var(--font-size-xs)', lineHeight: '18px' }}>
                {item.tagLabel}
              </Tag>
            </div>
            {item.subtitle && (
              <Text
                type="secondary"
                ellipsis
                style={{ fontSize: 'var(--font-size-small)', lineHeight: 1.3 }}
              >
                {item.subtitle}
              </Text>
            )}
          </div>
        </div>
        <div style={{ flexShrink: 0 }}>{renderTrailing()}</div>
      </div>
    </Dropdown>
  );
};
