import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api } from "../_generated/api";
import schema from "../schema";
import { modules } from "../test.setup";
import { STAND_IN_ISSUER } from "./authProviders";
import { verifiedEmail } from "./verifiedEmail";

const make = () => convexTest(schema, modules);
// (AC1) The token names a sign-in session; choosing the employer role records it.
const sam = (claims: Record<string, unknown> = {}) => ({ subject: "user_sam", issuer: STAND_IN_ISSUER, sid: "sess_sam", sat: Math.floor(Date.now() / 1000) - 1, ...claims });

describe("verifiedEmail (J1)", () => {
  it("is the provider-verified email of a signed-in user with a role", async () => {
    const t = make();
    const as = t.withIdentity(sam({ email: "Sam@Northwind.Example", emailVerified: true }));
    await as.mutation(api.identity.session.chooseRole, { role: "recruiter" });
    expect(await as.run((ctx) => verifiedEmail(ctx))).toBe("sam@northwind.example");
  });

  it("reads the raw `email_verified` claim a custom-JWT issuer's token carries (Convex passes it through unmapped)", async () => {
    const t = make();
    const raw = t.withIdentity(sam({ email: "sam@northwind.example", email_verified: true } as never));
    await raw.mutation(api.identity.session.chooseRole, { role: "recruiter" });
    expect(await raw.run((ctx) => verifiedEmail(ctx))).toBe("sam@northwind.example");
    const t2 = make();
    const stringy = t2.withIdentity(sam({ email: "sam@northwind.example", email_verified: "true" } as never));
    await stringy.mutation(api.identity.session.chooseRole, { role: "recruiter" });
    expect(await stringy.run((ctx) => verifiedEmail(ctx))).toBeNull();
  });

  it("is null for an unverified or missing email, anonymous callers and callers without a role", async () => {
    const t = make();
    const unverified = t.withIdentity(sam({ email: "sam@northwind.example", emailVerified: false }));
    await unverified.mutation(api.identity.session.chooseRole, { role: "recruiter" });
    expect(await unverified.run((ctx) => verifiedEmail(ctx))).toBeNull();
    expect(await t.withIdentity(sam()).run((ctx) => verifiedEmail(ctx))).toBeNull();
    expect(await t.run((ctx) => verifiedEmail(ctx))).toBeNull();
    const noRole = t.withIdentity({ subject: "user_new", issuer: STAND_IN_ISSUER, email: "new@northwind.example", emailVerified: true });
    expect(await noRole.run((ctx) => verifiedEmail(ctx))).toBeNull();
  });

  it("is null for a token from an issuer this deployment does not trust", async () => {
    const t = make();
    const other = t.withIdentity({ subject: "user_sam", issuer: "https://issuer.example", email: "sam@northwind.example", emailVerified: true });
    expect(await other.run((ctx) => verifiedEmail(ctx))).toBeNull();
  });
});
