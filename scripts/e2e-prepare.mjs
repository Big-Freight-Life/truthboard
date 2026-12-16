// Prepares the LOCAL Convex deployment for signed-in e2e runs: trusts the stand-in public key (derived from the private
// key in apps/web/.env.local, which is never printed) and opts the local deployment into fixture seeding.
// It refuses unless the Convex CLI would target a local or anonymous deployment: a stand-in key and fixture seeding must
// never reach a cloud (dev or prod) deployment.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * I1: the test-only `INVITE_OPEN_SECRET` for local e2e (this local deployment and `apps/web/playwright.config.ts`'s web
 * server). A fixed, public value: never a real secret. TODO(F1): the owner sets a fresh random value of 32 or more
 * characters in both Vercel and Convex.
 */
export const E2E_INVITE_OPEN_SECRET = 'test-only-invite-open-secret-for-local-e2e';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Variables that make the Convex CLI talk to a deployment other than the one CONVEX_DEPLOYMENT names. */
export const OVERRIDING_VARIABLES = ['CONVEX_DEPLOY_KEY', 'CONVEX_SELF_HOSTED_URL', 'CONVEX_SELF_HOSTED_ADMIN_KEY'];

/** The value a dotenv file gives `name`, or undefined. Like dotenv, which the Convex CLI uses, the last assignment wins. */
export function dotenvValue(text, name) {
  const matches = [...(text ?? '').matchAll(new RegExp(`^\\s*(?:export\\s+)?${name}\\s*=\\s*(.*)$`, 'gm'))];
  const match = matches.at(-1);
  if (!match) return undefined;
  return match[1].replace(/\s+#.*$/, '').trim().replace(/^(['"])(.*)\1$/, '$2');
}

/**
 * The environment for each Convex CLI call: the checked deployment pinned, and every overriding variable set to the
 * empty string. dotenv never replaces a variable that is already set, even to "", so a deploy key or self-hosted URL
 * written to .env.local or .env after the check cannot redirect the call.
 */
export function childEnv(env, deployment) {
  return { ...env, ...Object.fromEntries(OVERRIDING_VARIABLES.map((name) => [name, ''])), CONVEX_DEPLOYMENT: deployment };
}

/**
 * The deployment the Convex CLI will use, the way it chooses one (process environment, then .env.local, then .env),
 * or a refusal. Only `local:` and `anonymous:` deployments run on this machine.
 */
export function localDeploymentOrRefusal(env, files) {
  for (const name of OVERRIDING_VARIABLES) {
    const value = env[name] ?? dotenvValue(files.envLocal, name) ?? dotenvValue(files.env, name);
    if (value) return { ok: false, reason: `${name} is set, so the Convex CLI may target a non-local deployment` };
  }
  const deployment = env.CONVEX_DEPLOYMENT || dotenvValue(files.envLocal, 'CONVEX_DEPLOYMENT') || dotenvValue(files.env, 'CONVEX_DEPLOYMENT');
  if (!deployment) return { ok: false, reason: 'no CONVEX_DEPLOYMENT is set; start a local deployment with `npx convex dev` first' };
  if (!/^(local|anonymous):[A-Za-z0-9_-]+$/.test(deployment)) {
    return { ok: false, reason: `CONVEX_DEPLOYMENT is not a local or anonymous deployment (${deployment.split(':')[0]}:…)` };
  }
  return { ok: true, deployment };
}

function main() {
  const read = (file) => (existsSync(path.join(root, file)) ? readFileSync(path.join(root, file), 'utf8') : undefined);
  const target = localDeploymentOrRefusal(process.env, { envLocal: read('.env.local'), env: read('.env') });
  if (!target.ok) { console.error(`e2e-prepare refused: ${target.reason}`); process.exit(1); }

  const env = read('apps/web/.env.local') ?? '';
  const match = /^TRUTHBOARD_STAND_IN_PRIVATE_JWK='(.+)'$/m.exec(env);
  if (!match) { console.error('No stand-in key in apps/web/.env.local; run scripts/gen-stand-in-key.mjs'); process.exit(1); }
  const { kty, crv, x, y, kid } = JSON.parse(match[1]);
  const jwks = { keys: [{ kty, crv, x, y, kid, alg: 'ES256', use: 'sig' }] };
  const uri = `data:application/json;base64,${Buffer.from(JSON.stringify(jwks)).toString('base64')}`;
  // Pin the checked deployment and blank the overrides for each call, so a later change to .env.local cannot redirect them.
  const convex = (...args) => execFileSync('npx', ['convex', ...args], { cwd: root, env: childEnv(process.env, target.deployment), stdio: ['ignore', 'ignore', 'inherit'] });
  convex('env', 'set', 'TRUTHBOARD_STAND_IN_JWKS', uri);
  convex('env', 'set', 'TRUTHBOARD_E2E_SEED', '1');
  // FS1: the fake malware scanner, so local uploads leave quarantine. It also refuses unless stand-in sign-in is
  // allowed and CONVEX_CLOUD_URL is loopback, so it can never screen a production upload.
  convex('env', 'set', 'TRUTHBOARD_FAKE_SCANNER', '1');
  // I1: the invite page's open counter, with a fixed test-only value the e2e web server passes too. Never a real secret.
  convex('env', 'set', 'INVITE_OPEN_SECRET', E2E_INVITE_OPEN_SECRET);
  console.log('local convex prepared for e2e (public key only)');
}

const isMain = process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
if (isMain) main();
