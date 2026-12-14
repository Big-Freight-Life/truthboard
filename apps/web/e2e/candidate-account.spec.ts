import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { seedCandidate, signInAsCandidate } from './support/candidate';

// A subject of its own, so these tests never reseed the evidence workspace's candidate while it runs on another worker.
const SUBJECT = 'e2e-account';
// The form's own error line (Next's route announcer is also an alert).
const problem = (page: Page) => page.locator('.candidate-error[role=alert]:not(:empty)');
const start = async (page: Page, scenario: 'default' | 'new' | 'activity', path: string) => {
  seedCandidate(scenario, SUBJECT);
  await signInAsCandidate(page, SUBJECT);
  await page.goto(path);
};

test.describe('candidate account (C4: onboarding, consent, settings and rights)', () => {
  test.describe.configure({ mode: 'serial' });

  test('a new candidate is sent to onboarding and must turn on every point, attest rights, then lands on their evidence', async ({ page }) => {
    await start(page, 'new', '/candidate');
    await expect(page).toHaveURL(/\/candidate\/onboarding$/);
    await expect(page.getByRole('heading', { name: 'Tell us who you are' })).toBeVisible();
    await expect(page.getByRole('list', { name: 'Setup progress' }).getByRole('listitem').nth(0)).toHaveAttribute('aria-current', 'step');

    await page.getByLabel('Your name').fill('Avery Chen');
    await page.getByLabel('LinkedIn profile').fill('https://example.com/avery');
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(problem(page)).toHaveText('Use a LinkedIn profile URL such as https://www.linkedin.com/in/your-name.');
    await page.getByLabel('LinkedIn profile').fill('https://www.linkedin.com/in/avery-chen');
    await page.getByRole('button', { name: 'Continue' }).click();

    await expect(page.getByRole('heading', { name: 'How your work is used' })).toBeVisible();
    const switches = page.getByRole('switch');
    await expect(switches).toHaveCount(4);
    // Nothing is pre-selected.
    for (let i = 0; i < 4; i++) await expect(switches.nth(i)).not.toBeChecked();
    await page.getByText('Age and location').click();
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(problem(page)).toHaveText('Turn on each point to continue. You can change these later in Settings.');
    for (const label of ['Assess my approved evidence', 'Allow identity reveals', 'Decisions stay with people']) await page.getByText(label).click();
    await page.getByRole('button', { name: 'Continue' }).click();

    await expect(page.getByRole('heading', { name: 'You own what you share' })).toBeVisible();
    await page.getByRole('button', { name: 'Finish setup' }).click();
    await expect(problem(page)).toHaveText('Confirm you have the right to share your work.');
    await page.getByRole('checkbox', { name: /mine to share/ }).check();
    await page.getByRole('button', { name: 'Finish setup' }).click();
    await expect(page).toHaveURL(/\/candidate$/);
    await expect(page.getByRole('heading', { name: 'Your evidence' })).toBeVisible();
    await expect(page.getByText('Recruiters can’t see your profile right now')).toHaveCount(0);
  });

  test('turning a sharing point off hides the profile until it is turned on again; evidence stays reachable', async ({ page }) => {
    await start(page, 'default', '/candidate/settings/sharing');
    await expect(page.getByRole('heading', { name: 'Sharing' })).toBeVisible();
    await page.getByText('Allow identity reveals').click();
    await page.getByRole('button', { name: 'Save choices' }).click();
    await expect(problem(page)).toContainText('Recruiters can’t see your profile until every point is on.');
    await expect(page.getByText('Recruiters can’t see your profile right now')).toBeVisible();
    // Self-access stays open while hidden.
    await page.goto('/candidate');
    await expect(page.getByRole('heading', { name: 'Your evidence' })).toBeVisible();
    await page.getByRole('link', { name: 'Review sharing' }).click();
    await page.getByText('Allow identity reveals').click();
    await page.getByRole('button', { name: 'Save choices' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Choices saved' })).toContainText('Recruiters can see your approved work.');
    await expect(page.getByText('Recruiters can’t see your profile right now')).toHaveCount(0);
  });

  test('blocks a company by name, refuses a duplicate, and unblocks it', async ({ page }) => {
    await start(page, 'default', '/candidate/settings/companies');
    await page.getByLabel('Company name').fill('Nowhere Holdings');
    await page.getByRole('button', { name: 'Block', exact: true }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Blocked' })).toHaveText('Blocked Nowhere Holdings. They can no longer see you.');
    const row = page.locator('.candidate-co-row').filter({ hasText: 'Nowhere Holdings' });
    await expect(row).toContainText('Blocked by name');
    await page.getByLabel('Company name').fill('  nowhere holdings ');
    await page.getByRole('button', { name: 'Block', exact: true }).click();
    await expect(problem(page)).toHaveText('nowhere holdings is already blocked.');
    await row.getByRole('button', { name: /Unblock/ }).click();
    await expect(row).toHaveCount(0);
  });

  test('shows the access log and blocks a company from it', async ({ page }) => {
    await start(page, 'activity', '/candidate/activity');
    await expect(page.getByRole('heading', { name: 'Access log' })).toBeVisible();
    const entry = page.getByRole('listitem').filter({ hasText: 'Northwind Analytics' });
    await expect(entry).toContainText('Read your approved evidence');
    await entry.getByRole('button', { name: 'Block Northwind Analytics' }).click();
    await expect(entry).toContainText('Blocked');
    await page.goto('/candidate/settings/companies');
    const row = page.locator('.candidate-co-row').filter({ hasText: 'Northwind Analytics' });
    await expect(row).toContainText('Blocked');
    await row.getByRole('button', { name: 'Unblock Northwind Analytics' }).click();
    await expect(row).toContainText('Allowed');
    // A block by typed name shows on the company's access-log row too, with no Block button there.
    await page.getByLabel('Company name').fill('northwind analytics');
    await page.getByRole('button', { name: 'Block', exact: true }).click();
    await expect(row.first()).toContainText('Blocked by name');
    await expect(row.first().getByRole('button', { name: 'Block Northwind Analytics' })).toHaveCount(0);
    await page.goto('/candidate/activity');
    await expect(entry).toContainText('Blocked by name');
    await expect(entry.getByRole('button')).toHaveCount(0);
  });

  test('saves notification choices', async ({ page }) => {
    await start(page, 'default', '/candidate/settings/notifications');
    const updatesEmail = page.getByRole('checkbox', { name: 'Updates about your work by email' });
    await expect(updatesEmail).toBeChecked();
    await expect(page.getByRole('checkbox', { name: 'Policy changes by email' })).not.toBeChecked();
    await updatesEmail.uncheck();
    await page.getByRole('button', { name: 'Save preferences' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Preferences saved.' })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('checkbox', { name: 'Updates about your work by email' })).not.toBeChecked();
  });

  test('sends a request for a human review and downloads an export with the candidate’s own data', async ({ page }) => {
    await start(page, 'default', '/candidate/settings/data');
    await page.getByRole('button', { name: 'New request' }).click();
    await page.getByLabel('Details').fill('Too short');
    await page.getByRole('button', { name: 'Send request' }).click();
    await expect(problem(page)).toHaveText('Add a little more detail so the reviewer can help.');
    await page.getByLabel('Details').fill('Please have a person re-read my retrieval pipeline evidence.');
    await page.getByRole('button', { name: 'Send request' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Your request has been sent.' })).toBeVisible();
    await expect(page.locator('.candidate-co-row').filter({ hasText: 'retrieval pipeline evidence' })).toContainText('Open');

    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download export' }).click();
    const file = await download;
    expect(file.suggestedFilename()).toBe('truthboard-export.json');
    const data = JSON.parse(await readFile((await file.path())!, 'utf8'));
    expect(data.format).toBe('truthboard-export-1');
    expect(data.profile.name).toBe('Sam Rivera');
    expect(data.requests.map((r: { detail: string }) => r.detail)).toContain('Please have a person re-read my retrieval pipeline evidence.');
    expect(data.receipts.length).toBe(4);
  });

  test('keeps keyboard focus visible and settings within a 390px viewport', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await start(page, 'default', '/candidate/settings/profile');
    await expect(page.getByRole('heading', { name: 'Profile' })).toBeVisible();
    await expect(page.getByLabel('Name')).toHaveValue('Sam Rivera');
    await page.keyboard.press('Tab');
    await expect(page.locator(':focus-visible')).toHaveCount(1);
    for (const tab of ['sharing', 'companies', 'notifications', 'data']) {
      await page.goto(`/candidate/settings/${tab}`);
      await expect(page.getByRole('link', { name: 'Your data' })).toBeVisible();
      expect(await page.locator('body').evaluate((body) => body.scrollWidth), tab).toBeLessThanOrEqual(390);
    }
  });
});
