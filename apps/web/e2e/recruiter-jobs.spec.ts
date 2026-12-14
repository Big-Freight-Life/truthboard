import { expect, test, type Page } from '@playwright/test';
import { seedCompany, signInAsRecruiter, type CompanyScenario } from './support/recruiter';

// The page's own error line (Next's route announcer is also an alert).
const problem = (page: Page) => page.locator('.rc-error[role=alert]:not(:empty)');
const row = (page: Page, title: string) => page.locator('.rc-job-row').filter({ has: page.getByRole('heading', { name: title }) });
const finding = (page: Page, title: string) => page.locator('#job-findings .rc-finding').filter({ hasText: title });

const DESCRIPTION = 'You will own the support automation that routes, drafts and resolves customer tickets. You will measure how often '
  + 'the automation gets it right, review the failures every week, and work with the support team to decide what to change next. '
  + 'You will write down what you learned so the next person can build on it.';

/** Every test has its own recruiter and its own domain, so tests can run in parallel. */
async function start(page: Page, scenario: CompanyScenario, subject: string, domain: string) {
  const email = `sam@${domain}`;
  seedCompany(scenario, subject, email, domain);
  await signInAsRecruiter(page, subject, email);
  await page.goto('/recruiter/jobs');
  await expect(page.getByRole('heading', { name: 'Jobs', exact: true })).toBeVisible();
}

async function newJob(page: Page, title: string) {
  await page.getByRole('button', { name: '+ New job' }).click();
  const dialog = page.getByRole('dialog', { name: 'New job' });
  await dialog.getByLabel('Job title').fill(title);
  await dialog.getByLabel('State or territory').selectOption('CO');
  await dialog.getByLabel('City').fill('Denver');
  await dialog.getByRole('button', { name: 'Create draft' }).click();
  await expect(page).toHaveURL(/\/recruiter\/jobs\/[^/]+$/);
  await expect(page.getByLabel('Job title')).toHaveValue(title);
}

/** Waits for the last edit to be saved: the server's findings have caught up when the publish line changes. */
const publishLine = (page: Page) => page.locator('#publish-status');

test.describe('recruiter jobs (J2: jobs, requirements, clarity check, weights)', () => {
  test('the jobs list shows each job with its status, and the recruiter home opens on it', async ({ page }) => {
    await start(page, 'admin', 'e2e-jobs-list', 'jobs-list.example');
    await expect(page).toHaveTitle('Truthboard · Jobs');
    await expect(row(page, 'Support Automation Engineer').getByText('Published')).toBeVisible();
    await expect(row(page, 'Support Automation Engineer').getByRole('button', { name: 'Close' })).toBeVisible();
    await expect(row(page, 'Warehouse Operations Analyst').getByText('Draft')).toBeVisible();
    await expect(row(page, 'Warehouse Operations Analyst').getByRole('link', { name: 'Edit' })).toBeVisible();
    await expect(page.getByText('Texas', { exact: false }).first()).toBeVisible();
    await page.goto('/recruiter');
    await expect(page).toHaveURL(/\/recruiter\/jobs$/);
    await page.getByRole('link', { name: 'Admin' }).click();
    await expect(page).toHaveURL(/\/recruiter\/company$/);
  });

  test('a new job opens in the editor with the four locked core requirements, and the clarity check blocks publishing until fixed', async ({ page }) => {
    await start(page, 'approved', 'e2e-jobs-new', 'jobs-new.example');
    await newJob(page, 'Support Automation Lead');

    // The four core requirements, locked, and none of the employer's own yet.
    await expect(page.locator('.rc-req.is-core')).toHaveCount(4);
    await expect(page.getByText('4 core · 0 of 4 your own')).toBeVisible();
    await expect(page.locator('.rc-req.is-core').getByRole('textbox')).toHaveCount(0);
    await expect(page.locator('.rc-req.is-core').getByRole('button')).toHaveCount(0);
    await expect(page.getByText('Total 100%')).toBeVisible();

    // An empty brief: must-fix items, so Publish is disabled.
    await expect(finding(page, 'Describe the work in more detail').getByText('Required')).toBeVisible();
    await expect(finding(page, 'Add a concrete pay range').getByText('Required')).toBeVisible();
    // The pay range is needed to publish, so the form doesn't call it optional.
    await expect(page.getByRole('group', { name: 'Pay range (needed to publish)' })).toBeVisible();
    await expect(publishLine(page)).toHaveText('Resolve the required items before publishing.');
    await expect(page.getByRole('button', { name: 'Publish job' })).toBeDisabled();

    // Age wording is a must-fix with a one-click fix; a label like "ninja" is only a suggestion.
    await page.getByLabel('Description').fill(`${DESCRIPTION} We want someone young and a support ninja.`);
    const ageFinding = finding(page, 'Describe the work, not the person').filter({ hasText: 'Required' });
    await expect(ageFinding).toHaveCount(1);
    // "ninja" is also personality wording, which is only a suggestion in a description.
    await expect(finding(page, 'Describe the work, not the person').filter({ hasText: 'Suggestion' })).toHaveCount(1);
    await expect(finding(page, 'Make the role concrete').getByText('Suggestion')).toBeVisible();
    await page.getByRole('button', { name: 'Apply: Describe the work, not the person' }).click();
    await expect(page.getByLabel('Description')).toHaveValue(/someone collaborative and a support ninja/);
    await expect(ageFinding).toHaveCount(0);

    // Pay: a partial range is still a must-fix; a full range clears it.
    await page.getByLabel('Minimum pay in dollars').fill('120000');
    await expect(finding(page, 'Check the pay range')).toBeVisible();
    await page.getByLabel('Maximum pay in dollars').fill('150000');
    await expect(finding(page, 'Check the pay range')).toHaveCount(0);
    await expect(finding(page, 'Add a concrete pay range')).toHaveCount(0);

    // Suggestions stay open and don't block.
    await expect(publishLine(page)).toHaveText('Ready to publish.');
    await page.getByRole('button', { name: 'Publish job' }).click();
    await expect(page.getByText('This job is published and visible to candidates.')).toBeVisible();
    await expect(page.getByText('Published. Changes go live when you update the posting.')).toBeVisible();
  });

  test('own requirements: suggestions are added only when chosen, emphasis out of range blocks publishing, and Spread evenly fixes it', async ({ page }) => {
    await start(page, 'approved', 'e2e-jobs-reqs', 'jobs-reqs.example');
    await newJob(page, 'Customer Support Engineer');
    await page.getByLabel('Description').fill(`${DESCRIPTION} Our support queue has thousands of tickets a week.`);
    await page.getByLabel('Minimum pay in dollars').fill('90000');
    await page.getByLabel('Maximum pay in dollars').fill('110000');
    await expect(publishLine(page)).toHaveText('Ready to publish.');

    // A suggestion from the description; nothing is added until the recruiter chooses.
    const sugs = page.locator('.rc-req-sugs');
    await expect(sugs.getByRole('heading')).toBeVisible();
    const first = sugs.locator('.rc-req-sug').first();
    const name = (await first.locator('strong').textContent())!;
    await expect(page.locator('.rc-req:not(.is-core)')).toHaveCount(0);
    await first.getByRole('button', { name: `Add ${name}`, exact: true }).click();
    const own = page.locator('.rc-req:not(.is-core)');
    await expect(own).toHaveCount(1);
    await expect(page.getByLabel('Name', { exact: true })).toHaveValue(name);
    await expect(own.getByText('Your requirement · not yet audited')).toBeVisible();
    await expect(own.getByText(/Not assessed yet/)).toBeVisible();
    await expect(page.getByText('4 core · 1 of 4 your own')).toBeVisible();
    await expect(page.getByText('Total 100%')).toBeVisible();

    // Dismissing a suggestion removes it from the list only.
    const next = sugs.locator('.rc-req-sug').first();
    const dismissed = (await next.locator('strong').textContent())!;
    await next.getByRole('button', { name: `Dismiss ${dismissed}` }).click();
    await expect(sugs.getByText(dismissed, { exact: true })).toHaveCount(0);

    // Emphasis out of its range: an error on the total line and a must-fix, and one click scales it to fit.
    await expect(page.getByRole('button', { name: 'Scale to fit' })).toHaveCount(0);
    await own.getByRole('spinbutton').fill('40');
    await expect(page.locator('#weight-status')).toHaveText(/must be 100% within each range/);
    await expect(publishLine(page)).toHaveText('Adjust the requirement emphasis before publishing.');
    await expect(page.getByRole('button', { name: 'Publish job' })).toBeDisabled();
    await page.getByRole('button', { name: 'Scale to fit' }).click();
    await expect(page.locator('#weight-status')).toHaveText('Total 100%');
    await expect(own.getByRole('spinbutton')).toHaveValue('20');
    await expect(publishLine(page)).toHaveText('Ready to publish.');
    await expect(page.getByRole('button', { name: 'Scale to fit' })).toHaveCount(0);

    // Spread evenly stays available as its own choice.
    await page.getByRole('button', { name: 'Spread evenly' }).click();
    await expect(own.getByRole('spinbutton')).toHaveValue('20');
    await expect(page.locator('#weight-status')).toHaveText('Total 100%');

    // Person wording in an own requirement is flagged on the row and blocks publishing.
    await page.getByLabel('Name', { exact: true }).fill('Native English speaker');
    await expect(own.locator('.rc-req-warn')).toBeVisible();
    await expect(publishLine(page)).toHaveText('Resolve the required items before publishing.');

    // Removing it spreads the emphasis again over the core four.
    await page.getByRole('button', { name: 'Remove Native English speaker' }).click();
    await expect(own).toHaveCount(0);
    await expect(page.getByText('4 core · 0 of 4 your own')).toBeVisible();
    await expect(publishLine(page)).toHaveText('Ready to publish.');
  });

  test('a published job keeps its live version until Update job, then closes with a reason and reopens as a draft', async ({ page }) => {
    await start(page, 'approved', 'e2e-jobs-life', 'jobs-life.example');
    await newJob(page, 'Automation Analyst');
    await page.getByLabel('Description').fill(DESCRIPTION);
    await page.getByLabel('Minimum pay in dollars').fill('80000');
    await page.getByLabel('Maximum pay in dollars').fill('95000');
    await expect(publishLine(page)).toHaveText('Ready to publish.');
    await page.getByRole('button', { name: 'Publish job' }).click();
    await expect(page.getByText('This job is published and visible to candidates.')).toBeVisible();

    // An edit after publishing stays in the draft until Update job.
    await page.getByLabel('Job title').fill('Senior Automation Analyst');
    await expect(page.getByText('You have edits that aren’t published yet.')).toBeVisible();
    await expect(page.getByText('Candidates and reviewers keep seeing the published requirements until you update the job.')).toBeVisible();
    await page.getByRole('button', { name: 'Update job' }).click();
    await expect(page.getByText('This job is published and visible to candidates.')).toBeVisible();

    // Close: a reason is required, and none is chosen for you.
    await page.getByRole('button', { name: 'Close job' }).click();
    const dialog = page.getByRole('dialog', { name: 'Close “Senior Automation Analyst”?' });
    await expect(dialog.getByRole('radio', { checked: true })).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Close job' }).click();
    await expect(dialog.getByText('Choose why you’re closing the job.')).toBeVisible();
    await dialog.getByRole('radio', { name: /The role was filled/ }).check();
    await dialog.getByRole('button', { name: 'Close job' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByText('Closed. Candidates aren’t shown and reveal access ended.')).toBeVisible();
    await expect(page.getByLabel('Job title')).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Publish job' })).toHaveCount(0);

    await page.getByRole('button', { name: 'Reopen as draft' }).click();
    await expect(page.getByText('Write a clear brief. Checks update as you type.')).toBeVisible();
    await expect(page.getByLabel('Job title')).toBeEnabled();

    await page.getByRole('link', { name: 'All jobs' }).click();
    await expect(row(page, 'Senior Automation Analyst').getByText('Draft')).toBeVisible();
  });

  test('closing from the jobs list, and a company that is not approved can draft but not publish', async ({ page }) => {
    await start(page, 'admin', 'e2e-jobs-close', 'jobs-close.example');
    await row(page, 'Support Automation Engineer').getByRole('button', { name: 'Close' }).click();
    const dialog = page.getByRole('dialog', { name: 'Close “Support Automation Engineer”?' });
    await dialog.getByRole('radio', { name: /Closing for another reason/ }).check();
    await dialog.getByRole('button', { name: 'Close job' }).click();
    await expect(row(page, 'Support Automation Engineer').getByText('Closed', { exact: true })).toBeVisible();
    await row(page, 'Support Automation Engineer').getByRole('button', { name: 'Reopen' }).click();
    await expect(row(page, 'Support Automation Engineer').getByText('Draft')).toBeVisible();
    await expect(problem(page)).toHaveCount(0);

    // This company is verified but not approved yet: the editor says why it can't publish.
    await row(page, 'Warehouse Operations Analyst').getByRole('link', { name: 'Edit' }).click();
    await page.getByLabel('Description').fill(DESCRIPTION);
    await page.getByLabel('Minimum pay in dollars').fill('70000');
    await page.getByLabel('Maximum pay in dollars').fill('85000');
    await expect(publishLine(page)).toHaveText('Verify your company domain and get approved before publishing.');
    await expect(page.getByRole('button', { name: 'Publish job' })).toBeDisabled();
  });
});
