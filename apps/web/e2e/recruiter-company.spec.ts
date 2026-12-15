import { expect, test, type Page } from '@playwright/test';
import { seedCandidate, signInAsCandidate } from './support/candidate';
import { seedCompany, signInAsRecruiter, type CompanyScenario } from './support/recruiter';

// The form's own error line (Next's route announcer is also an alert).
const problem = (page: Page) => page.locator('.rc-error[role=alert]:not(:empty)');
const step = (page: Page, name: string) => page.getByRole('list', { name: 'Company setup' }).getByRole('listitem').filter({ hasText: name });

/** Every test has its own recruiter and its own domain, so tests can run in parallel. */
async function start(page: Page, scenario: CompanyScenario, subject: string, domain: string, email = `sam@${domain}`) {
  seedCompany(scenario, subject, email, domain);
  await signInAsRecruiter(page, subject, email);
  await page.goto('/recruiter/company');
}

test.describe('recruiter company page (J1: company, team, domain verification)', () => {
  test('a newcomer creates a company from their work email and is asked to verify the domain', async ({ page }) => {
    await start(page, 'newcomer', 'e2e-rc-new', 'brightwater.example');
    await expect(page).toHaveTitle('Truthboard · Admin & team');
    await expect(page.getByRole('heading', { name: 'Create your company' })).toBeVisible();
    await expect(step(page, 'Create company')).toHaveAttribute('aria-current', 'step');
    await expect(page.getByLabel('Company domain')).toHaveValue('brightwater.example');

    await page.getByLabel('Company name').fill('Brightwater Logistics');
    await page.getByLabel('Industry').selectOption('Transportation and logistics');
    await page.getByLabel('Company size').selectOption('51–200');
    await page.getByLabel('Headquarters city').fill('Memphis');
    await page.getByLabel('State or territory').selectOption('TN');
    await page.getByRole('button', { name: 'Create company' }).click();

    await expect(page.getByRole('heading', { name: 'Verify your domain' })).toBeVisible();
    await expect(step(page, 'Verify domain')).toHaveAttribute('aria-current', 'step');
    await expect(page.getByText('_truthboard.brightwater.example')).toBeVisible();
    await expect(page.getByText(/^truthboard-verify=[0-9a-f]{32}$/)).toBeVisible();
    // A domain is verified only by a record egress finds; there is no button that marks it verified.
    await expect(page.getByRole('heading', { name: 'Domain verified' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: '+ Invite teammate' })).toBeDisabled();
    await expect(page.getByRole('heading', { name: 'Team', exact: true })).toBeVisible();
    await expect(page.getByText('sam@brightwater.example (you)')).toBeVisible();
  });

  test('a personal email provider cannot create a company', async ({ page }) => {
    await start(page, 'newcomer', 'e2e-rc-free', 'freemail-guard.example', 'sam.rivera@gmail.com');
    await expect(page.getByRole('note')).toHaveText('Use your company’s own domain. Personal email providers can’t create or join a company.');
    await expect(page.getByRole('button', { name: 'Create company' })).toBeDisabled();
  });

  test('an Admin invites a hiring manager only with a job, cancels an invite and submits for review', async ({ page }) => {
    await start(page, 'admin', 'e2e-rc-admin', 'larkspur.example');
    await expect(page.getByRole('heading', { name: 'Domain verified' })).toBeVisible();
    await expect(page.getByLabel('Company domain')).toHaveAttribute('readonly', '');
    await expect(page.getByRole('heading', { name: 'Submit for review' })).toBeVisible();

    await page.getByRole('button', { name: '+ Invite teammate' }).click();
    const dialog = page.getByRole('dialog', { name: 'Invite a teammate' });
    await expect(dialog.getByLabel('Work email')).toBeFocused();
    // Admins and recruiters see every job: their job boxes are checked and locked.
    await expect(dialog.getByRole('checkbox', { name: 'All current and future jobs' })).toBeChecked();
    await expect(dialog.getByRole('checkbox', { name: 'Support Automation Engineer' })).toBeDisabled();
    await dialog.getByLabel('Work email').fill('jordan@larkspur.example');
    await dialog.getByLabel('Role').selectOption('hiring_manager');
    await dialog.getByRole('button', { name: 'Send invitation' }).click();
    await expect(problem(page)).toHaveText('Choose at least one job for a hiring manager.');
    await dialog.getByLabel('Work email').fill('jordan@elsewhere.example');
    await dialog.getByRole('checkbox', { name: 'Support Automation Engineer' }).check();
    await dialog.getByRole('button', { name: 'Send invitation' }).click();
    await expect(problem(page)).toHaveText('Use a work email at larkspur.example.');
    await dialog.getByLabel('Work email').fill('jordan@larkspur.example');
    await dialog.getByRole('button', { name: 'Send invitation' }).click();
    await expect(dialog).toHaveCount(0);
    const jordan = page.locator('.rc-member').filter({ hasText: 'jordan@larkspur.example' });
    await expect(jordan).toContainText('Hiring manager · Support Automation Engineer · Pending acceptance');

    await page.getByRole('button', { name: 'Cancel invite for riley@larkspur.example' }).click();
    await expect(page.getByText('riley@larkspur.example')).toHaveCount(0);

    await page.getByRole('button', { name: 'Submit for review' }).click();
    await expect(page.getByRole('heading', { name: 'In review' })).toBeVisible();
    await expect(step(page, 'Operator review')).toHaveAttribute('aria-current', 'step');
    await expect(page.getByRole('heading', { name: 'Review history' })).toBeVisible();
    await expect(page.getByText('Company submitted for review')).toBeVisible();
  });

  test('an Admin answers the reviewer’s question and the review goes back in progress', async ({ page }) => {
    await start(page, 'needs-info', 'e2e-rc-info', 'quillfeather.example');
    await expect(page.getByRole('heading', { name: 'The reviewer needs more information' })).toBeVisible();
    await expect(page.getByText('Please link a public page that names your hiring team.').first()).toBeVisible();
    await page.getByLabel('Your reply').fill('Our team page: https://quillfeather.example/team');
    await page.getByRole('button', { name: 'Send reply' }).click();
    await expect(page.getByRole('heading', { name: 'In review' })).toBeVisible();
    await expect(page.getByText('Company replied')).toBeVisible();
  });

  test('an approved company keeps its name, and the profile form invents no industry, size or state', async ({ page }) => {
    await start(page, 'approved', 'e2e-rc-approved', 'saltmarsh.example');
    await expect(page.getByRole('heading', { name: 'Company profile' })).toBeVisible();
    await expect(page.getByLabel('Company name')).toHaveAttribute('readonly', '');
    await expect(page.getByText(/The name of an approved company is locked/)).toBeVisible();
    for (const [label, placeholder] of [['Industry', 'Select an industry'], ['Company size', 'Select company size'], ['State or territory', 'Select a state or territory']] as const) {
      const select = page.getByLabel(label);
      await expect(select).toHaveValue('');
      await expect(select.locator('option:checked')).toHaveText(placeholder);
      await expect(select).toHaveAttribute('required', '');
    }
    // The browser asks for the missing choices instead of saving invented ones.
    await page.getByRole('button', { name: 'Save profile' }).click();
    expect(await page.getByLabel('Industry').evaluate((el) => (el as HTMLSelectElement).validity.valueMissing)).toBe(true);
    await expect(page.getByRole('status').filter({ hasText: 'Company profile saved.' })).toHaveCount(0);
    await page.getByLabel('Industry').selectOption('Technology');
    await page.getByLabel('Company size').selectOption('11–50');
    await page.getByLabel('State or territory').selectOption('TX');
    await page.getByRole('button', { name: 'Save profile' }).click();
    await expect(page.getByText('Company profile saved.')).toBeVisible();
    await expect(problem(page)).toHaveCount(0);
  });

  test('an invited colleague accepts and joins as a member without Admin settings', async ({ page }) => {
    await start(page, 'invitee', 'e2e-rc-invitee', 'harborlabs.example', 'casey@harborlabs.example');
    await expect(page.getByRole('heading', { name: 'Invitations' })).toBeVisible();
    await page.getByRole('button', { name: 'Accept invitation' }).click();
    await expect(page.getByRole('heading', { name: 'Harbor Freight Labs' })).toBeVisible();
    await expect(page.getByText(/You’re a Hiring manager/)).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Company profile' })).toHaveCount(0);
  });

  test('a candidate session sees no company page', async ({ page }) => {
    seedCandidate('empty', 'e2e-rc-candidate');
    await signInAsCandidate(page, 'e2e-rc-candidate');
    await page.goto('/recruiter/company');
    await expect(page).toHaveTitle('Truthboard · Access denied');
    await expect(page.getByText('Admin needs the Admin role. You’re signed in as a candidate.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Create company' })).toHaveCount(0);
  });
});
