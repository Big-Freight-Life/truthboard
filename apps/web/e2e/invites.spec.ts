import { expect, test, type Browser, type Page } from '@playwright/test';
import { runSeed, seedCandidate, signInAsCandidate } from './support/candidate';
import { seedCompany, signInAsRecruiter } from './support/recruiter';

const JOB = 'Support Automation Engineer';
const COMPANY = 'Larkspur Labs';

const funnel = (page: Page) => page.locator('.rc-invite-funnel');
const dialogOf = (page: Page) => page.getByRole('dialog', { name: 'Invite your applicants' });

/** An Admin of an approved company with one published job opens that job's editor. Own subject and domain per test. */
async function openJob(page: Page, subject: string, domain: string) {
  const email = `sam@${domain}`;
  seedCompany('approved', subject, email, domain);
  await signInAsRecruiter(page, subject, email);
  await page.goto('/recruiter/jobs');
  await page.locator('.rc-job-row').filter({ has: page.getByRole('heading', { name: JOB }) }).getByRole('link').first().click();
  await expect(page.getByLabel('Job title')).toHaveValue(JOB);
  await expect(funnel(page)).toHaveText('0 opened0 startedShared hidden');
}

/** Opens the invite dialog and returns the job's invite link. */
async function inviteLink(page: Page): Promise<string> {
  await page.getByRole('button', { name: 'Invite applicants' }).click();
  const link = dialogOf(page).getByLabel('Invite link');
  await expect(link).toHaveValue(/\/invite\/[0-9a-f]{24}$/);
  return link.inputValue();
}

/** A visitor with no session, in a fresh browser. */
async function visitor(browser: Browser): Promise<Page> {
  return (await browser.newContext()).newPage();
}

test.describe('invites, sources and referrals (I1)', () => {
  test('a recruiter gets one link and a message with its locked lines, adds and removes a source link, and records an email invite without storing it', async ({ page }) => {
    await openJob(page, 'e2e-invite-dialog', 'invite-dialog.example');
    const url = await inviteLink(page);
    const dialog = dialogOf(page);

    // The message comes from the company's invite template, and its required lines are always there.
    const message = dialog.getByLabel('Message for your ATS auto-reply or applicant email');
    await expect(message).toHaveValue(/Taking part is optional\. Your application continues either way\./);
    await expect(message).toHaveValue(new RegExp(url.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')));
    await expect(dialog.getByText('You’ll see totals, not who responded.')).toBeVisible();

    // A tagged link opens the same invite; an unused one can be removed.
    await dialog.getByLabel('Kind').selectOption('event');
    await dialog.getByLabel('Name (optional)').fill('Austin AI meetup');
    await dialog.getByRole('button', { name: '+ Add link' }).click();
    await expect(dialog.getByText('Event: Austin AI meetup', { exact: true })).toBeVisible();
    await expect(dialog.getByLabel('Event: Austin AI meetup link')).toHaveValue(/\/invite\/[0-9a-f]{24}$/);
    await dialog.getByRole('button', { name: 'Remove Event: Austin AI meetup' }).click();
    await expect(dialog.getByText('Event: Austin AI meetup', { exact: true })).toHaveCount(0);

    // A link in a source name is refused.
    await dialog.getByLabel('Name (optional)').fill('see evil.com');
    await dialog.getByRole('button', { name: '+ Add link' }).click();
    await expect(dialog.locator('.rc-error[role=alert]:not(:empty)')).toHaveText('Leave links out of the name.');

    // Emailing checks the addresses, then keeps a count only.
    await dialog.getByText('Or email applicants from Truthboard').click();
    await dialog.getByLabel('Applicant emails').fill('ana@example.com, not-an-address');
    await dialog.getByRole('button', { name: 'Send invites' }).click();
    await expect(dialog.getByText('Entry 2 in your list doesn’t look like an email address.')).toBeVisible();
    // The refusal never repeats the pasted text.
    await expect(dialog.getByRole('alert').filter({ hasText: 'Entry 2 in your list' })).not.toContainText('not-an-address');
    await dialog.getByLabel('Applicant emails').fill('ana@example.com\nben@example.com');
    await dialog.getByRole('button', { name: 'Send invites' }).click();
    await expect(dialog.getByText(/Invite recorded for 2 applicants\. .*nothing was sent\./)).toBeVisible();
    await expect(dialog.getByText(/2 invites so far/)).toBeVisible();
    await expect(dialog).not.toContainText('ana@example.com');
  });

  test('the public invite page says taking part is optional, counts a visit once per browser, and never counts the recruiter’s own preview', async ({ page, browser }) => {
    await openJob(page, 'e2e-invite-public', 'invite-public.example');
    const url = await inviteLink(page);
    await dialogOf(page).getByRole('button', { name: 'Done' }).click();

    const guest = await visitor(browser);
    await guest.goto(url);
    await expect(guest.getByRole('heading', { name: 'Show the work behind your application' })).toBeVisible();
    await expect(guest.getByText(`INVITATION FROM ${COMPANY.toUpperCase()}`)).toBeVisible();
    await expect(guest.getByText(`Taking part is optional. Your application with ${COMPANY} continues either way.`)).toBeVisible();
    await expect(guest.getByText('Need another way to show your skills?', { exact: false })).toBeVisible();
    await expect(guest.getByText('There’s nothing to memorise.', { exact: false })).toBeVisible();
    await expect(funnel(page)).toHaveText('1 opened0 startedShared hidden');

    // The same browser again: no new count.
    await guest.reload();
    await expect(guest.getByRole('heading', { name: 'Show the work behind your application' })).toBeVisible();
    // The recruiter's own preview, signed in as a member of the company: no count either.
    const preview = await page.context().newPage();
    await preview.goto(url);
    await expect(preview.getByRole('heading', { name: 'Show the work behind your application' })).toBeVisible();
    // A second visitor counts.
    const other = await visitor(browser);
    await other.goto(url);
    await expect(funnel(page)).toHaveText('2 opened0 startedShared hidden');

    // An unknown code opens nothing.
    await guest.goto('/invite/000000000000000000000000');
    await expect(guest.getByRole('heading', { name: 'This invite isn’t active' })).toBeVisible();
    await expect(guest.getByText(JOB)).toHaveCount(0);
  });

  test('a candidate starts from the invite, shares approved work with that job and stops; the recruiter sees totals only', async ({ page, browser }) => {
    await openJob(page, 'e2e-invite-share-recruiter', 'invite-share.example');
    const url = await inviteLink(page);
    await dialogOf(page).getByRole('button', { name: 'Done' }).click();

    const subject = 'e2e-invite-share-candidate';
    seedCandidate('default', subject);
    // The shared tally counts only candidates the company may see; no slice writes eligibility decisions yet.
    runSeed('allowCandidateForJob', { subject, domain: 'invite-share.example' });
    const candidate = await (await browser.newContext()).newPage();
    await signInAsCandidate(candidate, subject);
    await candidate.goto(url);
    await candidate.getByRole('link', { name: 'I already have a profile' }).click();
    await expect(candidate).toHaveURL(/\/candidate$/);
    const banner = candidate.locator('.candidate-invite');
    await expect(banner.getByText(`${COMPANY} asked to see your work for ${JOB}`)).toBeVisible();
    await expect(banner).toContainText('Optional: your application continues either way.');
    // One start: the shared total is hidden (it would be one person's choice), shared or not.
    await expect(funnel(page)).toHaveText('1 opened1 startedShared hidden');
    await banner.getByRole('button', { name: 'Share with this job' }).click();
    await expect(banner.getByText(`Shared with ${COMPANY} for ${JOB}`)).toBeVisible();
    await expect(funnel(page)).toHaveText('1 opened1 startedShared hidden');
    await page.getByRole('button', { name: 'Invite applicants' }).click();
    await expect(dialogOf(page).locator('.rc-invite-stats')).toHaveText('1Opened the link1StartedHiddenShared work');
    await dialogOf(page).getByRole('button', { name: 'Done' }).click();

    // Two more people start (signed in, straight from the link): with 3 started the total shows.
    for (const other of ['e2e-invite-share-second', 'e2e-invite-share-third']) {
      seedCandidate('default', other);
      runSeed('allowCandidateForJob', { subject: other, domain: 'invite-share.example' });
      const tab = await (await browser.newContext()).newPage();
      await signInAsCandidate(tab, other);
      await tab.goto(url.replace(/^https?:\/\/[^/]+/, '').replace('/invite/', '/candidate/invite/'));
      await expect(tab).toHaveURL(/\/candidate$/);
    }
    await expect(funnel(page)).toHaveText('1 opened3 started1 shared');
    // Starting again changes nothing.
    await candidate.goto(url.replace(/^https?:\/\/[^/]+/, '').replace('/invite/', '/candidate/invite/'));
    await expect(candidate).toHaveURL(/\/candidate$/);
    await expect(funnel(page)).toHaveText('1 opened3 started1 shared');

    // The recruiter's dialog lists totals, never who.
    await page.getByRole('button', { name: 'Invite applicants' }).click();
    await expect(dialogOf(page)).not.toContainText(subject);
    await dialogOf(page).getByRole('button', { name: 'Done' }).click();

    await candidate.locator('.candidate-invite').getByRole('button', { name: 'Stop sharing' }).click();
    await expect(candidate.locator('.candidate-invite').getByRole('button', { name: 'Share with this job' })).toBeVisible();
    await expect(funnel(page)).toHaveText('1 opened3 started0 shared');
  });

  test('a referrer gets one personal link, sees no counts below three, and is named only after opting in and being asked', async ({ page, browser }) => {
    await openJob(page, 'e2e-invite-referral', 'invite-referral.example');
    await page.getByRole('button', { name: 'Invite applicants' }).click();
    const dialog = dialogOf(page);
    await dialog.getByRole('button', { name: 'Get my referral link' }).click();
    const ref = dialog.getByLabel('Your referral link');
    await expect(ref).toHaveValue(/\/invite\/[0-9a-f]{24}$/);
    const url = await ref.inputValue();
    await expect(dialog.getByText('Counts appear once 3 or more people open your link', { exact: false })).toBeVisible();

    // Not opted in: the candidate can't see who.
    const guest = await visitor(browser);
    await guest.goto(url);
    await expect(guest.getByText(`Someone at ${COMPANY} referred you for this job.`)).toBeVisible();
    await expect(guest.getByRole('button', { name: 'Show who referred me' })).toHaveCount(0);

    // Opting in asks for the name to show; a link in it is refused.
    await dialog.getByLabel('Let people I refer see my name if they ask').check();
    await dialog.getByLabel('Name to show').fill('Sam at evil.com');
    await dialog.getByRole('button', { name: 'Save name' }).click();
    await expect(dialog.getByText('Leave links out of the name.')).toBeVisible();
    await dialog.getByLabel('Name to show').fill('Sam Rivera');
    await dialog.getByRole('button', { name: 'Save name' }).click();
    await expect(dialog.getByText('Shown as “Sam Rivera”.')).toBeVisible();

    // The name shows only once the candidate asks.
    await guest.reload();
    await expect(guest.getByText(`Someone at ${COMPANY} referred you for this job.`)).toBeVisible();
    await expect(guest.getByText('Sam Rivera')).toHaveCount(0);
    await guest.getByRole('button', { name: 'Show who referred me' }).click();
    await expect(guest.getByText(`Sam Rivera at ${COMPANY} referred you for this job.`)).toBeVisible();
    await expect(guest.getByText('They see totals for their link, never whether you shared.')).toBeVisible();

    // Turning it off hides the name again.
    await dialog.getByLabel('Let people I refer see my name if they ask').uncheck();
    await expect(dialog.getByText('Shown as “Sam Rivera”.')).toHaveCount(0);
    await guest.reload();
    await expect(guest.getByText(`Someone at ${COMPANY} referred you for this job.`)).toBeVisible();
    await expect(guest.getByRole('button', { name: 'Show who referred me' })).toHaveCount(0);
  });
});
