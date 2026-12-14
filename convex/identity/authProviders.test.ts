import { describe, expect, test } from "vitest";
import { buildAuthConfig, providerForIssuer, realIssuerConfigured, STAND_IN_APPLICATION_ID, STAND_IN_ISSUER } from "./authProviders";

const DEV_CLERK = "https://example-app-12.clerk.accounts.dev";
const PROD_CLERK = "https://clerk.truthboard.example";
const JWKS = "data:application/json;base64,eyJrZXlzIjpbXX0=";

describe("buildAuthConfig", () => {
  test("uses only the Clerk issuer when no stand-in is configured", () => {
    const config = buildAuthConfig({ CLERK_JWT_ISSUER_DOMAIN: PROD_CLERK });
    expect(config.providers).toEqual([{ domain: PROD_CLERK, applicationID: "convex" }]);
  });

  test("has no providers at all when nothing is configured (everyone anonymous)", () => {
    expect(buildAuthConfig({}).providers).toEqual([]);
  });

  test("adds the stand-in as an ES256 customJwt provider with its own audience when its env var is set", () => {
    const config = buildAuthConfig({ TRUTHBOARD_STAND_IN_JWKS: JWKS });
    expect(config.providers).toEqual([
      { type: "customJwt", issuer: STAND_IN_ISSUER, jwks: JWKS, algorithm: "ES256", applicationID: STAND_IN_APPLICATION_ID },
    ]);
  });

  test("allows the stand-in beside a development Clerk instance", () => {
    const config = buildAuthConfig({ CLERK_JWT_ISSUER_DOMAIN: DEV_CLERK, TRUTHBOARD_STAND_IN_JWKS: JWKS });
    expect(config.providers).toHaveLength(2);
  });

  test("throws when the stand-in is set beside a production Clerk issuer", () => {
    expect(() => buildAuthConfig({ CLERK_JWT_ISSUER_DOMAIN: PROD_CLERK, TRUTHBOARD_STAND_IN_JWKS: JWKS })).toThrow(/stand-in/i);
  });

  test("throws when the stand-in JWKS is not a data URI", () => {
    expect(() => buildAuthConfig({ TRUTHBOARD_STAND_IN_JWKS: "https://evil.example/jwks.json" })).toThrow(/data:/);
  });

  test("an empty stand-in value is treated as unset", () => {
    expect(buildAuthConfig({ CLERK_JWT_ISSUER_DOMAIN: PROD_CLERK, TRUTHBOARD_STAND_IN_JWKS: "" }).providers).toHaveLength(1);
  });
});

describe("providerForIssuer: which provider issued a token Convex already verified", () => {
  test("names the stand-in only while the deployment allows the stand-in", () => {
    expect(providerForIssuer(STAND_IN_ISSUER, { TRUTHBOARD_STAND_IN_JWKS: JWKS })).toBe("stand-in");
    expect(providerForIssuer(STAND_IN_ISSUER, { TRUTHBOARD_STAND_IN_JWKS: JWKS, CLERK_JWT_ISSUER_DOMAIN: DEV_CLERK })).toBe("stand-in");
    expect(providerForIssuer(STAND_IN_ISSUER, {})).toBeNull();
    expect(providerForIssuer(STAND_IN_ISSUER, { TRUTHBOARD_STAND_IN_JWKS: "" })).toBeNull();
    expect(providerForIssuer(STAND_IN_ISSUER, { TRUTHBOARD_STAND_IN_JWKS: JWKS, CLERK_JWT_ISSUER_DOMAIN: PROD_CLERK })).toBeNull();
  });

  test("names the real provider only for the configured issuer, ignoring a trailing slash", () => {
    expect(providerForIssuer(PROD_CLERK, { CLERK_JWT_ISSUER_DOMAIN: PROD_CLERK })).toBe("clerk");
    expect(providerForIssuer(PROD_CLERK, { CLERK_JWT_ISSUER_DOMAIN: `${PROD_CLERK}/` })).toBe("clerk");
    expect(providerForIssuer(`${PROD_CLERK}/`, { CLERK_JWT_ISSUER_DOMAIN: PROD_CLERK })).toBe("clerk");
    expect(providerForIssuer(PROD_CLERK, {})).toBeNull();
  });

  test("names nothing for any other issuer, including lookalikes", () => {
    const env = { CLERK_JWT_ISSUER_DOMAIN: PROD_CLERK, TRUTHBOARD_STAND_IN_JWKS: JWKS };
    for (const issuer of ["https://issuer.test", `${PROD_CLERK}.evil.example`, `${STAND_IN_ISSUER}.evil.example`, `${PROD_CLERK}/x`, ""]) {
      expect(providerForIssuer(issuer, { ...env, CLERK_JWT_ISSUER_DOMAIN: DEV_CLERK }), issuer).toBeNull();
      expect(providerForIssuer(issuer, { CLERK_JWT_ISSUER_DOMAIN: PROD_CLERK }), issuer).toBeNull();
    }
  });
});

describe("realIssuerConfigured", () => {
  test("is true for any configured real issuer, development or production", () => {
    expect(realIssuerConfigured({ CLERK_JWT_ISSUER_DOMAIN: DEV_CLERK })).toBe(true);
    expect(realIssuerConfigured({ CLERK_JWT_ISSUER_DOMAIN: PROD_CLERK })).toBe(true);
  });

  test("is false when none is configured, or only the stand-in issuer is", () => {
    expect(realIssuerConfigured({})).toBe(false);
    expect(realIssuerConfigured({ CLERK_JWT_ISSUER_DOMAIN: "" })).toBe(false);
    expect(realIssuerConfigured({ CLERK_JWT_ISSUER_DOMAIN: STAND_IN_ISSUER })).toBe(false);
    expect(realIssuerConfigured({ CLERK_JWT_ISSUER_DOMAIN: `${STAND_IN_ISSUER}/` })).toBe(false);
  });
});
