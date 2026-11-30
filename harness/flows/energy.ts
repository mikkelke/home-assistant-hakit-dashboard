import { expect } from '@playwright/test';
import type { Flow } from '../flow';

const TABS = ['live', 'plan', 'usage', 'rooms', 'bill', 'utilities'] as const;
const ENERGY = '.energy-page .energy-page-content';

const period = (name: string) => async (page: import('@playwright/test').Page) => {
  await page
    .locator('.energy-page button', { hasText: new RegExp(`^${name}$`) })
    .first()
    .click();
};

export const energyFlows: Flow[] = [
  ...TABS.map(
    (tab): Flow => ({
      name: `energy ${tab}`,
      open: { hash: tab === 'live' ? '#energy' : `#energy=${tab}` },
      ready: ENERGY,
      run: async shots => {
        await shots.scrolling('.energy-page-content', `energy-${tab}`);
      },
    })
  ),
  {
    name: 'energy usage by clock',
    open: { hash: '#energy=usage' },
    ready: ENERGY,
    run: async shots => {
      await shots.page.locator('button[aria-label="Clock"]').click();
      await shots.shot('energy-usage-clock');
    },
  },
  ...(['week', 'month', 'year'] as const).map(
    (name): Flow => ({
      name: `energy usage ${name}`,
      open: { hash: '#energy=usage' },
      ready: ENERGY,
      run: async shots => {
        await period(name[0].toUpperCase() + name.slice(1))(shots.page);
        await shots.scrolling('.energy-page-content', `energy-usage-${name}`, 3);
      },
    })
  ),
  {
    name: 'energy rooms sheet',
    open: { hash: '#energy=rooms' },
    ready: '.ev-rrow',
    run: async shots => {
      await shots.page.locator('.ev-rrow').first().click();
      await shots.page.waitForTimeout(500);
      await shots.shot('energy-rooms-sheet');
    },
  },
  {
    name: 'energy plan sheet',
    open: { hash: '#energy=plan' },
    ready: ENERGY,
    run: async shots => {
      await shots.page.locator('button[aria-label="Washer plan"]').click();
      await shots.page.waitForTimeout(500);
      await shots.shot('energy-plan-sheet');
    },
  },
  {
    name: 'energy costs shared period',
    open: { hash: '#energy=bill' },
    ready: ENERGY,
    run: async ({ page, session }) => {
      const energy = page.locator('.energy-page');
      const electricity = energy.getByRole('button', { name: /^Electricity/ });
      const water = energy.getByRole('button', { name: /^Water & heat/ });
      await expect(electricity).toHaveAttribute('aria-pressed', 'true');
      await period('Day')(page);
      await expect(water).toContainText('≈');
      await expect(water).toContainText('measured days');
      await expect(electricity).toContainText('Includes allocated fixed fees');
      await water.click();
      await expect(page).toHaveURL(/#energy=utilities$/);
      await expect(energy.locator('.period-picker-label')).toContainText('Today');
      await expect(energy.getByText('ista has not delivered readings for these dates yet.')).toBeVisible();

      await period('Week')(page);
      await energy.getByRole('button', { name: 'Previous period' }).click();
      await expect(water).toContainText('Readings to 17.10');
      await expect(water).toContainText('1 day of estimated usage');
      session.ha.setState('sensor.ista_heat_price', 'unavailable', { friendly_name: 'ista heat price' });
      await expect(water).toContainText('Includes estimated tariffs');
      await expect(energy.getByRole('button', { name: 'Week', exact: true })).toHaveAttribute('aria-pressed', 'true');
      const week = await energy.locator('.period-picker-label').innerText();
      await energy.getByRole('tab', { name: 'Live' }).click();
      await energy.getByRole('tab', { name: 'Costs' }).click();
      await expect(water).toContainText('Includes estimated tariffs');
      await expect(water).toHaveAttribute('aria-pressed', 'true');
      await expect(energy.locator('.period-picker-label')).toHaveText(week);

      await electricity.click();
      await expect(page).toHaveURL(/#energy=bill$/);
      await expect(energy.locator('.period-picker-label')).toHaveText(week);
      await expect(energy.locator('.period-picker')).toHaveCount(1);
    },
  },
  {
    name: 'energy bill year',
    open: { hash: '#energy=bill' },
    ready: ENERGY,
    run: async shots => {
      await period('Year')(shots.page);
      await shots.scrolling('.energy-page-content', 'energy-bill-year');
    },
  },
];
