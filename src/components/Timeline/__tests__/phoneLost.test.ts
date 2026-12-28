import { describe, expect, it, vi } from 'vitest';
import type { Connection } from 'home-assistant-js-websocket';
import { HOUSEHOLD } from '../../../home/household';
import {
  APARTMENT_DOOR_OPEN_ENTITY as door,
  FRONT_DOOR_LOCK_ENTITY as bolt,
  YALE_OPERATOR_ENTITY as operator,
} from '../../../config/entities';
import { readPersonHistory, roomSensor } from '../personHistory';
import { currentPresence } from '../presence';

const who = HOUSEHOLD[0];
const room = roomSensor(who);
const start = Date.parse('2026-03-10T00:00:00Z');
const minutes = (m: number) => start + m * 60000;
const point = (m: number, state: string, a: Record<string, unknown> = {}) => ({ lu: minutes(m) / 1000, s: state, a });
const heard = (m: number, state = 'Kitchen', fresh_scanners = 5) => point(m, state, { fresh_scanners });
const zone = { latitude: 10, longitude: 10 };
const fix = (m: number, latitude: number) => point(m, 'x', { latitude, longitude: 10, gps_accuracy: 10 });
const named = (m: number, direction: 'entered' | 'left') =>
  point(m + 1, direction, {
    door_opened_at: new Date(minutes(m)).toISOString(),
    decided_at: new Date(minutes(m + 1)).toISOString(),
    [direction]: [who.name],
  });

type Row = ReturnType<typeof point>;
const base: Record<string, Row[]> = {
  [door]: [point(-300, 'off')],
  [bolt]: [point(-300, 'locked')],
  [operator]: [point(-300, 'Auto Lock')],
  [who.personEntityId]: [point(-300, 'home'), point(0, 'not_home')],
  [room]: [heard(-0.5), heard(4.5)],
};
const back = (m: number) => ({ [who.personEntityId]: [...base[who.personEntityId], point(m, 'home')] });

async function read(change: Record<string, Row[]> = {}, now = 120) {
  const raw = { ...base, ...change };
  const sendMessagePromise = vi.fn(async (query: { entity_ids: string[]; start_time: string; end_time: string }) => {
    const [from, to] = [Date.parse(query.start_time), Date.parse(query.end_time)];
    return Object.fromEntries(
      query.entity_ids.map(id => {
        const rows = (raw[id] ?? []).filter(p => p.lu * 1000 <= to);
        const before = rows.filter(p => p.lu * 1000 < from).at(-1);
        return [id, [...(before ? [{ ...before, lu: from / 1000 }] : []), ...rows.filter(p => p.lu * 1000 >= from)]];
      })
    );
  });
  const [person] = await readPersonHistory({ sendMessagePromise } as unknown as Connection, [who], minutes(now), zone);
  return { ...person, queries: sendMessagePromise.mock.calls.map(([query]) => query) };
}
const left = (person: Awaited<ReturnType<typeof read>>) => person.passages.filter(p => p.direction === 'left').map(p => p.openedAt);

describe('a phone that drops off Wi-Fi indoors', () => {
  it('stays home while it lasts, without a confirmed passage', async () => {
    const person = await read();
    expect(person.lost).toEqual({ at: minutes(0), until: minutes(480), back: undefined, then: 'unknown' });
    expect(person.lastSignal).toEqual({ ts: minutes(0), state: 'not_home' });
    expect(person.passages.map(p => [p.direction, p.status])).toEqual([['entered', 'uncertain']]);
  });
  it('makes no away span when Wi-Fi returns, even with an opening just after', async () => {
    const person = await read({ ...back(100), [door]: [point(-300, 'off'), point(102, 'on'), point(103, 'off')] });
    expect(person.lost).toBeUndefined();
    expect(person.passages.map(p => [p.direction, p.source])).toEqual([['entered', 'baseline']]);
  });
  it('does not let the dropped pair confirm a passage', async () => {
    const rows = {
      [who.personEntityId]: [...back(100)[who.personEntityId], point(103, 'not_home'), point(104, 'home')],
      [door]: [point(-300, 'off'), point(101, 'on'), point(101.1, 'off')],
      'sensor.door_entry': [named(101, 'entered')],
    };
    expect((await read(rows)).passages.filter(p => p.status === 'confirmed')).toEqual([]);
  });
  it('makes no arrival of the return when someone is named at the door a minute later', async () => {
    const rows = { ...back(100), [door]: [point(-300, 'off'), point(101, 'on'), point(101.1, 'off')] };
    const person = await read({ ...rows, 'sensor.door_entry': [named(101, 'entered')] });
    expect(person.passages.map(p => [p.direction, p.source])).toEqual([['entered', 'baseline']]);
  });
  it.each<[string, Record<string, Row[]>]>([
    ['door', { [door]: [point(-300, 'off'), point(490, 'on'), point(491, 'off')] }],
    ['lock', { [bolt]: [point(-300, 'locked'), point(490, 'unlocked'), point(494, 'locked')] }],
  ])('stays not sure when the %s is used after eight hours', async (_, change) => {
    const person = await read(change, 500);
    expect(person.lost).toMatchObject({ until: minutes(480), then: 'unknown' });
    expect(person.passages.map(p => p.direction)).toEqual(['entered', 'unknown']);
  });
  it('counts a scanner reading exactly 90 seconds old', async () => {
    expect((await read({ [room]: [heard(-1.5), heard(3.5)] })).lost).toBeDefined();
    expect((await read({ [room]: [heard(-1.51), heard(3.5)] })).lost).toBeUndefined();
  });
  it('is not sure after eight hours', async () => {
    const person = await read({}, 500);
    expect(person.passages.at(-1)).toMatchObject({ openedAt: minutes(480), direction: 'unknown' });
    expect(left(await read(back(490), 500))).toEqual([]);
    expect((await read(back(490), 500)).passages.map(p => p.direction)).toEqual(['entered', 'unknown', 'entered']);
  });
  it('reads the room only around the loss', async () => {
    const { queries } = await read(back(100));
    expect(queries.slice(1).map(q => [q.entity_ids, Date.parse(q.start_time), Date.parse(q.end_time)])).toEqual([
      [[room], minutes(-1.5) - 1000, minutes(100)],
    ]);
    const long = await read({}, 900);
    expect(Date.parse(long.queries[1].end_time)).toBe(minutes(480));
  });

  const restart = { 'sensor.door_entry': [point(60, 'none')] };
  it('needs the phone heard again after a restart', async () => {
    expect((await read(restart)).lost?.until).toBe(minutes(60));
    expect(left(await read(restart))).toEqual([]);
    const again = { ...restart, [room]: [...base[room], heard(62)] };
    expect((await read(again)).lost?.until).toBe(minutes(480));
    expect(left(await read({ ...again, ...back(100) }))).toEqual([]);
  });
  it('needs the phone heard again after the scanners were unavailable', async () => {
    const gone = [...base[room], point(60, 'unavailable')];
    expect((await read({ [room]: gone })).lost?.until).toBe(minutes(60));
    expect((await read({ [room]: [...gone, heard(62)] })).lost?.until).toBe(minutes(480));
    expect((await read({ [room]: [...base[room], point(60, 'unknown')] })).lost?.until).toBe(minutes(480));
  });
  it('is not sure while the lock is unavailable', async () => {
    const lock = [...base[bolt], point(60, 'unavailable')];
    const heardAgain = [...base[room], heard(62), heard(66)];
    expect((await read({ [bolt]: lock, [room]: heardAgain })).lost?.until).toBe(minutes(60));
    expect((await read({ [bolt]: [...lock, point(65, 'locked')], [room]: heardAgain })).lost?.until).toBe(minutes(480));
  });
});

describe('ends the stay at home', () => {
  it.each<[string, Record<string, Row[]>]>([
    ['the phone came to the landing', { [room]: [...base[room], heard(11, 'Landing')] }],
    ['the door opened', { [door]: [...base[door], point(11, 'on'), point(12, 'off')] }],
    ['the lock opened', { [bolt]: [...base[bolt], point(11, 'unlocked'), point(15, 'locked')] }],
    ['the lock was opened by hand', { [operator]: [...base[operator], point(11, 'Manual Unlock')] }],
    [
      'the lock was opened by hand while its operator was unavailable',
      { [operator]: [...base[operator], point(10, 'unavailable'), point(11, 'Manual Unlock')] },
    ],
    ['GPS is far away', { [who.gpsEntityId]: [fix(11, 11)] }],
  ])('when %s', async (_, change) => {
    const person = await read(change, 20);
    const state = (id: string, value: string) => ({
      entity_id: id,
      state: value,
      attributes: {},
      last_changed: new Date(minutes(0)).toISOString(),
      last_updated: new Date(minutes(5)).toISOString(),
    });
    const [live, heardNow] = [state(who.personEntityId, 'not_home'), state(room, 'unknown')];
    expect(currentPresence(person, live, minutes(20), heardNow, false, state(door, 'off'), state(bolt, 'locked'))).toBe('away');
    expect(left(person)).toEqual([minutes(11)]);
    expect(left(await read({ ...change, ...back(100) }))).toEqual([minutes(11)]);
    expect(person.passages.at(-1)).toMatchObject({ status: 'uncertain', source: 'phone', confirmedAt: null });
  });
  it('at a data gap that was still open when the door was used', async () => {
    const rows = { 'sensor.door_entry': [point(60, 'none')], [door]: [...base[door], point(70, 'on'), point(71, 'off')] };
    const person = await read({ ...rows, [room]: [...base[room], heard(75)] });
    expect(person.lost).toMatchObject({ until: minutes(60), then: 'unknown' });
  });
});

describe('keeps the usual reading of a lost phone', () => {
  it.each<[string, Record<string, Row[]>]>([
    ['nothing hears it five minutes later', { [room]: [heard(-0.5), heard(3)] }],
    ['nothing heard it at the loss', { [room]: [heard(-2), heard(4.5)] }],
    ['too few scanners hear it', { [room]: [heard(-0.5), heard(4.5, 'Kitchen', 2)] }],
    ['it was on the landing', { [room]: [heard(-0.5), heard(2, 'Landing'), heard(4.5)] }],
    ['there is no scanner history', { [room]: [] }],
    ['the door opened before', { [door]: [...base[door], point(-14, 'on'), point(-13, 'off')] }],
    ['the door was open', { [door]: [point(-300, 'on')] }],
    ['the lock opened before', { [bolt]: [...base[bolt], point(-14, 'unlocked'), point(-10, 'locked')] }],
    ['the lock was opened by hand before', { [operator]: [...base[operator], point(-14, 'Manual Unlock')] }],
    ['the lock was unavailable', { [bolt]: [point(-300, 'locked'), point(-20, 'unavailable')] }],
    ['the lock data was missing just before', { [bolt]: [...base[bolt], point(-10, 'unavailable'), point(-9, 'locked')] }],
    ['the lock data came back just before', { [bolt]: [...base[bolt], point(-20, 'unknown'), point(-10, 'locked')] }],
    ['the door data was missing just before', { [door]: [...base[door], point(-10, 'unavailable'), point(-9, 'off')] }],
    ['the house restarted just before', { 'sensor.door_entry': [point(-10, 'none')] }],
    ['there is no lock history', { [bolt]: [] }],
    ['GPS was far away', { [who.gpsEntityId]: [fix(-60, 11)] }],
  ])('when %s', async (_, change) => {
    const person = await read(change);
    expect(person.lost).toBeUndefined();
    expect(left(person)).toHaveLength(1);
    expect(left(await read({ ...change, ...back(100) }))).toHaveLength(1);
  });
  it('when the scanner history never answers', async () => {
    vi.useFakeTimers();
    try {
      const sendMessagePromise = vi
        .fn()
        .mockResolvedValueOnce(base)
        .mockReturnValue(new Promise(() => {}));
      const done = vi.fn();
      void readPersonHistory({ sendMessagePromise } as unknown as Connection, [who], minutes(120), zone).then(done);
      await vi.advanceTimersByTimeAsync(5000);
      expect(done).toHaveBeenCalledWith([expect.objectContaining({ lost: undefined })]);
    } finally {
      vi.useRealTimers();
    }
  });
  it('when the scanner history cannot be read', async () => {
    const sendMessagePromise = vi.fn().mockResolvedValueOnce(base).mockRejectedValue(new Error('offline'));
    const [person] = await readPersonHistory({ sendMessagePromise } as unknown as Connection, [who], minutes(120), zone);
    expect(sendMessagePromise).toHaveBeenCalledTimes(2);
    expect(person.lost).toBeUndefined();
    expect(person.passages.at(-1)).toMatchObject({ direction: 'left', source: 'phone' });
  });
});
