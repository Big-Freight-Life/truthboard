import { expect, test } from '@playwright/test';

/**
 * B1: the public For employers page (prototype employers.js). Truthboard is open-source software only: no pricing,
 * plans, billing or pilot anywhere (spec 2b). Ported from prototype/test.mjs.
 */
const SOLD = /pricing|\bprices?\b|\bpilots?\b|billing|\bbill(s|ed)?\b|per published job|\$\d|paid plan|\bplans?\b|purchase|checkout|free trial|subscription fee|order form|\bpaid\b|reveal packs?|buy(ing)? reveals|top up/i;

test('For employers: title, the three steps, Set up your company, open source, no prices', async ({ page }) => {
  await page.goto('/employers');
  await expect(page).toHaveTitle('Truthboard · For employers');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Every resume says AI now. Read the work instead.');
  const steps = page.getByRole('list', { name: 'How it works' }).getByRole('heading', { level: 3 });
  await expect(steps).toHaveText(['Invite your applicants with one link', 'Read their work against your job', 'Reveal only who you want to talk to']);
  await expect(page.locator('.sales-hero .row').first()).toContainText('Set up your company');
  await expect(page.getByText('Truthboard is free, open-source software under the Apache License 2.0. Available in the United States.')).toBeVisible();
  await expect(page.getByText('Who runs Truthboard?')).toBeVisible();
  await expect(page.getByText(/If you run your own copy, you operate it/)).toBeVisible();
  // A multi-company instance: the generic answer and no run-for line (single-company: instance-single.spec.ts).
  await expect(page.locator('dl.faq dd').first()).toHaveText(/^Whoever runs a copy\. /);
  await expect(page.getByText(/This Truthboard is run for/)).toHaveCount(0);
  const text = await page.locator('main').innerText();
  expect(text.match(SOLD)?.[0] ?? null).toBeNull();
});

test('For employers makes no compliance guarantee, marks the example as not a result, and uses no ranking wording', async ({ page }) => {
  await page.goto('/employers');
  const text = await page.locator('main').innerText();
  expect(text).not.toMatch(/complian|guarantee|certified|legally (safe|approved)|bias[- ]free|unbiased|eliminates bias|EEOC[- ]approved/i);
  expect(text).toMatch(/isn’t legal advice/);
  expect(text).toMatch(/An illustrative example[\s\S]*Not a measured result/);
  expect(text).not.toMatch(/\bfit\b|qualified|best candidates|top candidates|recommended|shortlist|per hire|days to first interview/i);
  const rank = text.match(/[^.\n]*\brank[^.\n]*/gi) ?? [];
  expect(rank.length).toBeGreaterThan(0);
  for (const line of rank) expect(line).toMatch(/\bno (ranking|rank)\b|\bnot ranked\b/i);
  expect(text).toMatch(/in Results: time to first reveal, profiles read, reveals and decisions recorded/);
  expect(text).toMatch(/Only by a high daily safety limit that stops scraping and mass reveals\./);
});

test('For employers is in the public header, marked current, and linked from the landing page', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('navigation', { name: 'Site' }).getByRole('link', { name: 'For employers' })).toHaveAttribute('href', '/employers');
  await page.goto('/employers');
  await expect(page.getByRole('navigation', { name: 'Site' }).getByRole('link', { name: 'For employers' })).toHaveAttribute('aria-current', 'page');
});

test('no pricing, pilot or billing route, link or text on the public pages', async ({ page }) => {
  for (const path of ['/pricing', '/pilot', '/billing', '/operator/pilots']) {
    const response = await page.goto(path);
    expect(response?.status(), path).toBe(404);
  }
  for (const path of ['/', '/employers', '/how-it-works', '/support', '/privacy', '/terms', '/status']) {
    await page.goto(path);
    const html = await page.content();
    expect(html.match(/href="\/(pricing|pilot|billing)"/)?.[0] ?? null, path).toBeNull();
    const text = await page.locator('body').innerText();
    expect(text.match(/pricing|\bpilots?\b|billing|per published job|free trial|subscription fee|purchase/i)?.[0] ?? null, path).toBeNull();
  }
});
