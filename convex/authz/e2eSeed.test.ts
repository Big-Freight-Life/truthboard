import { assistantDefaults } from "@truthboard/core";
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import { REAL_ISSUER_ENV as ISSUER_ENV, STAND_IN_ISSUER } from "../identity/authProviders";
import schema from "../schema";
import { modules } from "../test.setup";
import { isLoopbackUrl } from "./e2eSeed";
import { maintenanceOn } from "./instance";

const seed = (t: ReturnType<typeof convexTest>, subject = "e2e-candidate") =>
  t.mutation(internal.authz.e2eSeed.seedCandidate, { subject, scenario: "default" });
const outcome = (p: Promise<unknown>) => p.then(() => "ok", (e: unknown) => String((e as Error).message));
const counts = (t: ReturnType<typeof convexTest>) =>
  t.run(async (ctx) => ({ users: (await ctx.db.query("users").collect()).length, links: (await ctx.db.query("identities").collect()).length }));

describe("e2e seed guard", () => {
  afterEach(() => vi.unstubAllEnvs());
  it("treats only loopback deployment URLs as local", () => {
    expect(isLoopbackUrl("http://127.0.0.1:3210")).toBe(true);
    expect(isLoopbackUrl("http://localhost:3210")).toBe(true);
    for (const bad of [undefined, "", "garbage", "https://happy-animal-123.convex.cloud", "http://127.0.0.1.evil.example"]) {
      expect(isLoopbackUrl(bad), String(bad)).toBe(false);
    }
  });
});

describe("e2e seed: the seeded candidate is a stand-in identity like any other", () => {
  beforeEach(() => {
    vi.stubEnv("TRUTHBOARD_E2E_SEED", "1");
    vi.stubEnv("CONVEX_CLOUD_URL", "http://127.0.0.1:3210");
  });
  afterEach(() => vi.unstubAllEnvs());

  it("creates the user with a stand-in identity link that the session resolves to a candidate", async () => {
    const t = convexTest(schema, modules);
    const { userId } = await seed(t);
    const links = await t.run((ctx) => ctx.db.query("identities").collect());
    expect(links).toEqual([expect.objectContaining({ provider: "stand-in", subject: "e2e-candidate", tokenIdentifier: `${STAND_IN_ISSUER}|e2e-candidate`, userId })]);
    const as = t.withIdentity({ subject: "e2e-candidate", issuer: STAND_IN_ISSUER });
    expect(await as.query(api.identity.session.current, {})).toEqual({ state: "ready", role: "candidate", sessionType: "candidate-web" });
  });

  it("reuses the same user and link when seeded again", async () => {
    const t = convexTest(schema, modules);
    const first = await seed(t);
    const second = await seed(t);
    expect(second.userId).toBe(first.userId);
    expect(await counts(t)).toEqual({ users: 1, links: 1 });
  });

  it("reuses a candidate who signed in and chose a role, instead of making a second user", async () => {
    const t = convexTest(schema, modules);
    await t.withIdentity({ subject: "e2e-candidate", issuer: STAND_IN_ISSUER }).mutation(api.identity.session.chooseRole, { role: "candidate" });
    await seed(t);
    expect(await counts(t)).toEqual({ users: 1, links: 1 });
  });

  it("refuses, writing nothing, when a link points at a missing user", async () => {
    const t = convexTest(schema, modules);
    await seed(t);
    await t.run(async (ctx) => {
      const user = await ctx.db.query("users").first();
      if (user) await ctx.db.delete(user._id);
    });
    expect(await outcome(seed(t))).toMatch(/seeded identity has no user/);
    expect(await counts(t)).toEqual({ users: 0, links: 1 });
  });

  it("keeps every gate: opt-in flag, no real issuer, stand-in allowed, loopback deployment", async () => {
    const cases: Array<[string, () => void, RegExp]> = [
      ["no opt-in", () => vi.stubEnv("TRUTHBOARD_E2E_SEED", ""), /not enabled/],
      // Any configured issuer other than the stand-in's counts as real (development instances included; see
      // realIssuerConfigured in convex/identity/authProviders.test.ts). The variable name comes from the identity layer.
      ["real issuer", () => vi.stubEnv(ISSUER_ENV, "https://auth.truthboard.example"), /real issuer/],
      ["another real issuer", () => vi.stubEnv(ISSUER_ENV, "https://example-app-12.accounts.example"), /real issuer/],
      ["stand-in disabled", () => vi.stubEnv("TRUTHBOARD_STAND_IN_JWKS", ""), /stand-in/],
      ["cloud deployment", () => vi.stubEnv("CONVEX_CLOUD_URL", "https://happy-animal-123.convex.cloud"), /non-local/],
    ];
    for (const [name, arrange, expected] of cases) {
      vi.unstubAllEnvs();
      vi.stubEnv("TRUTHBOARD_E2E_SEED", "1");
      vi.stubEnv("CONVEX_CLOUD_URL", "http://127.0.0.1:3210");
      arrange();
      const t = convexTest(schema, modules);
      expect(await outcome(seed(t)), name).toMatch(expected);
      expect(await counts(t), name).toEqual({ users: 0, links: 0 });
    }
  });
});

describe("e2e seed: C4 account state", () => {
  beforeEach(() => {
    vi.stubEnv("TRUTHBOARD_E2E_SEED", "1");
    vi.stubEnv("CONVEX_CLOUD_URL", "http://127.0.0.1:3210");
  });
  afterEach(() => vi.unstubAllEnvs());
  const me = (t: ReturnType<typeof convexTest>) => t.withIdentity({ subject: "e2e-candidate", issuer: STAND_IN_ISSUER });
  const run = (t: ReturnType<typeof convexTest>, scenario: "default" | "new" | "activity") =>
    t.mutation(internal.authz.e2eSeed.seedCandidate, { subject: "e2e-candidate", scenario });

  it("seeds an onboarded candidate by default and a not-yet-onboarded one for `new`", async () => {
    const t = convexTest(schema, modules);
    await run(t, "default");
    expect(await me(t).query(api.candidate.account.status, {})).toMatchObject({ onboarded: true, visibleToEmployers: true });
    await run(t, "new");
    expect(await me(t).query(api.candidate.account.status, {})).toMatchObject({ onboarded: false, visibleToEmployers: false, profile: null, consent: null });
  });

  it("clears blocks, requests, notification choices and consent history on every seed", async () => {
    const t = convexTest(schema, modules);
    await run(t, "default");
    await me(t).mutation(api.candidate.blocks.blockName, { name: "Acme" });
    await me(t).mutation(api.candidate.requests.create, { type: "review", detail: "Please review my evidence." });
    await me(t).mutation(api.candidate.notifications.save, { prefs: { updates: { app: false, email: false }, replies: { app: true, email: true }, policy: { app: true, email: false }, invites: { app: true, email: true } } });
    await run(t, "default");
    expect((await me(t).query(api.candidate.blocks.list, {})).names).toEqual([]);
    expect(await me(t).query(api.candidate.requests.list, {})).toEqual([]);
    expect((await me(t).query(api.candidate.notifications.get, {})).updates).toEqual({ app: true, email: true });
    expect(await me(t).query(api.candidate.account.consentHistory, {})).toEqual([]);
  });

  it("gives the `activity` candidate an access entry from a seeded company they can block", async () => {
    const t = convexTest(schema, modules);
    await run(t, "activity");
    const log = await me(t).query(api.candidate.activity.accessLog, {});
    expect(log).toEqual([expect.objectContaining({ companyName: "Northwind Analytics", blocked: false })]);
    await me(t).mutation(api.candidate.blocks.blockCompany, { companyId: log[0]!.companyId! });
    expect((await me(t).query(api.candidate.activity.accessLog, {}))[0]!.blocked).toBe(true);
  });

  it("(SC1) seeding `activity` again finds the seeded company through its name key instead of adding another", async () => {
    const t = convexTest(schema, modules);
    await run(t, "activity");
    await run(t, "activity");
    const companies = await t.run((ctx) => ctx.db.query("companies").withIndex("by_creation_time").collect());
    expect(companies.map((c) => [c.name, c.nameKey])).toEqual([["Northwind Analytics", expect.any(String)]]);
    const log = await me(t).query(api.candidate.activity.accessLog, {});
    expect(new Set(log.map((entry) => entry.companyId)).size).toBe(1);
  });
});

describe("e2e seed: J1 company fixtures", () => {
  beforeEach(() => {
    vi.stubEnv("TRUTHBOARD_E2E_SEED", "1");
    vi.stubEnv("CONVEX_CLOUD_URL", "http://127.0.0.1:3210");
  });
  afterEach(() => vi.unstubAllEnvs());
  const seedCompany = (t: ReturnType<typeof convexTest>, scenario: "newcomer" | "admin" | "needs-info" | "invitee" | "unverified" | "approved" | "member", subject = "e2e-admin") =>
    t.mutation(internal.authz.e2eSeed.seedCompany, { subject, email: `sam@larkspur.example`, domain: "larkspur.example", scenario });
  // (AC1) The web server registers each employer session on first use (`identity.session.begin`); so do these.
  const signedIn = async (t: ReturnType<typeof convexTest>, subject = "e2e-admin") => {
    const as = t.withIdentity({ subject, issuer: STAND_IN_ISSUER, email: "sam@larkspur.example", emailVerified: true, sid: `sess_${subject}`, sat: Math.floor(Date.now() / 1000) - 1 });
    await as.mutation(api.identity.session.begin, { device: "Chrome on macOS" });
    return as;
  };
  const homeOf = async (t: ReturnType<typeof convexTest>, subject = "e2e-admin") => (await signedIn(t, subject)).query(api.employer.company.home, {});

  it("seeds an approved, submitted company with no industry, size or state (as a company from before those fields)", async () => {
    const t = convexTest(schema, modules);
    await seedCompany(t, "approved");
    const admin = await homeOf(t);
    if (admin.state !== "admin") throw new Error("expected admin");
    expect(admin.company).toMatchObject({ status: "approved", verified: true, industry: null, size: null, state: null, submittedAt: expect.any(Number) });
  });

  it("seeds an Admin the company page reads like any other, and a newcomer again on the next run", async () => {
    const t = convexTest(schema, modules);
    await seedCompany(t, "admin");
    const admin = await homeOf(t);
    expect(admin.state).toBe("admin");
    if (admin.state !== "admin") return;
    expect(admin.company).toMatchObject({ name: "Larkspur Labs", verified: true, status: "unreviewed", hasPublishedJob: true });
    expect(admin.team.invitations).toHaveLength(1);
    await seedCompany(t, "newcomer");
    expect(await homeOf(t)).toMatchObject({ state: "none", canCreate: true, invitations: [] });
    expect(await t.run((ctx) => ctx.db.query("companies").collect())).toEqual([]);
  });

  it("gives the invitee one pending invitation they can see, and the needs-info Admin the operator's question", async () => {
    const t = convexTest(schema, modules);
    await seedCompany(t, "invitee");
    expect(await homeOf(t)).toMatchObject({ state: "none", invitations: [expect.objectContaining({ companyName: "Harbor Freight Labs", role: "hiring_manager" })] });
    await seedCompany(t, "needs-info");
    const home = await homeOf(t);
    expect(home).toMatchObject({ state: "admin", company: { status: "needs-info" } });
  });

  it("(WS1) seeds a Recruiter of the company, whom the gate denies Admin", async () => {
    const t = convexTest(schema, modules);
    await seedCompany(t, "member");
    expect(await homeOf(t)).toMatchObject({ state: "member", companyName: "Larkspur Labs", role: "recruiter" });
    const as = await signedIn(t);
    expect((await as.query(api.workspace.shell.gate, { area: "recruiter", page: "company" })).decision).toEqual({ kind: "access-denied", need: "Admin", as: "recruiter", back: "/recruiter" });
    expect(await t.run((ctx) => ctx.db.query("invitations").collect())).toEqual([]);
  });

  it("(WS1) starts the seeded recruiter with Getting started shown again", async () => {
    const t = convexTest(schema, modules);
    await seedCompany(t, "admin");
    const as = await signedIn(t);
    await as.mutation(api.workspace.shell.setGettingStarted, { dismissed: true });
    expect(await homeOf(t)).toMatchObject({ gettingStarted: { dismissed: true } });
    await seedCompany(t, "admin");
    expect(await homeOf(t)).toMatchObject({ gettingStarted: { dismissed: false } });
    expect(await t.run((ctx) => ctx.db.query("userPrefs").collect())).toEqual([]);
  });

  it("(AC1) seeds the recruiter's sign-in methods and another session, and a fresh company seed clears Your account", async () => {
    const t = convexTest(schema, modules);
    await seedCompany(t, "admin");
    const seedSecurity = { subject: "e2e-admin", twoStep: true, google: true, passkeys: [{ id: "pk_e2e", name: "Work laptop" }], otherSession: true };
    await t.mutation(internal.authz.e2eSeed.seedAccountSecurity, seedSecurity);
    const as = await signedIn(t);
    await as.mutation(api.employer.account.saveName, { name: "Sam Rivera" });
    const home = await as.query(api.employer.account.home, {});
    expect(home.methods).toMatchObject({ twoStep: true, google: true, passkeys: [{ id: "pk_e2e", name: "Work laptop" }] });
    expect(home.sessions.map((s) => s.device).sort()).toEqual(["Chrome on macOS", "Safari on iPhone"]);
    await seedCompany(t, "admin");
    const fresh = await (await signedIn(t)).query(api.employer.account.home, {});
    expect(fresh).toMatchObject({ name: null, methods: { twoStep: false, google: false, passkeys: [] }, log: [] });
    vi.stubEnv("CONVEX_CLOUD_URL", "https://happy-animal-123.convex.cloud");
    expect(await outcome(t.mutation(internal.authz.e2eSeed.seedAccountSecurity, seedSecurity))).toMatch(/non-local/);
  });

  it("(Q1) adds a hiring manager teammate to the seeded company, whose requests a reseed removes", async () => {
    const t = convexTest(schema, modules);
    await seedCompany(t, "approved");
    const seedMate = () => t.mutation(internal.authz.e2eSeed.seedTeammate, { subject: "e2e-manager", email: "casey@larkspur.example", domain: "larkspur.example", role: "hiring_manager" });
    await seedMate();
    // (AC1) An employer session is recorded before it is used, as the workspace gate asks the web server to.
    const manager = await signedIn(t, "e2e-manager");
    const home = await manager.query(api.employer.requests.home, {});
    if (home.state !== "author") throw new Error("expected the author view");
    const res = await manager.mutation(api.employer.requests.create, { companyId: home.companyId, title: "Dock Planner" });
    expect(res.ok).toBe(true);
    expect((await t.run((ctx) => ctx.db.query("jobRequestHistory").collect())).length).toBe(1);
    await seedCompany(t, "approved");
    expect(await t.run((ctx) => ctx.db.query("jobRequests").collect())).toEqual([]);
    expect(await t.run((ctx) => ctx.db.query("jobRequestHistory").collect())).toEqual([]);
    // Seeding the teammate again joins the new company only.
    await seedMate();
    expect((await manager.query(api.employer.requests.home, {})).state).toBe("author");
    expect(await outcome(t.mutation(internal.authz.e2eSeed.seedTeammate, { subject: "e2e-x", email: "x@nowhere.example", domain: "nowhere.example", role: "admin" }))).toMatch(/seed the company first/);
    vi.stubEnv("TRUTHBOARD_E2E_SEED", "0");
    expect(await outcome(seedMate())).toMatch(/not enabled/);
  });

  it("refuses to make a recruiter out of a seeded candidate's identity, and keeps every gate", async () => {
    const t = convexTest(schema, modules);
    await seed(t, "e2e-shared");
    expect(await outcome(seedCompany(t, "admin", "e2e-shared"))).toMatch(/another role/);
    vi.stubEnv("CONVEX_CLOUD_URL", "https://happy-animal-123.convex.cloud");
    expect(await outcome(seedCompany(t, "admin"))).toMatch(/non-local/);
    vi.stubEnv("CONVEX_CLOUD_URL", "http://127.0.0.1:3210");
    vi.stubEnv("TRUTHBOARD_E2E_SEED", "0");
    expect(await outcome(seedCompany(t, "admin"))).toMatch(/not enabled/);
  });
});

describe("e2e seed: IN1 operator", () => {
  beforeEach(() => {
    vi.stubEnv("TRUTHBOARD_E2E_SEED", "1");
    vi.stubEnv("CONVEX_CLOUD_URL", "http://127.0.0.1:3210");
  });
  afterEach(() => vi.unstubAllEnvs());
  const seedOperator = (t: ReturnType<typeof convexTest>, subject = "e2e-operator") => t.mutation(internal.authz.e2eSeed.seedOperator, { subject });
  const companies = (t: ReturnType<typeof convexTest>) => t.run(async (ctx) => (await ctx.db.query("companies").collect()).map((c) => c.name));

  it("seeds an operator the session resolves, and two fixture companies once; the instance setting is never touched", async () => {
    const t = convexTest(schema, modules);
    await seedOperator(t);
    await seedOperator(t);
    expect(await companies(t)).toEqual(["Instance Fixture One", "Instance Fixture Two"]);
    expect(await t.run((ctx) => ctx.db.query("instanceSettings").collect())).toEqual([]);
    const settings = await t.withIdentity({ subject: "e2e-operator", issuer: STAND_IN_ISSUER }).mutation(api.instance.settings.read, {});
    expect(settings).toMatchObject({ mode: "multiple", blocked: "too_many_companies", companyCount: 2 });
  });

  it("refuses an identity seeded with another role, and every gate holds", async () => {
    const t = convexTest(schema, modules);
    await seed(t, "e2e-shared");
    expect(await outcome(seedOperator(t, "e2e-shared"))).toMatch(/another role/);
    vi.stubEnv("TRUTHBOARD_E2E_SEED", "0");
    const fresh = convexTest(schema, modules);
    expect(await outcome(seedOperator(fresh))).toMatch(/not enabled/);
    vi.stubEnv("TRUTHBOARD_E2E_SEED", "1");
    vi.stubEnv("CONVEX_CLOUD_URL", "https://happy-animal-123.convex.cloud");
    expect(await outcome(seedOperator(fresh))).toMatch(/non-local/);
    expect(await counts(fresh)).toEqual({ users: 0, links: 0 });
  });

  it("(switch-to-single e2e) isolates Instance Fixture One by rejecting the rest, and restores exactly what it changed", async () => {
    const t = convexTest(schema, modules);
    await seedOperator(t);
    const base = { website: "", revealQuota: 5 };
    const ids = await t.run(async (ctx) => ({
      waiting: await ctx.db.insert("companies", { ...base, name: "Waiting", nameKey: "waiting", domainVerified: false, status: "unreviewed" }),
      asked: await ctx.db.insert("companies", { ...base, name: "Asked", nameKey: "asked", domainVerified: true, status: "needs-info" }),
      paused: await ctx.db.insert("companies", { ...base, name: "Paused", nameKey: "paused", domainVerified: true, status: "suspended" }),
      gone: await ctx.db.insert("companies", { ...base, name: "Gone", nameKey: "gone", domainVerified: true, status: "rejected" }),
    }));
    const statuses = () => t.run(async (ctx) => Object.fromEntries((await ctx.db.query("companies").collect()).map((c) => [c.name, c.status])));
    const { changed } = await t.mutation(internal.authz.e2eSeed.isolateInstanceFixture, {});
    expect(changed).toHaveLength(4);
    expect(await statuses()).toEqual({ "Instance Fixture One": "approved", "Instance Fixture Two": "rejected", Waiting: "rejected", Asked: "rejected", Paused: "rejected", Gone: "rejected" });
    const operator = t.withIdentity({ subject: "e2e-operator", issuer: STAND_IN_ISSUER });
    expect(await operator.mutation(api.instance.settings.read, {})).toMatchObject({ blocked: null, companyCount: 1 });
    expect(await t.run((ctx) => ctx.db.query("instanceSettings").collect())).toEqual([]);
    // A company changed since (here approved) is left as it is now.
    await t.run((ctx) => ctx.db.patch(ids.waiting, { status: "approved" }));
    expect(await t.mutation(internal.authz.e2eSeed.restoreCompanies, { changed })).toEqual({ restored: 3 });
    expect(await statuses()).toEqual({ "Instance Fixture One": "approved", "Instance Fixture Two": "approved", Waiting: "approved", Asked: "needs-info", Paused: "suspended", Gone: "rejected" });
    expect(ids.gone).toBeDefined();
    vi.stubEnv("TRUTHBOARD_E2E_SEED", "0");
    expect(await outcome(t.mutation(internal.authz.e2eSeed.isolateInstanceFixture, {}))).toMatch(/not enabled/);
    expect(await outcome(t.mutation(internal.authz.e2eSeed.restoreCompanies, { changed }))).toMatch(/not enabled/);
  });

  it("(switch-to-single e2e) puts a single-company setting back to multiple, unaudited, and only behind the gates", async () => {
    const t = convexTest(schema, modules);
    await seedOperator(t);
    const reset = () => t.mutation(internal.authz.e2eSeed.resetInstanceToMultiple, {});
    expect(await reset()).toEqual({ changed: false });
    expect(await t.run((ctx) => ctx.db.query("instanceSettings").collect())).toEqual([]);
    const fixture = await t.run(async (ctx) => (await ctx.db.query("companies").collect())[0]!._id);
    await t.run((ctx) => ctx.db.insert("instanceSettings", { mode: "single", companyId: fixture }));
    const auditBefore = await t.run(async (ctx) => (await ctx.db.query("auditLog").collect()).length);
    expect(await reset()).toEqual({ changed: true });
    const [row] = await t.run((ctx) => ctx.db.query("instanceSettings").collect());
    expect(row).toMatchObject({ mode: "multiple" });
    expect(row!.companyId).toBeUndefined();
    expect(await t.run(async (ctx) => (await ctx.db.query("auditLog").collect()).length)).toBe(auditBefore);
    expect(await reset()).toEqual({ changed: false });
    vi.stubEnv("TRUTHBOARD_E2E_SEED", "0");
    expect(await outcome(reset())).toMatch(/not enabled/);
  });
});

describe("e2e seed: WS1 maintenance cleanup", () => {
  beforeEach(() => {
    vi.stubEnv("TRUTHBOARD_E2E_SEED", "1");
    vi.stubEnv("CONVEX_CLOUD_URL", "http://127.0.0.1:3210");
  });
  afterEach(() => vi.unstubAllEnvs());
  const end = (t: ReturnType<typeof convexTest>) => t.mutation(internal.authz.e2eSeed.endMaintenance, {});

  it("ends maintenance left on, keeps the mode, writes no audit entry, and is a no-op otherwise", async () => {
    const t = convexTest(schema, modules);
    expect(await end(t)).toEqual({ changed: false });
    await t.run((ctx) => ctx.db.insert("instanceSettings", { mode: "single", maintenance: true, updatedAt: 1 }));
    expect(await end(t)).toEqual({ changed: true });
    const rows = await t.run((ctx) => ctx.db.query("instanceSettings").collect());
    expect(rows).toEqual([expect.objectContaining({ mode: "single", maintenance: false })]);
    expect(await end(t)).toEqual({ changed: false });
    expect(await t.run((ctx) => ctx.db.query("auditLog").collect())).toEqual([]);
  });

  it("clears duplicate settings rows (which hold maintenance on), keeping the oldest row and its mode", async () => {
    const t = convexTest(schema, modules);
    await t.run(async (ctx) => {
      await ctx.db.insert("instanceSettings", { mode: "single", maintenance: false, updatedAt: 1 });
      await ctx.db.insert("instanceSettings", { mode: "multiple", maintenance: false, updatedAt: 2 });
      await ctx.db.insert("instanceSettings", { mode: "multiple", maintenance: true, updatedAt: 3 });
    });
    expect(await t.run((ctx) => maintenanceOn(ctx))).toBe(true);
    expect(await end(t)).toEqual({ changed: true });
    const rows = await t.run((ctx) => ctx.db.query("instanceSettings").collect());
    expect(rows).toEqual([expect.objectContaining({ mode: "single", maintenance: false, updatedAt: 1 })]);
    expect(await t.run((ctx) => maintenanceOn(ctx))).toBe(false);
    expect(await end(t)).toEqual({ changed: false });
  });

  it("ends maintenance on the oldest row when a duplicate is cleared too", async () => {
    const t = convexTest(schema, modules);
    const oldest = await t.run(async (ctx) => {
      const id = await ctx.db.insert("instanceSettings", { mode: "multiple", maintenance: true, updatedAt: 1 });
      await ctx.db.insert("instanceSettings", { mode: "single", maintenance: false, updatedAt: 2 });
      return id;
    });
    expect(await end(t)).toEqual({ changed: true });
    const rows = await t.run((ctx) => ctx.db.query("instanceSettings").collect());
    expect(rows).toEqual([expect.objectContaining({ _id: oldest, mode: "multiple", maintenance: false })]);
    expect(await t.run((ctx) => ctx.db.query("auditLog").collect())).toEqual([]);
  });

  it("refuses without every seed gate", async () => {
    const t = convexTest(schema, modules);
    await t.run((ctx) => ctx.db.insert("instanceSettings", { mode: "multiple", maintenance: true, updatedAt: 1 }));
    vi.stubEnv("TRUTHBOARD_E2E_SEED", "0");
    expect(await outcome(end(t))).toMatch(/not enabled/);
    vi.stubEnv("TRUTHBOARD_E2E_SEED", "1");
    vi.stubEnv("CONVEX_CLOUD_URL", "https://happy-animal-123.convex.cloud");
    expect(await outcome(end(t))).toMatch(/non-local/);
    expect(await t.run((ctx) => ctx.db.query("instanceSettings").collect())).toEqual([expect.objectContaining({ maintenance: true })]);
  });
});

describe("e2e seed: JM1 Judgment model cleanup", () => {
  beforeEach(() => {
    vi.stubEnv("TRUTHBOARD_E2E_SEED", "1");
    vi.stubEnv("CONVEX_CLOUD_URL", "http://127.0.0.1:3210");
  });
  afterEach(() => vi.unstubAllEnvs());

  it("removes the settings, every question set and every example, only behind the gates", async () => {
    const t = convexTest(schema, modules);
    const clear = () => t.mutation(internal.authz.e2eSeed.clearJudgment, {});
    expect(await clear()).toEqual({ removed: 0 });
    await t.run(async (ctx) => {
      const user = await ctx.db.insert("users", { role: "operator", createdAt: 1 });
      await ctx.db.insert("judgmentConfig", { provider: "jev", model: "jev-1.14.0", yes: 0.8, no: 0.2, dailyCap: 1, monthlyBudget: 1, updatedBy: user, updatedAt: 1 });
      const questions = { excerptSupportsClaim: "a?", ageWording: "a?", contradiction: "a?", vagueRequirement: "a?", missingPayRange: "a?", evidencePresent: "a?", rubricRating: "a?", recommendsAction: "a?", judgesPerson: "a?", ranksPerson: "a?", namesProtectedCharacteristic: "a?" };
      for (const status of ["draft", "live", "archived"] as const) await ctx.db.insert("questionSets", { status, version: 2, questions, anchors: [], createdBy: user, createdAt: 1, updatedAt: 1 });
      await ctx.db.insert("evaluationCases", { question: "ranksPerson", input: "Synthetic line here.", expect: "no", synthetic: true, createdBy: user, createdAt: 1, updatedAt: 1 });
    });
    vi.stubEnv("CONVEX_CLOUD_URL", "https://happy-animal-123.convex.cloud");
    expect(await outcome(clear())).toMatch(/non-local/);
    vi.stubEnv("CONVEX_CLOUD_URL", "http://127.0.0.1:3210");
    vi.stubEnv("TRUTHBOARD_E2E_SEED", "0");
    expect(await outcome(clear())).toMatch(/not enabled/);
    vi.stubEnv("TRUTHBOARD_E2E_SEED", "1");
    expect(await clear()).toEqual({ removed: 5 });
    expect(await t.run(async (ctx) => [...(await ctx.db.query("judgmentConfig").collect()), ...(await ctx.db.query("questionSets").collect()), ...(await ctx.db.query("evaluationCases").collect())])).toEqual([]);
  });

  it("(AG1) removes every Agent row, only behind the gates", async () => {
    const t = convexTest(schema, modules);
    const clear = () => t.mutation(internal.authz.e2eSeed.clearAgent, {});
    expect(await clear()).toEqual({ removed: 0 });
    await t.run(async (ctx) => {
      const user = await ctx.db.insert("users", { role: "operator", createdAt: 1 });
      const config = assistantDefaults("gather");
      await ctx.db.insert("assistants", { kind: "gather", liveVersion: 2, on: true, checks: {}, reviewMonths: null, updatedBy: user, updatedAt: 1 });
      await ctx.db.insert("assistantVersions", { assistant: "gather", version: 2, config, tests: [], changeNote: "Note.", rolledBackFrom: null, publishedBy: user, publishedAt: 1 });
      await ctx.db.insert("assistantDrafts", { assistant: "gather", config, updatedBy: user, updatedAt: 1 });
      await ctx.db.insert("assistantTests", { assistant: "gather", name: "A test", input: "Some input.", expect: ["hasOutput"], createdBy: user, createdAt: 1 });
      await ctx.db.insert("agentSources", { sources: { repos: true }, updatedBy: user, updatedAt: 1 });
      await ctx.db.insert("agentLimits", { limits: { pages: 20 }, updatedBy: user, updatedAt: 1 });
      await ctx.db.insert("assistantRuns", { assistant: "gather", status: "done", sourcesRead: 1, excerptsSuggested: 1, heldCount: 0, guard: null, maskedOutput: null, createdAt: 1 });
    });
    vi.stubEnv("CONVEX_CLOUD_URL", "https://happy-animal-123.convex.cloud");
    expect(await outcome(clear())).toMatch(/non-local/);
    vi.stubEnv("CONVEX_CLOUD_URL", "http://127.0.0.1:3210");
    vi.stubEnv("TRUTHBOARD_E2E_SEED", "0");
    expect(await outcome(clear())).toMatch(/not enabled/);
    vi.stubEnv("TRUTHBOARD_E2E_SEED", "1");
    expect(await clear()).toEqual({ removed: 7 });
    expect(await clear()).toEqual({ removed: 0 });
  });
});
