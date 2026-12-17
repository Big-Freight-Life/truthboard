import { WORKSPACE_AREAS } from "@truthboard/core";
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api } from "../_generated/api";
import schema from "../schema";
import { modules } from "../test.setup";
import { HOME_QUEUE_LIMIT, MEMBERSHIP_SCAN } from "./workspace";
import { insertUser, who } from "./world.test-helper";

/**
 * WS1: the workspace shell (build plan WS1; prototype system.js and its tests in prototype/test.mjs).
 *  - the gate runs on the server before any workspace page renders: Access denied comes from it, never from a hidden link;
 *  - maintenance covers every candidate and employer page; the operator workspace stays reachable to end it;
 *  - Operator Home counts only the queues that exist, and never candidate rows;
 *  - Getting started is read from the company's real state; dismissing it is saved for that Admin.
 */
type Status = "unreviewed" | "approved" | "rejected" | "needs-info" | "suspended";
async function buildShellWorld() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const company = await ctx.db.insert("companies", { name: "Acme", nameKey: "acme", domain: "acme.example", website: "https://acme.example", domainVerified: true, status: "approved", revealQuota: 5, submittedAt: 1 });
    const user = (name: string, role: "candidate" | "recruiter" | "operator") => insertUser(ctx, name, role);
    const admin = await user("admin", "recruiter");
    const recruiter = await user("recruiter", "recruiter");
    const manager = await user("manager", "recruiter");
    const viewer = await user("viewer", "recruiter");
    const newcomer = await user("newcomer", "recruiter");
    const candidate = await user("candidate", "candidate");
    const operator = await user("operator", "operator");
    for (const [userId, role] of [[admin, "admin"], [recruiter, "recruiter"], [manager, "hiring_manager"], [viewer, "viewer"]] as const) {
      await ctx.db.insert("memberships", { companyId: company, userId, role, status: "active" });
    }
    return { company, admin, recruiter, manager, viewer, newcomer, candidate, operator };
  });
  return { t, ids };
}
type World = Awaited<ReturnType<typeof buildShellWorld>>;

const as = (w: World, name: string) => w.t.withIdentity(who(name));
const outcome = (promise: Promise<unknown>) => promise.then(() => "ok", (e) => String(e.data ?? e.message));
const gate = (w: World, name: string | null, area: (typeof WORKSPACE_AREAS)[number], page: string) =>
  (name === null ? w.t : as(w, name)).query(api.workspace.shell.gate, { area, page });
const audit = (w: World) => w.t.run((ctx) => ctx.db.query("auditLog").withIndex("by_seq").collect());
const setCompany = (w: World, status: Status) => w.t.run((ctx) => ctx.db.patch(w.ids.company, { status }));
const setMaintenance = (w: World, on: boolean, name = "operator") => as(w, name).mutation(api.instance.settings.setMaintenance, { on });
const putCompany = (w: World, name: string, status: Status, submittedAt?: number) =>
  w.t.run((ctx) => ctx.db.insert("companies", { name, nameKey: name.toLowerCase(), website: "", domainVerified: true, status, revealQuota: 5, ...(submittedAt === undefined ? {} : { submittedAt }) }));
const DAY = 86_400_000;

describe("the workspace gate, on the server", () => {
  it("opens each account's own workspace and names it for the shell", async () => {
    const w = await buildShellWorld();
    expect(await gate(w, "admin", "recruiter", "company")).toEqual({
      decision: { kind: "open" }, account: { as: "admin", workspaces: ["recruiter"] }, companyName: null,
    });
    expect(await gate(w, "recruiter", "recruiter", "jobs")).toMatchObject({ decision: { kind: "open" }, account: { as: "recruiter", workspaces: ["recruiter"] } });
    expect(await gate(w, "manager", "manager", "minbox")).toMatchObject({ decision: { kind: "open" }, account: { as: "hiring manager", workspaces: ["manager"] } });
    expect(await gate(w, "candidate", "candidate", "home")).toMatchObject({ decision: { kind: "open" }, account: { as: "candidate", workspaces: ["candidate"] } });
    expect(await gate(w, "operator", "operator", "home")).toMatchObject({ decision: { kind: "open" }, account: { as: "operator", workspaces: ["operator"] } });
    expect(await gate(w, "newcomer", "recruiter", "company")).toMatchObject({ decision: { kind: "open" }, account: { as: "recruiter", workspaces: ["recruiter"] } });
  });

  it("denies a Recruiter on Admin and company settings, from the server", async () => {
    const w = await buildShellWorld();
    for (const page of ["company", "rsettings"]) {
      expect(await gate(w, "recruiter", "recruiter", page)).toMatchObject({
        decision: { kind: "access-denied", need: "Admin", as: "recruiter", back: "/recruiter" },
      });
    }
  });

  it("denies every other workspace's address, naming the account's own home", async () => {
    const w = await buildShellWorld();
    expect((await gate(w, "candidate", "operator", "home")).decision).toEqual({ kind: "access-denied", need: "Operator", as: "candidate", back: "/candidate" });
    expect((await gate(w, "admin", "candidate", "home")).decision).toEqual({ kind: "access-denied", need: "Candidate", as: "admin", back: "/recruiter" });
    expect((await gate(w, "operator", "recruiter", "jobs")).decision).toEqual({ kind: "access-denied", need: "Recruiter", as: "operator", back: "/operator" });
    expect((await gate(w, "viewer", "recruiter", "jobs")).decision).toEqual({ kind: "access-denied", need: "Recruiter", as: "viewer", back: null });
    expect((await gate(w, "manager", "recruiter", "review")).decision).toEqual({ kind: "access-denied", need: "Recruiter", as: "hiring manager", back: "/manager/requests" });
  });

  it("ignores a removed membership: the account has no company role any more", async () => {
    const w = await buildShellWorld();
    await w.t.run(async (ctx) => {
      const m = (await ctx.db.query("memberships").withIndex("by_user", (q) => q.eq("userId", w.ids.recruiter)).first())!;
      await ctx.db.patch(m._id, { status: "removed" });
    });
    // No active company: Admin is company setup, which is open to an employer account with no company.
    expect((await gate(w, "recruiter", "recruiter", "company")).decision).toEqual({ kind: "open" });
  });

  it("(AC1) sends a member who doesn't meet the security policy to the policy page, by the session's sign-in email", async () => {
    const w = await buildShellWorld();
    await w.t.run((ctx) => ctx.db.insert("securityPolicies", { companyId: w.ids.company, requireTwoStep: false, sessionHours: 168, domainOnly: true, updatedAt: 1 }));
    const signedIn = (email: string | null) => w.t.withIdentity(email === null ? who("recruiter") : { ...who("recruiter"), email, emailVerified: true });
    const decision = async (email: string | null) => (await signedIn(email).query(api.workspace.shell.gate, { area: "recruiter", page: "jobs" })).decision;
    expect(await decision("rec@acme.example")).toEqual({ kind: "open" });
    expect(await decision("rec@gmail.com")).toEqual({ kind: "policy-not-met" });
    expect(await decision(null)).toEqual({ kind: "policy-not-met" });
    // Two-step required of a Recruiter who hasn't turned it on.
    await w.t.run(async (ctx) => {
      const row = (await ctx.db.query("securityPolicies").first())!;
      await ctx.db.patch(row._id, { requireTwoStep: true, domainOnly: false });
    });
    expect(await decision(null)).toEqual({ kind: "policy-not-met" });
    await w.t.run((ctx) => ctx.db.insert("signInMethods", { userId: w.ids.recruiter, twoStep: true, google: false, passkeys: [], updatedAt: 1 }));
    expect(await decision(null)).toEqual({ kind: "open" });
  });

  it("(AC1) asks the web server to record an employer session Truthboard hasn't seen, before any page opens", async () => {
    const w = await buildShellWorld();
    const unrecorded = { ...who("recruiter"), sid: "sess_not_recorded_yet" };
    expect((await w.t.withIdentity(unrecorded).query(api.workspace.shell.gate, { area: "recruiter", page: "jobs" })).decision).toEqual({ kind: "session-unregistered" });
  });

  it("asks a visitor to sign in, and shows Session expired for a session whose account is gone", async () => {
    const w = await buildShellWorld();
    expect(await gate(w, null, "recruiter", "jobs")).toEqual({ decision: { kind: "sign-in" }, account: null, companyName: null });
    // Signed in, with no role chosen yet: only the candidate workspace's role choice opens.
    expect(await gate(w, "ghost", "recruiter", "jobs")).toEqual({
      decision: { kind: "access-denied", need: "Recruiter", as: null, back: null }, account: { as: null, workspaces: [] }, companyName: null,
    });
    expect((await gate(w, "ghost", "candidate", "home")).decision).toEqual({ kind: "open" });
    // A link whose account is gone: the session ended.
    await w.t.run(async (ctx) => {
      const link = (await ctx.db.query("identities").withIndex("by_provider_subject", (q) => q.eq("provider", "stand-in").eq("subject", "candidate")).unique())!;
      await ctx.db.delete(link.userId);
    });
    expect(await gate(w, "candidate", "candidate", "home")).toEqual({ decision: { kind: "session-expired" }, account: null, companyName: null });
    // The provider reported the account deleted: the session ends.
    await w.t.run((ctx) => ctx.db.insert("webhookEvents", { provider: "stand-in", eventId: "evt_1", type: "user.deleted", subject: "admin", occurredAt: 1, processedAt: 1 }));
    expect((await gate(w, "admin", "recruiter", "company")).decision).toEqual({ kind: "session-expired" });
  });

  it("shows Account suspended on evidence pages of a suspended company, with the company's name, and keeps Admin open", async () => {
    const w = await buildShellWorld();
    await setCompany(w, "suspended");
    expect(await gate(w, "recruiter", "recruiter", "review")).toEqual({
      decision: { kind: "account-suspended" }, account: { as: "recruiter", workspaces: ["recruiter"] }, companyName: "Acme",
    });
    expect((await gate(w, "manager", "manager", "minbox")).decision).toEqual({ kind: "account-suspended" });
    expect((await gate(w, "admin", "recruiter", "company")).decision).toEqual({ kind: "open" });
    expect((await gate(w, "admin", "recruiter", "racct")).decision).toEqual({ kind: "open" });
    // The name is only given with the suspension.
    expect((await gate(w, "admin", "recruiter", "company")).companyName).toBeNull();
  });

  it("never shows Account suspended on a single-company instance", async () => {
    const w = await buildShellWorld();
    await setCompany(w, "suspended");
    await w.t.run((ctx) => ctx.db.insert("instanceSettings", { mode: "single", updatedAt: 1 }));
    expect((await gate(w, "recruiter", "recruiter", "review")).decision).toEqual({ kind: "open" });
  });

  it("refuses an unknown workspace or an overlong page key at the validator", async () => {
    const w = await buildShellWorld();
    expect(await outcome(as(w, "admin").query(api.workspace.shell.gate, { area: "admin" as never, page: "company" }))).toMatch(/Validator|validator|not one of/);
    expect(await outcome(gate(w, "admin", "recruiter", "x".repeat(65)))).toBe("invalid_page");
    expect(await outcome(gate(w, "admin", "recruiter", "Company Settings"))).toBe("invalid_page");
  });

  it("matches the core list of workspaces", () => {
    expect([...WORKSPACE_AREAS]).toEqual(["candidate", "recruiter", "manager", "operator"]);
  });
});

describe("maintenance", () => {
  it("only an operator turns it on or off; everyone else is refused with nothing changed or logged", async () => {
    const w = await buildShellWorld();
    for (const name of ["admin", "candidate", "ghost"]) expect(await outcome(setMaintenance(w, true, name)), name).toBe("forbidden");
    expect(await outcome(w.t.mutation(api.instance.settings.setMaintenance, { on: true }))).toBe("forbidden");
    expect(await w.t.run((ctx) => ctx.db.query("instanceSettings").collect())).toEqual([]);
    expect(await audit(w)).toEqual([]);
  });

  it("covers every candidate and employer page, keeps the operator workspace open, and ends", async () => {
    const w = await buildShellWorld();
    await setMaintenance(w, true);
    expect((await gate(w, "candidate", "candidate", "home")).decision).toEqual({ kind: "maintenance" });
    expect((await gate(w, "admin", "recruiter", "company")).decision).toEqual({ kind: "maintenance" });
    expect((await gate(w, "manager", "manager", "minbox")).decision).toEqual({ kind: "maintenance" });
    expect((await gate(w, null, "recruiter", "jobs")).decision).toEqual({ kind: "maintenance" });
    expect((await gate(w, "operator", "operator", "instance")).decision).toEqual({ kind: "open" });
    // The operator workspace is still gated: maintenance opens it to no one else.
    expect((await gate(w, "admin", "operator", "home")).decision).toMatchObject({ kind: "access-denied", need: "Operator" });
    expect(await w.t.query(api.instance.settings.instance, {})).toMatchObject({ maintenance: true });
    await setMaintenance(w, false);
    expect((await gate(w, "candidate", "candidate", "home")).decision).toEqual({ kind: "open" });
    expect(await w.t.query(api.instance.settings.instance, {})).toMatchObject({ maintenance: false });
  });

  it("fails closed when the setting is ambiguous: two settings rows mean maintenance for every non-operator page", async () => {
    const w = await buildShellWorld();
    await w.t.run(async (ctx) => {
      await ctx.db.insert("instanceSettings", { mode: "multiple", maintenance: false, updatedAt: 1 });
      await ctx.db.insert("instanceSettings", { mode: "multiple", updatedAt: 2 });
    });
    expect((await gate(w, "candidate", "candidate", "home")).decision).toEqual({ kind: "maintenance" });
    expect((await gate(w, "admin", "recruiter", "company")).decision).toEqual({ kind: "maintenance" });
    expect((await gate(w, null, "candidate", "home")).decision).toEqual({ kind: "maintenance" });
    expect((await gate(w, "operator", "operator", "instance")).decision).toEqual({ kind: "open" });
    expect(await w.t.query(api.instance.settings.instance, {})).toMatchObject({ maintenance: true });
    expect(await as(w, "operator").mutation(api.instance.settings.read, {})).toMatchObject({ maintenance: "on" });
    // Like every writer, the toggle refuses the ambiguous setting, so maintenance can't be ended until a row is removed.
    expect(await outcome(setMaintenance(w, false))).toBe("instance_settings_ambiguous");
    // One row again: its own value decides.
    await w.t.run(async (ctx) => { const rows = await ctx.db.query("instanceSettings").collect(); await ctx.db.delete(rows[1]!._id); });
    expect((await gate(w, "candidate", "candidate", "home")).decision).toEqual({ kind: "open" });
  });

  it("is audited on each change, keeps the mode, and writes nothing when unchanged", async () => {
    const w = await buildShellWorld();
    await setMaintenance(w, false);
    expect(await audit(w)).toEqual([]);
    await setMaintenance(w, true);
    await setMaintenance(w, true);
    await setMaintenance(w, false);
    expect((await audit(w)).map((e) => [e.action, e.actorId, e.targetKind, e.targetId])).toEqual([
      ["instance.maintenance.on", w.ids.operator, "instance", "settings"],
      ["instance.maintenance.off", w.ids.operator, "instance", "settings"],
    ]);
    // No settings row before: maintenance alone never picks a mode, so the instance stays multiple.
    const rows = await w.t.run((ctx) => ctx.db.query("instanceSettings").collect());
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ mode: "multiple", maintenance: false });
  });

  it("shows on the operator's Instance settings as on or off", async () => {
    const w = await buildShellWorld();
    expect(await as(w, "operator").mutation(api.instance.settings.read, {})).toMatchObject({ maintenance: "off" });
    await setMaintenance(w, true);
    expect(await as(w, "operator").mutation(api.instance.settings.read, {})).toMatchObject({ maintenance: "on" });
  });
});

describe("Operator Home", () => {
  const home = (w: World, name = "operator") => as(w, name).mutation(api.workspace.shell.operatorHome, {});

  it("only an operator reads it; everyone else is refused with nothing logged", async () => {
    const w = await buildShellWorld();
    for (const name of ["admin", "candidate", "ghost"]) expect(await outcome(home(w, name)), name).toBe("forbidden");
    expect(await outcome(w.t.mutation(api.workspace.shell.operatorHome, {}))).toBe("forbidden");
    expect(await audit(w)).toEqual([]);
  });

  it("counts the companies waiting for review and the oldest one's age, and audits the read", async () => {
    const w = await buildShellWorld();
    const now = Date.now();
    await putCompany(w, "Older", "unreviewed", now - 3 * DAY - 1000);
    await putCompany(w, "Newer", "unreviewed", now - DAY / 2);
    await putCompany(w, "Waiting for info", "needs-info", now - 9 * DAY);
    await putCompany(w, "Not submitted", "unreviewed");
    // Submitted and unreviewed only: a needs-info company waits on itself, and an unsubmitted one hasn't asked yet.
    expect(await home(w)).toEqual([{ queue: "companies", openCount: 2, capped: false, ageDays: 3 }]);
    expect((await audit(w)).map((e) => [e.action, e.actorId, e.targetKind, e.targetId])).toEqual([["operator.home.read", w.ids.operator, "operator", "home"]]);
  });

  it("says nothing is waiting with a zero count and no age", async () => {
    const w = await buildShellWorld();
    expect(await home(w)).toEqual([{ queue: "companies", openCount: 0, capped: false, ageDays: null }]);
  });

  it("says when a count stopped at the read cap, so the page shows it with a plus", async () => {
    const w = await buildShellWorld();
    const putMany = (n: number, from: number) => w.t.run(async (ctx) => {
      for (let i = 0; i < n; i++) await ctx.db.insert("companies", { name: `Co ${from + i}`, nameKey: `co ${from + i}`, website: "", domainVerified: true, status: "unreviewed", revealQuota: 5, submittedAt: Date.now() });
    });
    await putMany(HOME_QUEUE_LIMIT - 1, 0);
    expect(await home(w)).toEqual([{ queue: "companies", openCount: HOME_QUEUE_LIMIT - 1, capped: false, ageDays: 0 }]);
    await putMany(1, HOME_QUEUE_LIMIT);
    expect(await home(w)).toEqual([{ queue: "companies", openCount: HOME_QUEUE_LIMIT, capped: true, ageDays: 0 }]);
    // Past the cap the count stays at the cap: the read is bounded.
    await putMany(5, HOME_QUEUE_LIMIT + 1);
    expect(await home(w)).toEqual([{ queue: "companies", openCount: HOME_QUEUE_LIMIT, capped: true, ageDays: 0 }]);
  });

  it("hides the Companies queue on a single-company instance", async () => {
    const w = await buildShellWorld();
    await putCompany(w, "Waiting", "unreviewed", Date.now());
    await w.t.run((ctx) => ctx.db.insert("instanceSettings", { mode: "single", updatedAt: 1 }));
    expect(await home(w)).toEqual([]);
  });

  it("never counts candidate rows, however many there are", async () => {
    const w = await buildShellWorld();
    const before = await home(w);
    await w.t.run(async (ctx) => {
      for (let i = 0; i < 5; i++) {
        const c = await insertUser(ctx, `c${i}`, "candidate");
        await ctx.db.insert("candidateSettings", { userId: c, visible: true, deleted: false });
        await ctx.db.insert("candidateRequests", { candidateId: c, type: "correct", detail: "Fix my title", status: "open", createdAt: 1 });
      }
    });
    expect(await home(w)).toEqual(before);
  });
});

describe("Getting started", () => {
  const companyPage = (w: World, name = "admin") => as(w, name).query(api.employer.company.home, {});
  const dismiss = (w: World, dismissed: boolean, name = "admin") => as(w, name).mutation(api.workspace.shell.setGettingStarted, { dismissed });

  it("shows the Admin the built steps, read from the company", async () => {
    const w = await buildShellWorld();
    await w.t.run((ctx) => ctx.db.patch(w.ids.company, { domainVerified: false, status: "unreviewed" }));
    expect(await companyPage(w)).toMatchObject({ state: "admin", gettingStarted: { dismissed: false, steps: [{ id: "company", done: true }, { id: "verify", done: false }] } });
    await w.t.run((ctx) => ctx.db.patch(w.ids.company, { domainVerified: true }));
    expect(await companyPage(w)).toMatchObject({ gettingStarted: { steps: [{ id: "company", done: true }, { id: "verify", done: true }] } });
  });

  it("reads a bounded number of the Admin's membership rows; an active one past the scan gets the bare state", async () => {
    const w = await buildShellWorld();
    const join = (removed: number) => w.t.run(async (ctx) => {
      for (let i = 0; i < removed; i++) {
        const company = await ctx.db.insert("companies", { name: `Old ${i}`, nameKey: `old ${i}`, website: "", domainVerified: true, status: "approved", revealQuota: 5 });
        await ctx.db.insert("memberships", { companyId: company, userId: w.ids.newcomer, role: "recruiter", status: "removed" });
      }
    });
    await join(MEMBERSHIP_SCAN - 1);
    await w.t.run((ctx) => ctx.db.insert("memberships", { companyId: w.ids.company, userId: w.ids.newcomer, role: "admin", status: "active" }));
    expect(await companyPage(w, "newcomer")).toMatchObject({ state: "admin" });
    // One more old row puts the active one past the scan: never another company's page, only the bare state.
    await w.t.run(async (ctx) => {
      const active = (await ctx.db.query("memberships").withIndex("by_user", (q) => q.eq("userId", w.ids.newcomer)).collect()).find((m) => m.status === "active")!;
      await ctx.db.delete(active._id);
    });
    await join(1);
    await w.t.run((ctx) => ctx.db.insert("memberships", { companyId: w.ids.company, userId: w.ids.newcomer, role: "admin", status: "active" }));
    expect(await companyPage(w, "newcomer")).toEqual({ state: "forbidden" });
  });

  it("saves the Admin's dismissal for that Admin only, and undoes it", async () => {
    const w = await buildShellWorld();
    await w.t.run(async (ctx) => {
      const other = await insertUser(ctx, "admin2", "recruiter");
      await ctx.db.insert("memberships", { companyId: w.ids.company, userId: other, role: "admin", status: "active" });
    });
    await dismiss(w, true);
    expect(await companyPage(w)).toMatchObject({ gettingStarted: { dismissed: true } });
    expect(await companyPage(w, "admin2")).toMatchObject({ gettingStarted: { dismissed: false } });
    await dismiss(w, false);
    expect(await companyPage(w)).toMatchObject({ gettingStarted: { dismissed: false } });
    const prefs = await w.t.run((ctx) => ctx.db.query("userPrefs").collect());
    expect(prefs).toHaveLength(1);
    expect(prefs[0]).toMatchObject({ userId: w.ids.admin, gettingStartedDismissed: false });
  });

  it("refuses anyone who isn't an Admin of a company, with nothing saved", async () => {
    const w = await buildShellWorld();
    for (const name of ["recruiter", "manager", "viewer", "newcomer", "candidate", "operator", "ghost"]) {
      expect(await outcome(dismiss(w, true, name)), name).toBe("forbidden");
    }
    expect(await outcome(w.t.mutation(api.workspace.shell.setGettingStarted, { dismissed: true }))).toBe("forbidden");
    expect(await w.t.run((ctx) => ctx.db.query("userPrefs").collect())).toEqual([]);
  });
});
