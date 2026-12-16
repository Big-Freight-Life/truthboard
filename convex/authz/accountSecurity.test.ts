import { afterEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { jobRowFields, starterDraft } from "./employerJobs";
import { JOBS } from "./jobs";
import { authorize } from "./index";
import { employerSessionExpired } from "./securityState";
import { buildRolesWorld, grant, insertUser, recordSession, sessionIdOf, setMembership, who, type RolesWorld } from "./world.test-helper";

/**
 * AC1 (build plan row AC1; prototype accounts.js): Your account, Settings → Security and Settings → Data. Every rule
 * here is enforced by the server on every request; the pages only show the result.
 */
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const EMAIL: Record<string, string> = { admin: "admin@acme.example", recruiter: "rec@acme.example", manager: "hm@acme.example", unassigned: "un@acme.example" };

async function world() {
  const w = await buildRolesWorld();
  await w.t.run(async (ctx) => {
    await ctx.db.patch(w.ids.company, { domain: "acme.example" });
    for (const m of await ctx.db.query("memberships").collect()) {
      const name = Object.keys(EMAIL).find((n) => (w.ids as Record<string, unknown>)[n] === m.userId);
      if (name && m.companyId === w.ids.company) await ctx.db.patch(m._id, { email: EMAIL[name] });
    }
  });
  return w;
}
type World = RolesWorld;

const as = (w: World, name: string) => w.t.withIdentity(who(name));
const outcome = (promise: Promise<unknown>) => promise.then(() => "ok", (e) => String(e.data ?? e.message));
const decide = (w: World, name: string, request: Parameters<typeof authorize>[1]) =>
  as(w, name).run(async (ctx) => {
    const r = await authorize(ctx, request);
    return r.allowed ? "allowed" : r.reason;
  });
/** The same person on another of their sign-in sessions (one `recordSession` recorded under `session`). */
const decideOn = (w: World, name: string, session: string, request: Parameters<typeof authorize>[1]) =>
  w.t.withIdentity({ ...who(name), sid: sessionIdOf(session) }).run(async (ctx) => {
    const r = await authorize(ctx, request);
    return r.allowed ? "allowed" : r.reason;
  });
const jobsOp = (w: World) => ({ op: "employer.jobs" as const, companyId: w.ids.company, access: "draft" as const });
const setMethods = (w: World, userId: Id<"users">, methods: { twoStep?: boolean; google?: boolean; passkeys?: { id: string; name: string; addedAt: number }[] }) =>
  w.t.run(async (ctx) => {
    const existing = await ctx.db.query("signInMethods").withIndex("by_user", (q) => q.eq("userId", userId)).unique();
    const row = { twoStep: methods.twoStep ?? false, google: methods.google ?? false, passkeys: methods.passkeys ?? [], updatedAt: 1 };
    if (existing) await ctx.db.patch(existing._id, row);
    else await ctx.db.insert("signInMethods", { userId, ...row });
  });
const setPolicy = (w: World, policy: { requireTwoStep?: boolean; sessionHours?: number; domainOnly?: boolean }) =>
  w.t.run(async (ctx) => {
    const row = { requireTwoStep: policy.requireTwoStep ?? false, sessionHours: policy.sessionHours ?? 168, domainOnly: policy.domainOnly ?? false, updatedAt: 1 };
    const existing = await ctx.db.query("securityPolicies").withIndex("by_company", (q) => q.eq("companyId", w.ids.company)).unique();
    if (existing) await ctx.db.patch(existing._id, row);
    else await ctx.db.insert("securityPolicies", { companyId: w.ids.company, ...row });
  });
const counts = (w: World) =>
  w.t.run(async (ctx) => ({
    audit: (await ctx.db.query("auditLog").collect()).length,
    company: (await ctx.db.query("companyAudit").collect()).length,
    security: (await ctx.db.query("securityLog").collect()).length,
  }));
const securityLogOf = (w: World, userId: Id<"users">) => w.t.run((ctx) => ctx.db.query("securityLog").withIndex("by_user", (q) => q.eq("userId", userId)).collect());
const companyAudit = (w: World) => w.t.run((ctx) => ctx.db.query("companyAudit").withIndex("by_company", (q) => q.eq("companyId", w.ids.company)).collect());

afterEach(() => vi.useRealTimers());

describe("session length (Settings → Security)", () => {
  it("refuses every request, Your account included, from a session older than the company's session length", async () => {
    const w = await world();
    await setPolicy(w, { sessionHours: 8 });
    await w.t.run(async (ctx) => {
      const row = (await ctx.db.query("signInSessions").collect()).find((s) => s.userId === w.ids.recruiter)!;
      await ctx.db.patch(row._id, { startedAt: Date.now() - 8 * HOUR - 1000 });
    });
    expect(await decide(w, "recruiter", jobsOp(w))).toBe("session_expired");
    expect(await decide(w, "recruiter", { op: "self.account" })).toBe("session_expired");
    // A session inside the length goes on.
    expect(await decide(w, "admin", jobsOp(w))).toBe("allowed");
  });

  it("uses 7 days for an employer account with no company", async () => {
    const w = await world();
    await w.t.run(async (ctx) => {
      const loner = await insertUser(ctx, "loner", "recruiter");
      const row = (await ctx.db.query("signInSessions").collect()).find((s) => s.userId === loner)!;
      await ctx.db.patch(row._id, { startedAt: Date.now() - 7 * DAY - 1000 });
    });
    expect(await decide(w, "loner", { op: "self.account" })).toBe("session_expired");
  });
});

describe("the security policy is enforced on every company request", () => {
  it("refuses Admins and Recruiters with two-step off when it is required, and leaves hiring managers alone", async () => {
    const w = await world();
    await setPolicy(w, { requireTwoStep: true });
    await setMethods(w, w.ids.admin, { twoStep: true });
    expect(await decide(w, "admin", jobsOp(w))).toBe("allowed");
    expect(await decide(w, "recruiter", jobsOp(w))).toBe("policy_not_met");
    expect(await decide(w, "recruiter", { op: "employer.maskedCandidates", jobId: w.ids.job })).toBe("policy_not_met");
    expect(await decide(w, "manager", { op: "employer.jobs", companyId: w.ids.company, access: "draft" })).not.toBe("policy_not_met");
  });

  it("refuses anyone whose work email isn't at the verified domain when sign-in is limited to it", async () => {
    const w = await world();
    await setPolicy(w, { domainOnly: true });
    await setMembership(w, w.ids.manager, {});
    await w.t.run(async (ctx) => {
      const m = (await ctx.db.query("memberships").collect()).find((r) => r.userId === w.ids.manager && r.companyId === w.ids.company)!;
      await ctx.db.patch(m._id, { email: "hm@gmail.com" });
    });
    expect(await decide(w, "manager", { op: "employer.jobs", companyId: w.ids.company, access: "draft" })).toBe("policy_not_met");
    expect(await decide(w, "admin", jobsOp(w))).toBe("allowed");
  });

  it("keeps Your account open to someone blocked by the policy, so they can fix it", async () => {
    const w = await world();
    await setPolicy(w, { requireTwoStep: true });
    expect(await decide(w, "recruiter", { op: "self.account" })).toBe("allowed");
    const home = await as(w, "recruiter").query(api.employer.account.home, {});
    expect(home.gaps).toEqual(["two_step_off"]);
    expect(home.twoStepRequired).toBe(true);
  });

  it("another company's policy never reaches this company", async () => {
    const w = await world();
    await w.t.run((ctx) => ctx.db.insert("securityPolicies", { companyId: w.ids.otherCompany, requireTwoStep: true, sessionHours: 8, domainOnly: true, updatedAt: 1 }));
    expect(await decide(w, "recruiter", jobsOp(w))).toBe("allowed");
  });
});

describe("a closed company is read-locked", () => {
  it("refuses every company operation to its members", async () => {
    const w = await world();
    await w.t.run((ctx) => ctx.db.patch(w.ids.company, { status: "closed" }));
    for (const name of ["admin", "recruiter", "manager"]) {
      expect(await decide(w, name, jobsOp(w)), name).toBe("company_closed");
      expect(await decide(w, name, { op: "employer.companySettings", companyId: w.ids.company }), name).toBe("company_closed");
    }
    expect(await decide(w, "recruiter", { op: "employer.maskedCandidates", jobId: w.ids.job })).toBe("company_closed");
    // Their own account stays theirs.
    expect(await decide(w, "admin", { op: "self.account" })).toBe("allowed");
  });
});

describe("Your account", () => {
  it("shows the person's own name, work email, methods, sessions and log, and nobody else's", async () => {
    const w = await world();
    await setMethods(w, w.ids.recruiter, { twoStep: true, passkeys: [{ id: "pk_1", name: "Work laptop", addedAt: 5 }] });
    await w.t.run((ctx) => recordSession(ctx, "recruiter-phone", w.ids.recruiter));
    await w.t.run((ctx) => recordSession(ctx, "admin-phone", w.ids.admin));
    const home = await as(w, "recruiter").query(api.employer.account.home, {});
    expect(home.email).toBe("rec@acme.example");
    expect(home.teamRole).toBe("recruiter");
    expect(home.companyName).toBe("Acme");
    expect(home.methods).toEqual({ twoStep: true, google: false, passkeys: [{ id: "pk_1", name: "Work laptop", addedAt: 5 }] });
    expect(home.sessions.map((s) => [s.device, s.current])).toHaveLength(2);
    expect(home.sessions.filter((s) => s.current)).toHaveLength(1);
    expect(JSON.stringify(home)).not.toContain("sess_");
  });

  it("refuses candidates, operators and anyone signed out", async () => {
    const w = await world();
    expect(await outcome(as(w, "candidate").query(api.employer.account.home, {}))).toBe("forbidden");
    expect(await outcome(as(w, "operator").query(api.employer.account.home, {}))).toBe("forbidden");
    expect(await outcome(w.t.query(api.employer.account.home, {}))).toBe("forbidden");
  });

  it("changes the name, logging it in the person's security log and the company audit log; an unchanged save logs nothing", async () => {
    const w = await world();
    await as(w, "recruiter").mutation(api.employer.account.saveName, { name: "  Riley   Park " });
    expect((await as(w, "recruiter").query(api.employer.account.home, {})).name).toBe("Riley Park");
    const before = await counts(w);
    await as(w, "recruiter").mutation(api.employer.account.saveName, { name: "Riley Park" });
    expect(await counts(w)).toEqual(before);
    expect((await securityLogOf(w, w.ids.recruiter)).map((e) => e.kind)).toEqual(["name_changed"]);
    expect((await companyAudit(w)).some((e) => e.area === "account" && e.actorId === w.ids.recruiter)).toBe(true);
    expect(await outcome(as(w, "recruiter").mutation(api.employer.account.saveName, { name: "Riley‮Park" }))).toBe("name_characters");
    expect(await outcome(as(w, "recruiter").mutation(api.employer.account.saveName, { name: " " }))).toBe("name_required");
  });

  it("signs out one other session; the next request with it is refused", async () => {
    const w = await world();
    const phone = await w.t.run((ctx) => recordSession(ctx, "recruiter-phone", w.ids.recruiter));
    expect(await decideOn(w, "recruiter", "recruiter-phone", { op: "self.account" })).toBe("allowed");
    await as(w, "recruiter").mutation(api.employer.account.signOutSession, { sessionId: phone });
    expect(await decideOn(w, "recruiter", "recruiter-phone", { op: "self.account" })).toBe("not_authenticated");
    expect(await decide(w, "recruiter", { op: "self.account" })).toBe("allowed");
    expect((await securityLogOf(w, w.ids.recruiter)).map((e) => e.kind)).toEqual(["session_signed_out"]);
  });

  it("won't sign out this session from the list, another person's session, or one that already ended", async () => {
    const w = await world();
    const own = await w.t.run(async (ctx) => (await ctx.db.query("signInSessions").collect()).find((s) => s.sessionId === sessionIdOf("recruiter"))!._id);
    const admins = await w.t.run(async (ctx) => (await ctx.db.query("signInSessions").collect()).find((s) => s.sessionId === sessionIdOf("admin"))!._id);
    expect(await outcome(as(w, "recruiter").mutation(api.employer.account.signOutSession, { sessionId: own }))).toBe("use_sign_out");
    expect(await outcome(as(w, "recruiter").mutation(api.employer.account.signOutSession, { sessionId: admins }))).toBe("session_not_found");
    expect(await decide(w, "admin", { op: "self.account" })).toBe("allowed");
    const phone = await w.t.run((ctx) => recordSession(ctx, "recruiter-phone", w.ids.recruiter));
    await as(w, "recruiter").mutation(api.employer.account.signOutSession, { sessionId: phone });
    expect(await outcome(as(w, "recruiter").mutation(api.employer.account.signOutSession, { sessionId: phone }))).toBe("session_not_found");
  });

  it("signs out every other session at once and keeps this one", async () => {
    const w = await world();
    await w.t.run(async (ctx) => {
      await recordSession(ctx, "recruiter-phone", w.ids.recruiter);
      await recordSession(ctx, "recruiter-tablet", w.ids.recruiter);
    });
    expect(await decideOn(w, "recruiter", "recruiter-tablet", { op: "self.account" })).toBe("allowed");
    expect(await as(w, "recruiter").mutation(api.employer.account.signOutOthers, {})).toEqual({ ended: 2 });
    expect(await decideOn(w, "recruiter", "recruiter-phone", { op: "self.account" })).toBe("not_authenticated");
    expect(await decideOn(w, "recruiter", "recruiter-tablet", { op: "self.account" })).toBe("not_authenticated");
    expect(await decide(w, "recruiter", { op: "self.account" })).toBe("allowed");
    // The admin's sessions are untouched.
    expect(await decide(w, "admin", { op: "self.account" })).toBe("allowed");
    expect(await as(w, "recruiter").mutation(api.employer.account.signOutOthers, {})).toEqual({ ended: 0 });
    expect((await securityLogOf(w, w.ids.recruiter)).map((e) => e.kind)).toEqual(["other_sessions_signed_out"]);
  });

  it("lists only live sessions: not ended, and not older than the session length", async () => {
    const w = await world();
    await setPolicy(w, { sessionHours: 8 });
    await w.t.run(async (ctx) => {
      await recordSession(ctx, "recruiter-old", w.ids.recruiter, Date.now() - 9 * HOUR);
      const ended = await recordSession(ctx, "recruiter-ended", w.ids.recruiter);
      await ctx.db.patch(ended, { endedAt: Date.now(), endedReason: "signed_out" });
    });
    const home = await as(w, "recruiter").query(api.employer.account.home, {});
    expect(home.sessions).toHaveLength(1);
    expect(home.sessions[0]?.current).toBe(true);
  });

  it("removes a passkey and disconnects Google through the identity adapter, then records it", async () => {
    const w = await world();
    await setMethods(w, w.ids.recruiter, { google: true, passkeys: [{ id: "pk_1", name: "Work laptop", addedAt: 5 }, { id: "pk_2", name: "Phone", addedAt: 6 }] });
    await as(w, "recruiter").action(api.employer.account.removePasskey, { passkeyId: "pk_1" });
    await as(w, "recruiter").action(api.employer.account.disconnectGoogle, {});
    const home = await as(w, "recruiter").query(api.employer.account.home, {});
    expect(home.methods).toEqual({ twoStep: false, google: false, passkeys: [{ id: "pk_2", name: "Phone", addedAt: 6 }] });
    expect((await securityLogOf(w, w.ids.recruiter)).map((e) => e.kind).sort()).toEqual(["google_disconnected", "passkey_removed"]);
    expect(await outcome(as(w, "recruiter").action(api.employer.account.removePasskey, { passkeyId: "pk_1" }))).toBe("passkey_not_found");
  });

  it("records nothing when the change leaves the methods as they were", async () => {
    const w = await world();
    await setMethods(w, w.ids.recruiter, { google: false, passkeys: [{ id: "pk_1", name: "Work laptop", addedAt: 5 }] });
    expect(await outcome(as(w, "recruiter").action(api.employer.account.disconnectGoogle, {}))).toBe("ok");
    expect(await securityLogOf(w, w.ids.recruiter)).toEqual([]);
  });

  it("keeps what the provider reports after the change, not what Truthboard guessed", async () => {
    const w = await world();
    await setMethods(w, w.ids.recruiter, { google: true });
    // The provider says two-step is on too (turned on in its own screens): that is what's kept.
    const after = { twoStep: true, google: false, passkeys: [] };
    await as(w, "recruiter").mutation(internal.employer.account.recordFactor, { change: { kind: "disconnectGoogle" }, after });
    expect((await as(w, "recruiter").query(api.employer.account.home, {})).methods).toEqual(after);
  });

  it("turns two-step off, unless the company requires it of this person", async () => {
    const w = await world();
    await setMethods(w, w.ids.recruiter, { twoStep: true });
    await setMethods(w, w.ids.manager, { twoStep: true });
    await setPolicy(w, { requireTwoStep: true });
    expect(await outcome(as(w, "recruiter").action(api.employer.account.turnOffTwoStep, {}))).toBe("two_step_required");
    expect((await as(w, "recruiter").query(api.employer.account.home, {})).methods.twoStep).toBe(true);
    // A hiring manager can't reveal, so it isn't required of them.
    expect(await outcome(as(w, "manager").action(api.employer.account.turnOffTwoStep, {}))).toBe("ok");
    expect((await as(w, "manager").query(api.employer.account.home, {})).methods.twoStep).toBe(false);
    expect((await securityLogOf(w, w.ids.manager)).map((e) => e.kind)).toEqual(["two_step_off"]);
  });

  it("uses the email this session signed in with, while blocked by the domain policy too", async () => {
    const w = await world();
    await setPolicy(w, { domainOnly: true });
    await w.t.run(async (ctx) => {
      const m = (await ctx.db.query("memberships").collect()).find((r) => r.userId === w.ids.recruiter && r.companyId === w.ids.company)!;
      await ctx.db.patch(m._id, { email: "rec@gmail.com" });
    });
    expect(await decide(w, "recruiter", jobsOp(w))).toBe("policy_not_met");
    const signedIn = { ...who("recruiter"), email: "riley@acme.example", emailVerified: true };
    await w.t.withIdentity(signedIn).mutation(api.employer.account.useSignInEmail, {});
    expect(await decide(w, "recruiter", jobsOp(w))).toBe("allowed");
    // Already the email on record: nothing changes, and nothing more is logged.
    await w.t.withIdentity(signedIn).mutation(api.employer.account.useSignInEmail, {});
    expect((await securityLogOf(w, w.ids.recruiter)).map((e) => e.kind)).toEqual(["email_updated"]);
    expect(await outcome(as(w, "recruiter").mutation(api.employer.account.useSignInEmail, {}))).toBe("email_not_verified");
  });

  it("won't let the last Admin who meets the policy switch to an email off the domain", async () => {
    const w = await world();
    await setPolicy(w, { domainOnly: true });
    // An Admin who has left the company doesn't count, even with an email on the domain.
    await w.t.run(async (ctx) => {
      const gone = await insertUser(ctx, "gone-admin", "recruiter");
      await ctx.db.insert("memberships", { companyId: w.ids.company, userId: gone, role: "admin", status: "removed", email: "gone@acme.example" });
    });
    const offDomain = { ...who("admin"), email: "admin@gmail.com", emailVerified: true };
    expect(await outcome(w.t.withIdentity(offDomain).mutation(api.employer.account.useSignInEmail, {}))).toBe("last_admin");
    expect(await decide(w, "admin", jobsOp(w))).toBe("allowed");
  });
});

describe("Settings → Security (Admins only)", () => {
  const save = (w: World, name: string, policy: { requireTwoStep: boolean; sessionHours: number; domainOnly: boolean }) =>
    as(w, name).mutation(api.employer.security.savePolicy, { companyId: w.ids.company, ...policy });

  it("refuses everyone but an active Admin of the company", async () => {
    const w = await world();
    const before = await counts(w);
    for (const name of ["recruiter", "manager", "viewer", "outsider", "candidate", "operator"]) {
      expect(await outcome(save(w, name, { requireTwoStep: false, sessionHours: 24, domainOnly: false })), name).toBe("forbidden");
      expect(await outcome(as(w, name).query(api.employer.security.policy, { companyId: w.ids.company })), name).toBe("forbidden");
    }
    expect(await counts(w)).toEqual(before);
  });

  it("saves the policy, logging it to the Admin's security log and the company audit log; an unchanged save adds nothing", async () => {
    const w = await world();
    await setMethods(w, w.ids.admin, { twoStep: true });
    await save(w, "admin", { requireTwoStep: true, sessionHours: 24, domainOnly: true });
    const view = await as(w, "admin").query(api.employer.security.policy, { companyId: w.ids.company });
    expect(view.policy).toEqual({ requireTwoStep: true, sessionHours: 24, domainOnly: true });
    const before = await counts(w);
    await save(w, "admin", { requireTwoStep: true, sessionHours: 24, domainOnly: true });
    expect(await counts(w)).toEqual(before);
    expect((await securityLogOf(w, w.ids.admin)).map((e) => e.kind)).toEqual(["policy_changed"]);
    expect((await companyAudit(w)).filter((e) => e.area === "security")).toHaveLength(1);
  });

  it("an Admin can only turn on a policy they already meet", async () => {
    const w = await world();
    expect(await outcome(save(w, "admin", { requireTwoStep: true, sessionHours: 168, domainOnly: false }))).toBe("admin_must_meet_policy");
    await w.t.run(async (ctx) => {
      const m = (await ctx.db.query("memberships").collect()).find((r) => r.userId === w.ids.admin && r.companyId === w.ids.company)!;
      await ctx.db.patch(m._id, { email: "admin@gmail.com" });
    });
    expect(await outcome(save(w, "admin", { requireTwoStep: false, sessionHours: 168, domainOnly: true }))).toBe("admin_must_meet_policy");
    expect(await w.t.run((ctx) => ctx.db.query("securityPolicies").collect())).toEqual([]);
  });

  it("refuses an unknown session length, and domain-only before the domain is verified", async () => {
    const w = await world();
    expect(await outcome(save(w, "admin", { requireTwoStep: false, sessionHours: 12, domainOnly: false }))).toBe("session_length_invalid");
    await w.t.run((ctx) => ctx.db.patch(w.ids.company, { domainVerified: false }));
    expect(await outcome(save(w, "admin", { requireTwoStep: false, sessionHours: 168, domainOnly: true }))).toBe("domain_unverified");
  });

  it("lists the active teammates who don't meet the policy yet, and why", async () => {
    const w = await world();
    await setMethods(w, w.ids.admin, { twoStep: true });
    await save(w, "admin", { requireTwoStep: true, sessionHours: 168, domainOnly: true });
    await w.t.run(async (ctx) => {
      const m = (await ctx.db.query("memberships").collect()).find((r) => r.userId === w.ids.manager && r.companyId === w.ids.company)!;
      await ctx.db.patch(m._id, { email: "hm@gmail.com" });
      // Someone who has left, with an email off the domain: not listed.
      const gone = (await ctx.db.query("memberships").collect()).find((r) => r.userId === w.ids.unassigned && r.companyId === w.ids.company)!;
      await ctx.db.patch(gone._id, { email: "un@gmail.com" });
    });
    await setMembership(w, w.ids.unassigned, { status: "removed" });
    const view = await as(w, "admin").query(api.employer.security.policy, { companyId: w.ids.company });
    const gaps = Object.fromEntries(view.gaps.map((g) => [g.email, g.gaps]));
    expect(gaps).toEqual({ "rec@acme.example": ["two_step_off"], "hm@gmail.com": ["email_off_domain"] });
  });
});

describe("Settings → Data: the company export", () => {
  async function exportWorld() {
    const w = await world();
    const ids = await w.t.run(async (ctx) => {
      await ctx.db.insert("candidateProfiles", { userId: w.ids.candidate, name: "Revealed Person", linkedinUrl: "https://www.linkedin.com/in/revealed-person", bio: "", updatedAt: 1 });
      await ctx.db.insert("candidateProfiles", { userId: w.ids.otherCandidate, name: "Hidden Person", linkedinUrl: "https://www.linkedin.com/in/hidden-person", bio: "", updatedAt: 1 });
      const second = await ctx.db.insert("jobs", { companyId: w.ids.company, status: "published", ...jobRowFields(starterDraft("Second job"), 1) });
      return { second };
    });
    await grant(w, w.ids.recruiter);
    return { w, ...ids };
  }

  it("contains a revealed candidate's identity only for the job they were revealed for, and never an unrevealed candidate's", async () => {
    const { w, second } = await exportWorld();
    const data = await as(w, "admin").mutation(api.employer.companyData.exportCompany, { companyId: w.ids.company });
    const text = JSON.stringify(data);
    expect(text).not.toContain("Hidden Person");
    expect(text).not.toContain("hidden-person");
    expect(text).not.toContain(w.ids.otherCandidate);
    expect(text).not.toContain(w.ids.candidate);
    const revealed = data.jobs.map((j) => j.revealedCandidates.map((c) => c.name));
    expect(revealed.flat()).toEqual(["Revealed Person"]);
    expect(data.jobs.find((j) => j.revealedCandidates.length === 1)?.id).toBe(w.ids.job);
    expect(data.jobs.find((j) => j.id === second)?.revealedCandidates).toEqual([]);
  });

  it("lists a revealed candidate once, and never from a reveal recorded for another company", async () => {
    const { w } = await exportWorld();
    await grant(w, w.ids.admin);
    await w.t.run((ctx) =>
      ctx.db.insert("revealGrants", { recruiterId: w.ids.recruiter, companyId: w.ids.otherCompany, jobId: w.ids.job, candidateId: w.ids.otherCandidate, status: "active", createdAt: 1 }),
    );
    const data = await as(w, "admin").mutation(api.employer.companyData.exportCompany, { companyId: w.ids.company });
    expect(data.jobs.flatMap((j) => j.revealedCandidates.map((c) => c.name))).toEqual(["Revealed Person"]);
    expect(JSON.stringify(data)).not.toContain("Hidden Person");
  });

  it("leaves out a reveal that has ended", async () => {
    const { w } = await exportWorld();
    await w.t.run(async (ctx) => {
      for (const g of await ctx.db.query("revealGrants").collect()) await ctx.db.patch(g._id, { status: "revoked" });
    });
    const text = JSON.stringify(await as(w, "admin").mutation(api.employer.companyData.exportCompany, { companyId: w.ids.company }));
    expect(text).not.toContain("Revealed Person");
  });

  it("holds the jobs, team, audit log, settings and what's left out, and nothing from another company", async () => {
    const { w } = await exportWorld();
    await w.t.run(async (ctx) => {
      await ctx.db.patch(w.ids.otherJob, { draft: { ...(await ctx.db.get(w.ids.otherJob))!.draft, title: "Secret other title" } } as never);
      const m = (await ctx.db.query("memberships").collect()).find((r) => r.userId === w.ids.outsider)!;
      await ctx.db.patch(m._id, { email: "boss@other.example" });
    });
    const data = await as(w, "admin").mutation(api.employer.companyData.exportCompany, { companyId: w.ids.company });
    expect(data.company.name).toBe("Acme");
    expect(data.team.map((m) => m.email).sort()).toEqual(["admin@acme.example", "hm@acme.example", "rec@acme.example", "un@acme.example"]);
    expect(data.excluded.length).toBeGreaterThan(0);
    expect(data.settings.securityPolicy).toEqual({ requireTwoStep: false, sessionHours: 168, domainOnly: false });
    const text = JSON.stringify(data);
    expect(text).not.toContain("boss@other.example");
    expect(text).not.toContain("Secret other title");
    expect(text).not.toContain(w.ids.otherCompany);
  });

  it("is recorded and audited, and refused to everyone but an Admin", async () => {
    const { w } = await exportWorld();
    for (const name of ["recruiter", "manager", "outsider", "candidate"]) {
      expect(await outcome(as(w, name).mutation(api.employer.companyData.exportCompany, { companyId: w.ids.company })), name).toBe("forbidden");
    }
    expect(await w.t.run((ctx) => ctx.db.query("companyExports").collect())).toEqual([]);
    await as(w, "admin").mutation(api.employer.companyData.exportCompany, { companyId: w.ids.company });
    expect(await w.t.run((ctx) => ctx.db.query("companyExports").collect())).toHaveLength(1);
    expect((await companyAudit(w)).filter((e) => e.area === "data")).toHaveLength(1);
    expect((await securityLogOf(w, w.ids.admin)).map((e) => e.kind)).toEqual(["company_exported"]);
  });
});

describe("Settings → Data: closing the company", () => {
  const schedule = (w: World, typedName: string, name = "admin") => as(w, name).mutation(api.employer.companyData.scheduleClosure, { companyId: w.ids.company, typedName });
  const cancel = (w: World, name = "admin") => as(w, name).mutation(api.employer.companyData.cancelClosure, { companyId: w.ids.company });
  const exportNow = (w: World) => as(w, "admin").mutation(api.employer.companyData.exportCompany, { companyId: w.ids.company });
  const closure = (w: World) => as(w, "admin").query(api.employer.companyData.closure, { companyId: w.ids.company });
  const tick = (w: World) => w.t.action(internal.authz.jobs.tick, { job: "company.closure" });

  it("needs an export from the last 30 days and the company's name typed exactly", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const w = await world();
    expect(await outcome(schedule(w, "Acme"))).toBe("export_required");
    await exportNow(w);
    expect(await outcome(schedule(w, "Acme Inc"))).toBe("name_mismatch");
    vi.setSystemTime(Date.now() + 31 * DAY);
    await w.t.run(async (ctx) => {
      for (const s of await ctx.db.query("signInSessions").collect()) await ctx.db.patch(s._id, { startedAt: Date.now() });
    });
    expect(await outcome(schedule(w, "Acme"))).toBe("export_required");
  });

  it("schedules it 14 days out, refuses a second schedule, and can be cancelled until then", async () => {
    const w = await world();
    await exportNow(w);
    await schedule(w, "  acme ");
    const view = await closure(w);
    expect(view.status).toBe("scheduled");
    expect(view.effectiveAt! - view.requestedAt!).toBe(14 * DAY);
    expect(await outcome(schedule(w, "Acme"))).toBe("closure_scheduled");
    await cancel(w);
    expect((await closure(w)).status).toBe("cancelled");
    expect(await outcome(cancel(w))).toBe("closure_not_scheduled");
    const areas = (await companyAudit(w)).filter((e) => e.area === "data").map((e) => e.action);
    expect(areas).toHaveLength(3);
    expect((await securityLogOf(w, w.ids.admin)).map((e) => e.kind)).toEqual(["company_exported", "closure_scheduled", "closure_cancelled"]);
  });

  it("cancelling also needs an export from the last 30 days", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const w = await world();
    await exportNow(w);
    await schedule(w, "Acme");
    vi.setSystemTime(Date.now() + 31 * DAY);
    await w.t.run(async (ctx) => {
      for (const s of await ctx.db.query("signInSessions").collect()) await ctx.db.patch(s._id, { startedAt: Date.now() });
    });
    expect(await outcome(cancel(w))).toBe("export_required");
  });

  it("is refused to everyone but an Admin", async () => {
    const w = await world();
    await exportNow(w);
    for (const name of ["recruiter", "manager", "outsider", "candidate"]) {
      expect(await outcome(schedule(w, "Acme", name)), name).toBe("forbidden");
      expect(await outcome(cancel(w, name)), name).toBe("forbidden");
      expect(await outcome(as(w, name).query(api.employer.companyData.closure, { companyId: w.ids.company })), name).toBe("forbidden");
    }
  });

  it("is a registered scheduled job that does nothing before the date", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    expect(JOBS["company.closure"]).toBeDefined();
    const w = await world();
    await exportNow(w);
    await schedule(w, "Acme");
    vi.setSystemTime(Date.now() + 13 * DAY);
    await tick(w);
    expect((await w.t.run((ctx) => ctx.db.get(w.ids.company)))?.status).toBe("approved");
    expect((await w.t.run((ctx) => ctx.db.get(w.ids.job)))?.status).toBe("published");
  });

  it("on the date, closes every published job through the normal close path, ends reveals, and closes the company", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const w = await world();
    const draft = await w.t.run(async (ctx) => {
      return await ctx.db.insert("jobs", { companyId: w.ids.company, status: "draft", ...jobRowFields(starterDraft("Draft job"), 1) });
    });
    await grant(w, w.ids.recruiter);
    await exportNow(w);
    await schedule(w, "Acme");
    vi.setSystemTime(Date.now() + 14 * DAY + HOUR);
    await tick(w);
    const after = await w.t.run(async (ctx) => ({
      company: await ctx.db.get(w.ids.company),
      job: await ctx.db.get(w.ids.job),
      draft: await ctx.db.get(draft),
      other: await ctx.db.get(w.ids.otherJob),
      grants: await ctx.db.query("revealGrants").collect(),
      closure: await ctx.db.query("companyClosures").first(),
    }));
    expect(after.company?.status).toBe("closed");
    expect(after.job?.status).toBe("closed");
    expect(after.draft?.status).toBe("draft");
    expect(after.other?.status).toBe("published");
    expect(after.grants.every((g) => g.status === "revoked")).toBe(true);
    expect(after.closure).toMatchObject({ status: "closed", jobsClosed: 1 });
    await w.t.run(async (ctx) => {
      for (const s of await ctx.db.query("signInSessions").collect()) await ctx.db.patch(s._id, { startedAt: Date.now() });
    });
    expect(await decide(w, "admin", jobsOp(w))).toBe("company_closed");
    // Running again changes nothing.
    const auditBefore = await counts(w);
    vi.setSystemTime(Date.now() + 2 * HOUR);
    await tick(w);
    expect((await counts(w)).company).toBe(auditBefore.company);
  });

  it("counts every job it closed, across more than one step", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const w = await world();
    await w.t.run(async (ctx) => {
      for (let i = 0; i < 11; i += 1) await ctx.db.insert("jobs", { companyId: w.ids.company, status: "published", ...jobRowFields(starterDraft(`Job ${i}`), 1) });
    });
    await exportNow(w);
    await schedule(w, "Acme");
    vi.setSystemTime(Date.now() + 14 * DAY + HOUR);
    await tick(w);
    const closure = await w.t.run((ctx) => ctx.db.query("companyClosures").first());
    expect(closure).toMatchObject({ status: "closed", jobsClosed: 12 });
  });

  it("a cancelled closure never runs", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const w = await world();
    await exportNow(w);
    await schedule(w, "Acme");
    await cancel(w);
    vi.setSystemTime(Date.now() + 15 * DAY);
    await tick(w);
    expect((await w.t.run((ctx) => ctx.db.get(w.ids.company)))?.status).toBe("approved");
  });
});

describe("the security state authorize reads (securityState.ts)", () => {
  it("a session with no recorded start has ended", async () => {
    const w = await world();
    expect(await w.t.run((ctx) => employerSessionExpired(ctx, w.ids.recruiter, undefined))).toBe(true);
  });

  it("times a session by the company the person is active in, not one they left", async () => {
    const w = await world();
    const userId = await w.t.run(async (ctx) => {
      const userId = await insertUser(ctx, "mover", "recruiter");
      const left = await ctx.db.insert("companies", { name: "Old", nameKey: "old", website: "https://old.example", domainVerified: true, status: "approved", revealQuota: 5, submittedAt: 1 });
      await ctx.db.insert("securityPolicies", { companyId: left, requireTwoStep: false, sessionHours: 8, domainOnly: false, updatedAt: 1 });
      await ctx.db.insert("memberships", { companyId: left, userId, role: "recruiter", status: "removed" });
      await ctx.db.insert("memberships", { companyId: w.ids.company, userId, role: "recruiter", status: "active" });
      return userId;
    });
    // Acme keeps the default week; the company they left signed people out after 8 hours.
    expect(await w.t.run((ctx) => employerSessionExpired(ctx, userId, Date.now() - 10 * HOUR))).toBe(false);
  });

  it("two-step is on only when the record says so: a record with other methods but two-step off is a gap", async () => {
    const w = await world();
    await setPolicy(w, { requireTwoStep: true });
    await setMethods(w, w.ids.admin, { twoStep: true });
    await setMethods(w, w.ids.recruiter, { twoStep: false, google: true });
    expect(await decide(w, "recruiter", jobsOp(w))).toBe("policy_not_met");
    expect(await decide(w, "admin", jobsOp(w))).toBe("allowed");
  });
});
