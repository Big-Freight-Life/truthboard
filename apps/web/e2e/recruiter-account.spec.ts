import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { seedAccountSecurity, seedCompany, signInAsRecruiter, type CompanyScenario } from './support/recruiter';

// AC1: Your account, Settings → Security and Settings → Data (prototype accounts.js). Each test has its own recruiter
// and domain, so they run in parallel.
const problem = (page: Page) => page.locator('.rc-error[role=alert]:not(:empty)');
const saved = (page: Page) => page.locator('.rc-saved[role=status]:not(:empty)');
const section = (page: Page, name: string) => page.getByRole('region', { name, exact: true });

async function start(page: Page, scenario: CompanyScenario, subject: string, domain: string, path: string) {
  seedCompany(scenario, subject, `sam@${domain}`, domain);
  await signInAsRecruiter(page, subject, `sam@${domain}`);
  await page.goto(path);
}

test.describe('Your account (AC1)', () => {
  test('opens from the account menu, saves a name, removes a passkey, signs out another session, and logs each change', async ({ page }) => {
    const subject = 'e2e-acct-main';
    seedCompany('admin', subject, 'sam@acct-main.example', 'acct-main.example');
    seedAccountSecurity(subject, { google: true, passkeys: [{ id: 'pk_e2e_1', name: 'Work laptop' }], otherSession: true });
    await signInAsRecruiter(page, subject, 'sam@acct-main.example');
    await page.goto('/recruiter/company');
    await page.getByRole('button', { name: 'Account menu' }).click();
    await page.getByRole('menuitem', { name: 'Your account' }).click();
    await expect(page).toHaveURL(/\/recruiter\/account$/);
    await expect(page).toHaveTitle('Truthboard · Your account');
    await expect(page.getByRole('heading', { name: 'Your account', level: 1 })).toBeVisible();
    await expect(page.getByLabel('Work email')).toHaveValue('sam@acct-main.example');

    await page.getByLabel('Name').fill('  Sam   Rivera ');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(saved(page).first()).toHaveText('Saved.');
    await expect(page.getByLabel('Name')).toHaveValue('  Sam   Rivera ');

    // Adding a method is the provider's own flow, which opens with sign-in (F1).
    await expect(page.getByRole('button', { name: 'Add a passkey' })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Turn on' })).toBeDisabled();
    const passkeys = section(page, 'Passkeys');
    await expect(passkeys.getByText('Work laptop')).toBeVisible();
    await passkeys.getByRole('button', { name: 'Remove the passkey Work laptop' }).click();
    await expect(passkeys.getByText('No passkeys yet.')).toBeVisible();

    const sessions = section(page, 'Sessions and devices');
    await expect(sessions.getByText('This session')).toBeVisible();
    await expect(sessions.getByText('Safari on iPhone')).toBeVisible();
    await sessions.getByRole('button', { name: 'Sign out other sessions' }).click();
    await expect(sessions.getByText('Safari on iPhone')).toHaveCount(0);
    await expect(sessions.getByRole('button', { name: 'Sign out other sessions' })).toBeDisabled();

    const log = section(page, 'Recent security activity');
    await expect(log.getByText('Changed your name')).toBeVisible();
    await expect(log.getByText('Removed the passkey Work laptop')).toBeVisible();
    await expect(log.getByText('Signed out of 1 other session')).toBeVisible();

    // The same changes are in the company audit log.
    await page.goto('/recruiter/settings/audit');
    await expect(page.getByRole('heading', { name: 'Changed their name' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Removed a passkey' })).toBeVisible();
  });
});

test.describe('Settings → Security (AC1)', () => {
  test('an Admin can only require two-step once they have it, and then the teammates without it are listed', async ({ page }) => {
    const subject = 'e2e-acct-policy';
    await start(page, 'admin', subject, 'acct-policy.example', '/recruiter/settings/security');
    await expect(page).toHaveTitle('Truthboard · Settings · Security');
    const twoStepRule = page.getByRole('checkbox', { name: 'Require two-step verification for everyone who can reveal' });
    await twoStepRule.check();
    await page.getByRole('button', { name: 'Save policy' }).click();
    await expect(problem(page)).toContainText('You don’t meet this policy yourself yet.');

    seedAccountSecurity(subject, { twoStep: true });
    await page.reload();
    await twoStepRule.check();
    await page.getByLabel('Session length').selectOption({ label: '1 day' });
    await page.getByRole('button', { name: 'Save policy' }).click();
    await expect(saved(page)).toHaveText('Security policy saved.');
    const gaps = section(page, 'Who doesn’t meet it yet');
    await expect(gaps.getByText('morgan@acct-policy.example')).toBeVisible();
    await expect(gaps.getByText('Admin · Two-step verification is off')).toBeVisible();

    await page.goto('/recruiter/settings/audit');
    await expect(page.getByRole('heading', { name: 'Changed the security policy: two-step verification required for everyone who can reveal; session length from 7 days to 1 day' })).toBeVisible();

    // Two-step can't be turned off while the company requires it.
    await page.goto('/recruiter/account');
    await expect(section(page, 'Two-step verification').getByRole('button', { name: 'Turn off' })).toBeDisabled();
    await expect(page.getByText('Required by your company’s security policy.')).toBeVisible();
  });

  test('someone who no longer meets the policy is stopped on every company page, and Your account stays open', async ({ page }) => {
    const subject = 'e2e-acct-blocked';
    seedCompany('admin', subject, 'sam@acct-blocked.example', 'acct-blocked.example');
    seedAccountSecurity(subject, { twoStep: true });
    await signInAsRecruiter(page, subject, 'sam@acct-blocked.example');
    await page.goto('/recruiter/settings/security');
    await page.getByRole('checkbox', { name: 'Require two-step verification for everyone who can reveal' }).check();
    await page.getByRole('button', { name: 'Save policy' }).click();
    await expect(saved(page)).toHaveText('Security policy saved.');

    // The provider now reports two-step off (as after a change in its own screens).
    seedAccountSecurity(subject, { twoStep: false });
    for (const path of ['/recruiter/jobs', '/recruiter/company', '/recruiter/settings/security']) {
      await page.goto(path);
      await expect(page.getByRole('heading', { name: 'Your company’s security policy needs a change' }), path).toBeVisible();
    }
    await page.getByRole('link', { name: 'Open Your account' }).click();
    await expect(page).toHaveURL(/\/recruiter\/account$/);
    await expect(page.getByRole('note').filter({ hasText: 'Two-step verification is off' })).toBeVisible();
    await expect(page.getByText('Your company requires it for everyone who can reveal.')).toBeVisible();
  });
});

test.describe('Settings → Data (AC1)', () => {
  test('an Admin exports the company, then schedules the closure 14 days out and cancels it', async ({ page }) => {
    await start(page, 'admin', 'e2e-acct-data', 'acct-data.example', '/recruiter/settings/data');
    await expect(page).toHaveTitle('Truthboard · Settings · Data');
    await expect(page.getByText('Identity of candidates you haven’t revealed')).toBeVisible();
    await expect(page.getByText('Export your company data first.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Schedule closure' })).toBeDisabled();

    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Prepare export' }).click()]);
    expect(download.suggestedFilename()).toMatch(/^larkspur-labs-export-\d{4}-\d{2}-\d{2}\.json$/);
    const data = JSON.parse(await readFile((await download.path())!, 'utf8')) as { company: { name: string }; jobs: { title: string }[]; team: { email: string }[]; excluded: unknown[] };
    expect(data.company.name).toBe('Larkspur Labs');
    expect(data.jobs.map((j) => j.title).sort()).toEqual(['Support Automation Engineer', 'Warehouse Operations Analyst']);
    expect(data.team.map((m) => m.email).sort()).toEqual(['morgan@acct-data.example', 'sam@acct-data.example']);
    expect(data.excluded).toHaveLength(4);
    await expect(page.getByText(/^Last exported .* by sam@acct-data\.example\.$/)).toBeVisible();

    const confirm = page.getByLabel('Type Larkspur Labs to confirm');
    await confirm.fill('Larkspur');
    await page.getByRole('button', { name: 'Schedule closure' }).click();
    await expect(problem(page)).toHaveText('Type your company’s name exactly to confirm.');
    await confirm.fill('  larkspur labs ');
    await page.getByRole('button', { name: 'Schedule closure' }).click();
    await expect(page.getByRole('heading', { name: /^Closing on / })).toBeVisible();
    await expect(page.getByText('Asked by sam@acct-data.example')).toBeVisible();

    await page.getByRole('button', { name: 'Cancel closure' }).click();
    await expect(page.getByRole('heading', { name: 'Close your company account' })).toBeVisible();

    await page.goto('/recruiter/settings/audit');
    for (const name of ['Exported company data', 'Scheduled the company closure', 'Cancelled the company closure']) await expect(page.getByRole('heading', { name })).toBeVisible();
  });

  test('a Recruiter can open neither Security nor Data', async ({ page }) => {
    await start(page, 'member', 'e2e-acct-member', 'acct-member.example', '/recruiter/settings/data');
    await expect(page.getByRole('heading', { name: /Access denied|You don’t have access/ })).toBeVisible();
    await page.goto('/recruiter/settings/security');
    await expect(page.getByRole('heading', { name: /Access denied|You don’t have access/ })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Prepare export' })).toHaveCount(0);
  });
});
