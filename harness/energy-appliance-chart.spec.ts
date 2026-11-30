import { expect, test } from '@playwright/test';
import { PRICE_FORECAST_ENTITY_ID } from '../src/config/energy';
import { createHouse } from './fixtures/house';
import { openDashboard } from './session';

test('appliance cost inspection uses touch, drag and keyboard and reports price availability and deadline', async ({ page }) => {
  const house = createHouse();
  const feed = house.states.get('sensor.energi_data_service')!;
  const forecast = house.states.get(PRICE_FORECAST_ENTITY_ID)!;
  forecast.attributes.forecast = (feed.attributes.raw_tomorrow as unknown[]).slice(0, 10);
  feed.attributes.tomorrow_valid = false;

  const session = await openDashboard(page, house, { hash: '#energy=plan' });
  await page.getByRole('button', { name: 'Washer plan', exact: true }).tap();
  const plan = page.getByRole('dialog', { name: 'Washer', exact: true });
  const chart = plan.getByRole('slider', { name: 'Cost of one run by start time' });
  await expect(chart).toHaveAttribute('aria-valuetext', /^Wed 21 Oct · 18:40, [0-9,]+ kr, Published prices$/);

  await chart.scrollIntoViewIfNeeded();
  const bounds = await chart.boundingBox();
  if (!bounds) throw new Error('The cost chart is missing');
  const chartX = (fraction: number) => bounds.x + bounds.width * fraction;
  const chartY = bounds.y + bounds.height / 2;
  await page.touchscreen.tap(chartX(0.33), chartY);
  await expect(chart).toHaveAttribute('aria-valuetext', /^Thu 22 Oct · [0-9]{2}:[0-9]{2}, [0-9,]+ kr, Forecast prices$/);
  await expect(plan.getByText('Forecast prices', { exact: true })).toBeVisible();

  const prior = await chart.getAttribute('aria-valuenow');
  await page.mouse.move(chartX(0.33), chartY);
  await page.mouse.down();
  await page.mouse.move(chartX(0.52), chartY, { steps: 4 });
  await page.mouse.up();
  expect(Number(await chart.getAttribute('aria-valuenow'))).toBeGreaterThan(Number(prior));

  await chart.press('End');
  await expect(chart).toHaveAttribute('aria-valuetext', /^Thu 22 Oct · 18:35, Price unavailable$/);
  await expect(plan.getByText('Price unavailable', { exact: true })).toBeVisible();
  await plan.getByRole('button', { name: '07:00', exact: true }).tap();
  await expect(chart).toHaveAttribute('aria-valuetext', /Price unavailable, Misses deadline · tomorrow 07:00$/);
  await expect(plan.getByText(/^Misses deadline/)).toBeVisible();

  await chart.press('Home');
  await chart.press('ArrowRight');
  await expect(chart).toHaveAttribute('aria-valuetext', /^Wed 21 Oct · 18:45, [0-9,]+ kr, Published prices$/);
  expect(session.errors.filter(error => error.startsWith('pageerror'))).toEqual([]);
});
