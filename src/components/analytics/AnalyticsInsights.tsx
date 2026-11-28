import React, { useMemo, useState } from 'react';
import { Button, Card, Typography } from '../ui';
import type { Task, WorkSession, CapacityRule } from '../../types/models';
import type { WorkTypeAccuracySummary } from '../../types/analytics';
import type { AnalyticsPeriod } from '../../types/analytics';
import {
  getDailyEstimateActual,
  getCapacityUtilization,
  getWeeklyVelocity,
  getTaskAgeBuckets,
  getCategorySplit,
  getEstimationBias,
  getFocusSplit,
  biasFromAccuracy,
  INSIGHT_WEEKDAY_LABELS,
} from '../../utils/analyticsInsights';
import '../../styles/analytics-insights.css';

const { Text } = Typography;

const OPTIONS = [
  { id: 'acc', name: '1 · Ước tính vs Thực tế + accuracy' },
  { id: 'heat', name: '2 · Capacity utilization heatmap' },
  { id: 'vel', name: '3 · Velocity vs target' },
  { id: 'age', name: '4 · Task age / overdue aging' },
  { id: 'mix', name: '5 · Work type mix' },
  { id: 'bias', name: '6 · Estimation bias theo cohort' },
  { id: 'focus', name: '7 · Focus vs Meeting / Review' },
] as const;
type OptionId = typeof OPTIONS[number]['id'];

export interface AnalyticsInsightsProps {
  period: AnalyticsPeriod;
  tasks: Task[];
  sessions: WorkSession[];
  accuracySummary: WorkTypeAccuracySummary;
  workTypeData: Array<{ type: string; minutes: number; hours: number }>;
  rules?: CapacityRule[];
}

interface CardFrameProps {
  id: OptionId;
  title: string;
  subtitle: string;
  why: string;
  children: React.ReactNode;
  empty?: string | undefined;
}

const CardFrame: React.FC<CardFrameProps> = ({ id, title, subtitle, why, children, empty }) => (
  <Card
    className="udz-insight-card"
    data-opt={id}
    title={<span style={{ fontSize: 15, fontWeight: 600 }}>{title}</span>}
    extra={<Text type="secondary" className="udz-card-sub">{subtitle}</Text>}
  >
    <p className="why-note">{why}</p>
    {empty ? <div className="udz-empty">{empty}</div> : children}
  </Card>
);

function legend(items: Array<{ label: string; color: string; ramp?: boolean }>): React.ReactNode {
  return (
    <div className="udz-legend">
      {items.map((item) => (
        <span key={item.label}>
          <i className={item.ramp ? 'udz-ramp' : ''} style={!item.ramp ? { background: item.color } : undefined} />
          {item.label}
        </span>
      ))}
    </div>
  );
}

const EMPTY = 'Chưa có dữ liệu';

export const AnalyticsInsights: React.FC<AnalyticsInsightsProps> = ({
  period,
  tasks,
  sessions,
  accuracySummary,
  workTypeData,
  rules = [],
}) => {
  // Override 951666404/951666405: all 7 charts on by default ("thừa hơn thiếu").
  const [enabled, setEnabled] = useState<Set<OptionId>>(() => new Set(OPTIONS.map((o) => o.id)));

  const daily = useMemo(() => getDailyEstimateActual(tasks, sessions), [tasks, sessions]);
  const capacity = useMemo(() => getCapacityUtilization(sessions, rules), [sessions, rules]);
  const weeklyTarget = useMemo(() => rules.reduce((sum, rule) => sum + (rule.workMinutes || 0), 0), [rules]);
  const velocity = useMemo(() => getWeeklyVelocity(sessions, weeklyTarget), [sessions, weeklyTarget]);
  const referenceDate = new Date().toISOString().slice(0, 10);
  const age = useMemo(() => getTaskAgeBuckets(tasks, referenceDate), [tasks, referenceDate]);
  const split = useMemo(() => getCategorySplit(sessions, tasks), [sessions, tasks]);
  const bias = useMemo(() => getEstimationBias(tasks, sessions), [tasks, sessions]);
  const focus = useMemo(() => getFocusSplit(sessions, tasks), [sessions, tasks]);

  const overCapacityDays = capacity.items.filter((cell) => cell.minutes > 8).length;
  const visible = OPTIONS.filter((option) => enabled.has(option.id));

  const toggle = (id: OptionId) => setEnabled((current) => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  const chart: Record<OptionId, React.ReactElement> = {
    acc: (
      <CardFrame
        id="acc"
        title="Ước tính vs Thực tế theo ngày"
        subtitle={`rolling accuracy 7 ngày · ${period}`}
        why="Đường liền là ước tính, đứt nét là thực tế, xanh là accuracy 7 ngày — thấy ngay mình đang sửa được không."
        empty={daily.items.length === 0 ? EMPTY : undefined}
      >
        {legend([
          { label: 'Ước tính', color: 'var(--cat-1)' },
          { label: 'Thực tế', color: 'var(--cat-3)' },
          { label: 'Accuracy 7d', color: 'var(--cat-2)' },
        ])}
        <DailyChart items={daily.items} />
        {daily.skipped > 0 && <p className="udz-skip-note">Bỏ qua {daily.skipped} bản ghi thiếu ngày/giờ ước tính.</p>}
      </CardFrame>
    ),
    heat: (
      <CardFrame
        id="heat"
        title="Capacity utilization heatmap"
        subtitle="4 tuần × 7 ngày · giờ/ngày"
        why="Ô càng đậm giờ thực tế càng cao; hàng loạt ô đậm cùng thứ là quá tải lặp lại."
        empty={capacity.items.length === 0 ? EMPTY : undefined}
      >
        {legend([{ label: '0h → 8h+', color: 'var(--cat-1)', ramp: true }])}
        <HeatChart cells={capacity.items} />
      </CardFrame>
    ),
    vel: (
      <CardFrame
        id="vel"
        title="Velocity vs target theo tuần"
        subtitle="giờ hoàn thành · target từ capacityRules"
        why="Đường gạch đứt là mục tiêu suy từ capacityRules, không phải số cố định — đo nhịp giao việc."
        empty={velocity.items.length === 0 ? EMPTY : undefined}
      >
        {legend([
          { label: 'Velocity', color: 'var(--cat-2)' },
          { label: `Target ${(weeklyTarget / 60).toFixed(0)}h`, color: 'var(--fg-muted)' },
        ])}
        <VelocityChart items={velocity.items} />
      </CardFrame>
    ),
    age: (
      <CardFrame
        id="age"
        title="Task age / overdue aging"
        subtitle="0–3 / 4–7 / >7 ngày"
        why="Task già là rủi ro bị quên; nhóm >7 ngày dùng màu trạng thái để quét nhanh."
        empty={age.items.length === 0 ? `${EMPTY}${age.reason ? ` — ${age.reason}` : ''}` : undefined}
      >
        {legend([
          { label: '0–3 ngày', color: 'var(--cat-4)' },
          { label: '4–7 ngày', color: 'var(--cat-2)' },
          { label: '>7 ngày', color: 'var(--warning)' },
        ])}
        <AgeChart items={age.items} />
        {age.skipped > 0 && <p className="udz-skip-note">Bỏ qua {age.skipped} tác vụ thiếu completedAt — không gán 0 ngày giả.</p>}
      </CardFrame>
    ),
    mix: (
      <CardFrame
        id="mix"
        title="Work type mix"
        subtitle="tỷ lệ giờ thực tế"
        why="Donut + legend số giờ và phần trăm: kiểm tra mất cân bằng giữa build và review."
        empty={split.items.length === 0 ? EMPTY : undefined}
      >
        <MixChart items={split.items} />
        {split.unknownCount > 0 && <p className="udz-skip-note">Bỏ qua {split.unknownCount} phiên không phân loại được workType.</p>}
      </CardFrame>
    ),
    bias: (
      <CardFrame
        id="bias"
        title="Estimation bias theo cohort"
        subtitle={biasFromAccuracy(accuracySummary)}
        why="Dương = underestimate (tím), âm = overestimate (xanh), trục 0 rõ ràng — chỉnh ước tính đúng nhóm."
        empty={bias.items.length === 0 ? `${EMPTY}${bias.reason ? ` — ${bias.reason}` : ''}` : undefined}
      >
        {legend([
          { label: 'Underestimate (+)', color: 'var(--bias-under)' },
          { label: 'Overestimate (−)', color: 'var(--bias-over)' },
        ])}
        <BiasChart items={bias.items} />
        {bias.skipped > 0 && <p className="udz-skip-note">Bỏ qua {bias.skipped} bản ghi thiếu cohort hoặc completedAt.</p>}
      </CardFrame>
    ),
    focus: (
      <CardFrame
        id="focus"
        title="Focus vs Meeting / Review"
        subtitle="2 thanh ngang · giờ/ngày trung bình"
        why="Giờ làm việc cao nhưng focus thấp là tín hiệu bị ngắt; dương thực tế hơn cả tổng giờ."
        empty={focus.classifiedCount === 0 || focus.unknownCount > focus.classifiedCount
          ? 'Chưa có dữ liệu phân loại'
          : undefined}
      >
        {focus.classifiedCount > 0 && focus.unknownCount <= focus.classifiedCount ? (
          <FocusBars focusMinutes={focus.focusMinutes} interruptedMinutes={focus.interruptedMinutes} classifiedCount={focus.classifiedCount} />
        ) : null}
        {focus.skipped > 0 && <p className="udz-skip-note">Bỏ qua {focus.skipped} phiên thiếu ngày hoặc thời lượng.</p>}
      </CardFrame>
    ),
  };

  return (
    <div className="udz-analytics">
      <div className="udz-hero">
        <div className="udz-hero-main">
          <span className="udz-eyebrow">Insight chính · {period}</span>
          <strong data-testid="analytics-hero-variance">
            {accuracySummary.overallEstimateHours > 0 && accuracySummary.overallActualHours > 0
              ? `${accuracySummary.overallVariancePercent >= 0 ? '+' : ''}${accuracySummary.overallVariancePercent}%`
              : '—'}
          </strong>
          <Text type="secondary">{accuracySummary.insightTip}</Text>
        </div>
        <div className="udz-insight"><span>Độ chính xác ước tính</span><strong data-testid="analytics-hero-accuracy">{accuracySummary.overallAccuracyPercent}%</strong></div>
        <div className="udz-insight"><span>Tổng thực tế</span><strong>{accuracySummary.overallActualHours}h</strong></div>
        <div className="udz-insight"><span>Ngày vượt capacity</span><strong>{overCapacityDays}</strong></div>
      </div>

      <div className="udz-controls">
        <Text type="secondary">Bật/tắt 7 chart:</Text>
        {OPTIONS.map((option) => (
          <button
            type="button"
            key={option.id}
            className={`udz-opt-chip${enabled.has(option.id) ? ' on' : ''}`}
            data-opt-toggle={option.id}
            aria-pressed={enabled.has(option.id)}
            onClick={() => toggle(option.id)}
          >
            {option.name}
          </button>
        ))}
        <Button size="small" onClick={() => setEnabled(new Set(OPTIONS.map((o) => o.id)))}>Bật tất cả</Button>
        <Button size="small" onClick={() => setEnabled(new Set())}>Tắt tất cả</Button>
      </div>

      <div className="udz-chart-grid">
        {visible.map((option) => <React.Fragment key={option.id}>{chart[option.id]}</React.Fragment>)}
      </div>
      {workTypeData.length === 0 && sessions.length === 0 && (
        <div className="udz-empty">{EMPTY} — chưa có phiên làm việc nào trong kỳ này.</div>
      )}
    </div>
  );
};

/* ---------------- SVG chart bodies (pure presentational, no chart library) ---------------- */

function DailyChart({ items }: { items: ReturnType<typeof getDailyEstimateActual>['items'] }) {
  const w = 640, h = 210, pad = { l: 38, r: 12, t: 12, b: 26 };
  const max = Math.max(1, ...items.map((d) => (d.estimateMinutes + d.actualMinutes) / 60));
  const x = (i: number) => pad.l + ((w - pad.l - pad.r) * (i + 0.5)) / Math.max(1, items.length);
  const y = (v: number) => pad.t + ((max - v) / max) * (h - pad.t - pad.b);
  const path = (pick: (d: typeof items[number]) => number) =>
    items.map((d, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(Math.min(max, pick(d) / 60)).toFixed(1)}`).join(' ');
  return (
    <svg className="udz-svg" viewBox={`0 0 ${w} ${h}`} role="img" aria-label="Ước tính, thực tế và accuracy trượt 7 ngày theo ngày">
      <title>Ước tính vs Thực tế theo ngày</title>
      {[0, 0.5, 1].map((r) => <line key={r} className="udz-grid" x1={pad.l} y1={y(max * r)} x2={w - pad.r} y2={y(max * r)} />)}
      <path d={path((d) => d.estimateMinutes)} fill="none" stroke="var(--cat-1)" strokeWidth="2" />
      <path d={path((d) => d.actualMinutes)} fill="none" stroke="var(--cat-3)" strokeWidth="2" strokeDasharray="5 3" />
      {items.map((d, i) => <text key={d.date} className="udz-axis" x={x(i)} y={h - 8} textAnchor="middle">{d.date.slice(5)}</text>)}
    </svg>
  );
}

function HeatChart({ cells }: { cells: ReturnType<typeof getCapacityUtilization>['items'] }) {
  const w = 640, h = 224, pad = { l: 38, r: 12, t: 12, b: 28 };
  const cw = (w - pad.l - pad.r) / 7;
  const ch = (h - pad.t - pad.b) / 4;
  const ramp = ['var(--seq-1)', 'var(--seq-2)', 'var(--seq-3)', 'var(--seq-4)', 'var(--seq-5)', 'var(--seq-6)'];
  const bucket = (minutes: number) => Math.min(5, Math.floor(minutes / 2));
  return (
    <svg className="udz-svg" viewBox={`0 0 ${w} ${h}`} role="img" aria-label="Utilization 4 tuần theo thứ trong tuần">
      <title>Capacity utilization heatmap</title>
      {INSIGHT_WEEKDAY_LABELS.map((label, c) => <text key={label} className="udz-axis" x={pad.l + cw * (c + 0.5)} y={h - 9} textAnchor="middle">{label}</text>)}
      {cells.map((cell) => (
        <rect
          key={`${cell.week}-${cell.dayOfWeek}`}
          x={pad.l + cw * (((cell.dayOfWeek + 6) % 7)) + 2}
          y={pad.t + ch * cell.week + 2}
          width={cw - 4}
          height={ch - 4}
          rx="3"
          fill={ramp[bucket(cell.minutes)]}
          stroke="var(--border)"
        >
          <title>Tuần {cell.week + 1} · {INSIGHT_WEEKDAY_LABELS[(cell.dayOfWeek + 6) % 7]} · {cell.minutes.toFixed(1)}h</title>
        </rect>
      ))}
    </svg>
  );
}

function VelocityChart({ items }: { items: ReturnType<typeof getWeeklyVelocity>['items'] }) {
  const w = 640, h = 210, pad = { l: 38, r: 12, t: 12, b: 26 };
  const max = Math.max(1, ...items.map((d) => Math.max(d.actualMinutes, d.targetMinutes) / 60));
  const x = (i: number) => pad.l + ((w - pad.l - pad.r) * (i + 0.5)) / items.length;
  const y = (v: number) => pad.t + ((max - v) / max) * (h - pad.t - pad.b);
  const target = items[0]?.targetMinutes ?? 0;
  const path = items.map((d, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(d.actualMinutes / 60).toFixed(1)}`).join(' ');
  return (
    <svg className="udz-svg" viewBox={`0 0 ${w} ${h}`} role="img" aria-label={`Velocity ${items.length} tuần so với target ${(target / 60).toFixed(0)} giờ`}>
      <title>Velocity so với target</title>
      {target > 0 && <line x1={pad.l} y1={y(target / 60)} x2={w - pad.r} y2={y(target / 60)} stroke="var(--fg-muted)" strokeWidth="2" strokeDasharray="6 4" />}
      {target > 0 && <text className="udz-axis" x={w - pad.r} y={y(target / 60) - 5} textAnchor="end">target {(target / 60).toFixed(0)}h</text>}
      <path d={path} fill="none" stroke="var(--cat-2)" strokeWidth="2" />
      {items.map((d, i) => <circle key={d.week} cx={x(i)} cy={y(d.actualMinutes / 60)} r="4" fill="var(--cat-2)" />)}
      {items.map((d, i) => <text key={`${d.week}-l`} className="udz-axis" x={x(i)} y={h - 8} textAnchor="middle">{d.week.slice(5)}</text>)}
    </svg>
  );
}

function AgeChart({ items }: { items: ReturnType<typeof getTaskAgeBuckets>['items'] }) {
  const w = 640, h = 210, pad = { l: 78, r: 12, t: 12, b: 26 };
  const max = Math.max(1, ...items.map((d) => d.count));
  const rowH = (h - pad.t - pad.b) / Math.max(1, items.length);
  const colors = ['var(--cat-4)', 'var(--cat-2)', 'var(--warning)'];
  return (
    <svg className="udz-svg" viewBox={`0 0 ${w} ${h}`} role="img" aria-label="Số task theo độ tuổi 0-3, 4-7 và trên 7 ngày">
      <title>Task age buckets</title>
      {items.map((d, i) => {
        const barW = (d.count / max) * (w - pad.l - pad.r);
        const color = colors[['0–3 ngày', '4–7 ngày', '>7 ngày'].indexOf(d.label)] ?? 'var(--cat-1)';
        const y = pad.t + rowH * i + rowH * 0.28;
        return (
          <g key={`${d.cohort}-${d.label}`}>
            <text className="udz-axis" x={4} y={y + 11} style={{ fill: 'var(--fg-secondary)' }}>{`${d.cohort} · ${d.label}`}</text>
            <rect x={pad.l} y={y} width={Math.max(0, barW - 2)} height={Math.min(18, rowH * 0.5)} rx="3" fill={color} />
          </g>
        );
      })}
    </svg>
  );
}

function MixChart({ items }: { items: ReturnType<typeof getCategorySplit>['items'] }) {
  const w = 640, h = 210, cx = 150, cy = 105, R = 74, r = 44;
  const total = items.reduce((sum, slice) => sum + slice.minutes, 0);
  const palette = ['var(--cat-1)', 'var(--cat-2)', 'var(--cat-3)', 'var(--cat-4)'];
  let start = -Math.PI / 2;
  const arcs = items.map((slice, i) => {
    const end = start + (slice.minutes / total) * Math.PI * 2;
    const large = end - start > Math.PI ? 1 : 0;
    const point = (radius: number, angle: number) => `${(cx + radius * Math.cos(angle)).toFixed(1)} ${(cy + radius * Math.sin(angle)).toFixed(1)}`;
    const d = `M${point(R, start)} A${R} ${R} 0 ${large} 1 ${point(R, end)} L${point(r, end)} A${r} ${r} 0 ${large} 0 ${point(r, start)} Z`;
    start = end;
    return <path key={slice.label} d={d} fill={palette[i % palette.length]} stroke="var(--surface)" strokeWidth="2" />;
  });
  return (
    <svg className="udz-svg" viewBox={`0 0 ${w} ${h}`} role="img" aria-label="Phân bố giờ thực tế theo loại công việc">
      <title>Work type mix</title>
      {arcs}
      <text className="udz-axis" x={cx} y={cy} textAnchor="middle" style={{ fontSize: 16, fill: 'var(--fg)' }}>{total.toFixed(1)}h</text>
      {items.map((slice, i) => (
        <g key={`${slice.label}-legend`}>
          <rect x={300} y={36 + i * 36} width={10} height={10} rx={2} fill={palette[i % palette.length]} />
          <text className="udz-axis" x={318} y={46 + i * 36} style={{ fill: 'var(--fg)' }}>{slice.label}</text>
          <text className="udz-axis" x={300} y={60 + i * 36}>{slice.minutes.toFixed(1)}h · {slice.percent}%</text>
        </g>
      ))}
    </svg>
  );
}

function BiasChart({ items }: { items: ReturnType<typeof getEstimationBias>['items'] }) {
  const w = 640, h = 260, pad = { l: 120, r: 16, t: 14, b: 28 };
  const mid = pad.l + (w - pad.l - pad.r) * 0.55;
  const sx = (v: number) => mid + (v / 100) * (v >= 0 ? w - pad.r - mid : mid - pad.l);
  const rowH = (h - pad.t - pad.b) / items.length;
  return (
    <svg className="udz-svg" viewBox={`0 0 ${w} ${h}`} role="img" aria-label="Độ lệch ước tính theo cohort, trục 0 rõ">
      <title>Estimation bias theo cohort</title>
      {[-100, -50, 0, 50, 100].map((tick) => (
        <g key={tick}>
          <line className="udz-grid" x1={sx(tick)} y1={pad.t} x2={sx(tick)} y2={h - pad.b} />
          <text className="udz-axis" x={sx(tick)} y={h - 9} textAnchor="middle">{`${tick > 0 ? '+' : ''}${tick}%`}</text>
        </g>
      ))}
      <text className="udz-axis" x={mid + 6} y={pad.t + 10} style={{ fill: 'var(--bias-under)' }}>underestimate →</text>
      {items.map((d, i) => {
        const x = sx(d.variancePercent);
        const x0 = Math.min(mid, x);
        const y = pad.t + rowH * i + rowH * 0.24;
        return (
          <g key={d.cohort}>
            <text className="udz-axis" x={4} y={y + 11} style={{ fill: 'var(--fg-secondary)' }}>{d.cohort}</text>
            <rect x={x0} y={y} width={Math.max(2, Math.abs(x - mid))} height={Math.min(18, rowH * 0.5)} rx="3" fill={d.variancePercent >= 0 ? 'var(--bias-under)' : 'var(--bias-over)'} />
          </g>
        );
      })}
    </svg>
  );
}

function FocusBars({ focusMinutes, interruptedMinutes, classifiedCount }: { focusMinutes: number; interruptedMinutes: number; classifiedCount: number }) {
  const total = Math.max(1, focusMinutes + interruptedMinutes);
  const scale = (v: number) => `${Math.round((v / total) * 100)}%`;
  return (
    <div className="udz-focus-bars">
      <div className="udz-focus-bar-row">
        <span>Tập trung</span>
        <div className="udz-focus-track"><i style={{ width: scale(focusMinutes), background: 'var(--cat-2)' }} /></div>
        <strong>{(focusMinutes / Math.max(1, classifiedCount) / 60).toFixed(1)}h</strong>
      </div>
      <div className="udz-focus-bar-row">
        <span>Bị ngắt</span>
        <div className="udz-focus-track"><i style={{ width: scale(interruptedMinutes), background: 'var(--cat-3)' }} /></div>
        <strong>{(interruptedMinutes / Math.max(1, classifiedCount) / 60).toFixed(1)}h</strong>
      </div>
    </div>
  );
}
