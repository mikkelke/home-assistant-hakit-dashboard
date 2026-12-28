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

for (const lock of ['locked', 'unavailable']) {
  test(`reads a phone lost indoors an hour ago with the lock ${lock}`, async ({ page }) => {
    const fixture = createHouse();
    const now = fixture.states.get('person.claudia')!.lastUpdated;
    const lost = now - 3_600_000;
    const set = (id: string, state: string, at: number) =>
      fixture.states.set(id, { attributes: {}, ...fixture.states.get(id), state, lastChanged: at, lastUpdated: at });
    set('person.claudia', 'not_home', lost);
    set('sensor.claudia_ble_room', 'unknown', lost + 400_000);
    set('binary_sensor.apartment_door_open', 'off', lost - 7_200_000);
    set('lock.yale_bt', lock, lost - 7_200_000);
    const row = (at: number, s: string, a = {}) => ({ lu: at / 1000, s, a });
    const heard = { fresh_scanners: 5 };
    const history: Record<string, object[]> = {
      'person.claudia': [row(lost - 7_200_000, 'home'), row(lost, 'not_home')],
      'binary_sensor.apartment_door_open': [row(lost - 7_200_000, 'off')],
      'lock.yale_bt': [row(lost - 7_200_000, 'locked')],
      'sensor.claudia_ble_room': [row(lost - 5_000, 'Kitchen', heard), row(lost + 290_000, 'Kitchen', heard)],
    };
    fixture.ws['history/history_during_period'] = () => history;

    await openDashboard(page, fixture);
    const sky = page.getByRole('region', { name: 'Weather and people' });
    await expect(sky.getByRole('button', { name: `Claudia, ${lock === 'locked' ? 'home' : 'uncertain'}` })).toBeVisible();
  });
}
