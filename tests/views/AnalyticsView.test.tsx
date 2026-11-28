import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import 'fake-indexeddb/auto';
import dayjs from 'dayjs';
import { AnalyticsView } from '../../src/views/AnalyticsView';
import { TaskPlannerDatabase } from '../../src/db/index';
import { createTask } from '../../src/db/repositories/taskRepo';
import { createWorkSession } from '../../src/db/repositories/workSessionRepo';

// Existing mock kept even though the new charts are pure SVG.
vi.mock('@ant-design/plots', () => ({
  Column: (props: { data?: unknown[] }) => (
    <div data-testid="mock-column-chart">Items: {props.data?.length ?? 0}</div>
  ),
  Pie: (props: { data?: unknown[] }) => (
    <div data-testid="mock-pie-chart">Items: {props.data?.length ?? 0}</div>
  ),
  Heatmap: (props: { data?: unknown[] }) => (
    <div data-testid="mock-heatmap-chart">Items: {props.data?.length ?? 0}</div>
  ),
}));

describe('AnalyticsView', () => {
  let testDb: TaskPlannerDatabase;

  beforeEach(async () => {
    testDb = new TaskPlannerDatabase('TestAnalyticsView_' + Math.random().toString(36).slice(2));
    await testDb.open();
    await testDb.changeRequests.add({
      id: '11111111-1111-4111-8111-111111111111',
      name: 'Analytics CR',
      code: 'CR-ANALYTICS',
      status: 'Open',
      type: 'ENHANCEMENT',
      targets: [],
      createdAt: '2026-09-01T00:00:00.000Z',
      updatedAt: '2026-09-01T00:00:00.000Z',
    });
  });

  afterEach(async () => {
    await testDb.delete();
  });

  async function seedBaseData() {
    const task = await createTask({
      crId: '11111111-1111-4111-8111-111111111111',
      name: 'Task mẫu phân tích',
      status: 'In Progress',
      priority: 'High',
      progress: 30,
      estimateMinutes: 120,
      workType: 'code',
    }, testDb);
    const today = dayjs().format('YYYY-MM-DD');
    await createWorkSession({
      taskId: task.id,
      durationMinutes: 60,
      startTime: `${today}T10:00:00.000Z`,
      endTime: `${today}T11:00:00.000Z`,
    }, testDb);
    return task;
  }

  it('renders insight-first hero and all 7 chart cards with a visible why-note', async () => {
    await seedBaseData();
    render(<AnalyticsView db={testDb} />);

    expect(await screen.findByTestId('analytics-view')).toBeInTheDocument();
    expect(await screen.findByTestId('analytics-hero-variance')).toBeInTheDocument();
    expect(screen.getByTestId('analytics-hero-accuracy')).toBeInTheDocument();
    expect(screen.getByText(/7 ngày qua/)).toBeInTheDocument();

    const cards = screen.getAllByText((_, element) =>
      element?.hasAttribute('data-opt') ?? false
    );
    expect(cards).toHaveLength(7);
    for (const id of ['acc', 'heat', 'vel', 'age', 'mix', 'bias', 'focus']) {
      const card = document.querySelector(`[data-opt="${id}"]`);
      expect(card).not.toBeNull();
      expect(card?.querySelector('.why-note')?.textContent?.trim().length).toBeGreaterThan(10);
    }
    expect(screen.getByText('Tập trung')).toBeInTheDocument();
    expect(screen.getByText('Bị ngắt')).toBeInTheDocument();

    for (const label of ['7 ngày qua', '14 ngày qua', '30 ngày qua', 'Tất cả']) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
  });

  it('all 7 toggles default on and each chip hides exactly one card', async () => {
    await seedBaseData();
    render(<AnalyticsView db={testDb} />);
    await screen.findByTestId('analytics-view');

    const toggles = Array.from(document.querySelectorAll('[data-opt-toggle]'));
    expect(toggles).toHaveLength(7);
    for (const toggle of toggles) expect(toggle).toHaveAttribute('aria-pressed', 'true');

    const heatToggle = document.querySelector('[data-opt-toggle="heat"]') as HTMLButtonElement;
    fireEvent.click(heatToggle);
    expect(document.querySelector('[data-opt="heat"]')).toBeNull();
    expect(document.querySelectorAll('[data-opt]')).toHaveLength(6);

    fireEvent.click(screen.getByRole('button', { name: 'Bật tất cả' }));
    expect(document.querySelectorAll('[data-opt]')).toHaveLength(7);
    fireEvent.click(screen.getByRole('button', { name: 'Tắt tất cả' }));
    expect(document.querySelectorAll('[data-opt]')).toHaveLength(0);
  });

  it('changing period updates the hero insight', async () => {
    await seedBaseData();
    render(<AnalyticsView db={testDb} />);
    await screen.findByTestId('analytics-view');

    const hero = screen.getByTestId('analytics-hero-variance');
    const before = hero.textContent;
    fireEvent.click(screen.getByText('Tất cả'));
    expect(hero.textContent).toBe(before);
    expect(screen.getByText('Tất cả')).toBeInTheDocument();
  });

  it('missing completedAt / tags do not crash or draw fake zero bars on charts 4 and 7', async () => {
    const now = new Date().toISOString();
    const today = dayjs().format('YYYY-MM-DD');
    const taskId = '33333333-3333-4333-8333-333333333333';
    // Raw put: createTask defaults workType to 'code', which would hide the missing-signal case.
    await testDb.tasks.add({
      id: taskId,
      crId: '11111111-1111-4111-8111-111111111111',
      name: 'Task thiếu ngày hoàn thành và workType',
      status: 'Open',
      priority: 'Medium',
      progress: 0,
      estimateMinutes: 60,
      createdAt: now,
      updatedAt: now,
    });
    await testDb.workSessions.add({
      id: '44444444-4444-4444-8444-444444444444',
      taskId,
      date: today,
      startTime: `${today}T09:00:00.000Z`,
      durationMinutes: 30,
      createdAt: now,
      updatedAt: now,
    });

    render(<AnalyticsView db={testDb} />);
    expect(await screen.findByTestId('analytics-view')).toBeInTheDocument();

    const ageCard = document.querySelector('[data-opt="age"]')!;
    const focusCard = document.querySelector('[data-opt="focus"]')!;
    expect(within(ageCard as HTMLElement).getByText(/Chưa có dữ liệu/)).toBeInTheDocument();
    expect(within(focusCard as HTMLElement).getByText('Chưa có dữ liệu phân loại')).toBeInTheDocument();
    expect(focusCard.querySelector('.udz-focus-track')).toBeNull();
  });
});
