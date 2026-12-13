import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["convex/**/*.test.ts"],
    server: { deps: { inline: ["convex-test"] } },
    // Tests sign in through the stand-in identity provider, as local and e2e deployments do. This JWKS holds no keys
    // (`{"keys":[]}`): it only marks the stand-in as enabled for `providerForIssuer` and the stand-in adapter.
    env: { TRUTHBOARD_STAND_IN_JWKS: "data:application/json;base64,eyJrZXlzIjpbXX0=" },
  },
});
