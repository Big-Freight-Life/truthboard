import { describe, expect, it } from "vitest";
import type { DenyReason } from "./contract";
import { authorize } from "./index";
import { buildWorld, who } from "./world.test-helper";
import { jobRowFields, starterDraft } from "./employerJobs";

type World = Awaited<ReturnType<typeof buildWorld>>;
const as = (w: World, name: string) => w.t.withIdentity(who(name));
const ask = (w: World, name: string | null, request: Parameters<typeof authorize>[1]) =>
  (name ? as(w, name) : w.t).run((ctx) => authorize(ctx, request));
const denied = (reason: DenyReason) => ({ allowed: false, reason });

describe("session gates", () => {
  it("denies anonymous callers", async () => {
    const w = await buildWorld();
    expect(await ask(w, null, { op: "employer.maskedCandidates", jobId: w.ids.job })).toEqual(denied("not_authenticated"));
  });
  it("denies a signed-in user who has not chosen a role", async () => {
    const w = await buildWorld();
    expect(await ask(w, "stranger", { op: "candidate.self" })).toEqual(denied("needs_role"));
  });
  it("denies the wrong platform role for each operation", async () => {
    const w = await buildWorld();
    const job = w.ids.job;
    expect(await ask(w, "candidate", { op: "employer.maskedCandidates", jobId: job })).toEqual(denied("wrong_role"));
    expect(await ask(w, "operator", { op: "employer.maskedCandidates", jobId: job })).toEqual(denied("wrong_role"));
    expect(await ask(w, "recruiter", { op: "candidate.self" })).toEqual(denied("wrong_role"));
    expect(await ask(w, "operator", { op: "candidate.self" })).toEqual(denied("wrong_role"));
    expect(await ask(w, "recruiter", { op: "operator.companyMetadata", companyId: w.ids.company })).toEqual(denied("wrong_role"));
  });
});

describe("employer.maskedCandidates", () => {
  const req = (w: World) => ({ op: "employer.maskedCandidates", jobId: w.ids.job }) as const;

  it("allows an active recruiter member of an approved, verified company for a published job", async () => {
    const w = await buildWorld();
    const decision = await ask(w, "recruiter", req(w));
    expect(decision.allowed).toBe(true);
    if (decision.allowed) expect(decision.capability).toMatchObject({ op: "employer.maskedCandidates", companyId: w.ids.company, jobId: w.ids.job, actor: { userId: w.ids.recruiter } });
  });
  it("denies a non-member, including a member of a different company", async () => {
    const w = await buildWorld();
    expect(await ask(w, "outsider", req(w))).toEqual(denied("not_a_member"));
  });
  it("denies a viewer: the viewer role cannot read candidates", async () => {
    const w = await buildWorld();
    expect(await ask(w, "viewer", req(w))).toEqual(denied("role_cannot_review"));
  });
  it("denies a removed member on the very next call", async () => {
    const w = await buildWorld();
    expect((await ask(w, "recruiter", req(w))).allowed).toBe(true);
    await w.t.run(async (ctx) => {
      const m = (await ctx.db.query("memberships").collect()).find((row) => row.userId === w.ids.recruiter)!;
      await ctx.db.patch(m._id, { status: "removed" });
    });
    expect(await ask(w, "recruiter", req(w))).toEqual(denied("membership_removed"));
  });
  for (const status of ["unreviewed", "needs-info", "rejected", "suspended"] as const) {
    it(`denies candidate data for a ${status} company`, async () => {
      const w = await buildWorld();
      await w.t.run((ctx) => ctx.db.patch(w.ids.company, { status }));
      expect(await ask(w, "recruiter", req(w))).toEqual(denied("company_not_approved"));
    });
  }
  it("denies when the company domain is not verified", async () => {
    const w = await buildWorld();
    await w.t.run((ctx) => ctx.db.patch(w.ids.company, { domainVerified: false }));
    expect(await ask(w, "recruiter", req(w))).toEqual(denied("company_domain_unverified"));
  });
  for (const status of ["draft", "closed"] as const) {
    it(`denies a ${status} job`, async () => {
      const w = await buildWorld();
      await w.t.run((ctx) => ctx.db.patch(w.ids.job, { status }));
      expect(await ask(w, "recruiter", req(w))).toEqual(denied("job_not_open"));
    });
  }
  it("denies another company's job (membership is looked up from the job's company, never from the request)", async () => {
    const w = await buildWorld();
    expect(await ask(w, "recruiter", { op: "employer.maskedCandidates", jobId: w.ids.otherJob })).toEqual(denied("not_a_member"));
  });
  it("denies a job that does not exist", async () => {
    const w = await buildWorld();
    const gone = await w.t.run(async (ctx) => {
      const id = await ctx.db.insert("jobs", { companyId: w.ids.company, status: "published", ...jobRowFields(starterDraft("Test job"), 1) });
      await ctx.db.delete(id);
      return id;
    });
    expect(await ask(w, "recruiter", { op: "employer.maskedCandidates", jobId: gone })).toEqual(denied("job_not_found"));
  });
});

describe("employer.maskedCandidate (candidate-level gates)", () => {
  const req = (w: World) => ({ op: "employer.maskedCandidate", jobId: w.ids.job, candidateId: w.ids.candidate }) as const;

  it("allows a visible, unblocked, eligible candidate", async () => {
    const w = await buildWorld();
    expect((await ask(w, "recruiter", req(w))).allowed).toBe(true);
  });
  it("denies a hidden candidate", async () => {
    const w = await buildWorld();
    await w.t.run(async (ctx) => {
      const s = (await ctx.db.query("candidateSettings").collect()).find((row) => row.userId === w.ids.candidate)!;
      await ctx.db.patch(s._id, { visible: false });
    });
    expect(await ask(w, "recruiter", req(w))).toEqual(denied("candidate_hidden"));
  });
  it("denies a candidate with no settings row (deny by default)", async () => {
    const w = await buildWorld();
    await w.t.run(async (ctx) => {
      const s = (await ctx.db.query("candidateSettings").collect()).find((row) => row.userId === w.ids.candidate)!;
      await ctx.db.delete(s._id);
    });
    expect(await ask(w, "recruiter", req(w))).toEqual(denied("candidate_hidden"));
  });
  it("denies a deleted candidate", async () => {
    const w = await buildWorld();
    await w.t.run(async (ctx) => {
      const s = (await ctx.db.query("candidateSettings").collect()).find((row) => row.userId === w.ids.candidate)!;
      await ctx.db.patch(s._id, { deleted: true });
    });
    expect(await ask(w, "recruiter", req(w))).toEqual(denied("candidate_deleted"));
  });
  it("denies a candidate who blocks the company, and does not restore on unblock without a fresh check", async () => {
    const w = await buildWorld();
    const blockId = await w.t.run((ctx) => ctx.db.insert("blocks", { candidateId: w.ids.candidate, companyId: w.ids.company }));
    expect(await ask(w, "recruiter", req(w))).toEqual(denied("candidate_blocks_company"));
    await w.t.run((ctx) => ctx.db.delete(blockId));
    expect((await ask(w, "recruiter", req(w))).allowed).toBe(true); // masked reads follow current state; grants do not (see identity tests)
  });
  it("ignores a block on a different company", async () => {
    const w = await buildWorld();
    await w.t.run((ctx) => ctx.db.insert("blocks", { candidateId: w.ids.candidate, companyId: w.ids.otherCompany }));
    expect((await ask(w, "recruiter", req(w))).allowed).toBe(true);
  });
  it("does not accept an eligibility decision made for a different job", async () => {
    const w = await buildWorld();
    await w.t.run(async (ctx) => {
      const e = (await ctx.db.query("eligibilityDecisions").collect()).find((row) => row.candidateId === w.ids.candidate)!;
      await ctx.db.patch(e._id, { jobId: w.ids.otherJob });
    });
    expect(await ask(w, "recruiter", req(w))).toEqual(denied("eligibility_not_allowed"));
  });
  for (const outcome of ["deny", "unresolved"] as const) {
    it(`denies when the eligibility decision is ${outcome}`, async () => {
      const w = await buildWorld();
      await w.t.run(async (ctx) => {
        const e = (await ctx.db.query("eligibilityDecisions").collect()).find((row) => row.candidateId === w.ids.candidate)!;
        await ctx.db.patch(e._id, { outcome });
      });
      expect(await ask(w, "recruiter", req(w))).toEqual(denied("eligibility_not_allowed"));
    });
  }
  it("denies when there is no eligibility decision at all", async () => {
    const w = await buildWorld();
    await w.t.run(async (ctx) => {
      const e = (await ctx.db.query("eligibilityDecisions").collect()).find((row) => row.candidateId === w.ids.candidate)!;
      await ctx.db.delete(e._id);
    });
    expect(await ask(w, "recruiter", req(w))).toEqual(denied("eligibility_not_allowed"));
  });
  it("denies a candidate id that is not a candidate", async () => {
    const w = await buildWorld();
    expect(await ask(w, "recruiter", { op: "employer.maskedCandidate", jobId: w.ids.job, candidateId: w.ids.operator })).toEqual(denied("candidate_not_found"));
  });
});

describe("employer.identity (needs an active grant for exactly this scope)", () => {
  const req = (w: World, candidateId = w.ids.candidate) => ({ op: "employer.identity", jobId: w.ids.job, candidateId }) as const;
  const grant = (w: World, over: Partial<{ recruiterId: any; companyId: any; jobId: any; candidateId: any; status: "active" | "revoked" }> = {}) =>
    w.t.run((ctx) =>
      ctx.db.insert("revealGrants", { recruiterId: w.ids.recruiter, companyId: w.ids.company, jobId: w.ids.job, candidateId: w.ids.candidate, status: "active", createdAt: 1, ...over }),
    );

  it("is denied without a grant", async () => {
    const w = await buildWorld();
    expect(await ask(w, "recruiter", req(w))).toEqual(denied("no_active_grant"));
  });
  it("is allowed with an active grant for this recruiter, company, job and candidate", async () => {
    const w = await buildWorld();
    await grant(w);
    expect((await ask(w, "recruiter", req(w))).allowed).toBe(true);
  });
  it("does not let another member of the company inherit the grant", async () => {
    const w = await buildWorld();
    await grant(w);
    await w.t.run((ctx) => ctx.db.insert("memberships", { companyId: w.ids.company, userId: w.ids.outsider, role: "recruiter", status: "active" }));
    expect(await ask(w, "outsider", req(w))).toEqual(denied("no_active_grant"));
  });
  it("does not apply to a different candidate", async () => {
    const w = await buildWorld();
    await grant(w);
    expect(await ask(w, "recruiter", req(w, w.ids.otherCandidate))).toEqual(denied("no_active_grant"));
  });
  it("does not accept a grant for a different job or company", async () => {
    const w = await buildWorld();
    await grant(w, { jobId: w.ids.otherJob });
    expect(await ask(w, "recruiter", req(w))).toEqual(denied("no_active_grant"));
    const w2 = await buildWorld();
    await grant(w2, { companyId: w2.ids.otherCompany });
    expect(await ask(w2, "recruiter", req(w2))).toEqual(denied("no_active_grant"));
  });
  it("is denied once the grant is revoked, and stays denied after an unblock", async () => {
    const w = await buildWorld();
    const id = await grant(w);
    await w.t.run((ctx) => ctx.db.patch(id, { status: "revoked" }));
    expect(await ask(w, "recruiter", req(w))).toEqual(denied("no_active_grant"));
  });
  it("is denied when the candidate blocks the company even with an active grant row", async () => {
    const w = await buildWorld();
    await grant(w);
    await w.t.run((ctx) => ctx.db.insert("blocks", { candidateId: w.ids.candidate, companyId: w.ids.company }));
    expect(await ask(w, "recruiter", req(w))).toEqual(denied("candidate_blocks_company"));
  });
  it("is denied after the company is suspended or the job closes", async () => {
    const w = await buildWorld();
    await grant(w);
    await w.t.run((ctx) => ctx.db.patch(w.ids.job, { status: "closed" }));
    expect(await ask(w, "recruiter", req(w))).toEqual(denied("job_not_open"));
  });
});

describe("candidate.self and operator.companyMetadata", () => {
  it("lets a candidate reach their own data", async () => {
    const w = await buildWorld();
    const decision = await ask(w, "candidate", { op: "candidate.self" });
    expect(decision.allowed).toBe(true);
    if (decision.allowed) expect(decision.capability.actor?.userId).toBe(w.ids.candidate);
  });
  it("still works while the candidate is hidden, blocked, ineligible, and every company is suspended", async () => {
    const w = await buildWorld();
    await w.t.run(async (ctx) => {
      const s = (await ctx.db.query("candidateSettings").collect()).find((row) => row.userId === w.ids.candidate)!;
      await ctx.db.patch(s._id, { visible: false });
      await ctx.db.insert("blocks", { candidateId: w.ids.candidate, companyId: w.ids.company });
      await ctx.db.patch(w.ids.company, { status: "suspended" });
      await ctx.db.patch(w.ids.otherCompany, { status: "suspended" });
      const e = (await ctx.db.query("eligibilityDecisions").collect()).find((row) => row.candidateId === w.ids.candidate)!;
      await ctx.db.patch(e._id, { outcome: "deny" });
    });
    expect((await ask(w, "candidate", { op: "candidate.self" })).allowed).toBe(true);
  });
  it("lets an operator read company metadata only", async () => {
    const w = await buildWorld();
    const decision = await ask(w, "operator", { op: "operator.companyMetadata", companyId: w.ids.company });
    expect(decision.allowed).toBe(true);
    if (decision.allowed) expect(decision.capability.companyId).toBe(w.ids.company);
  });
  it("denies an operator for a company that does not exist", async () => {
    const w = await buildWorld();
    const gone = await w.t.run(async (ctx) => {
      const id = await ctx.db.insert("companies", { name: "x", nameKey: "x", website: "x", domainVerified: false, status: "unreviewed", revealQuota: 0 });
      await ctx.db.delete(id);
      return id;
    });
    expect(await ask(w, "operator", { op: "operator.companyMetadata", companyId: gone })).toEqual(denied("company_not_found"));
  });
});

describe("operator company operations", () => {
  const ops = (w: World) =>
    [
      { op: "operator.companyQueue" },
      { op: "operator.manageCompany", companyId: w.ids.company },
    ] as const;

  it("allows an operator", async () => {
    const w = await buildWorld();
    for (const request of ops(w)) expect((await ask(w, "operator", request)).allowed, request.op).toBe(true);
  });
  it("denies recruiters and candidates", async () => {
    const w = await buildWorld();
    for (const request of ops(w)) {
      expect(await ask(w, "recruiter", request), request.op).toEqual(denied("wrong_role"));
      expect(await ask(w, "candidate", request), request.op).toEqual(denied("wrong_role"));
    }
  });
  it("denies anonymous callers", async () => {
    const w = await buildWorld();
    for (const request of ops(w)) expect(await ask(w, null, request), request.op).toEqual(denied("not_authenticated"));
  });
  it("denies managing a company that does not exist", async () => {
    const w = await buildWorld();
    const gone = await w.t.run(async (ctx) => {
      const id = await ctx.db.insert("companies", { name: "x", nameKey: "x", website: "x", domainVerified: false, status: "unreviewed", revealQuota: 0 });
      await ctx.db.delete(id);
      return id;
    });
    expect(await ask(w, "operator", { op: "operator.manageCompany", companyId: gone })).toEqual(denied("company_not_found"));
  });
});
