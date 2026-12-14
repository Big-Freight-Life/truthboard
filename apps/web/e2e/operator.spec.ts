import { expect, test } from '@playwright/test';

test('operator route stays closed without a provisioned operator session', async ({ page }) => {
  await page.goto('/operator');
  await expect(page).toHaveTitle('Truthboard · Sign in');
  await expect(page.getByRole('heading', { name: 'Sign in to continue' })).toBeVisible();
  await expect(page.getByText('This area is only for the team that runs this Truthboard.')).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Company status' })).toHaveCount(0);
  await expect(page.getByRole('main').getByText(/candidate|receipt|identity|evidence/i)).toHaveCount(0);
});
