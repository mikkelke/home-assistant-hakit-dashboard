import { expect, test } from '@playwright/test';
import { createHouse } from './fixtures/house';
import { HaError } from './fixtures/types';
import { openDashboard } from './session';

const WASHER = 'sensor.washer_state';
const ROOM = { hash: '#room=guest_bathroom', expanded: true };

function wash(viewer: 'admin' | 'resident' = 'resident') {
  const fixture = createHouse({ viewer });
  const seed = fixture.states.get(WASHER)!;
  const attributes = {
    ...seed.attributes,
    started_by: 'mikkel',
    programme_confirmed_by: 'Mikkel',
    estimated_remaining_min: 18,
    programme_duration_min: 162,
    wash_owner_cycle_id: 'wash-one',
    wash_owner_revision: 0,
  };
  fixture.states.set(WASHER, { ...seed, state: 'Running', attributes });
  return { fixture, attributes };
}

test('places the washer owner after both optional washer controls', async ({ page }) => {
  const { fixture, attributes } = wash();
  const selector = 'input_select.washer_confirmed_programme';
  const soak = 'input_boolean.washer_option_soak';
  const short = 'input_boolean.washer_option_short';
  fixture.states.set(selector, { ...fixture.states.get(selector)!, state: 'Bomuld' });
  fixture.states.set(short, { ...fixture.states.get(soak)!, attributes: { friendly_name: 'Washer short' } });
  const seed = fixture.states.get(WASHER)!;
  fixture.states.set(WASHER, {
    ...seed,
    attributes: { ...attributes, programme_label: 'Bomuld', supports_soak: true, wash_owner: 'kristine' },
  });

  await openDashboard(page, fixture, ROOM);
  const chip = page.getByRole('button', { name: 'Wash for: Kristine' });
  const row = chip.locator('..');
  await expect(row.getByRole('button', { name: 'Kort' })).toBeVisible();
  await expect(row.getByRole('button', { name: 'Turn on soak' })).toBeVisible();
  await expect(row.getByRole('button').last()).toHaveAccessibleName('Wash for: Kristine');
});

test('confirms a washer owner from HA even if the wash finishes while saving', async ({ page }) => {
  const { fixture, attributes } = wash('admin');
  const { ha } = await openDashboard(page, fixture, ROOM);

  await page.getByRole('button', { name: 'Bomuld 60', exact: true }).tap();
  const programme = page.getByRole('dialog', { name: 'Program' });
  await programme.getByRole('button', { name: 'Ekspres 20', exact: true }).tap();
  await expect(programme).toBeHidden();
  await expect
    .poll(() => ha.calls.find(call => call.service === 'select_option'))
    .toMatchObject({
      domain: 'input_select',
      target: { entity_id: 'input_select.washer_confirmed_programme' },
      data: { option: 'Ekspres 20' },
    });
  const confirmedProgramme = { ...attributes, programme_label: 'Ekspres 20', detected_programme: 'ekspres' };
  ha.setState('input_select.washer_confirmed_programme', 'Ekspres 20');
  ha.setState(WASHER, 'Running', confirmedProgramme);
  await expect(page.getByRole('button', { name: 'Ekspres 20', exact: true })).toBeVisible();

  const chip = page.getByRole('button', { name: 'Wash for: Mikkel' });
  await chip.tap();
  const sheet = page.getByRole('dialog', { name: 'Wash for' });
  await expect(sheet.getByRole('button', { name: 'Mikkel' })).toHaveAttribute('aria-pressed', 'true');
  await expect(sheet.getByRole('button', { name: 'Save' })).toBeDisabled();
  await sheet.getByRole('button', { name: 'Kristine' }).tap();
  await expect(sheet.getByText('Live activity and phone notifications go to Kristine.')).toBeVisible();

  await sheet.getByRole('button', { name: 'Save' }).evaluate((button: HTMLButtonElement) => {
    button.click();
    button.click();
  });
  const saving = sheet.getByRole('button', { name: 'Saving…' });
  await expect(saving).toBeDisabled();
  await expect.poll(() => ha.calls.filter(call => call.service === 'washer_set_owner').length).toBe(1);
  const [call] = ha.calls.filter(call => call.service === 'washer_set_owner');
  expect(call).toMatchObject({
    domain: 'script',
    data: { cycle_id: 'wash-one', owner: 'kristine', revision: 0, request_id: expect.stringMatching(/^wash-[0-9a-f]{32}$/) },
  });
  await expect(chip).toBeVisible();

  ha.setState(WASHER, 'Unemptied', confirmedProgramme);
  await expect(saving).toBeDisabled();
  ha.setState(WASHER, 'Unemptied', {
    ...confirmedProgramme,
    wash_owner: 'kristine',
    wash_owner_revision: 1,
    wash_owner_request_id: call.data.request_id,
  });
  await expect(sheet).toBeHidden();
  await expect(page.getByRole('button', { name: 'Wash for: Kristine' })).toBeVisible();
  await expect(page.getByText(/^Started by Mikkel/)).toBeVisible();
  await expect(page).toHaveURL(/#room=guest_bathroom$/);
  expect(ha.misses).toHaveProperty('size', 0);
});

test('blocks a stale washer owner sheet when a new cycle starts', async ({ page }) => {
  const { fixture, attributes } = wash();
  const { ha } = await openDashboard(page, fixture, ROOM);

  await page.getByRole('button', { name: 'Wash for: Mikkel' }).tap();
  const sheet = page.getByRole('dialog', { name: 'Wash for' });
  await sheet.getByRole('button', { name: 'Kristine' }).tap();

  ha.setState(WASHER, 'Running', { ...attributes, wash_owner_cycle_id: 'wash-two', started_by: 'claudia' });
  await expect(sheet.getByRole('alert')).toHaveText('The wash has changed. Close this sheet and select the owner again.');
  await expect(sheet.getByRole('button', { name: 'Save' })).toBeDisabled();
  expect(ha.calls.some(call => call.service === 'washer_set_owner')).toBe(false);

  await sheet.getByRole('button', { name: 'Close' }).tap();
  await expect(sheet).toBeHidden();
  await expect(page.getByRole('button', { name: 'Wash for: Claudia' })).toBeVisible();
});

test('keeps the previous washer owner and permits retry when HA refuses the command', async ({ page }) => {
  const { fixture, attributes } = wash();
  const requests: unknown[] = [];
  fixture.ws.call_service = message => {
    if (message.service !== 'washer_set_owner') return {};
    requests.push(message.service_data);
    if (requests.length === 1) throw new HaError('service_not_found', 'Service unavailable');
    return {};
  };
  const { ha } = await openDashboard(page, fixture, ROOM);

  const chip = page.getByRole('button', { name: 'Wash for: Mikkel' });
  await chip.tap();
  const sheet = page.getByRole('dialog', { name: 'Wash for' });
  await sheet.getByRole('button', { name: 'Kristine' }).tap();
  await sheet.getByRole('button', { name: 'Save' }).tap();
  await expect(sheet.getByRole('alert')).toHaveText('Could not confirm the owner. Try saving again.');
  await expect(sheet.getByRole('button', { name: 'Save' })).toBeEnabled();
  await expect(chip).toBeVisible();

  await sheet.getByRole('button', { name: 'Save' }).tap();
  await expect.poll(() => requests.length).toBe(2);
  expect(requests[1]).toEqual(requests[0]);
  const { request_id } = requests[0] as { request_id: string };
  ha.setState(WASHER, 'Running', {
    ...attributes,
    wash_owner: 'kristine',
    wash_owner_revision: 1,
    wash_owner_request_id: request_id,
  });
  await expect(sheet).toBeHidden();
  await expect(page.getByRole('button', { name: 'Wash for: Kristine' })).toBeVisible();
});
