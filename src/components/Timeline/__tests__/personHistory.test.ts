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
