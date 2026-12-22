import { expect, it } from 'vitest';
import { currentPresence } from '../presence';
import type { HassEntity } from '../../../types';

const now = Date.parse('2026-03-26T14:00:00Z');
const ago = (seconds: number) => new Date(now - seconds * 1000).toISOString();
const entity = (state: string): HassEntity => ({ entity_id: 'test', state, attributes: {}, last_changed: ago(600), last_updated: ago(10) });
const room = { ...entity('Kitchen'), attributes: { source: 'model', confidence: 0.9, fresh_scanners: 4 } };
const door = entity('off');
const person = {
  id: 'a',
  name: 'A',
  roomId: 'sensor.room',
  diagnostics: [],
  checks: new Map(),
  lastSignal: { ts: now - 600000, state: 'home' },
  recordedAt: now - 600000,
  passages: [
    { openedAt: now - 600000, confirmedAt: null, source: 'phone' as const, direction: 'entered' as const, status: 'uncertain' as const },
  ],
};

it('reads home from a phone that is on Wi-Fi and heard indoors, without creating a trip', () => {
  expect(currentPresence(person, entity('home'), now, room)).toBe('home');
  expect(currentPresence(person, { ...entity('home'), last_changed: ago(1) }, now, { ...room, last_changed: ago(1) })).toBe('home');
  expect(person.passages[0].confirmedAt).toBeNull();
});

it.each([
  { ...room, state: 'Landing' },
  { ...room, state: 'unknown' },
  { ...room, last_updated: ago(95) },
  { ...room, attributes: { ...room.attributes, fresh_scanners: 2 } },
])('rejects weak or stale room evidence %#', evidence => {
  expect(currentPresence(person, entity('home'), now, evidence, door)).toBe('uncertain');
});

it('reads away only when the phone left Wi-Fi five minutes ago and no scanner hears it', () => {
  const gone = { ...person, lastSignal: { ts: now - 300000, state: 'not_home' } };
  expect(currentPresence(gone, entity('not_home'), now, entity('unknown'))).toBe('away');
  expect(currentPresence(gone, entity('not_home'), now, room)).toBe('uncertain');
  expect(currentPresence(gone, entity('not_home'), now)).toBe('uncertain');
  expect(currentPresence(gone, entity('not_home'), now, entity('unavailable'))).toBe('uncertain');
  const recent = { ...gone, lastSignal: { ts: now - 299000, state: 'not_home' } };
  expect(currentPresence(recent, entity('not_home'), now, entity('unknown'))).toBe('uncertain');
});

it('does not re-use an older home confirmation or turn an outage into an exit', () => {
  const past = {
    ...person,
    passages: [{ openedAt: now - 700000, confirmedAt: now - 600000, direction: 'entered' as const, status: 'confirmed' as const }],
  };
  expect(currentPresence(past, entity('home'), now)).toBe('home');
  expect(currentPresence(past, { ...entity('home'), last_changed: ago(2) }, now)).toBe('uncertain');
  expect(currentPresence(past, entity('unavailable'), now)).toBe('uncertain');
  expect(
    currentPresence(
      { ...past, lastSignal: { ts: now - 600000, state: 'not_home' }, passages: [{ ...past.passages[0], direction: 'left' }] },
      entity('not_home'),
      now
    )
  ).toBe('away');
});

it.each(['home', 'not_home'])('keeps a confirmed %s status when a restart resets last_changed', state => {
  const direction = state === 'home' ? ('entered' as const) : ('left' as const);
  const known = {
    ...person,
    lastSignal: { ts: now - 600000, state },
    passages: [{ openedAt: now - 700000, confirmedAt: now - 600000, direction, status: 'confirmed' as const }],
  };
  const live = { ...entity(state), last_changed: ago(60) };
  expect(currentPresence(known, live, now)).toBe('uncertain');
  expect(currentPresence({ ...known, recordedAt: now - 30000 }, live, now)).toBe(state === 'home' ? 'home' : 'away');
});
