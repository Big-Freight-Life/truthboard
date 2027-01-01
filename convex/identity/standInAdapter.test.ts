import { createHmac } from "node:crypto";
import { describe, expect, test } from "vitest";
import { describeIdentityAdapterContract } from "./adapterContract.test-helper";
import type { WebhookDelivery } from "./adapter";
import { providerForIssuer, STAND_IN_ISSUER } from "./authProviders";
import { createStandInAdapter } from "./standInAdapter";

const JWKS = "data:application/json;base64,eyJrZXlzIjpbXX0=";
const DEV_CLERK = "https://example-app-12.clerk.accounts.dev";
const PROD_CLERK = "https://clerk.truthboard.example";
// Test-only Svix-format secret: `whsec_` and the base64 of 32 fixed bytes.
const SECRET = `whsec_${Buffer.alloc(32, 7).toString("base64")}`;

/** Signs a delivery as Svix does: the key is the base64 part of `whsec_...`, HMAC-SHA256 over `id.timestamp.body`. */
async function sign(secret: string, body: string, eventId: string, timestampSeconds: number): Promise<WebhookDelivery> {
  const raw = new Uint8Array(Buffer.from(secret.slice("whsec_".length), "base64"));
  const key = await crypto.subtle.importKey("raw", raw, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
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
      signInMethods: { "recruiter-methods": { twoStep: true, google: true, passkeys: [{ id: "pk_standin_1", name: "Work laptop", addedAt: 1_700_000_000_000 }] } },
    },
  ),
  sign: (body, eventId, at) => sign(SECRET, body, eventId, at),
  linkedInSubject: "candidate-linkedin",
  otherSubject: "candidate-email",
  ssoDomain: "acme.example",
  ssoConnectionId: "sso_acme",
  sessionClaims: (sessionId, startedAtSeconds) => ({ sid: sessionId, sat: startedAtSeconds }),
  methodsSubject: "recruiter-methods",
  methodsPasskeyId: "pk_standin_1",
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

  test("verifies the Svix message format using the decoded signing key and exact request body", async () => {
    // Use the public example's message with our own key. Sign independently of the adapter's Web Crypto code.
    const key = Buffer.alloc(32, 7);
    const adapter = createStandInAdapter({ TRUTHBOARD_STAND_IN_JWKS: JWKS }, { webhookSecret: SECRET });
    const eventId = "msg_p5jXN8AQM9LWM0D4loKWxJek";
    const timestamp = "1614265330";
    const now = Number(timestamp) * 1000;
    const body = '{"test": 2432232314}';
    const mac = createHmac("sha256", key).update(`${eventId}.${timestamp}.${body}`).digest("base64");
    const delivery = {
      body,
      headers: { "webhook-id": eventId, "webhook-timestamp": timestamp, "webhook-signature": `v1,${mac}` },
    };
    expect(await adapter.webhooks.verify(delivery, now)).toEqual({ type: "ignored", eventId, occurredAt: now });
    expect(await adapter.webhooks.verify({ ...delivery, body: JSON.stringify(JSON.parse(body)) }, now)).toBeNull();
  });

  test("refuses a signing secret that is not whsec_<base64> of at least 24 bytes, and verifies nothing without one", async () => {
    for (const webhookSecret of ["short", "stand-in-webhook-signing-value-for-tests-only", Buffer.alloc(30, 7).toString("base64"), `whsec_${Buffer.alloc(8, 1).toString("base64")}`, "whsec_!!!not-base64!!!", "whsec_"]) {
      expect(() => createStandInAdapter({ TRUTHBOARD_STAND_IN_JWKS: JWKS }, { webhookSecret }), webhookSecret).toThrow(/whsec_/);
    }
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

  test("ownsIssuer and providerForIssuer agree on every issuer, because they share one comparison", () => {
    const env = { TRUTHBOARD_STAND_IN_JWKS: JWKS };
    const adapter = createStandInAdapter(env);
    for (const issuer of [STAND_IN_ISSUER, `${STAND_IN_ISSUER}/`, `${STAND_IN_ISSUER}//`, `${STAND_IN_ISSUER}.evil.example`, `${STAND_IN_ISSUER}/x`, "https://stand-in.truthboard.invalid.", "HTTPS://STAND-IN.TRUTHBOARD.INVALID", "https://issuer.test", "", "/"]) {
      expect(adapter.ownsIssuer(issuer), issuer).toBe(providerForIssuer(issuer, env) === "stand-in");
    }
  });

  test("never sends an invite email", async () => {
    const adapter = createStandInAdapter({ TRUTHBOARD_STAND_IN_JWKS: JWKS });
    const org = await adapter.organizations.create({ name: "Acme" });
    const invite = await adapter.organizations.invite({ organizationId: org.organizationId, email: "pat@acme.example", companyRole: "admin" });
    expect(invite.emailSent).toBe(false);
  });
});
