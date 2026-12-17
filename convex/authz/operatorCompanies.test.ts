import { describe, expect, it } from "vitest";
import { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { authorize } from "./index";
import { verifyChain } from "./logs";
import { REVEAL_QUOTA_BOUNDS } from "./operatorCompanies";
import { jobRowFields, starterDraft } from "./employerJobs";
import { buildWorld, who } from "./world.test-helper";

type World = Awaited<ReturnType<typeof buildWorld>>;
const as = (w: World, name: string) => w.t.withIdentity(who(name));
const fail = (promise: Promise<unknown>) => promise.then(() => "ok", (e) => String(e.data ?? e.message));
const auditRows = (w: World) => w.t.run((ctx) => ctx.db.query("auditLog").withIndex("by_seq").collect());
const newCompany = (w: World, status: "unreviewed" | "approved" | "needs-info" | "rejected" | "suspended" | "closed" = "unreviewed", submitted = true) =>
  w.t.run((ctx) => ctx.db.insert("companies", { name: "Fresh", nameKey: "fresh", website: "https://fresh.example", domainVerified: true, status, revealQuota: 3, ...(submitted ? { submittedAt: 1 } : {}) }));
const notes = (w: World, id: Id<"companies">) =>
  w.t.run(async (ctx) => (await ctx.db.query("companyReviewNotes").withIndex("by_company", (q) => q.eq("companyId", id)).collect()).map((n) => ({ from: n.from, action: n.action, text: n.text ?? null })));
const company = (w: World, id: Id<"companies">) => w.t.run((ctx) => ctx.db.get(id));

describe("access control for every operator company function", () => {
  it("refuses recruiters, candidates and anonymous callers without changing anything or logging", async () => {
    const w = await buildWorld();
    const id = await newCompany(w);
    const attempts = (client: ReturnType<typeof as>) => [
      client.mutation(api.authz.operatorCompanies.queue, {}),
      client.mutation(api.authz.operatorCompanies.view, { companyId: id }),
      client.mutation(api.authz.operatorCompanies.review, { companyId: id, outcome: "approved", reason: "x" }),
      client.mutation(api.authz.operatorCompanies.setQuota, { companyId: id, quota: 5, reason: "x" }),
      client.mutation(api.authz.operatorCompanies.suspend, { companyId: id, reason: "x" }),
      client.mutation(api.authz.operatorCompanies.reinstate, { companyId: id, reason: "x" }),
      client.mutation(api.authz.operatorCompanies.closeJobLeftOpen, { companyId: id, jobId: w.ids.job, reason: "x" }),
    ];
    for (const client of [as(w, "recruiter"), as(w, "candidate"), w.t as unknown as ReturnType<typeof as>]) {
      for (const outcome of await Promise.all(attempts(client).map(fail))) expect(outcome).toBe("forbidden");
    }
    expect((await company(w, id))?.status).toBe("unreviewed");
    expect(await auditRows(w)).toEqual([]);
  });
});

describe("queue and view (operator reads are audited)", () => {
  it("lists company metadata only and writes one audit entry", async () => {
    const w = await buildWorld();
    await newCompany(w);
    const list = await as(w, "operator").mutation(api.authz.operatorCompanies.queue, {});
    expect(list.length).toBe(3);
    for (const row of list) expect(Object.keys(row).sort()).toEqual(["domainVerified", "id", "jobsLeftOpen", "name", "revealQuota", "status", "website"]);
    const log = await auditRows(w);
    expect(log.map((r) => r.action)).toEqual(["company.queue.read"]);
    expect(log[0]!.actorId).toBe(w.ids.operator);
  });

  it("can filter the queue by status", async () => {
    const w = await buildWorld();
    await newCompany(w);
    const list = await as(w, "operator").mutation(api.authz.operatorCompanies.queue, { status: "unreviewed" });
    expect(list.map((r) => r.status)).toEqual(["unreviewed"]);
  });

  it("(SC1) reads the queue through an index, oldest first: one status only, or every company", async () => {
    const w = await buildWorld();
    const first = await newCompany(w, "unreviewed");
    const middle = await newCompany(w, "suspended");
    const last = await newCompany(w, "unreviewed");
    const all = await as(w, "operator").mutation(api.authz.operatorCompanies.queue, {});
    const everyId = await w.t.run(async (ctx) => (await ctx.db.query("companies").collect()).map((c) => c._id));
    expect(all.map((r) => r.id)).toEqual(everyId);
    expect(all.map((r) => r.id).slice(-3)).toEqual([first, middle, last]);
    const unreviewed = await as(w, "operator").mutation(api.authz.operatorCompanies.queue, { status: "unreviewed" });
    expect(unreviewed.map((r) => r.id)).toEqual([first, last]);
    const suspended = await as(w, "operator").mutation(api.authz.operatorCompanies.queue, { status: "suspended" });
    expect(suspended.map((r) => r.id)).toEqual([middle]);
  });

  it("lists reviewable companies only once submitted, with or without a status filter", async () => {
    const w = await buildWorld();
    const submitted = await newCompany(w, "unreviewed");
    const draft = await newCompany(w, "unreviewed", false);
    const askedButNotSubmitted = await newCompany(w, "needs-info", false);
    const all = (await as(w, "operator").mutation(api.authz.operatorCompanies.queue, {})).map((r) => r.id);
    expect(all).toContain(submitted);
    expect(all).not.toContain(draft);
    expect(all).not.toContain(askedButNotSubmitted);
    expect((await as(w, "operator").mutation(api.authz.operatorCompanies.queue, { status: "unreviewed" })).map((r) => r.id)).toEqual([submitted]);
    expect((await as(w, "operator").mutation(api.authz.operatorCompanies.queue, { status: "needs-info" })).map((r) => r.id)).toEqual([]);
  });

  it("always lists approved, rejected and suspended companies, submitted or not, so the operator can reach Suspend", async () => {
    const w = await buildWorld();
    // e.g. approved automatically on a single-company instance (IN1), or a row from before submission existed
    const approved = await newCompany(w, "approved", false);
    const rejected = await newCompany(w, "rejected", false);
    const suspended = await newCompany(w, "suspended", false);
    const all = (await as(w, "operator").mutation(api.authz.operatorCompanies.queue, {})).map((r) => r.id);
    for (const id of [approved, rejected, suspended]) expect(all).toContain(id);
    for (const [status, id] of [["approved", approved], ["rejected", rejected], ["suspended", suspended]] as const) {
      expect((await as(w, "operator").mutation(api.authz.operatorCompanies.queue, { status })).map((r) => r.id)).toContain(id);
    }
    expect(await fail(as(w, "operator").mutation(api.authz.operatorCompanies.suspend, { companyId: approved, reason: "fraud report" }))).toBe("ok");
  });

  it("view returns company, job and membership-role metadata with no people and no candidate data", async () => {
    const w = await buildWorld();
    await w.t.run((ctx) => ctx.db.insert("memberships", { companyId: w.ids.company, userId: w.ids.outsider, role: "admin", status: "removed" }));
    const view = await as(w, "operator").mutation(api.authz.operatorCompanies.view, { companyId: w.ids.company });
    expect(view.company).toMatchObject({ id: w.ids.company, name: "Acme", status: "approved" });
    expect(view.jobs).toEqual([{ id: w.ids.job, status: "published" }]);
    expect(view.memberships).toEqual({ active: { admin: 0, recruiter: 1, hiring_manager: 0, viewer: 1 }, removed: 1 });
    const text = JSON.stringify(view);
    for (const secret of [w.ids.recruiter, w.ids.viewer, w.ids.candidate, "tokenIdentifier", "truthboard.invalid"]) expect(text).not.toContain(secret);
    expect((await auditRows(w)).map((r) => r.action)).toEqual(["company.view"]);
  });

  it("view of a missing company is refused and logs nothing", async () => {
    const w = await buildWorld();
    const gone = await w.t.run(async (ctx) => {
      const id = await ctx.db.insert("companies", { name: "x", nameKey: "x", website: "x", domainVerified: false, status: "unreviewed", revealQuota: 0 });
      await ctx.db.delete(id);
      return id;
    });
    expect(await fail(as(w, "operator").mutation(api.authz.operatorCompanies.view, { companyId: gone }))).toBe("forbidden");
    expect(await auditRows(w)).toEqual([]);
  });
});

describe("review", () => {
  for (const [from, outcome] of [["unreviewed", "approved"], ["unreviewed", "rejected"], ["unreviewed", "needs-info"], ["needs-info", "approved"], ["needs-info", "rejected"]] as const) {
    it(`moves ${from} to ${outcome} and audits who, what and why`, async () => {
      const w = await buildWorld();
      const id = await newCompany(w, from);
      expect(await fail(as(w, "operator").mutation(api.authz.operatorCompanies.review, { companyId: id, outcome, reason: "  checked registry  " }))).toBe("ok");
      expect((await company(w, id))?.status).toBe(outcome);
      const log = await auditRows(w);
      expect(log).toHaveLength(1);
      expect(log[0]).toMatchObject({ actorId: w.ids.operator, action: `company.review.${outcome}`, targetKind: "company", targetId: id, reason: "checked registry" });
      expect(await w.t.run((ctx) => verifyChain(ctx, "auditLog"))).toEqual({ ok: true, length: 1 });
    });
  }

  for (const from of ["approved", "rejected", "suspended"] as const) {
    it(`refuses to review a ${from} company, with no change and no audit entry`, async () => {
      const w = await buildWorld();
      const id = await newCompany(w, from);
      expect(await fail(as(w, "operator").mutation(api.authz.operatorCompanies.review, { companyId: id, outcome: "approved", reason: "x" }))).toBe("invalid_transition");
      expect((await company(w, id))?.status).toBe(from);
      expect(await auditRows(w)).toEqual([]);
    });
  }

  it("refuses a company that was not submitted, or whose domain is not verified, with no change and no audit entry", async () => {
    const w = await buildWorld();
    const draft = await newCompany(w, "unreviewed", false);
    expect(await fail(as(w, "operator").mutation(api.authz.operatorCompanies.review, { companyId: draft, outcome: "approved", reason: "x" }))).toBe("not_submitted");
    const unverified = await newCompany(w, "unreviewed");
    await w.t.run((ctx) => ctx.db.patch(unverified, { domainVerified: false }));
    expect(await fail(as(w, "operator").mutation(api.authz.operatorCompanies.review, { companyId: unverified, outcome: "approved", reason: "x" }))).toBe("domain_unverified");
    expect((await company(w, draft))?.status).toBe("unreviewed");
    expect((await company(w, unverified))?.status).toBe("unreviewed");
    expect(await auditRows(w)).toEqual([]);
  });

  it("shows the company only the optional message (or the plain action), never the internal reason", async () => {
    const w = await buildWorld();
    const id = await newCompany(w, "unreviewed");
    await as(w, "operator").mutation(api.authz.operatorCompanies.review, { companyId: id, outcome: "needs-info", reason: "registry mismatch", message: "  Please share your registration.  " });
    await as(w, "operator").mutation(api.authz.operatorCompanies.review, { companyId: id, outcome: "approved", reason: "registry ok" });
    await as(w, "operator").mutation(api.authz.operatorCompanies.suspend, { companyId: id, reason: "fraud report 17" });
    await as(w, "operator").mutation(api.authz.operatorCompanies.reinstate, { companyId: id, reason: "report withdrawn", message: "Your account is active again." });
    expect(await notes(w, id)).toEqual([
      { from: "operator", action: "Needs info", text: "Please share your registration." },
      { from: "operator", action: "Approved", text: null },
      { from: "operator", action: "Suspended", text: null },
      { from: "operator", action: "Reinstated", text: "Your account is active again." },
    ]);
    expect((await auditRows(w)).map((r) => r.reason)).toEqual(["registry mismatch", "registry ok", "fraud report 17", "report withdrawn"]);
  });

  it("refuses an over-long message to the company, with no change and no audit entry", async () => {
    const w = await buildWorld();
    const id = await newCompany(w, "unreviewed");
    const long = "x".repeat(2001);
    expect(await fail(as(w, "operator").mutation(api.authz.operatorCompanies.review, { companyId: id, outcome: "approved", reason: "x", message: long }))).toBe("message_too_long");
    expect(await fail(as(w, "operator").mutation(api.authz.operatorCompanies.suspend, { companyId: id, reason: "x", message: long }))).toBe("message_too_long");
    await w.t.run((ctx) => ctx.db.patch(id, { status: "suspended" }));
    expect(await fail(as(w, "operator").mutation(api.authz.operatorCompanies.reinstate, { companyId: id, reason: "x", message: long }))).toBe("message_too_long");
    expect((await company(w, id))?.status).toBe("suspended");
    expect(await notes(w, id)).toEqual([]);
    expect(await auditRows(w)).toEqual([]);
  });

  it("cannot be used to set unreviewed or suspended (the outcome is restricted)", async () => {
    const w = await buildWorld();
    const id = await newCompany(w);
    for (const outcome of ["unreviewed", "suspended"]) {
      const result = await fail(as(w, "operator").mutation(api.authz.operatorCompanies.review, { companyId: id, outcome: outcome as "approved", reason: "x" }));
      expect(result).not.toBe("ok");
    }
    expect((await company(w, id))?.status).toBe("unreviewed");
  });

  it("an approved company becomes readable for its recruiters, and the decision is current on the next call", async () => {
    const w = await buildWorld();
    await w.t.run((ctx) => ctx.db.patch(w.ids.company, { status: "needs-info" }));
    const ask = () => as(w, "recruiter").run((ctx) => authorize(ctx, { op: "employer.maskedCandidates", jobId: w.ids.job }));
    expect(await ask()).toEqual({ allowed: false, reason: "company_not_approved" });
    await as(w, "operator").mutation(api.authz.operatorCompanies.review, { companyId: w.ids.company, outcome: "approved", reason: "verified" });
    expect((await ask()).allowed).toBe(true);
  });
});

describe("reveal quota", () => {
  it("sets a quota inside the bounds and audits it", async () => {
    const w = await buildWorld();
    await as(w, "operator").mutation(api.authz.operatorCompanies.setQuota, { companyId: w.ids.company, quota: 7, reason: "ramp up" });
    expect((await company(w, w.ids.company))?.revealQuota).toBe(7);
    expect((await auditRows(w)).map((r) => [r.action, r.reason])).toEqual([["company.quota.set", "ramp up"]]);
  });

  it("accepts both bounds", async () => {
    const w = await buildWorld();
    for (const quota of [REVEAL_QUOTA_BOUNDS.min, REVEAL_QUOTA_BOUNDS.max]) {
      await as(w, "operator").mutation(api.authz.operatorCompanies.setQuota, { companyId: w.ids.company, quota, reason: "edge" });
      expect((await company(w, w.ids.company))?.revealQuota).toBe(quota);
    }
  });

  it("stores negative zero as plain zero", async () => {
    const w = await buildWorld();
    await as(w, "operator").mutation(api.authz.operatorCompanies.setQuota, { companyId: w.ids.company, quota: -0, reason: "zero" });
    expect(Object.is((await company(w, w.ids.company))?.revealQuota, 0)).toBe(true);
  });

  for (const quota of [REVEAL_QUOTA_BOUNDS.min - 1, REVEAL_QUOTA_BOUNDS.max + 1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
    it(`rejects quota ${quota} without changing anything or logging`, async () => {
      const w = await buildWorld();
      const before = (await company(w, w.ids.company))?.revealQuota;
      expect(await fail(as(w, "operator").mutation(api.authz.operatorCompanies.setQuota, { companyId: w.ids.company, quota, reason: "x" }))).not.toBe("ok");
      expect((await company(w, w.ids.company))?.revealQuota).toBe(before);
      expect(await auditRows(w)).toEqual([]);
    });
  }
});

describe("suspension and reinstatement", () => {
  const grant = (w: World, over: Partial<{ companyId: Id<"companies">; jobId: Id<"jobs">; recruiterId: Id<"users">; status: "active" | "revoked" }> = {}) =>
    w.t.run((ctx) =>
      ctx.db.insert("revealGrants", { recruiterId: w.ids.recruiter, companyId: w.ids.company, jobId: w.ids.job, candidateId: w.ids.candidate, status: "active", createdAt: 1, ...over }),
    );
  const grantStatus = (w: World, id: Id<"revealGrants">) => w.t.run(async (ctx) => (await ctx.db.get(id))?.status);

  it("suspends, remembers the previous status, revokes this company's active grants only, and audits", async () => {
    const w = await buildWorld();
    const mine = await grant(w);
    const other = await grant(w, { companyId: w.ids.otherCompany, jobId: w.ids.otherJob, recruiterId: w.ids.outsider });
    await as(w, "operator").mutation(api.authz.operatorCompanies.suspend, { companyId: w.ids.company, reason: "abuse report" });
    expect(await company(w, w.ids.company)).toMatchObject({ status: "suspended", statusBeforeSuspension: "approved" });
    expect(await grantStatus(w, mine)).toBe("revoked");
    expect(await grantStatus(w, other)).toBe("active");
    expect((await auditRows(w)).map((r) => [r.action, r.targetId, r.reason])).toEqual([["company.suspend", w.ids.company, "abuse report"]]);
  });

  it("cuts off employer reads at once", async () => {
    const w = await buildWorld();
    await as(w, "operator").mutation(api.authz.operatorCompanies.suspend, { companyId: w.ids.company, reason: "abuse" });
    const ask = () => as(w, "recruiter").run((ctx) => authorize(ctx, { op: "employer.maskedCandidates", jobId: w.ids.job }));
    expect(await ask()).toEqual({ allowed: false, reason: "company_not_approved" });
  });

  it("refuses to suspend an already suspended company", async () => {
    const w = await buildWorld();
    const id = await newCompany(w, "suspended");
    expect(await fail(as(w, "operator").mutation(api.authz.operatorCompanies.suspend, { companyId: id, reason: "x" }))).toBe("invalid_transition");
    expect(await auditRows(w)).toEqual([]);
  });

  it("refuses to suspend a closed company (AC1: closing is final)", async () => {
    const w = await buildWorld();
    const id = await newCompany(w, "closed");
    expect(await fail(as(w, "operator").mutation(api.authz.operatorCompanies.suspend, { companyId: id, reason: "x" }))).toBe("invalid_transition");
    expect((await company(w, id))!.status).toBe("closed");
    expect(await auditRows(w)).toEqual([]);
  });

  it("reinstates to the previous status but NEVER restores revoked grants", async () => {
    const w = await buildWorld();
    const mine = await grant(w);
    await as(w, "operator").mutation(api.authz.operatorCompanies.suspend, { companyId: w.ids.company, reason: "abuse" });
    await as(w, "operator").mutation(api.authz.operatorCompanies.reinstate, { companyId: w.ids.company, reason: "resolved" });
    expect((await company(w, w.ids.company))?.status).toBe("approved");
    expect((await company(w, w.ids.company))?.statusBeforeSuspension).toBeUndefined();
    expect(await grantStatus(w, mine)).toBe("revoked");
    const identity = await as(w, "recruiter").run((ctx) => authorize(ctx, { op: "employer.identity", jobId: w.ids.job, candidateId: w.ids.candidate }));
    expect(identity).toEqual({ allowed: false, reason: "no_active_grant" });
    expect((await auditRows(w)).map((r) => r.action)).toEqual(["company.suspend", "company.reinstate"]);
  });

  it("a grant created while the company was suspended is revoked at reinstatement, so it can never go live", async () => {
    const w = await buildWorld();
    await as(w, "operator").mutation(api.authz.operatorCompanies.suspend, { companyId: w.ids.company, reason: "abuse" });
    const sneaky = await grant(w); // e.g. a future code path that forgot to check company status
    await as(w, "operator").mutation(api.authz.operatorCompanies.reinstate, { companyId: w.ids.company, reason: "resolved" });
    expect(await grantStatus(w, sneaky)).toBe("revoked");
    const identity = await as(w, "recruiter").run((ctx) => authorize(ctx, { op: "employer.identity", jobId: w.ids.job, candidateId: w.ids.candidate }));
    expect(identity).toEqual({ allowed: false, reason: "no_active_grant" });
  });

  it("reinstatement leaves other companies' grants alone", async () => {
    const w = await buildWorld();
    const other = await grant(w, { companyId: w.ids.otherCompany, jobId: w.ids.otherJob, recruiterId: w.ids.outsider });
    await as(w, "operator").mutation(api.authz.operatorCompanies.suspend, { companyId: w.ids.company, reason: "abuse" });
    await as(w, "operator").mutation(api.authz.operatorCompanies.reinstate, { companyId: w.ids.company, reason: "resolved" });
    expect(await grantStatus(w, other)).toBe("active");
  });

  it("reinstating a company that was never approved does not approve it", async () => {
    const w = await buildWorld();
    const id = await newCompany(w, "needs-info");
    await as(w, "operator").mutation(api.authz.operatorCompanies.suspend, { companyId: id, reason: "x" });
    await as(w, "operator").mutation(api.authz.operatorCompanies.reinstate, { companyId: id, reason: "y" });
    expect((await company(w, id))?.status).toBe("needs-info");
  });

  it("refuses to reinstate a company that is not suspended", async () => {
    const w = await buildWorld();
    expect(await fail(as(w, "operator").mutation(api.authz.operatorCompanies.reinstate, { companyId: w.ids.company, reason: "x" }))).toBe("invalid_transition");
    expect(await auditRows(w)).toEqual([]);
  });

  it("a suspended company with no remembered status is reinstated to needs-info, never straight to approved", async () => {
    const w = await buildWorld();
    const id = await newCompany(w, "suspended"); // e.g. suspended by an older process; no statusBeforeSuspension
    await as(w, "operator").mutation(api.authz.operatorCompanies.reinstate, { companyId: id, reason: "recheck" });
    expect((await company(w, id))?.status).toBe("needs-info");
  });
});

describe("every write needs a reason", () => {
  it("rejects blank reasons everywhere, with no change and no log", async () => {
    const w = await buildWorld();
    const id = await newCompany(w);
    const op = as(w, "operator");
    const results = await Promise.all([
      fail(op.mutation(api.authz.operatorCompanies.review, { companyId: id, outcome: "approved", reason: "   " })),
      fail(op.mutation(api.authz.operatorCompanies.setQuota, { companyId: id, quota: 5, reason: "" })),
      fail(op.mutation(api.authz.operatorCompanies.suspend, { companyId: id, reason: "\t" })),
    ]);
    expect(results).toEqual(["reason_required", "reason_required", "reason_required"]);
    expect((await company(w, id))?.status).toBe("unreviewed");
    expect(await auditRows(w)).toEqual([]);
  });
});

describe("AC1 follow-up: jobs a closure left open", () => {
  /** The world's company, closed by its self-serve closure with its published job skipped (AC1 companyClosure.ts). */
  async function closedWithJobLeft() {
    const w = await buildWorld();
    await w.t.run(async (ctx) => {
      await ctx.db.patch(w.ids.company, { status: "closed" });
      await ctx.db.insert("companyClosures", { companyId: w.ids.company, status: "closed", requestedAt: 1, requestedBy: w.ids.recruiter, effectiveAt: 2, startedAt: 3, closedAt: 4, jobsClosed: 0, skippedJobs: [w.ids.job], statusBefore: "approved" });
    });
    return w;
  }
  const queue = (w: World, status?: "closed") => as(w, "operator").mutation(api.authz.operatorCompanies.queue, status ? { status } : {});
  const closeLeft = (w: World, jobId: Id<"jobs"> = w.ids.job, reason = "closure skipped it", companyId: Id<"companies"> = w.ids.company) =>
    as(w, "operator").mutation(api.authz.operatorCompanies.closeJobLeftOpen, { companyId, jobId, reason });
  const jobRow = (w: World, id: Id<"jobs"> = w.ids.job) => w.t.run((ctx) => ctx.db.get(id));

  it("lists closed companies, by the Closed filter too, with how many published jobs they still have", async () => {
    const w = await closedWithJobLeft();
    const rows = await queue(w, "closed");
    expect(rows.map((r) => [r.id, r.status, r.jobsLeftOpen])).toEqual([[w.ids.company, "closed", 1]]);
    const all = await queue(w);
    expect(all.find((r) => r.id === w.ids.company)?.jobsLeftOpen).toBe(1);
    // Only a closed company has jobs "left open": an open company's published jobs are just open.
    expect(all.find((r) => r.id === w.ids.otherCompany)?.jobsLeftOpen).toBeNull();
  });

  it("shows 0 once nothing is left open, and counts only published jobs", async () => {
    const w = await closedWithJobLeft();
    await w.t.run(async (ctx) => {
      await ctx.db.patch(w.ids.job, { status: "closed", closedAt: 5 });
      await ctx.db.insert("jobs", { companyId: w.ids.company, status: "draft", ...jobRowFields(starterDraft("Draft"), 1) });
    });
    expect((await queue(w, "closed"))[0]?.jobsLeftOpen).toBe(0);
  });

  it("closes a job left open through the usual close path, audits it, and tells the company's own log", async () => {
    const w = await closedWithJobLeft();
    const grant = await w.t.run((ctx) => ctx.db.insert("revealGrants", { recruiterId: w.ids.recruiter, companyId: w.ids.company, jobId: w.ids.job, candidateId: w.ids.candidate, status: "active", createdAt: 1 }));
    expect(await fail(closeLeft(w))).toBe("ok");
    expect(await jobRow(w)).toMatchObject({ status: "closed", closeReason: "other" });
    // The usual close path ends the job's reveals.
    expect((await w.t.run((ctx) => ctx.db.get(grant)))?.status).not.toBe("active");
    const log = await auditRows(w);
    expect(log.map((r) => r.action)).toEqual(["job.close", "company.closure.job_closed"]);
    expect(log[1]).toMatchObject({ actorId: w.ids.operator, targetKind: "job", targetId: w.ids.job, reason: "closure skipped it" });
    expect(log[0]!.actorId).toBe(w.ids.operator);
    const own = await w.t.run((ctx) => ctx.db.query("companyAudit").withIndex("by_company", (q) => q.eq("companyId", w.ids.company)).collect());
    expect(own.map((e) => e.action)).toEqual(["data.closure_job_closed"]);
    // The company's log never carries the operator's internal reason.
    expect(JSON.stringify(own)).not.toContain("closure skipped it");
    expect((await queue(w, "closed"))[0]?.jobsLeftOpen).toBe(0);
    expect((await w.t.run((ctx) => verifyChain(ctx, "auditLog"))).ok).toBe(true);
  });

  it("refuses with no change and no log: a company that isn't closed, a job of another company, a job that isn't published, a blank reason", async () => {
    const w = await closedWithJobLeft();
    const draft = await w.t.run((ctx) => ctx.db.insert("jobs", { companyId: w.ids.company, status: "draft", ...jobRowFields(starterDraft("Draft"), 1) }));
    expect(await fail(closeLeft(w, w.ids.otherJob, "x", w.ids.otherCompany))).toBe("invalid_transition");
    expect(await fail(closeLeft(w, w.ids.otherJob))).toBe("invalid_transition");
    expect(await fail(closeLeft(w, draft))).toBe("invalid_transition");
    expect(await fail(closeLeft(w, w.ids.job, "  "))).toBe("reason_required");
    expect((await jobRow(w))?.status).toBe("published");
    expect((await jobRow(w, w.ids.otherJob))?.status).toBe("published");
    expect(await auditRows(w)).toEqual([]);
  });
});
