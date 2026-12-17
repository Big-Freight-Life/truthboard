import { describe, expect, it } from "vitest";
import type { Id } from "../_generated/dataModel";
import type { AuthzRequest, Capability, DenyReason } from "./contract";
import { authorize } from "./index";
import { assignRound, buildRolesWorld, grant, setMembership, share, who, type RolesWorld, recordSession } from "./world.test-helper";

// Z1: rev 8 roles. Every allow below is earned by setting up exactly what the rule needs; every deny checks the reason.
const ask = (w: RolesWorld, name: string | null, request: AuthzRequest) =>
  (name ? w.t.withIdentity(who(name)) : w.t).run((ctx) => authorize(ctx, request));
const denied = (reason: DenyReason) => ({ allowed: false, reason });
const allowedFor = async (w: RolesWorld, name: string, request: AuthzRequest) => (await ask(w, name, request)).allowed;

const masked = (w: RolesWorld) => ({ op: "employer.maskedCandidate", jobId: w.ids.job, candidateId: w.ids.candidate }) as const;
const shared = (w: RolesWorld) => ({ op: "employer.sharedCandidate", jobId: w.ids.job, candidateId: w.ids.candidate }) as const;
const comment = (w: RolesWorld) => ({ op: "employer.comment", jobId: w.ids.job, candidateId: w.ids.candidate }) as const;
const feedback = (w: RolesWorld, access: "give" | "read", roundId: Id<"interviewRounds"> = w.ids.round) =>
  ({ op: "employer.interviewFeedback", jobId: w.ids.job, candidateId: w.ids.candidate, roundId, access }) as const;
const shareWith = (w: RolesWorld, hiringManagerId: Id<"users">) =>
  ({ op: "employer.share", jobId: w.ids.job, candidateId: w.ids.candidate, hiringManagerId }) as const;

describe("hiring managers never reach the review or identity operations", () => {
  it("refuses the masked list, the masked candidate and identity to an assigned hiring manager, even with a share", async () => {
    const w = await buildRolesWorld();
    await share(w);
    expect(await ask(w, "manager", { op: "employer.maskedCandidates", jobId: w.ids.job })).toEqual(denied("role_cannot_review"));
    expect(await ask(w, "manager", masked(w))).toEqual(denied("role_cannot_review"));
    expect(await ask(w, "manager", { op: "employer.identity", jobId: w.ids.job, candidateId: w.ids.candidate })).toEqual(denied("role_cannot_review"));
  });
  it("never gives a hiring manager identity, even when the sharing recruiter holds a grant", async () => {
    const w = await buildRolesWorld();
    await share(w);
    await grant(w, w.ids.recruiter);
    expect(await allowedFor(w, "recruiter", { op: "employer.identity", jobId: w.ids.job, candidateId: w.ids.candidate })).toBe(true);
    expect(await ask(w, "manager", { op: "employer.identity", jobId: w.ids.job, candidateId: w.ids.candidate })).toEqual(denied("role_cannot_review"));
  });
  it("never gives a hiring manager identity, even with a grant row in their own name", async () => {
    const w = await buildRolesWorld();
    await share(w);
    await grant(w, w.ids.manager);
    expect(await ask(w, "manager", { op: "employer.identity", jobId: w.ids.job, candidateId: w.ids.candidate })).toEqual(denied("role_cannot_review"));
  });
  it("lets an Admin review, as before", async () => {
    const w = await buildRolesWorld();
    expect(await allowedFor(w, "admin", masked(w))).toBe(true);
  });
});

describe("employer.sharedCandidate", () => {
  it("allows an assigned hiring manager a candidate shared with them, as a masked share capability", async () => {
    const w = await buildRolesWorld();
    await share(w);
    const decision = await ask(w, "manager", shared(w));
    expect(decision.allowed).toBe(true);
    if (decision.allowed) {
      expect(decision.capability).toMatchObject({ op: "employer.sharedCandidate", via: "share", companyId: w.ids.company, jobId: w.ids.job, candidateId: w.ids.candidate });
      expect(decision.capability.actor?.userId).toBe(w.ids.manager);
    }
  });
  it("refuses without a share, with an ended share, or with a share for someone or something else", async () => {
    const w = await buildRolesWorld();
    expect(await ask(w, "manager", shared(w))).toEqual(denied("no_active_share"));
    const ended = await share(w, { status: "ended" });
    expect(await ask(w, "manager", shared(w))).toEqual(denied("no_active_share"));
    await w.t.run((ctx) => ctx.db.delete(ended));
    await share(w, { manager: w.ids.unassigned });
    await share(w, { candidate: w.ids.otherCandidate });
    expect(await ask(w, "manager", shared(w))).toEqual(denied("no_active_share"));
  });
  it("refuses a hiring manager not assigned to the job, or whose assignment was removed", async () => {
    const w = await buildRolesWorld();
    await share(w, { manager: w.ids.unassigned });
    expect(await ask(w, "unassigned", shared(w))).toEqual(denied("not_assigned_to_job"));
    await share(w);
    await w.t.run(async (ctx) => {
      const row = (await ctx.db.query("jobAccess").collect()).find((r) => r.userId === w.ids.manager)!;
      await ctx.db.patch(row._id, { status: "removed" });
    });
    expect(await ask(w, "manager", shared(w))).toEqual(denied("not_assigned_to_job"));
  });
  it("ends the share's effect when the person who shared is removed or no longer an Admin or Recruiter", async () => {
    for (const patch of [{ status: "removed" as const }, { role: "hiring_manager" as const }, { role: "viewer" as const }]) {
      const w = await buildRolesWorld();
      await share(w);
      await setMembership(w, w.ids.recruiter, patch);
      expect(await ask(w, "manager", shared(w)), JSON.stringify(patch)).toEqual(denied("no_active_share"));
    }
  });
  it("ignores a share row that names another company for this job", async () => {
    const w = await buildRolesWorld();
    await w.t.run((ctx) =>
      ctx.db.insert("shares", { companyId: w.ids.otherCompany, jobId: w.ids.job, candidateId: w.ids.candidate, hiringManagerId: w.ids.manager, sharedById: w.ids.recruiter, status: "active", createdAt: 1 }),
    );
    expect(await ask(w, "manager", shared(w))).toEqual(denied("no_active_share"));
  });
  it("refuses a share made by someone outside the company", async () => {
    const w = await buildRolesWorld();
    await share(w, { sharedBy: w.ids.outsider });
    expect(await ask(w, "manager", shared(w))).toEqual(denied("no_active_share"));
  });
  it("refuses Admins and Recruiters (they review instead), viewers, other companies' hiring managers and other platform roles", async () => {
    const w = await buildRolesWorld();
    await share(w);
    expect(await ask(w, "admin", shared(w))).toEqual(denied("role_cannot_review"));
    expect(await ask(w, "recruiter", shared(w))).toEqual(denied("role_cannot_review"));
    expect(await ask(w, "viewer", shared(w))).toEqual(denied("role_cannot_review"));
    expect(await ask(w, "otherManager", shared(w))).toEqual(denied("not_a_member"));
    expect(await ask(w, "candidate", shared(w))).toEqual(denied("wrong_role"));
    expect(await ask(w, "operator", shared(w))).toEqual(denied("wrong_role"));
    expect(await ask(w, null, shared(w))).toEqual(denied("not_authenticated"));
  });
  it("refuses a removed hiring manager on the next call", async () => {
    const w = await buildRolesWorld();
    await share(w);
    expect(await allowedFor(w, "manager", shared(w))).toBe(true);
    await setMembership(w, w.ids.manager, { status: "removed" });
    expect(await ask(w, "manager", shared(w))).toEqual(denied("membership_removed"));
  });
});

describe("employer.share", () => {
  it("lets an Admin or Recruiter who may review the candidate share with an assigned hiring manager", async () => {
    const w = await buildRolesWorld();
    for (const name of ["recruiter", "admin"]) {
      const decision = await ask(w, name, shareWith(w, w.ids.manager));
      expect(decision.allowed, name).toBe(true);
      if (decision.allowed) expect(decision.capability).toMatchObject({ op: "employer.share", via: "review", jobId: w.ids.job, candidateId: w.ids.candidate });
    }
  });
  it("refuses a target who is not an active, assigned hiring manager of the job's company", async () => {
    const w = await buildRolesWorld();
    for (const target of [w.ids.unassigned, w.ids.otherManager, w.ids.recruiter, w.ids.admin, w.ids.viewer, w.ids.candidate, w.ids.outsider]) {
      expect(await ask(w, "recruiter", shareWith(w, target))).toEqual(denied("share_target_invalid"));
    }
    await setMembership(w, w.ids.manager, { status: "removed" });
    expect(await ask(w, "recruiter", shareWith(w, w.ids.manager))).toEqual(denied("share_target_invalid"));
  });
  it("refuses an Admin, Recruiter or viewer as the target even when assigned to the job", async () => {
    const w = await buildRolesWorld();
    await w.t.run(async (ctx) => {
      for (const userId of [w.ids.recruiter, w.ids.admin, w.ids.viewer]) await ctx.db.insert("jobAccess", { companyId: w.ids.company, jobId: w.ids.job, userId, status: "active" });
    });
    for (const target of [w.ids.recruiter, w.ids.admin, w.ids.viewer]) expect(await ask(w, "recruiter", shareWith(w, target))).toEqual(denied("share_target_invalid"));
  });
  it("refuses hiring managers and viewers as sharers", async () => {
    const w = await buildRolesWorld();
    await share(w);
    expect(await ask(w, "manager", shareWith(w, w.ids.manager))).toEqual(denied("role_cannot_review"));
    expect(await ask(w, "viewer", shareWith(w, w.ids.manager))).toEqual(denied("role_cannot_review"));
  });
});

describe("employer.comment", () => {
  it("allows Admins and Recruiters through review and an assigned hiring manager only through a share", async () => {
    const w = await buildRolesWorld();
    for (const name of ["recruiter", "admin"]) {
      const decision = await ask(w, name, comment(w));
      expect(decision.allowed && decision.capability.via, name).toBe("review");
    }
    expect(await ask(w, "manager", comment(w))).toEqual(denied("no_active_share"));
    await share(w);
    const decision = await ask(w, "manager", comment(w));
    expect(decision.allowed && decision.capability.via).toBe("share");
  });
  it("refuses viewers, unassigned hiring managers and members of other companies", async () => {
    const w = await buildRolesWorld();
    await share(w, { manager: w.ids.unassigned });
    expect(await ask(w, "viewer", comment(w))).toEqual(denied("role_cannot_review"));
    expect(await ask(w, "unassigned", comment(w))).toEqual(denied("not_assigned_to_job"));
    expect(await ask(w, "outsider", comment(w))).toEqual(denied("not_a_member"));
  });
});

describe("employer.interviewFeedback", () => {
  it("needs an active reveal grant on the job for the candidate, whoever revealed", async () => {
    const w = await buildRolesWorld();
    await assignRound(w, w.ids.recruiter, w.ids.admin);
    expect(await ask(w, "admin", feedback(w, "give"))).toEqual(denied("no_active_grant"));
    await grant(w, w.ids.recruiter, { status: "revoked" });
    await grant(w, w.ids.recruiter, { candidate: w.ids.otherCandidate });
    expect(await ask(w, "admin", feedback(w, "give"))).toEqual(denied("no_active_grant"));
    await grant(w, w.ids.recruiter);
    const decision = await ask(w, "admin", feedback(w, "give"));
    expect(decision.allowed).toBe(true);
    if (decision.allowed) expect(decision.capability).toMatchObject({ op: "employer.interviewFeedback", roundId: w.ids.round, via: "review" });
  });
  it("ignores a grant row that names another company for this job", async () => {
    const w = await buildRolesWorld();
    await assignRound(w, w.ids.admin);
    await w.t.run((ctx) =>
      ctx.db.insert("revealGrants", { recruiterId: w.ids.outsider, companyId: w.ids.otherCompany, jobId: w.ids.job, candidateId: w.ids.candidate, status: "active", createdAt: 1 }),
    );
    expect(await ask(w, "admin", feedback(w, "give"))).toEqual(denied("no_active_grant"));
    // Even when the holder is an active Recruiter of this company, a grant naming another company does not count.
    await w.t.run((ctx) =>
      ctx.db.insert("revealGrants", { recruiterId: w.ids.recruiter, companyId: w.ids.otherCompany, jobId: w.ids.job, candidateId: w.ids.candidate, status: "active", createdAt: 1 }),
    );
    expect(await ask(w, "admin", feedback(w, "give"))).toEqual(denied("no_active_grant"));
  });
  it("refuses a round that names this job but another company", async () => {
    const w = await buildRolesWorld();
    await grant(w, w.ids.recruiter);
    const forged = await w.t.run((ctx) => ctx.db.insert("interviewRounds", { companyId: w.ids.otherCompany, jobId: w.ids.job, interviewerIds: [w.ids.recruiter] }));
    expect(await ask(w, "recruiter", feedback(w, "give", forged))).toEqual(denied("round_not_found"));
  });
  it("counts a grant only while its holder is still an active Admin or Recruiter of the company", async () => {
    for (const patch of [{ status: "removed" as const }, { role: "hiring_manager" as const }, { role: "viewer" as const }]) {
      const w = await buildRolesWorld();
      await assignRound(w, w.ids.admin);
      await grant(w, w.ids.recruiter);
      expect(await allowedFor(w, "admin", feedback(w, "give"))).toBe(true);
      await setMembership(w, w.ids.recruiter, patch);
      expect(await ask(w, "admin", feedback(w, "give")), JSON.stringify(patch)).toEqual(denied("no_active_grant"));
    }
  });
  it("lets only assigned interviewers give feedback", async () => {
    const w = await buildRolesWorld();
    await grant(w, w.ids.recruiter);
    await share(w);
    for (const name of ["recruiter", "admin", "manager"]) expect(await ask(w, name, feedback(w, "give")), name).toEqual(denied("not_assigned_to_round"));
    await assignRound(w, w.ids.recruiter, w.ids.admin, w.ids.manager);
    for (const name of ["recruiter", "admin", "manager"]) expect(await allowedFor(w, name, feedback(w, "give")), name).toBe(true);
  });
  it("lets Admins and Recruiters on the job read without being assigned, but a hiring manager only when assigned", async () => {
    const w = await buildRolesWorld();
    await grant(w, w.ids.recruiter);
    await share(w);
    expect(await allowedFor(w, "admin", feedback(w, "read"))).toBe(true);
    expect(await ask(w, "manager", feedback(w, "read"))).toEqual(denied("not_assigned_to_round"));
    await assignRound(w, w.ids.manager);
    expect(await allowedFor(w, "manager", feedback(w, "read"))).toBe(true);
  });
  it("needs the hiring manager's share as well as the assignment", async () => {
    const w = await buildRolesWorld();
    await grant(w, w.ids.recruiter);
    await assignRound(w, w.ids.manager);
    expect(await ask(w, "manager", feedback(w, "give"))).toEqual(denied("no_active_share"));
  });
  it("refuses a round of another job", async () => {
    const w = await buildRolesWorld();
    await grant(w, w.ids.recruiter);
    await w.t.run((ctx) => ctx.db.patch(w.ids.otherRound, { interviewerIds: [w.ids.recruiter] }));
    expect(await ask(w, "recruiter", feedback(w, "give", w.ids.otherRound))).toEqual(denied("round_not_found"));
  });
  it("refuses viewers even when assigned", async () => {
    const w = await buildRolesWorld();
    await grant(w, w.ids.recruiter);
    await assignRound(w, w.ids.viewer);
    expect(await ask(w, "viewer", feedback(w, "give"))).toEqual(denied("role_cannot_review"));
  });
});

describe("every candidate-level operation re-checks company, job and candidate on every call", () => {
  type Breaker = { name: string; reason: DenyReason; apply: (w: RolesWorld) => Promise<unknown> };
  const breakers: Breaker[] = [
    ...(["unreviewed", "needs-info", "rejected", "suspended"] as const).map((status) => ({
      name: `company ${status}`,
      reason: "company_not_approved" as const,
      apply: (w: RolesWorld) => w.t.run((ctx) => ctx.db.patch(w.ids.company, { status })),
    })),
    { name: "domain unverified", reason: "company_domain_unverified", apply: (w) => w.t.run((ctx) => ctx.db.patch(w.ids.company, { domainVerified: false })) },
    ...(["draft", "closed"] as const).map((status) => ({
      name: `job ${status}`,
      reason: "job_not_open" as const,
      apply: (w: RolesWorld) => w.t.run((ctx) => ctx.db.patch(w.ids.job, { status })),
    })),
    {
      name: "candidate hidden",
      reason: "candidate_hidden",
      apply: (w) => w.t.run(async (ctx) => {
        const s = (await ctx.db.query("candidateSettings").collect()).find((r) => r.userId === w.ids.candidate)!;
        await ctx.db.patch(s._id, { visible: false });
      }),
    },
    {
      name: "candidate deleted",
      reason: "candidate_deleted",
      apply: (w) => w.t.run(async (ctx) => {
        const s = (await ctx.db.query("candidateSettings").collect()).find((r) => r.userId === w.ids.candidate)!;
        await ctx.db.patch(s._id, { deleted: true });
      }),
    },
    { name: "candidate blocks company", reason: "candidate_blocks_company", apply: (w) => w.t.run((ctx) => ctx.db.insert("blocks", { candidateId: w.ids.candidate, companyId: w.ids.company })) },
    {
      name: "eligibility denied",
      reason: "eligibility_not_allowed",
      apply: (w) => w.t.run(async (ctx) => {
        const e = (await ctx.db.query("eligibilityDecisions").collect()).find((r) => r.candidateId === w.ids.candidate)!;
        await ctx.db.patch(e._id, { outcome: "deny" });
      }),
    },
  ];
  const cases: { label: string; who: string; request: (w: RolesWorld) => AuthzRequest }[] = [
    { label: "shared candidate", who: "manager", request: shared },
    { label: "comment through a share", who: "manager", request: comment },
    { label: "comment through review", who: "recruiter", request: comment },
    { label: "share", who: "recruiter", request: (w) => shareWith(w, w.ids.manager) },
    { label: "give feedback", who: "manager", request: (w) => feedback(w, "give") },
    { label: "read feedback", who: "admin", request: (w) => feedback(w, "read") },
  ];
  for (const c of cases) {
    for (const b of breakers) {
      it(`${c.who}, ${c.label}: ${b.name}`, async () => {
        const w = await buildRolesWorld();
        await share(w);
        await grant(w, w.ids.recruiter);
        await assignRound(w, w.ids.manager, w.ids.recruiter, w.ids.admin);
        const request = c.request(w);
        expect(await allowedFor(w, c.who, request)).toBe(true);
        await b.apply(w);
        expect(await ask(w, c.who, request)).toEqual(denied(b.reason));
      });
    }
  }
});

describe("employer.jobRequest", () => {
  const jr = (w: RolesWorld, access: "write" | "read" | "decide") => ({ op: "employer.jobRequest", companyId: w.ids.company, access }) as const;

  it("lets only hiring managers write, Admins and hiring managers read, and Admins decide", async () => {
    const w = await buildRolesWorld();
    const table: [string, "write" | "read" | "decide", boolean][] = [
      ["manager", "write", true], ["unassigned", "write", true], ["admin", "write", false], ["recruiter", "write", false], ["viewer", "write", false],
      ["manager", "read", true], ["admin", "read", true], ["recruiter", "read", false], ["viewer", "read", false],
      ["admin", "decide", true], ["manager", "decide", false], ["recruiter", "decide", false], ["viewer", "decide", false],
    ];
    for (const [name, access, expected] of table) expect(await allowedFor(w, name, jr(w, access)), `${name} ${access}`).toBe(expected);
  });
  it("tells the reader whose requests to show: the hiring manager's own, or all for an Admin", async () => {
    const w = await buildRolesWorld();
    const mine = await ask(w, "manager", jr(w, "read"));
    expect(mine.allowed && mine.capability.companyRole).toBe("hiring_manager");
    const all = await ask(w, "admin", jr(w, "read"));
    expect(all.allowed && all.capability.companyRole).toBe("admin");
  });
  it("lets only the named approver decide while they are an active Admin of this company", async () => {
    const w = await buildRolesWorld();
    const second = await w.t.run(async (ctx) => {
      const id = await ctx.db.insert("users", { role: "recruiter", createdAt: 1 });
      await ctx.db.insert("identities", { provider: "stand-in", subject: "admin2", tokenIdentifier: "x|admin2", userId: id, createdAt: 1 });
      await recordSession(ctx, "admin2", id);
      await ctx.db.insert("memberships", { companyId: w.ids.company, userId: id, role: "admin", status: "active" });
      await ctx.db.insert("companySettings", { companyId: w.ids.company, jobRequestApproverId: id });
      return id;
    });
    expect(await ask(w, "admin", jr(w, "decide"))).toEqual(denied("not_named_approver"));
    expect(await allowedFor(w, "admin2", jr(w, "decide"))).toBe(true);
    // The named Admin changes role or leaves: any active Admin may decide again.
    await setMembership(w, second, { role: "recruiter" });
    expect(await allowedFor(w, "admin", jr(w, "decide"))).toBe(true);
    await setMembership(w, second, { role: "admin", status: "removed" });
    expect(await allowedFor(w, "admin", jr(w, "decide"))).toBe(true);
    expect(await ask(w, "admin2", jr(w, "decide"))).toEqual(denied("membership_removed"));
  });
  it("ignores a named approver who is an Admin of another company", async () => {
    const w = await buildRolesWorld();
    await w.t.run((ctx) => ctx.db.insert("companySettings", { companyId: w.ids.company, jobRequestApproverId: w.ids.outsider }));
    expect(await allowedFor(w, "admin", jr(w, "decide"))).toBe(true);
    expect(await ask(w, "outsider", jr(w, "decide"))).toEqual(denied("not_a_member"));
  });
  it("reads another company's settings never: the approver is looked up for the requested company only", async () => {
    const w = await buildRolesWorld();
    await w.t.run(async (ctx) => {
      const id = await ctx.db.insert("users", { role: "recruiter", createdAt: 1 });
      await ctx.db.insert("memberships", { companyId: w.ids.company, userId: id, role: "admin", status: "active" });
      // Another company's settings name an active Admin of this company: that must not restrict this company.
      await ctx.db.insert("companySettings", { companyId: w.ids.otherCompany, jobRequestApproverId: id });
    });
    expect(await allowedFor(w, "admin", jr(w, "decide"))).toBe(true);
  });
  it("refuses non-members, removed members and other platform roles", async () => {
    const w = await buildRolesWorld();
    expect(await ask(w, "otherManager", jr(w, "write"))).toEqual(denied("not_a_member"));
    await setMembership(w, w.ids.manager, { status: "removed" });
    expect(await ask(w, "manager", jr(w, "write"))).toEqual(denied("membership_removed"));
    expect(await ask(w, "candidate", jr(w, "read"))).toEqual(denied("wrong_role"));
    expect(await ask(w, "operator", jr(w, "read"))).toEqual(denied("wrong_role"));
  });
});

describe("employer metadata operations", () => {
  it("company settings: Admins only", async () => {
    const w = await buildRolesWorld();
    const req = { op: "employer.companySettings", companyId: w.ids.company } as const;
    for (const [name, expected] of [["admin", true], ["recruiter", false], ["manager", false], ["viewer", false], ["outsider", false]] as const) {
      expect(await allowedFor(w, name, req), name).toBe(expected);
    }
    expect(await ask(w, "recruiter", req)).toEqual(denied("role_cannot_review"));
    expect(await ask(w, "outsider", req)).toEqual(denied("not_a_member"));
  });
  it("jobs: Admins and Recruiters, for drafts and for publishing", async () => {
    const w = await buildRolesWorld();
    for (const access of ["draft", "publish"] as const) {
      const req = { op: "employer.jobs", companyId: w.ids.company, access } as const;
      for (const [name, expected] of [["admin", true], ["recruiter", true], ["manager", false], ["viewer", false], ["outsider", false]] as const) {
        expect(await allowedFor(w, name, req), `${name} ${access}`).toBe(expected);
      }
    }
  });
  it("jobs: a company that is not approved, or whose domain is unverified, may draft but never publish", async () => {
    for (const status of ["unreviewed", "needs-info", "rejected", "suspended"] as const) {
      const w = await buildRolesWorld();
      await w.t.run((ctx) => ctx.db.patch(w.ids.company, { status }));
      expect(await allowedFor(w, "recruiter", { op: "employer.jobs", companyId: w.ids.company, access: "draft" }), status).toBe(true);
      expect(await ask(w, "recruiter", { op: "employer.jobs", companyId: w.ids.company, access: "publish" }), status).toEqual(denied("company_not_approved"));
    }
    const w = await buildRolesWorld();
    await w.t.run((ctx) => ctx.db.patch(w.ids.company, { domainVerified: false }));
    expect(await allowedFor(w, "admin", { op: "employer.jobs", companyId: w.ids.company, access: "draft" })).toBe(true);
    expect(await ask(w, "admin", { op: "employer.jobs", companyId: w.ids.company, access: "publish" })).toEqual(denied("company_domain_unverified"));
  });
  it("job results: Admins and Recruiters, for a published or closed job of their own company", async () => {
    const w = await buildRolesWorld();
    const req = { op: "employer.results", jobId: w.ids.job } as const;
    for (const [name, expected] of [["admin", true], ["recruiter", true], ["manager", false], ["viewer", false], ["outsider", false]] as const) {
      expect(await allowedFor(w, name, req), name).toBe(expected);
    }
    await w.t.run((ctx) => ctx.db.patch(w.ids.job, { status: "closed" }));
    expect(await allowedFor(w, "recruiter", req)).toBe(true);
    await w.t.run((ctx) => ctx.db.patch(w.ids.job, { status: "draft" }));
    expect(await ask(w, "recruiter", req)).toEqual(denied("job_not_open"));
    expect(await ask(w, "recruiter", { op: "employer.results", jobId: w.ids.otherJob })).toEqual(denied("not_a_member"));
  });
  it("results summary: Admins only", async () => {
    const w = await buildRolesWorld();
    const req = { op: "employer.resultsSummary", companyId: w.ids.company } as const;
    for (const [name, expected] of [["admin", true], ["recruiter", false], ["manager", false], ["viewer", false], ["outsider", false]] as const) {
      expect(await allowedFor(w, name, req), name).toBe(expected);
    }
  });
  it("invite tallies: every tally for Admins and Recruiters; own referral counts for any member on the job", async () => {
    const w = await buildRolesWorld();
    const job = { op: "employer.inviteTallies", jobId: w.ids.job, view: "job" } as const;
    const own = { op: "employer.inviteTallies", jobId: w.ids.job, view: "ownReferral" } as const;
    for (const [name, expected] of [["admin", true], ["recruiter", true], ["manager", false], ["viewer", false], ["outsider", false]] as const) {
      expect(await allowedFor(w, name, job), name).toBe(expected);
    }
    for (const [name, expected] of [["admin", true], ["recruiter", true], ["manager", true], ["unassigned", false], ["viewer", false], ["outsider", false]] as const) {
      expect(await allowedFor(w, name, own), name).toBe(expected);
    }
    expect(await ask(w, "unassigned", own)).toEqual(denied("not_assigned_to_job"));
    await w.t.run((ctx) => ctx.db.patch(w.ids.job, { status: "draft" }));
    expect(await ask(w, "admin", job)).toEqual(denied("job_not_open"));
  });
  it("refuses candidates, operators and anonymous callers every metadata and count operation", async () => {
    const w = await buildRolesWorld();
    const requests: AuthzRequest[] = [
      { op: "employer.jobRequest", companyId: w.ids.company, access: "read" },
      { op: "employer.companySettings", companyId: w.ids.company },
      { op: "employer.jobs", companyId: w.ids.company, access: "draft" },
      { op: "employer.resultsSummary", companyId: w.ids.company },
      { op: "employer.results", jobId: w.ids.job },
      { op: "employer.inviteTallies", jobId: w.ids.job, view: "job" },
      { op: "employer.inviteTallies", jobId: w.ids.job, view: "ownReferral" },
    ];
    for (const request of requests) {
      for (const name of ["candidate", "operator"]) expect(await ask(w, name, request), `${name} ${request.op}`).toEqual(denied("wrong_role"));
      expect(await ask(w, null, request)).toEqual(denied("not_authenticated"));
    }
  });
  it("re-checks membership on every call", async () => {
    const w = await buildRolesWorld();
    const req = { op: "employer.companySettings", companyId: w.ids.company } as const;
    expect(await allowedFor(w, "admin", req)).toBe(true);
    await setMembership(w, w.ids.admin, { status: "removed" });
    expect(await ask(w, "admin", req)).toEqual(denied("membership_removed"));
  });
});

describe("viewer (the dropped Reviewer role) is refused by every employer operation", () => {
  it("refuses every operation, with every precondition in place", async () => {
    const w = await buildRolesWorld();
    await share(w, { manager: w.ids.viewer });
    await grant(w, w.ids.viewer);
    await assignRound(w, w.ids.viewer);
    await w.t.run((ctx) => ctx.db.insert("jobAccess", { companyId: w.ids.company, jobId: w.ids.job, userId: w.ids.viewer, status: "active" }));
    const requests: AuthzRequest[] = [
      { op: "employer.maskedCandidates", jobId: w.ids.job },
      masked(w),
      { op: "employer.identity", jobId: w.ids.job, candidateId: w.ids.candidate },
      shared(w),
      comment(w),
      shareWith(w, w.ids.manager),
      feedback(w, "give"),
      feedback(w, "read"),
      ...(["write", "read", "decide"] as const).map((access) => ({ op: "employer.jobRequest" as const, companyId: w.ids.company, access })),
      { op: "employer.companySettings", companyId: w.ids.company },
      { op: "employer.jobs", companyId: w.ids.company, access: "draft" },
      { op: "employer.results", jobId: w.ids.job },
      { op: "employer.resultsSummary", companyId: w.ids.company },
      { op: "employer.inviteTallies", jobId: w.ids.job, view: "job" },
      { op: "employer.inviteTallies", jobId: w.ids.job, view: "ownReferral" },
    ];
    for (const request of requests) expect(await ask(w, "viewer", request), JSON.stringify(request)).toEqual(denied("role_cannot_review"));
  });
});

describe("a capability records exactly what was authorized", () => {
  it("echoes every field of the request, so a reader can tell read from decide, give from read and whose share it is", async () => {
    const w = await buildRolesWorld();
    await share(w);
    await grant(w, w.ids.recruiter);
    await assignRound(w, w.ids.admin, w.ids.manager);
    const cases: [string, AuthzRequest][] = [
      ["manager", { op: "employer.jobRequest", companyId: w.ids.company, access: "read" }],
      ["manager", { op: "employer.jobRequest", companyId: w.ids.company, access: "write" }],
      ["admin", { op: "employer.jobRequest", companyId: w.ids.company, access: "read" }],
      ["admin", { op: "employer.jobRequest", companyId: w.ids.company, access: "decide" }],
      ["admin", feedback(w, "give")],
      ["admin", feedback(w, "read")],
      ["manager", feedback(w, "read")],
      ["admin", { op: "employer.inviteTallies", jobId: w.ids.job, view: "job" }],
      ["manager", { op: "employer.inviteTallies", jobId: w.ids.job, view: "ownReferral" }],
      ["recruiter", shareWith(w, w.ids.manager)],
      ["admin", { op: "employer.jobs", companyId: w.ids.company, access: "draft" }],
      ["admin", { op: "employer.jobs", companyId: w.ids.company, access: "publish" }],
      ["admin", { op: "employer.results", jobId: w.ids.job }],
      ["admin", { op: "employer.resultsSummary", companyId: w.ids.company }],
      ["admin", { op: "employer.companySettings", companyId: w.ids.company }],
      ["manager", shared(w)],
      ["recruiter", comment(w)],
      ["recruiter", masked(w)],
    ];
    for (const [name, request] of cases) {
      const decision = await ask(w, name, request);
      expect(decision.allowed, `${name} ${JSON.stringify(request)}`).toBe(true);
      if (decision.allowed) expect(decision.capability, `${name} ${JSON.stringify(request)}`).toMatchObject(request);
    }
  });
  it("binds the share target: a capability to share with one hiring manager names that hiring manager", async () => {
    const w = await buildRolesWorld();
    await w.t.run((ctx) => ctx.db.insert("jobAccess", { companyId: w.ids.company, jobId: w.ids.job, userId: w.ids.unassigned, status: "active" }));
    for (const target of [w.ids.manager, w.ids.unassigned]) {
      const decision = await ask(w, "recruiter", shareWith(w, target));
      expect(decision.allowed && (decision.capability as Capability<"employer.share">).hiringManagerId).toBe(target);
    }
  });
  it("never echoes a field the operation does not define, nor a role or view a caller slipped in", async () => {
    const w = await buildRolesWorld();
    await share(w);
    const forged = { companyRole: "admin", via: "review", candidateId: w.ids.otherCandidate, hiringManagerId: w.ids.unassigned, approved: true, actor: "x" };
    const jr = await ask(w, "manager", { op: "employer.jobRequest", companyId: w.ids.company, access: "read", ...forged } as AuthzRequest);
    expect(jr.allowed).toBe(true);
    if (jr.allowed) {
      expect(jr.capability.companyRole).toBe("hiring_manager");
      expect(jr.capability).not.toHaveProperty("candidateId");
      expect(jr.capability).not.toHaveProperty("hiringManagerId");
      expect(jr.capability).not.toHaveProperty("approved");
      expect(jr.capability).not.toHaveProperty("via");
      expect(jr.capability.actor?.userId).toBe(w.ids.manager);
    }
    const seen = await ask(w, "manager", { ...shared(w), ...forged, candidateId: w.ids.candidate } as AuthzRequest);
    expect(seen.allowed && seen.capability.via).toBe("share");
    expect(seen.allowed && seen.capability).not.toHaveProperty("hiringManagerId");
  });
  it("keeps the derived company, never one from the request, for job-scoped operations", async () => {
    const w = await buildRolesWorld();
    const forged = await ask(w, "recruiter", { op: "employer.results", jobId: w.ids.job, companyId: w.ids.otherCompany } as AuthzRequest);
    expect(forged.allowed && forged.capability.companyId).toBe(w.ids.company);
  });
  it("keeps the derived company for results", async () => {
    const w = await buildRolesWorld();
    const decision = await ask(w, "recruiter", { op: "employer.results", jobId: w.ids.job });
    expect(decision.allowed && decision.capability.companyId).toBe(w.ids.company);
  });
});
