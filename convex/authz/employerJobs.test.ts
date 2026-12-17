import { CORE_REQUIREMENTS, DEFAULT_MIN_SAMPLES, REQUIREMENT_LIBRARY, requirementKey, type JobContentInput } from "@truthboard/core";
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import schema from "../schema";
import { modules } from "../test.setup";
import { CLOSE_PAGE, MAX_JOBS_LISTED, REVEAL_COUNT_CAP, closeJob, jobRowFields, starterDraft, createJob, publishJob, readJob, reopenJob, saveJobDraft } from "./employerJobs";
import { authorize } from "./index";
import { CONSENT_IN_FORCE, insertUser, who } from "./world.test-helper";

/**
 * J2: jobs, versions, requirements, publish, close and reopen, enforced in convex/authz (spec 6 step 3, 6a, 6g, 7.2;
 * build plan J2). Every writer takes an `employer.jobs` capability; publishing needs `access: "publish"` (an approved,
 * verified company).
 */
const DESCRIPTION =
  "You will build and run the AI tools our support team uses every day. You will ship changes to the ticket router, " +
  "check model output before customers see it, and write up what you learned for the team. Show us a repo, a video " +
  "or a write-up of AI used in real support work, so we can see how you check the work.";

async function buildJobsWorld(status: "approved" | "unreviewed" = "approved") {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const admin = await insertUser(ctx, "admin", "recruiter");
    const recruiter = await insertUser(ctx, "recruiter", "recruiter");
    const manager = await insertUser(ctx, "manager", "recruiter");
    const rival = await insertUser(ctx, "rival", "recruiter");
    const loner = await insertUser(ctx, "loner", "recruiter");
    const candidate = await insertUser(ctx, "candidate", "candidate");
    const candidate2 = await insertUser(ctx, "candidate2", "candidate");
    const operator = await insertUser(ctx, "operator", "operator");
    const company = await ctx.db.insert("companies", { name: "Northwind", nameKey: "northwind", website: "https://northwind.example", domainVerified: status === "approved", status, revealQuota: 5, submittedAt: 1 });
    const other = await ctx.db.insert("companies", { name: "Rival", nameKey: "rival", website: "https://rival.example", domainVerified: true, status: "approved", revealQuota: 5, submittedAt: 1 });
    await ctx.db.insert("memberships", { companyId: company, userId: admin, role: "admin", status: "active" });
    await ctx.db.insert("memberships", { companyId: company, userId: recruiter, role: "recruiter", status: "active" });
    await ctx.db.insert("memberships", { companyId: company, userId: manager, role: "hiring_manager", status: "active" });
    await ctx.db.insert("memberships", { companyId: other, userId: rival, role: "admin", status: "active" });
    for (const c of [candidate, candidate2]) await ctx.db.insert("candidateSettings", { userId: c, visible: true, deleted: false, consent: CONSENT_IN_FORCE, rightsAttestedAt: 1 });
    return { admin, recruiter, manager, rival, loner, candidate, candidate2, operator, company, other };
  });
  return { t, ids };
}
type World = Awaited<ReturnType<typeof buildJobsWorld>>;

const as = (w: World, name: string) => w.t.withIdentity(who(name));
const outcome = (promise: Promise<unknown>) => promise.then(() => "ok", (e) => String(e.data ?? e.message));
/** Runs a step that must succeed, failing the test with an assertion (not a thrown error) if it is refused. */
async function ok<T>(promise: Promise<T>): Promise<T> {
  const result = await promise.then((value) => ({ value }), (e) => ({ refused: String(e.data ?? e.message) }));
  expect(result).not.toHaveProperty("refused");
  return (result as { value: T }).value;
}
const job = (w: World, id: Id<"jobs">) => w.t.run(async (ctx) => (await ctx.db.get(id))!);
const versions = (w: World, id: Id<"jobs">) => w.t.run((ctx) => ctx.db.query("jobVersions").withIndex("by_job", (q) => q.eq("jobId", id)).collect());
const audit = (w: World) => w.t.run(async (ctx) => (await ctx.db.query("auditLog").collect()).map((a) => ({ action: a.action, targetId: a.targetId, reason: a.reason })));

const NEW_JOB = { title: "Support Automation Engineer", description: DESCRIPTION, location: "TX", city: "Austin", employmentType: "Full-time", workMode: "Hybrid", payMin: 90000 as number | null, payMax: 120000 as number | null, payPeriod: "year" as const, openings: 1 };

async function create(w: World, name = "recruiter", input: Partial<typeof NEW_JOB> = {}, companyId = w.ids.company) {
  const { jobId } = await as(w, name).mutation(api.employer.jobs.create, { companyId, ...NEW_JOB, ...input });
  return jobId;
}

/** The editor's draft for a job: the stored draft, with core requirements sent by key only. */
async function draftOf(w: World, id: Id<"jobs">): Promise<JobContentInput> {
  const row = await job(w, id);
  return {
    ...row.draft,
    requirements: row.draft.requirements.map((r) => (r.kind === "core" ? { kind: "core" as const, key: r.key, weight: r.weight } : { kind: "own" as const, name: r.name, evidence: r.evidence, weight: r.weight })),
  };
}
const save = (w: World, id: Id<"jobs">, content: JobContentInput, name = "recruiter") => as(w, name).mutation(api.employer.jobs.save, { jobId: id, content });
const publish = (w: World, id: Id<"jobs">, name = "recruiter") => as(w, name).mutation(api.employer.jobs.publish, { jobId: id });
const close = (w: World, id: Id<"jobs">, reason: "filled" | "other" = "filled", name = "recruiter") => as(w, name).mutation(api.employer.jobs.close, { jobId: id, reason });
const reopen = (w: World, id: Id<"jobs">, name = "recruiter") => as(w, name).mutation(api.employer.jobs.reopen, { jobId: id });

describe("creating a job", () => {
  it("makes a draft with the four core requirements spread evenly and the company's default samples, and audits it", async () => {
    const w = await buildJobsWorld();
    const id = await create(w);
    const row = await job(w, id);
    expect(row).toMatchObject({ companyId: w.ids.company, status: "draft", dirty: false });
    expect(row.publishedVersion).toBeUndefined();
    expect(row.draft).toMatchObject({ title: "Support Automation Engineer", location: "TX", city: "Austin", minSamples: 2, openings: 1 });
    expect(row.draft.requirements.map((r) => [r.key, r.kind, r.name, r.weight])).toEqual(CORE_REQUIREMENTS.map((c) => [c.key, "core", c.name, 25]));
    expect(await audit(w)).toEqual([{ action: "job.create", targetId: id, reason: undefined }]);
  });

  it("takes samples needed from company settings when set", async () => {
    const w = await buildJobsWorld();
    await w.t.run((ctx) => ctx.db.insert("companySettings", { companyId: w.ids.company, defaultMinSamples: 3 }));
    expect((await job(w, await create(w))).draft.minSamples).toBe(3);
  });

  it("falls back to the default samples when the company's stored default is out of range", async () => {
    for (const stored of [0, 5, 2.5, -1]) {
      const w = await buildJobsWorld();
      await w.t.run((ctx) => ctx.db.insert("companySettings", { companyId: w.ids.company, defaultMinSamples: stored }));
      let id: Id<"jobs"> | undefined;
      const result = await create(w).then((made) => ((id = made), "ok"), (e) => String(e.data ?? e.message));
      expect(result, String(stored)).toBe("ok");
      expect((await job(w, id!)).draft.minSamples, String(stored)).toBe(DEFAULT_MIN_SAMPLES);
    }
  });

  it("on a single-company instance (IN1), publishing still needs an approved company with a verified domain", async () => {
    const cases = [
      { status: "unreviewed", domainVerified: false, expected: "company_not_approved" },
      { status: "unreviewed", domainVerified: true, expected: "company_not_approved" },
      { status: "approved", domainVerified: false, expected: "company_domain_unverified" },
      { status: "suspended", domainVerified: true, expected: "company_not_approved" },
      { status: "approved", domainVerified: true, expected: "ok" },
    ] as const;
    for (const c of cases) {
      const w = await buildJobsWorld();
      await w.t.run((ctx) => ctx.db.insert("instanceSettings", { mode: "single", companyId: w.ids.company }));
      const id = await create(w);
      await w.t.run((ctx) => ctx.db.patch(w.ids.company, { status: c.status, domainVerified: c.domainVerified }));
      const label = `${c.status}, verified ${c.domainVerified}`;
      const decision = await as(w, "recruiter").run((ctx) => authorize(ctx, { op: "employer.jobs", companyId: w.ids.company, access: "publish" }));
      expect(decision.allowed ? "ok" : decision.reason, label).toBe(c.expected);
      // The API answers with the opaque code, and publishes nothing.
      expect(await outcome(publish(w, id)), label).toBe(c.expected === "ok" ? "ok" : "forbidden");
      expect((await job(w, id)).status, label).toBe(c.expected === "ok" ? "published" : "draft");
    }
  });

  it("lets a company that isn't approved yet prepare drafts, as spec 6 step 2", async () => {
    const w = await buildJobsWorld("unreviewed");
    expect(await outcome(create(w, "admin"))).toBe("ok");
  });

  it("refuses a bad title or location with the core problem code, and writes nothing", async () => {
    const w = await buildJobsWorld();
    expect(await outcome(create(w, "recruiter", { title: "  " }))).toBe("title_required");
    expect(await outcome(create(w, "recruiter", { location: "ON" }))).toBe("location_invalid");
    expect(await w.t.run((ctx) => ctx.db.query("jobs").collect())).toEqual([]);
  });

  it("is refused for hiring managers, other companies, candidates, operators and people with no company", async () => {
    const w = await buildJobsWorld();
    for (const name of ["manager", "rival", "candidate", "operator", "loner"]) expect(await outcome(create(w, name)), name).toBe("forbidden");
    expect(await w.t.run((ctx) => ctx.db.query("jobs").collect())).toEqual([]);
  });
});

describe("editing a draft", () => {
  it("saves the content, keying own requirements by wording; a request that tries to rename a core requirement is refused", async () => {
    const w = await buildJobsWorld();
    const id = await create(w);
    const lib = REQUIREMENT_LIBRARY.find((l) => l.key === "dashboards")!;
    const draft = await draftOf(w, id);
    const renamed = { ...draft, requirements: draft.requirements.map((r) => ({ ...r, name: "Renamed", evidence: "Changed." })) as never };
    expect(await outcome(save(w, id, renamed))).not.toBe("ok");
    const keyed = { ...draft, requirements: [...draft.requirements, { kind: "own", name: lib.name, evidence: lib.evidence, weight: 20, key: "ai_tool_depth" }] as never };
    expect(await outcome(save(w, id, keyed))).not.toBe("ok");
    await ok(save(w, id, { ...draft, requirements: [...draft.requirements.map((r) => ({ ...r, weight: 20 })), { kind: "own", name: lib.name, evidence: lib.evidence, weight: 20 }] }));
    const row = await job(w, id);
    expect(row.draft.requirements.map((r) => r.name)).toEqual([...CORE_REQUIREMENTS.map((c) => c.name), lib.name]);
    expect(row.draft.requirements[4]).toMatchObject({ kind: "own", key: "custom_dashboards" });
    expect(row.dirty).toBe(false);
  });

  it("spreads emphasis evenly on the server when asked (Spread evenly, adding or removing a requirement)", async () => {
    const w = await buildJobsWorld();
    const id = await create(w);
    const draft = await draftOf(w, id);
    const more = { ...draft, requirements: [...draft.requirements.map((r) => ({ ...r, weight: 1 })), { kind: "own" as const, name: "Queue tooling", evidence: "Internal tools that cut repeat queue work.", weight: 99 }] };
    await ok(as(w, "recruiter").mutation(api.employer.jobs.save, { jobId: id, content: more, rebalance: "spread" }));
    expect((await job(w, id)).draft.requirements.map((r) => r.weight)).toEqual([20, 20, 20, 20, 20]);
  });

  it("scales out-of-range emphasis to fit on the server when asked, keeping its proportions (Scale to fit)", async () => {
    const w = await buildJobsWorld();
    const id = await create(w);
    const draft = await draftOf(w, id);
    const over = { ...draft, requirements: draft.requirements.map((r, i) => ({ ...r, weight: [30, 30, 20, 30][i]! })) };
    await ok(as(w, "recruiter").mutation(api.employer.jobs.save, { jobId: id, content: over, rebalance: "scale" }));
    expect((await job(w, id)).draft.requirements.map((r) => r.weight)).toEqual([28, 27, 18, 27]);
    const page = await as(w, "recruiter").query(api.employer.jobs.get, { jobId: id });
    expect(page.weights).toEqual({ total: 100, problem: null });
  });

  it("refuses a draft that removes, reorders or duplicates a core requirement", async () => {
    const w = await buildJobsWorld();
    const id = await create(w);
    const draft = await draftOf(w, id);
    const swapped = { ...draft, requirements: [draft.requirements[1]!, draft.requirements[0]!, ...draft.requirements.slice(2)] };
    expect(await outcome(save(w, id, swapped))).toBe("core_requirements");
    expect(await outcome(save(w, id, { ...draft, requirements: draft.requirements.slice(1) }))).toBe("core_requirements");
    expect((await job(w, id)).draft.requirements.map((r) => r.key)).toEqual(CORE_REQUIREMENTS.map((c) => c.key));
  });

  it("is refused across companies and for a hiring manager, the same as a job that doesn't exist", async () => {
    const w = await buildJobsWorld();
    const id = await create(w);
    const draft = await draftOf(w, id);
    for (const name of ["rival", "manager", "candidate", "loner"]) expect(await outcome(save(w, id, { ...draft, title: "Taken" }, name)), name).toBe("forbidden");
    expect(await outcome(as(w, "recruiter").mutation(api.employer.jobs.save, { jobId: "not-a-job", content: draft }))).toBe("forbidden");
    expect((await job(w, id)).draft.title).toBe(NEW_JOB.title);
  });

  it("refuses edits to a closed job", async () => {
    const w = await buildJobsWorld();
    const id = await create(w);
    await ok(publish(w, id));
    await ok(close(w, id));
    expect(await outcome(save(w, id, { ...(await draftOf(w, id)), title: "Again" }))).toBe("job_closed");
  });
});

describe("publishing", () => {
  it("publishes version 1 with the draft content and the suggestions left open, and audits it", async () => {
    const w = await buildJobsWorld();
    const id = await create(w);
    const draft = await draftOf(w, id);
    await ok(save(w, id, { ...draft, description: DESCRIPTION.replace(", so we can see how you check the work.", ". Join as a ninja.") }));
    await ok(publish(w, id));
    const row = await job(w, id);
    expect(row).toMatchObject({ status: "published", dirty: false, publishedVersion: 1 });
    const [v1] = await versions(w, id);
    expect(v1).toMatchObject({ version: 1, companyId: w.ids.company, publishedBy: w.ids.recruiter, findings: ["person-personality", "hype"] });
    expect(v1!.content).toEqual(row.draft);
    expect((await audit(w)).map((a) => a.action)).toEqual(["job.create", "job.publish"]);
  });

  it("refuses with job_not_ready while any must-fix stands, and publishes nothing", async () => {
    const w = await buildJobsWorld();
    const id = await create(w);
    const draft = await draftOf(w, id);
    const cases: [string, JobContentInput][] = [
      ["length", { ...draft, description: "Short brief." }],
      ["pay", { ...draft, payMin: null, payMax: null }],
      ["age", { ...draft, description: `${DESCRIPTION} We want someone young and energetic.` }],
      ["weights", { ...draft, requirements: draft.requirements.map((r) => ({ ...r, weight: 30 })) }],
      ["person", { ...draft, requirements: [...draft.requirements.map((r) => ({ ...r, weight: 20 })), { kind: "own", name: "Team player", evidence: "A passionate team player.", weight: 20 }] }],
    ];
    for (const [label, content] of cases) {
      await ok(save(w, id, content));
      expect(await outcome(publish(w, id)), label).toBe("job_not_ready");
    }
    expect(await versions(w, id)).toEqual([]);
    expect((await job(w, id)).status).toBe("draft");
  });

  it("is refused until the company is approved and verified", async () => {
    const w = await buildJobsWorld("unreviewed");
    const id = await create(w, "admin");
    expect(await outcome(publish(w, id, "admin"))).toBe("forbidden");
    expect((await job(w, id)).status).toBe("draft");
  });

  it("keeps the published version live while a published job's edits stay in the draft, until Update job", async () => {
    const w = await buildJobsWorld();
    const id = await create(w);
    await ok(publish(w, id));
    const draft = await draftOf(w, id);
    const lib = REQUIREMENT_LIBRARY.find((l) => l.key === "testing")!;
    await ok(save(w, id, { ...draft, title: "Support Automation Lead", requirements: [...draft.requirements.map((r) => ({ ...r, weight: 20 })), { kind: "own", name: lib.name, evidence: lib.evidence, weight: 20 }] }));
    let row = await job(w, id);
    expect(row).toMatchObject({ status: "published", dirty: true, publishedVersion: 1 });
    const page = await as(w, "recruiter").query(api.employer.jobs.get, { jobId: id });
    expect(page).toMatchObject({ status: "published", dirty: true });
    expect(page.published!.title).toBe(NEW_JOB.title);
    expect(page.published!.requirements).toHaveLength(4);
    expect(page.draft.title).toBe("Support Automation Lead");
    await ok(publish(w, id));
    row = await job(w, id);
    expect(row).toMatchObject({ dirty: false, publishedVersion: 2 });
    const all = await versions(w, id);
    expect(all.map((v) => v.version)).toEqual([1, 2]);
    expect(all[0]!.content.title).toBe(NEW_JOB.title);
    expect(all[1]!.content.requirements.map((r) => r.key)).toEqual([...CORE_REQUIREMENTS.map((c) => c.key), requirementKey(lib.name, lib.evidence)]);
    expect((await audit(w)).map((a) => a.action)).toEqual(["job.create", "job.publish", "job.edit", "job.update"]);
  });

  it("audits the first edit after each publish, once, but not the saves of a draft that was never published", async () => {
    const w = await buildJobsWorld();
    const id = await create(w);
    const draft = await draftOf(w, id);
    await ok(save(w, id, { ...draft, title: "Draft one" }));
    await ok(publish(w, id));
    await ok(save(w, id, { ...draft, title: "Edit one" }));
    await ok(save(w, id, { ...draft, title: "Edit two" }));
    await ok(publish(w, id));
    await ok(save(w, id, { ...draft, title: "Edit three" }));
    const edits = (await audit(w)).filter((a) => a.action === "job.edit");
    expect(edits).toEqual([
      { action: "job.edit", targetId: id, reason: "draft after version 1" },
      { action: "job.edit", targetId: id, reason: "draft after version 2" },
    ]);
  });

  it("refuses to publish a job with nothing new or a closed job", async () => {
    const w = await buildJobsWorld();
    const id = await create(w);
    await ok(publish(w, id));
    expect(await outcome(publish(w, id))).toBe("invalid_transition");
    await ok(close(w, id));
    expect(await outcome(publish(w, id))).toBe("invalid_transition");
    expect((await versions(w, id)).map((v) => v.version)).toEqual([1]);
  });
});

describe("closing and reopening", () => {
  async function withAccess(w: World, id: Id<"jobs">) {
    return w.t.run(async (ctx) => {
      const { company, recruiter, manager, candidate, candidate2, admin } = w.ids;
      const g1 = await ctx.db.insert("revealGrants", { recruiterId: recruiter, companyId: company, jobId: id, candidateId: candidate, status: "active", createdAt: 1 });
      const g2 = await ctx.db.insert("revealGrants", { recruiterId: admin, companyId: company, jobId: id, candidateId: candidate2, status: "active", createdAt: 1 });
      const s1 = await ctx.db.insert("shares", { companyId: company, jobId: id, candidateId: candidate, hiringManagerId: manager, sharedById: recruiter, status: "active", createdAt: 1 });
      return { g1, g2, s1 };
    });
  }

  it("ends every reveal and share for the job, and only that job, records why, and audits the counts", async () => {
    const w = await buildJobsWorld();
    const id = await create(w);
    const keep = await create(w, "recruiter", { title: "Second role" });
    await ok(publish(w, id));
    await ok(publish(w, keep));
    const ended = await withAccess(w, id);
    const kept = await withAccess(w, keep);
    await ok(close(w, id, "other"));
    const row = await job(w, id);
    expect(row).toMatchObject({ status: "closed", closeReason: "other", dirty: false });
    expect(row.closedAt).toEqual(expect.any(Number));
    const after = await w.t.run(async (ctx) => ({
      ended: [(await ctx.db.get(ended.g1))!.status, (await ctx.db.get(ended.g2))!.status, (await ctx.db.get(ended.s1))!.status],
      kept: [(await ctx.db.get(kept.g1))!.status, (await ctx.db.get(kept.g2))!.status, (await ctx.db.get(kept.s1))!.status],
    }));
    expect(after.ended).toEqual(["revoked", "revoked", "ended"]);
    expect(after.kept).toEqual(["active", "active", "active"]);
    expect((await audit(w)).filter((a) => a.action === "job.close")).toEqual([{ action: "job.close", targetId: id, reason: "other; 2 reveals, 1 share and 0 invite shares ended" }]);
    // Nobody reads the job's candidates any more.
    const denied = await as(w, "recruiter").run(async (ctx) => authorize(ctx, { op: "employer.maskedCandidates", jobId: id }));
    expect(denied).toEqual({ allowed: false, reason: "job_not_open" });
  });

  describe("with many reveals", () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());
    it("ends the first page inside the close itself, and the rest in scheduled steps, one page each", async () => {
      const w = await buildJobsWorld();
      const id = await create(w);
      await ok(publish(w, id));
      const total = 2 * CLOSE_PAGE + 5;
      await w.t.run(async (ctx) => {
        for (let i = 0; i < total; i++) {
          const c = await insertUser(ctx, `c${i}`, "candidate");
          await ctx.db.insert("revealGrants", { recruiterId: w.ids.recruiter, companyId: w.ids.company, jobId: id, candidateId: c, status: "active", createdAt: 1 });
        }
      });
      await ok(close(w, id));
      const active = () => w.t.run(async (ctx) => (await ctx.db.query("revealGrants").withIndex("by_job", (q) => q.eq("jobId", id).eq("status", "active")).collect()).length);
      expect(await active()).toBe(CLOSE_PAGE + 5);
      await w.t.finishAllScheduledFunctions(vi.runAllTimers);
      expect(await active()).toBe(0);
      const done = (await audit(w)).filter((a) => a.action.startsWith("job.close"));
      expect(done).toEqual([
        { action: "job.close", targetId: id, reason: "filled; 100 reveals, 0 shares and 0 invite shares ended, more in steps" },
        { action: "job.close.finished", targetId: id, reason: "205 reveals, 0 shares and 0 invite shares ended in all, 2 scheduled steps" },
      ]);
    });

    it("refuses to reopen while the close is still ending reveals or shares, then reopens once it has finished", async () => {
      const w = await buildJobsWorld();
      const id = await create(w);
      await ok(publish(w, id));
      await w.t.run(async (ctx) => {
        for (let i = 0; i < CLOSE_PAGE + 3; i++) {
          const c = await insertUser(ctx, `c${i}`, "candidate");
          await ctx.db.insert("revealGrants", { recruiterId: w.ids.recruiter, companyId: w.ids.company, jobId: id, candidateId: c, status: "active", createdAt: 1 });
        }
      });
      await ok(close(w, id));
      expect(await outcome(reopen(w, id))).toBe("close_in_progress");
      expect((await job(w, id)).status).toBe("closed");
      await w.t.finishAllScheduledFunctions(vi.runAllTimers);
      await ok(reopen(w, id));
      expect((await job(w, id)).status).toBe("draft");
    });

    it("a close step still pending after a reopen ends only reveals made before that close", async () => {
      const w = await buildJobsWorld();
      const id = await create(w);
      await ok(publish(w, id));
      const early = await w.t.run(async (ctx) => {
        const ids = [];
        for (let i = 0; i < CLOSE_PAGE + 1; i++) {
          const c = await insertUser(ctx, `c${i}`, "candidate");
          ids.push(await ctx.db.insert("revealGrants", { recruiterId: w.ids.recruiter, companyId: w.ids.company, jobId: id, candidateId: c, status: "active", createdAt: 1 }));
        }
        return ids;
      });
      await ok(close(w, id));
      const closedAt = (await job(w, id)).closedAt!;
      // The one reveal the first page left ends another way (the candidate withdrew it), so the job can reopen while
      // the close's next step is still scheduled.
      await w.t.run((ctx) => ctx.db.patch(early[CLOSE_PAGE]!, { status: "revoked" }));
      await ok(reopen(w, id));
      await ok(publish(w, id));
      const fresh = await w.t.run((ctx) => ctx.db.insert("revealGrants", { recruiterId: w.ids.recruiter, companyId: w.ids.company, jobId: id, candidateId: w.ids.candidate, status: "active", createdAt: closedAt + 1 }));
      await w.t.finishAllScheduledFunctions(vi.runAllTimers);
      expect((await w.t.run((ctx) => ctx.db.get(fresh)))!.status).toBe("active");
    });

    it("refuses to reopen while a share made before the close is still active", async () => {
      const w = await buildJobsWorld();
      const id = await create(w);
      await ok(publish(w, id));
      await ok(close(w, id));
      const closedAt = (await job(w, id)).closedAt!;
      const share = await w.t.run((ctx) => ctx.db.insert("shares", { candidateId: w.ids.candidate, companyId: w.ids.company, jobId: id, hiringManagerId: w.ids.manager, sharedById: w.ids.recruiter, status: "active", createdAt: closedAt }));
      expect(await outcome(reopen(w, id))).toBe("close_in_progress");
      await w.t.run((ctx) => ctx.db.patch(share, { status: "ended" }));
      await ok(reopen(w, id));
    });
  });

  it("closes only a published job, with one of the two reasons", async () => {
    const w = await buildJobsWorld();
    const id = await create(w);
    expect(await outcome(close(w, id))).toBe("invalid_transition");
    await ok(publish(w, id));
    expect(await outcome(as(w, "recruiter").mutation(api.employer.jobs.close, { jobId: id, reason: "bored" as never }))).not.toBe("ok");
    // The writer checks the reason itself too, not only the API's argument validator.
    const direct = await as(w, "recruiter").run(async (ctx) => {
      const cap = await authorize(ctx, { op: "employer.jobs", companyId: w.ids.company, access: "draft" });
      if (!cap.allowed) throw new Error("setup");
      return closeJob(ctx, cap.capability as never, id, "bored" as never).then(() => "ok", (e) => String(e.data ?? e.message));
    });
    expect(direct).toBe("invalid_request");
    expect((await job(w, id)).status).toBe("published");
  });

  it("reopens a closed job as a draft; earlier reveals don't come back", async () => {
    const w = await buildJobsWorld();
    const id = await create(w);
    await ok(publish(w, id));
    const access = await withAccess(w, id);
    await ok(close(w, id));
    await ok(reopen(w, id));
    const row = await job(w, id);
    expect(row).toMatchObject({ status: "draft", dirty: false, publishedVersion: 1 });
    expect(row.closedAt).toBeUndefined();
    expect(row.closeReason).toBeUndefined();
    expect((await w.t.run((ctx) => ctx.db.get(access.g1)))!.status).toBe("revoked");
    expect(await outcome(reopen(w, id))).toBe("invalid_transition");
    // Publishing again makes a new version.
    await ok(publish(w, id));
    expect((await versions(w, id)).map((v) => v.version)).toEqual([1, 2]);
    expect((await audit(w)).map((a) => a.action)).toEqual(["job.create", "job.publish", "job.close", "job.reopen", "job.publish"]);
  });

  it("close and reopen are refused across companies and for hiring managers", async () => {
    const w = await buildJobsWorld();
    const id = await create(w);
    await ok(publish(w, id));
    for (const name of ["rival", "manager", "candidate"]) expect(await outcome(close(w, id, "filled", name)), name).toBe("forbidden");
    expect((await job(w, id)).status).toBe("published");
  });
});

describe("the writers check their capability first", () => {
  it("refuse a capability for another operation or a draft capability where publish is needed", async () => {
    const w = await buildJobsWorld();
    const id = await create(w);
    const results = await as(w, "admin").run(async (ctx) => {
      const draftCap = await authorize(ctx, { op: "employer.jobs", companyId: w.ids.company, access: "draft" });
      const settings = await authorize(ctx, { op: "employer.companySettings", companyId: w.ids.company });
      const draft = (await ctx.db.get(id))!.draft;
      const tries: [string, () => Promise<unknown>][] = [
        ["publish with draft", () => publishJob(ctx, draftCap.allowed ? (draftCap.capability as never) : (null as never), id)],
        ["create with settings", () => createJob(ctx, settings.allowed ? (settings.capability as never) : (null as never), { ...NEW_JOB })],
        ["save with settings", () => saveJobDraft(ctx, settings.allowed ? (settings.capability as never) : (null as never), id, { ...draft } as never)],
        ["close with settings", () => closeJob(ctx, settings.allowed ? (settings.capability as never) : (null as never), id, "filled")],
        ["reopen with settings", () => reopenJob(ctx, settings.allowed ? (settings.capability as never) : (null as never), id)],
      ];
      const out: Record<string, string> = {};
      for (const [label, fn] of tries) out[label] = await fn().then(() => "ok", (e) => String(e.data ?? e.message));
      return out;
    });
    for (const [label, result] of Object.entries(results)) expect(result, label).toBe("forbidden");
    expect((await job(w, id)).status).toBe("draft");
  });

  it("refuse another company's job even with a valid capability for the caller's own company", async () => {
    const w = await buildJobsWorld();
    const theirs = await create(w, "rival", { title: "Rival role" }, w.ids.other);
    await ok(publish(w, theirs, "rival"));
    const before = await job(w, theirs);
    const results = await as(w, "admin").run(async (ctx) => {
      const draftCap = await authorize(ctx, { op: "employer.jobs", companyId: w.ids.company, access: "draft" });
      const publishCap = await authorize(ctx, { op: "employer.jobs", companyId: w.ids.company, access: "publish" });
      if (!draftCap.allowed || !publishCap.allowed) throw new Error("setup");
      const tries: [string, () => Promise<unknown>][] = [
        ["save", () => saveJobDraft(ctx, draftCap.capability as never, theirs, { ...before.draft, title: "Taken" } as never)],
        ["publish", () => publishJob(ctx, publishCap.capability as never, theirs)],
        ["close", () => closeJob(ctx, draftCap.capability as never, theirs, "filled")],
        ["reopen", () => reopenJob(ctx, draftCap.capability as never, theirs)],
        ["read", () => readJob(ctx, draftCap.capability as never, theirs, true)],
      ];
      const out: Record<string, string> = {};
      for (const [label, fn] of tries) out[label] = await fn().then(() => "ok", (e) => String(e.data ?? e.message));
      return out;
    });
    for (const [label, result] of Object.entries(results)) expect(result, label).toBe("forbidden");
    expect(await job(w, theirs)).toEqual(before);
  });
});

describe("reading jobs", () => {
  it("lists the company's jobs for Admins and Recruiters, with reveals, and nothing about candidates", async () => {
    const w = await buildJobsWorld();
    const id = await create(w);
    await create(w, "admin", { title: "Second role" }, w.ids.company);
    await create(w, "rival", { title: "Their role" }, w.ids.other);
    await ok(publish(w, id));
    await w.t.run((ctx) => ctx.db.insert("revealGrants", { recruiterId: w.ids.recruiter, companyId: w.ids.company, jobId: id, candidateId: w.ids.candidate, status: "active", createdAt: 1 }));
    const home = await as(w, "recruiter").query(api.employer.jobs.home, {});
    if (home.state !== "jobs") throw new Error(home.state);
    expect(home.jobs.map((j) => j.title).sort()).toEqual(["Second role", "Support Automation Engineer"]);
    const row = home.jobs.find((j) => j.id === id)!;
    expect(row).toMatchObject({ status: "published", reveals: 1, revealsMore: false, location: "TX", city: "Austin", place: "Austin, Texas" });
    expect(Object.keys(row).sort()).toEqual(["city", "closedAt", "dirty", "id", "location", "place", "reveals", "revealsMore", "status", "title", "updatedAt"]);
    expect(JSON.stringify(home)).not.toContain(w.ids.candidate);
    expect(home.canPublish).toBe(true);
    expect(home.jobsMore).toBe(false);
  });

  it("lists at most MAX_JOBS_LISTED jobs, the most recently updated first, and says when there are more", async () => {
    const w = await buildJobsWorld();
    await w.t.run(async (ctx) => {
      for (let i = 0; i < MAX_JOBS_LISTED + 2; i++) {
        await ctx.db.insert("jobs", { companyId: w.ids.company, status: "draft", ...jobRowFields(starterDraft(`Role ${i}`), 1_000 + i) });
      }
    });
    const home = await as(w, "recruiter").query(api.employer.jobs.home, {});
    if (home.state !== "jobs") throw new Error(home.state);
    expect(home.jobs).toHaveLength(MAX_JOBS_LISTED);
    expect(home.jobsMore).toBe(true);
    expect(home.jobs[0]!.title).toBe(`Role ${MAX_JOBS_LISTED + 1}`);
    expect(home.jobs.at(-1)!.title).toBe("Role 2");
  });

  it("counts active reveals only up to a cap, so the read stays bounded", async () => {
    const w = await buildJobsWorld();
    const id = await create(w);
    await ok(publish(w, id));
    await w.t.run(async (ctx) => {
      for (let i = 0; i < REVEAL_COUNT_CAP + 2; i++) {
        const c = await insertUser(ctx, `c${i}`, "candidate");
        await ctx.db.insert("revealGrants", { recruiterId: w.ids.recruiter, companyId: w.ids.company, jobId: id, candidateId: c, status: "active", createdAt: 1 });
      }
    });
    const home = await as(w, "recruiter").query(api.employer.jobs.home, {});
    if (home.state !== "jobs") throw new Error(home.state);
    expect(home.jobs[0]).toMatchObject({ reveals: REVEAL_COUNT_CAP, revealsMore: true });
    expect(await as(w, "recruiter").query(api.employer.jobs.get, { jobId: id })).toMatchObject({ reveals: REVEAL_COUNT_CAP, revealsMore: true });
  });

  it("gives hiring managers, other people and candidates no job list", async () => {
    const w = await buildJobsWorld();
    await create(w);
    expect((await as(w, "manager").query(api.employer.jobs.home, {})).state).toBe("member");
    expect((await as(w, "loner").query(api.employer.jobs.home, {})).state).toBe("none");
    for (const name of ["candidate", "operator"]) expect((await as(w, name).query(api.employer.jobs.home, {})).state, name).toBe("forbidden");
  });

  it("returns the job page with its findings and the AI ratings line, and refuses other companies", async () => {
    const w = await buildJobsWorld();
    const id = await create(w, "recruiter", { location: "CO", payMin: null, payMax: null });
    const page = await as(w, "recruiter").query(api.employer.jobs.get, { jobId: id });
    expect(page).toMatchObject({ status: "draft", dirty: false, published: null, ratingsOn: false, canPublish: true });
    expect(page.findings.map((f) => f.id)).toContain("pay");
    expect(page.assessedKeys).toEqual([]);
    expect(page.place).toBe("Austin, Colorado");
    expect(page.requirementFlags).toEqual([null, null, null, null]);
    expect(page.suggestions.length).toBeGreaterThan(0);
    expect(await outcome(as(w, "rival").query(api.employer.jobs.get, { jobId: id }))).toBe("forbidden");
    expect(await outcome(as(w, "manager").query(api.employer.jobs.get, { jobId: id }))).toBe("forbidden");
  });

  it("names jobs by title on the team's job pickers (J1)", async () => {
    const w = await buildJobsWorld();
    const id = await create(w);
    const home = await as(w, "admin").query(api.employer.company.home, {});
    if (home.state !== "admin") throw new Error(home.state);
    expect(home.jobs).toEqual([{ id, status: "draft", title: NEW_JOB.title }]);
  });
});

describe("AC1 follow-up: publishing while the company's closure is running", () => {
  /** A closure of the company in `status`, as AC1's scheduler and runner leave it. */
  const closureIn = (w: World, status: "scheduled" | "running" | "cancelled") =>
    w.t.run((ctx) =>
      ctx.db.insert("companyClosures", { companyId: w.ids.company, status, requestedAt: 1, requestedBy: w.ids.admin, effectiveAt: 2, ...(status === "running" ? { startedAt: 3 } : {}) }),
    );

  it("refuses to publish a draft with company_closing once the closure is running, and publishes nothing", async () => {
    const w = await buildJobsWorld();
    const id = await create(w);
    await closureIn(w, "running");
    const before = await audit(w);
    expect(await outcome(publish(w, id))).toBe("company_closing");
    expect(await job(w, id)).toMatchObject({ status: "draft" });
    expect(await versions(w, id)).toEqual([]);
    expect(await audit(w)).toEqual(before);
  });

  it("refuses to update a published job while the closure is running (no new version)", async () => {
    const w = await buildJobsWorld();
    const id = await create(w);
    await ok(publish(w, id));
    await ok(save(w, id, { ...(await draftOf(w, id)), city: "Dallas" }));
    await closureIn(w, "running");
    expect(await outcome(publish(w, id))).toBe("company_closing");
    expect((await versions(w, id)).map((v) => v.version)).toEqual([1]);
    expect(await job(w, id)).toMatchObject({ status: "published", dirty: true, publishedVersion: 1 });
  });

  it("still publishes while a closure is only scheduled (it can be cancelled), or after one was cancelled", async () => {
    for (const status of ["scheduled", "cancelled"] as const) {
      const w = await buildJobsWorld();
      const id = await create(w);
      await closureIn(w, status);
      expect(await outcome(publish(w, id)), status).toBe("ok");
    }
  });

  it("only the company's own running closure counts", async () => {
    const w = await buildJobsWorld();
    const id = await create(w);
    await w.t.run((ctx) => ctx.db.insert("companyClosures", { companyId: w.ids.other, status: "running", requestedAt: 1, requestedBy: w.ids.rival, effectiveAt: 2, startedAt: 3 }));
    expect(await outcome(publish(w, id))).toBe("ok");
  });

  it("goes by the company's latest closure: a running one is refused even after an older cancelled one", async () => {
    const w = await buildJobsWorld();
    const id = await create(w);
    await w.t.run((ctx) => ctx.db.insert("companyClosures", { companyId: w.ids.company, status: "cancelled", requestedAt: 1, requestedBy: w.ids.admin, effectiveAt: 2 }));
    await w.t.run((ctx) => ctx.db.insert("companyClosures", { companyId: w.ids.company, status: "running", requestedAt: 5, requestedBy: w.ids.admin, effectiveAt: 6, startedAt: 7 }));
    expect(await outcome(publish(w, id))).toBe("company_closing");
  });
});
