import React, { useState } from 'react';
import { Spin, RadioButton, RadioGroup } from '../components/ui';
import { useLiveQuery } from 'dexie-react-hooks';
import { db as defaultDb, type TaskPlannerDatabase } from '../db';
import type { AnalyticsPeriod } from '../types/analytics';
import {
  filterSessionsByPeriod,
  calculateWorkTypeAccuracy,
  aggregateWorkTypeBreakdown,
} from '../utils/analytics';
import { AnalyticsInsights } from '../components/analytics/AnalyticsInsights';
import { PageHeader } from '../components/common/PageHeader';

export interface AnalyticsViewProps {
  db?: TaskPlannerDatabase;
}

export const AnalyticsView: React.FC<AnalyticsViewProps> = ({ db = defaultDb }) => {
  const [period, setPeriod] = useState<AnalyticsPeriod>('7d');

  const tasks = useLiveQuery(() => db.tasks.toArray(), [db]);
  const sessions = useLiveQuery(() => db.workSessions.toArray(), [db]);
  const rules = useLiveQuery(() => db.capacityRules.toArray(), [db]);

  if (!tasks || !sessions) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', padding: 64 }}>
        <Spin size="large" />
      </div>
    );
  }

  const filteredSessions = filterSessionsByPeriod(sessions, period);
  const workTypeData = aggregateWorkTypeBreakdown(tasks, filteredSessions);
  const accuracySummary = calculateWorkTypeAccuracy(tasks, filteredSessions, period);

  return (
    <div data-testid="analytics-view" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--gap-16)' }}>
      <PageHeader
        title="Thống kê hiệu suất & Thời gian làm việc"
        subtitle="Phân tích thời gian ước tính, thời gian thực tế và nhịp độ năng suất"
        extra={
          <RadioGroup
            value={period}
            onChange={(e) => setPeriod(e.target.value as AnalyticsPeriod)}
            buttonStyle="solid"
          >
            <RadioButton value="7d">7 ngày qua</RadioButton>
            <RadioButton value="14d">14 ngày qua</RadioButton>
            <RadioButton value="30d">30 ngày qua</RadioButton>
            <RadioButton value="all">Tất cả</RadioButton>
          </RadioGroup>
        }
      />

      <AnalyticsInsights
        period={period}
        tasks={tasks}
        sessions={filteredSessions}
        accuracySummary={accuracySummary}
        workTypeData={workTypeData}
        rules={rules ?? []}
      />
    </div>
  );
};
