// @vitest-environment jsdom
import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ThemeAppHolder } from '../../components/ui';
import { TaskPlannerDatabase } from '../../db';
import { createChangeRequest } from '../../db/repositories/changeRequestRepo';
import { createCrMilestone } from '../../db/repositories/crMilestoneRepo';
import { createTask } from '../../db/repositories/taskRepo';
import { CrMilestoneDetailView } from '../CrMilestoneDetailView';

describe('CrMilestoneDetailView', () => {
  let db: TaskPlannerDatabase;

  beforeEach(() => {
    db = new TaskPlannerDatabase(`TestDB_msl_${Math.random()}`);
  });

  afterEach(async () => {
    await db.delete();
  });

  it('shows milestone metadata, parent CR, tasks and notes section', async () => {
    const cr = await createChangeRequest(
      { name: 'CR Mốc', code: 'MSC', status: 'Open', type: 'ENHANCEMENT', targets: [] },
      db
    );
    const milestone = await createCrMilestone(
      { crId: cr.id, name: 'Mốc triển khai 1', targetDate: '2026-12-15' },
      db
    );
    await createTask({ crId: cr.id, milestoneId: milestone.id, name: 'Task thuộc mốc', estimateMinutes: 60 }, db);

    render(
      <ThemeAppHolder>
        <CrMilestoneDetailView milestoneId={milestone.id} db={db} />
      </ThemeAppHolder>
    );

    expect(await screen.findByTestId('cr-milestone-detail-root')).toBeDefined();
    expect(screen.getByTestId('cr-milestone-detail-name').textContent).toBe('Mốc triển khai 1');
    expect(screen.getByTestId('cr-milestone-detail-target-date').textContent).toBe('2026-12-15');
    await waitFor(() => {
      expect(screen.getByTestId('cr-milestone-detail-cr-link').textContent).toContain('CR Mốc');
    });
    expect(screen.getByTestId('cr-milestone-detail-tasks').textContent).toContain('Task thuộc mốc');
    expect(screen.getByTestId('cr-milestone-detail-notes')).toBeDefined();
  });

  it('renders Empty for a missing milestone', async () => {
    render(
      <ThemeAppHolder>
        <CrMilestoneDetailView milestoneId="missing" db={db} />
      </ThemeAppHolder>
    );
    expect(await screen.findByTestId('cr-milestone-detail-missing')).toBeDefined();
    expect(screen.getByText('Không tìm thấy mốc triển khai')).toBeDefined();
  });
});
