import { expect, test } from '@playwright/test';
import { createHouse } from './fixtures/house';
import { openDashboard } from './session';

test('a machine opened from Live survives the dashboard hash poll', async ({ page }) => {
  await openDashboard(page, createHouse(), { hash: '#energy' });
  await page.locator('.ev-suggest').tap();

  const machinePlan = page.getByRole('dialog', { name: 'Washer' });
  await expect(machinePlan).toBeVisible();
  // The dashboard polls its parent location every 500 ms.
  await page.waitForTimeout(650);
  await expect(machinePlan).toBeVisible();
  await machinePlan.getByRole('button', { name: 'Close', exact: true }).tap();
  await expect(machinePlan).toBeHidden();
  await expect(page.getByRole('tab', { name: 'Plan', exact: true })).toHaveAttribute('aria-selected', 'true');
});
