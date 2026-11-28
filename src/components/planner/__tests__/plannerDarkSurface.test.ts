import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const repoRoot = process.cwd();

function source(relativePath: string): string {
  return readFileSync(resolve(repoRoot, relativePath), 'utf8');
}

const PLANNER_SOURCES = [
  'src/views/PlannerView.tsx',
  'src/components/planner/DayColumn.tsx',
  'src/components/planner/DayColumnHeader.tsx',
  'src/components/planner/TaskAllocationCard.tsx',
  'src/components/planner/ActualWorklogPlanner.tsx',
  'src/components/planner/AllocationModal.tsx',
  'src/components/planner/FeasibilityModal.tsx',
  'src/components/planner/WorkSessionDetailModal.tsx',
  'src/components/planner/DayInsightPanel.tsx',
];

const LIGHT_LITERALS = [
  '#fafafa',
  '#f0f0f0',
  '#d9d9d9',
  '#f5f5f5',
  '#52c41a',
  '#ff4d4f',
  '#faad14',
  '#fa8c16',
  '#e6f4ff',
  '#91caff',
  'rgba(22, 119, 255',
];

describe('planner dark surface', () => {
  it.each(PLANNER_SOURCES)('%s has no hardcoded light literal', (relativePath) => {
    const text = source(relativePath);
    for (const literal of LIGHT_LITERALS) {
      expect(text, `${relativePath} must not contain ${literal}`).not.toContain(literal);
    }
  });

  it('scoped CSS uses theme variables instead of redefining the palette', () => {
    const css = source('src/components/planner/planner-surface.css');
    expect(css).toContain('var(--bg-island)');
    expect(css).toContain('var(--accent)');
    expect(css).not.toMatch(/#fafafa|#f0f0f0|#d9d9d9|#f5f5f5/);
  });

  it('PlannerView imports the scoped stylesheet', () => {
    expect(source('src/views/PlannerView.tsx')).toContain('planner-surface.css');
  });

  it('grid shrinks in its flex parent but scrolls all seven day columns on desktop', () => {
    const css = source('src/components/planner/planner-surface.css');
    const grid = css.match(/\.tm-planner-grid \{([\s\S]*?)\}/)?.[1] ?? '';
    expect(grid).toContain('min-width: 0');
    expect(grid).toContain('width: 100%');
    expect(grid).toContain('overflow-x: auto');
    expect(grid).toContain('grid-template-columns: repeat(7, minmax(230px, 1fr))');
  });

  it('mobile grid collapses day cards and empties without a tall vertical stack', () => {
    const css = source('src/components/planner/planner-surface.css');
    const mobile = css.match(/\.tm-planner-grid--mobile \{([\s\S]*?)\}/)?.[1] ?? '';
    expect(mobile).toContain('grid-template-columns: 1fr');
    expect(mobile).toContain('overflow-x: visible');
    expect(mobile).toContain('min-height: 0');
    for (const selector of ['.tm-planner-day', '.tm-planner-day__body', '.tm-planner-day-empty']) {
      expect(css).toContain(`.tm-planner-grid--mobile ${selector}`);
    }
    const empty = css.match(/\.tm-planner-grid--mobile \.tm-planner-day-empty \{([\s\S]*?)\}/)?.[1] ?? '';
    expect(empty).toContain('padding: 12px 8px');
  });

  it('capacity and balance header text wraps instead of truncating in a narrow card', () => {
    const css = source('src/components/planner/planner-surface.css');
    const capacity = css.match(/\.tm-planner-day-header \[aria-label\^="Sửa công suất"\] \{([\s\S]*?)\}/)?.[1] ?? '';
    expect(capacity).toContain('overflow-wrap: anywhere');
    expect(capacity).toContain('white-space: normal');
    const balance = css.match(/\.tm-planner-day-header__balance \{([\s\S]*?)\}/)?.[1] ?? '';
    expect(balance).toContain('overflow-wrap: anywhere');
    expect(balance).toContain('white-space: normal');
  });
});
