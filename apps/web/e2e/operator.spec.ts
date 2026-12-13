import { expect, test } from '@playwright/test';

test('operator route stays closed without a provisioned operator session', async ({ page }) => {
  await page.goto('/operator');
  await expect(page).toHaveTitle('Truthboard · Company review');
  await expect(page.getByRole('heading', { name: 'Operator session required' })).toBeVisible();
  await expect(page.getByText('Company review is available to provisioned operator accounts.')).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Company status' })).toHaveCount(0);
  await expect(page.getByText(/candidate|receipt|identity|evidence/i)).toHaveCount(0);
});
