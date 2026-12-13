// Prepares the LOCAL Convex deployment for signed-in e2e runs: trusts the stand-in public key (derived from the private
// key in apps/web/.env.local, which is never printed) and opts the local deployment into fixture seeding.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const env = readFileSync(path.join(root, 'apps/web/.env.local'), 'utf8');
const match = /^TRUTHBOARD_STAND_IN_PRIVATE_JWK='(.+)'$/m.exec(env);
if (!match) { console.error('No stand-in key in apps/web/.env.local; run scripts/gen-stand-in-key.mjs'); process.exit(1); }
const { kty, crv, x, y, kid } = JSON.parse(match[1]);
const jwks = { keys: [{ kty, crv, x, y, kid, alg: 'ES256', use: 'sig' }] };
const uri = `data:application/json;base64,${Buffer.from(JSON.stringify(jwks)).toString('base64')}`;
const convex = (...args) => execFileSync('npx', ['convex', ...args], { cwd: root, stdio: ['ignore', 'ignore', 'inherit'] });
convex('env', 'set', 'TRUTHBOARD_STAND_IN_JWKS', uri);
convex('env', 'set', 'TRUTHBOARD_E2E_SEED', '1');
console.log('local convex prepared for e2e (public key only)');
