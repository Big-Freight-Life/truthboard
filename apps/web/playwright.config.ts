import { defineConfig, devices } from '@playwright/test';

const port = Number(process.env.WTL_PORT ?? 3217);
const baseURL = process.env.WTL_BASE_URL ?? `http://localhost:${port}`;

export default defineConfig({
  testDir: './e2e',
  testMatch: ['**/health.spec.ts', '**/security-policy.spec.ts', '**/public.spec.ts', '**/operator.spec.ts', '**/candidate.spec.ts', '**/candidate-account.spec.ts', '**/recruiter-company.spec.ts', '**/instance.spec.ts', '**/workspace.spec.ts', '**/recruiter-jobs.spec.ts', '**/employers.spec.ts', '**/recruiter-settings.spec.ts', '**/invites.spec.ts', '**/recruiter-account.spec.ts', '**/job-requests.spec.ts'],
  // The dev server compiles a route on its first request and then reloads every open page; warm all routes first.
  globalSetup: './e2e/support/warm-routes.ts',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL,
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    // (IN1) Switching the instance to single company changes it for every spec, so this runs alone, after all the others.
    { name: 'single-instance', testMatch: '**/instance-single.spec.ts', dependencies: ['chromium'], fullyParallel: false, use: { ...devices['Desktop Chrome'] } },
    // (WS1) Maintenance covers every candidate and employer page, so it runs alone too, after the single-company spec.
    { name: 'maintenance', testMatch: '**/maintenance.spec.ts', dependencies: ['single-instance'], fullyParallel: false, use: { ...devices['Desktop Chrome'] } },
    // (RC1) A published policy asks every signed-in person to accept it first, so this runs alone too.
    { name: 'policies', testMatch: '**/policies.spec.ts', dependencies: ['maintenance'], fullyParallel: false, use: { ...devices['Desktop Chrome'] } },
    // (CP1) The AI ratings states list and pause apply to every job, so this runs alone too, after the policies spec.
    { name: 'ai-ratings', testMatch: '**/ai-ratings.spec.ts', dependencies: ['policies'], fullyParallel: false, use: { ...devices['Desktop Chrome'] } },
    // (JM1) A Judgment model change pauses AI ratings everywhere, so this runs alone too, after the AI ratings spec.
    { name: 'judgment', testMatch: '**/judgment.spec.ts', dependencies: ['ai-ratings'], fullyParallel: false, use: { ...devices['Desktop Chrome'] } },
    // (AG1) A model change in the evidence gathering or criteria assistant pauses AI ratings everywhere, so this runs alone too.
    { name: 'agent', testMatch: '**/agent.spec.ts', dependencies: ['judgment'], fullyParallel: false, use: { ...devices['Desktop Chrome'] } },
  ],
  webServer: {
    // INVITE_OPEN_SECRET: the test-only value scripts/e2e-prepare.mjs sets on the local Convex deployment (never a real one).
    env: { TRUTHBOARD_LOCAL_ONLY: '1', E2E_TEST_MODE: '1', INVITE_OPEN_SECRET: 'test-only-invite-open-secret-for-local-e2e' },
    command: `npm run dev -- --hostname 127.0.0.1 --port ${port}`,
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
});
