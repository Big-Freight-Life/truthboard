import { generateKeyPairSync, sign } from 'node:crypto';
import { expect, test } from '@playwright/test';

// The production server runs with E2E_TEST_MODE=1 (see playwright.production.config.ts): the stand-in must still be unreachable.
function forgedToken(): string {
  const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const header = part({ alg: 'ES256', typ: 'JWT', kid: 'stand-in-1' });
  const now = Math.floor(Date.now() / 1000);
  const payload = part({ iss: 'https://stand-in.truthboard.invalid', aud: 'truthboard-stand-in', sub: 'operator-1', iat: now, exp: now + 3600 });
  const signature = sign('sha256', Buffer.from(`${header}.${payload}`), { key: privateKey, dsaEncoding: 'ieee-p1363' });
  return `${header}.${payload}.${signature.toString('base64url')}`;
}

test('the stand-in sign-in route does not exist in production', async ({ request }) => {
  const response = await request.post('/api/test-session', { data: { subject: 'candidate-1', role: 'operator' } });
  expect(response.status()).toBe(404);
  expect(response.headers()['set-cookie']).toBeUndefined();
  expect(await response.text()).toBe('');
});

test('a forged stand-in cookie is ignored by every route in production', async ({ request }) => {
  const headers = { cookie: `tb_stand_in=${forgedToken()}` };
  for (const route of ['/api/test-session', '/', '/api/health']) {
    const response = await request.get(route, { headers });
    expect(response.status(), route).toBe(404);
    expect(response.headers()['set-cookie'], route).toBeUndefined();
    expect(await response.text(), route).toBe('');
  }
});
