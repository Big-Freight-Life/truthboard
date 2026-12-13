import { expect, test } from '@playwright/test';

test('skip link and specimen keep keyboard focus', async ({ page }) => {
  await page.goto('/');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('main')).toBeFocused();
  const toggle = page.getByRole('button', { name: 'Interested (demo)' });
  await expect(toggle).toBeEnabled();
  await page.keyboard.press('Tab');
  await expect(toggle).toBeFocused();
  await page.keyboard.press('Enter');
  const hide = page.getByRole('button', { name: 'Hide demo identity' });
  await expect(hide).toBeFocused();
  await expect(hide).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('Illustrative identity shown. No reveal was recorded.')).toBeVisible();
  await page.keyboard.press('Space');
  await expect(toggle).toBeFocused();
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
});

test('support FAQ and validation work with the keyboard', async ({ page }) => {
  await page.goto('/support');
  await expect(page.getByRole('button', { name: 'Check demo request' })).toBeEnabled();
  const question = page.getByText('Who can see my evidence?', { exact: true });
  await question.focus();
  await page.keyboard.press('Enter');
  await expect(question.locator('..')).toHaveAttribute('open', '');
  await expect(question).toBeFocused();
  await page.getByLabel('Contact email').fill('reader@example.com');
  const message = page.getByLabel('What happened?');
  await message.fill('short');
  await page.getByRole('button', { name: 'Check demo request' }).focus();
  await page.keyboard.press('Enter');
  await expect(message).toBeFocused();
  await expect(message).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByRole('main').getByRole('alert')).toContainText('Add a little more detail');
  await message.fill('A descriptive demo message.');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Check demo request' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toContainText('not saved or sent');
  await expect(message).toHaveValue('A descriptive demo message.');
});

test('public pages have unique titles and unknown pages return 404', async ({ page }) => {
  for (const [route, title] of [
    ['/how-it-works', 'How assessment works'], ['/privacy', 'Privacy notice'],
    ['/terms', 'Terms of service'], ['/support', 'Help and support'],
  ]) {
    await page.goto(route!);
    await expect(page).toHaveTitle(`Truthboard · ${title}`);
    await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
    if (route === '/privacy' || route === '/terms') {
      await expect(page.getByText('Draft for review')).toBeVisible();
    }
  }
  const response = await page.goto('/missing-public-page');
  expect(response?.status()).toBe(404);
  const home = page.getByRole('link', { name: 'Go home' });
  await home.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/$/);
});
