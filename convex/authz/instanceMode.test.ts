import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api, internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import schema from "../schema";
import { modules } from "../test.setup";
import { defaultModeFor, INSTANCE_DEFAULT_MODE_MIGRATION } from "./instance";
import { jobRowFields, starterDraft } from "./employerJobs";
import { MIGRATIONS, resetDryRun, runStep } from "./migrations";
import { insertUser, tokenOf } from "./world.test-helper";

/**
 * IN1: instance and company mode (build plan IN1; prototype instance.js, company.js, fulfil.js and their tests in
 * prototype/test.mjs). The mode is read by company approval on the server, never by the UI:
 *  - single: a company is approved once its domain is verified, with no operator review; once one company verified
 *    its domain, no other company can be set up or verified; there is no review queue and no suspension;
 *  - multiple: S5's operator review;
 *  - multiple → single is refused while two or more companies exist (nothing is removed); single → multiple always works;
 *  - every change is audited, through the authz contract.
 */
const ISSUER = tokenOf("x").split("|")[0]!;
const PROFILE = { name: "Northwind Analytics", domain: "northwind.example", website: "https://northwind.example", industry: "Technology", size: "11–50", city: "Austin", state: "TX" };
const ACME = { ...PROFILE, name: "Acme Freight", domain: "acme.example", website: "https://acme.example" };
const EMAILS: Record<string, string> = { sam: "sam@northwind.example", lee: "lee@northwind.example", ana: "ana@acme.example", cal: "cal@acme.example", candidate: "cand@northwind.example", operator: "op@northwind.example" };

async function buildInstanceWorld() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const out: Record<string, Id<"users">> = {};
    for (const name of ["sam", "lee", "ana", "cal"]) out[name] = await insertUser(ctx, name, "recruiter");
    out.candidate = await insertUser(ctx, "candidate", "candidate");
    out.operator = await insertUser(ctx, "operator", "operator");
    return out;
  });
  return { t, ids };
}
type World = Awaited<ReturnType<typeof buildInstanceWorld>>;

const as = (w: World, name: string) => w.t.withIdentity({ subject: name, issuer: ISSUER, ...(EMAILS[name] ? { email: EMAILS[name], emailVerified: true } : {}) });
const outcome = (promise: Promise<unknown>) => promise.then(() => "ok", (e) => String(e.data ?? e.message));
const company = (w: World, id: Id<"companies">) => w.t.run(async (ctx) => (await ctx.db.get(id))!);
const audit = (w: World) => w.t.run((ctx) => ctx.db.query("auditLog").withIndex("by_seq").collect());
const settingsRows = (w: World) => w.t.run((ctx) => ctx.db.query("instanceSettings").collect());

async function create(w: World, name = "sam", profile = PROFILE) {
  const { companyId } = await as(w, name).mutation(api.employer.company.create, profile);
  return companyId;
}
async function verify(w: World, companyId: Id<"companies">, name = "sam") {
  const target = await as(w, name).mutation(internal.authz.companies.beginDomainCheck, { companyId, now: 0 });
  await as(w, name).mutation(internal.authz.companies.recordDomainCheck, { companyId, domain: target.domain, token: target.token, method: "dns_txt" });
}
const setMode = (w: World, mode: "single" | "multiple", name = "operator") => as(w, name).mutation(api.instance.settings.setMode, { mode });
const readSettings = (w: World, name = "operator") => as(w, name).mutation(api.instance.settings.read, {});
/** A company row put straight in, for the mode-switch checks. */
const putCompany = (w: World, name: string, status: "unreviewed" | "approved" | "rejected" | "needs-info" | "suspended", domainVerified = true) =>
  w.t.run((ctx) => ctx.db.insert("companies", { name, nameKey: name.toLowerCase(), website: "", domainVerified, status, revealQuota: 5 }));

describe("instance settings: who may read and change them", () => {
  it("only an operator; everyone else is refused with nothing changed or logged", async () => {
    const w = await buildInstanceWorld();
    for (const name of ["sam", "candidate", "stranger"]) {
      expect(await outcome(readSettings(w, name)), name).toBe("forbidden");
      expect(await outcome(setMode(w, "single", name)), name).toBe("forbidden");
      expect(await outcome(as(w, name).mutation(api.instance.settings.setName, { name: "Hijacked" })), name).toBe("forbidden");
      expect(await outcome(as(w, name).mutation(api.instance.settings.postIncident, { title: "Down", part: "web_app", state: "investigating" })), name).toBe("forbidden");
    }
    expect(await outcome(w.t.mutation(api.instance.settings.setMode, { mode: "single" }))).toBe("forbidden");
    expect(await settingsRows(w)).toEqual([]);
    expect(await audit(w)).toEqual([]);
  });

  it("counts every company that isn't rejected, across statuses, beyond the two the switch reads", async () => {
    const w = await buildInstanceWorld();
    for (const [name, status] of [["A", "approved"], ["B", "unreviewed"], ["C", "needs-info"], ["D", "suspended"], ["E", "rejected"]] as const) await putCompany(w, name, status);
    expect(await readSettings(w)).toMatchObject({ blocked: "too_many_companies", companyCount: 4 });
  });

  it("reads the mode, the company count and why single is unavailable, as an operator payload, and audits the read", async () => {
    const w = await buildInstanceWorld();
    expect(await readSettings(w)).toEqual({ mode: "multiple", blocked: null, companyCount: 0, companyId: null, updatedAt: null, maintenance: "off" });
    await putCompany(w, "One", "approved");
    await putCompany(w, "Two", "unreviewed");
    expect(await readSettings(w)).toMatchObject({ mode: "multiple", blocked: "too_many_companies", companyCount: 2 });
    expect((await audit(w)).map((a) => [a.actorId, a.action, a.targetKind])).toEqual([
      [w.ids.operator, "instance.read", "instance"],
      [w.ids.operator, "instance.read", "instance"],
    ]);
  });
});

describe("switching the mode", () => {
  it("refuses multiple to single with more than one company: nothing changes, nothing is removed, nothing is logged", async () => {
    const w = await buildInstanceWorld();
    const one = await putCompany(w, "One", "approved");
    const two = await putCompany(w, "Two", "needs-info");
    expect(await outcome(setMode(w, "single"))).toBe("too_many_companies");
    expect(await settingsRows(w)).toEqual([]);
    expect((await company(w, one)).status).toBe("approved");
    expect((await company(w, two)).status).toBe("needs-info");
    expect(await audit(w)).toEqual([]);
  });

  it("refuses single while the only company is suspended", async () => {
    const w = await buildInstanceWorld();
    await putCompany(w, "Only", "suspended");
    expect(await outcome(setMode(w, "single"))).toBe("company_suspended");
    expect(await settingsRows(w)).toEqual([]);
    expect(await audit(w)).toEqual([]);
  });

  it("never counts a rejected company: single is allowed beside rejected ones, which stay rejected", async () => {
    const w = await buildInstanceWorld();
    const gone = await putCompany(w, "Gone", "rejected");
    const alsoGone = await putCompany(w, "Also gone", "rejected", false);
    const only = await putCompany(w, "Only", "approved");
    expect(await readSettings(w)).toMatchObject({ blocked: null, companyCount: 1 });
    await setMode(w, "single");
    expect((await settingsRows(w))[0]).toMatchObject({ mode: "single", companyId: only });
    expect((await company(w, gone)).status).toBe("rejected");
    expect((await company(w, alsoGone)).status).toBe("rejected");
  });

  it("allows single with no company, and back to multiple always; each change is audited with the change", async () => {
    const w = await buildInstanceWorld();
    await setMode(w, "single");
    expect(await settingsRows(w)).toEqual([expect.objectContaining({ mode: "single" })]);
    await setMode(w, "multiple");
    expect(await settingsRows(w)).toEqual([expect.objectContaining({ mode: "multiple" })]);
    await setMode(w, "multiple"); // unchanged: nothing written, nothing logged
    expect((await audit(w)).map((a) => [a.actorId, a.action, a.targetKind, a.reason])).toEqual([
      [w.ids.operator, "instance.mode.single", "instance", "from multiple"],
      [w.ids.operator, "instance.mode.multiple", "instance", "from single"],
    ]);
  });

  it("switching to single approves the one verified company by the same rule as setup, and records it as the instance company", async () => {
    const w = await buildInstanceWorld();
    const only = await putCompany(w, "Only", "needs-info");
    await setMode(w, "single");
    expect(await company(w, only)).toMatchObject({ status: "approved" });
    expect((await settingsRows(w))[0]).toMatchObject({ mode: "single", companyId: only });
    const actions = (await audit(w)).map((a) => [a.actorId, a.action, a.targetId]);
    expect(actions).toEqual([
      [w.ids.operator, "instance.mode.single", "settings"],
      ["system", "company.approve.auto", only],
    ]);
    const notes = await w.t.run((ctx) => ctx.db.query("companyReviewNotes").collect());
    expect(notes.map((n) => [n.from, n.action])).toEqual([["system", "Company approved automatically"]]);
  });

  it("switching to single leaves an unverified company waiting: it is approved when it verifies", async () => {
    const w = await buildInstanceWorld();
    const id = await create(w);
    await setMode(w, "single");
    expect((await company(w, id)).status).toBe("unreviewed");
    await verify(w, id);
    expect((await company(w, id)).status).toBe("approved");
  });

  it("switching to single records an already-approved, verified company as the instance company, with no new approval", async () => {
    const w = await buildInstanceWorld();
    const only = await putCompany(w, "Only", "approved");
    await setMode(w, "single");
    expect((await settingsRows(w))[0]).toMatchObject({ mode: "single", companyId: only });
    expect((await audit(w)).map((a) => a.action)).toEqual(["instance.mode.single"]);
    expect(await w.t.run((ctx) => ctx.db.query("companyReviewNotes").collect())).toEqual([]);
  });

  it("a later switch to single clears the earlier instance company when the remaining one is not yet verified", async () => {
    const w = await buildInstanceWorld();
    const only = await putCompany(w, "Only", "approved");
    await setMode(w, "single");
    await setMode(w, "multiple");
    expect((await settingsRows(w))[0]).toMatchObject({ mode: "multiple", companyId: only }); // kept on the switch to multiple
    await w.t.run((ctx) => ctx.db.delete(only));
    await putCompany(w, "Fresh", "unreviewed", false);
    await setMode(w, "single");
    expect((await settingsRows(w))[0]!.companyId).toBeUndefined();
  });

  it("switching to single never records an approved company whose domain is not verified", async () => {
    const w = await buildInstanceWorld();
    await putCompany(w, "Legacy", "approved", false);
    await setMode(w, "single");
    expect((await settingsRows(w))[0]!.companyId).toBeUndefined();
    expect(await w.t.query(api.instance.settings.instance, {})).toMatchObject({ runFor: null });
  });

  it("refuses to write when the setting is ambiguous (more than one row), which reads as multiple", async () => {
    const w = await buildInstanceWorld();
    await w.t.run(async (ctx) => {
      await ctx.db.insert("instanceSettings", { mode: "single" });
      await ctx.db.insert("instanceSettings", { mode: "single" });
    });
    expect(await outcome(setMode(w, "multiple"))).toBe("instance_settings_ambiguous");
    expect(await outcome(as(w, "operator").mutation(api.instance.settings.setName, { name: "X" }))).toBe("instance_settings_ambiguous");
    expect(await audit(w)).toEqual([]);
  });
});

describe("single company: approval once the domain is verified", () => {
  it("approves the company automatically once its domain is verified, with a system audit entry and review note", async () => {
    const w = await buildInstanceWorld();
    await setMode(w, "single");
    const id = await create(w);
    expect((await company(w, id)).status).toBe("unreviewed");
    await verify(w, id);
    expect(await company(w, id)).toMatchObject({ status: "approved", domainVerified: true });
    expect((await settingsRows(w))[0]).toMatchObject({ mode: "single", companyId: id });
    expect((await audit(w)).map((a) => [a.actorId, a.action]).slice(-2)).toEqual([
      [w.ids.sam, "company.domain.verified.dns_txt"],
      ["system", "company.approve.auto"],
    ]);
  });

  it("multiple company: verifying never approves; the operator reviews", async () => {
    for (const recorded of [true, false]) {
      const w = await buildInstanceWorld();
      if (recorded) await setMode(w, "multiple");
      const id = await create(w);
      await verify(w, id);
      expect((await company(w, id)).status, String(recorded)).toBe("unreviewed");
    }
  });

  it("there is no review submission on a single-company instance", async () => {
    const w = await buildInstanceWorld();
    await setMode(w, "single");
    const id = await create(w);
    await w.t.run((ctx) => ctx.db.insert("jobs", { companyId: id, status: "published", ...jobRowFields(starterDraft("Test job"), 1) }));
    expect(await outcome(as(w, "sam").mutation(api.employer.company.submitForReview, { companyId: id }))).toBe("single_company_instance");
    expect((await company(w, id)).submittedAt).toBeUndefined();
  });

  it("once any company is set up, verified or not, a second setup is refused at the server (prototype instSetupClosed)", async () => {
    const w = await buildInstanceWorld();
    await setMode(w, "single");
    await create(w, "sam");
    // Two setups in a row: the second sees the first. (Run at the same moment, both read the same status ranges and
    // both insert into one, so Convex's OCC retries one, which then sees the other: convex-test runs them in turn.)
    expect(await outcome(create(w, "ana", ACME))).toBe("instance_has_company");
    expect(await w.t.run((ctx) => ctx.db.query("companies").collect())).toHaveLength(1);
    expect(await as(w, "ana").query(api.employer.company.home, {})).toMatchObject({ state: "none", canCreate: false, blocked: "instance_has_company", runFor: null });
  });

  it("a squatter is cleared by the operator rejecting it, with a message to it; then setup reopens, and it can't verify later", async () => {
    const w = await buildInstanceWorld();
    await setMode(w, "single");
    const squatter = await create(w, "ana", ACME);
    const reject = (message?: string, outcome: "rejected" | "approved" | "needs-info" = "rejected") =>
      as(w, "operator").mutation(api.authz.operatorCompanies.review, { companyId: squatter, outcome, reason: "Holds setup; not the instance's company", ...(message ? { message } : {}) });
    // The operator finds it in the queue (unverified, never submitted) and may only reject it, telling the company why.
    const queue = await as(w, "operator").mutation(api.authz.operatorCompanies.queue, { status: "unreviewed" });
    expect(queue.map((c) => c.id)).toEqual([squatter]);
    expect(await outcome(reject())).toBe("message_required");
    expect(await outcome(reject("x", "approved"))).toBe("single_company_instance");
    expect(await outcome(reject("x", "needs-info"))).toBe("single_company_instance");
    expect(await outcome(reject("This Truthboard is run for another organization."))).toBe("ok");
    expect(await company(w, squatter)).toMatchObject({ status: "rejected" });
    const notes = await w.t.run((ctx) => ctx.db.query("companyReviewNotes").collect());
    expect(notes.map((n) => [n.from, n.action, n.text])).toEqual([["operator", "Rejected", "This Truthboard is run for another organization."]]);
    expect((await audit(w)).at(-1)).toMatchObject({ actorId: w.ids.operator, action: "company.review.rejected", targetId: squatter });
    // A rejected company doesn't count: the real company sets up and verifies, and is approved.
    const id = await create(w, "sam");
    await verify(w, id);
    expect((await company(w, id)).status).toBe("approved");
    // The rejected company can no longer verify a domain (a rejected company never does).
    const target = await as(w, "ana").mutation(internal.authz.companies.beginDomainCheck, { companyId: squatter, now: 0 });
    expect(await outcome(as(w, "ana").mutation(internal.authz.companies.recordDomainCheck, { companyId: squatter, domain: target.domain, token: target.token, method: "dns_txt" }))).toBe("company_rejected");
    expect(await company(w, squatter)).toMatchObject({ domainVerified: false, status: "rejected" });
  });

  it("backstop: on an instance already run for a company, another open company can't verify a domain or be approved", async () => {
    // The server's own rules don't produce this state (setup is closed in single mode, and the switch to single is
    // refused while two companies are open), so it is written straight in, as a stale or hand-edited row could be.
    const w = await buildInstanceWorld();
    const other = await create(w, "ana", ACME);
    const target = await as(w, "ana").mutation(internal.authz.companies.beginDomainCheck, { companyId: other, now: 0 });
    const runFor = await create(w);
    await verify(w, runFor);
    await w.t.run((ctx) => ctx.db.insert("instanceSettings", { mode: "single", companyId: runFor }));
    const before = (await audit(w)).length;
    expect(await outcome(as(w, "ana").mutation(internal.authz.companies.recordDomainCheck, { companyId: other, domain: target.domain, token: target.token, method: "dns_txt" }))).toBe("instance_has_company");
    expect(await company(w, other)).toMatchObject({ domainVerified: false, status: "unreviewed" });
    expect((await settingsRows(w)).map((r) => r.companyId)).toEqual([runFor]);
    expect(await audit(w)).toHaveLength(before);
  });

  it("a rejected company can't verify a domain, so it can't release a later company's claim to that domain", async () => {
    const w = await buildInstanceWorld();
    await setMode(w, "single");
    const squatter = await create(w, "ana", ACME);
    const target = await as(w, "ana").mutation(internal.authz.companies.beginDomainCheck, { companyId: squatter, now: 0 });
    await as(w, "operator").mutation(api.authz.operatorCompanies.review, { companyId: squatter, outcome: "rejected", reason: "Not this instance's company", message: "This Truthboard is run for another organization." });
    // The real company claims the same domain (an unverified claim blocks no one), then the rejected one tries to verify.
    const real = await create(w, "cal", { ...ACME, name: "Acme Two" });
    const claim = await as(w, "cal").mutation(internal.authz.companies.beginDomainCheck, { companyId: real, now: 0 });
    const record = () => as(w, "ana").mutation(internal.authz.companies.recordDomainCheck, { companyId: squatter, domain: target.domain, token: target.token, method: "dns_txt" });
    expect(await outcome(record())).toBe("company_rejected");
    expect(await company(w, squatter)).toMatchObject({ domainVerified: false, status: "rejected" });
    expect(await company(w, real)).toMatchObject({ domain: ACME.domain, verifyToken: claim.token, domainVerified: false });
    expect((await audit(w)).map((a) => a.action)).not.toContain("company.domain.released");
    // Also on a multiple-company instance.
    await setMode(w, "multiple");
    expect(await outcome(record())).toBe("company_rejected");
    // The real company still verifies and, back on single, is approved.
    await setMode(w, "single");
    await as(w, "cal").mutation(internal.authz.companies.recordDomainCheck, { companyId: real, domain: claim.domain, token: claim.token, method: "dns_txt" });
    expect(await company(w, real)).toMatchObject({ domainVerified: true, status: "approved" });
  });

  it("the operator can't reject a verified company on a single-company instance", async () => {
    const w = await buildInstanceWorld();
    await setMode(w, "single");
    const id = await create(w);
    await verify(w, id);
    expect(await outcome(as(w, "operator").mutation(api.authz.operatorCompanies.review, { companyId: id, outcome: "rejected", reason: "x", message: "y" }))).toBe("single_company_instance");
    expect((await company(w, id)).status).toBe("approved");
  });

  it("on a multiple-company instance the queue still lists only submitted companies awaiting review", async () => {
    const w = await buildInstanceWorld();
    await create(w, "ana", ACME);
    expect(await as(w, "operator").mutation(api.authz.operatorCompanies.queue, { status: "unreviewed" })).toEqual([]);
  });

  it("a recruiter on a single-company instance whose company is set up sees who it is run for, and can't create one", async () => {
    const w = await buildInstanceWorld();
    await setMode(w, "single");
    await verify(w, await create(w, "sam"));
    expect(await as(w, "ana").query(api.employer.company.home, {})).toMatchObject({ state: "none", canCreate: false, blocked: "instance_has_company", mode: "single", runFor: "Northwind Analytics" });
    expect(await outcome(create(w, "ana", ACME))).toBe("instance_has_company");
    expect(await as(w, "sam").query(api.employer.company.home, {})).toMatchObject({ state: "admin", mode: "single" });
  });

  it("after a switch back to multiple, setup and verification reopen for other companies", async () => {
    const w = await buildInstanceWorld();
    await setMode(w, "single");
    await verify(w, await create(w, "sam"));
    await setMode(w, "multiple");
    const acme = await create(w, "ana", ACME);
    await verify(w, acme, "ana");
    expect(await company(w, acme)).toMatchObject({ domainVerified: true, status: "unreviewed" });
  });

  it("on a multiple-company instance, a recruiter with no company can set one up and no company is named", async () => {
    const w = await buildInstanceWorld();
    await verify(w, await create(w, "sam"));
    expect(await as(w, "ana").query(api.employer.company.home, {})).toMatchObject({ state: "none", canCreate: true, blocked: null, mode: "multiple", runFor: null });
    expect(await as(w, "sam").query(api.employer.company.home, {})).toMatchObject({ state: "admin", mode: "multiple" });
  });

  it("the operator can't review or suspend a company on a single-company instance; nothing changes and nothing is logged", async () => {
    const w = await buildInstanceWorld();
    await setMode(w, "single");
    const id = await create(w);
    await verify(w, id);
    const before = (await audit(w)).length;
    expect(await outcome(as(w, "operator").mutation(api.authz.operatorCompanies.suspend, { companyId: id, reason: "x" }))).toBe("single_company_instance");
    expect((await company(w, id)).status).toBe("approved");
    expect((await audit(w)).length).toBe(before);
  });

  it("switching to multiple keeps the company approved; the operator can then suspend it", async () => {
    const w = await buildInstanceWorld();
    await setMode(w, "single");
    const id = await create(w);
    await verify(w, id);
    await setMode(w, "multiple");
    expect((await company(w, id)).status).toBe("approved");
    expect(await outcome(as(w, "operator").mutation(api.authz.operatorCompanies.suspend, { companyId: id, reason: "abuse" }))).toBe("ok");
  });
});

describe("the instance name and who the instance is run for (public)", () => {
  it("sets, clears and refuses a long name, audited; anyone can read it", async () => {
    const w = await buildInstanceWorld();
    expect(await w.t.query(api.instance.settings.instance, {})).toEqual({ mode: "multiple", instanceName: null, runFor: null, maintenance: false });
    await as(w, "operator").mutation(api.instance.settings.setName, { name: "  Northfield Careers " });
    // Naming a fresh instance records the setting but leaves it multiple: the operator chooses the mode.
    expect(await w.t.query(api.instance.settings.instance, {})).toEqual({ mode: "multiple", instanceName: "Northfield Careers", runFor: null, maintenance: false });
    expect(await outcome(as(w, "operator").mutation(api.instance.settings.setName, { name: "x".repeat(61) }))).toBe("instance_name_too_long");
    await as(w, "operator").mutation(api.instance.settings.setName, { name: null });
    expect(await w.t.query(api.instance.settings.instance, {})).toMatchObject({ instanceName: null });
    expect((await audit(w)).map((a) => a.action)).toEqual(["instance.name.set", "instance.name.clear"]);
  });

  it("names the company only on a single-company instance whose company is approved", async () => {
    const w = await buildInstanceWorld();
    const id = await create(w);
    await verify(w, id);
    expect(await w.t.query(api.instance.settings.instance, {})).toMatchObject({ runFor: null }); // multiple
    await setMode(w, "single");
    expect(await w.t.query(api.instance.settings.instance, {})).toEqual({ mode: "single", instanceName: null, runFor: { name: "Northwind Analytics", domain: "northwind.example" }, maintenance: false });
    await setMode(w, "multiple");
    expect(await w.t.query(api.instance.settings.instance, {})).toMatchObject({ mode: "multiple", runFor: null });
  });

  it("names no company, and no name, when the setting is ambiguous (more than one row); setup stays open", async () => {
    const w = await buildInstanceWorld();
    const id = await putCompany(w, "Only", "approved");
    await w.t.run(async (ctx) => {
      await ctx.db.insert("instanceSettings", { mode: "single", instanceName: "First", companyId: id });
      await ctx.db.insert("instanceSettings", { mode: "single", instanceName: "Second", companyId: id });
    });
    // (WS1 follow-up) Maintenance fails closed on an ambiguous setting: on, as the status page shows.
    expect(await w.t.query(api.instance.settings.instance, {})).toEqual({ mode: "multiple", instanceName: null, runFor: null, maintenance: true });
    expect(await readSettings(w)).toMatchObject({ mode: "multiple", companyId: null, updatedAt: null, maintenance: "on" });
    expect(await outcome(create(w, "ana", ACME))).toBe("ok");
  });

  it("names the instance company only while it is approved", async () => {
    const w = await buildInstanceWorld();
    await setMode(w, "single");
    const id = await create(w);
    await verify(w, id);
    await w.t.run((ctx) => ctx.db.patch(id, { status: "suspended" }));
    expect(await w.t.query(api.instance.settings.instance, {})).toMatchObject({ mode: "single", runFor: null });
  });

  it("names no company on a single-company instance with no approved company", async () => {
    const w = await buildInstanceWorld();
    await setMode(w, "single");
    await create(w);
    expect(await w.t.query(api.instance.settings.instance, {})).toEqual({ mode: "single", instanceName: null, runFor: null, maintenance: false });
  });
});

describe("incidents on the status page", () => {
  it("an operator posts and resolves an incident, audited; anyone reads the status page", async () => {
    const w = await buildInstanceWorld();
    expect(await w.t.query(api.instance.settings.status, {})).toEqual({ incidents: [] });
    await as(w, "operator").mutation(api.instance.settings.postIncident, { title: "Sign-in is slow", part: "sign_in", state: "investigating", detail: "Looking into it." });
    const [posted] = (await w.t.query(api.instance.settings.status, {})).incidents;
    expect(posted).toMatchObject({ title: "Sign-in is slow", part: "sign_in", state: "investigating", detail: "Looking into it.", resolvedAt: null });
    expect(posted).not.toHaveProperty("postedBy");
    await as(w, "operator").mutation(api.instance.settings.resolveIncident, { incidentId: posted!.id });
    expect((await w.t.query(api.instance.settings.status, {})).incidents[0]).toMatchObject({ state: "resolved", resolvedAt: expect.any(Number) });
    expect(await outcome(as(w, "operator").mutation(api.instance.settings.resolveIncident, { incidentId: posted!.id }))).toBe("already_resolved");
    expect(await outcome(as(w, "operator").mutation(api.instance.settings.resolveIncident, { incidentId: "nonsense" }))).toBe("not_found");
    expect((await audit(w)).map((a) => [a.action, a.targetKind, a.targetId])).toEqual([
      ["incident.post", "incident", posted!.id],
      ["incident.resolve", "incident", posted!.id],
    ]);
  });

  it("refuses an invalid incident, writing nothing", async () => {
    const w = await buildInstanceWorld();
    const post = (input: { title: string; part: string; state: string }) => outcome(as(w, "operator").mutation(api.instance.settings.postIncident, input));
    expect(await post({ title: " ", part: "web_app", state: "investigating" })).toBe("incident_title_required");
    expect(await post({ title: "Down", part: "Web app", state: "investigating" })).toBe("incident_part_invalid");
    expect(await post({ title: "Down", part: "web_app", state: "resolved" })).toBe("incident_state_invalid");
    expect(await w.t.run((ctx) => ctx.db.query("incidents").collect())).toEqual([]);
    expect(await audit(w)).toEqual([]);
  });

  it("lists the newest first, at most 50", async () => {
    const w = await buildInstanceWorld();
    await w.t.run(async (ctx) => {
      for (let i = 0; i < 55; i += 1) await ctx.db.insert("incidents", { title: `#${i}`, part: "email", state: "resolved", postedAt: i, postedBy: w.ids.operator!, resolvedAt: i });
    });
    const { incidents } = await w.t.query(api.instance.settings.status, {});
    expect(incidents.length).toBe(50);
    expect(incidents[0]!.title).toBe("#54");
  });
});

describe("the default mode for an instance with no setting (migration)", () => {
  // A step that throws is reported as `{ error }`, so a broken migration fails an assertion, not the test run.
  const run = (w: World, dryRun = false) => w.t.run(async (ctx) => {
    if (dryRun) await resetDryRun(ctx, INSTANCE_DEFAULT_MODE_MIGRATION.id);
    return runStep(ctx, MIGRATIONS, INSTANCE_DEFAULT_MODE_MIGRATION.id, dryRun);
  }).catch((error: unknown) => ({ error: String(error) }));
  const decide = (counted: Doc<"companies">[]) => { try { return defaultModeFor(counted); } catch (error) { return { error: String(error) }; } };

  it("records single for a new instance with no company, and is then done", async () => {
    const w = await buildInstanceWorld();
    expect(await run(w, true)).toMatchObject({ done: true, changed: 1 });
    expect(await settingsRows(w)).toEqual([]); // a dry run writes nothing
    expect(await run(w)).toMatchObject({ done: true, changed: 1 });
    expect(await settingsRows(w)).toEqual([expect.objectContaining({ mode: "single" })]);
    expect(await run(w)).toMatchObject({ skipped: true, changed: 0 });
  });

  it("records multiple with two or more companies that count; rejected ones don't count", async () => {
    const w = await buildInstanceWorld();
    await putCompany(w, "One", "unreviewed", false);
    await putCompany(w, "Two", "approved");
    await putCompany(w, "Gone", "rejected");
    await run(w);
    expect(await settingsRows(w)).toEqual([expect.objectContaining({ mode: "multiple" })]);
  });

  it("records single beside one company that needs no approval now, and never approves one", async () => {
    const unverified = await buildInstanceWorld();
    const waiting = await putCompany(unverified, "Waiting", "unreviewed", false);
    await putCompany(unverified, "Gone", "rejected");
    await run(unverified);
    expect((await settingsRows(unverified))[0]).toMatchObject({ mode: "single" });
    expect((await settingsRows(unverified))[0]!.companyId).toBeUndefined();
    expect((await company(unverified, waiting)).status).toBe("unreviewed");

    const approved = await buildInstanceWorld();
    const only = await putCompany(approved, "Only", "approved");
    await run(approved);
    expect((await settingsRows(approved))[0]).toMatchObject({ mode: "single", companyId: only });
    expect(await audit(approved)).toEqual(expect.not.arrayContaining([expect.objectContaining({ action: "company.approve.auto" })]));
  });

  it("records multiple beside one company switching would have to approve, or a suspended one", async () => {
    for (const [status, verified] of [["unreviewed", true], ["needs-info", true], ["suspended", true], ["approved", false]] as const) {
      const w = await buildInstanceWorld();
      const id = await putCompany(w, "Only", status, verified);
      await run(w);
      expect((await settingsRows(w))[0], status).toMatchObject({ mode: "multiple" });
      expect((await company(w, id)).status, status).toBe(status);
    }
  });

  it("leaves an existing setting alone, and a missing one still reads as multiple until it runs", async () => {
    const w = await buildInstanceWorld();
    expect(await w.t.query(api.instance.settings.instance, {})).toMatchObject({ mode: "multiple" });
    await w.t.run((ctx) => ctx.db.insert("instanceSettings", { mode: "multiple" }));
    expect(await run(w)).toMatchObject({ changed: 0 });
    expect(await settingsRows(w)).toEqual([expect.objectContaining({ mode: "multiple" })]);
  });

  it("is registered in the production migrations", () => {
    expect(MIGRATIONS).toContain(INSTANCE_DEFAULT_MODE_MIGRATION);
    expect(decide([])).toEqual({ mode: "single" });
    const one = (status: Doc<"companies">["status"], domainVerified: boolean) => ({ _id: "c1", status, domainVerified }) as unknown as Doc<"companies">;
    expect(decide([one("needs-info", false)])).toEqual({ mode: "single" });
    expect(decide([one("unreviewed", false)])).toEqual({ mode: "single" });
    expect(decide([one("approved", true)])).toEqual({ mode: "single", companyId: "c1" });
    expect(decide([one("approved", true), one("unreviewed", false)])).toEqual({ mode: "multiple" });
    for (const [status, verified] of [["needs-info", true], ["unreviewed", true], ["approved", false], ["suspended", false], ["suspended", true]] as const) expect(decide([one(status, verified)]), status).toEqual({ mode: "multiple" });
  });
});
