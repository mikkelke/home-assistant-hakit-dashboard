// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { AC_THERMOSTAT_ENTITY, SLEEP_PLAN_SENSOR, SMART_COOLING_SEASON_ACTIVE } from '../../config/entities';
import type { HassEntities } from '../../types';
import { TonightCard } from './TonightCard';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('@iconify/react', () => ({ Icon: () => null }));
vi.mock('@hakit/core', () => ({ useHass: vi.fn() }));

it.each([
  ['off', 'unavailable', 'windows', false],
  ['unavailable', 'unavailable', 'windows', false],
  ['on', 'unavailable', 'windows', true],
  ['on', 'unavailable', 'nothing', false],
  ['off', 'off', 'nothing', true],
])('renders with season %s, A/C %s and plan %s only when applicable', (season, ac, plan, visible) => {
  const container = document.createElement('div');
  const root = createRoot(container);
  const entities: HassEntities = {
    [SMART_COOLING_SEASON_ACTIVE]: { entity_id: SMART_COOLING_SEASON_ACTIVE, state: season, attributes: {} },
    [AC_THERMOSTAT_ENTITY]: { entity_id: AC_THERMOSTAT_ENTITY, state: ac, attributes: {} },
    [SLEEP_PLAN_SENSOR]: { entity_id: SLEEP_PLAN_SENSOR, state: plan, attributes: {} },
  };

  try {
    act(() => root.render(createElement(TonightCard, { entities, callService: undefined })));
    expect(container.textContent?.includes('Tonight')).toBe(visible);
  } finally {
    act(() => root.unmount());
  }
});
