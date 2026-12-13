import { defineConfig, devices } from '@playwright/test';

const port = Number(process.env.WTL_PORT ?? 3217);
const baseURL = process.env.WTL_BASE_URL ?? `http://localhost:${port}`;

export default defineConfig({
  testDir: './e2e',
  testMatch: ['**/health.spec.ts', '**/security-policy.spec.ts', '**/public.spec.ts', '**/operator.spec.ts', '**/candidate.spec.ts'],
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL,
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    env: { TRUTHBOARD_LOCAL_ONLY: '1', E2E_TEST_MODE: '1' },
    command: `npm run dev -- --hostname 127.0.0.1 --port ${port}`,
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
});
