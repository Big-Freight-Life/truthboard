import { expect, test } from '@playwright/test';
import { seedCandidate, signInAsCandidate } from './support/candidate';
import { endMaintenance, seedOperator, signInAsOperator } from './support/operator';

/**
 * WS1: maintenance, end to end. It covers every candidate and employer page, so this spec runs alone, after every other
 * one (its own Playwright project). The operator turns it on and off through the Instance page; the operator workspace
 * and the status page stay reachable meanwhile.
 */
test('maintenance covers candidate and employer pages, keeps the operator console and status page, and ends', async ({ page, browser }) => {
  seedOperator('e2e-maint-op');
  seedCandidate('default', 'e2e-maint-candidate');
  try {
    await signInAsOperator(page, 'e2e-maint-op');
    await page.goto('/operator/instance');
    const section = page.getByRole('region', { name: 'Maintenance' });
    await section.getByRole('button', { name: 'Start maintenance' }).click();
    await expect(section.getByRole('status').filter({ hasText: 'Maintenance started.' })).toBeVisible();

    const candidate = await browser.newPage();
    await signInAsCandidate(candidate, 'e2e-maint-candidate');
    for (const path of ['/candidate', '/recruiter/company']) {
      await candidate.goto(path);
      await expect(candidate, path).toHaveTitle('Truthboard · Maintenance');
      await expect(candidate.getByRole('heading', { name: 'Down for maintenance' })).toBeVisible();
    }
    await expect(candidate.getByRole('link', { name: 'Check system status' })).toHaveAttribute('href', '/status');
    await candidate.goto('/status');
    await expect(candidate).toHaveTitle('Truthboard · System status');
    await expect(candidate.getByText('Down for planned maintenance')).toBeVisible();

    // The operator console stays open, so maintenance can be ended.
    await page.goto('/operator');
    await expect(page).toHaveTitle('Truthboard · Operator · Home');
    await page.goto('/operator/instance');
    await page.getByRole('region', { name: 'Maintenance' }).getByRole('button', { name: 'End maintenance' }).click();
    await expect(page.getByRole('region', { name: 'Maintenance' }).getByRole('status').filter({ hasText: 'Maintenance ended.' })).toBeVisible();

    await candidate.goto('/candidate');
    await expect(candidate).not.toHaveTitle('Truthboard · Maintenance');
    await candidate.close();
  } finally {
    endMaintenance();
  }
});
