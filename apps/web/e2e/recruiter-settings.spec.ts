import { expect, test, type Page } from '@playwright/test';
import { seedCompany, signInAsRecruiter, type CompanyScenario } from './support/recruiter';

// E1: company settings (prototype settings.js). Every test has its own recruiter and domain, so they run in parallel.
const problem = (page: Page) => page.locator('.rc-error[role=alert]:not(:empty)');
const saved = (page: Page) => page.locator('.rc-saved[role=status]');
const tab = (page: Page, name: string) => page.getByRole('navigation', { name: 'Company settings' }).getByRole('link', { name, exact: true });

async function start(page: Page, scenario: CompanyScenario, subject: string, domain: string, path = '/recruiter/settings') {
  seedCompany(scenario, subject, `sam@${domain}`, domain);
  await signInAsRecruiter(page, subject, `sam@${domain}`);
  await page.goto(path);
}

test.describe('company settings (E1)', () => {
  test('an Admin opens Settings from Admin & team and reads the roles matrix, which has nothing to change', async ({ page }) => {
    await start(page, 'admin', 'e2e-set-roles', 'set-roles.example', '/recruiter/company');
    await page.getByRole('link', { name: 'Settings', exact: true }).click();
    await expect(page).toHaveURL(/\/recruiter\/settings\/roles$/);
    await expect(page).toHaveTitle('Truthboard · Settings · Roles and permissions');
    for (const name of ['Roles and permissions', 'Approvals', 'Notification templates', 'Company defaults', 'Audit log']) await expect(tab(page, name)).toBeVisible();
    await expect(tab(page, 'Roles and permissions')).toHaveAttribute('aria-current', 'page');
    const matrix = page.getByRole('table', { name: 'What each role can do' });
    await expect(matrix.getByRole('columnheader')).toHaveText(['Can', 'Admin', 'Recruiter', 'Hiring manager']);
    const manage = matrix.getByRole('row', { name: /Manage settings/ });
    await expect(manage.getByRole('cell')).toHaveText(['Yes', 'No', 'No']);
    await expect(matrix.getByRole('row', { name: /Read evidence/ }).getByRole('cell')).toHaveText(['Yes', 'Yes', 'Shared with them']);
    await expect(page.locator('main').locator('input, select, textarea')).toHaveCount(0);
  });

  test('approvals: an Admin names the job-request approver and turns on a second OK, and both appear in the audit log', async ({ page }) => {
    await start(page, 'admin', 'e2e-set-approvals', 'set-approvals.example', '/recruiter/settings/approvals');
    await expect(page).toHaveTitle('Truthboard · Settings · Approvals');
    const approver = page.getByLabel('Job requests are approved by');
    await expect(approver).toHaveValue('any');
    const secondOk = page.getByRole('checkbox', { name: 'Require a second teammate’s OK before a reveal' });
    await expect(secondOk).not.toBeChecked();
    await approver.selectOption({ label: 'morgan@set-approvals.example' });
    await secondOk.check();
    await page.getByRole('button', { name: 'Save approvals' }).click();
    await expect(saved(page)).toHaveText('Approvals saved.');

    await tab(page, 'Audit log').click();
    await expect(page).toHaveTitle('Truthboard · Settings · Audit log');
    await expect(page.getByRole('heading', { name: 'Job requests are now approved by morgan@set-approvals.example' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Turned on a second OK for reveals' })).toBeVisible();
    await expect(page.getByText('sam@set-approvals.example').first()).toBeVisible();
  });

  test('templates: the preview keeps the required lines while typing, a link is refused, and Restore default undoes a save', async ({ page }) => {
    await start(page, 'admin', 'e2e-set-templates', 'set-templates.example', '/recruiter/settings/templates');
    await expect(page).toHaveTitle('Truthboard · Settings · Notification templates');
    await expect(page.getByRole('heading', { name: 'Invite message' })).toBeVisible();
    const preview = page.locator('#set-preview');
    const required = page.locator('.set-locked');
    await expect(required).toContainText('The invite link');
    await expect(required).toContainText('Taking part is optional');

    await page.getByLabel('Intro').fill('Hello from {company}. Show us your work for {job}.');
    await expect(preview).toContainText('Hello from Larkspur Labs.');
    await expect(preview).toContainText('Taking part is optional. Your application continues either way.');
    await expect(preview).toContainText('another way to show your skills');

    await page.getByLabel('Intro').fill('See https://example.com for more.');
    await page.getByRole('button', { name: 'Save template' }).click();
    await expect(problem(page)).toHaveText('Leave out links. Truthboard adds the invite link. Text such as “e.g.” or “Node.js” also counts as a link here, so rephrase it.');

    await page.getByLabel('Subject').fill('Your work for {job}');
    await page.getByLabel('Intro').fill('Hello from {company}. Show us your work for {job}.');
    await page.getByRole('button', { name: 'Save template' }).click();
    await expect(saved(page)).toHaveText('Template saved.');
    await page.reload();
    await expect(page.getByLabel('Subject')).toHaveValue('Your work for {job}');

    await page.getByRole('button', { name: 'Restore default' }).click();
    await expect(saved(page)).toHaveText('Default restored.');
    await expect(page.getByLabel('Subject')).toHaveValue('Show the work behind your application for {job}');
    await expect(page.getByRole('button', { name: 'Restore default' })).toHaveCount(0);

    await page.getByRole('button', { name: 'Candidate updates' }).click();
    await expect(page.getByRole('heading', { name: 'Candidate updates' })).toBeVisible();
    await expect(required).toContainText('The update, in its fixed wording');
  });

  test('defaults: 1 to 4 samples and a U.S. time zone, with the reveals line read-only', async ({ page }) => {
    await start(page, 'admin', 'e2e-set-defaults', 'set-defaults.example', '/recruiter/settings/defaults');
    await expect(page).toHaveTitle('Truthboard · Settings · Company defaults');
    await expect(page.getByText(/^Reveals are included\. A safety limit of \d+ a day protects candidates from mass reveals\.$/)).toBeVisible();
    await expect(page.getByLabel('Samples needed for enough evidence')).toHaveValue('2');
    await expect(page.getByLabel('Time zone')).toHaveValue('America/Chicago');
    await page.getByLabel('Samples needed for enough evidence').selectOption('3');
    await page.getByLabel('Time zone').selectOption({ label: 'Mountain' });
    await page.getByRole('button', { name: 'Save defaults' }).click();
    await expect(saved(page)).toHaveText('Defaults saved.');
    await tab(page, 'Audit log').click();
    await expect(page.getByRole('heading', { name: 'Changed company defaults: enough evidence from 2 to 3 samples for new jobs; time zone from Central to Mountain' })).toBeVisible();
  });

  test('a Recruiter gets Access denied from the server for Settings, and its content never arrives', async ({ page }) => {
    seedCompany('member', 'e2e-set-member', 'sam@set-member.example', 'set-member.example');
    await signInAsRecruiter(page, 'e2e-set-member', 'sam@set-member.example');
    const response = await page.goto('/recruiter/settings/approvals');
    const html = await response!.text();
    expect(html).not.toContain('Save approvals');
    expect(html).not.toContain('Job requests are approved by');
    await expect(page).toHaveTitle('Truthboard · Access denied');
    await expect(page.getByText('Company settings needs the Admin role. You’re signed in as a recruiter.')).toBeVisible();
  });

  test('Settings opens on Roles and permissions, and an unknown tab is not found', async ({ page }) => {
    await start(page, 'admin', 'e2e-set-routes', 'set-routes.example');
    await expect(page).toHaveURL(/\/recruiter\/settings\/roles$/);
    await page.goto('/recruiter/settings/nope');
    await expect(page).toHaveTitle('Truthboard · Page not found');
  });
});
