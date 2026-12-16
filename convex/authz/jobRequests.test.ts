import { CORE_REQUIREMENTS, type JobRequestFields } from "@truthboard/core";
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import schema from "../schema";
import { modules } from "../test.setup";
import { insertUser, who } from "./world.test-helper";

/**
 * Q1: job requests, enforced in convex/authz (spec 6b, 6d; build plan Q1; prototype requisitions.js and its tests).
 * Done when: a hiring manager can't approve; a non-named Admin can't when one is named; declining creates nothing;
 * nothing reaches a candidate; the prototype request tests are ported.
 */
async function buildWorld() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const admin = await insertUser(ctx, "admin", "recruiter");
    const admin2 = await insertUser(ctx, "admin2", "recruiter");
    const recruiter = await insertUser(ctx, "recruiter", "recruiter");
    const manager = await insertUser(ctx, "manager", "recruiter");
    const manager2 = await insertUser(ctx, "manager2", "recruiter");
    const rival = await insertUser(ctx, "rival", "recruiter");
    const rivalManager = await insertUser(ctx, "rivalManager", "recruiter");
    const loner = await insertUser(ctx, "loner", "recruiter");
    const candidate = await insertUser(ctx, "candidate", "candidate");
    const operator = await insertUser(ctx, "operator", "operator");
    const company = await ctx.db.insert("companies", { name: "Northfield Freight", nameKey: "northfield freight", website: "https://northfield.example", domainVerified: true, status: "approved", revealQuota: 5, submittedAt: 1 });
    const other = await ctx.db.insert("companies", { name: "Rival", nameKey: "rival", website: "https://rival.example", domainVerified: true, status: "approved", revealQuota: 5, submittedAt: 1 });
    const member = (companyId: Id<"companies">, userId: Id<"users">, role: "admin" | "recruiter" | "hiring_manager", email: string) =>
      ctx.db.insert("memberships", { companyId, userId, role, status: "active", email });
    await member(company, admin, "admin", "sam@northfield.example");
    await member(company, admin2, "admin", "alex@northfield.example");
    await member(company, recruiter, "recruiter", "riley@northfield.example");
    await member(company, manager, "hiring_manager", "morgan@northfield.example");
    await member(company, manager2, "hiring_manager", "jo@northfield.example");
    await member(other, rival, "admin", "pat@rival.example");
    await member(other, rivalManager, "hiring_manager", "lee@rival.example");
    return { admin, admin2, recruiter, manager, manager2, rival, rivalManager, loner, candidate, operator, company, other };
  });
  return { t, ids };
}
type World = Awaited<ReturnType<typeof buildWorld>>;

const as = (w: World, name: string) => w.t.withIdentity(who(name));
const outcome = (promise: Promise<unknown>) => promise.then(() => "ok", (e) => String(e.data ?? e.message));
async function ok<T>(promise: Promise<T>): Promise<T> {
  const result = await promise.then((value) => ({ value }), (e) => ({ refused: String(e.data ?? e.message) }));
  expect(result).not.toHaveProperty("refused");
  return (result as { value: T }).value;
}

// Prototype test.mjs `rqFill`.
const FILL: JobRequestFields = {
  title: "Freight Exceptions Analyst", reason: "Overnight exception volume doubled; we need tools that decide what a person checks.",
  headcount: 2, start: "2027-03-01", location: "TX", city: "Austin", payMin: 90000, payMax: 115000, payPeriod: "year", suggestions: [],
};

const row = (w: World, id: Id<"jobRequests">) => w.t.run(async (ctx) => (await ctx.db.get(id))!);
const jobs = (w: World) => w.t.run((ctx) => ctx.db.query("jobs").collect());
const audit = (w: World) => w.t.run(async (ctx) => (await ctx.db.query("auditLog").collect()).map((a) => ({ action: a.action, targetId: a.targetId, reason: a.reason, actorId: a.actorId })));
const history = (w: World, id: Id<"jobRequests">) => w.t.run((ctx) => ctx.db.query("jobRequestHistory").withIndex("by_request", (q) => q.eq("requestId", id)).collect());

async function start(w: World, name = "manager", title = "Freight Exceptions Analyst", companyId = w.ids.company): Promise<Id<"jobRequests">> {
  const res = await ok(as(w, name).mutation(api.employer.requests.create, { companyId, title }));
  expect(res.ok).toBe(true);
  return (res as { requestId: Id<"jobRequests"> }).requestId;
}
const save = (w: World, id: Id<"jobRequests">, fields: JobRequestFields, name = "manager") => as(w, name).mutation(api.employer.requests.save, { requestId: id, fields });
const submit = (w: World, id: Id<"jobRequests">, name = "manager") => as(w, name).mutation(api.employer.requests.submit, { requestId: id });
const approve = (w: World, id: Id<"jobRequests">, name = "admin") => as(w, name).mutation(api.employer.requests.approve, { requestId: id });
const decide = (w: World, id: Id<"jobRequests">, choice: "changes" | "decline", note: string, name = "admin") =>
  as(w, name).mutation(api.employer.requests.decide, { requestId: id, choice, note });
const withdraw = (w: World, id: Id<"jobRequests">, name = "manager") => as(w, name).mutation(api.employer.requests.withdraw, { requestId: id });
const startAgain = (w: World, id: Id<"jobRequests">, name = "manager") => as(w, name).mutation(api.employer.requests.startAgain, { requestId: id });
const get = (w: World, id: Id<"jobRequests">, name: string) => as(w, name).query(api.employer.requests.get, { requestId: id });

/** A request filled in and sent for approval. */
async function sent(w: World, fields: JobRequestFields = FILL, name = "manager") {
  const id = await start(w, name, fields.title);
  await ok(save(w, id, fields, name));
  expect(await ok(submit(w, id, name))).toEqual({ ok: true });
  return id;
}

describe("starting a request", () => {
  it("a hiring manager starts a draft from a title: Texas, one opening, by the year; recorded and audited", async () => {
    const w = await buildWorld();
    const id = await start(w);
    expect(await row(w, id)).toMatchObject({ companyId: w.ids.company, authorId: w.ids.manager, status: "draft", title: "Freight Exceptions Analyst", reason: "", headcount: 1, start: "", location: "TX", payMin: null, payMax: null, payPeriod: "year", suggestions: [] });
    expect((await row(w, id)).sentAt).toBeUndefined();
    expect((await history(w, id)).map((h) => [h.action, h.actorId, h.actorRole])).toEqual([["started", w.ids.manager, "hiring_manager"]]);
    expect(await audit(w)).toEqual([{ action: "jobRequest.create", targetId: id, reason: undefined, actorId: w.ids.manager }]);
  });

  it("refuses a title about the person, or no title, with the reason and stores nothing", async () => {
    const w = await buildWorld();
    const res = await ok(as(w, "manager").mutation(api.employer.requests.create, { companyId: w.ids.company, title: "Rock star analyst" }));
    expect(res).toEqual({ ok: false, message: "“Rock star” is about personality, not the work. Name the role instead." });
    expect(await ok(as(w, "manager").mutation(api.employer.requests.create, { companyId: w.ids.company, title: "  " }))).toEqual({ ok: false, message: "Enter a role title." });
    expect(await w.t.run((ctx) => ctx.db.query("jobRequests").collect())).toEqual([]);
  });

  // Prototype: 'requests never reach candidate activity ... only the right people act on them' (rqNew refuses a recruiter).
  it("only a hiring manager of the company writes requests", async () => {
    const w = await buildWorld();
    for (const name of ["admin", "recruiter", "rival", "rivalManager", "loner", "candidate", "operator"]) {
      expect(await outcome(as(w, name).mutation(api.employer.requests.create, { companyId: w.ids.company, title: "Analyst" })), name).toBe("forbidden");
    }
    expect(await outcome(w.t.mutation(api.employer.requests.create, { companyId: w.ids.company, title: "Analyst" }))).toBe("forbidden");
  });
});

describe("the request lifecycle (prototype: draft, submitted, changes requested, approved and declined, with who did what and when)", () => {
  it("moves through every state with its history", async () => {
    const w = await buildWorld();
    const id = await start(w);
    expect(await ok(submit(w, id))).toEqual({ ok: false, message: "Say why the role is needed." });
    expect((await row(w, id)).status).toBe("draft");
    expect((await ok(save(w, id, FILL))).findings).toEqual([]);
    expect(await ok(submit(w, id))).toEqual({ ok: true });
    expect((await row(w, id)).status).toBe("submitted");
    // A hiring manager can't approve, and the author can't edit a request waiting for a decision.
    expect(await outcome(approve(w, id, "manager"))).toBe("forbidden");
    expect(await outcome(save(w, id, { ...FILL, title: "Changed" }))).toBe("request_state");
    expect(await ok(decide(w, id, "changes", "  "))).toEqual({ ok: false, message: "Say what should change." });
    expect(await ok(decide(w, id, "changes", "Confirm the pay range with finance."))).toEqual({ ok: true });
    expect((await row(w, id)).status).toBe("changes");
    await ok(save(w, id, { ...FILL, payMax: 120000 }));
    expect(await ok(submit(w, id))).toEqual({ ok: true });
    expect((await row(w, id)).status).toBe("submitted");
    const res = await ok(approve(w, id));
    expect(res.ok).toBe(true);
    expect((await row(w, id)).status).toBe("approved");
    expect(await outcome(decide(w, id, "decline", "Too late"))).toBe("request_state");
    const h = await history(w, id);
    expect(h.map((x) => x.action)).toEqual(["started", "submitted", "changes", "resubmitted", "approved"]);
    expect(h.map((x) => x.actorId)).toEqual([w.ids.manager, w.ids.manager, w.ids.admin, w.ids.manager, w.ids.admin]);
    expect(h[2]!.note).toBe("Confirm the pay range with finance.");
    expect(h.every((x) => Number.isFinite(x.at))).toBe(true);
    // The detail names each person by their work email and role.
    const detail = await get(w, id, "admin");
    expect(detail.history.map((x) => [x.actor, x.role, x.action])).toEqual([
      ["morgan@northfield.example", "Hiring manager", "started"], ["morgan@northfield.example", "Hiring manager", "submitted"],
      ["sam@northfield.example", "Admin", "changes"], ["morgan@northfield.example", "Hiring manager", "resubmitted"], ["sam@northfield.example", "Admin", "approved"],
    ]);
    expect(detail.history[2]!.note).toBe("Confirm the pay range with finance.");
    expect((await audit(w)).map((a) => a.action)).toEqual([
      "jobRequest.create", "jobRequest.submit", "jobRequest.changes", "jobRequest.submit", "job.create", "jobRequest.approve",
    ]);
  });

  it("saving a draft is neither history nor audit, and returns what still blocks sending", async () => {
    const w = await buildWorld();
    const id = await start(w);
    const before = (await audit(w)).length;
    const res = await ok(save(w, id, { ...FILL, reason: "", payMin: null }));
    expect(res.findings.map((f) => f.id)).toEqual(["why", "pay"]);
    expect((await audit(w)).length).toBe(before);
    expect((await history(w, id)).length).toBe(1);
  });

  it("refuses what can't be stored", async () => {
    const w = await buildWorld();
    const id = await start(w);
    expect(await outcome(save(w, id, { ...FILL, location: "ZZ" }))).toBe("location_invalid");
    expect(await outcome(save(w, id, { ...FILL, reason: "x".repeat(601) }))).toBe("reason_too_long");
    expect(await outcome(save(w, id, { ...FILL, suggestions: Array.from({ length: 5 }, () => ({ name: "a", evidence: "b" })) }))).toBe("too_many_suggestions");
  });
});

describe("deciding (spec 6b: an Admin, or only the named approver; never a hiring manager)", () => {
  it("a hiring manager, a Recruiter, another company and a candidate can't decide", async () => {
    const w = await buildWorld();
    const id = await sent(w);
    for (const name of ["manager", "manager2", "recruiter", "rival", "rivalManager", "loner", "candidate", "operator"]) {
      expect(await outcome(approve(w, id, name)), name).toBe("forbidden");
      expect(await outcome(decide(w, id, "decline", "No budget.", name)), name).toBe("forbidden");
    }
    expect((await row(w, id)).status).toBe("submitted");
    expect(await jobs(w)).toEqual([]);
  });

  it("a non-named Admin can't decide while a named approver is an active Admin; the named one can", async () => {
    const w = await buildWorld();
    await w.t.run((ctx) => ctx.db.insert("companySettings", { companyId: w.ids.company, jobRequestApproverId: w.ids.admin2 }));
    const id = await sent(w);
    expect(await outcome(approve(w, id, "admin"))).toBe("forbidden");
    expect(await outcome(decide(w, id, "changes", "Add the overnight volume.", "admin"))).toBe("forbidden");
    expect((await get(w, id, "admin")).can.decide).toBe(false);
    expect((await get(w, id, "admin2")).can.decide).toBe(true);
    expect((await ok(approve(w, id, "admin2"))).ok).toBe(true);
  });

  it("if the named approver leaves or changes role, any active Admin decides", async () => {
    const w = await buildWorld();
    await w.t.run((ctx) => ctx.db.insert("companySettings", { companyId: w.ids.company, jobRequestApproverId: w.ids.admin2 }));
    const id = await sent(w);
    await w.t.run(async (ctx) => {
      const m = (await ctx.db.query("memberships").withIndex("by_user", (q) => q.eq("userId", w.ids.admin2)).collect())[0]!;
      await ctx.db.patch(m._id, { role: "recruiter" });
    });
    expect((await ok(approve(w, id, "admin"))).ok).toBe(true);
  });

  it("an Admin never decides a request they wrote (a hiring manager who later became an Admin)", async () => {
    const w = await buildWorld();
    const id = await sent(w);
    await w.t.run(async (ctx) => {
      const m = (await ctx.db.query("memberships").withIndex("by_user", (q) => q.eq("userId", w.ids.manager)).collect())[0]!;
      await ctx.db.patch(m._id, { role: "admin" });
    });
    expect(await outcome(approve(w, id, "manager"))).toBe("forbidden");
    expect(await outcome(decide(w, id, "decline", "No.", "manager"))).toBe("forbidden");
    expect((await get(w, id, "manager")).can.decide).toBe(false);
  });

  it("only a request waiting for approval is decided; a draft can't be reached by an Admin at all", async () => {
    const w = await buildWorld();
    const draft = await start(w);
    expect(await outcome(approve(w, draft))).toBe("forbidden");
    expect(await outcome(decide(w, draft, "decline", "No."))).toBe("forbidden");
    const id = await sent(w);
    await ok(decide(w, id, "changes", "Add the overnight volume."));
    expect(await outcome(approve(w, id))).toBe("request_state");
    expect(await outcome(decide(w, id, "decline", "No."))).toBe("request_state");
  });

  // Prototype: 'declining needs a note and creates nothing'.
  it("declining needs a note and creates nothing", async () => {
    const w = await buildWorld();
    const id = await sent(w);
    const before = await audit(w);
    expect(await ok(decide(w, id, "decline", "  "))).toEqual({ ok: false, message: "Add a reason for declining." });
    expect((await row(w, id)).status).toBe("submitted");
    expect(await ok(decide(w, id, "decline", "The budget for this role moved to next year."))).toEqual({ ok: true });
    const r = await row(w, id);
    expect(r.status).toBe("declined");
    expect(r.jobId).toBeUndefined();
    expect(await jobs(w)).toEqual([]);
    expect((await audit(w)).slice(before.length).map((a) => a.action)).toEqual(["jobRequest.decline"]);
    // The author can't edit, send or withdraw it any more.
    expect(await outcome(save(w, id, FILL))).toBe("request_state");
    expect(await outcome(submit(w, id))).toBe("request_state");
    expect(await outcome(withdraw(w, id))).toBe("request_state");
    const detail = await get(w, id, "manager");
    expect(detail.can).toEqual({ edit: false, withdraw: false, restart: true, decide: false });
  });

  // Prototype: 'wording about the person blocks a request, in its requirements, its title and its reason'.
  it("wording about the person blocks sending, and a decision note about the person is refused", async () => {
    const w = await buildWorld();
    const id = await start(w);
    await ok(save(w, id, { ...FILL, suggestions: [{ name: "Culture fit", evidence: "Someone who fits in with the team." }] }));
    expect((await ok(submit(w, id))).ok).toBe(false);
    expect((await row(w, id)).status).toBe("draft");
    await ok(save(w, id, { ...FILL, reason: "We need a young, energetic person for the night shift." }));
    expect(await ok(submit(w, id))).toEqual({ ok: false, message: "“young” is about age, not the work. Describe the work the role needs." });
    await ok(save(w, id, FILL));
    expect(await ok(submit(w, id))).toEqual({ ok: true });
    expect(await ok(decide(w, id, "changes", "We want someone younger."))).toEqual({ ok: false, message: "“younger” is about age, not the work." });
    expect((await row(w, id)).status).toBe("submitted");
  });
});

// Prototype: 'approving creates one unpublished draft job pre-filled from the request, and the request links to it'.
describe("approving", () => {
  const WITH_OWN = { ...FILL, suggestions: [{ name: "Exception flagging", evidence: "Rules or tools that decide what gets flagged for a person." }] };

  it("creates exactly one unpublished draft job pre-filled from the request, and links it", async () => {
    const w = await buildWorld();
    await w.t.run((ctx) => ctx.db.insert("companySettings", { companyId: w.ids.company, defaultMinSamples: 3 }));
    const id = await sent(w, WITH_OWN);
    const res = await ok(approve(w, id));
    expect(res.ok).toBe(true);
    const jobId = (res as { jobId: Id<"jobs"> }).jobId;
    const all = await jobs(w);
    expect(all.map((j) => j._id)).toEqual([jobId]);
    const job = all[0]!;
    expect(job).toMatchObject({ companyId: w.ids.company, status: "draft", dirty: false });
    expect(job.publishedVersion).toBeUndefined();
    expect(job.draft).toMatchObject({ title: "Freight Exceptions Analyst", location: "TX", city: "Austin", payMin: 90000, payMax: 115000, payPeriod: "year", openings: 2, minSamples: 3, employmentType: "Full-time", workMode: "Hybrid" });
    expect(job.draft.description).toMatch(/Overnight exception volume doubled/);
    expect(job.draft.description).toMatch(/\$90,000 to \$115,000 a year/);
    expect(job.draft.requirements.map((r) => r.name)).toEqual([...CORE_REQUIREMENTS.map((c) => c.name), "Exception flagging"]);
    expect(job.draft.requirements.reduce((a, r) => a + r.weight, 0)).toBe(100);
    expect(await w.t.run((ctx) => ctx.db.query("jobVersions").collect())).toEqual([]);
    expect((await row(w, id)).jobId).toBe(jobId);
    expect((await audit(w)).find((a) => a.action === "job.create")).toEqual({ action: "job.create", targetId: jobId, reason: `from job request ${id}`, actorId: w.ids.admin });
    // The request shows the job's title and status only.
    expect((await get(w, id, "admin")).job).toEqual({ id: jobId, title: "Freight Exceptions Analyst", status: "Draft" });
    expect((await get(w, id, "manager")).job).toEqual({ id: jobId, title: "Freight Exceptions Analyst", status: "Draft" });
  });

  it("a second approval creates nothing", async () => {
    const w = await buildWorld();
    const id = await sent(w);
    await ok(approve(w, id));
    expect(await outcome(approve(w, id))).toBe("request_state");
    expect(await outcome(approve(w, id, "admin2"))).toBe("request_state");
    expect((await jobs(w)).length).toBe(1);
    expect((await get(w, id, "admin2")).can.decide).toBe(false);
  });

  it("gives the author no access to the job: an Admin assigns it through job access", async () => {
    const w = await buildWorld();
    const id = await sent(w);
    await ok(approve(w, id));
    expect(await w.t.run((ctx) => ctx.db.query("jobAccess").collect())).toEqual([]);
  });

  it("re-runs the checks on what is stored: a request that no longer passes creates nothing", async () => {
    const w = await buildWorld();
    const id = await sent(w);
    await w.t.run((ctx) => ctx.db.patch(id, { payMin: null }));
    expect(await ok(approve(w, id))).toEqual({ ok: false, message: "Enter a pay range: both amounts, with the maximum at least the minimum." });
    expect((await row(w, id)).status).toBe("submitted");
    expect(await jobs(w)).toEqual([]);
  });

  it("refuses a jobs capability of another company or another person", async () => {
    const w = await buildWorld();
    const id = await sent(w);
    const { approveRequest } = await import("./jobRequests");
    const { authorize } = await import("./index");
    const res = await w.t.run(async (ctx) => {
      const decideCap = (await authorize({ ...ctx, auth: { getUserIdentity: async () => who("admin") } } as never, { op: "employer.jobRequest", companyId: w.ids.company, access: "decide" }));
      const rivalJobs = (await authorize({ ...ctx, auth: { getUserIdentity: async () => who("rival") } } as never, { op: "employer.jobs", companyId: w.ids.other, access: "draft" }));
      const admin2Jobs = (await authorize({ ...ctx, auth: { getUserIdentity: async () => who("admin2") } } as never, { op: "employer.jobs", companyId: w.ids.company, access: "draft" }));
      if (!decideCap.allowed || !rivalJobs.allowed || !admin2Jobs.allowed) return "setup";
      const a = await approveRequest(ctx, decideCap.capability, rivalJobs.capability, id).then(() => "ok", (e) => String(e.data));
      const b = await approveRequest(ctx, decideCap.capability, admin2Jobs.capability, id).then(() => "ok", (e) => String(e.data));
      return [a, b];
    });
    expect(res).toEqual(["forbidden", "forbidden"]);
    expect(await jobs(w)).toEqual([]);
  });

  it("refuses the deciding Admin's own jobs capability for another company", async () => {
    const w = await buildWorld();
    const id = await sent(w);
    // The same person is also an Admin at the rival company: their jobs capability there must not draft this job.
    await w.t.run((ctx) => ctx.db.insert("memberships", { companyId: w.ids.other, userId: w.ids.admin, role: "admin", status: "active", email: "sam@rival.example" }));
    const { approveRequest } = await import("./jobRequests");
    const { authorize } = await import("./index");
    const res = await w.t.run(async (ctx) => {
      const asAdmin = { ...ctx, auth: { getUserIdentity: async () => who("admin") } } as never;
      const decideCap = await authorize(asAdmin, { op: "employer.jobRequest", companyId: w.ids.company, access: "decide" });
      const elsewhere = await authorize(asAdmin, { op: "employer.jobs", companyId: w.ids.other, access: "draft" });
      if (!decideCap.allowed || !elsewhere.allowed) return "setup";
      return approveRequest(ctx, decideCap.capability, elsewhere.capability, id).then(() => "ok", (e) => String(e.data));
    });
    expect(res).toBe("forbidden");
    expect(await jobs(w)).toEqual([]);
    expect((await row(w, id)).status).toBe("submitted");
  });
});

describe("withdraw and start again (prototype: nothing is reopened)", () => {
  it("the author withdraws an open request; only once", async () => {
    const w = await buildWorld();
    const draft = await start(w);
    expect(await outcome(withdraw(w, draft, "manager2"))).toBe("forbidden");
    expect(await outcome(withdraw(w, draft, "admin"))).toBe("forbidden");
    await ok(withdraw(w, draft));
    expect((await row(w, draft)).status).toBe("withdrawn");
    expect(await outcome(withdraw(w, draft))).toBe("request_state");
    for (const prepare of [async (id: Id<"jobRequests">) => id, async (id: Id<"jobRequests">) => { await ok(decide(w, id, "changes", "Add the volume.")); return id; }]) {
      const id = await prepare(await sent(w));
      await ok(withdraw(w, id));
      expect((await row(w, id)).status).toBe("withdrawn");
    }
    const approved = await sent(w);
    await ok(approve(w, approved));
    expect(await outcome(withdraw(w, approved))).toBe("request_state");
  });

  it("starts a new linked draft from a declined or withdrawn request; the original keeps its decision", async () => {
    const w = await buildWorld();
    const id = await sent(w);
    await ok(decide(w, id, "decline", "Not this quarter."));
    expect(await outcome(startAgain(w, id, "manager2"))).toBe("forbidden");
    const { requestId: copy } = await ok(startAgain(w, id));
    expect(copy).not.toBe(id);
    const c = await row(w, copy);
    expect(c).toMatchObject({ status: "draft", fromRequestId: id, title: FILL.title, reason: FILL.reason, payMin: 90000, authorId: w.ids.manager });
    expect(c.jobId).toBeUndefined();
    expect(c.sentAt).toBeUndefined();
    expect((await row(w, id)).status).toBe("declined");
    expect((await history(w, copy)).map((h) => h.action)).toEqual(["restarted_from"]);
    expect((await history(w, id)).map((h) => h.action)).toEqual(["started", "submitted", "declined", "restarted_as"]);
    expect((await get(w, copy, "manager")).from).toEqual({ id, title: FILL.title });
    // Not from an open or approved request.
    const open = await sent(w);
    expect(await outcome(startAgain(w, open))).toBe("request_state");
    await ok(approve(w, open));
    expect(await outcome(startAgain(w, open))).toBe("request_state");
  });
});

describe("who sees requests", () => {
  it("a hiring manager sees only their own; an Admin sees only requests that were sent", async () => {
    const w = await buildWorld();
    const mine = await sent(w);
    const draft = await start(w, "manager", "Dock Planner");
    const theirs = await start(w, "manager2", "Yard Lead");
    expect(await outcome(get(w, theirs, "manager"))).toBe("forbidden");
    expect(await outcome(get(w, draft, "admin"))).toBe("forbidden");
    expect((await get(w, mine, "admin")).title).toBe(FILL.title);
    const hm = await as(w, "manager").query(api.employer.requests.home, {});
    expect(hm.state).toBe("author");
    expect((hm as { requests: { id: string }[] }).requests.map((r) => r.id).sort()).toEqual([mine, draft].sort());
    const admin = await as(w, "admin").query(api.employer.requests.home, {});
    expect(admin).toMatchObject({ state: "decider", canDecide: true });
    expect((admin as { requests: { id: string; author: string }[] }).requests.map((r) => [r.id, r.author])).toEqual([[mine, "morgan@northfield.example"]]);
  });

  it("a request that was sent stays in the Admin's list after it is withdrawn", async () => {
    const w = await buildWorld();
    const id = await sent(w);
    await ok(withdraw(w, id));
    const admin = await as(w, "admin").query(api.employer.requests.home, {});
    expect((admin as { requests: { id: string; status: string }[] }).requests.map((r) => [r.id, r.status])).toEqual([[id, "withdrawn"]]);
  });

  it("a Recruiter, another company, a candidate and an operator see no request", async () => {
    const w = await buildWorld();
    const id = await sent(w);
    for (const name of ["recruiter", "rival", "rivalManager", "loner", "candidate", "operator"]) expect(await outcome(get(w, id, name)), name).toBe("forbidden");
    expect(await as(w, "recruiter").query(api.employer.requests.home, {})).toEqual({ state: "member", role: "recruiter" });
    expect((await as(w, "rival").query(api.employer.requests.home, {})).state).toBe("decider");
    expect((await as(w, "rival").query(api.employer.requests.home, {}) as { requests: unknown[] }).requests).toEqual([]);
    expect(await as(w, "candidate").query(api.employer.requests.home, {})).toEqual({ state: "forbidden" });
    expect(await as(w, "loner").query(api.employer.requests.home, {})).toEqual({ state: "none" });
    expect(await outcome(get(w, "not-an-id" as Id<"jobRequests">, "admin"))).toBe("forbidden");
  });

  it("a named approver's colleague still reads the queue, but can't decide", async () => {
    const w = await buildWorld();
    await w.t.run((ctx) => ctx.db.insert("companySettings", { companyId: w.ids.company, jobRequestApproverId: w.ids.admin2 }));
    await sent(w);
    expect(await as(w, "admin").query(api.employer.requests.home, {})).toMatchObject({ state: "decider", canDecide: false });
    expect(await as(w, "admin2").query(api.employer.requests.home, {})).toMatchObject({ state: "decider", canDecide: true });
  });

  it("a teammate who left is shown as a former teammate, though J1 keeps their removed membership row", async () => {
    const w = await buildWorld();
    const id = await sent(w);
    expect((await get(w, id, "admin")).author).toBe("morgan@northfield.example");
    await w.t.run(async (ctx) => {
      const m = (await ctx.db.query("memberships").withIndex("by_user", (q) => q.eq("userId", w.ids.manager)).collect())[0]!;
      await ctx.db.patch(m._id, { status: "removed" });
    });
    const detail = await get(w, id, "admin");
    expect(detail.author).toBe("A former teammate");
    expect(detail.history.map((h) => h.actor)).toEqual(["A former teammate", "A former teammate"]);
    expect(JSON.stringify(detail)).not.toContain("morgan@");
    const home = await as(w, "admin").query(api.employer.requests.home, {});
    expect(home).toMatchObject({ state: "decider", requests: [{ author: "A former teammate" }] });
  });

  it("reports a request no one can decide: the named approver wrote it (a hiring manager made Admin)", async () => {
    const w = await buildWorld();
    const id = await sent(w);
    // The author becomes an Admin and is named the approver: they can't decide their own request, and no other Admin may while they're named.
    await w.t.run(async (ctx) => {
      const m = (await ctx.db.query("memberships").withIndex("by_user", (q) => q.eq("userId", w.ids.manager)).collect())[0]!;
      await ctx.db.patch(m._id, { role: "admin" });
      await ctx.db.insert("companySettings", { companyId: w.ids.company, jobRequestApproverId: w.ids.manager });
    });
    for (const name of ["admin", "manager"]) {
      const detail = await get(w, id, name);
      expect(detail.can.decide).toBe(false);
      expect(detail.blocker).toBe("approver_wrote_it");
    }
    expect(await outcome(decide(w, id, "decline", "Not this quarter.", "admin"))).toBe("forbidden");
    expect(await outcome(decide(w, id, "decline", "Not this quarter.", "manager"))).toBe("forbidden");
    // Only a request waiting for a decision is reported.
    await w.t.run((ctx) => ctx.db.patch(id, { status: "withdrawn" }));
    expect((await get(w, id, "admin")).blocker).toBe(null);
    await w.t.run((ctx) => ctx.db.patch(id, { status: "submitted" }));
    // The recovery path: an Admin names another approver in Settings; then that Admin decides.
    await w.t.run(async (ctx) => {
      const row = (await ctx.db.query("companySettings").withIndex("by_company", (q) => q.eq("companyId", w.ids.company)).collect())[0]!;
      await ctx.db.patch(row._id, { jobRequestApproverId: w.ids.admin2 });
    });
    expect(await get(w, id, "admin")).toMatchObject({ can: { decide: false }, blocker: null });
    expect(await get(w, id, "admin2")).toMatchObject({ can: { decide: true }, blocker: null });
    expect((await get(w, id, "manager")).blocker).toBe(null);
    await ok(decide(w, id, "decline", "Not this quarter.", "admin2"));
    expect((await row(w, id)).status).toBe("declined");
  });

  it("no blocker for an ordinary named approver, a decided request, or an approver who is no longer an Admin", async () => {
    const w = await buildWorld();
    const id = await sent(w);
    await w.t.run((ctx) => ctx.db.insert("companySettings", { companyId: w.ids.company, jobRequestApproverId: w.ids.admin2 }));
    expect(await get(w, id, "admin")).toMatchObject({ can: { decide: false }, blocker: null });
    expect(await get(w, id, "admin2")).toMatchObject({ can: { decide: true }, blocker: null });
    // The author is named but still a hiring manager: authorize ignores a named approver who isn't an active Admin.
    const other = await sent(w);
    await w.t.run(async (ctx) => {
      const row = (await ctx.db.query("companySettings").withIndex("by_company", (q) => q.eq("companyId", w.ids.company)).collect())[0]!;
      await ctx.db.patch(row._id, { jobRequestApproverId: w.ids.manager });
    });
    expect(await get(w, other, "admin")).toMatchObject({ can: { decide: true }, blocker: null });
    await ok(decide(w, other, "decline", "Not this quarter.", "admin"));
    expect((await get(w, other, "admin")).blocker).toBe(null);
  });
});

// Prototype: 'requests never reach candidate activity or any candidate page'.
describe("nothing reaches a candidate", () => {
  it("the approved request's job is an unpublished draft, and no request data is stored anywhere a candidate reads", async () => {
    const w = await buildWorld();
    const id = await sent(w, { ...FILL, reason: "Secret internal reason for headcount." });
    await ok(decide(w, id, "changes", "Secret note about the budget."));
    await ok(submit(w, id));
    await ok(approve(w, id));
    const job = (await jobs(w))[0]!;
    expect(job.status).toBe("draft");
    expect(await w.t.run((ctx) => ctx.db.query("jobVersions").collect())).toEqual([]);
    // The access log is the candidate-facing record (spec 6.6): nothing here writes it.
    expect(await w.t.run((ctx) => ctx.db.query("accessLog").collect())).toEqual([]);
    // Audit entries never carry a decision note or the reason.
    expect(JSON.stringify(await audit(w))).not.toMatch(/Secret/);
  });
});
