import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HassEntities } from '../../types';
import { ENTITY_INTERVAL_MS, entitySetter } from '../entityStore';

const entity = (state: string) => ({ state, attributes: {} }) as unknown as HassEntities[string];

function setup() {
  let state: { entities: HassEntities; ready?: boolean } = { entities: {} };
  const set = vi.fn((update: (s: typeof state) => typeof state) => void (state = update(state)));
  const setEntities = entitySetter(set, (a, b) => a.state === b.state);
  return { set, setEntities, get: () => state };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe('entitySetter', () => {
  it('stores the first map at once and marks the store ready', () => {
    const { setEntities, get } = setup();
    setEntities({ a: entity('1') });
    expect(get().entities.a.state).toBe('1');
    expect(get().ready).toBe(true);
  });

  it('stores only the newest map of a burst, once per interval', () => {
    const { set, setEntities, get } = setup();
    setEntities({ a: entity('1') });
    for (let i = 2; i <= 9; i += 1) setEntities({ a: entity(String(i)) });
    expect(get().entities.a.state).toBe('1');
    vi.advanceTimersByTime(ENTITY_INTERVAL_MS);
    expect(get().entities.a.state).toBe('9');
    expect(set).toHaveBeenCalledTimes(2);
  });

  it('stores at once again after a quiet interval', () => {
    const { setEntities, get } = setup();
    setEntities({ a: entity('1') });
    vi.advanceTimersByTime(ENTITY_INTERVAL_MS);
    setEntities({ a: entity('2') });
    expect(get().entities.a.state).toBe('2');
  });

  it('keeps the state when nothing changed and the object of each equal entity', () => {
    const { setEntities, get } = setup();
    setEntities({ a: entity('1'), b: entity('1') });
    const before = get();
    vi.advanceTimersByTime(ENTITY_INTERVAL_MS);
    setEntities({ a: entity('1'), b: entity('1') });
    expect(get()).toBe(before);
    vi.advanceTimersByTime(ENTITY_INTERVAL_MS);
    setEntities({ a: entity('1'), b: entity('2') });
    expect(get().entities.a).toBe(before.entities.a);
    expect(get().entities.b.state).toBe('2');
  });
});
