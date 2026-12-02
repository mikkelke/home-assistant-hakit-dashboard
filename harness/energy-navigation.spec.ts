import { expect, test } from '@playwright/test';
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
