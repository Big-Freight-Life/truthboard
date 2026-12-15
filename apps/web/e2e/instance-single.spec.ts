import { expect, test } from '@playwright/test';
import { isolateInstanceFixture, restoreCompanies, resetInstanceToMultiple, seedOperator, signInAsOperator } from './support/operator';

/**
 * IN1: switching to single company, end to end. The mode is global and the other specs expect multiple companies, so
 * this spec runs in its own Playwright project after all of them (playwright.config.ts). It rejects every company but
 * Instance Fixture One through a local-only seed, switches through the Instance page, checks what the switch shows,
 * then switches back and restores the companies it rejected.
 */
const SUBJECT = 'e2e-op-single';
const RUN_FOR = 'This Truthboard is run for Instance Fixture One';

test('switching to single company names the company on the landing and hides company review', async ({ page, browser }) => {
  seedOperator(SUBJECT);
  const changed = isolateInstanceFixture();
  try {
    await signInAsOperator(page, SUBJECT);
    await page.goto('/operator/instance');
    const single = page.getByRole('radio', { name: /Single company/ });
    await expect(single).toBeEnabled();
    await single.check();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Saved: single company.' })).toBeVisible();
    await expect(page.getByText(`${RUN_FOR} (instance-one.example).`)).toBeVisible();
    await expect(page.getByRole('radio', { name: /Single company/ })).toBeChecked();

    // The Companies queue is hidden: no nav link, and the page says it isn't used here.
    const nav = page.getByRole('navigation', { name: 'Operator' });
    await expect(nav.getByRole('link', { name: 'Instance' })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Companies' })).toHaveCount(0);
    // (WS1) Operator Home lists no Companies queue; the Companies page, by its address, says it isn't used here.
    await page.goto('/operator');
    await expect(page.getByRole('heading', { name: 'No queues yet' })).toBeVisible();
    await page.goto('/operator/companies');
    await expect(page.getByText('Not used on a single-company instance.')).toBeVisible();
    await expect(page.getByText(`${RUN_FOR}. It was approved automatically once its domain was verified.`)).toBeVisible();

    // A visitor's landing names the company and offers sign-in instead of company setup.
    const visitor = await browser.newPage();
    await visitor.goto('/');
    await expect(visitor.getByText(`${RUN_FOR}. Sign in with your work email.`)).toBeVisible();
    await expect(visitor.getByText('Sign in to hire')).toBeVisible();
    await expect(visitor.getByText('Set up your company')).toHaveCount(0);
    // (B1) For employers offers sign-in to the company instead of setup, in the hero and the closing band.
    await visitor.goto('/employers');
    await expect(visitor.getByText('Sign in to Instance Fixture One')).toHaveCount(2);
    await expect(visitor.getByText(`${RUN_FOR}. Sign in with your work email.`)).toBeVisible();
    await expect(visitor.locator('dl.faq dd').first()).toHaveText(/^This Truthboard is run for Instance Fixture One\. /);
    await expect(visitor.getByText('Whoever runs a copy.')).toHaveCount(0);
    await expect(visitor.getByText('Set up your company')).toHaveCount(0);
    await visitor.close();

    // Back to multiple companies: review and setup reopen.
    await page.goto('/operator/instance');
    await page.getByRole('radio', { name: /Multiple companies/ }).check();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Saved: multiple companies.' })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Operator' }).getByRole('link', { name: 'Companies' })).toBeVisible();
  } finally {
    // Whatever failed above, leave the shared deployment as the other specs and later CI steps expect: multiple
    // companies, then the rejected companies put back.
    resetInstanceToMultiple();
    restoreCompanies(changed);
  }
});
