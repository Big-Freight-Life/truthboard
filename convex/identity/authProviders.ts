import type { AuthConfig } from "convex/server";

export const STAND_IN_ISSUER = "https://stand-in.truthboard.invalid";
export const STAND_IN_APPLICATION_ID = "truthboard-stand-in";

type Env = Record<string, string | undefined>;

// Clerk development instances are the only issuers the stand-in may sit beside.
const isDevelopmentClerkIssuer = (issuer: string) => new URL(issuer).hostname.endsWith(".clerk.accounts.dev");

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
    if (clerkIssuer && !isDevelopmentClerkIssuer(clerkIssuer)) {
      throw new Error("Refusing to deploy: the stand-in auth provider must not run beside a production Clerk issuer.");
    }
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
