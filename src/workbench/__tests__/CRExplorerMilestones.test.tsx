// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CRExplorer } from '../toolwindows/CRExplorer';
import { useLayoutStore } from '../store/layoutStore';
import type { ChangeRequest, CrMilestone, Task } from '../../types/models';

const changeRequests: ChangeRequest[] = [];
const milestones: CrMilestone[] = [];
const tasks: Task[] = [];

vi.mock('dexie-react-hooks', () => ({
  useLiveQuery: (query: () => unknown) => {
    const source = query.toString();
    if (source.includes('getAllChangeRequests')) return changeRequests;
    if (source.includes('crMilestones')) return milestones;
    if (source.includes('getAllSystems')) return [];
    if (source.includes('tasks')) return tasks;
    return undefined;
  },
}));

describe('CRExplorer milestone hierarchy', () => {
  beforeEach(() => {
    changeRequests.length = 0;
    milestones.length = 0;
    tasks.length = 0;
    act(() => useLayoutStore.getState().resetLayout());
  });

  it('groups tasks by milestone, keeps stale milestone IDs ungrouped, and opens milestone detail', () => {
    changeRequests.push({ id: 'cr1', name: 'CR Alpha', code: 'ALP', status: 'Open', type: 'ENHANCEMENT', targets: [], createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z' });
    milestones.push({ id: 'm1', crId: 'cr1', name: 'Mốc Alpha', targetDate: '2026-12-01', createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z' });
    tasks.push(
      { id: 't1', crId: 'cr1', milestoneId: 'm1', name: 'Task trong mốc', status: 'Open' } as Task,
      { id: 't2', crId: 'cr1', name: 'Task chưa gán', status: 'Open' } as Task,
      { id: 't3', crId: 'cr1', milestoneId: 'deleted-milestone', name: 'Task mốc cũ', status: 'Open' } as Task
    );

    render(<CRExplorer />);
    // Search expands CR + milestone parents without touching the user's saved expansion state.
    fireEvent.change(screen.getByPlaceholderText(/Lọc CR, tác vụ/i), { target: { value: 'CR Alpha' } });

    expect(screen.getByTestId('cr-explorer-node-milestone-m1')).toBeDefined();
    expect(screen.getByText('Chưa gán mốc')).toBeDefined();
    expect(screen.getByText('Task trong mốc')).toBeDefined();
    expect(screen.getByText('Task mốc cũ')).toBeDefined();

    fireEvent.click(screen.getByTestId('cr-explorer-node-milestone-m1'));
    const tab = useLayoutStore.getState().openTabs.find((t) => t.id === 'cr-milestone-m1');
    expect(tab).toMatchObject({ viewType: 'cr_milestone_detail', params: { milestoneId: 'm1' } });
  });

  it('keeps flat task list for a CR without milestones', () => {
    changeRequests.push({ id: 'cr1', name: 'CR Flat', code: 'FLT', status: 'Open', type: 'ENHANCEMENT', targets: [], createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z' });
    tasks.push({ id: 't1', crId: 'cr1', name: 'Task đơn', status: 'Open' } as Task);

    render(<CRExplorer />);
    fireEvent.change(screen.getByPlaceholderText(/Lọc CR, tác vụ/i), { target: { value: 'CR Flat' } });

    expect(screen.getByText('Task đơn')).toBeDefined();
    expect(screen.queryByTestId(/cr-explorer-node-milestone-/)).toBeNull();
    expect(document.querySelector('[title="Chưa gán mốc"]')).toBeNull();
  });
});
