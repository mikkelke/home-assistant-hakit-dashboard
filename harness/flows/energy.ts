import { expect } from '@playwright/test';
import type { Flow } from '../flow';
import { priceAt } from '../fixtures/energy';
import { homeWallTimeToMs } from '../../src/energy/homeTime';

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
    name: 'energy recorded prices',
    open: { hash: '#energy=plan' },
    ready: ENERGY,
    run: async shots => {
      const { page, session } = shots;
      const energy = page.locator('.energy-page');
      const chart = energy.getByRole('slider', { name: 'Electricity price by hour' });
      const date = energy.getByRole('group', { name: 'Electricity price date' });
      const previous = date.getByRole('button', { name: 'Previous day' });
      const next = date.getByRole('button', { name: 'Next day' });
      const washer = energy.getByRole('button', { name: 'Washer plan', exact: true });
      await expect(chart).toHaveAttribute('aria-valuemax', '48');
      await expect(next).toBeDisabled();
      const washerPlan = await washer.locator('..').innerText();

      await previous.click();
      await expect(date).toContainText('20 Oct 2026');
      await expect(chart).toHaveAttribute('aria-valuemax', '24');
      await expect(chart).toHaveAttribute('aria-valuetext', /Recorded/);
      await expect(energy.locator('.plan-price-curve .plan-now-line')).toHaveCount(0);
      await expect(washer.locator('..')).toHaveText(washerPlan, { useInnerText: true });

      const box = await chart.boundingBox();
      if (!box) throw new Error('Price chart is not visible');
      await chart.tap({ position: { x: (box.width * 4.5) / 24, y: box.height * 0.5 } });
      const rate = priceAt(homeWallTimeToMs(2026, 10, 20, 4)).toLocaleString('da-DK', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 5,
      });
      await expect(chart).toHaveAttribute('aria-valuetext', new RegExp(`04:00–05:00, ${rate} kr/kWh, Recorded`));
      await chart.press('ArrowRight');
      await expect(chart).toHaveAttribute('aria-valuetext', /05:00–06:00/);

      await previous.click();
      await expect(date).toContainText('19 Oct 2026');
      await next.click();
      await expect(date).toContainText('20 Oct 2026');
      await expect(chart).toHaveAttribute('aria-valuetext', /Recorded/);
      await shots.shot('energy-prices-previous-day');

      await energy.getByRole('button', { name: 'Today', exact: true }).click();
      await expect(chart).toHaveAttribute('aria-valuemax', '48');
      await expect(next).toBeDisabled();

      session.ha.setState('sensor.energi_data_service', 'unavailable', { raw_today: null, raw_tomorrow: null, tomorrow_valid: false });
      await expect(energy.getByText('No electricity prices right now.')).toBeVisible();
      await previous.click();
      await expect(chart).toHaveAttribute('aria-valuemax', '24');
      await expect(chart).toHaveAttribute('aria-valuetext', /Recorded/);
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
    run: async shots => {
      const { page, session } = shots;
      const energy = page.locator('.energy-page');
      const electricity = energy.getByRole('button', { name: /^Electricity/ });
      const water = energy.getByRole('button', { name: /^Water & heat/ });
      const info = energy.getByRole('button', { name: 'About these numbers' });
      await expect(electricity).toHaveAttribute('aria-pressed', 'true');
      await period('Day')(page);
      await expect(water).toContainText('≈');
      await expect(electricity).toContainText('kr');
      await expect(energy.locator('.costs-source-note')).toHaveCount(0);
      await water.click();
      await expect(page).toHaveURL(/#energy=utilities$/);
      await expect(energy.locator('.period-picker-label')).toContainText('Today');
      await expect(energy.getByText('ista has not delivered readings for these dates yet.')).toBeVisible();

      await period('Week')(page);
      await energy.getByRole('button', { name: 'Previous period' }).click();
      await expect(water).toContainText('≈');
      await expect(water).not.toContainText('Readings to');
      await expect(info).toHaveAttribute('aria-expanded', 'false');
      await info.click();
      const disclosure = energy.getByText(/Readings to 17\.10/);
      await expect(disclosure).toContainText('1 day of estimated usage');
      await expect(disclosure).toContainText('Includes estimated tariffs');
      await expect(disclosure).toContainText('Fixed water and heat charges are excluded');
      await expect(energy.getByRole('button', { name: 'Week', exact: true })).toHaveAttribute('aria-pressed', 'true');
      const week = await energy.locator('.period-picker-label').innerText();
      const unitPrices = energy.locator('.ev-stat.ev-meter');
      session.ha.setState('sensor.ista_heat_price', 'unavailable', { friendly_name: 'ista heat price' });
      await expect(unitPrices.filter({ hasText: 'Heat' })).toContainText('Last known');
      for (const kind of ['cold_water', 'hot_water']) {
        session.ha.setState(`sensor.ista_${kind}_price`, 'unavailable', { friendly_name: `ista ${kind} price` });
      }
      await energy.getByRole('tab', { name: 'Live' }).click();
      await energy.getByRole('tab', { name: 'Costs' }).click();
      await expect(water).toHaveAttribute('aria-pressed', 'true');
      await expect(energy.locator('.period-picker-label')).toHaveText(week);
      await expect(unitPrices.filter({ hasText: 'Cold water' })).toContainText('14,60');
      await expect(unitPrices.filter({ hasText: 'Hot water' })).toContainText('73,40');
      await expect(unitPrices.filter({ hasText: 'Heat' })).toContainText('≈ 0,960');
      await expect(energy.getByText('Last known unit prices')).toBeVisible();
      await expect(unitPrices.getByText('Last known')).toHaveCount(0);
      await energy.locator('.energy-page-content').evaluate(node => node.scrollTo({ top: node.scrollHeight }));
      await shots.shot('energy-offline-utility-prices');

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
