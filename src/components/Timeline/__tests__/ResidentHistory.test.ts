// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { APARTMENT_DOOR_OPEN_ENTITY, FRONT_DOOR_LOCK_ENTITY } from '../../../config/entities';
import { HOUSEHOLD } from '../../../home/household';
import type { HassEntities } from '../../../types';
import { PresenceProvider } from '../ResidentHistory';
import { roomSensor } from '../personHistory';

const hass = vi.hoisted(() => ({ connection: { sendMessagePromise: vi.fn() }, entities: {} as HassEntities }));
vi.mock('@iconify/react', () => ({ Icon: () => null }));
vi.mock('@hakit/core', () => ({ useHass: (select: (state: typeof hass) => unknown) => select(hass) }));
vi.mock('../../../hooks/useTrackedEntities', () => ({ useTrackedEntities: () => hass.entities }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const who = HOUSEHOLD[0];
const now = Date.parse('2026-03-10T12:00:00Z');
const row = (minutes: number, s: string) => ({ lu: now / 1000 + minutes * 60, s, a: { fresh_scanners: 5 } });
const week = {
  [who.personEntityId]: [row(-300, 'home'), row(-60, 'not_home')],
  [APARTMENT_DOOR_OPEN_ENTITY]: [row(-300, 'off')],
  [FRONT_DOOR_LOCK_ENTITY]: [row(-300, 'locked')],
};
const entity = (entity_id: string, state: string, minutes: number) => ({
  entity_id,
  state,
  attributes: {},
  last_changed: new Date(now + minutes * 60000).toISOString(),
});

beforeEach(() => {
  vi.useFakeTimers({ now });
  hass.entities = {
    [who.personEntityId]: entity(who.personEntityId, 'not_home', -60),
    [APARTMENT_DOOR_OPEN_ENTITY]: entity(APARTMENT_DOOR_OPEN_ENTITY, 'off', -300),
    [FRONT_DOOR_LOCK_ENTITY]: entity(FRONT_DOOR_LOCK_ENTITY, 'locked', -300),
  };
});
afterEach(() => {
  vi.useRealTimers();
});

it('reads the week again when the lock is used, not when the scanner history comes and goes', async () => {
  const id = roomSensor(who);
  let weeks = 0;
  let rooms = 0;
  hass.connection.sendMessagePromise.mockImplementation(async ({ entity_ids }: { entity_ids: string[] }) => {
    if (entity_ids[0] !== id) {
      weeks++;
      return week;
    }
    if (rooms++ % 2) throw new Error('offline');
    return { [id]: [row(-60.5, 'Kitchen'), row(-55.5, 'Kitchen')] };
  });
  const root = createRoot(document.createElement('div'));
  const render = () => act(async () => root.render(createElement(PresenceProvider, null)));
  const pass = async (seconds: number) => {
    for (let i = 0; i < seconds; i++) await act(() => vi.advanceTimersByTimeAsync(1000));
  };
  try {
    await render();
    await pass(60);
    expect(rooms).toBeGreaterThan(0);
    expect(weeks).toBeLessThanOrEqual(2);

    const before = weeks;
    hass.entities = { ...hass.entities, [FRONT_DOOR_LOCK_ENTITY]: entity(FRONT_DOOR_LOCK_ENTITY, 'unlocked', 1) };
    await render();
    await pass(60);
    expect(weeks).toBe(before + 1);
  } finally {
    act(() => root.unmount());
  }
});
