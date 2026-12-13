import { expect, test } from '@playwright/test';

test('production page and health routes expose headers but stay local only', async ({ request }) => {
  const response = await request.get('/api/health');
  expect(response.status()).toBe(404);
  expect(response.headers()['cache-control']).toContain('no-store');
  expect(response.headers()['content-security-policy']).toContain("default-src 'none'");
  expect(response.headers()['permissions-policy']).toBe('camera=(), microphone=(), geolocation=()');
  expect(response.headers()['referrer-policy']).toBe('strict-origin-when-cross-origin');
  expect(response.headers()['strict-transport-security']).toBe('max-age=63072000; includeSubDomains; preload');
  expect(response.headers()['x-content-type-options']).toBe('nosniff');
  expect(response.headers()['x-dns-prefetch-control']).toBe('off');
  expect(response.headers()['x-frame-options']).toBe('DENY');
  const page = await request.get('/');
  expect(page.status()).toBe(404);
  for (const headers of [response.headers(), page.headers()]) {
    expect(headers['permissions-policy']).toBe('camera=(), microphone=(), geolocation=()');
    expect(headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
    expect(headers['strict-transport-security']).toBe('max-age=63072000; includeSubDomains; preload');
    expect(headers['x-content-type-options']).toBe('nosniff');
    expect(headers['x-dns-prefetch-control']).toBe('off');
    expect(headers['x-frame-options']).toBe('DENY');
  }
});

test('public previews and draft documents are closed in production', async ({ request }) => {
  for (const route of ['/', '/how-it-works', '/privacy', '/terms', '/support', '/missing-public-page']) {
    const response = await request.get(route);
    expect(response.status(), route).toBe(404);
    expect(response.headers()['cache-control'], route).toContain('no-store');
    expect(await response.text(), route).toBe('');
  }
});
