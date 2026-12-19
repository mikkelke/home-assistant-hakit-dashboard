/** Body composition from the scale: fat and fat-free mass per weighing, skeletal muscle from the imported Huawei
 * history and, for live weighings, from impedance, plus the goals, the split of a loss and the offset to a body scan.
 * The personal numbers (height, birth year, goals, scan) come from the `body_profile` system document, never from here. */
import { DAY_MS, HOUR_MS, weeklyRate, type TrendPoint, type Weighing } from './weighings';

const CURRENT_MS = 14 * DAY_MS;
const MONTH_WINDOW_MS = 30 * DAY_MS;
const PEAK_LOOKBACK_MS = 365 * DAY_MS;
const PEAK_MIN_WEIGHINGS = 2;
const FAT_PACE_MS = 90 * DAY_MS;
const ETA_MAX_MS = 5 * 365 * DAY_MS;
/** A 30-day fall in fat-free mass beyond this is more than water. */
export const FAT_FREE_WARN_KG = -0.5;
const MUSCLE_NOW_WEIGHINGS = 5;
const SCAN_WINDOW_MS = 28 * DAY_MS;
/** Whole-body resistance outside this range, in ohm, is a failed contact rather than a reading. */
const OHM_RANGE: readonly [number, number] = [250, 1000];
/** A change smaller than this is not a loss worth splitting. */
const LOSS_MIN_KG = 0.3;

export interface MuscleModel {
  heightCm: number;
  birthYear: number;
  /** Added to the impedance estimate so it continues the imported history. */
  offsetKg: number;
}

export interface BodyGoals {
  fatPctBelow: number | null;
  weightKgBelow: number | null;
}

export interface BodyScan {
  /** Local midnight of the scan day. */
  ts: number;
  fatPct: number;
  fatKg: number | null;
}

export interface BodyProfile {
  muscle: MuscleModel | null;
  goals: BodyGoals | null;
  scan: BodyScan | null;
}

export const BODY_PROFILE_KEY = 'body_profile';

const finite = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const record = (v: unknown): Record<string, unknown> | null =>
  v != null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;

function scanDay(raw: unknown): number | null {
  const m = typeof raw === 'string' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw) : null;
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime() : null;
}

/** The parts of the document that are complete; null when none is. */
export function parseBodyProfile(value: unknown): BodyProfile | null {
  const doc = record(value);
  if (!doc) return null;
  const heightCm = finite(doc.height_cm);
  const birthYear = finite(doc.birth_year);
  const offsetKg = finite(doc.skeletal_muscle_offset_kg) ?? 0;
  const muscle = heightCm != null && heightCm > 0 && birthYear != null ? { heightCm, birthYear, offsetKg } : null;
  const g = record(doc.goals);
  const fatPct = finite(g?.fat_pct_below);
  const weightKg = finite(g?.weight_kg_below);
  const fatPctBelow = fatPct != null && fatPct > 0 && fatPct < 100 ? fatPct : null;
  const weightKgBelow = weightKg != null && weightKg > 0 ? weightKg : null;
  const goals = fatPctBelow != null || weightKgBelow != null ? { fatPctBelow, weightKgBelow } : null;
  const s = record(doc.scan);
  const ts = scanDay(s?.date);
  const scanPct = finite(s?.fat_pct);
  const scan = ts != null && scanPct != null ? { ts, fatPct: scanPct, fatKg: finite(s?.fat_kg) } : null;
  return muscle || goals || scan ? { muscle, goals, scan } : null;
}

/** Janssen's bioimpedance equation for skeletal muscle in kg (height in cm, resistance in ohm), plus the calibration offset. */
export function muscleFromImpedance(ohm: number, ts: number, model: MuscleModel): number {
  const age = new Date(ts).getFullYear() - model.birthYear;
  return (0.401 * model.heightCm ** 2) / ohm + 3.825 - 0.071 * age + 5.102 + model.offsetKg;
}

export interface CompositionPoint {
  ts: number;
  kg: number;
  fatPct: number;
  fatKg: number;
  fatFreeKg: number;
  muscleKg: number | null;
  /** The muscle value comes from impedance rather than the imported history. */
  live: boolean;
}

/** Each weighing with a body fat reading, split into fat and fat-free kg, with skeletal muscle where it is known:
 * the imported value of the same hour, or after the history ends, the impedance estimate. */
export function compositionPoints(
  weighings: readonly Weighing[],
  muscleHistory: readonly TrendPoint[],
  model: MuscleModel | null
): CompositionPoint[] {
  const hour = (ts: number) => Math.floor(ts / HOUR_MS);
  const imported = new Map(muscleHistory.map(p => [hour(p.ts), p.value]));
  const historyEnd = muscleHistory.reduce((end, p) => Math.max(end, p.ts), -Infinity);
  const out: CompositionPoint[] = [];
  for (const w of weighings) {
    if (w.fatPct == null) continue;
    const fatKg = (w.kg * w.fatPct) / 100;
    const live = model != null && w.ohm != null && w.ohm >= OHM_RANGE[0] && w.ohm <= OHM_RANGE[1] && w.ts > historyEnd;
    const muscleKg = live ? muscleFromImpedance(w.ohm as number, w.ts, model) : (imported.get(hour(w.ts)) ?? null);
    out.push({ ts: w.ts, kg: w.kg, fatPct: w.fatPct, fatKg, fatFreeKg: w.kg - fatKg, muscleKg, live });
  }
  return out;
}

export interface Means {
  kg: number;
  fatPct: number;
  fatKg: number;
  fatFreeKg: number;
  muscleKg: number | null;
  count: number;
}

const avg = (values: number[]) => values.reduce((s, v) => s + v, 0) / values.length;

export function meansOf(points: readonly CompositionPoint[]): Means | null {
  if (points.length === 0) return null;
  const muscle = points.flatMap(p => (p.muscleKg == null ? [] : [p.muscleKg]));
  return {
    kg: avg(points.map(p => p.kg)),
    fatPct: avg(points.map(p => p.fatPct)),
    fatKg: avg(points.map(p => p.fatKg)),
    fatFreeKg: avg(points.map(p => p.fatFreeKg)),
    muscleKg: muscle.length ? avg(muscle) : null,
    count: points.length,
  };
}

/** The points after `from` up to and including `to`. */
const within = (points: readonly CompositionPoint[], from: number, to: number) => points.filter(p => p.ts > from && p.ts <= to);

export interface PeakMonth {
  /** Local midnight of the month's first day. */
  ts: number;
  means: Means;
}

/** The calendar month of the past year with the highest mean weight; null while that month is the current one. */
export function peakMonth(points: readonly CompositionPoint[], nowMs: number): PeakMonth | null {
  const months = new Map<number, CompositionPoint[]>();
  for (const p of within(points, nowMs - PEAK_LOOKBACK_MS, nowMs)) {
    const d = new Date(p.ts);
    const key = new Date(d.getFullYear(), d.getMonth(), 1).getTime();
    months.set(key, [...(months.get(key) ?? []), p]);
  }
  let best: PeakMonth | null = null;
  for (const [ts, list] of months) {
    const means = meansOf(list);
    if (means && list.length >= PEAK_MIN_WEIGHINGS && (!best || means.kg > best.means.kg)) best = { ts, means };
  }
  const now = new Date(nowMs);
  return best && best.ts !== new Date(now.getFullYear(), now.getMonth(), 1).getTime() ? best : null;
}

export interface BodySnapshot {
  latest: CompositionPoint;
  /** The last 14 days, or the latest weighing when there is none in them. */
  current: Means;
  last30: Means | null;
  prev30: Means | null;
  peak: PeakMonth | null;
}

export function bodySnapshot(points: readonly CompositionPoint[], nowMs: number): BodySnapshot | null {
  const latest = points[points.length - 1];
  if (!latest) return null;
  return {
    latest,
    current: meansOf(within(points, nowMs - CURRENT_MS, nowMs)) ?? (meansOf([latest]) as Means),
    last30: meansOf(within(points, nowMs - MONTH_WINDOW_MS, nowMs)),
    prev30: meansOf(within(points, nowMs - 2 * MONTH_WINDOW_MS, nowMs - MONTH_WINDOW_MS)),
    peak: peakMonth(points, nowMs),
  };
}

/** The 30 days against the 30 before them, in kg; null without weighings in both. */
export function thirtyDayChange(s: BodySnapshot, key: 'kg' | 'fatKg' | 'fatFreeKg'): number | null {
  return s.last30 && s.prev30 ? s.last30[key] - s.prev30[key] : null;
}

export type GoalStatus = 'met' | 'open' | 'warn';

export interface FatGoal {
  status: GoalStatus;
  goalPct: number;
  currentPct: number;
  pointsToGo: number;
  /** Fat to lose at today's fat-free mass. */
  fatKgToGo: number;
  /** Share of the way from the peak month's fat % to the goal, 0 to 1. */
  progress: number | null;
  fromPct: number | null;
  /** When the 90-day pace of fat loss reaches the goal. */
  etaTs: number | null;
}

export function fatGoal(points: readonly CompositionPoint[], s: BodySnapshot, goalPct: number, nowMs: number): FatGoal {
  const { fatPct, fatKg, fatFreeKg } = s.current;
  const fatKgToGo = Math.max(0, fatKg - (fatFreeKg * goalPct) / (100 - goalPct));
  const recent = within(points, nowMs - FAT_PACE_MS, nowMs).map(p => ({ ts: p.ts, value: p.fatKg }));
  const perWeek = weeklyRate(recent, FAT_PACE_MS);
  const etaMs = perWeek != null && perWeek < 0 ? (fatKgToGo / -perWeek) * 7 * DAY_MS : null;
  const fromPct = s.peak?.means.fatPct ?? null;
  const met = fatPct < goalPct;
  return {
    status: met ? 'met' : 'open',
    goalPct,
    currentPct: fatPct,
    pointsToGo: Math.max(0, fatPct - goalPct),
    fatKgToGo,
    progress: fromPct != null && fromPct > goalPct ? Math.min(1, Math.max(0, (fromPct - fatPct) / (fromPct - goalPct))) : null,
    fromPct,
    etaTs: !met && etaMs != null && etaMs <= ETA_MAX_MS ? nowMs + etaMs : null,
  };
}

export interface FatFreeGoal {
  status: GoalStatus;
  currentKg: number;
  change30: number;
}

/** Keeping the muscle: fat-free mass over the last 30 days against the 30 before. */
export function fatFreeGoal(s: BodySnapshot): FatFreeGoal | null {
  const change30 = thirtyDayChange(s, 'fatFreeKg');
  if (change30 == null) return null;
  return { status: change30 < FAT_FREE_WARN_KG ? 'warn' : 'met', currentKg: s.current.fatFreeKg, change30 };
}

export interface WeightGoal {
  status: GoalStatus;
  goalKg: number;
  currentKg: number;
  /** The first weighing of the run below the goal that lasts to the latest, while the goal is met. */
  reachedTs: number | null;
  kgToGo: number;
}

/** Met when the 14-day mean is below the goal, like the fat goal. */
export function weightGoal(points: readonly CompositionPoint[], s: BodySnapshot, goalKg: number): WeightGoal {
  const met = s.current.kg < goalKg;
  let reachedTs: number | null = null;
  for (const p of points) reachedTs = p.kg < goalKg ? (reachedTs ?? p.ts) : null;
  return {
    status: met ? 'met' : 'open',
    goalKg,
    currentKg: s.current.kg,
    reachedTs: met ? reachedTs : null,
    kgToGo: Math.max(0, s.current.kg - goalKg),
  };
}

export type LossLevel = 'fat' | 'mixed' | 'fluid';

export interface LossSplit {
  kg: number;
  fatKg: number;
  fatFreeKg: number;
  /** Change in skeletal muscle, part of the fat-free change. */
  muscleKg: number | null;
  /** Share of the moved mass that was fat, 0 to 1. */
  fatShare: number;
  /** How to read it; null when the weight did not fall. */
  level: LossLevel | null;
}

/** Where a change from `from` to `to` went: fat or fat-free mass. Below half fat the scale's split is mostly fluid. */
export function lossSplit(from: Means, to: Means): LossSplit {
  const fatKg = to.fatKg - from.fatKg;
  const fatFreeKg = to.fatFreeKg - from.fatFreeKg;
  const moved = Math.abs(fatKg) + Math.abs(fatFreeKg);
  const fatShare = moved > 0 ? Math.abs(fatKg) / moved : 0;
  const kg = to.kg - from.kg;
  const level: LossLevel | null = kg > -LOSS_MIN_KG ? null : fatShare >= 0.6 ? 'fat' : fatShare >= 0.5 ? 'mixed' : 'fluid';
  return {
    kg,
    fatKg,
    fatFreeKg,
    muscleKg: from.muscleKg != null && to.muscleKg != null ? to.muscleKg - from.muscleKg : null,
    fatShare,
    level,
  };
}

/** Today's skeletal muscle: the mean of the last five impedance estimates of the past 30 days. */
export function muscleNow(points: readonly CompositionPoint[], nowMs: number): number | null {
  const live = within(points, nowMs - MONTH_WINDOW_MS, nowMs)
    .filter(p => p.live && p.muscleKg != null)
    .slice(-MUSCLE_NOW_WEIGHINGS);
  return live.length ? avg(live.map(p => p.muscleKg as number)) : null;
}

export interface ScanOffset {
  scan: BodyScan;
  /** The scale's mean fat % in the four weeks up to the scan day. */
  scaleThenPct: number;
  /** Scan minus scale, in points. */
  offsetPct: number;
  /** Today's fat % moved onto the scan's scale. */
  onScanPct: number;
}

export function scanOffset(points: readonly CompositionPoint[], scan: BodyScan, currentPct: number): ScanOffset | null {
  const then = meansOf(within(points, scan.ts - SCAN_WINDOW_MS, scan.ts + DAY_MS));
  if (!then) return null;
  const offsetPct = scan.fatPct - then.fatPct;
  return { scan, scaleThenPct: then.fatPct, offsetPct, onScanPct: currentPct + offsetPct };
}
