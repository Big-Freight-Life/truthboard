/**
 * TEST ONLY. Issuer values for tests outside convex/identity, which may not name the identity provider: a development
 * instance of the real provider is the one real issuer the stand-in is allowed beside (`assertStandInAllowed`), so it is
 * how a test proves a gate also checks `realIssuerConfigured`.
 */
export const DEVELOPMENT_ISSUER = "https://example-app-12.clerk.accounts.dev";
