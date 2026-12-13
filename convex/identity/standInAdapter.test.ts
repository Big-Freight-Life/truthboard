import { describe, expect, test } from "vitest";
import { describeIdentityAdapterContract } from "./adapterContract.test-helper";
import type { WebhookDelivery } from "./adapter";
import { STAND_IN_ISSUER } from "./authProviders";
import { createStandInAdapter } from "./standInAdapter";

const JWKS = "data:application/json;base64,eyJrZXlzIjpbXX0=";
const DEV_CLERK = "https://example-app-12.clerk.accounts.dev";
const PROD_CLERK = "https://clerk.truthboard.example";
const SECRET = "stand-in-webhook-signing-value-for-tests-only";

/** Signs a delivery the way the stand-in (and Svix-style providers) expect: HMAC-SHA256 over `id.timestamp.body`. */
async function sign(secret: string, body: string, eventId: string, timestampSeconds: number): Promise<WebhookDelivery> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${eventId}.${timestampSeconds}.${body}`));
  const signature = Buffer.from(new Uint8Array(mac)).toString("base64");
  return { body, headers: { "webhook-id": eventId, "webhook-timestamp": String(timestampSeconds), "webhook-signature": `v1,${signature}` } };
}

describeIdentityAdapterContract("stand-in", async () => ({
  adapter: createStandInAdapter(
    { TRUTHBOARD_STAND_IN_JWKS: JWKS },
    {
      webhookSecret: SECRET,
      linkedInProfiles: { "candidate-linkedin": { name: "Pat Example", photoUrl: "https://img.example/pat.png" } },
      ssoConnections: { "acme.example": "sso_acme" },
    },
  ),
  sign: (body, eventId, at) => sign(SECRET, body, eventId, at),
  linkedInSubject: "candidate-linkedin",
  otherSubject: "candidate-email",
  ssoDomain: "acme.example",
  ssoConnectionId: "sso_acme",
}));

describe("the stand-in adapter is marked and guarded like the stand-in provider", () => {
  test("says it is the stand-in and uses the stand-in issuer", () => {
    const adapter = createStandInAdapter({ TRUTHBOARD_STAND_IN_JWKS: JWKS });
    expect(adapter.provider).toBe("stand-in");
    expect(adapter.isStandIn).toBe(true);
    expect(adapter.issuer).toBe(STAND_IN_ISSUER);
  });

  test("refuses to exist beside a production Clerk issuer", () => {
    expect(() => createStandInAdapter({ TRUTHBOARD_STAND_IN_JWKS: JWKS, CLERK_JWT_ISSUER_DOMAIN: PROD_CLERK })).toThrow(/stand-in/i);
  });

  test("refuses to exist when the deployment has not enabled the stand-in provider", () => {
    expect(() => createStandInAdapter({})).toThrow(/stand-in/i);
    expect(() => createStandInAdapter({ TRUTHBOARD_STAND_IN_JWKS: "" })).toThrow(/stand-in/i);
  });

  test("may sit beside a development Clerk instance, like the stand-in provider", () => {
    expect(createStandInAdapter({ TRUTHBOARD_STAND_IN_JWKS: JWKS, CLERK_JWT_ISSUER_DOMAIN: DEV_CLERK }).isStandIn).toBe(true);
  });

  test("refuses a short webhook signing value, and verifies nothing when none is configured", async () => {
    expect(() => createStandInAdapter({ TRUTHBOARD_STAND_IN_JWKS: JWKS }, { webhookSecret: "short" })).toThrow(/signing/i);
    const unsigned = createStandInAdapter({ TRUTHBOARD_STAND_IN_JWKS: JWKS });
    const at = Math.floor(Date.now() / 1000);
    const delivery = await sign(SECRET, JSON.stringify({ type: "user.deleted", data: { id: "x" } }), "evt", at);
    expect(await unsigned.webhooks.verify(delivery, at * 1000)).toBeNull();
  });

  test("returns only name and photo from LinkedIn sign-in, whatever else a fixture holds", async () => {
    const profiles = { pat: { name: "Pat", photoUrl: "https://img.example/p.png", profileUrl: "https://www.linkedin.com/in/pat", email: "pat@example.com" } };
    const adapter = createStandInAdapter({ TRUTHBOARD_STAND_IN_JWKS: JWKS }, { linkedInProfiles: profiles });
    expect(await adapter.linkedIn.profile("pat")).toEqual({ name: "Pat", photoUrl: "https://img.example/p.png" });
  });

  test("never sends an invite email", async () => {
    const adapter = createStandInAdapter({ TRUTHBOARD_STAND_IN_JWKS: JWKS });
    const org = await adapter.organizations.create({ name: "Acme" });
    const invite = await adapter.organizations.invite({ organizationId: org.organizationId, email: "pat@acme.example", companyRole: "admin" });
    expect(invite.emailSent).toBe(false);
  });
});
