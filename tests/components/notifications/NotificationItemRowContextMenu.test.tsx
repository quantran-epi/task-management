import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { NotificationItemRow } from '../../../src/components/notifications/NotificationItemRow';
import type { AlertNotificationItem } from '../../../src/types/notifications';
import type { Task } from '../../../src/types/models';
import * as taskRepo from '../../../src/db/repositories/taskRepo';
import * as notificationRepo from '../../../src/db/repositories/notificationRepo';

vi.mock('../../../src/db/repositories/taskRepo', () => ({ updateTaskStatus: vi.fn().mockResolvedValue({}) }));
vi.mock('../../../src/db/repositories/notificationRepo', () => ({ completeReminderAlert: vi.fn().mockResolvedValue({}) }));

const NOW = '2026-09-20T00:00:00Z';
const task: Task = {
  id: 'task-1',
  crId: 'cr-1',
  name: 'Nhiệm vụ kiểm thử',
  status: 'Open',
  priority: 'High',
  progress: 0,
  estimateMinutes: 60,
  createdAt: NOW,
  updatedAt: NOW,
};

function item(overrides: Partial<AlertNotificationItem> = {}): AlertNotificationItem {
  return {
    id: 'overdue:task:task-1',
    category: 'overdue',
    title: 'Nhiệm vụ kiểm thử',
    subtitle: 'Hạn: 2026-09-20',
    tagColor: 'error',
    tagLabel: 'Quá hạn',
    entityType: 'task',
    entityId: 'task-1',
    canDismiss: true,
    priorityOrder: 1,
    task,
    ...overrides,
  };
}

describe('NotificationItemRow context menu', () => {
  beforeEach(() => vi.clearAllMocks());

  it('opens detail on menu click and toggles task status through the existing repo', async () => {
    const onItemClick = vi.fn();
    const onDismiss = vi.fn();
    render(<NotificationItemRow item={item()} onItemClick={onItemClick} onDismiss={onDismiss} />);

    fireEvent.contextMenu(screen.getByText('Nhiệm vụ kiểm thử'), { clientX: 100, clientY: 120 });
    expect(screen.getByText('Mở chi tiết')).toBeInTheDocument();
    expect(screen.getByText('Đánh dấu đã xong')).toBeInTheDocument();
    expect(screen.getAllByText('Bỏ qua').length).toBeGreaterThan(1);

    fireEvent.click(screen.getByText('Mở chi tiết'));
    expect(onItemClick).toHaveBeenCalledTimes(1);
    expect(onDismiss).not.toHaveBeenCalled();

    fireEvent.contextMenu(screen.getByText('Nhiệm vụ kiểm thử'), { clientX: 100, clientY: 120 });
    fireEvent.click(screen.getByText('Đánh dấu đã xong'));
    await waitFor(() => expect(taskRepo.updateTaskStatus).toHaveBeenCalledWith('task-1', 'Done', undefined));
  });

  it('takes reminder action even when reminder carries a task payload', async () => {
    const reminder = item({
      id: 'reminder:task:task-1',
      category: 'reminder',
      title: 'Nhắc nhở có task',
      tagColor: 'gold',
      tagLabel: 'Nhắc nhở',
      task,
    });
    render(<NotificationItemRow item={reminder} onItemClick={vi.fn()} onDismiss={vi.fn()} />);
    fireEvent.contextMenu(screen.getByText('Nhắc nhở có task'), { clientX: 100, clientY: 120 });
    expect(screen.getByText('Đã xong nhắc nhở')).toBeInTheDocument();
    expect(screen.queryByText('Đánh dấu đã xong')).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('Đã xong nhắc nhở'));
    await waitFor(() => expect(notificationRepo.completeReminderAlert).toHaveBeenCalledWith(reminder.id, undefined));
    expect(taskRepo.updateTaskStatus).not.toHaveBeenCalled();
  });

  it('marks reminder done and hides dismiss for non-dismissible capacity alerts', async () => {
    const onDismiss = vi.fn();
    const reminder = item({
      id: 'reminder:task:task-3',
      category: 'reminder',
      title: 'Nhắc nhở kiểm tra tiến độ',
      tagColor: 'gold',
      tagLabel: 'Nhắc nhở',
      canDismiss: true,
      task: undefined,
    });
    const { unmount } = render(<NotificationItemRow item={reminder} onItemClick={vi.fn()} onDismiss={onDismiss} />);
    fireEvent.contextMenu(screen.getByText('Nhắc nhở kiểm tra tiến độ'), { clientX: 100, clientY: 120 });
    expect(screen.getByText('Đã xong nhắc nhở')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Đã xong nhắc nhở'));
    await waitFor(() => expect(notificationRepo.completeReminderAlert).toHaveBeenCalledWith(reminder.id, undefined));
    unmount();

    const capacity = item({
      id: 'overload:date:2026-09-29',
      category: 'overload',
      entityType: 'capacity',
      title: 'Quá tải ngày 2026-09-29',
      tagColor: 'warning',
      tagLabel: 'Vượt 2h',
      canDismiss: false,
      task: undefined,
    });
    render(<NotificationItemRow item={capacity} onItemClick={vi.fn()} onDismiss={onDismiss} />);
    fireEvent.contextMenu(screen.getByText('Quá tải ngày 2026-09-29'), { clientX: 100, clientY: 120 });
    expect(screen.getByText('Mở chi tiết')).toBeInTheDocument();
    expect(screen.queryByText('Bỏ qua')).not.toBeInTheDocument();
    expect(screen.queryByText('Đã xong nhắc nhở')).not.toBeInTheDocument();
    expect(screen.queryByText('Đánh dấu đã xong')).not.toBeInTheDocument();
  });
});
