import { describe, expect, it, vi } from 'vitest';
import type { Connection } from 'home-assistant-js-websocket';
import { HOUSEHOLD } from '../../../home/household';
import { APARTMENT_DOOR_OPEN_ENTITY as door, FRONT_DOOR_LOCK_ENTITY as bolt, YALE_OPERATOR_ENTITY as lock } from '../../../config/entities';
import { personHistory, readPersonHistory } from '../personHistory';
const who = HOUSEHOLD[0];
const now = Date.parse('2026-12-20T12:00:00Z');
const at = (s: number) => now - 3600000 + s * 1000;
const point = (s: number, state: string) => ({ lu: at(s) / 1000, s: state });
function label(s: number, d = 'left') {
  return {
    ...point(s + 45, d),
    a: { door_opened_at: new Date(at(s)).toISOString(), decided_at: new Date(at(s + 45)).toISOString(), [d]: [who.name] },
  };
}
const data = {
  [door]: [point(-100, 'off'), point(0, 'on'), point(3, 'off')],
  'sensor.door_entry': [label(0)],
  [who.personEntityId]: [point(-100, 'home'), point(300, 'not_home')],
};
describe('personal timeline', () => {
  it('places a confirmed exit at the opening and retains delayed evidence', () => {
    const { passages } = personHistory(data, who, now);
    expect(passages.at(-1)).toMatchObject({ openedAt: at(0), closedAt: at(3), wifiAt: at(300), confirmedAt: at(300), status: 'confirmed' });
  });
  describe('after a network outage while away', () => {
    const outage = [point(300, 'not_home'), point(1000, 'unknown'), point(1111, 'not_home'), point(1136, 'home'), point(1616, 'not_home')];
    const phone = [point(-100, 'home'), ...outage];
    const read = (rows: ReturnType<typeof point>[], doors = data[door]) =>
      readPersonHistory(
        { sendMessagePromise: vi.fn().mockResolvedValue({ ...data, [door]: doors, [who.personEntityId]: rows }) } as unknown as Connection,
        [who],
        now
      );
    it('ignores a short false return behind a closed door', async () => {
      const [person] = await read(phone);
      expect(person.passages.at(-1)).toMatchObject({ openedAt: at(0), status: 'confirmed' });
      expect(person.lastSignal).toEqual({ ts: at(300), state: 'not_home' });
    });
    it('keeps the return while it lasts', async () => {
      const [person] = await read(phone.slice(0, -1));
      expect(person.lastSignal).toEqual({ ts: at(1136), state: 'home' });
    });
    it('keeps the return when the door opened', async () => {
      const [person] = await read(phone, [...data[door], point(1130, 'on'), point(1135, 'off')]);
      expect(person.lastSignal).toEqual({ ts: at(1616), state: 'not_home' });
      expect(person.passages.some(p => p.openedAt === at(1000))).toBe(true);
    });
  });
  describe('when the door contact missed an opening', () => {
    const phone = { [who.personEntityId]: [point(-100, 'home'), point(1500, 'not_home')] };
    const unlock = [point(0, 'Auto Lock'), point(1240, 'Manual Unlock'), point(1430, 'Auto Lock')];
    const read = (raw: object) => personHistory({ ...data, 'sensor.door_entry': [], ...phone, ...raw }, who, now).passages.at(-1);
    it('dates the departure to the unlock from the inside', () => {
      expect(read({ [lock]: unlock })).toMatchObject({ openedAt: at(1240), direction: 'left', source: 'door', confirmedAt: null });
    });
    it.each([
      ['another way of unlocking', [point(0, 'Auto Lock'), point(1240, 'Claudia Surname')], data[door]],
      ['a lock state restored after a restart', [point(0, 'unavailable'), point(1240, 'Manual Unlock')], data[door]],
      ['an unlock long before the phone left', [point(0, 'Auto Lock'), point(500, 'Manual Unlock')], data[door]],
    ])('does not use %s', (_, rows, doors) => {
      expect(read({ [lock]: rows, [door]: doors })).toMatchObject({ openedAt: at(1500), source: 'phone' });
    });
    it('uses the opening when the contact saw one', () => {
      expect(read({ [lock]: unlock, [door]: [...data[door], point(1242, 'on'), point(1250, 'off')] })?.openedAt).toBe(at(1242));
    });
    it('leaves an unlock alone when its opening was someone else going out', () => {
      const other = label(1242);
      other.a.left = ['Someone'];
      const raw = { [lock]: unlock, [door]: [...data[door], point(1242, 'on'), point(1250, 'off')], 'sensor.door_entry': [other] };
      expect(read(raw)).toMatchObject({ openedAt: at(1500), source: 'phone' });
    });
    it('does not turn a short Wi-Fi drop into a trip', () => {
      const rows = [...phone[who.personEntityId], point(1700, 'home')];
      const { passages } = personHistory({ ...data, 'sensor.door_entry': [], [lock]: unlock, [who.personEntityId]: rows }, who, now);
      expect(passages.find(p => p.direction === 'left')).toMatchObject({ openedAt: at(1500), source: 'phone' });
    });
    it('counts the unlock as the last door movement', async () => {
      const connection = { sendMessagePromise: vi.fn().mockResolvedValue({ ...data, ...phone, [lock]: unlock }) } as unknown as Connection;
      expect((await readPersonHistory(connection, [who], now))[0].doorAt).toBe(at(1240));
    });
  });
  it('waits for the actual opening even if Wi-Fi arrived first', () => {
    const { passages } = personHistory(
      { ...data, 'sensor.door_entry': [label(0, 'entered')], [who.personEntityId]: [point(-100, 'not_home'), point(-12, 'home')] },
      who,
      now
    );
    expect(passages.at(-1)).toMatchObject({ openedAt: at(0), wifiAt: at(-12), confirmedAt: at(45) });
  });
  it('keeps a landing signal out of the trip list while the phone stayed home', () => {
    const { passages, diagnostics } = personHistory({ ...data, [who.personEntityId]: [point(-100, 'home')] }, who, now);
    expect(passages.map(p => p.source)).toEqual(['baseline']);
    expect(diagnostics).toEqual([at(0)]);
  });
  it('does not use one disconnection for two openings', () => {
    const { passages, diagnostics } = personHistory(
      { ...data, [door]: [...data[door], point(17, 'on'), point(25, 'off')], 'sensor.door_entry': [label(0), label(17)] },
      who,
      now
    );
    expect(diagnostics).toHaveLength(2);
    expect(passages.filter(p => p.source === 'door').map(p => p.openedAt)).toEqual([at(17)]);
  });
  it('retains the evidence when the contact history is missing', () => {
    const result = personHistory({ ...data, [door]: [] }, who, now);
    expect(result.diagnostics).toEqual([at(0)]);
    expect(result.passages.at(-1)?.source).toBe('phone');
  });
  it('does not link signals across a restart', () => {
    const result = personHistory({ ...data, 'sensor.door_entry': [label(0), point(150, 'none')] }, who, now);
    expect(result.diagnostics).toEqual([at(0)]);
    expect(result.passages.at(-1)).toMatchObject({ source: 'door', confirmedAt: null });
  });
  it('handles history boundaries, outages and missing contacts without inventing trips', () => {
    const result = personHistory(
      {
        ...data,
        [door]: [],
        [who.personEntityId]: [point(-100, 'home'), point(0, 'home'), point(1, 'unknown'), point(3, 'home'), point(100, 'not_home')],
      },
      who,
      now
    );
    expect(result.passages.map(p => p.source)).toEqual(['baseline', 'baseline', 'baseline', 'phone']);
  });
  it.each([
    [0.459, 'not_home', false, true],
    [13.419, 'not_home', false, true],
    [31, 'not_home', false, true],
    [901, 'not_home', false, false],
    [0.459, 'home', false, false],
    [1, 'not_home', true, false],
  ] as const)('checks a %ss gap ending in %s with door activity %s', (gap, state, opened, continuous) => {
    const { passages } = personHistory(
      {
        ...data,
        [door]: opened ? [...data[door], point(600.2, 'on'), point(600.6, 'off')] : data[door],
        [who.personEntityId]: [...data[who.personEntityId], point(600, 'unknown'), point(600 + gap, state)],
      },
      who,
      now
    );
    expect(passages.filter(p => p.status === 'confirmed')).toHaveLength(1);
    if (continuous) expect(passages.at(-1)).toMatchObject({ status: 'confirmed', direction: 'left', openedAt: at(0) });
    else expect(passages.at(-1)?.source).toBe('baseline');
  });
  it('still marks a later unmatched opening after recovery', () => {
    const { passages } = personHistory(
      {
        ...data,
        [door]: [...data[door], point(900, 'on'), point(904, 'off')],
        'sensor.door_entry': [label(0), label(900, 'entered')],
        [who.personEntityId]: [...data[who.personEntityId], point(600, 'unknown'), point(601, 'not_home')],
      },
      who,
      now
    );
    expect(passages.at(-1)).toMatchObject({ status: 'uncertain', openedAt: at(900) });
  });
  it('preserves an actual return after a brief interruption', () => {
    const { passages } = personHistory(
      {
        ...data,
        [door]: [...data[door], point(900, 'on'), point(904, 'off')],
        'sensor.door_entry': [label(0), label(900, 'entered')],
        [who.personEntityId]: [...data[who.personEntityId], point(600, 'unknown'), point(601, 'not_home'), point(930, 'home')],
      },
      who,
      now
    );
    expect(passages.map(p => p.direction)).toEqual(['entered', 'left', 'entered']);
    expect(passages.at(-1)).toMatchObject({ status: 'confirmed', openedAt: at(900) });
  });
  it('requests only visible residents and the evidence series for the past week', async () => {
    const sendMessagePromise = vi
      .fn<(query: { entity_ids: string[]; start_time: string; end_time: string }) => Promise<object>>()
      .mockResolvedValue({});
    await readPersonHistory({ sendMessagePromise } as unknown as Connection, [who], now);
    expect(sendMessagePromise).toHaveBeenCalledTimes(1);
    for (const [request] of sendMessagePromise.mock.calls) {
      expect(request.entity_ids).toEqual([door, bolt, lock, 'sensor.door_entry', who.personEntityId, who.gpsEntityId]);
      expect(Date.parse(request.end_time) - Date.parse(request.start_time)).toBe(7 * 86400000 + 1200000);
    }
  });
});

describe('retrospective departure', () => {
  const unknown = { ...point(645, 'unknown'), a: { ...label(600).a, left: [], entered: [] } };
  const gap = {
    [door]: [
      point(-100, 'off'),
      point(0, 'on'),
      point(3, 'off'),
      point(600, 'on'),
      point(900, 'off'),
      point(1600, 'on'),
      point(1620, 'off'),
    ],
    'sensor.door_entry': [label(0, 'entered'), unknown, label(1600, 'entered')],
    [who.personEntityId]: [point(-100, 'not_home'), point(20, 'home'), point(1150, 'not_home'), point(1630, 'home')],
  };
  it('only proposes a check for an unnamed opening between confirmed arrivals', () => {
    const result = personHistory(gap, who, now);
    expect(result.checks.get(at(1600))).toMatchObject({ closed: at(900), disconnected: at(1150) });
    expect(result.passages.filter(p => !p.source).map(p => p.direction)).toEqual(['entered', 'entered']);
  });
  it.each([
    { [door]: [...gap[door].slice(0, 5), point(1000, 'on'), point(1001, 'off'), ...gap[door].slice(5)] },
    { [who.personEntityId]: [...gap[who.personEntityId].slice(0, 3), point(1200, 'home'), point(1300, 'not_home'), point(1630, 'home')] },
    { 'sensor.door_entry': [label(0, 'entered'), label(600), label(1600, 'entered')] },
    { 'sensor.door_entry': [label(0, 'entered'), unknown, point(800, 'none'), label(1600, 'entered')] },
    { 'sensor.door_entry': [label(0, 'entered'), unknown] },
  ])('skips conflicting or incomplete evidence %#', override => {
    expect(personHistory({ ...gap, ...override }, who, now).checks.size).toBe(0);
  });
});

describe('trips from the door and the phone', () => {
  const home = { latitude: 55, longitude: 12 };
  const fix = (t: number, latitude: number) => ({ ...point(t, 'x'), a: { latitude, longitude: 12, gps_accuracy: 20 } });
  const raw = {
    [door]: [point(-100, 'off'), point(0, 'on'), point(3, 'off'), point(1500, 'on'), point(1504, 'off')],
    [who.personEntityId]: [point(-100, 'home'), point(200, 'not_home'), point(1490, 'home')],
  };
  const until = (rows: object, t: number) =>
    Object.fromEntries(Object.entries(rows).map(([id, list]) => [id, (list as { lu: number }[]).filter(p => p.lu * 1000 <= t)]));
  const trips = (override: object, t = now) =>
    personHistory(until({ ...raw, ...override }, t) as typeof raw, who, t, home)
      .passages.filter(p => p.source === 'door')
      .map(p => [p.direction, (p.openedAt - at(0)) / 1000]);

  it('dates an unnamed trip to the opening', () => {
    expect(trips({})).toEqual([
      ['left', 0],
      ['entered', 1500],
    ]);
  });
  it('waits until the absence is long enough or GPS confirms it', () => {
    expect(trips({}, at(799))).toEqual([]);
    expect(trips({}, at(800))).toEqual([['left', 0]]);
    expect(trips({ [who.gpsEntityId]: [fix(300, 55.1)] }, at(400))).toEqual([['left', 0]]);
    expect(trips({ [who.gpsEntityId]: [fix(300, 55.001)] }, at(400))).toEqual([]);
  });
  it('needs an opening unless GPS shows the phone outside', () => {
    expect(trips({ [door]: [point(-100, 'off')] })).toEqual([]);
    expect(trips({ [door]: [point(-100, 'off')], [who.gpsEntityId]: [fix(600, 55.1)] })).toEqual([
      ['left', 200],
      ['entered', 1490],
    ]);
  });
  it('needs GPS when the opening is known to be someone else', () => {
    const other = { ...label(0), a: { ...label(0).a, left: ['B'] } };
    const departed = { 'sensor.door_entry': [other], [who.personEntityId]: raw[who.personEntityId].slice(0, 2) };
    expect(trips(departed)).toEqual([]);
    expect(trips({ ...departed, [who.gpsEntityId]: [fix(600, 55.1)] })).toEqual([['left', 0]]);
  });
  it('ends on the trip and not on the older status when a named opening failed confirmation', () => {
    const { passages } = personHistory(
      {
        [door]: [
          point(-1000, 'off'),
          point(-900, 'on'),
          point(-895, 'off'),
          point(0, 'on'),
          point(3, 'off'),
          point(50, 'on'),
          point(52, 'off'),
        ],
        'sensor.door_entry': [label(-900, 'entered'), label(0)],
        [who.personEntityId]: [point(-1000, 'not_home'), point(-890, 'home'), point(200, 'not_home')],
      },
      who,
      now,
      home
    );
    expect(passages.at(-1)).toMatchObject({ source: 'door', direction: 'left', openedAt: at(0) });
  });
  it('ignores a short Wi-Fi drop while someone else uses the door', () => {
    expect(trips({ [who.personEntityId]: [point(-100, 'home'), point(200, 'not_home'), point(400, 'home')] })).toEqual([]);
  });
});
