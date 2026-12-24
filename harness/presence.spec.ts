import { expect, test } from '@playwright/test';
import { createHouse } from './fixtures/house';
import { openDashboard } from './session';

test('shows who is away before the history has loaded', async ({ page }) => {
  const fixture = createHouse();
  const person = fixture.states.get('person.claudia')!;
  fixture.states.set('sensor.claudia_ble_room', { ...person, state: 'unknown', attributes: {} });
  const door = fixture.states.get('binary_sensor.apartment_door_open')!;
  fixture.states.set('binary_sensor.apartment_door_open', { ...door, state: 'off', lastChanged: person.lastChanged - 60_000 });
  fixture.ws['history/history_during_period'] = () => new Promise(() => {});

  await openDashboard(page, fixture);
  const sky = page.getByRole('region', { name: 'Weather and people' });
  await expect(sky.getByRole('button', { name: 'Claudia, away' })).toBeVisible();
  await expect(sky.getByRole('button', { name: 'Mikkel, home' })).toBeVisible();
});
