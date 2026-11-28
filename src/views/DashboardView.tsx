import React, { useState } from 'react';
import { db as defaultDb, type TaskPlannerDatabase } from '../db';
import { useDashboardForecast } from '../hooks/useDashboardForecast';
import { CommandCenter } from '../components/dashboard/CommandCenter';
import { WorkloadForecast } from '../components/dashboard/WorkloadForecast';
import { TaskDrawer } from '../components/tasks/TaskDrawer';
import { PageHeader } from '../components/common/PageHeader';
import type { AppRoute } from '../types/navigation';

export interface DashboardViewProps {
  db?: TaskPlannerDatabase;
  onNavigate?: (route: AppRoute, params?: Record<string, string>) => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  db = defaultDb,
  onNavigate,
}) => {
  const [drawerTaskId, setDrawerTaskId] = useState<string | null>(null);
  const forecast = useDashboardForecast(db);

  const handleDateClick = (date: string) => {
    onNavigate?.('planner', { date });
  };

  const scheduledTodayCount = forecast.attentionTasks.filter(
    (t) => t.category === 'scheduled-today'
  ).length;

  return (
    <div
      data-testid="dashboard-view"
      style={{ display: 'flex', flexDirection: 'column', gap: 'var(--gap-16)' }}
    >
      <PageHeader
        title="Bảng tổng quan"
        subtitle="Theo dõi tiến độ, khối lượng công việc và cảnh báo hôm nay"
      />

      {/* Top Tier: command center (KPI + focus queue + gauge + mini-bar) per sketch 020 */}
      <CommandCenter
        forecast={forecast}
        scheduledCount={scheduledTodayCount}
        onTaskClick={setDrawerTaskId}
        onDateClick={handleDateClick}
        onOpenPlanner={() => handleDateClick(forecast.todayDate)}
        db={db}
      />

      {/* Bottom Tier: WorkloadForecast owns forecast-grid, mini-day-card-*, overload-chip-* per D-01, D-05 */}
      <WorkloadForecast
        horizon={forecast.horizon}
        onHorizonChange={forecast.setHorizon}
        horizonDays={forecast.horizonDays}
        overloadedDays={forecast.overloadedDays}
        onDateClick={handleDateClick}
      />

      {/* In-place Task Inspection Drawer per D-14 */}
      <TaskDrawer
        taskId={drawerTaskId}
        open={drawerTaskId !== null}
        onClose={() => setDrawerTaskId(null)}
        db={db}
      />
    </div>
  );
};
