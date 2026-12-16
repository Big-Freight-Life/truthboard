import { expect, test, type Browser, type Page } from '@playwright/test';
import { seedCompany, seedTeammate, signInAsRecruiter } from './support/recruiter';

// Q1: job requests (prototype requisitions.js). A hiring manager writes; an Admin decides; approving creates one
// unpublished draft job. Each test seeds its own company, so they run in parallel.
const notice = (page: Page) => page.locator('.rc-saved[role=status]');

async function team(browser: Browser, slug: string) {
  const domain = `${slug}.example`;
  seedCompany('approved', `e2e-${slug}-admin`, `sam@${domain}`, domain);
  seedTeammate(`e2e-${slug}-manager`, `casey@${domain}`, domain, 'hiring_manager');
  const open = async (subject: string, email: string) => {
    const page = await (await browser.newContext()).newPage();
    await signInAsRecruiter(page, subject, email);
    return page;
  };
  return {
    domain,
    manager: await open(`e2e-${slug}-manager`, `casey@${domain}`),
    admin: await open(`e2e-${slug}-admin`, `sam@${domain}`),
    open,
  };
}

/** The manager starts a request and fills in everything it needs. */
async function draftReady(page: Page, title = 'Freight Exceptions Analyst') {
  await page.goto('/manager/requests');
  await page.getByRole('button', { name: '+ Request a role' }).click();
  const dialog = page.getByRole('dialog', { name: 'Request a role' });
  await dialog.getByLabel('Role title').fill(title);
  await dialog.getByRole('button', { name: 'Start a draft' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('heading', { level: 2, name: title })).toBeVisible();
  await expect(page.locator('.rq-check')).toContainText('Say why the role is needed.');
  await page.getByLabel('Why it’s needed').fill('Overnight exception volume doubled; we need tools that decide what a person checks.');
  await page.getByLabel('Headcount').fill('2');
  await page.getByLabel('Target start').fill('2027-03-01');
  await page.getByLabel('City (optional)').fill('Austin');
  await page.getByLabel('Minimum pay in dollars').fill('90000');
  await page.getByLabel('Maximum pay in dollars').fill('115000');
  await expect(page.locator('.rq-ready')).toHaveText('Ready to send for approval.');
}

test.describe('job requests (Q1)', () => {
  test('a hiring manager writes and sends a request; an Admin asks for changes, then approves it into one draft job', async ({ browser }) => {
    const { manager, admin } = await team(browser, 'rq-flow');

    // The manager workspace opens at Requests, with only that link.
    await manager.goto('/manager');
    await expect(manager).toHaveURL(/\/manager\/requests$/);
    await expect(manager).toHaveTitle('Truthboard · Requests');
    await expect(manager.getByRole('navigation', { name: 'Hiring manager' }).getByRole('link')).toHaveText(['Requests']);

    // A title about the person is refused.
    await manager.getByRole('button', { name: '+ Request a role' }).click();
    const dialog = manager.getByRole('dialog', { name: 'Request a role' });
    await dialog.getByLabel('Role title').fill('Rock star analyst');
    await dialog.getByRole('button', { name: 'Start a draft' }).click();
    await expect(dialog.locator('.rc-error')).toHaveText('“Rock star” is about personality, not the work. Name the role instead.');
    await dialog.getByRole('button', { name: 'Cancel' }).click();

    await draftReady(manager);
    // A suggested requirement about the person blocks sending until it describes the work.
    await manager.getByRole('button', { name: '+ Suggest a requirement' }).click();
    await manager.getByLabel('Name', { exact: true }).fill('Culture fit');
    await manager.getByLabel('What evidence shows this').fill('Someone who fits in with the team.');
    await expect(manager.locator('.rc-req-warn')).toContainText('is about whether someone fits in, not the work.');
    await manager.getByLabel('Name', { exact: true }).fill('Exception flagging');
    await manager.getByLabel('What evidence shows this').fill('Rules or tools that decide what gets flagged for a person.');
    await expect(manager.locator('.rq-ready')).toBeVisible();
    await manager.getByRole('button', { name: 'Send for approval' }).click();
    await expect(notice(manager)).toHaveText('Sent for approval. You’ll see the decision here.');
    await expect(manager.locator('.rc-profile-head .rc-badge')).toHaveText('Waiting for approval');

    // The Admin finds it from Jobs and asks for changes.
    await admin.goto('/recruiter/jobs');
    await admin.getByRole('link', { name: 'Requests', exact: true }).click();
    await expect(admin).toHaveURL(/\/recruiter\/requests$/);
    await expect(admin).toHaveTitle('Truthboard · Requests');
    await expect(admin.getByRole('group', { name: 'Request status' }).getByRole('button', { name: /Waiting/ })).toHaveText('Waiting1');
    await expect(admin.getByRole('heading', { level: 2, name: 'Freight Exceptions Analyst' })).toBeVisible();
    await expect(admin.getByText('Requested by casey@rq-flow.example')).toBeVisible();
    await admin.getByRole('button', { name: 'Ask for changes' }).click();
    const changes = admin.getByRole('dialog', { name: /Ask for changes/ });
    await changes.getByLabel('What should change').fill('We want someone younger.');
    await changes.getByRole('button', { name: 'Ask for changes' }).click();
    await expect(changes.locator('.rc-error')).toHaveText('“younger” is about age, not the work.');
    await changes.getByLabel('What should change').fill('Confirm the pay range with finance.');
    await changes.getByRole('button', { name: 'Ask for changes' }).click();
    await expect(notice(admin)).toHaveText('Sent back for changes.');

    // The manager sees the note, edits and resubmits.
    await manager.reload();
    await expect(manager.locator('.rc-callout.warn')).toContainText('sam@rq-flow.example: Confirm the pay range with finance.');
    await manager.getByLabel('Maximum pay in dollars').fill('120000');
    await manager.getByRole('button', { name: 'Resubmit for approval' }).click();
    await expect(notice(manager)).toHaveText('Sent for approval. You’ll see the decision here.');

    // The Admin approves: one unpublished draft job, pre-filled.
    await admin.reload();
    await admin.getByRole('button', { name: '✓ Approve' }).click();
    const approve = admin.getByRole('dialog', { name: /Approve/ });
    await expect(approve).toContainText('Nothing is published.');
    await approve.getByRole('button', { name: 'Approve and create draft job' }).click();
    await expect(notice(admin)).toContainText('Approved. A draft job is ready to edit.');
    await admin.getByRole('group', { name: 'Request status' }).getByRole('button', { name: /All/ }).click();
    await expect(admin.locator('.rq-job')).toContainText('Draft job made from this request');
    const history = admin.locator('.rq-hist');
    await expect(history.locator('li p:nth-child(2)')).toHaveText(['Approved · draft job created', 'Resubmitted with changes', 'Asked for changes', 'Submitted for approval', 'Started a draft']);
    await admin.locator('.rq-job').getByRole('link', { name: 'Open job' }).click();
    await expect(admin).toHaveURL(/\/recruiter\/jobs\/[^/]+$/);
    await expect(admin.getByLabel('Job title')).toHaveValue('Freight Exceptions Analyst');
    await admin.goto('/recruiter/jobs');
    await expect(admin.locator('.rc-job-row', { hasText: 'Freight Exceptions Analyst' }).locator('.rc-badge')).toHaveText('Draft');

    // The manager sees the decision and the job's status only.
    await manager.reload();
    await expect(manager.locator('.rc-profile-head .rc-badge')).toHaveText('Approved');
    await expect(manager.locator('.rq-job')).toContainText('Draft job made from this request');
    await expect(manager.locator('.rq-job').getByRole('link')).toHaveCount(0);
  });

  test('declining creates nothing; the manager starts again from it as a new draft', async ({ browser }) => {
    const { manager, admin } = await team(browser, 'rq-decline');
    await draftReady(manager, 'Dock Planner');
    await manager.getByRole('button', { name: 'Send for approval' }).click();
    await expect(notice(manager)).toHaveText('Sent for approval. You’ll see the decision here.');

    await admin.goto('/recruiter/jobs');
    const jobRows = await admin.locator('.rc-job-row').count();
    await admin.goto('/recruiter/requests');
    await admin.getByRole('button', { name: 'Decline', exact: true }).click();
    const decline = admin.getByRole('dialog', { name: /Decline/ });
    await expect(decline).toContainText('Declining creates nothing.');
    await decline.getByRole('button', { name: 'Decline request' }).click();
    await expect(decline.locator('.rc-error')).toHaveText('Add a reason for declining.');
    await decline.getByLabel('Reason').fill('The budget for this role moved to next year.');
    await decline.getByRole('button', { name: 'Decline request' }).click();
    await expect(notice(admin)).toHaveText('Declined. Nothing was created.');
    await admin.goto('/recruiter/jobs');
    await expect(admin.locator('.rc-job-row')).toHaveCount(jobRows);

    await manager.reload();
    await expect(manager.locator('.rc-profile-head .rc-badge')).toHaveText('Declined');
    await expect(manager.getByRole('button', { name: 'Withdraw request' })).toHaveCount(0);
    await manager.getByRole('button', { name: 'Start again from this' }).click();
    await expect(notice(manager)).toHaveText('New draft started from the earlier request.');
    await expect(manager.locator('.rc-profile-head .rc-badge')).toHaveText('Draft');
    await expect(manager.locator('.rq-hist')).toContainText('Started again from “Dock Planner”');
    await expect(manager.getByRole('list', { name: 'Your requests' }).getByRole('listitem')).toHaveCount(2);
  });

  test('a Recruiter gets Access denied for the queue from the server and sees no Requests link; a hiring manager too', async ({ browser }) => {
    const { manager, open, domain } = await team(browser, 'rq-denied');
    seedTeammate('e2e-rq-denied-recruiter', `riley@${domain}`, domain, 'recruiter');
    const recruiter = await open('e2e-rq-denied-recruiter', `riley@${domain}`);
    await recruiter.goto('/recruiter/jobs');
    await expect(recruiter.getByRole('heading', { level: 1, name: 'Jobs' })).toBeVisible();
    await expect(recruiter.getByRole('link', { name: 'Requests', exact: true })).toHaveCount(0);
    await recruiter.goto('/recruiter/requests');
    await expect(recruiter).toHaveTitle('Truthboard · Access denied');
    await expect(recruiter.getByText('Job requests needs the Admin role. You’re signed in as a recruiter.')).toBeVisible();
    await expect(recruiter.locator('.rc-review')).toHaveCount(0);
    await recruiter.goto('/manager/requests');
    await expect(recruiter).toHaveTitle('Truthboard · Access denied');

    await manager.goto('/recruiter/requests');
    await expect(manager).toHaveTitle('Truthboard · Access denied');
    await expect(manager.getByText('Job requests needs the Admin role. You’re signed in as a hiring manager.')).toBeVisible();
    // Back to their own workspace: the manager workspace starts at Requests.
    await expect(manager.getByRole('link', { name: 'Back to your workspace' })).toHaveAttribute('href', '/manager/requests');
  });
});
