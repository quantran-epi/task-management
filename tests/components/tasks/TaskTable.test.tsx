import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { TaskPlannerDatabase } from '../../../src/db';
import type { ChangeRequest, System, Task } from '../../../src/types/models';
import {
  DEFAULT_VISIBLE_COLUMNS,
  STORAGE_COLUMNS_KEY,
  TaskColumnCustomization,
  TaskTable,
} from '../../../src/components/tasks/TaskTable';

// Mock TimerContext
vi.mock('../../../src/hooks/useTimer', () => ({
  useTimer: () => ({
    getTimerForTask: () => null,
    getElapsedSeconds: () => 0,
    startTimer: vi.fn(),
    pauseTimer: vi.fn(),
    finishTimer: vi.fn(),
  }),
}));

describe('TaskTable', () => {
  let testDb: TaskPlannerDatabase;

  const mockChangeRequests: ChangeRequest[] = [
    {
      id: 'cr-1',
      code: 'CR-2026-001',
      name: 'CR 1',
      status: 'In Progress',
      type: 'ENHANCEMENT',
      targets: [{ systemId: 'sys-1' }],
      createdAt: '2026-09-01T00:00:00Z',
      updatedAt: '2026-09-01T00:00:00Z',
    },
  ];

  const mockSystems: System[] = [
    {
      id: 'sys-1',
      name: 'Payments API',
      code: 'PAY-API',
      parentId: null,
      type: 'SERVICE',
      createdAt: '2026-09-01T00:00:00Z',
      updatedAt: '2026-09-01T00:00:00Z',
    },
  ];

  const mockTasks: Task[] = [
    {
      id: 'task-1',
      name: 'Alpha Task',
      status: 'Open',
      priority: 'Low',
      progress: 0,
      estimateMinutes: 60,
      deadline: '2026-10-01',
      crId: 'cr-1',
      systemId: 'sys-1',
      createdAt: '2026-09-01T00:00:00Z',
      updatedAt: '2026-09-01T00:00:00Z',
      notes: 'Private note body',
    },
    {
      id: 'task-pending',
      name: 'Pending Task',
      status: 'Pending',
      priority: 'Medium',
      progress: 0,
      estimateMinutes: 45,
      deadline: '2026-09-29',
      crId: 'cr-1',
      systemId: 'sys-1',
      createdAt: '2026-09-01T00:00:00Z',
      updatedAt: '2026-09-01T00:00:00Z',
    },
    {
      id: 'task-2',
      name: 'Beta Task',
      status: 'In Progress',
      priority: 'Urgent',
      progress: 50,
      estimateMinutes: 120,
      deadline: '2026-09-30',
      crId: 'cr-1',
      systemId: 'sys-1',
      createdAt: '2026-09-01T00:00:00Z',
      updatedAt: '2026-09-01T00:00:00Z',
    },
    {
      id: 'task-3',
      name: 'Gamma Task',
      status: 'Done',
      priority: 'High',
      progress: 100,
      estimateMinutes: 30,
      deadline: '2026-09-25',
      crId: 'cr-1',
      systemId: 'sys-1',
      createdAt: '2026-09-01T00:00:00Z',
      updatedAt: '2026-09-01T00:00:00Z',
    },
  ];

  beforeEach(async () => {
    localStorage.clear();
    testDb = new TaskPlannerDatabase(`test-task-table-${Math.random()}`);
    await testDb.open();
    vi.clearAllMocks();
  });

  it('renders default columns and task rows', () => {
    render(
      <TaskTable
        tasks={mockTasks}
        changeRequests={mockChangeRequests}
        systems={mockSystems}
        selectedRowKeys={[]}
        onSelectRows={vi.fn()}
        onOpenDrawer={vi.fn()}
        db={testDb}
      />
    );

    // Verify task names rendered
    // 64450f6b merged CR/milestone/subsystem into a single leading column, so the old
    // `Tác vụ` header no longer exists; the column is `Tên tác vụ · CR · Mốc`.
    expect(screen.getByRole('columnheader', { name: 'Tên tác vụ · CR · Mốc' })).toBeInTheDocument();
    expect(screen.getByText('Alpha Task')).toBeInTheDocument();
    expect(screen.getByText('Pending Task')).toBeInTheDocument();
    expect(screen.getByText('Beta Task')).toBeInTheDocument();
    expect(screen.getByText('Gamma Task')).toBeInTheDocument();
    expect(screen.getByText('Chờ xử lý')).toBeInTheDocument();
    // Does not show bulky text tag "Có ghi chú" for single field task.notes
    expect(screen.queryByText('Có ghi chú')).not.toBeInTheDocument();
    expect(screen.queryByText('Private note body')).not.toBeInTheDocument();

    // Verify column headers rendered (the leading column was merged; see 64450f6b)
    expect(screen.getByRole('columnheader', { name: 'Tên tác vụ · CR · Mốc' })).toBeInTheDocument();
    // Headers, not raw text: "Trạng thái" also appears inside a row's status tag.
    expect(screen.getByRole('columnheader', { name: 'Trạng thái' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Độ ưu tiên' })).toBeInTheDocument();
    expect(screen.getByText('1-4 / 4 tác vụ')).toBeInTheDocument();
  });

  it('renders the milestone in the leading cell with its name or Chưa gắn mốc', async () => {
    await testDb.crMilestones.bulkAdd([
      { id: 'ms-1', crId: 'cr-1', name: 'Đợt 1', createdAt: '2026-09-01T00:00:00Z', updatedAt: '2026-09-01T00:00:00Z' },
      { id: 'ms-2', crId: 'cr-1', name: 'Đợt 2', createdAt: '2026-09-01T00:00:00Z', updatedAt: '2026-09-01T00:00:00Z' },
    ]);
    const tasks = [
      { ...mockTasks[0]!, milestoneId: 'ms-1' },
      mockTasks[1]!,
    ];

    render(
      <TaskTable
        tasks={tasks}
        changeRequests={mockChangeRequests}
        systems={mockSystems}
        selectedRowKeys={[]}
        onSelectRows={vi.fn()}
        onOpenDrawer={vi.fn()}
        db={testDb}
      />
    );

    // The Mốc value now lives in the merged leading cell's meta row (64450f6b), so it is
    // asserted by content, not as its own column.
    expect(await screen.findByText('Đợt 1')).toBeInTheDocument();
    expect(screen.getAllByText('Chưa gắn mốc').length).toBeGreaterThan(0);
    const milestoneCells = screen.getAllByText('Chưa gắn mốc');
    expect(milestoneCells.every((cell) => cell.textContent === 'Chưa gắn mốc')).toBe(true);
    expect(milestoneCells.some((cell) => cell.textContent?.includes('—'))).toBe(false);
  });

  it('keeps the milestone in the leading cell even when stored column config omits Mốc', () => {
    localStorage.setItem(STORAGE_COLUMNS_KEY, JSON.stringify(['name', 'cr', 'subsystem', 'status']));

    render(
      <TaskTable
        tasks={mockTasks}
        changeRequests={mockChangeRequests}
        systems={mockSystems}
        selectedRowKeys={[]}
        onSelectRows={vi.fn()}
        onOpenDrawer={vi.fn()}
        db={testDb}
      />
    );

    // `Mốc` is no longer a configurable column; it is part of the fixed leading cell, so a
    // stored config that omits it changes nothing. That is the invariant this case guards.
    expect(screen.getByRole('columnheader', { name: 'Tên tác vụ · CR · Mốc' })).toBeInTheDocument();
    expect(screen.getAllByText('Chưa gắn mốc').length).toBeGreaterThan(0);
  });

  it('renders compact note indicator when note exists in note feature', async () => {
    await testDb.notes.add({
      id: 'note-1',
      entityType: 'task',
      entityId: 'task-1',
      body: 'Note body in note feature',
      isPinned: false,
      createdAt: '2026-10-01T00:00:00Z',
      updatedAt: '2026-10-01T00:00:00Z',
    });

    render(
      <TaskTable
        tasks={mockTasks}
        changeRequests={mockChangeRequests}
        systems={mockSystems}
        selectedRowKeys={[]}
        onSelectRows={vi.fn()}
        onOpenDrawer={vi.fn()}
        db={testDb}
      />
    );

    // Indicator exists for task-1 but not for task-2
    expect(await screen.findByTestId('task-note-indicator-task-1')).toBeInTheDocument();
    expect(screen.queryByTestId('task-note-indicator-task-2')).not.toBeInTheDocument();
  });

  // 2f6aa3cd moved the picker out of TaskTable into the command bar (TaskFilterBar), so mounting
  // TaskTable no longer renders it. The component is exported; render it with its own props.
  const renderColumnCustomization = (visible = DEFAULT_VISIBLE_COLUMNS) => {
    const onChange = vi.fn();
    render(<TaskColumnCustomization visibleColumns={visible} onChange={onChange} />);
    return onChange;
  };

  it('opens column customization popover and shows all customizable columns', async () => {
    renderColumnCustomization();

    const customizeBtn = screen.getByRole('button', { name: 'Cột hiển thị' });
    fireEvent.click(customizeBtn);

    // Popover content should appear
    expect(await screen.findByText('Cột hiển thị', { selector: 'strong' })).toBeInTheDocument();
    expect(screen.getByText('Mặc định')).toBeInTheDocument();

    // Name column checkbox must be disabled inside the popover
    const nameCheckbox = screen.getByRole('checkbox', { name: /Tên tác vụ · CR · Mốc/ });
    expect(nameCheckbox).toBeDisabled();
    expect(nameCheckbox).toBeChecked();
  }, 15000);

  it('toggles column visibility and persists preference to localStorage', async () => {
    const onChange = renderColumnCustomization();

    // Click customize button
    const customizeBtn = screen.getByRole('button', { name: 'Cột hiển thị' });
    fireEvent.click(customizeBtn);

    // Find Ops Owner checkbox in popover and uncheck it
    const opsCheckbox = await screen.findByLabelText(/Ops Owner/);
    expect(opsCheckbox).toBeChecked();

    fireEvent.click(opsCheckbox);

    // The owner is told about the new set, and the fixed name column survives the removal.
    expect(onChange).toHaveBeenCalledTimes(1);
    const next = onChange.mock.calls[0]?.[0] as string[];
    expect(next).not.toContain('opsOwners');
    expect(next).toContain('name');

    // Verify saved to localStorage
    const saved = localStorage.getItem(STORAGE_COLUMNS_KEY);
    expect(saved).not.toBeNull();
    const parsed = JSON.parse(saved!);
    expect(parsed).not.toContain('opsOwners');
    expect(parsed).toContain('name'); // name always preserved
  });

  it('loads column visibility synchronously from localStorage on mount', () => {
    // Hide 'opsOwners' and 'businessAnalysts' in saved preferences
    const customCols = ['name', 'status', 'priority', 'deadline'];
    localStorage.setItem(STORAGE_COLUMNS_KEY, JSON.stringify(customCols));

    render(
      <TaskTable
        tasks={mockTasks}
        changeRequests={mockChangeRequests}
        systems={mockSystems}
        selectedRowKeys={[]}
        onSelectRows={vi.fn()}
        onOpenDrawer={vi.fn()}
        db={testDb}
      />
    );

    expect(screen.getByRole('columnheader', { name: /Tác vụ/i })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: /Trạng thái/i })).toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: /Ops Owner/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: /^BA$/i })).not.toBeInTheDocument();
  });

  it('supports 3-state sorting on name header', async () => {
    render(
      <TaskTable
        tasks={mockTasks}
        changeRequests={mockChangeRequests}
        systems={mockSystems}
        selectedRowKeys={[]}
        onSelectRows={vi.fn()}
        onOpenDrawer={vi.fn()}
        db={testDb}
      />
    );

    const nameHeader = screen.getByRole('columnheader', { name: /Tác vụ/i });
    expect(nameHeader).toHaveClass('ant-table-column-has-sorters');

    // Click 1: Ascending
    fireEvent.click(nameHeader);
    const rowLinksAsc = screen.getAllByText(/(Alpha|Pending|Beta|Gamma) Task/);
    expect(rowLinksAsc[0]).toHaveTextContent('Alpha Task');
    expect(rowLinksAsc[1]).toHaveTextContent('Beta Task');
    expect(rowLinksAsc[2]).toHaveTextContent('Gamma Task');
    expect(rowLinksAsc[3]).toHaveTextContent('Pending Task');

    // Click 2: Descending
    fireEvent.click(nameHeader);
    const rowLinksDesc = screen.getAllByText(/(Alpha|Pending|Beta|Gamma) Task/);
    expect(rowLinksDesc[0]).toHaveTextContent('Pending Task');
    expect(rowLinksDesc[1]).toHaveTextContent('Gamma Task');
    expect(rowLinksDesc[2]).toHaveTextContent('Beta Task');
    expect(rowLinksDesc[3]).toHaveTextContent('Alpha Task');

    // Click 3: Reset to default order
    fireEvent.click(nameHeader);
    const rowLinksReset = screen.getAllByText(/(Alpha|Pending|Beta|Gamma) Task/);
    expect(rowLinksReset[0]).toHaveTextContent('Alpha Task');
    expect(rowLinksReset[1]).toHaveTextContent('Pending Task');
    expect(rowLinksReset[2]).toHaveTextContent('Beta Task');
    expect(rowLinksReset[3]).toHaveTextContent('Gamma Task');
  });

  it('supports sorting by priority', async () => {
    render(
      <TaskTable
        tasks={mockTasks}
        changeRequests={mockChangeRequests}
        systems={mockSystems}
        selectedRowKeys={[]}
        onSelectRows={vi.fn()}
        onOpenDrawer={vi.fn()}
        db={testDb}
      />
    );

    const priorityHeader = screen.getByRole('columnheader', { name: /Độ ưu tiên/i });
    expect(priorityHeader).toHaveClass('ant-table-column-has-sorters');

    // Click 1: Ascending (Low -> Medium -> High -> Urgent)
    fireEvent.click(priorityHeader);
    let rows = screen.getAllByText(/(Alpha|Pending|Beta|Gamma) Task/);
    expect(rows[0]).toHaveTextContent('Alpha Task'); // Low
    expect(rows[1]).toHaveTextContent('Pending Task'); // Medium
    expect(rows[2]).toHaveTextContent('Gamma Task'); // High
    expect(rows[3]).toHaveTextContent('Beta Task');  // Urgent

    // Click 2: Descending (Urgent -> High -> Medium -> Low)
    fireEvent.click(priorityHeader);
    rows = screen.getAllByText(/(Alpha|Pending|Beta|Gamma) Task/);
    expect(rows[0]).toHaveTextContent('Beta Task');  // Urgent
    expect(rows[1]).toHaveTextContent('Gamma Task'); // High
    expect(rows[2]).toHaveTextContent('Pending Task'); // Medium
    expect(rows[3]).toHaveTextContent('Alpha Task'); // Low
  });

  it('keeps tasks without deadline at the bottom for both ascending and descending sorts', async () => {
    const tasksWithUndated: Task[] = [
      ...mockTasks,
      {
        id: 'task-4',
        name: 'Delta Task',
        status: 'Open',
        priority: 'Medium',
        progress: 0,
        estimateMinutes: 45,
        crId: 'cr-1',
        systemId: 'sys-1',
        createdAt: '2026-09-01T00:00:00Z',
        updatedAt: '2026-09-01T00:00:00Z',
      },
    ];

    render(
      <TaskTable
        tasks={tasksWithUndated}
        changeRequests={mockChangeRequests}
        systems={mockSystems}
        selectedRowKeys={[]}
        onSelectRows={vi.fn()}
        onOpenDrawer={vi.fn()}
        db={testDb}
      />
    );

    const deadlineHeader = screen.getByRole('columnheader', { name: /^Hạn$/i });
    expect(deadlineHeader).toHaveClass('ant-table-column-has-sorters');

    // Click 1: Ascending (earliest date first, undefined at bottom)
    fireEvent.click(deadlineHeader);
    let rows = screen.getAllByText(/(Alpha|Pending|Beta|Gamma|Delta) Task/);
    expect(rows[0]).toHaveTextContent('Gamma Task'); // 2026-09-25
    expect(rows[1]).toHaveTextContent('Pending Task'); // 2026-09-29
    expect(rows[2]).toHaveTextContent('Beta Task');  // 2026-09-30
    expect(rows[3]).toHaveTextContent('Alpha Task'); // 2026-10-01
    expect(rows[4]).toHaveTextContent('Delta Task'); // undefined deadline at bottom

    // Click 2: Descending (latest date first, undefined STILL at bottom)
    fireEvent.click(deadlineHeader);
    rows = screen.getAllByText(/(Alpha|Pending|Beta|Gamma|Delta) Task/);
    expect(rows[0]).toHaveTextContent('Alpha Task'); // 2026-10-01
    expect(rows[1]).toHaveTextContent('Beta Task');  // 2026-09-30
    expect(rows[2]).toHaveTextContent('Pending Task'); // 2026-09-29
    expect(rows[3]).toHaveTextContent('Gamma Task'); // 2026-09-25
    expect(rows[4]).toHaveTextContent('Delta Task'); // undefined deadline at bottom
  });

  it('renders action dropdown with Hỏi Trợ lý AI option', () => {
    render(
      <TaskTable
        tasks={mockTasks}
        changeRequests={mockChangeRequests}
        systems={mockSystems}
        selectedRowKeys={[]}
        onSelectRows={vi.fn()}
        onOpenDrawer={vi.fn()}
        db={testDb}
      />
    );

    const actionDropdownBtns = screen.getAllByLabelText('Thao tác khác');
    expect(actionDropdownBtns.length).toBeGreaterThan(0);
    fireEvent.click(actionDropdownBtns[0]!);

    expect(screen.getByText('Hỏi Trợ lý AI')).toBeInTheDocument();
  });

  it('opens context menu on right click (contextmenu) on a task row', () => {
    render(
      <TaskTable
        tasks={mockTasks}
        changeRequests={mockChangeRequests}
        systems={mockSystems}
        selectedRowKeys={[]}
        onSelectRows={vi.fn()}
        onOpenDrawer={vi.fn()}
        db={testDb}
      />
    );

    const taskRowText = screen.getByText('Alpha Task');
    fireEvent.contextMenu(taskRowText, { clientX: 200, clientY: 300 });

    expect(screen.getByText('Hỏi Trợ lý AI')).toBeInTheDocument();
    expect(screen.getByText('Sửa tác vụ')).toBeInTheDocument();
  });
});
