/// <reference types="vite/client" />
/**
 * RC1: policy versions and re-consent (spec 14.4; prototype claims.js "re-consent" and "GPC on the account").
 *  - publishing is operator-only and audited; the current versions are public and never name who published them;
 *  - before a policy's first version nobody is asked and nothing is hidden;
 *  - once published, a candidate who hasn't accepted it is hidden from every employer read, with self-access open;
 *  - an employer user who hasn't accepted the employer terms is refused every employer operation, own rows open;
 *  - acceptance is an explicit action for the version the page showed, never implied by onboarding;
 *  - the workspace gate shows the update before any page of the account's workspace;
 *  - a Global Privacy Control signal is recorded once on the account, in Activity and the export.
 */
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api } from "../_generated/api";
import schema from "../schema";
import { modules } from "../test.setup";
import { REQUEST_ENUMS, type AuthzRequest } from "./contract";
import { OPERATIONS, authorize, candidateGate } from "./index";
import { assignRound, buildRolesWorld, grant, insertUser, share, who, type RolesWorld } from "./world.test-helper";

const as = (w: RolesWorld, name: string) => w.t.withIdentity(who(name));
const outcome = (promise: Promise<unknown>) => promise.then(() => "ok", (e) => String(e.data ?? e.message));
const audit = (w: RolesWorld) => w.t.run((ctx) => ctx.db.query("auditLog").withIndex("by_seq").collect());
const rows = (w: RolesWorld) => w.t.run(async (ctx) => ({
  versions: await ctx.db.query("policyVersions").collect(),
  acceptances: await ctx.db.query("policyAcceptances").collect(),
  gpc: await ctx.db.query("gpcSignals").collect(),
}));

const SUMMARY = "We now keep sign-in logs for 90 days.";
const publish = (w: RolesWorld, kind: string, version: string, name = "operator", summary = SUMMARY, effective = "2027-01-15") =>
  as(w, name).mutation(api.policy.policies.publish, { kind, version, summary, effective });
const accept = (w: RolesWorld, name: string, kind: string, version: string) => as(w, name).mutation(api.policy.policies.accept, { kind, version });
const status = (w: RolesWorld, name: string) => as(w, name).query(api.policy.policies.status, {});
const current = (w: RolesWorld) => w.t.query(api.policy.policies.current, {});
const ask = (w: RolesWorld, name: string, request: AuthzRequest) => as(w, name).run((ctx) => authorize(ctx, request));

/** One request for each employer operation, with the world's own job, candidate, company, round and hiring manager. */
function employerRequests(w: RolesWorld): AuthzRequest[] {
  const values: Record<string, unknown> = {
    jobId: w.ids.job, candidateId: w.ids.candidate, companyId: w.ids.company, roundId: w.ids.round, hiringManagerId: w.ids.manager, view: "job",
  };
  const asked: Record<string, readonly string[]> = {
    "employer.maskedCandidates": ["jobId"], "employer.maskedCandidate": ["jobId", "candidateId"], "employer.identity": ["jobId", "candidateId"],
    "employer.share": ["jobId", "candidateId", "hiringManagerId"], "employer.sharedCandidate": ["jobId", "candidateId"], "employer.comment": ["jobId", "candidateId"],
    "employer.interviewFeedback": ["jobId", "candidateId", "roundId", "access"], "employer.jobRequest": ["companyId", "access"],
    "employer.companySettings": ["companyId"], "employer.jobs": ["companyId", "access"], "employer.results": ["jobId"], "employer.resultsSummary": ["companyId"],
    "employer.inviteTallies": ["jobId", "view"], "employer.candidateRequest": ["jobId", "candidateId"], "employer.humanRating": ["jobId", "candidateId", "access"],
    "employer.companyDataRequests": ["companyId"], "employer.writingStyle": ["companyId"], "employer.branding": ["companyId"], "employer.email": ["companyId"],
    "employer.companySetup": [],
  };
  const ops = OPERATIONS.filter((op) => op.startsWith("employer."));
  // Every employer operation authorize knows has a request here, so a new one can't skip this test.
  expect([...ops].sort()).toEqual(Object.keys(asked).sort());
  return ops.map((op) => {
    const request: Record<string, unknown> = { op };
    for (const field of asked[op]!) {
      const enums = (REQUEST_ENUMS as Record<string, Record<string, readonly string[]>>)[op];
      request[field] = field === "access" ? enums!.access![0] : values[field];
    }
    return request as AuthzRequest;
  });
}

/** The world with a share, a grant and a round assignment, so many employer reads of the candidate are allowed. */
async function richWorld() {
  const w = await buildRolesWorld();
  await share(w);
  await grant(w, w.ids.admin);
  await assignRound(w, w.ids.recruiter);
  return w;
}

describe("publishing a policy version", () => {
  it("only an operator publishes; everyone else is refused with nothing written or logged", async () => {
    const w = await buildRolesWorld();
    for (const name of ["admin", "recruiter", "manager", "candidate", "ghost"]) expect(await outcome(publish(w, "candidate", "1.0", name)), name).toBe("forbidden");
    expect(await outcome(w.t.mutation(api.policy.policies.publish, { kind: "candidate", version: "1.0", summary: SUMMARY, effective: "2027-01-15" }))).toBe("forbidden");
    expect(await rows(w)).toEqual({ versions: [], acceptances: [], gpc: [] });
    expect(await audit(w)).toEqual([]);
  });

  it("checks the version, summary and date, and refuses anything not after the current version", async () => {
    const w = await buildRolesWorld();
    expect(await outcome(publish(w, "terms", "1.0"))).toBe("invalid_kind");
    expect(await outcome(publish(w, "candidate", "v1"))).toBe("invalid_version");
    expect(await outcome(publish(w, "candidate", "1.0", "operator", "Too short"))).toBe("summary_too_short");
    expect(await outcome(publish(w, "candidate", "1.0", "operator", SUMMARY, "2027-02-30"))).toBe("invalid_effective_date");
    expect(await rows(w)).toMatchObject({ versions: [] });
    expect(await outcome(publish(w, "candidate", "1.0"))).toBe("ok");
    expect(await outcome(publish(w, "candidate", "1.0"))).toBe("version_not_after_current");
    expect(await outcome(publish(w, "candidate", "0.9"))).toBe("version_not_after_current");
    // Each policy has its own versions.
    expect(await outcome(publish(w, "employer", "1.0"))).toBe("ok");
    expect(await outcome(publish(w, "candidate", "1.1"))).toBe("ok");
    expect((await rows(w)).versions.map((v) => [v.kind, v.version])).toEqual([["candidate", "1.0"], ["employer", "1.0"], ["candidate", "1.1"]]);
  });

  it("is audited with the version, and the public reader shows the current version, never who published it", async () => {
    const w = await buildRolesWorld();
    expect(await current(w)).toEqual({ candidate: null, employer: null });
    await publish(w, "candidate", "1.1", "operator", "  We now keep\n sign-in logs   for 90 days. ");
    const [version] = (await rows(w)).versions;
    expect(version).toMatchObject({ kind: "candidate", version: "1.1", summary: "We now keep sign-in logs for 90 days.", effective: "2027-01-15", publishedBy: w.ids.operator });
    expect((await audit(w)).map((e) => [e.action, e.actorId, e.targetKind, e.targetId])).toEqual([["policy.publish.candidate", w.ids.operator, "policy", version!._id]]);
    const shown = await current(w);
    expect(shown).toEqual({ candidate: { version: "1.1", summary: "We now keep sign-in logs for 90 days.", effective: "2027-01-15", publishedAt: version!.publishedAt }, employer: null });
    expect(JSON.stringify(shown)).not.toContain(w.ids.operator);
    // Anyone reads it, signed in or not.
    for (const name of ["candidate", "admin", "operator"]) expect(await as(w, name).query(api.policy.policies.current, {})).toEqual(shown);
  });
});

describe("before a policy's first version", () => {
  it("nobody is asked and nothing is hidden or refused", async () => {
    const w = await richWorld();
    expect(await status(w, "candidate")).toEqual({ kind: "candidate", current: null, accepted: null, due: false });
    expect(await status(w, "admin")).toEqual({ kind: "employer", current: null, accepted: null, due: false });
    expect(await status(w, "operator")).toEqual({ kind: null, current: null, accepted: null, due: false });
    expect(await w.t.run((ctx) => candidateGate(ctx, { companyId: w.ids.company, jobId: w.ids.job, candidateId: w.ids.candidate }))).toBeNull();
    expect((await ask(w, "admin", { op: "employer.maskedCandidate", jobId: w.ids.job, candidateId: w.ids.candidate })).allowed).toBe(true);
    // Nothing to accept yet.
    expect(await outcome(accept(w, "candidate", "candidate", "1.0"))).toBe("no_policy");
    expect(await rows(w)).toMatchObject({ acceptances: [] });
  });
});

describe("the candidate policy: hidden from employers until accepted", () => {
  it("hides the candidate from every employer read of them, and the accept brings back exactly what was allowed", async () => {
    const w = await richWorld();
    const requests = employerRequests(w).filter((r) => "candidateId" in r);
    const names = ["admin", "recruiter", "manager"];
    const before = new Map<string, boolean>();
    for (const name of names) for (const r of requests) before.set(`${name} ${r.op}`, (await ask(w, name, r)).allowed);
    // Something must be allowed, or this test proves nothing.
    expect([...before.values()].filter(Boolean).length).toBeGreaterThanOrEqual(5);

    await publish(w, "candidate", "1.1");
    for (const name of names) for (const r of requests) {
      const result = await ask(w, name, r);
      if (before.get(`${name} ${r.op}`)) expect(result, `${name} ${r.op}`).toEqual({ allowed: false, reason: "policy_not_accepted" });
      else expect(result.allowed, `${name} ${r.op}`).toBe(false);
    }
    // The per-row gate every list reader calls says the same.
    expect(await w.t.run((ctx) => candidateGate(ctx, { companyId: w.ids.company, jobId: w.ids.job, candidateId: w.ids.candidate }))).toBe("policy_not_accepted");
    // Another candidate who hasn't accepted either is hidden the same way; the employer terms aren't involved.
    expect(await w.t.run((ctx) => candidateGate(ctx, { companyId: w.ids.company, jobId: w.ids.job, candidateId: w.ids.otherCandidate }))).toBe("policy_not_accepted");

    await accept(w, "candidate", "candidate", "1.1");
    for (const name of names) for (const r of requests) expect((await ask(w, name, r)).allowed, `${name} ${r.op}`).toBe(before.get(`${name} ${r.op}`));
    expect(await w.t.run((ctx) => candidateGate(ctx, { companyId: w.ids.company, jobId: w.ids.job, candidateId: w.ids.otherCandidate }))).toBe("policy_not_accepted");
  });

  it("keeps self-access open while hidden: the candidate's own reads, writes and export work", async () => {
    const w = await buildRolesWorld();
    await publish(w, "candidate", "1.1");
    expect((await ask(w, "candidate", { op: "candidate.self" })).allowed).toBe(true);
    expect((await ask(w, "candidate", { op: "self.account" })).allowed).toBe(true);
    expect(await as(w, "candidate").query(api.candidate.account.status, {})).toMatchObject({ onboarded: false });
    expect(await outcome(as(w, "candidate").query(api.candidate.exportData.exportData, {}))).toBe("ok");
    expect(await outcome(as(w, "candidate").mutation(api.candidate.account.saveProfile, { name: "Cand Idate", linkedinUrl: "https://www.linkedin.com/in/cand", bio: "Builds things." }))).toBe("ok");
  });

  it("asks again when a newer version is published", async () => {
    const w = await buildRolesWorld();
    await publish(w, "candidate", "1.0");
    await accept(w, "candidate", "candidate", "1.0");
    expect(await status(w, "candidate")).toMatchObject({ due: false, accepted: { version: "1.0" } });
    await publish(w, "candidate", "1.1");
    expect(await status(w, "candidate")).toMatchObject({ due: true, current: { version: "1.1", summary: SUMMARY, effective: "2027-01-15" }, accepted: { version: "1.0" } });
    const gate = () => w.t.run((ctx) => candidateGate(ctx, { companyId: w.ids.company, jobId: w.ids.job, candidateId: w.ids.candidate }));
    expect(await gate()).toBe("policy_not_accepted");
    // Accepting the newer version counts: the newest acceptance is the one checked, not the first.
    await accept(w, "candidate", "candidate", "1.1");
    expect(await status(w, "candidate")).toMatchObject({ due: false, accepted: { version: "1.1" } });
    expect(await gate()).not.toBe("policy_not_accepted");
    expect((await rows(w)).acceptances.map((a) => a.version)).toEqual(["1.0", "1.1"]);
  });

  it("is never implied: finishing onboarding after a version is published doesn't accept it", async () => {
    const w = await buildRolesWorld();
    await publish(w, "candidate", "1.0");
    const fresh = await w.t.run((ctx) => insertUser(ctx, "fresh", "candidate"));
    const me = w.t.withIdentity(who("fresh"));
    await me.mutation(api.candidate.account.saveProfile, { name: "Fresh Person", linkedinUrl: "https://www.linkedin.com/in/fresh", bio: "New here." });
    await me.mutation(api.candidate.account.saveConsent, { version: (await me.query(api.candidate.account.status, {})).consentVersion, points: { age: true, score: true, reveal: true, human: true } });
    await me.mutation(api.candidate.account.attestRights, { confirmed: true });
    expect(await me.query(api.policy.policies.status, {})).toMatchObject({ due: true, accepted: null });
    expect((await rows(w)).acceptances.filter((a) => a.userId === fresh)).toEqual([]);
  });
});

describe("accepting", () => {
  it("records the version the page showed, for the caller's own policy only", async () => {
    const w = await buildRolesWorld();
    await publish(w, "candidate", "1.1");
    await publish(w, "employer", "2.0");
    expect(await outcome(accept(w, "candidate", "employer", "2.0"))).toBe("wrong_policy");
    expect(await outcome(accept(w, "admin", "candidate", "1.1"))).toBe("wrong_policy");
    expect(await outcome(accept(w, "operator", "employer", "2.0"))).toBe("wrong_policy");
    expect(await outcome(accept(w, "candidate", "nonsense", "1.1"))).toBe("wrong_policy");
    // A page showing an older version can't accept the newer one.
    expect(await outcome(accept(w, "candidate", "candidate", "1.0"))).toBe("policy_version_changed");
    expect(await rows(w)).toMatchObject({ acceptances: [] });
    expect(await outcome(accept(w, "candidate", "candidate", "1.1"))).toBe("ok");
    expect(await outcome(accept(w, "admin", "employer", "2.0"))).toBe("ok");
    const accepted = (await rows(w)).acceptances.map((a) => [a.userId, a.kind, a.version]);
    expect(accepted).toEqual([[w.ids.candidate, "candidate", "1.1"], [w.ids.admin, "employer", "2.0"]]);
    // Accepting again changes nothing.
    expect(await outcome(accept(w, "candidate", "candidate", "1.1"))).toBe("ok");
    expect((await rows(w)).acceptances).toHaveLength(2);
    // Acceptances are the person's own records, not operator actions: no audit entry beyond the two publications.
    expect((await audit(w)).map((e) => e.action)).toEqual(["policy.publish.candidate", "policy.publish.employer"]);
  });

  it("needs a signed-in account", async () => {
    const w = await buildRolesWorld();
    await publish(w, "candidate", "1.1");
    expect(await outcome(w.t.mutation(api.policy.policies.accept, { kind: "candidate", version: "1.1" }))).toBe("forbidden");
    expect(await outcome(w.t.query(api.policy.policies.status, {}))).toBe("forbidden");
    expect(await outcome(accept(w, "ghost", "candidate", "1.1"))).toBe("forbidden");
  });
});

describe("the employer terms: employer operations refused until accepted", () => {
  it("refuses every employer operation of every employer user, then gives back exactly what was allowed", async () => {
    const w = await richWorld();
    const requests = employerRequests(w);
    const names = ["admin", "recruiter", "manager", "unassigned"];
    const before = new Map<string, unknown>();
    for (const name of names) for (const r of requests) before.set(`${name} ${r.op}`, await ask(w, name, r));

    await publish(w, "employer", "2.0");
    for (const name of names) for (const r of requests) expect(await ask(w, name, r), `${name} ${r.op}`).toEqual({ allowed: false, reason: "policy_not_accepted" });
    // A candidate's and an operator's operations don't depend on the employer terms, and candidates aren't hidden.
    expect((await ask(w, "candidate", { op: "candidate.self" })).allowed).toBe(true);
    expect((await ask(w, "operator", { op: "operator.home" })).allowed).toBe(true);
    expect(await w.t.run((ctx) => candidateGate(ctx, { companyId: w.ids.company, jobId: w.ids.job, candidateId: w.ids.candidate }))).toBeNull();
    // The employer user's own rows stay open: their account, notifications and the accept itself.
    for (const op of ["self.account", "self.notifications", "self.policyAcceptance"] as const) expect((await ask(w, "admin", { op })).allowed, op).toBe(true);

    for (const name of names) await accept(w, name, "employer", "2.0");
    for (const name of names) for (const r of requests) expect(await ask(w, name, r), `${name} ${r.op}`).toEqual(before.get(`${name} ${r.op}`));
  });

  it("is each person's own: one Admin accepting doesn't open anything for a teammate", async () => {
    const w = await richWorld();
    await publish(w, "employer", "2.0");
    await accept(w, "admin", "employer", "2.0");
    const settings = { op: "employer.companySettings", companyId: w.ids.company } as const;
    expect((await ask(w, "admin", settings)).allowed).toBe(true);
    expect(await ask(w, "recruiter", { op: "employer.jobs", companyId: w.ids.company, access: "draft" })).toEqual({ allowed: false, reason: "policy_not_accepted" });
  });

  it("covers a new employer user before they set up a company", async () => {
    const w = await buildRolesWorld();
    await w.t.run((ctx) => insertUser(ctx, "newhire", "recruiter"));
    expect((await ask(w, "newhire", { op: "employer.companySetup" })).allowed).toBe(true);
    await publish(w, "employer", "1.0");
    expect(await ask(w, "newhire", { op: "employer.companySetup" })).toEqual({ allowed: false, reason: "policy_not_accepted" });
    await accept(w, "newhire", "employer", "1.0");
    expect((await ask(w, "newhire", { op: "employer.companySetup" })).allowed).toBe(true);
  });
});

describe("the workspace gate", () => {
  const gate = (w: RolesWorld, name: string, area: "candidate" | "recruiter" | "manager" | "operator", page: string) =>
    as(w, name).query(api.workspace.shell.gate, { area, page });

  it("shows the update to whoever must accept, before any page of their workspace, until they do", async () => {
    const w = await buildRolesWorld();
    await publish(w, "candidate", "1.1");
    await publish(w, "employer", "2.0");
    expect((await gate(w, "candidate", "candidate", "evidence")).decision).toEqual({ kind: "policy-update", policy: "candidate" });
    expect((await gate(w, "admin", "recruiter", "company")).decision).toEqual({ kind: "policy-update", policy: "employer" });
    expect((await gate(w, "recruiter", "recruiter", "jobs")).decision).toEqual({ kind: "policy-update", policy: "employer" });
    expect((await gate(w, "manager", "manager", "minbox")).decision).toEqual({ kind: "policy-update", policy: "employer" });
    expect((await gate(w, "operator", "operator", "home")).decision).toEqual({ kind: "open" });
    await accept(w, "candidate", "candidate", "1.1");
    expect((await gate(w, "candidate", "candidate", "evidence")).decision).toEqual({ kind: "open" });
    expect((await gate(w, "admin", "recruiter", "company")).decision).toEqual({ kind: "policy-update", policy: "employer" });
  });

  it("leaves maintenance and access rules first", async () => {
    const w = await buildRolesWorld();
    await publish(w, "candidate", "1.1");
    expect((await gate(w, "candidate", "operator", "home")).decision).toMatchObject({ kind: "access-denied", need: "Operator" });
    await as(w, "operator").mutation(api.instance.settings.setMaintenance, { on: true });
    expect((await gate(w, "candidate", "candidate", "evidence")).decision).toEqual({ kind: "maintenance" });
  });
});

describe("Global Privacy Control", () => {
  it("records the signal once on the account; a second signal changes nothing", async () => {
    const w = await buildRolesWorld();
    expect(await as(w, "candidate").mutation(api.policy.policies.recordGpc, {})).toEqual({ recorded: true });
    expect(await as(w, "candidate").mutation(api.policy.policies.recordGpc, {})).toEqual({ recorded: false });
    expect(await as(w, "admin").mutation(api.policy.policies.recordGpc, {})).toEqual({ recorded: true });
    expect((await rows(w)).gpc.map((g) => g.userId)).toEqual([w.ids.candidate, w.ids.admin]);
    expect(await outcome(w.t.mutation(api.policy.policies.recordGpc, {}))).toBe("forbidden");
    expect(await outcome(as(w, "ghost").mutation(api.policy.policies.recordGpc, {}))).toBe("forbidden");
  });

  it("works whatever the policy state: it never waits on an acceptance", async () => {
    const w = await buildRolesWorld();
    await publish(w, "employer", "2.0");
    expect(await as(w, "admin").mutation(api.policy.policies.recordGpc, {})).toEqual({ recorded: true });
  });
});

describe("the candidate's records: Activity and export", () => {
  it("lists their acceptances, newest first, and the GPC record; only their own", async () => {
    const w = await buildRolesWorld();
    expect(await as(w, "candidate").query(api.policy.policies.records, {})).toEqual({ acceptances: [], globalPrivacyControl: null });
    await publish(w, "candidate", "1.0");
    await accept(w, "candidate", "candidate", "1.0");
    await publish(w, "candidate", "1.1");
    await accept(w, "candidate", "candidate", "1.1");
    await accept(w, "candidate2", "candidate", "1.1");
    await as(w, "candidate").mutation(api.policy.policies.recordGpc, {});
    const records = await as(w, "candidate").query(api.policy.policies.records, {});
    expect(records.acceptances.map((a) => [a.kind, a.version])).toEqual([["candidate", "1.1"], ["candidate", "1.0"]]);
    expect(records.globalPrivacyControl).toEqual({ at: expect.any(Number) });
    expect(await as(w, "candidate2").query(api.policy.policies.records, {})).toMatchObject({ globalPrivacyControl: null });
    expect(await outcome(w.t.query(api.policy.policies.records, {}))).toBe("forbidden");
  });

  it("keeps the newest 200 across both kinds when a person has more", async () => {
    const w = await buildRolesWorld();
    await publish(w, "candidate", "1.0");
    await publish(w, "employer", "1.0");
    await w.t.run(async (ctx) => {
      const versionOf = async (kind: "candidate" | "employer") => (await ctx.db.query("policyVersions").withIndex("by_kind", (q) => q.eq("kind", kind)).first())!._id;
      const candidateVersion = await versionOf("candidate");
      const employerVersion = await versionOf("employer");
      // Older rows of the kind that sorts last, inserted after newer rows of the other kind: neither index order nor
      // insertion order alone puts the newest first.
      for (let i = 0; i < 205; i++) await ctx.db.insert("policyAcceptances", { userId: w.ids.candidate, kind: "candidate", versionId: candidateVersion, version: "1.0", at: 1000 + i });
      for (let i = 0; i < 3; i++) await ctx.db.insert("policyAcceptances", { userId: w.ids.candidate, kind: "employer", versionId: employerVersion, version: "1.0", at: 1 + i });
    });
    const records = await as(w, "candidate").query(api.policy.policies.records, {});
    expect(records.acceptances).toHaveLength(200);
    expect(records.acceptances[0]).toEqual({ kind: "candidate", version: "1.0", at: 1204 });
    expect(records.acceptances[199]).toEqual({ kind: "candidate", version: "1.0", at: 1005 });
  });

  it("puts them in the candidate's export, and nobody else's", async () => {
    const w = await buildRolesWorld();
    await publish(w, "candidate", "1.1");
    await accept(w, "candidate", "candidate", "1.1");
    await accept(w, "candidate2", "candidate", "1.1");
    await as(w, "candidate").mutation(api.policy.policies.recordGpc, {});
    const exported = await as(w, "candidate").query(api.candidate.exportData.exportData, {});
    expect(exported.policyAcceptances).toEqual([{ kind: "candidate", version: "1.1", at: expect.any(Number) }]);
    expect(exported.globalPrivacyControl).toEqual({ at: expect.any(Number) });
    const other = await as(w, "candidate2").query(api.candidate.exportData.exportData, {});
    expect(other.globalPrivacyControl).toBeNull();
    expect(JSON.stringify(exported)).not.toContain(w.ids.operator);
  });
});

