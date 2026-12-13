import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, devices } from '@playwright/test';

const port = Number(process.env.WTL_PROD_PORT ?? Number(process.env.WTL_PORT ?? 3217) + 1);
const baseURL = `http://localhost:${port}`;
const buildId = readFileSync(resolve(process.cwd(), '.next/BUILD_ID'), 'utf8').trim();

export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.production.spec.ts',
  reporter: process.env.CI ? 'github' : 'list',
  use: { baseURL, trace: 'retain-on-failure' },
  projects: [{ name: 'chromium-production', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: `npm run start -- --hostname 127.0.0.1 --port ${port}`,
    url: `${baseURL}/_next/static/${buildId}/_buildManifest.js`,
    reuseExistingServer: !process.env.CI,
    env: { E2E_TEST_MODE: '1' },
    timeout: 60_000,
  },
});
