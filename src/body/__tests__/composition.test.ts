import { describe, expect, it } from 'vitest';
import {
  bodySnapshot,
  compositionPoints,
  fatFreeGoal,
  fatGoal,
  lossSplit,
  muscleFromImpedance,
  muscleNow,
  parseBodyProfile,
  peakMonth,
  scanOffset,
  thirtyDayChange,
  weightGoal,
  type CompositionPoint,
  type Means,
  type MuscleModel,
} from '../composition';
import { DAY_MS, type Weighing } from '../weighings';

const H = 3_600_000;
/** Made-up values throughout. */
const MODEL: MuscleModel = { heightCm: 180, birthYear: 1990, offsetKg: -2 };
const NOW = new Date(2026, 5, 30, 12).getTime();

const point = (ts: number, kg: number, fatPct: number, muscleKg: number | null = null, live = false): CompositionPoint => ({
  ts,
  kg,
  fatPct,
  fatKg: (kg * fatPct) / 100,
  fatFreeKg: kg - (kg * fatPct) / 100,
  muscleKg,
  live,
});

/** One point a day for `days` days ending `endDaysAgo` before NOW, kg and fat % straight lines from `from` to `to`. */
function line(days: number, endDaysAgo: number, from: [number, number], to: [number, number]): CompositionPoint[] {
  return Array.from({ length: days }, (_, i) => {
    const f = days === 1 ? 1 : i / (days - 1);
    const ts = NOW - (endDaysAgo + days - 1 - i) * DAY_MS;
    return point(ts, from[0] + f * (to[0] - from[0]), from[1] + f * (to[1] - from[1]));
  });
}

const means = (kg: number, fatKg: number, muscleKg: number | null = null): Means => ({
  kg,
  fatKg,
  fatFreeKg: kg - fatKg,
  fatPct: (fatKg / kg) * 100,
  muscleKg,
  count: 5,
});

describe('parseBodyProfile', () => {
  it('reads a complete document', () => {
    const p = parseBodyProfile({
      height_cm: 180,
      birth_year: 1990,
      skeletal_muscle_offset_kg: -2,
      goals: { fat_pct_below: 16, weight_kg_below: 80 },
      scan: { date: '2023-03-14', fat_pct: 25, fat_kg: 20, lean_kg: 57, bone_kg: 3 },
    });
    expect(p?.muscle).toEqual(MODEL);
    expect(p?.goals).toEqual({ fatPctBelow: 16, weightKgBelow: 80 });
    expect(p?.scan).toEqual({ ts: new Date(2023, 2, 14).getTime(), fatPct: 25, fatKg: 20 });
  });

  it('keeps only the complete parts and is null without any', () => {
    expect(parseBodyProfile({ goals: { fat_pct_below: 16 } })).toEqual({
      muscle: null,
      goals: { fatPctBelow: 16, weightKgBelow: null },
      scan: null,
    });
    expect(parseBodyProfile({ height_cm: 180, scan: { date: '14.03.2023', fat_pct: 25 } })).toBeNull();
    expect(parseBodyProfile({ goals: { fat_pct_below: 100, weight_kg_below: -1 } })).toBeNull();
    expect(parseBodyProfile(null)).toBeNull();
    expect(parseBodyProfile('x')).toBeNull();
  });
});

describe('muscleFromImpedance', () => {
  it('follows the equation with the age in the weighing year', () => {
    const ts = new Date(2026, 3, 1).getTime();
    expect(muscleFromImpedance(450, ts, MODEL)).toBeCloseTo((0.401 * 180 * 180) / 450 + 3.825 - 0.071 * 36 + 5.102 - 2, 6);
    expect(muscleFromImpedance(500, ts, MODEL)).toBeLessThan(muscleFromImpedance(450, ts, MODEL));
  });
});

describe('compositionPoints', () => {
  const history = [
    { ts: Date.UTC(2026, 0, 5, 7), value: 33.1 },
    { ts: Date.UTC(2026, 1, 5, 7), value: 32.8 },
  ];
  const weighings: Weighing[] = [
    { ts: Date.UTC(2026, 0, 5, 7), kg: 80, fatPct: 20 },
    { ts: Date.UTC(2026, 0, 9, 7), kg: 80, fatPct: null },
    { ts: Date.UTC(2026, 1, 5, 7, 30), kg: 79, fatPct: 19 },
    { ts: Date.UTC(2026, 2, 1, 7), kg: 78, fatPct: 18, ohm: 460 },
    { ts: Date.UTC(2026, 2, 2, 7), kg: 78, fatPct: 18, ohm: 130 },
  ];

  it('splits fat and fat-free mass and joins muscle by the hour', () => {
    const out = compositionPoints(weighings, history, MODEL);
    expect(out).toHaveLength(4);
    expect(out[0].fatKg).toBeCloseTo(16);
    expect(out[0].fatFreeKg).toBeCloseTo(64);
    expect(out.map(p => p.muscleKg?.toFixed(2) ?? null)).toEqual([
      '33.10',
      '32.80',
      muscleFromImpedance(460, weighings[3].ts, MODEL).toFixed(2),
      null,
    ]);
    expect(out.map(p => p.live)).toEqual([false, false, true, false]);
  });

  it('has no live muscle without a model', () => {
    expect(compositionPoints(weighings, history, null)[2].muscleKg).toBeNull();
  });
});

describe('snapshot', () => {
  const points = [...line(20, 125, [86, 24], [86, 24]), ...line(100, 10, [86, 24], [80, 21]), ...line(10, 0, [80, 21], [79.5, 20.8])];

  it('finds the heaviest month of the past year', () => {
    const peak = peakMonth(points, NOW);
    expect(peak && new Date(peak.ts).getMonth()).toBe(1);
  });

  it('is not a peak while it is the current month', () => {
    expect(peakMonth(line(20, 0, [80, 20], [84, 21]), NOW)).toBeNull();
  });

  it('compares the last 30 days with the 30 before', () => {
    const s = bodySnapshot(points, NOW);
    expect(s?.current.count).toBe(14);
    expect(thirtyDayChange(s!, 'kg')).toBeLessThan(0);
    expect(thirtyDayChange({ ...s!, prev30: null }, 'kg')).toBeNull();
  });
});

describe('goals', () => {
  const points = [...line(120, 0, [86, 25], [80, 20])];
  const s = bodySnapshot(points, NOW)!;

  it('counts the fat to lose at today’s fat-free mass and dates it by the 90-day pace', () => {
    const g = fatGoal(points, s, 16, NOW);
    expect(g.status).toBe('open');
    expect(g.pointsToGo).toBeCloseTo(s.current.fatPct - 16);
    const toGo = s.current.fatKg - (s.current.fatFreeKg * 16) / 84;
    expect(g.fatKgToGo).toBeCloseTo(toGo);
    expect(g.etaTs).not.toBeNull();
    expect(g.etaTs!).toBeGreaterThan(NOW);
    expect(g.progress).toBeGreaterThan(0);
  });

  it('has no ETA while fat is not falling', () => {
    const flat = line(120, 0, [80, 22], [80, 22]);
    expect(fatGoal(flat, bodySnapshot(flat, NOW)!, 16, NOW).etaTs).toBeNull();
  });

  it('is met below the goal', () => {
    expect(fatGoal(points, s, 24, NOW).status).toBe('met');
  });

  it('warns when fat-free mass fell more than half a kilo in 30 days', () => {
    expect(fatFreeGoal({ ...s, last30: means(80, 16), prev30: means(80.8, 16) })?.status).toBe('warn');
    expect(fatFreeGoal({ ...s, last30: means(80, 16), prev30: means(80.4, 16) })?.status).toBe('met');
    expect(fatFreeGoal({ ...s, prev30: null })).toBeNull();
  });

  it('meets the weight goal by the 14-day mean and dates it from the run below it', () => {
    const pts = [point(1, 82, 20), point(2, 79, 20), point(3, 81, 20), point(4, 79.5, 20), point(5, 79, 20)];
    const snap = bodySnapshot(pts, 6)!;
    expect(snap.current.kg).toBeCloseTo(80.1);
    expect(weightGoal(pts, snap, 81)).toMatchObject({ status: 'met', reachedTs: 4 });
    expect(weightGoal(pts, snap, 80)).toMatchObject({ status: 'open', reachedTs: null, kgToGo: expect.closeTo(0.1) });
  });
});

describe('lossSplit', () => {
  it('reads mostly fat at 60 % or more', () => {
    const split = lossSplit(means(85, 20, 32), means(80, 16.5, 31.6));
    expect(split.kg).toBeCloseTo(-5);
    expect(split.fatShare).toBeCloseTo(0.7);
    expect(split.level).toBe('fat');
    expect(split.muscleKg).toBeCloseTo(-0.4);
  });

  it('reads mixed between 50 and 60 % and fluid below', () => {
    expect(lossSplit(means(85, 20), means(80, 17.2)).level).toBe('mixed');
    expect(lossSplit(means(85, 20), means(80, 18)).level).toBe('fluid');
  });

  it('has no level when the weight did not fall', () => {
    expect(lossSplit(means(80, 16), means(80.5, 16.2)).level).toBeNull();
  });
});

describe('muscleNow', () => {
  it('averages the last five live estimates of the past 30 days', () => {
    const at = (day: number) => NOW - day * DAY_MS;
    const pts = [point(at(9), 80, 20, 30), ...[31, 32, 33, 34, 35, 36].map((m, i) => point(at(8 - i), 80, 20, m, true))];
    expect(muscleNow(pts, NOW)).toBeCloseTo(34);
    expect(muscleNow([point(at(9), 80, 20, 30)], NOW)).toBeNull();
    expect(muscleNow([point(at(40), 80, 20, 33, true)], NOW)).toBeNull();
  });
});

describe('scanOffset', () => {
  it('compares the scan with the scale in the four weeks before it', () => {
    const scanTs = new Date(2024, 4, 20).getTime();
    const pts = [
      point(scanTs - 40 * DAY_MS, 80, 30),
      point(scanTs - 20 * DAY_MS, 80, 20),
      point(scanTs - 5 * DAY_MS, 80, 21),
      point(scanTs + 8 * H, 80, 22),
      point(scanTs + 3 * DAY_MS, 80, 30),
    ];
    const out = scanOffset(pts, { ts: scanTs, fatPct: 25, fatKg: 20 }, 19);
    expect(out?.scaleThenPct).toBeCloseTo(21);
    expect(out?.offsetPct).toBeCloseTo(4);
    expect(out?.onScanPct).toBeCloseTo(23);
  });

  it('is null without weighings near the scan', () => {
    expect(scanOffset([point(0, 80, 20)], { ts: 400 * DAY_MS, fatPct: 25, fatKg: null }, 19)).toBeNull();
  });
});
