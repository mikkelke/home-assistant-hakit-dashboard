import { describe, expect, it, vi } from 'vitest';
import type { Connection } from 'home-assistant-js-websocket';
import { HOUSEHOLD } from '../../../home/household';
import { APARTMENT_DOOR_OPEN_ENTITY as door } from '../../../config/entities';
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
    expect(passages.at(-1)?.source).toBe('phone');
  });
  it('retains the evidence when the contact history is missing', () => {
    const result = personHistory({ ...data, [door]: [] }, who, now);
    expect(result.diagnostics).toEqual([at(0)]);
    expect(result.passages.at(-1)?.source).toBe('phone');
  });
  it('does not link signals across a restart', () => {
    const result = personHistory({ ...data, 'sensor.door_entry': [label(0), point(150, 'none')] }, who, now);
    expect(result.diagnostics).toEqual([at(0)]);
    expect(result.passages.at(-1)?.source).toBe('phone');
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
    [31, 'not_home', false, false],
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
      expect(request.entity_ids).toEqual([door, 'sensor.door_entry', who.personEntityId]);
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
