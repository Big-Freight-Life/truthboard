import { expect, test, type Page } from '@playwright/test';
import { clearRatings, pauseRatings, seedOperator, signInAsOperator } from './support/operator';
import { seedCompany, signInAsRecruiter } from './support/recruiter';

/**
 * CP1: the AI ratings switch, end to end. The states list and the audit pause apply to every job, so this spec runs
 * alone, after every other one (its own Playwright project), and starts and ends with no state on and no pause.
 * The operator turns Texas on through the page (a note is required), the recruiter's Texas job shows AI ratings, a
 * pause (as JM1's publish will make) turns them off everywhere and blocks turning a state on, and only recording a new
 * bias audit lifts it.
 */
const today = () => new Date().toISOString().slice(0, 10);

async function jobRatings(page: Page) {
  await page.goto('/recruiter/jobs');
  await page.locator('.rc-job-row').filter({ has: page.getByRole('heading', { name: 'Support Automation Engineer' }) }).getByRole('link', { name: 'Edit' }).click();
  await expect(page).toHaveURL(/\/recruiter\/jobs\/[^/]+$/);
  return page.locator('.rc-job-ratings');
}

test('an operator turns AI ratings on by state with a note, a pause turns them off everywhere, and only a new audit lifts it', async ({ page, browser }) => {
  clearRatings();
  seedOperator('e2e-ratings-op');
  seedCompany('admin', 'e2e-ratings-rec', 'sam@ratings.example', 'ratings.example');
  const recruiter = await browser.newPage();
  try {
    await signInAsRecruiter(recruiter, 'e2e-ratings-rec', 'sam@ratings.example');
    await expect(await jobRatings(recruiter)).toHaveText('AI ratings: off');

    await signInAsOperator(page, 'e2e-ratings-op');
    await page.goto('/operator/ai-ratings');
    await expect(page).toHaveTitle('Truthboard · Operator · AI ratings by state');
    await expect(page.locator('#ais-summary')).toHaveText('AI ratings are off in every state. People read the evidence with no rating.');

    const form = page.locator('#ais-form');
    await form.getByLabel('State').selectOption('TX');
    await form.getByRole('button', { name: 'Turn on' }).click();
    await expect(form.getByRole('alert')).toHaveText('Add a note: who signed off and why.');
    await form.getByLabel('Note').fill('Counsel memo TX-1, signed off by the legal team');
    await form.getByRole('button', { name: 'Turn on' }).click();
    await expect(page.locator('#ais-summary')).toHaveText('On in Texas. Everywhere else, people read the evidence with no rating.');
    await expect(page.locator('tr[data-state=TX]').first()).toContainText('On');
    await expect(await jobRatings(recruiter)).toHaveText('AI ratings: on');

    // A change to how ratings work pauses them everywhere, whatever the list says.
    pauseRatings();
    await page.reload();
    await expect(page.locator('#ais-summary')).toHaveText(/^AI ratings are paused everywhere/);
    await expect(page.locator('tr[data-state=TX]').first()).toContainText('On, paused');
    await expect(page.locator('#ais-paused')).toBeVisible();
    await expect(form.getByRole('button', { name: 'Turn on' })).toBeDisabled();
    await expect(await jobRatings(recruiter)).toHaveText('AI ratings: off');

    const audit = page.locator('#ais-audit');
    await audit.getByRole('button', { name: 'Record audit' }).click();
    await expect(audit.getByRole('alert')).toHaveText('Name who carried out the audit.');
    await audit.getByLabel('Who carried out the audit').fill('Independent Audit Partners');
    await audit.getByLabel('Audit date').fill(today());
    await audit.getByRole('button', { name: 'Record audit' }).click();
    await expect(page.locator('#ais-summary')).toHaveText('On in Texas. Everywhere else, people read the evidence with no rating.');
    await expect(audit).toContainText('Not paused. The latest bias audit recorded is dated');
    await expect(await jobRatings(recruiter)).toHaveText('AI ratings: on');

    await page.getByRole('button', { name: 'Turn off AI ratings in Texas' }).click();
    await expect(page.locator('#ais-summary')).toHaveText('AI ratings are off in every state. People read the evidence with no rating.');
    await expect(await jobRatings(recruiter)).toHaveText('AI ratings: off');
  } finally {
    await recruiter.close();
    clearRatings();
  }
});
