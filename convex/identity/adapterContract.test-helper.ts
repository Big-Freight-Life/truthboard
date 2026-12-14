import { describe, expect, test } from "vitest";
import { IdentityAdapterError, type IdentityAdapter, type WebhookDelivery } from "./adapter";

/**
 * THE IDENTITY ADAPTER CONTRACT. The stand-in passes it now (`standInAdapter.test.ts`); the real provider adapter must
 * pass the same suite in F1, run against the provider's development instance. Only behaviour the rest of Truthboard
 * relies on is asserted here: anything provider-specific (invite emails, session expiry) is tested in F1 itself.
 */
export type ContractFixture = {
  adapter: IdentityAdapter;
  /** Signs a webhook delivery exactly as the provider does, with the secret the adapter was configured with. */
  sign(body: string, eventId: string, timestampSeconds: number): Promise<WebhookDelivery>;
  /** A subject that signed in with LinkedIn, and one that signed in some other way. */
  linkedInSubject: string;
  otherSubject: string;
  /** An email domain with an SSO connection configured, and that connection's id. */
  ssoDomain: string;
  ssoConnectionId: string;
};

const nowSeconds = () => Math.floor(Date.now() / 1000);
const deleted = (subject: string) => JSON.stringify({ type: "user.deleted", data: { id: subject } });

async function codeOf(promise: Promise<unknown>): Promise<string> {
  return promise.then(
    () => "ok",
    (error: unknown) => (error instanceof IdentityAdapterError ? error.code : `unexpected: ${String(error)}`),
  );
}

export function describeIdentityAdapterContract(name: string, makeFixture: () => Promise<ContractFixture>) {
  describe(`identity adapter contract: ${name}`, () => {
    describe("tokens", () => {
      test("owns exactly its own issuer, never a lookalike", async () => {
        const { adapter } = await makeFixture();
        expect(adapter.ownsIssuer(adapter.issuer)).toBe(true);
        expect(adapter.ownsIssuer(`${adapter.issuer}/`)).toBe(true);
        for (const other of [`${adapter.issuer}.evil.example`, `${adapter.issuer}/other`, "https://issuer.example", ""]) {
          expect(adapter.ownsIssuer(other), other).toBe(false);
        }
      });
    });

    describe("verified email (J1)", () => {
      test("returns the token's email, normalized, only when the provider says it is verified", async () => {
        const { adapter } = await makeFixture();
        expect(adapter.emails.verified({ email: " Sam@Northwind.Example ", emailVerified: true })).toBe("sam@northwind.example");
        for (const claims of [
          { email: "sam@northwind.example", emailVerified: false },
          { email: "sam@northwind.example" },
          { email: "sam@northwind.example", emailVerified: "true" },
          { email: "not-an-email", emailVerified: true },
          { email: 42, emailVerified: true },
          { emailVerified: true },
          {},
        ]) {
          expect(adapter.emails.verified(claims as never), JSON.stringify(claims)).toBeNull();
        }
      });
    });

    describe("LinkedIn sign-in", () => {
      test("gives only the name and photo of a LinkedIn sign-in: never a profile URL, email or verified flag", async () => {
        const f = await makeFixture();
        const profile = await f.adapter.linkedIn.profile(f.linkedInSubject);
        expect(profile).not.toBeNull();
        expect(typeof profile?.name).toBe("string");
        for (const key of Object.keys(profile ?? {})) expect(["name", "photoUrl"]).toContain(key);
      });

      test("gives nothing for a person who did not sign in with LinkedIn, or an unknown subject", async () => {
        const f = await makeFixture();
        expect(await f.adapter.linkedIn.profile(f.otherSubject)).toBeNull();
        expect(await f.adapter.linkedIn.profile("no-such-subject")).toBeNull();
      });
    });

    describe("SSO", () => {
      test("finds the connection for an exact work-email domain, in any letter case", async () => {
        const f = await makeFixture();
        const expected = { connectionId: f.ssoConnectionId, domain: f.ssoDomain };
        expect(await f.adapter.sso.connectionForEmail(`person@${f.ssoDomain}`)).toEqual(expected);
        expect(await f.adapter.sso.connectionForEmail(`Person@${f.ssoDomain.toUpperCase()}`)).toEqual(expected);
      });

      test("never matches a subdomain, a suffix lookalike or a malformed address", async () => {
        const f = await makeFixture();
        for (const email of [
          `person@sub.${f.ssoDomain}`,
          `person@${f.ssoDomain}.evil.example`,
          `person@evil-${f.ssoDomain}`,
          `person@${f.ssoDomain}@evil.example`,
          f.ssoDomain,
          "",
          "person@other.example",
        ]) {
          expect(await f.adapter.sso.connectionForEmail(email), email).toBeNull();
        }
      });
    });

    describe("organizations and invites", () => {
      test("creates distinct organizations and pending invitations with a normalized email; the role is only echoed", async () => {
        const { adapter } = await makeFixture();
        const a = await adapter.organizations.create({ name: "Acme" });
        const b = await adapter.organizations.create({ name: "Acme" });
        expect(a.organizationId).not.toBe(b.organizationId);
        const invite = await adapter.organizations.invite({ organizationId: a.organizationId, email: "  Pat@Acme.Example ", companyRole: "recruiter" });
        expect(invite).toMatchObject({ organizationId: a.organizationId, email: "pat@acme.example", companyRole: "recruiter", status: "pending" });
        expect(await adapter.organizations.getInvitation(invite.invitationId)).toEqual(invite);
      });

      test("refuses a malformed email and an unknown organization", async () => {
        const { adapter } = await makeFixture();
        const org = await adapter.organizations.create({ name: "Acme" });
        for (const email of ["", "no-at-sign", "a@b@c.example", "pat @acme.example", "pat@"]) {
          expect(await codeOf(adapter.organizations.invite({ organizationId: org.organizationId, email, companyRole: "admin" })), email).toBe("invalid_email");
        }
        expect(await codeOf(adapter.organizations.invite({ organizationId: "org_missing", email: "pat@acme.example", companyRole: "admin" }))).toBe("organization_not_found");
      });

      test("refuses any role that is not an invitable company role", async () => {
        const { adapter } = await makeFixture();
        const org = await adapter.organizations.create({ name: "Acme" });
        for (const companyRole of ["operator", "candidate", "viewer", "Admin", "", "admin "]) {
          const input = { organizationId: org.organizationId, email: "pat@acme.example", companyRole } as unknown as Parameters<typeof adapter.organizations.invite>[0];
          expect(await codeOf(adapter.organizations.invite(input)), companyRole).toBe("invalid_role");
        }
        for (const companyRole of ["admin", "recruiter", "hiring_manager"] as const) {
          const other = await adapter.organizations.create({ name: companyRole });
          expect(await codeOf(adapter.organizations.invite({ organizationId: other.organizationId, email: "pat@acme.example", companyRole })), companyRole).toBe("ok");
        }
      });

      test("allows one pending invitation per organization and email, and a new one after a revoke", async () => {
        const { adapter } = await makeFixture();
        const org = await adapter.organizations.create({ name: "Acme" });
        const other = await adapter.organizations.create({ name: "Other" });
        const first = await adapter.organizations.invite({ organizationId: org.organizationId, email: "pat@acme.example", companyRole: "recruiter" });
        expect(await codeOf(adapter.organizations.invite({ organizationId: org.organizationId, email: "PAT@acme.example", companyRole: "admin" }))).toBe("invitation_exists");
        expect(await codeOf(adapter.organizations.invite({ organizationId: other.organizationId, email: "pat@acme.example", companyRole: "admin" }))).toBe("ok");
        await adapter.organizations.revoke({ invitationId: first.invitationId });
        expect(await codeOf(adapter.organizations.invite({ organizationId: org.organizationId, email: "pat@acme.example", companyRole: "admin" }))).toBe("ok");
      });

      test("revoking is idempotent and an unknown invitation is reported, not invented", async () => {
        const { adapter } = await makeFixture();
        const org = await adapter.organizations.create({ name: "Acme" });
        const invite = await adapter.organizations.invite({ organizationId: org.organizationId, email: "pat@acme.example", companyRole: "hiring_manager" });
        expect((await adapter.organizations.revoke({ invitationId: invite.invitationId })).status).toBe("revoked");
        expect((await adapter.organizations.revoke({ invitationId: invite.invitationId })).status).toBe("revoked");
        expect((await adapter.organizations.getInvitation(invite.invitationId))?.status).toBe("revoked");
        expect(await codeOf(adapter.organizations.revoke({ invitationId: "inv_missing" }))).toBe("invitation_not_found");
        expect(await adapter.organizations.getInvitation("inv_missing")).toBeNull();
      });
    });

    describe("user-deleted webhook", () => {
      test("turns a verified user.deleted delivery into a provider-neutral event", async () => {
        const f = await makeFixture();
        const at = nowSeconds();
        const event = await f.adapter.webhooks.verify(await f.sign(deleted("subject-1"), "evt_1", at), at * 1000);
        expect(event).toEqual({ type: "user.deleted", eventId: "evt_1", subject: "subject-1", occurredAt: at * 1000 });
      });

      test("acknowledges any other verified event type as ignored, carrying no subject", async () => {
        const f = await makeFixture();
        const at = nowSeconds();
        const body = JSON.stringify({ type: "user.updated", data: { id: "subject-1" } });
        expect(await f.adapter.webhooks.verify(await f.sign(body, "evt_2", at), at * 1000)).toEqual({ type: "ignored", eventId: "evt_2", occurredAt: at * 1000 });
      });

      test("accepts a delivery when any one of several listed signatures is valid", async () => {
        const f = await makeFixture();
        const at = nowSeconds();
        const signed = await f.sign(deleted("subject-1"), "evt_3", at);
        const header = signed.headers["webhook-signature"];
        const delivery = { ...signed, headers: { ...signed.headers, "webhook-signature": `v1,AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA= ${header}` } };
        expect((await f.adapter.webhooks.verify(delivery, at * 1000))?.type).toBe("user.deleted");
      });

      test("rejects a tampered body, a changed event id or timestamp, a missing header and an unsigned delivery", async () => {
        const f = await makeFixture();
        const at = nowSeconds();
        const good = await f.sign(deleted("subject-1"), "evt_4", at);
        const variants: WebhookDelivery[] = [
          { ...good, body: deleted("subject-2") },
          { ...good, headers: { ...good.headers, "webhook-id": "evt_other" } },
          { ...good, headers: { ...good.headers, "webhook-timestamp": String(at - 1) } },
          { ...good, headers: { ...good.headers, "webhook-signature": "v1,AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=" } },
          { ...good, headers: { ...good.headers, "webhook-signature": "" } },
          { ...good, headers: { ...good.headers, "webhook-signature": (good.headers["webhook-signature"] ?? "").replace("v1,", "v2,") } },
          { body: good.body, headers: {} },
        ];
        for (const [index, delivery] of variants.entries()) expect(await f.adapter.webhooks.verify(delivery, at * 1000), `variant ${index}`).toBeNull();
      });

      test("rejects a delivery more than five minutes old or ahead", async () => {
        const f = await makeFixture();
        const at = nowSeconds();
        const delivery = await f.sign(deleted("subject-1"), "evt_5", at);
        expect(await f.adapter.webhooks.verify(delivery, (at + 5 * 60 + 1) * 1000)).toBeNull();
        expect(await f.adapter.webhooks.verify(delivery, (at - 5 * 60 - 1) * 1000)).toBeNull();
        expect(await f.adapter.webhooks.verify(delivery, (at + 5 * 60 - 1) * 1000)).not.toBeNull();
      });

      test("rejects a signed delivery whose body is not JSON or whose user.deleted has no subject", async () => {
        const f = await makeFixture();
        const at = nowSeconds();
        for (const body of ["not json", JSON.stringify({ type: "user.deleted", data: {} }), JSON.stringify({ type: "user.deleted", data: { id: "" } }), JSON.stringify({ type: "user.deleted" })]) {
          expect(await f.adapter.webhooks.verify(await f.sign(body, "evt_6", at), at * 1000), body).toBeNull();
        }
      });
    });
  });
}
