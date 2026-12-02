import { describe, expect, it } from 'vitest';
import { nextHomeDayStartMs } from '../homeTime';
import { formatPriceHourRange, recordedDayPrices } from '../priceTimeline';
import { HOUR_MS, home } from './testUtils';

const row = (start: number, state: number | null) => ({ start, end: start + HOUR_MS, state });

describe('recorded day prices', () => {
  it('keeps signed all-in states for the selected day and leaves missing hours empty', () => {
    const start = home(2026, 11, 29);
    const rows = [
      row(start + 3 * HOUR_MS, 1.54751),
      row(start - HOUR_MS, 2),
      row(start + HOUR_MS, 0),
      row(start + 4 * HOUR_MS, 109),
      row(start, -0.089),
      row(start + 2 * HOUR_MS, null),
      row(nextHomeDayStartMs(start), 1),
    ];
    expect(recordedDayPrices(rows, start)).toEqual([
      { ms: start, price: -0.089 },
      { ms: start + HOUR_MS, price: 0 },
      { ms: start + 3 * HOUR_MS, price: 1.54751 },
    ]);
    expect(recordedDayPrices([], start)).toEqual([]);
  });

  it('retains both autumn 02:00 rates and identifies the time-zone offsets', () => {
    const start = home(2026, 10, 25);
    const rows = Array.from({ length: 26 }, (_, index) => row(start + index * HOUR_MS, 0.5 + index / 10));
    const prices = recordedDayPrices(rows, start);
    expect(prices).toHaveLength(25);
    expect(formatPriceHourRange(prices[2].ms)).toBe('02:00 GMT+2–02:00 GMT+1');
    expect(formatPriceHourRange(prices[3].ms)).toBe('02:00–03:00 GMT+1');
  });

  it('stops after 23 spring hours and identifies the skipped hour', () => {
    const start = home(2026, 3, 29);
    const rows = Array.from({ length: 24 }, (_, index) => row(start + index * HOUR_MS, 0.5 + index / 10));
    const prices = recordedDayPrices(rows, start);
    expect(prices).toHaveLength(23);
    expect(formatPriceHourRange(prices[1].ms)).toBe('01:00 GMT+1–03:00 GMT+2');
    expect(formatPriceHourRange(prices[2].ms)).toBe('03:00–04:00');
  });
});
