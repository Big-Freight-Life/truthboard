import type { AuthConfig } from "convex/server";
import type { IdentityProviderName } from "./adapter";

export const STAND_IN_ISSUER = "https://stand-in.truthboard.invalid";
export const STAND_IN_APPLICATION_ID = "truthboard-stand-in";

type Env = Record<string, string | undefined>;

// Clerk development instances are the only issuers the stand-in may sit beside.
const isDevelopmentClerkIssuer = (issuer: string) => new URL(issuer).hostname.endsWith(".clerk.accounts.dev");

function withoutTrailingSlash(issuer: string): string {
  let end = issuer.length;
  while (end > 0 && issuer[end - 1] === "/") end -= 1;
  return issuer.slice(0, end);
}

/**
 * The one issuer comparison, used by `providerForIssuer` and by every adapter's `ownsIssuer`: exact, ignoring only
 * trailing slashes. Never a prefix, suffix or host match.
 */
export function sameIssuer(issuer: string, expected: string): boolean {
  return withoutTrailingSlash(issuer) === withoutTrailingSlash(expected);
}

/**
 * The single stand-in guard, shared by the auth config, the session and every stand-in adapter feature. The stand-in
 * exists only when TRUTHBOARD_STAND_IN_JWKS is set, and never beside a production Clerk issuer: then this throws.
 */
export function assertStandInAllowed(env: Env): void {
  if (!env.TRUTHBOARD_STAND_IN_JWKS) {
    throw new Error("The stand-in identity provider is not enabled on this deployment (TRUTHBOARD_STAND_IN_JWKS is unset).");
  }
  const clerkIssuer = env.CLERK_JWT_ISSUER_DOMAIN || undefined;
  if (clerkIssuer && !isDevelopmentClerkIssuer(clerkIssuer)) {
    throw new Error("Refusing to deploy: the stand-in auth provider must not run beside a production Clerk issuer.");
  }
}

/** The environment variable that names the real identity provider's issuer. */
export const REAL_ISSUER_ENV = "CLERK_JWT_ISSUER_DOMAIN";

/**
 * Whether a real identity provider's issuer is configured (development or production), for code outside this folder that
 * must refuse to run beside one, such as the e2e fixture seed. The stand-in's own issuer does not count.
 */
export function realIssuerConfigured(env: Env): boolean {
  const clerkIssuer = env[REAL_ISSUER_ENV] || undefined;
  return clerkIssuer !== undefined && !sameIssuer(clerkIssuer, STAND_IN_ISSUER);
}

function isStandInAllowed(env: Env): boolean {
  try {
    assertStandInAllowed(env);
    return true;
  } catch {
    return false;
  }
}

/**
 * Which provider issued a token Convex has already verified, or null if it is no provider this deployment trusts now.
 * Defence in depth behind the auth config: a stand-in token is refused the moment the deployment stops allowing the
 * stand-in, even if Convex still accepted it.
 */
export function providerForIssuer(issuer: string, env: Env): IdentityProviderName | null {
  if (sameIssuer(issuer, STAND_IN_ISSUER)) return isStandInAllowed(env) ? "stand-in" : null;
  const clerkIssuer = env.CLERK_JWT_ISSUER_DOMAIN || undefined;
  if (clerkIssuer && sameIssuer(issuer, clerkIssuer)) return "clerk";
  return null;
}

/**
 * Providers allowed to issue tokens for this deployment. Clerk comes from CLERK_JWT_ISSUER_DOMAIN.
 * The dev/test stand-in exists only when TRUTHBOARD_STAND_IN_JWKS is set, and deploying it beside a
 * production Clerk issuer throws, so a production deployment can never trust the stand-in key.
 */
export function buildAuthConfig(env: Env): AuthConfig {
  const clerkIssuer = env.CLERK_JWT_ISSUER_DOMAIN || undefined;
  const standInJwks = env.TRUTHBOARD_STAND_IN_JWKS || undefined;
  const providers: AuthConfig["providers"] = [];

  if (clerkIssuer) providers.push({ domain: clerkIssuer, applicationID: "convex" });

  if (standInJwks) {
    assertStandInAllowed(env);
    if (!standInJwks.startsWith("data:")) {
      throw new Error("The stand-in JWKS must be an inline data: URI, never a remote URL.");
    }
    providers.push({
      type: "customJwt",
      issuer: STAND_IN_ISSUER,
      jwks: standInJwks,
      algorithm: "ES256",
      applicationID: STAND_IN_APPLICATION_ID,
    });
  }
  return { providers };
}
