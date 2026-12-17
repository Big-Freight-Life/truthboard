import { convexTest } from "convex-test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import { authorize } from "../authz/index";
import { buildWorld, who } from "../authz/world.test-helper";
import schema from "../schema";
import { modules } from "../test.setup";
import { STAND_IN_ISSUER } from "./authProviders";

const make = () => convexTest(schema, modules);
// (AC1) Each names a sign-in session, as the provider's tokens do; choosing the employer role records it.
const alice = { subject: "user_alice", issuer: STAND_IN_ISSUER, sid: "sess_alice", sat: Math.floor(Date.now() / 1000) - 1 };
const bob = { subject: "user_bob", issuer: STAND_IN_ISSUER, sid: "sess_bob", sat: Math.floor(Date.now() / 1000) - 1 };

afterEach(() => vi.unstubAllEnvs());

describe("session state", () => {
  it("is anonymous without a verified identity", async () => {
    const t = make();
    expect(await t.query(api.identity.session.current, {})).toEqual({ state: "anonymous" });
  });

  it("asks a new signed-in user to choose a role", async () => {
    const t = make();
    expect(await t.withIdentity(alice).query(api.identity.session.current, {})).toEqual({ state: "needs-role" });
  });

  it("derives role and session type from the database after the choice", async () => {
    const t = make();
    const as = t.withIdentity(alice);
    await as.mutation(api.identity.session.chooseRole, { role: "recruiter" });
    expect(await as.query(api.identity.session.current, {})).toEqual({
      state: "ready", role: "recruiter", sessionType: "recruiter-web",
    });
  });
});

describe("role choice cannot be repeated or escalated", () => {
  it("refuses a second choice, including a different role", async () => {
    const t = make();
    const as = t.withIdentity(alice);
    await as.mutation(api.identity.session.chooseRole, { role: "candidate" });
    await expect(as.mutation(api.identity.session.chooseRole, { role: "candidate" })).rejects.toThrow(/role_already_set/);
    await expect(as.mutation(api.identity.session.chooseRole, { role: "recruiter" })).rejects.toThrow(/role_already_set/);
    expect(await as.query(api.identity.session.current, {})).toMatchObject({ role: "candidate" });
  });

  it("has no self-service path to operator", async () => {
    const t = make();
    // @ts-expect-error operator is not an accepted argument value
    await expect(t.withIdentity(alice).mutation(api.identity.session.chooseRole, { role: "operator" })).rejects.toThrow();
    expect(await t.withIdentity(alice).query(api.identity.session.current, {})).toEqual({ state: "needs-role" });
  });

  it("requires a verified identity to choose", async () => {
    const t = make();
    await expect(t.mutation(api.identity.session.chooseRole, { role: "candidate" })).rejects.toThrow(/not_authenticated/);
  });

  it("keeps two users independent", async () => {
    const t = make();
    await t.withIdentity(alice).mutation(api.identity.session.chooseRole, { role: "candidate" });
    expect(await t.withIdentity(bob).query(api.identity.session.current, {})).toEqual({ state: "needs-role" });
  });
});

describe("browser-supplied claims are never trusted", () => {
  it("ignores a role or session type claim carried by the token", async () => {
    const t = make();
    const forged = t.withIdentity({ ...alice, role: "operator", sessionType: "operator-web" });
    expect(await forged.query(api.identity.session.current, {})).toEqual({ state: "needs-role" });
    await forged.mutation(api.identity.session.chooseRole, { role: "candidate" });
    expect(await forged.query(api.identity.session.current, {})).toEqual({
      state: "ready", role: "candidate", sessionType: "candidate-web",
    });
  });

  it("ignores role and sessionType arguments on the session query", async () => {
    const t = make();
    await t.withIdentity(alice).mutation(api.identity.session.chooseRole, { role: "candidate" });
    // @ts-expect-error the query accepts no arguments
    const result = await t.withIdentity(alice).query(api.identity.session.current, { role: "operator", sessionType: "operator-web" }).catch((e: unknown) => e);
    expect(result).not.toMatchObject({ role: "operator" });
  });

  it("never takes company membership from a provider organization claim in the token", async () => {
    const w = await buildWorld();
    const forged = w.t.withIdentity({
      ...who("outsider"),
      org_id: w.ids.company, org_role: "admin", org_slug: "acme", companyId: w.ids.company, memberships: [{ companyId: w.ids.company, role: "admin" }],
    });
    const decision = await forged.run((ctx) => authorize(ctx, { op: "employer.maskedCandidates", jobId: w.ids.job }));
    expect(decision).toEqual({ allowed: false, reason: "not_a_member" });
  });
});

describe("identity links (ID1)", () => {
  it("links the provider and subject to the new user when the role is chosen", async () => {
    const t = make();
    await t.withIdentity(alice).mutation(api.identity.session.chooseRole, { role: "candidate" });
    const [links, users] = await t.run(async (ctx) => [await ctx.db.query("identities").collect(), await ctx.db.query("users").collect()] as const);
    expect(users).toHaveLength(1);
    expect(links).toEqual([expect.objectContaining({ provider: "stand-in", subject: "user_alice", tokenIdentifier: `${STAND_IN_ISSUER}|user_alice`, userId: users[0]?._id })]);
  });

  it("treats a token from an issuer this deployment does not trust as anonymous, even if a link exists for it", async () => {
    const t = make();
    const stranger = { subject: "user_alice", issuer: "https://issuer.test" };
    await t.run(async (ctx) => {
      // A candidate: an employer account would also be refused for having no recorded sign-in session (AC1), which
      // would hide whether the issuer itself was refused.
      const userId = await ctx.db.insert("users", { role: "candidate", createdAt: 1 });
      await ctx.db.insert("identities", { provider: "stand-in", subject: "user_alice", tokenIdentifier: "https://issuer.test|user_alice", userId, createdAt: 1 });
    });
    expect(await t.withIdentity(stranger).query(api.identity.session.current, {})).toEqual({ state: "anonymous" });
    await expect(t.withIdentity(stranger).mutation(api.identity.session.chooseRole, { role: "candidate" })).rejects.toThrow(/not_authenticated/);
  });

  it("treats a stand-in token as anonymous once the deployment no longer allows the stand-in", async () => {
    const t = make();
    await t.withIdentity(alice).mutation(api.identity.session.chooseRole, { role: "recruiter" });
    vi.stubEnv("TRUTHBOARD_STAND_IN_JWKS", "");
    expect(await t.withIdentity(alice).query(api.identity.session.current, {})).toEqual({ state: "anonymous" });
    expect(await t.withIdentity(alice).run((ctx) => authorize(ctx, { op: "candidate.self" }))).toEqual({ allowed: false, reason: "not_authenticated" });
    const bobChooses = await t.withIdentity(bob).mutation(api.identity.session.chooseRole, { role: "candidate" }).then(() => "ok", (e) => String(e.data ?? e.message));
    expect(bobChooses).toMatch(/not_authenticated/);
  });

  it("treats a stand-in token as anonymous beside a production Clerk issuer", async () => {
    const t = make();
    await t.withIdentity(alice).mutation(api.identity.session.chooseRole, { role: "recruiter" });
    vi.stubEnv("CLERK_JWT_ISSUER_DOMAIN", "https://clerk.truthboard.example");
    expect(await t.withIdentity(alice).query(api.identity.session.current, {})).toEqual({ state: "anonymous" });
  });

  it("reaches the same user however the provider's issuer is spelled, so role choice cannot create a second user", async () => {
    vi.stubEnv("CLERK_JWT_ISSUER_DOMAIN", "https://clerk.truthboard.example");
    const t = make();
    const plain = t.withIdentity({ subject: "user_2abc", issuer: "https://clerk.truthboard.example" });
    const slashed = t.withIdentity({ subject: "user_2abc", issuer: "https://clerk.truthboard.example/" });
    await plain.mutation(api.identity.session.chooseRole, { role: "candidate" });
    expect(await slashed.query(api.identity.session.current, {})).toEqual({ state: "ready", role: "candidate", sessionType: "candidate-web" });
    await expect(slashed.mutation(api.identity.session.chooseRole, { role: "recruiter" })).rejects.toThrow(/role_already_set/);
    const [users, links] = await t.run(async (ctx) => [await ctx.db.query("users").collect(), await ctx.db.query("identities").collect()] as const);
    expect(users).toHaveLength(1);
    expect(links).toEqual([expect.objectContaining({ provider: "clerk", subject: "user_2abc" })]);
  });

  it("keeps the same subject from different providers apart", async () => {
    vi.stubEnv("CLERK_JWT_ISSUER_DOMAIN", "https://example-app-12.clerk.accounts.dev");
    const t = make();
    await t.withIdentity(alice).mutation(api.identity.session.chooseRole, { role: "candidate" });
    const clerkAlice = t.withIdentity({ subject: "user_alice", issuer: "https://example-app-12.clerk.accounts.dev" });
    expect(await clerkAlice.query(api.identity.session.current, {})).toEqual({ state: "needs-role" });
  });

  it("fails closed when two links exist for one provider and subject", async () => {
    const t = make();
    await t.withIdentity(alice).mutation(api.identity.session.chooseRole, { role: "candidate" });
    await t.run(async (ctx) => {
      const userId = await ctx.db.insert("users", { role: "recruiter", createdAt: 2 });
      await ctx.db.insert("identities", { provider: "stand-in", subject: "user_alice", tokenIdentifier: `${STAND_IN_ISSUER}/|user_alice`, userId, createdAt: 2 });
    });
    const outcome = await t.withIdentity(alice).query(api.identity.session.current, {}).then((r) => r, () => "refused");
    expect(outcome).toBe("refused");
    await expect(t.withIdentity(alice).mutation(api.identity.session.chooseRole, { role: "recruiter" })).rejects.toThrow();
  });

  it("fails closed when a link points at a user that does not exist", async () => {
    const t = make();
    await t.withIdentity(alice).mutation(api.identity.session.chooseRole, { role: "recruiter" });
    await t.run(async (ctx) => {
      const user = await ctx.db.query("users").first();
      if (user) await ctx.db.delete(user._id);
    });
    expect(await t.withIdentity(alice).query(api.identity.session.current, {})).toEqual({ state: "anonymous" });
    await expect(t.withIdentity(alice).mutation(api.identity.session.chooseRole, { role: "candidate" })).rejects.toThrow(/not_authenticated/);
  });
});
