import { describe, expect, it } from "vitest";
import { authorize, MEMBERSHIP_SCAN } from "./index";
import { buildWorld, insertUser, who } from "./world.test-helper";

/** (J1) `employer.companySetup`: a signed-in recruiter who belongs to no company yet may create one or accept an invitation. */
describe("employer.companySetup", () => {
  const ask = (w: Awaited<ReturnType<typeof buildWorld>>, name: string) => w.t.withIdentity(who(name)).run((ctx) => authorize(ctx, { op: "employer.companySetup" }));

  it("allows a recruiter with no membership, and the capability carries their user id from the session", async () => {
    const w = await buildWorld();
    const newcomer = await w.t.run((ctx) => insertUser(ctx, "newcomer", "recruiter"));
    const decision = await ask(w, "newcomer");
    expect(decision.allowed).toBe(true);
    if (decision.allowed) expect(decision.capability).toMatchObject({ op: "employer.companySetup", userId: newcomer, actor: { userId: newcomer, role: "recruiter" } });
  });

  it("allows a recruiter whose memberships were all removed", async () => {
    const w = await buildWorld();
    await w.t.run(async (ctx) => {
      for (const m of await ctx.db.query("memberships").withIndex("by_user", (q) => q.eq("userId", w.ids.recruiter)).collect()) await ctx.db.patch(m._id, { status: "removed" });
    });
    expect((await ask(w, "recruiter")).allowed).toBe(true);
  });

  it("reads a bounded number of membership rows and fails closed at the cap: it can't confirm none is active", async () => {
    const w = await buildWorld();
    const userId = await w.t.run((ctx) => insertUser(ctx, "newcomer", "recruiter"));
    const removed = (count: number) => w.t.run(async (ctx) => {
      for (let i = 0; i < count; i++) {
        const company = await ctx.db.insert("companies", { name: `Old ${i}`, nameKey: `old ${i}`, website: "", domainVerified: true, status: "approved", revealQuota: 5 });
        await ctx.db.insert("memberships", { companyId: company, userId, role: "recruiter", status: "removed" });
      }
    });
    await removed(MEMBERSHIP_SCAN - 1);
    expect((await ask(w, "newcomer")).allowed).toBe(true);
    await removed(1);
    expect(await ask(w, "newcomer")).toEqual({ allowed: false, reason: "already_member" });
  });

  it("refuses an active member, a candidate, an operator, a person without a role and an anonymous caller", async () => {
    const w = await buildWorld();
    expect(await ask(w, "recruiter")).toEqual({ allowed: false, reason: "already_member" });
    expect(await ask(w, "candidate")).toEqual({ allowed: false, reason: "wrong_role" });
    expect(await ask(w, "operator")).toEqual({ allowed: false, reason: "wrong_role" });
    expect(await ask(w, "stranger")).toEqual({ allowed: false, reason: "needs_role" });
    expect(await w.t.run((ctx) => authorize(ctx, { op: "employer.companySetup" }))).toEqual({ allowed: false, reason: "not_authenticated" });
  });
});
