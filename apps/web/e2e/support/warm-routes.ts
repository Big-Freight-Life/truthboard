import { request, type FullConfig } from '@playwright/test';

/**
 * Next's dev server compiles a route the first time it is requested and then tells every open page to reload (Fast
 * Refresh), wiping client state in tests running on other workers. Requesting each route once before any test starts
 * moves all of those compiles, and their reloads, out of the test run. Signed-out requests are enough: they compile
 * the same route modules.
 */
export const ROUTES = [
  '/', '/employers', '/how-it-works', '/privacy', '/terms', '/support', '/status', '/does-not-exist', '/operator', '/operator/companies', '/operator/instance', '/operator/ai-ratings', '/operator/judgment', '/operator/agent', '/check-email',
  '/invite/warm', '/candidate', '/candidate/invite/warm', '/candidate/onboarding', '/candidate/activity', '/candidate/settings', '/candidate/settings/profile',
  '/recruiter', '/recruiter/company', '/recruiter/jobs', '/recruiter/jobs/warm', '/recruiter/settings/roles', '/recruiter/settings/security', '/recruiter/settings/data', '/recruiter/account', '/recruiter/requests', '/manager', '/manager/requests',
  '/api/health',
];

export default async function warmRoutes(config: FullConfig) {
  const baseURL = config.projects[0]?.use.baseURL;
  if (!baseURL) return;
  // The local test server only, through Playwright's own request client (as the specs reach it).
  const client = await request.newContext({ baseURL });
  try {
    for (const route of ROUTES) await client.get(route, { maxRedirects: 0, timeout: 120_000, failOnStatusCode: false }).catch(() => undefined);
  } finally {
    await client.dispose();
  }
}
