import { expect, test } from '@playwright/test';
import { createHouse } from './fixtures/house';
import { openDashboard } from './session';

const CASES = [
  {
    appliance: 'dryer',
    room: 'guest_bathroom',
    title: 'Dry for',
    companionChip: 'Skåne+',
    notifications: 'Live activity and phone notifications',
    stateAfterSave: 'Paused',
  },
  {
    appliance: 'dishwasher',
    room: 'kitchen',
    title: 'Wash for',
    companionChip: 'Turn on Express',
    notifications: 'Phone notifications',
    stateAfterSave: 'Unemptied',
  },
] as const;

for (const { appliance, room, title, companionChip, notifications, stateAfterSave } of CASES) {
  test(`${appliance} shows the last owner chip only for an editable cycle and saves through HA`, async ({ page }) => {
    const fixture = createHouse({ viewer: 'resident' });
    if (appliance === 'dryer') {
      const programmeId = 'input_select.dryer_programme';
      fixture.states.set(programmeId, { ...fixture.states.get(programmeId)!, state: 'Bomuld' });
    }
    const entityId = `sensor.${appliance}_state`;
    const attributes = fixture.states.get(entityId)!.attributes;
    const { ha } = await openDashboard(page, fixture, { hash: `#room=${room}`, expanded: true });
    const card = page.locator(`.appliance-card.appliance-accent-${appliance}`);
    await expect(card.getByRole('button', { name: companionChip, exact: true })).toBeVisible();
    await expect(card.getByRole('button', { name: new RegExp(`^${title}:`) })).toHaveCount(0);

    const cycle = { ...attributes, cycle_owner_cycle_id: `${appliance}-cycle`, cycle_owner_revision: 0, started_by: 'mikkel' };
    ha.setState(entityId, 'Running', cycle);
    const chip = card.getByRole('button', { name: `${title}: Mikkel` });
    await expect(card.locator('.appliance-chips > :last-child')).toHaveAccessibleName(`${title}: Mikkel`);
    await chip.tap();

    const sheet = page.getByRole('dialog', { name: title });
    await expect(sheet.locator('..')).toHaveClass(new RegExp(`appliance-accent-${appliance}`));
    await sheet.getByRole('button', { name: 'Kristine', exact: true }).tap();
    await expect(sheet.getByText(`${notifications} go to Kristine.`, { exact: true })).toBeVisible();
    await sheet.getByRole('button', { name: 'Save', exact: true }).tap();
    await expect(sheet.getByRole('button', { name: 'Saving…' })).toBeDisabled();
    await expect.poll(() => ha.calls.filter(call => call.service === `${appliance}_set_owner`).length).toBe(1);

    const command = ha.calls.find(call => call.service === `${appliance}_set_owner`)!;
    expect(command).toMatchObject({
      domain: 'script',
      data: { cycle_id: cycle.cycle_owner_cycle_id, owner: 'kristine', revision: 0, request_id: expect.any(String) },
    });
    await expect(chip).toBeVisible();
    ha.setState(entityId, stateAfterSave, {
      ...cycle,
      cycle_owner: 'kristine',
      cycle_owner_revision: 1,
      cycle_owner_request_id: command.data.request_id,
    });
    await expect(sheet).toBeHidden();
    await expect(card.getByRole('button', { name: `${title}: Kristine` })).toBeVisible();
  });
}
