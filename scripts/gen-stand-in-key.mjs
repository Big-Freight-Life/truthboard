// Generates the dev/test stand-in signing key. The private key goes to apps/web/.env.local (gitignored)
// and is never printed. The public JWKS is printed as a data: URI to set on the Convex deployment:
//   npx convex env set TRUTHBOARD_STAND_IN_JWKS "<printed value>"
import { generateKeyPairSync } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const envFile = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../apps/web/.env.local');
if (existsSync(envFile) && readFileSync(envFile, 'utf8').includes('TRUTHBOARD_STAND_IN_PRIVATE_JWK=')) {
  console.error('apps/web/.env.local already has a stand-in key; remove that line to rotate it.');
  process.exit(1);
}
const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const kid = `stand-in-${Date.now()}`;
appendFileSync(envFile, `TRUTHBOARD_STAND_IN_PRIVATE_JWK='${JSON.stringify({ ...privateKey.export({ format: 'jwk' }), kid })}'\n`, { mode: 0o600 });
const jwks = { keys: [{ ...publicKey.export({ format: 'jwk' }), kid, alg: 'ES256', use: 'sig' }] };
console.log(`data:application/json;base64,${Buffer.from(JSON.stringify(jwks)).toString('base64')}`);
