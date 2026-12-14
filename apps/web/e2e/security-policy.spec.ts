import { expect, test } from '@playwright/test';
import { contentSecurityPolicy, isLocalSkeletonAvailable, isLoopbackHost, staticSecurityHeaders } from '../security-headers';

test('production security policy remains nonce based and the shell stays local only', () => {
  const productionCsp = contentSecurityPolicy('fixed-test-nonce', false);
  expect(productionCsp).toContain("script-src 'self' 'nonce-fixed-test-nonce' 'strict-dynamic'");
  expect(productionCsp).toContain("style-src 'self' 'nonce-fixed-test-nonce'");
  expect(productionCsp).toContain("object-src 'none'");
  expect(productionCsp).toContain("base-uri 'self'");
  expect(productionCsp).toContain("frame-ancestors 'none'");
  expect(productionCsp).toContain("form-action 'self'");
  expect(productionCsp).toContain("img-src 'self' blob: data:");
  expect(productionCsp).toContain("font-src 'self'");
  expect(productionCsp).toContain("connect-src 'self'");
  expect(productionCsp).not.toContain('unsafe-inline');
  expect(productionCsp).not.toContain('unsafe-eval');

  const productionHeaders = staticSecurityHeaders(true);
  expect(productionHeaders).toContainEqual({ key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' });
  expect(productionHeaders).toContainEqual({ key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' });
  expect(productionHeaders).toContainEqual({ key: 'X-DNS-Prefetch-Control', value: 'off' });
  expect(staticSecurityHeaders(false).some(({ key }) => key === 'Strict-Transport-Security')).toBe(false);

  expect(isLoopbackHost('localhost')).toBe(true);
  expect(isLoopbackHost('127.0.0.1')).toBe(true);
  expect(isLoopbackHost('::1')).toBe(true);
  expect(isLoopbackHost('[::1]')).toBe(true);
  expect(isLoopbackHost('recruiting.example')).toBe(false);
  expect(isLocalSkeletonAvailable('development', '1', 'localhost')).toBe(true);
  expect(isLocalSkeletonAvailable('development', '1', 'recruiting.example')).toBe(false);
  expect(isLocalSkeletonAvailable('development', undefined, 'localhost')).toBe(false);
  expect(isLocalSkeletonAvailable('test', '1', 'localhost')).toBe(false);
  expect(isLocalSkeletonAvailable('production', '1', 'localhost')).toBe(false);
});

test('the policy allows only the app\'s own Convex origin beyond self', () => {
  const csp = contentSecurityPolicy('n', false, 'https://happy-animal-123.convex.cloud/');
  expect(csp).toContain("connect-src 'self' https://happy-animal-123.convex.cloud wss://happy-animal-123.convex.cloud;");
  for (const bad of [undefined, '', 'not a url', 'javascript:alert(1)', 'ftp://x.example']) {
    expect(contentSecurityPolicy('n', false, bad), String(bad)).toContain("connect-src 'self';");
  }
});
