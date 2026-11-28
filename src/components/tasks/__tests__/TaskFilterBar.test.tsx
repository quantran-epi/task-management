// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ThemeAppHolder } from '../../ui';
import { TaskFilterBar } from '../TaskFilterBar';
import { DEFAULT_TASK_FILTER_STATE } from '../../../utils/filter';

const RANGE_LABELS = [
  'Khoảng thời gian kế hoạch thực hiện',
  'Khoảng ngày có worklog',
  'Khoảng hạn chót hoàn thành',
];
const SELECT_LABELS = [
  'Lọc theo loại công việc',
  'Lọc theo Ops Owner',
  'Lọc theo BA',
  'Lọc theo trạng thái Jira',
];

function renderFilterBar(onFilterChange = vi.fn()) {
  render(
    <ThemeAppHolder>
      <TaskFilterBar filters={DEFAULT_TASK_FILTER_STATE} onFilterChange={onFilterChange} />
    </ThemeAppHolder>
  );
  return onFilterChange;
}

describe('TaskFilterBar advanced filter grid', () => {
  it('gives each date range picker its own full-width column and keeps selects in a two-column grid', async () => {
    const onFilterChange = renderFilterBar();
    fireEvent.click(screen.getByRole('button', { name: 'Bộ lọc nâng cao' }));

    const advanced = await waitFor(() => {
      const node = document.querySelector('.tm-tasklist__filter-advanced');
      if (!node) throw new Error('advanced filter popover not mounted');
      return node as HTMLElement;
    });

    const pickers = Array.from(advanced.querySelectorAll('.ant-picker-range'));
    expect(pickers).toHaveLength(3);

    const cols = pickers.map((picker) => {
      const col = picker.closest('.ant-col') as HTMLElement;
      expect(col).not.toBeNull();
      expect(col.className).toContain('ant-col-24');
      expect(col.className).not.toMatch(/ant-col-(sm|lg)-/);
      return col;
    });
    expect(new Set(cols).size).toBe(3);
    expect(new Set(cols.map((col) => col.closest('.ant-row'))).size).toBe(1);

    for (const label of SELECT_LABELS) {
      const col = screen.getByLabelText(label).closest('.ant-col') as HTMLElement;
      expect(col.className).toContain('ant-col-sm-12');
      expect(col.className).not.toContain('ant-col-lg-6');
    }

    for (const label of RANGE_LABELS) {
      expect(advanced.querySelector(`[aria-label="${label}"]`)).not.toBeNull();
    }
    expect(onFilterChange).not.toHaveBeenCalled();
  });
});
