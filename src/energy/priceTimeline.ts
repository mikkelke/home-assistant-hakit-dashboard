/** Hourly all-in price timeline for planning and relative bands. Pure. Unlike `buildPriceTimeline`
 * it keeps elapsed hours (bands rank whole days) and accepts free and negative prices. */
import { HOME_TIME_ZONE, PLAN_PRICE_RANGE_KR } from '../config/plan';
import type { RawTodayPoint } from './assemble';
import { formatHomeClock, nextHomeDayStartMs } from './homeTime';
import type { StatisticValue } from './types';

const HOUR_MS = 3_600_000;

/** One hour's all-in price in kr/kWh, keyed by the hour's start. `estimated` marks an hour priced
 * from the price forecast rather than the published day-ahead price. */
export interface PricePointMs {
  ms: number;
  price: number;
  estimated?: true;
}

export function isPlanPrice(price: unknown): price is number {
  return typeof price === 'number' && Number.isFinite(price) && price >= PLAN_PRICE_RANGE_KR.min && price <= PLAN_PRICE_RANGE_KR.max;
}

/** Merges `raw_today`, `raw_tomorrow` (only when `tomorrowValid`) and the price forecast into one
 * sorted list with one point per hour. Published prices win over forecast ones; forecast hours are
 * marked `estimated`. Points that are not on an hour boundary, fail to parse, or fall outside
 * `PLAN_PRICE_RANGE_KR` are dropped, leaving that hour unpriced. */
export function buildHourlyPrices(
  rawToday: readonly RawTodayPoint[] | null,
  rawTomorrow: readonly RawTodayPoint[] | null,
  tomorrowValid: boolean,
  forecast: readonly RawTodayPoint[] | null
): PricePointMs[] {
  const byMs = new Map<number, PricePointMs>();
  const add = (points: readonly RawTodayPoint[] | null, estimated: boolean) => {
    for (const point of points ?? []) {
      const ms = Date.parse(point.hour);
      if (!Number.isFinite(ms) || ms % HOUR_MS !== 0 || !isPlanPrice(point.price) || byMs.has(ms)) continue;
      byMs.set(ms, estimated ? { ms, price: point.price, estimated: true } : { ms, price: point.price });
    }
  };
  add(rawToday, false);
  if (tomorrowValid) add(rawTomorrow, false);
  add(forecast, true);
  return Array.from(byMs.values()).sort((a, b) => a.ms - b.ms);
}

/** Recorder state is the recorded all-in hourly rate. Keep real zero and negative prices. */
export function recordedDayPrices(rows: readonly StatisticValue[], dayStartMs: number): PricePointMs[] {
  const endMs = nextHomeDayStartMs(dayStartMs);
  const byMs = new Map<number, PricePointMs>();
  for (const { start, state } of rows) {
    if (start < dayStartMs || start >= endMs || start % HOUR_MS !== 0 || !isPlanPrice(state)) continue;
    byMs.set(start, { ms: start, price: state });
  }
  return [...byMs.values()].sort((a, b) => a.ms - b.ms);
}

const offsetFormatter = new Intl.DateTimeFormat('en-GB', { timeZone: HOME_TIME_ZONE, timeZoneName: 'shortOffset' });
const offsetLabel = (ms: number) => offsetFormatter.formatToParts(ms).find(part => part.type === 'timeZoneName')?.value ?? '';

/** Local hour bounds with explicit offsets when the hour repeats or skips at a DST transition. */
export function formatPriceHourRange(ms: number): string {
  const endMs = ms + HOUR_MS;
  const start = formatHomeClock(ms);
  const end = formatHomeClock(endMs);
  const offset = offsetLabel(ms);
  const endOffset = offsetLabel(endMs);
  if (offset !== endOffset) return `${start} ${offset}–${end} ${endOffset}`;
  return formatHomeClock(ms - HOUR_MS) === start ? `${start}–${end} ${offset}` : `${start}–${end}`;
}
