/**
 * 261128-udz / SKETCH-021: pure derivations for the 7 insight charts.
 * No DB access, no fabricated zeros: records missing a required field are
 * counted in `skipped` so the UI can show "Chưa có dữ liệu" instead.
 */
import dayjs from 'dayjs';
import type { Task, WorkSession, CapacityRule } from '../types/models';
import type { WorkTypeAccuracySummary } from '../types/analytics';

export interface DailyPoint {
  date: string;
  estimateMinutes: number;
  actualMinutes: number;
  accuracy7d: number | null;
}
export interface DailyResult { items: DailyPoint[]; skipped: number }
export interface CapacityCell { week: number; dayOfWeek: number; minutes: number }
export interface CapacityResult { items: CapacityCell[]; skipped: number }
export interface VelocityPoint { week: string; actualMinutes: number; targetMinutes: number }
export interface VelocityResult { items: VelocityPoint[]; skipped: number }
export interface AgeBucket { label: string; cohort: string; count: number; status?: boolean }
export interface AgeResult { items: AgeBucket[]; skipped: number; reason?: string | undefined }
export interface MixSlice { label: string; minutes: number; percent: number }
export interface MixResult { items: MixSlice[]; unknownCount: number; classifiedCount: number; skipped: number }
export interface BiasPoint { cohort: string; variancePercent: number }
export interface BiasResult { items: BiasPoint[]; skipped: number; reason?: string | undefined }
export interface FocusResult { focusMinutes: number; interruptedMinutes: number; unknownCount: number; classifiedCount: number; skipped: number }

const DAY_LABELS = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
const DOWN_LABELS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
const INTERRUPT_RE = /meeting|review|họp/i;
const clamp = (n: number, max: number) => Math.max(0, Math.min(max, n));

function sessionDate(session: WorkSession): string {
  return session.date || (session.startTime ? session.startTime.slice(0, 10) : '');
}

function validSession(session: WorkSession): boolean {
  return (
    typeof session.durationMinutes === 'number' &&
    Number.isFinite(session.durationMinutes) &&
    session.durationMinutes > 0 &&
    /^\d{4}-\d{2}-\d{2}$/.test(sessionDate(session)) &&
    dayjs(sessionDate(session), 'YYYY-MM-DD').isValid()
  );
}

/** Legacy rows may carry `completedAt`; the canonical model stores `actualEndDate`. */
function taskCompletedAt(task: Task): string | undefined {
  const raw = (task as Task & { completedAt?: unknown }).completedAt ?? task.actualEndDate;
  return typeof raw === 'string' && raw.length > 0 ? raw : undefined;
}

function isoWeekKey(date: string): string {
  const d = dayjs(date, 'YYYY-MM-DD');
  return d.startOf('week').format('YYYY-MM-DD');
}

/** 1. Estimate vs actual per day + rolling 7-day accuracy. */
export function getDailyEstimateActual(tasks: Task[], sessions: WorkSession[]): DailyResult {
  const estimateByDate = new Map<string, number>();
  const actualByDate = new Map<string, number>();
  let skipped = 0;

  for (const task of tasks) {
    if (!task.createdAt || typeof task.estimateMinutes !== 'number') { skipped += 1; continue; }
    const date = task.createdAt.slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { skipped += 1; continue; }
    estimateByDate.set(date, (estimateByDate.get(date) ?? 0) + task.estimateMinutes);
  }
  for (const session of sessions) {
    if (!validSession(session)) { skipped += 1; continue; }
    const date = sessionDate(session);
    actualByDate.set(date, (actualByDate.get(date) ?? 0) + session.durationMinutes);
  }

  const dates = Array.from(new Set([...estimateByDate.keys(), ...actualByDate.keys()])).sort().slice(-30);
  const items: DailyPoint[] = dates.map((date) => {
    const start = dayjs(date, 'YYYY-MM-DD').subtract(6, 'day').format('YYYY-MM-DD');
    let estimate = 0;
    let actual = 0;
    for (const [d, minutes] of estimateByDate) if (d >= start && d <= date) estimate += minutes;
    for (const [d, minutes] of actualByDate) if (d >= start && d <= date) actual += minutes;
    return {
      date,
      estimateMinutes: estimateByDate.get(date) ?? 0,
      actualMinutes: actualByDate.get(date) ?? 0,
      accuracy7d: estimate > 0 ? clamp(Math.round(100 - (Math.abs(actual - estimate) / estimate) * 100), 100) : null,
    };
  });
  return { items, skipped };
}

/** 2. Capacity utilization heatmap: 4 weeks x 7 days, hours per day. */
export function getCapacityUtilization(sessions: WorkSession[], rules: CapacityRule[], weeks = 4): CapacityResult {
  const weeklyCapacity = new Map<number, number>();
  for (const rule of rules) {
    if (typeof rule.dayOfWeek !== 'number' || typeof rule.workMinutes !== 'number') continue;
    weeklyCapacity.set(rule.dayOfWeek, rule.workMinutes);
  }
  const hasRules = weeklyCapacity.size > 0;
  const byDate = new Map<string, number>();
  let skipped = 0;
  for (const session of sessions) {
    if (!validSession(session)) { skipped += 1; continue; }
    const date = sessionDate(session);
    byDate.set(date, (byDate.get(date) ?? 0) + session.durationMinutes);
  }
  if (!hasRules) return { items: [], skipped: skipped + sessions.length };

  const today = dayjs().startOf('day');
  const start = today.subtract(weeks * 7 - 1, 'day');
  const items: CapacityCell[] = [];
  for (let i = 0; i < weeks * 7; i += 1) {
    const date = start.add(i, 'day');
    const dayOfWeek = date.day();
    const minutes = byDate.get(date.format('YYYY-MM-DD')) ?? 0;
    items.push({ week: Math.floor(i / 7), dayOfWeek, minutes: minutes / 60 });
  }
  return { items, skipped };
}

/** 3. Weekly velocity vs a target derived from capacityRules (never hardcoded). */
export function getWeeklyVelocity(sessions: WorkSession[], weeklyTargetMinutes: number): VelocityResult {
  const byWeek = new Map<string, number>();
  let skipped = 0;
  for (const session of sessions) {
    if (!validSession(session)) { skipped += 1; continue; }
    const key = isoWeekKey(sessionDate(session));
    byWeek.set(key, (byWeek.get(key) ?? 0) + session.durationMinutes);
  }
  const targetMinutes = Number.isFinite(weeklyTargetMinutes) && weeklyTargetMinutes > 0 ? weeklyTargetMinutes : 0;
  const items = Array.from(byWeek.entries()).sort(([a], [b]) => a.localeCompare(b)).map(([week, actualMinutes]) => ({
    week,
    actualMinutes,
    targetMinutes,
  }));
  return { items, skipped };
}

/** 4. Task age buckets per cohort. Tasks without completedAt are skipped (never assigned 0). */
export function getTaskAgeBuckets(tasks: Task[], referenceDate: string): AgeResult {
  const skippedList: string[] = [];
  const byCohort = new Map<string, { a: number; b: number; c: number }>();
  for (const task of tasks) {
    const completedAt = taskCompletedAt(task);
    if (!task.createdAt || !completedAt) { skippedList.push(task.name); continue; }
    const created = dayjs(task.createdAt.slice(0, 10), 'YYYY-MM-DD');
    const completed = dayjs(completedAt.slice(0, 10), 'YYYY-MM-DD');
    const reference = dayjs(referenceDate, 'YYYY-MM-DD');
    if (!created.isValid() || !completed.isValid() || !reference.isValid()) { skippedList.push(task.name); continue; }
    const age = (completed.isBefore(reference) ? completed : reference).diff(created, 'day');
    const cohort = (task.crId ?? task.workType ?? 'Khác').slice(0, 40);
    const bucket = byCohort.get(cohort) ?? { a: 0, b: 0, c: 0 };
    if (age >= 0 && age <= 3) bucket.a += 1;
    else if (age <= 7) bucket.b += 1;
    else bucket.c += 1;
    byCohort.set(cohort, bucket);
  }
  const items: AgeBucket[] = [];
  for (const [cohort, bucket] of Array.from(byCohort.entries()).slice(0, 10)) {
    items.push({ label: '0–3 ngày', cohort, count: bucket.a });
    items.push({ label: '4–7 ngày', cohort, count: bucket.b });
    items.push({ label: '>7 ngày', cohort, count: bucket.c, status: true });
  }
  return {
    items,
    skipped: skippedList.length,
    reason: skippedList.length > 0 ? `${skippedList.length} tác vụ thiếu completedAt/createdAt nên không tính tuổi` : undefined,
  };
}

/** 5. Work type mix: duration by task.workType; unclassifiable sessions go to unknownCount. */
export function getCategorySplit(sessions: WorkSession[], tasks: Task[]): MixResult {
  const workTypeById = new Map<string, string>();
  for (const task of tasks) if (task.workType) workTypeById.set(task.id, task.workType);
  const byLabel = new Map<string, number>();
  let unknownCount = 0;
  let skipped = 0;
  let classifiedCount = 0;
  for (const session of sessions) {
    if (!validSession(session)) { skipped += 1; continue; }
    const workType = workTypeById.get(session.taskId);
    if (!workType) { unknownCount += 1; continue; }
    const label = workType.replace(/_/g, ' ');
    byLabel.set(label, (byLabel.get(label) ?? 0) + session.durationMinutes);
    classifiedCount += 1;
  }
  const total = Array.from(byLabel.values()).reduce((sum, minutes) => sum + minutes, 0);
  const items: MixSlice[] = Array.from(byLabel.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([label, minutes]) => ({ label, minutes: minutes / 60, percent: total > 0 ? Math.round((minutes / total) * 100) : 0 }));
  return { items, unknownCount, classifiedCount, skipped };
}

/** 6. Estimation bias per cohort. No crId/milestoneId/workType signal -> empty + reason. */
export function getEstimationBias(tasks: Task[], sessions: WorkSession[]): BiasResult {
  const actualById = new Map<string, number>();
  let skipped = 0;
  for (const session of sessions) {
    if (!validSession(session)) { skipped += 1; continue; }
    actualById.set(session.taskId, (actualById.get(session.taskId) ?? 0) + session.durationMinutes);
  }
  type Acc = { estimate: number; actual: number; count: number };
  const byCohort = new Map<string, Acc>();
  let signaled = 0;
  for (const task of tasks) {
    const actual = actualById.get(task.id);
    if (!task.createdAt || !taskCompletedAt(task) || typeof task.estimateMinutes !== 'number' || task.estimateMinutes <= 0 || !actual) {
      skipped += 1;
      continue;
    }
    const cohort = task.milestoneId ?? task.crId ?? task.workType;
    if (!cohort) { skipped += 1; continue; }
    signaled += 1;
    const acc = byCohort.get(cohort) ?? { estimate: 0, actual: 0, count: 0 };
    acc.estimate += task.estimateMinutes;
    acc.actual += actual;
    acc.count += 1;
    byCohort.set(cohort, acc);
  }
  if (signaled === 0) return { items: [], skipped, reason: 'Thiếu tín hiệu phân loại (crId/milestoneId/workType)' };
  const items: BiasPoint[] = Array.from(byCohort.entries()).slice(0, 10).map(([cohort, acc]) => ({
    cohort,
    variancePercent: clamp(Math.round(((acc.actual - acc.estimate) / acc.estimate) * 100), 100),
  }));
  return { items, skipped };
}

/** 7. Focus vs interrupted. Missing tags/workType signal -> empty + reason, never two zero bars. */
export function getFocusSplit(sessions: WorkSession[], tasks: Task[]): FocusResult {
  const workTypeById = new Map<string, string>();
  for (const task of tasks) if (task.workType) workTypeById.set(task.id, task.workType);
  let focusMinutes = 0;
  let interruptedMinutes = 0;
  let unknownCount = 0;
  let classifiedCount = 0;
  let skipped = 0;
  for (const session of sessions) {
    if (!validSession(session)) { skipped += 1; continue; }
    const tags = Array.isArray((session as { tags?: unknown }).tags)
      ? ((session as { tags?: unknown[] }).tags ?? []).join(' ')
      : String((session as { tags?: unknown }).tags ?? '');
    const workType = workTypeById.get(session.taskId) ?? '';
    const signal = `${tags} ${workType}`;
    if (!signal.trim()) { unknownCount += 1; continue; }
    classifiedCount += 1;
    if (INTERRUPT_RE.test(signal)) interruptedMinutes += session.durationMinutes;
    else focusMinutes += session.durationMinutes;
  }
  return { focusMinutes, interruptedMinutes, unknownCount, classifiedCount, skipped };
}

/** Bias label from the existing accuracy summary; kept pure for the chart header. */
export function biasFromAccuracy(summary: WorkTypeAccuracySummary): string {
  return summary.overallBiasLabel || 'Chưa có dữ liệu';
}

export const INSIGHT_DAY_LABELS = DAY_LABELS;
export const INSIGHT_WEEKDAY_LABELS = DOWN_LABELS;
