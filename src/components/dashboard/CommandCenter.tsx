import React from 'react';
import { Alert, Button, Card, Typography } from '../ui';
import type { DashboardForecastState, AttentionTaskItem } from '../../types/dashboard';
import type { TaskPlannerDatabase } from '../../db';
import { formatMinutes } from '../../utils/time';
import '../../styles/dashboard-command-center.css';

const { Text } = Typography;

export interface CommandCenterProps {
  forecast: DashboardForecastState;
  scheduledCount: number;
  onTaskClick: (taskId: string) => void;
  onDateClick: (date: string) => void;
  onOpenPlanner: () => void;
  db?: TaskPlannerDatabase;
}

function reasonLabel(item: AttentionTaskItem): string {
  if (item.category === 'overdue') return `Quá hạn ${item.daysOverdue ?? 0} ngày`;
  if (item.category === 'due-today') return 'Đến hạn hôm nay';
  return 'Đã lên lịch hôm nay';
}

function upcomingMilestone(items: AttentionTaskItem[]): string {
  const deadlines = items
    .map((item) => item.task.deadline)
    .filter((deadline): deadline is string => typeof deadline === 'string' && deadline.length > 0)
    .sort();
  return deadlines[0] ?? 'Không có mốc';
}

export const CommandCenter: React.FC<CommandCenterProps> = ({
  forecast,
  scheduledCount,
  onTaskClick,
  onDateClick,
  onOpenPlanner,
}) => {
  const metrics = forecast.todayMetrics;
  const allocated = metrics?.activeAllocatedMinutes ?? 0;
  const capacity = metrics?.effectiveCapacityMinutes ?? 0;
  const overloaded = metrics?.netBalanceMinutes !== undefined && metrics.netBalanceMinutes < 0;
  const excess = overloadSafeExcess(allocated, capacity);
  const attention = forecast.attentionTasks.slice(0, 5);

  const weekAllocated = forecast.horizonDays.reduce(
    (sum, day) => sum + day.metrics.activeAllocatedMinutes,
    0
  );
  const weekCapacity = forecast.horizonDays.reduce(
    (sum, day) => sum + day.metrics.effectiveCapacityMinutes,
    0
  );
  const weekRatio = weekCapacity > 0 ? Math.round((weekAllocated / weekCapacity) * 100) : 0;

  const gaugeRatio = capacity > 0 ? Math.min(1, allocated / capacity) : 0;
  const circumference = 2 * Math.PI * 72;
  const maxMini = Math.max(1, ...forecast.horizonDays.slice(0, 7).map((d) => d.metrics.activeAllocatedMinutes));

  return (
    <div className="udz-command-center">
      <div className="udz-kpis">
        <div className={`udz-kpi${attention.length > 0 ? ' alert' : ''}`}>
          <span className="udz-kpi-label">Cần xử lý</span>
          <strong data-testid="command-attention-count">{forecast.attentionTasks.length}</strong>
          <span className="udz-kpi-foot">tác vụ · {scheduledCount} đã lên lịch hôm nay</span>
        </div>
        <div className={`udz-kpi${overloaded ? ' alert' : ''}`}>
          <span className="udz-kpi-label">Giờ đã phân bổ hôm nay</span>
          <strong>{(allocated / 60).toFixed(1)}h</strong>
          <span className="udz-kpi-foot">/ {formatMinutes(capacity)} capacity</span>
        </div>
        <div className={`udz-kpi${weekRatio > 100 ? ' alert' : ''}`}>
          <span className="udz-kpi-label">Tiến độ tuần</span>
          <strong>{weekRatio}%</strong>
          <span className="udz-kpi-foot">{formatMinutes(weekAllocated)} / {formatMinutes(weekCapacity)}</span>
        </div>
        <div className="udz-kpi">
          <span className="udz-kpi-label">Mốc sắp tới</span>
          <strong className="udz-kpi-milestone">{upcomingMilestone(forecast.attentionTasks)}</strong>
          <span className="udz-kpi-foot">deadline gần nhất trong hàng đợi</span>
        </div>
      </div>

      <div className="udz-command-grid">
        <Card
          title={<span style={{ fontSize: 16, fontWeight: 600 }}>Focus queue hôm nay</span>}
          extra={<Text type="secondary">Ưu tiên theo hạn + quá hạn</Text>}
          data-testid="attention-today-card"
          styles={{ body: { padding: '4px 16px' } }}
        >
          <div data-testid="attention-list-body" className="udz-focus-list">
            {attention.length === 0 ? (
              <Text type="secondary">Không có tác vụ cần chú ý hôm nay.</Text>
            ) : (
              attention.map((item) => (
                <div className="udz-focus-row" key={item.task.id}>
                  <span className={`udz-focus-bar${item.category === 'overdue' ? ' hi' : item.category === 'due-today' ? ' mid' : ''}`} />
                  <div className="udz-focus-main">
                    <Text
                      className="udz-focus-title"
                      onClick={() => onTaskClick(item.task.id)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault();
                          onTaskClick(item.task.id);
                        }
                      }}
                      aria-label={`Mở chi tiết tác vụ ${item.task.name}`}
                    >
                      {item.task.name}
                    </Text>
                    <Text type="secondary" className="udz-focus-reason">{reasonLabel(item)}</Text>
                  </div>
                  <Text className="udz-focus-est">{formatMinutes(item.task.estimateMinutes ?? 0)}</Text>
                  <Button size="small" onClick={() => onDateClick(forecast.todayDate)}>
                    Plan
                  </Button>
                </div>
              ))
            )}
          </div>
        </Card>

        <Card
          title={<span style={{ fontSize: 16, fontWeight: 600 }}>Capacity hôm nay</span>}
          data-testid="today-summary-card"
          styles={{ body: { padding: 16 } }}
        >
          <div className="udz-gauge-wrap">
            <div className="udz-gauge">
              <svg width="180" height="180" viewBox="0 0 180 180" role="img" aria-label={`${formatMinutes(allocated)} đã phân bổ trên ${formatMinutes(capacity)} công suất`}>
                <title>Công suất hôm nay</title>
                <circle className="udz-gauge-track" cx="90" cy="90" r="72" />
                <circle
                  className={`udz-gauge-fill${overloaded ? ' over' : ''}`}
                  cx="90"
                  cy="90"
                  r="72"
                  strokeDasharray={circumference.toFixed(1)}
                  strokeDashoffset={(circumference * (1 - gaugeRatio)).toFixed(1)}
                />
              </svg>
              <div className="udz-gauge-center">
                <strong>{formatMinutes(allocated)} / {formatMinutes(capacity)}</strong>
                <span>đã gán / capacity</span>
              </div>
            </div>
            <div className={`udz-gauge-note${excess > 0 ? ' over' : ''}`}>
              {excess > 0 ? `Vượt +${formatMinutes(excess)} so với capacity.` : `Còn ${formatMinutes(Math.max(0, capacity - allocated))} khả dụng hôm nay.`}
            </div>
            <div className="udz-mini-bars">
              {forecast.horizonDays.slice(0, 7).map((day) => (
                <button
                  type="button"
                  key={day.date}
                  className={`udz-mini-day${day.metrics.isOverloaded ? ' over' : ''}`}
                  data-testid={`command-mini-day-${day.date}`}
                  onClick={() => onDateClick(day.date)}
                  title={`${day.date}: ${formatMinutes(day.metrics.activeAllocatedMinutes)} / ${formatMinutes(day.metrics.effectiveCapacityMinutes)}`}
                  aria-label={`Mở lịch ngày ${day.date}`}
                >
                  <span
                    style={{ height: `${Math.max(4, Math.round((day.metrics.activeAllocatedMinutes / maxMini) * 100))}%` }}
                  />
                </button>
              ))}
            </div>
            <div className="udz-mini-labels">
              {forecast.horizonDays.slice(0, 7).map((day) => (
                <span key={day.date}>{day.dayName}</span>
              ))}
            </div>
          </div>

          {capacity === 0 ? (
            <Alert
              type="info"
              showIcon
              message="Ngày nghỉ / Không có giờ làm việc"
              description="Hôm nay có 0 giờ làm việc theo lịch."
              data-testid="rest-day-alert"
            />
          ) : allocated === 0 ? (
            <Alert
              type="info"
              showIcon
              message="Lịch trình trống"
              description={`${formatMinutes(capacity)} khả dụng hôm nay và chưa có tác vụ nào được lên lịch.`}
              data-testid="clear-schedule-alert"
            />
          ) : null}

          <Button type="primary" block onClick={onOpenPlanner} data-testid="open-today-planner-btn">
            Mở Hôm nay trong Lịch
          </Button>
        </Card>
      </div>
    </div>
  );
};

function overloadSafeExcess(allocated: number, capacity: number): number {
  return capacity > 0 ? Math.max(0, allocated - capacity) : 0;
}
