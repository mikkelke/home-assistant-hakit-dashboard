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

it('needs sustained indoor observations and never creates a confirmed trip from them', () => {
  expect(currentPresence(person, entity('home'), now, room, door)).toBe('likely');
  expect(person.passages[0].confirmedAt).toBeNull();
  expect(currentPresence(person, entity('home'), now, room, { ...door, last_changed: ago(299) })).toBe('uncertain');
  expect(currentPresence(person, entity('home'), now, room, entity('on'))).toBe('uncertain');
  expect(currentPresence(person, entity('home'), now, room)).toBe('uncertain');
});

it.each([
  { ...room, state: 'Landing' },
  { ...room, state: 'unknown' },
  { ...room, last_updated: ago(95) },
  { ...room, last_changed: ago(299) },
  { ...room, attributes: { ...room.attributes, confidence: 0.6 } },
  { ...room, attributes: { ...room.attributes, fresh_scanners: 2 } },
  { ...room, attributes: { ...room.attributes, source: 'bermuda' } },
])('rejects weak or stale room evidence %#', evidence => {
  expect(currentPresence(person, entity('home'), now, evidence, door)).toBe('uncertain');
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
    currentPresence({ ...person, lastSignal: { ts: now - 600000, state: 'not_home' } }, entity('not_home'), now, entity('unknown'), door)
  ).toBe('uncertain');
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
