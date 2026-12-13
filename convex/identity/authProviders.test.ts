import { describe, expect, test } from "vitest";
import { buildAuthConfig, STAND_IN_APPLICATION_ID, STAND_IN_ISSUER } from "./authProviders";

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
