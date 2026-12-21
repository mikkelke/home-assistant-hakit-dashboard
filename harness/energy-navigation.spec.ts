import { expect, test } from '@playwright/test';
import type { EnergyPrefs } from '../src/energy/types';
import { createHouse } from './fixtures/house';
import { openDashboard } from './session';

test('Live shows power flow and running appliances, and appliance planning lives in Plan', async ({ page }) => {
  await openDashboard(page, createHouse(), { hash: '#energy' });

  const flow = page.getByRole('img', { name: /^Power flow:/ });
  await expect(flow).toBeInViewport();
  await expect(page.locator('.ev-live-metrics + .plan-card').getByRole('img', { name: /^Power flow:/ })).toBeVisible();
  await expect(page.getByText('Price now', { exact: true })).toBeVisible();
  await expect(page.locator('.ev-live-active').getByText(/ECO.*done/)).toBeVisible();
  await expect(page.locator('.energy-page-content')).not.toContainText(/start tomorrow|set knob|cheapest 3 h/i);

  await page.getByRole('tab', { name: 'Plan', exact: true }).tap();
  await page.getByRole('button', { name: 'Washer plan', exact: true }).tap();

  const machinePlan = page.getByRole('dialog', { name: 'Washer' });
  await expect(machinePlan).toBeVisible();
  await expect(machinePlan.getByText(/^Start tomorrow/)).toBeVisible();
  // The dashboard polls its parent location every 500 ms.
  await page.waitForTimeout(650);
  await expect(machinePlan).toBeVisible();
  await machinePlan.getByRole('button', { name: 'Close', exact: true }).tap();
  await expect(machinePlan).toBeHidden();
  await expect(page.getByRole('tab', { name: 'Plan', exact: true })).toHaveAttribute('aria-selected', 'true');
});

test('Rooms opens a device three meters below the room supply', async ({ page }) => {
  const house = createHouse();
  const prefs = house.ws['energy/get_prefs'];
  const names = ['Technical room', 'Core switch', 'Room switch', 'Living room access point'];
  const ids = ['sensor.technical_relay_energy', 'sensor.core', 'sensor.switch', 'sensor.ap'];
  house.ws['energy/get_prefs'] = (message, context) => {
    const config = prefs(message, context) as EnergyPrefs;
    for (let i = 1; i < ids.length; i++) {
      config.device_consumption.push({ stat_consumption: ids[i], name: names[i], included_in_stat: ids[i - 1] });
    }
    return config;
  };
  for (const id of ids.slice(1)) house.statistics[id] = house.statistics[ids[0]];
  await openDashboard(page, house, { hash: '#energy=rooms' });
  await page.locator('.ev-rrow').filter({ hasText: 'Technical Room' }).tap();
  const rows = page.locator('.ev-drow');
  await expect(rows.locator('.ev-rname')).toHaveText(names);
  const offsets = await rows.evaluateAll(items => items.map(item => parseFloat(getComputedStyle(item).paddingLeft)));
  for (let i = 1; i < offsets.length; i++) expect(offsets[i]).toBeGreaterThan(offsets[i - 1]);
  await rows.last().tap();
  await expect(page.getByRole('dialog', { name: names[3] })).toBeVisible();
});

test('Rooms aligns the text in both power chips even when device names are clipped', async ({ page }) => {
  await openDashboard(page, createHouse(), { hash: '#energy=rooms' });
  const pairs = page.locator('.ev-rsub:has(.ev-chip-fit)');
  await expect(pairs.first()).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const measurements = await pairs.evaluateAll(rows =>
    rows.map(row =>
      Array.from(row.children, chip => {
        const range = document.createRange();
        range.selectNodeContents(chip);
        const text = range.getBoundingClientRect();
        const box = chip.getBoundingClientRect();
        return { offset: text.top + text.height / 2 - box.top - box.height / 2, font: getComputedStyle(chip).font };
      })
    )
  );
  for (const [power, device] of measurements) {
    expect(Math.abs(power.offset - device.offset)).toBeLessThan(1);
    expect(device.font).toBe(power.font);
  }
});
