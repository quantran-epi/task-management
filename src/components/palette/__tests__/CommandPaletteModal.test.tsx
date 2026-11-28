// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ConfigProvider } from 'antd';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ThemeAppHolder } from '../../ui';
import { CommandPaletteModal } from '../CommandPaletteModal';
import { TaskPlannerDatabase } from '../../../db';
import type { Task } from '../../../types/models';

const QUERY = 'palettematch';

describe('CommandPaletteModal results', () => {
  let db: TaskPlannerDatabase;

  const makeTask = (index: number): Task => {
    const now = new Date().toISOString();
    return {
      // Dexie toArray() trả theo primary key; id tăng dần để cửa sổ ảo có thứ tự xác định.
      id: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
      crId: 'cr-fixed-id',
      name: `${QUERY} tác vụ ${index}`,
      status: 'Open',
      progress: 0,
      priority: 'Medium',
      estimateMinutes: 60,
      createdAt: now,
      updatedAt: now,
    };
  };

  const renderModal = (overrides: Partial<React.ComponentProps<typeof CommandPaletteModal>> = {}) =>
    render(
      <ConfigProvider>
        <ThemeAppHolder>
          <CommandPaletteModal
            open
            onClose={vi.fn()}
            onNavigate={vi.fn()}
            db={db}
            {...overrides}
          />
        </ThemeAppHolder>
      </ConfigProvider>
    );

  beforeEach(() => {
    db = new TaskPlannerDatabase(`TestDB_CommandPalette_${Math.random()}`);
  });

  afterEach(async () => {
    cleanup();
    await db.delete();
  });

  it('không map mọi kết quả ra DOM (VirtualizedList)', async () => {
    const tasks = Array.from({ length: 40 }, (_, index) => makeTask(index));
    await db.tasks.bulkAdd(tasks);
    renderModal();

    const input = screen.getByPlaceholderText(/Tìm công việc/);
    fireEvent.change(input, { target: { value: QUERY } });

    await waitFor(() => {
      expect(screen.getByText(new RegExp(`${QUERY} tác vụ 0`))).toBeDefined();
    });

    const results = document.querySelector('[role="listbox"][aria-label="Kết quả tìm kiếm lệnh"]');
    expect(results).not.toBeNull();
    // 41 kết quả gồm cả quick-create; jsdom fallback của VirtualizedList chỉ render tối đa 25.
    expect(results!.querySelectorAll('[data-index]').length).toBeLessThan(41);
    expect(screen.queryByText(new RegExp(`${QUERY} tác vụ 39`))).toBeNull();
  });

  it('ArrowDown/ArrowUp + Enter vẫn chọn đúng item', async () => {
    const onNavigate = vi.fn();
    const onClose = vi.fn();
    await db.tasks.bulkAdd([makeTask(0), makeTask(1)]);
    renderModal({ onNavigate, onClose });

    const input = screen.getByPlaceholderText(/Tìm công việc/);
    fireEvent.change(input, { target: { value: QUERY } });
    await waitFor(() => {
      expect(screen.getByText(new RegExp(`${QUERY} tác vụ 0`))).toBeDefined();
    });

    // item đầu là quick-create; ArrowDown chọn task đầu, Enter mở insight task đó.
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onNavigate).toHaveBeenCalledWith('insight', {
      type: 'task',
      id: expect.any(String),
    });
    expect(onClose).toHaveBeenCalled();

    onNavigate.mockClear();
    onClose.mockClear();
    renderModal({ onNavigate, onClose });
    const input2 = screen.getAllByPlaceholderText(/Tìm công việc/).at(-1)!;
    fireEvent.change(input2, { target: { value: QUERY } });
    await waitFor(() => {
      expect(screen.getAllByText(new RegExp(`${QUERY} tác vụ 0`)).length).toBeGreaterThan(0);
    });
    // ArrowUp từ index 0 quay về item cuối (quick-create), Enter không navigate insight.
    fireEvent.keyDown(input2, { key: 'ArrowUp' });
    fireEvent.keyDown(input2, { key: 'Enter' });
    expect(onNavigate).not.toHaveBeenCalled();
  });

  it('empty state giữ nguyên thông điệp', async () => {
    renderModal();
    const input = screen.getByPlaceholderText(/Tìm công việc/);
    // Global query luôn có item "Tạo công việc"; empty state chỉ xảy ra khi prefix @ không có task.
    fireEvent.change(input, { target: { value: '@ khong-co-task-nao-ca' } });
    await waitFor(() => {
      expect(screen.getByText('Không tìm thấy kết quả phù hợp')).toBeDefined();
    });
  });

  it('prefix @ và > lọc đúng category', async () => {
    await db.tasks.bulkAdd([makeTask(0)]);
    renderModal();

    const input = screen.getByPlaceholderText(/Tìm công việc/);
    fireEvent.change(input, { target: { value: `@ ${QUERY}` } });
    await waitFor(() => {
      expect(screen.getByText(new RegExp(`${QUERY} tác vụ 0`))).toBeDefined();
    });
    const results = document.querySelector('[role="listbox"][aria-label="Kết quả tìm kiếm lệnh"]');
    expect(results?.textContent).not.toContain('Tạo công việc:');

    fireEvent.change(input, { target: { value: '> planner' } });
    await waitFor(() => {
      expect(screen.getByText(/Lập kế hoạch tuần/)).toBeDefined();
    });
    expect(screen.queryByText(new RegExp(`${QUERY} tác vụ 0`))).toBeNull();
  });
});
