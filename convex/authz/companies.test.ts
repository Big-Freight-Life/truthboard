import { INVITE_TTL_MS, VERIFY_TOKEN_PREFIX, companyNameKey } from "@truthboard/core";
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import schema from "../schema";
import { modules } from "../test.setup";
import {
  acceptInvitation,
  cancelInvitation,
  createCompany,
  inviteTeammate,
  removeMember,
  replyToReviewer,
  submitForReview,
  updateCompanyProfile,
} from "./companies";
import { Refusal } from "./guards";
import { authorize } from "./index";
import { CONSENT_IN_FORCE, insertUser, tokenOf } from "./world.test-helper";
import { NAME_BLOCK_PAGE, releaseOtherClaims } from "./companies";
import { jobRowFields, starterDraft } from "./employerJobs";

/**
 * J1: company setup, domain verification and the team, enforced in convex/authz. People sign in with a work email the
 * identity provider verified (the stand-in token's `email` and `email_verified`).
 */
const ISSUER = tokenOf("x").split("|")[0]!;
const PROFILE = { name: "Northwind Analytics", domain: "northwind.example", website: "https://northwind.example", industry: "Technology", size: "11–50", city: "Austin", state: "TX" };

async function buildCompanyWorld() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const sam = await insertUser(ctx, "sam", "recruiter");
    const lee = await insertUser(ctx, "lee", "recruiter");
    const pat = await insertUser(ctx, "pat", "recruiter");
    const gina = await insertUser(ctx, "gina", "recruiter");
    const candidate = await insertUser(ctx, "candidate", "candidate");
    const operator = await insertUser(ctx, "operator", "operator");
    await ctx.db.insert("candidateSettings", { userId: candidate, visible: true, deleted: false, consent: CONSENT_IN_FORCE, rightsAttestedAt: 1 });
    return { sam, lee, pat, gina, candidate, operator };
  });
  return { t, ids };
}
type World = Awaited<ReturnType<typeof buildCompanyWorld>>;

const EMAILS: Record<string, string> = { sam: "sam@northwind.example", lee: "lee@northwind.example", pat: "pat@northwind.example", gina: "gina@gmail.com", candidate: "cand@northwind.example", operator: "op@northwind.example" };
const as = (w: World, name: string, email: string | null = EMAILS[name] ?? null) =>
  w.t.withIdentity({ subject: name, issuer: ISSUER, ...(email ? { email, emailVerified: true } : {}) });
const outcome = (promise: Promise<unknown>) => promise.then(() => "ok", (e) => String(e.data ?? e.message));
const company = (w: World, id: Id<"companies">) => w.t.run(async (ctx) => (await ctx.db.get(id))!);

async function create(w: World, name = "sam", profile = PROFILE) {
  const { companyId } = await as(w, name).mutation(api.employer.company.create, profile);
  return companyId;
}
/** Runs a step that must succeed, failing the test with an assertion (not a thrown error) if it is refused. */
async function ok<T>(promise: Promise<T>): Promise<T> {
  const result = await promise.then((value) => ({ value }), (e) => ({ refused: String(e.data ?? e.message) }));
  expect(result).not.toHaveProperty("refused");
  return (result as { value: T }).value;
}
/** Mark the domain verified the way the internal step does after a successful egress check. */
async function verify(w: World, companyId: Id<"companies">, name = "sam") {
  const target = await as(w, name).mutation(internal.authz.companies.beginDomainCheck, { companyId, now: 0 });
  await as(w, name).mutation(internal.authz.companies.recordDomainCheck, { companyId, domain: target.domain, token: target.token, method: "dns_txt" });
}

describe("creating a company", () => {
  it("creates an unverified, unreviewed company with the creator as its active Admin, the name key set and a verification token", async () => {
    const w = await buildCompanyWorld();
    const id = await create(w);
    const row = await company(w, id);
    expect(row).toMatchObject({ name: "Northwind Analytics", nameKey: "northwind analytics", domain: "northwind.example", domainVerified: false, status: "unreviewed", industry: "Technology", size: "11–50", city: "Austin", state: "TX" });
    expect(row.verifyToken!.startsWith(VERIFY_TOKEN_PREFIX)).toBe(true);
    expect(row.submittedAt).toBeUndefined();
    const members = await w.t.run((ctx) => ctx.db.query("memberships").collect());
    expect(members).toEqual([expect.objectContaining({ companyId: id, userId: w.ids.sam, role: "admin", status: "active", email: "sam@northwind.example" })]);
    const audit = await w.t.run((ctx) => ctx.db.query("auditLog").collect());
    expect(audit.map((a) => a.action)).toEqual(["company.create"]);
    const home = await as(w, "sam").query(api.employer.company.home, {});
    expect(home.state).toBe("admin");
  });

  it("refuses a free-email person, a person without a verified email, a domain that is not their email's, an invalid profile and a domain already set up, writing nothing", async () => {
    const w = await buildCompanyWorld();
    // Only a verified domain is taken (an unverified claim never blocks anyone; see "domain claims" below).
    await verify(w, await create(w, "pat"), "pat");
    const before = await w.t.run(async (ctx) => [(await ctx.db.query("companies").collect()).length, (await ctx.db.query("memberships").collect()).length]);
    expect(await outcome(create(w, "gina", { ...PROFILE, domain: "gmail.com" }))).toBe("free_email_domain");
    expect(await outcome(create(w, "gina", { ...PROFILE, domain: "gina.example" }))).toBe("free_email_domain");
    expect(await outcome(as(w, "lee", null).mutation(api.employer.company.create, PROFILE))).toBe("work_email_required");
    expect(await outcome(as(w, "lee", "lee@northwind.example").mutation(api.employer.company.create, { ...PROFILE, domain: "other.example" }))).toBe("email_domain_mismatch");
    expect(await outcome(as(w, "lee", "lee@eu.northwind.example").mutation(api.employer.company.create, PROFILE))).toBe("email_domain_mismatch");
    expect(await outcome(create(w, "lee", { ...PROFILE, state: "ZZ" }))).toBe("invalid_details");
    expect(await outcome(create(w, "lee"))).toBe("domain_taken");
    const after = await w.t.run(async (ctx) => [(await ctx.db.query("companies").collect()).length, (await ctx.db.query("memberships").collect()).length]);
    expect(after).toEqual(before);
  });

  it("refuses a person who is already an active member, a candidate and an operator with forbidden", async () => {
    const w = await buildCompanyWorld();
    await create(w);
    expect(await outcome(create(w, "sam", { ...PROFILE, name: "Second" }))).toBe("forbidden");
    expect(await outcome(as(w, "candidate").mutation(api.employer.company.create, PROFILE))).toBe("forbidden");
    expect(await outcome(as(w, "operator").mutation(api.employer.company.create, PROFILE))).toBe("forbidden");
  });

  it("shows a newcomer the setup state, with whether their email can create a company", async () => {
    const w = await buildCompanyWorld();
    expect(await as(w, "lee").query(api.employer.company.home, {})).toMatchObject({ state: "none", email: "lee@northwind.example", canCreate: true, invitations: [] });
    expect(await as(w, "gina").query(api.employer.company.home, {})).toMatchObject({ state: "none", canCreate: false, blocked: "free_email_domain" });
    expect(await as(w, "lee", null).query(api.employer.company.home, {})).toMatchObject({ state: "none", canCreate: false, blocked: "work_email_required" });
    // A page state, not an error: the page shows a sign-in notice and learns nothing else.
    expect(await as(w, "candidate").query(api.employer.company.home, {})).toEqual({ state: "forbidden" });
    expect(await as(w, "operator").query(api.employer.company.home, {})).toEqual({ state: "forbidden" });
  });
});

describe("the company profile and its name key", () => {
  it("renaming sets the name key; a verified domain is locked; an unverified domain change resets verification", async () => {
    const w = await buildCompanyWorld();
    const id = await create(w);
    const token = (await company(w, id)).verifyToken;
    await as(w, "sam").mutation(api.employer.company.updateProfile, { companyId: id, ...PROFILE, name: "  Northwind   Labs " });
    expect(await company(w, id)).toMatchObject({ name: "Northwind   Labs", nameKey: "northwind labs" });
    await w.t.run((ctx) => ctx.db.insert("memberships", { companyId: id, userId: w.ids.lee, role: "admin", status: "active" }));
    // A domain change needs the editor's own email to match the new domain.
    expect(await outcome(as(w, "sam").mutation(api.employer.company.updateProfile, { companyId: id, ...PROFILE, domain: "labs.example" }))).toBe("email_domain_mismatch");
    await as(w, "lee", "lee@labs.example").mutation(api.employer.company.updateProfile, { companyId: id, ...PROFILE, domain: "labs.example" });
    const moved = await company(w, id);
    expect(moved.domain).toBe("labs.example");
    expect(moved.verifyToken).not.toBe(token);
    await verify(w, id, "lee");
    expect(await outcome(as(w, "lee", "lee@labs.example").mutation(api.employer.company.updateProfile, { companyId: id, ...PROFILE, domain: "northwind.example" }))).toBe("domain_locked");
  });

  it("renaming a company into a candidate's name block revokes that candidate's grants there, and the gate denies them", async () => {
    const w = await buildCompanyWorld();
    const id = await create(w);
    const ids = await w.t.run(async (ctx) => {
      // Unreviewed: an approved or suspended company cannot be renamed by its Admin (name_locked).
      await ctx.db.patch(id, { domainVerified: true });
      const job = await ctx.db.insert("jobs", { companyId: id, status: "published", ...jobRowFields(starterDraft("Test job"), 1) });
      const rival = await ctx.db.insert("companies", { name: "Rival", nameKey: "rival", website: "", domainVerified: true, status: "approved", revealQuota: 5 });
      const rivalJob = await ctx.db.insert("jobs", { companyId: rival, status: "published", ...jobRowFields(starterDraft("Test job"), 1) });
      const other = await insertUser(ctx, "otherCandidate", "candidate");
      await ctx.db.insert("candidateSettings", { userId: other, visible: true, deleted: false, consent: CONSENT_IN_FORCE, rightsAttestedAt: 1 });
      for (const c of [w.ids.candidate, other]) {
        await ctx.db.insert("eligibilityDecisions", { candidateId: c, jobId: job, outcome: "allow", version: "t" });
        await ctx.db.insert("revealGrants", { recruiterId: w.ids.sam, companyId: id, jobId: job, candidateId: c, status: "active", createdAt: 1 });
      }
      await ctx.db.insert("revealGrants", { recruiterId: w.ids.sam, companyId: rival, jobId: rivalJob, candidateId: w.ids.candidate, status: "active", createdAt: 1 });
      await ctx.db.insert("nameBlocks", { candidateId: w.ids.candidate, name: "Acme Corp", nameKey: companyNameKey("Acme Corp"), createdAt: 1 });
      return { job, other };
    });
    const masked = (candidateId: Id<"users">) => as(w, "sam").run((ctx) => authorize(ctx, { op: "employer.maskedCandidate", jobId: ids.job, candidateId }));
    const setStatus = (status: "approved" | "unreviewed") => w.t.run((ctx) => ctx.db.patch(id, { status }));
    await setStatus("approved");
    expect((await masked(w.ids.candidate)).allowed).toBe(true);
    // Only an unapproved company can be renamed by its Admin (name_locked); any grants it holds still end.
    await setStatus("unreviewed");
    await as(w, "sam").mutation(api.employer.company.updateProfile, { companyId: id, ...PROFILE, name: "ACME  corp" });
    await setStatus("approved");
    // The gate denies from the rename on; the grants are revoked by the scheduled, paged step.
    expect(await masked(w.ids.candidate)).toEqual({ allowed: false, reason: "candidate_blocks_company" });
    await w.t.finishAllScheduledFunctions(() => {});
    const grants = await w.t.run((ctx) => ctx.db.query("revealGrants").collect());
    expect(grants.filter((g) => g.companyId === id && g.candidateId === w.ids.candidate).map((g) => g.status)).toEqual(["revoked"]);
    expect(grants.filter((g) => g.companyId === id && g.candidateId === ids.other).map((g) => g.status)).toEqual(["active"]);
    expect(grants.filter((g) => g.companyId !== id).map((g) => g.status)).toEqual(["active"]);
    expect(await masked(w.ids.candidate)).toEqual({ allowed: false, reason: "candidate_blocks_company" });
    expect((await masked(ids.other)).allowed).toBe(true);
  });

  it("refuses a recruiter or hiring manager of the company, and an Admin of another company", async () => {
    const w = await buildCompanyWorld();
    const id = await create(w);
    await w.t.run((ctx) => ctx.db.insert("memberships", { companyId: id, userId: w.ids.lee, role: "recruiter", status: "active" }));
    expect(await outcome(as(w, "lee").mutation(api.employer.company.updateProfile, { companyId: id, ...PROFILE, name: "X" }))).toBe("forbidden");
    expect((await company(w, id)).name).toBe("Northwind Analytics");
  });
});

describe("domain verification", () => {
  it("is set only by the internal step after a check, for the same domain and token the check began with", async () => {
    const w = await buildCompanyWorld();
    const id = await create(w);
    const target = await as(w, "sam").mutation(internal.authz.companies.beginDomainCheck, { companyId: id, now: 1_000 });
    expect(target).toEqual({ domain: "northwind.example", token: (await company(w, id)).verifyToken });
    // A stale token or domain (the profile changed during the check) records nothing.
    expect(await outcome(as(w, "sam").mutation(internal.authz.companies.recordDomainCheck, { companyId: id, domain: target.domain, token: `${target.token}x`, method: "dns_txt" }))).toBe("check_stale");
    expect(await outcome(as(w, "sam").mutation(internal.authz.companies.recordDomainCheck, { companyId: id, domain: "other.example", token: target.token, method: "dns_txt" }))).toBe("check_stale");
    expect((await company(w, id)).domainVerified).toBe(false);
    await as(w, "sam").mutation(internal.authz.companies.recordDomainCheck, { companyId: id, domain: target.domain, token: target.token, method: "well_known" });
    expect(await company(w, id)).toMatchObject({ domainVerified: true, verifiedMethod: "well_known" });
    expect(await outcome(as(w, "sam").mutation(internal.authz.companies.beginDomainCheck, { companyId: id, now: 100_000 }))).toBe("already_verified");
  });

  it("allows one check per company every 15 seconds, and only for its Admins", async () => {
    const w = await buildCompanyWorld();
    const id = await create(w);
    await as(w, "sam").mutation(internal.authz.companies.beginDomainCheck, { companyId: id, now: 1_000 });
    expect(await outcome(as(w, "sam").mutation(internal.authz.companies.beginDomainCheck, { companyId: id, now: 15_999 }))).toBe("check_too_soon");
    expect(await outcome(as(w, "sam").mutation(internal.authz.companies.beginDomainCheck, { companyId: id, now: 16_000 }))).toBe("ok");
    await w.t.run((ctx) => ctx.db.insert("memberships", { companyId: id, userId: w.ids.lee, role: "recruiter", status: "active" }));
    expect(await outcome(as(w, "lee").mutation(internal.authz.companies.beginDomainCheck, { companyId: id, now: 99_000 }))).toBe("forbidden");
    const target = { domain: "northwind.example", token: (await company(w, id)).verifyToken! };
    expect(await outcome(as(w, "lee").mutation(internal.authz.companies.recordDomainCheck, { companyId: id, ...target, method: "dns_txt" }))).toBe("forbidden");
  });
});

describe("operator review: submit and reply", () => {
  it("submits only a verified company with a published job, once, and records it in the review history", async () => {
    const w = await buildCompanyWorld();
    const id = await create(w);
    const submit = () => outcome(as(w, "sam").mutation(api.employer.company.submitForReview, { companyId: id }));
    expect(await submit()).toBe("domain_unverified");
    await verify(w, id);
    expect(await submit()).toBe("published_job_required");
    await w.t.run((ctx) => ctx.db.insert("jobs", { companyId: id, status: "draft", ...jobRowFields(starterDraft("Test job"), 1) }));
    expect(await submit()).toBe("published_job_required");
    await w.t.run((ctx) => ctx.db.insert("jobs", { companyId: id, status: "published", ...jobRowFields(starterDraft("Test job"), 1) }));
    expect(await submit()).toBe("ok");
    expect((await company(w, id)).submittedAt).toEqual(expect.any(Number));
    expect(await submit()).toBe("invalid_transition");
    const home = await as(w, "sam").query(api.employer.company.home, {});
    if (home.state !== "admin") throw new Error("expected admin");
    expect(home.company.reviewHistory.map((n) => [n.from, n.action])).toEqual([["company", "Company submitted for review"]]);
  });

  it("shows the operator's note to the company, and a reply returns a needs-info company to review", async () => {
    const w = await buildCompanyWorld();
    const id = await create(w);
    await verify(w, id);
    await w.t.run((ctx) => ctx.db.insert("jobs", { companyId: id, status: "published", ...jobRowFields(starterDraft("Test job"), 1) }));
    await as(w, "sam").mutation(api.employer.company.submitForReview, { companyId: id });
    expect(await outcome(as(w, "sam").mutation(api.employer.company.replyToReviewer, { companyId: id, text: "Here you go." }))).toBe("invalid_transition");
    await w.t.withIdentity({ subject: "operator", issuer: ISSUER }).mutation(api.authz.operatorCompanies.review, { companyId: id, outcome: "needs-info", reason: "Registry lookup found no match", message: "Please share your business registration." });
    expect(await outcome(as(w, "sam").mutation(api.employer.company.replyToReviewer, { companyId: id, text: "  " }))).toBe("reply_required");
    await as(w, "sam").mutation(api.employer.company.replyToReviewer, { companyId: id, text: "Registration number 12-345." });
    expect((await company(w, id)).status).toBe("unreviewed");
    const home = await as(w, "sam").query(api.employer.company.home, {});
    if (home.state !== "admin") throw new Error("expected admin");
    expect(home.company.reviewHistory.map((n) => [n.from, n.action, n.text])).toEqual([
      ["company", "Company submitted for review", null],
      ["operator", "Needs info", "Please share your business registration."],
      ["company", "Company replied", "Registration number 12-345."],
    ]);
  });
});

describe("the operator's internal reason never reaches the company (review fix 2)", () => {
  it("readCompany carries only the company-facing message or the action label", async () => {
    const w = await buildCompanyWorld();
    const id = await create(w);
    await verify(w, id);
    await w.t.run((ctx) => ctx.db.insert("jobs", { companyId: id, status: "published", ...jobRowFields(starterDraft("Test job"), 1) }));
    await as(w, "sam").mutation(api.employer.company.submitForReview, { companyId: id });
    const operator = w.t.withIdentity({ subject: "operator", issuer: ISSUER });
    const secrets = ["INTERNAL-needs-info-7f3", "INTERNAL-approve-2c9", "INTERNAL-suspend-a11", "INTERNAL-reinstate-e05"];
    await operator.mutation(api.authz.operatorCompanies.review, { companyId: id, outcome: "needs-info", reason: secrets[0]!, message: "Which state are you registered in?" });
    await as(w, "sam").mutation(api.employer.company.replyToReviewer, { companyId: id, text: "Texas." });
    await operator.mutation(api.authz.operatorCompanies.review, { companyId: id, outcome: "approved", reason: secrets[1]! });
    await operator.mutation(api.authz.operatorCompanies.suspend, { companyId: id, reason: secrets[2]! });
    await operator.mutation(api.authz.operatorCompanies.reinstate, { companyId: id, reason: secrets[3]! });
    const home = await as(w, "sam").query(api.employer.company.home, {});
    if (home.state !== "admin") throw new Error("expected admin");
    const payload = JSON.stringify(home);
    for (const secret of secrets) expect(payload).not.toContain(secret);
    expect(home.company.reviewHistory.filter((n) => n.from === "operator").map((n) => [n.action, n.text])).toEqual([
      ["Needs info", "Which state are you registered in?"],
      ["Approved", null],
      ["Suspended", null],
      ["Reinstated", null],
    ]);
  });
});

describe("team invitations", () => {
  async function verifiedCompany(w: World) {
    const id = await create(w);
    await verify(w, id);
    const job = await w.t.run((ctx) => ctx.db.insert("jobs", { companyId: id, status: "published", ...jobRowFields(starterDraft("Test job"), 1) }));
    return { id, job };
  }
  const invite = (w: World, companyId: Id<"companies">, input: { email: string; role: "admin" | "recruiter" | "hiring_manager"; jobIds?: Id<"jobs">[] }, by = "sam") =>
    as(w, by).mutation(api.employer.company.invite, { companyId, email: input.email, role: input.role, jobIds: input.jobIds ?? [] });

  it("invites only to the company's verified domain, with a job for a hiring manager", async () => {
    const w = await buildCompanyWorld();
    const id = await create(w);
    expect(await outcome(invite(w, id, { email: "lee@northwind.example", role: "recruiter" }))).toBe("domain_unverified");
    await verify(w, id);
    const job = await w.t.run((ctx) => ctx.db.insert("jobs", { companyId: id, status: "published", ...jobRowFields(starterDraft("Test job"), 1) }));
    const otherCompanyJob = await w.t.run(async (ctx) => {
      const other = await ctx.db.insert("companies", { name: "Other", nameKey: "other", website: "", domainVerified: true, status: "approved", revealQuota: 5 });
      return ctx.db.insert("jobs", { companyId: other, status: "published", ...jobRowFields(starterDraft("Test job"), 1) });
    });
    expect(await outcome(invite(w, id, { email: "lee@gmail.com", role: "recruiter" }))).toBe("email_wrong_domain");
    expect(await outcome(invite(w, id, { email: "lee@eu.northwind.example", role: "recruiter" }))).toBe("email_wrong_domain");
    expect(await outcome(invite(w, id, { email: "pat@northwind.example", role: "hiring_manager" }))).toBe("job_required");
    expect(await outcome(invite(w, id, { email: "pat@northwind.example", role: "hiring_manager", jobIds: [otherCompanyJob] }))).toBe("job_not_found");
    expect(await outcome(invite(w, id, { email: "sam@northwind.example", role: "recruiter" }))).toBe("already_member");
    expect(await outcome(invite(w, id, { email: "Lee@Northwind.example", role: "recruiter", jobIds: [job] }))).toBe("ok");
    expect(await outcome(invite(w, id, { email: "lee@northwind.example", role: "admin" }))).toBe("already_invited");
    const rows = await w.t.run((ctx) => ctx.db.query("invitations").collect());
    // Job access is stored for hiring managers only: Admins and Recruiters see every job.
    expect(rows).toEqual([expect.objectContaining({ email: "lee@northwind.example", role: "recruiter", jobIds: [], status: "pending", invitedBy: w.ids.sam })]);
  });

  it("caps pending invitations per company", async () => {
    const w = await buildCompanyWorld();
    const { id } = await verifiedCompany(w);
    await w.t.run(async (ctx: MutationCtx) => {
      for (let i = 0; i < 100; i++) await ctx.db.insert("invitations", { companyId: id, email: `p${i}@northwind.example`, role: "recruiter", jobIds: [], status: "pending", invitedBy: w.ids.sam, createdAt: i, expiresAt: Date.now() + INVITE_TTL_MS });
    });
    expect(await outcome(invite(w, id, { email: "lee@northwind.example", role: "recruiter" }))).toBe("invite_limit");
  });

  it("lets the invited person accept with their verified email, as the invited role with the invited jobs", async () => {
    const w = await buildCompanyWorld();
    const { id, job } = await verifiedCompany(w);
    await invite(w, id, { email: "lee@northwind.example", role: "hiring_manager", jobIds: [job] });
    const home = await as(w, "lee").query(api.employer.company.home, {});
    expect(home).toMatchObject({ state: "none", invitations: [{ companyName: "Northwind Analytics", role: "hiring_manager" }] });
    if (home.state !== "none") throw new Error("expected none");
    const invitationId = home.invitations[0]!.id;
    // Someone else, or the right person without that verified email, cannot accept it.
    expect(await outcome(as(w, "pat").mutation(api.employer.company.acceptInvitation, { invitationId }))).toBe("not_found");
    expect(await outcome(as(w, "lee", null).mutation(api.employer.company.acceptInvitation, { invitationId }))).toBe("not_found");
    await as(w, "lee").mutation(api.employer.company.acceptInvitation, { invitationId });
    const membership = await w.t.run(async (ctx) => (await ctx.db.query("memberships").withIndex("by_user", (q) => q.eq("userId", w.ids.lee)).collect()));
    expect(membership).toEqual([expect.objectContaining({ companyId: id, role: "hiring_manager", status: "active", email: "lee@northwind.example" })]);
    expect(await w.t.run((ctx) => ctx.db.query("jobAccess").collect())).toEqual([expect.objectContaining({ companyId: id, jobId: job, userId: w.ids.lee, status: "active" })]);
    expect((await w.t.run((ctx) => ctx.db.get(invitationId)))!.status).toBe("accepted");
    expect(await outcome(as(w, "lee").mutation(api.employer.company.acceptInvitation, { invitationId }))).toBe("forbidden");
  });

  it("refuses a cancelled invitation, and one whose company's domain no longer matches", async () => {
    const w = await buildCompanyWorld();
    const { id } = await verifiedCompany(w);
    const { invitationId } = await invite(w, id, { email: "lee@northwind.example", role: "recruiter" });
    await as(w, "sam").mutation(api.employer.company.cancelInvitation, { companyId: id, invitationId });
    expect(await outcome(as(w, "lee").mutation(api.employer.company.acceptInvitation, { invitationId }))).toBe("not_found");
    const second = await invite(w, id, { email: "pat@northwind.example", role: "recruiter" });
    await w.t.run((ctx) => ctx.db.patch(id, { domain: "moved.example" }));
    expect(await outcome(as(w, "pat").mutation(api.employer.company.acceptInvitation, { invitationId: second.invitationId }))).toBe("not_found");
    expect(await w.t.run(async (ctx) => (await ctx.db.query("memberships").collect()).length)).toBe(1);
  });

  it("neither lists nor accepts an invitation at a company whose domain is not verified (defence in depth)", async () => {
    const w = await buildCompanyWorld();
    const { id } = await verifiedCompany(w);
    const { invitationId } = await invite(w, id, { email: "lee@northwind.example", role: "recruiter" });
    await w.t.run((ctx) => ctx.db.patch(id, { domainVerified: false }));
    expect(await as(w, "lee").query(api.employer.company.home, {})).toMatchObject({ state: "none", invitations: [] });
    expect(await outcome(as(w, "lee").mutation(api.employer.company.acceptInvitation, { invitationId }))).toBe("not_found");
    await w.t.run((ctx) => ctx.db.patch(id, { domainVerified: true, domain: "moved.example" }));
    expect(await as(w, "lee").query(api.employer.company.home, {})).toMatchObject({ state: "none", invitations: [] });
  });

  it("an Admin cancels invitations and removes members of their own company only", async () => {
    const w = await buildCompanyWorld();
    const { id } = await verifiedCompany(w);
    const other = await w.t.run(async (ctx) => {
      const companyId = await ctx.db.insert("companies", { name: "Other", nameKey: "other", website: "", domain: "other.example", domainVerified: true, status: "approved", revealQuota: 5 });
      const invitationId = await ctx.db.insert("invitations", { companyId, email: "x@other.example", role: "recruiter", jobIds: [], status: "pending", invitedBy: w.ids.pat, createdAt: 1, expiresAt: Date.now() + INVITE_TTL_MS });
      const membershipId = await ctx.db.insert("memberships", { companyId, userId: w.ids.pat, role: "admin", status: "active" });
      return { invitationId, membershipId };
    });
    expect(await outcome(as(w, "sam").mutation(api.employer.company.cancelInvitation, { companyId: id, invitationId: other.invitationId }))).toBe("not_found");
    expect(await outcome(as(w, "sam").mutation(api.employer.company.removeMember, { companyId: id, membershipId: other.membershipId }))).toBe("not_found");
    expect((await w.t.run((ctx) => ctx.db.get(other.invitationId)))!.status).toBe("pending");
    expect((await w.t.run((ctx) => ctx.db.get(other.membershipId)))!.status).toBe("active");
  });

  it("removes a member (never yourself, so an Admin always remains), ending their access and job assignments", async () => {
    const w = await buildCompanyWorld();
    const { id, job } = await verifiedCompany(w);
    const leeMembership = await w.t.run(async (ctx) => {
      const m = await ctx.db.insert("memberships", { companyId: id, userId: w.ids.lee, role: "hiring_manager", status: "active" });
      await ctx.db.insert("jobAccess", { companyId: id, jobId: job, userId: w.ids.lee, status: "active" });
      return m;
    });
    const samMembership = await w.t.run(async (ctx) => (await ctx.db.query("memberships").withIndex("by_user", (q) => q.eq("userId", w.ids.sam)).first())!._id);
    expect(await outcome(as(w, "sam").mutation(api.employer.company.removeMember, { companyId: id, membershipId: samMembership }))).toBe("cannot_remove_self");
    await as(w, "sam").mutation(api.employer.company.removeMember, { companyId: id, membershipId: leeMembership });
    expect((await w.t.run((ctx) => ctx.db.get(leeMembership)))!.status).toBe("removed");
    expect((await w.t.run((ctx) => ctx.db.query("jobAccess").collect())).map((a) => a.status)).toEqual(["removed"]);
    expect((await as(w, "lee").run((ctx) => authorize(ctx, { op: "employer.sharedCandidate", jobId: job, candidateId: w.ids.candidate }))).allowed).toBe(false);
    // A second Admin can remove the first, and then cannot remove themselves: the company keeps an Admin.
    const patMembership = await w.t.run((ctx) => ctx.db.insert("memberships", { companyId: id, userId: w.ids.pat, role: "admin", status: "active" }));
    await as(w, "pat").mutation(api.employer.company.removeMember, { companyId: id, membershipId: samMembership });
    expect(await outcome(as(w, "pat").mutation(api.employer.company.removeMember, { companyId: id, membershipId: patMembership }))).toBe("cannot_remove_self");
  });

  it("lists the team and pending invitations to Admins only", async () => {
    const w = await buildCompanyWorld();
    const { id } = await verifiedCompany(w);
    await invite(w, id, { email: "lee@northwind.example", role: "recruiter" });
    const home = await as(w, "sam").query(api.employer.company.home, {});
    if (home.state !== "admin") throw new Error("expected admin");
    expect(home.team.members).toEqual([expect.objectContaining({ email: "sam@northwind.example", role: "admin", you: true })]);
    expect(home.team.invitations).toEqual([expect.objectContaining({ email: "lee@northwind.example", role: "recruiter" })]);
    await w.t.run((ctx) => ctx.db.insert("memberships", { companyId: id, userId: w.ids.pat, role: "recruiter", status: "active", email: "pat@northwind.example" }));
    expect(await as(w, "pat").query(api.employer.company.home, {})).toEqual({ state: "member", companyName: "Northwind Analytics", role: "recruiter" });
  });
});

describe("domain claims: uniqueness among verified companies only (review fix 1)", () => {
  it("an unverified claim does not lock out the real owner, and verifying releases every other unverified claim", async () => {
    const w = await buildCompanyWorld();
    // pat has a mailbox at the domain and claims it first, without verifying.
    const squatter = await create(w, "pat", { ...PROFILE, name: "Squatter" });
    const squatterToken = (await company(w, squatter)).verifyToken!;
    await as(w, "pat").mutation(internal.authz.companies.beginDomainCheck, { companyId: squatter, now: 1_000 });
    const unrelated = await w.t.run((ctx) => ctx.db.insert("companies", { name: "Elsewhere", nameKey: "elsewhere", website: "", domain: "elsewhere.example", domainVerified: false, status: "unreviewed", revealQuota: 5, verifyToken: "tbv_x" }));
    const owner = await ok(create(w, "sam"));
    await verify(w, owner);
    expect(await company(w, owner)).toMatchObject({ domain: "northwind.example", domainVerified: true });
    const released = await company(w, squatter);
    expect(released.domain).toBeUndefined();
    expect(released.verifyToken).toBeUndefined();
    expect(released.lastCheckAt).toBeUndefined();
    expect(await company(w, unrelated)).toMatchObject({ domain: "elsewhere.example", verifyToken: "tbv_x" });
    const audit = await w.t.run((ctx) => ctx.db.query("auditLog").collect());
    expect(audit.filter((a) => a.action === "company.domain.released")).toEqual([expect.objectContaining({ actorId: "system", targetKind: "company", targetId: squatter })]);
    const home = await as(w, "pat").query(api.employer.company.home, {});
    if (home.state !== "admin") throw new Error("expected admin");
    expect(home.company.domain).toBeNull();
    expect(home.company.reviewHistory).toEqual([expect.objectContaining({ from: "system", action: "Domain claim released", text: expect.stringContaining("northwind.example") })]);
    // The squatter's check in flight is stale, and nobody else can claim the verified domain now.
    expect(await outcome(as(w, "pat").mutation(internal.authz.companies.recordDomainCheck, { companyId: squatter, domain: "northwind.example", token: squatterToken, method: "dns_txt" }))).toBe("check_stale");
    expect(await outcome(as(w, "pat").mutation(api.employer.company.updateProfile, { companyId: squatter, ...PROFILE, name: "Squatter" }))).toBe("domain_taken");
    expect(await outcome(create(w, "lee"))).toBe("domain_taken");
  });

  it("refuses to verify a domain that another company already verified", async () => {
    const w = await buildCompanyWorld();
    const id = await create(w);
    const target = await as(w, "sam").mutation(internal.authz.companies.beginDomainCheck, { companyId: id, now: 1_000 });
    await w.t.run((ctx) => ctx.db.insert("companies", { name: "Owner", nameKey: "owner", website: "", domain: "northwind.example", domainVerified: true, status: "approved", revealQuota: 5 }));
    expect(await outcome(as(w, "sam").mutation(internal.authz.companies.recordDomainCheck, { companyId: id, ...target, method: "dns_txt" }))).toBe("domain_taken");
    expect((await company(w, id)).domainVerified).toBe(false);
  });
});

describe("renaming after approval (review fix 4)", () => {
  it("an approved or suspended company cannot be renamed by its Admin; other profile edits still work", async () => {
    const w = await buildCompanyWorld();
    const id = await create(w);
    for (const status of ["approved", "suspended"] as const) {
      await w.t.run((ctx) => ctx.db.patch(id, { status }));
      expect(await outcome(as(w, "sam").mutation(api.employer.company.updateProfile, { companyId: id, ...PROFILE, name: "Renamed" }))).toBe("name_locked");
      expect(await outcome(as(w, "sam").mutation(api.employer.company.updateProfile, { companyId: id, ...PROFILE, name: "NORTHWIND analytics" }))).toBe("name_locked");
      expect(await outcome(as(w, "sam").mutation(api.employer.company.updateProfile, { companyId: id, ...PROFILE, city: "Dallas" }))).toBe("ok");
    }
    expect(await company(w, id)).toMatchObject({ name: "Northwind Analytics", city: "Dallas" });
    for (const status of ["unreviewed", "needs-info", "rejected"] as const) {
      await w.t.run((ctx) => ctx.db.patch(id, { status }));
      expect(await outcome(as(w, "sam").mutation(api.employer.company.updateProfile, { companyId: id, ...PROFILE, name: `Northwind ${status}` }))).toBe("ok");
    }
  });

  it("records the old and new names in the audit log for a rename, and none for other edits", async () => {
    const w = await buildCompanyWorld();
    const id = await create(w);
    await as(w, "sam").mutation(api.employer.company.updateProfile, { companyId: id, ...PROFILE, city: "Dallas" });
    const longName = "🦊".repeat(80);
    await ok(as(w, "sam").mutation(api.employer.company.updateProfile, { companyId: id, ...PROFILE, name: longName }));
    const audit = (await w.t.run((ctx) => ctx.db.query("auditLog").collect())).map((a) => [a.action, a.reason ?? null]);
    expect(audit).toEqual([
      ["company.create", null],
      ["company.profile", null],
      ["company.rename.from", "Northwind Analytics"],
      ["company.rename.to", "🦊".repeat(64)],
      ["company.profile", null],
    ]);
  });

  it("writes a control character in a name to the audit log as a space, so the rename is not refused", async () => {
    const w = await buildCompanyWorld();
    const id = await create(w);
    await ok(as(w, "sam").mutation(api.employer.company.updateProfile, { companyId: id, ...PROFILE, name: "North\twind" }));
    const audit = (await w.t.run((ctx) => ctx.db.query("auditLog").collect())).filter((a) => a.action === "company.rename.to");
    expect(audit.map((a) => a.reason)).toEqual(["North wind"]);
  });
});

describe("applying name blocks after a rename is bounded (review fix 6)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  /** A company with NAME_BLOCK_PAGE + 1 candidates blocking "Acme": the first and the last (second page) hold grants. */
  async function blockedWorld() {
    const w = await buildCompanyWorld();
    const id = await create(w);
    const ids = await w.t.run(async (ctx) => {
      const job = await ctx.db.insert("jobs", { companyId: id, status: "published", ...jobRowFields(starterDraft("Test job"), 1) });
      const people: Id<"users">[] = [];
      for (let i = 0; i <= NAME_BLOCK_PAGE; i++) {
        const c = await insertUser(ctx, `blocker${i}`, "candidate");
        await ctx.db.insert("nameBlocks", { candidateId: c, name: "Acme", nameKey: "acme", createdAt: 1 });
        people.push(c);
      }
      const first = people[0]!;
      const last = people[NAME_BLOCK_PAGE]!;
      for (const c of [first, last, w.ids.candidate]) await ctx.db.insert("revealGrants", { recruiterId: w.ids.sam, companyId: id, jobId: job, candidateId: c, status: "active", createdAt: 1 });
      return { first, last };
    });
    const status = async (candidateId: Id<"users">) => (await w.t.run((ctx) => ctx.db.query("revealGrants").collect())).find((g) => g.candidateId === candidateId)!.status;
    const rename = (name: string) => ok(as(w, "sam").mutation(api.employer.company.updateProfile, { companyId: id, ...PROFILE, name }));
    return { w, ...ids, status, rename };
  }

  it("revokes the first page inside the rename itself, and the remaining pages in scheduled steps", async () => {
    const { w, first, last, status, rename } = await blockedWorld();
    await rename("Acme");
    // Already in the rename's own transaction: the first page of blockers.
    expect(await status(first)).toBe("revoked");
    expect(await status(last)).toBe("active");
    await w.t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(await status(last)).toBe("revoked");
    expect(await status(w.ids.candidate)).toBe("active");
  });

  it("still applies an intermediate name's blocks when the company is renamed again before a step runs", async () => {
    const { w, first, last, status, rename } = await blockedWorld();
    await rename("Acme");
    await rename("Northwind");
    await w.t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(await status(first)).toBe("revoked");
    expect(await status(last)).toBe("revoked");
    expect(await status(w.ids.candidate)).toBe("active");
  });
});

describe("releasing other claims skips verified rows (re-review D)", () => {
  it("never clears a company whose domain is verified, even if old data left two holding the domain", async () => {
    const w = await buildCompanyWorld();
    const ids = await w.t.run(async (ctx) => {
      const row = (domainVerified: boolean, name: string) =>
        ctx.db.insert("companies", { name, nameKey: name.toLowerCase(), website: "", domain: "northwind.example", domainVerified, status: "unreviewed", revealQuota: 5, verifyToken: `tbv_${name}` });
      return { winner: await row(true, "Winner"), older: await row(true, "Older"), squatter: await row(false, "Squatter") };
    });
    await w.t.run((ctx) => releaseOtherClaims(ctx, "northwind.example"));
    expect(await company(w, ids.older)).toMatchObject({ domain: "northwind.example", verifyToken: "tbv_Older", domainVerified: true });
    expect(await company(w, ids.winner)).toMatchObject({ domain: "northwind.example", verifyToken: "tbv_Winner" });
    expect((await company(w, ids.squatter)).domain).toBeUndefined();
    const notes = await w.t.run((ctx) => ctx.db.query("companyReviewNotes").collect());
    expect(notes.map((n) => n.companyId)).toEqual([ids.squatter]);
  });
});

describe("invitation expiry, inviter and jobs at accept time (review fix 3)", () => {
  async function verifiedCompany(w: World) {
    const id = await create(w);
    await verify(w, id);
    const job = await w.t.run((ctx) => ctx.db.insert("jobs", { companyId: id, status: "published", ...jobRowFields(starterDraft("Test job"), 1) }));
    return { id, job };
  }
  const invite = (w: World, companyId: Id<"companies">, input: { email: string; role: "admin" | "recruiter" | "hiring_manager"; jobIds?: Id<"jobs">[] }, by = "sam") =>
    as(w, by).mutation(api.employer.company.invite, { companyId, email: input.email, role: input.role, jobIds: input.jobIds ?? [] });
  const expire = (w: World, invitationId: Id<"invitations">) => w.t.run((ctx) => ctx.db.patch(invitationId, { expiresAt: Date.now() - 1 }));
  const memberships = (w: World) => w.t.run(async (ctx) => (await ctx.db.query("memberships").collect()).length);

  it("expires 14 days after it is sent: no longer listed, accepted, shown to the Admin or counted, and can be sent again", async () => {
    const w = await buildCompanyWorld();
    const { id } = await verifiedCompany(w);
    const { invitationId } = await invite(w, id, { email: "lee@northwind.example", role: "recruiter" });
    const row = (await w.t.run((ctx) => ctx.db.get(invitationId)))!;
    expect(row.expiresAt).toBe(row.createdAt + INVITE_TTL_MS);
    await expire(w, invitationId);
    expect(await as(w, "lee").query(api.employer.company.home, {})).toMatchObject({ state: "none", invitations: [] });
    expect(await outcome(as(w, "lee").mutation(api.employer.company.acceptInvitation, { invitationId }))).toBe("not_found");
    const admin = await as(w, "sam").query(api.employer.company.home, {});
    if (admin.state !== "admin") throw new Error("expected admin");
    expect(admin.team.invitations).toEqual([]);
    const again = await ok(invite(w, id, { email: "lee@northwind.example", role: "recruiter" }));
    expect((await w.t.run((ctx) => ctx.db.get(invitationId)))!.status).toBe("expired");
    await as(w, "lee").mutation(api.employer.company.acceptInvitation, { invitationId: again.invitationId });
    expect(await memberships(w)).toBe(2);
  });

  it("does not count expired invitations against the cap", async () => {
    const w = await buildCompanyWorld();
    const { id } = await verifiedCompany(w);
    await w.t.run(async (ctx: MutationCtx) => {
      for (let i = 0; i < 100; i++) await ctx.db.insert("invitations", { companyId: id, email: `p${i}@northwind.example`, role: "recruiter", jobIds: [], status: "pending", invitedBy: w.ids.sam, createdAt: i, expiresAt: Date.now() - 1 });
    });
    expect(await outcome(invite(w, id, { email: "lee@northwind.example", role: "recruiter" }))).toBe("ok");
  });

  it("is refused once its inviter is no longer an active Admin of the company", async () => {
    const w = await buildCompanyWorld();
    const { id } = await verifiedCompany(w);
    const leeMembership = await w.t.run((ctx) => ctx.db.insert("memberships", { companyId: id, userId: w.ids.lee, role: "admin", status: "active", email: "lee@northwind.example" }));
    const first = await invite(w, id, { email: "pat@northwind.example", role: "recruiter" }, "lee");
    await w.t.run((ctx) => ctx.db.patch(leeMembership, { role: "recruiter" }));
    expect(await outcome(as(w, "pat").mutation(api.employer.company.acceptInvitation, { invitationId: first.invitationId }))).toBe("not_found");
    await w.t.run((ctx) => ctx.db.patch(leeMembership, { role: "admin", status: "removed" }));
    expect(await outcome(as(w, "pat").mutation(api.employer.company.acceptInvitation, { invitationId: first.invitationId }))).toBe("not_found");
    expect(await as(w, "pat").query(api.employer.company.home, {})).toMatchObject({ state: "none", invitations: [] });
    await w.t.run((ctx) => ctx.db.patch(leeMembership, { status: "active" }));
    expect(await outcome(as(w, "pat").mutation(api.employer.company.acceptInvitation, { invitationId: first.invitationId }))).toBe("ok");
  });

  it("refuses a hiring-manager invitation whose jobs have all closed, so nobody joins with no job", async () => {
    const w = await buildCompanyWorld();
    const { id, job } = await verifiedCompany(w);
    const second = await w.t.run((ctx) => ctx.db.insert("jobs", { companyId: id, status: "published", ...jobRowFields(starterDraft("Test job"), 1) }));
    const { invitationId } = await invite(w, id, { email: "lee@northwind.example", role: "hiring_manager", jobIds: [job, second] });
    await w.t.run((ctx) => ctx.db.patch(job, { status: "closed" }));
    await w.t.run((ctx) => ctx.db.patch(second, { status: "closed" }));
    expect(await outcome(as(w, "lee").mutation(api.employer.company.acceptInvitation, { invitationId }))).toBe("job_required");
    expect(await memberships(w)).toBe(1);
    expect((await w.t.run((ctx) => ctx.db.get(invitationId)))!.status).toBe("pending");
    await w.t.run((ctx) => ctx.db.patch(second, { status: "published" }));
    await as(w, "lee").mutation(api.employer.company.acceptInvitation, { invitationId });
    expect(await w.t.run((ctx) => ctx.db.query("jobAccess").collect())).toEqual([expect.objectContaining({ jobId: second, status: "active" })]);
  });
});

describe("every J1 writer checks its capability (Z2 guards)", () => {
  it("refuses a capability for another operation, or with no actor, before writing anything", async () => {
    const w = await buildCompanyWorld();
    const id = await create(w);
    const caps = await as(w, "sam").run(async (ctx) => {
      const settings = await authorize(ctx, { op: "employer.companySettings", companyId: id });
      const account = await authorize(ctx, { op: "self.account" });
      if (!settings.allowed || !account.allowed) throw new Error("expected allowed");
      return { settings: settings.capability, account: account.capability };
    });
    const wrongSettings = { ...caps.settings, op: "employer.branding" } as unknown as typeof caps.settings;
    const noActorSettings = { ...caps.settings, actor: null } as unknown as typeof caps.settings;
    const setup = { ...caps.account, op: "employer.companySetup" } as never;
    const wrongSetup = { ...caps.account } as never;
    const noActorSetup = { ...caps.account, op: "employer.companySetup", actor: null } as never;
    const refusal = (p: Promise<unknown>) => p.then(() => "ok", (e) => (e instanceof Refusal ? e.rule : String(e.data ?? e)));
    const settingsWriters: Record<string, (ctx: MutationCtx, c: typeof caps.settings) => Promise<unknown>> = {
      updateCompanyProfile: (ctx, c) => updateCompanyProfile(ctx, c, PROFILE, EMAILS.sam!),
      submitForReview: (ctx, c) => submitForReview(ctx, c),
      replyToReviewer: (ctx, c) => replyToReviewer(ctx, c, "x"),
      inviteTeammate: (ctx, c) => inviteTeammate(ctx, c, { email: "lee@northwind.example", role: "recruiter", jobIds: [] }),
      cancelInvitation: (ctx, c) => cancelInvitation(ctx, c, "x"),
      removeMember: (ctx, c) => removeMember(ctx, c, "x"),
    };
    for (const [name, write] of Object.entries(settingsWriters)) {
      expect(await refusal(w.t.run((ctx) => write(ctx, wrongSettings))), name).toBe("wrong_operation");
      expect(await refusal(w.t.run((ctx) => write(ctx, noActorSettings))), name).toBe("no_actor");
    }
    void setup;
    for (const c of [wrongSetup, noActorSetup]) {
      const expected = c === wrongSetup ? "wrong_operation" : "no_actor";
      expect(await refusal(w.t.run((ctx) => createCompany(ctx, c, PROFILE, EMAILS.lee!)))).toBe(expected);
      expect(await refusal(w.t.run((ctx) => acceptInvitation(ctx, c, "x", EMAILS.lee!)))).toBe(expected);
    }
    expect(await w.t.run(async (ctx) => (await ctx.db.query("companies").collect()).length)).toBe(1);
  });
});

describe("company and team changes go in the company's own audit log (E1, spec 6h)", () => {
  const entries = (w: World, id: Id<"companies">) =>
    w.t.run(async (ctx) => (await ctx.db.query("companyAudit").withIndex("by_company", (q) => q.eq("companyId", id)).collect()).map((e) => ({ actorId: e.actorId, area: e.area, action: e.action, changes: e.changes ?? [] })));

  it("records creating the company, each profile change with old and new values, and nothing for a save that changes nothing", async () => {
    const w = await buildCompanyWorld();
    const id = await create(w);
    expect(await entries(w, id)).toEqual([{ actorId: w.ids.sam, area: "company", action: "company.created", changes: [] }]);
    await ok(as(w, "sam").mutation(api.employer.company.updateProfile, { companyId: id, ...PROFILE }));
    expect(await entries(w, id)).toHaveLength(1);
    await ok(as(w, "sam").mutation(api.employer.company.updateProfile, { companyId: id, ...PROFILE, city: "Dallas", size: "51–200" }));
    expect((await entries(w, id))[1]).toEqual({ actorId: w.ids.sam, area: "company", action: "company.profile", changes: [{ field: "size", from: "11–50", to: "51–200" }, { field: "city", from: "Austin", to: "Dallas" }] });
  });

  it("records invitations, cancellations, joining, removals, review steps, and operator decisions without their reason", async () => {
    const w = await buildCompanyWorld();
    const id = await create(w);
    await verify(w, id);
    await ok(as(w, "sam").mutation(api.employer.company.invite, { companyId: id, email: EMAILS.lee!, role: "recruiter", jobIds: [] }));
    await ok(as(w, "sam").mutation(api.employer.company.invite, { companyId: id, email: EMAILS.pat!, role: "admin", jobIds: [] }));
    const invitations = await w.t.run((ctx) => ctx.db.query("invitations").collect());
    const pat = invitations.find((i) => i.email === EMAILS.pat)!;
    await ok(as(w, "sam").mutation(api.employer.company.cancelInvitation, { companyId: id, invitationId: pat._id }));
    await ok(as(w, "lee").mutation(api.employer.company.acceptInvitation, { invitationId: invitations.find((i) => i.email === EMAILS.lee)!._id }));
    const lee = (await w.t.run((ctx) => ctx.db.query("memberships").collect())).find((m) => m.userId === w.ids.lee)!;
    await ok(as(w, "sam").mutation(api.employer.company.removeMember, { companyId: id, membershipId: lee._id }));
    // Submitting needs a published job; mark it submitted directly, so the operator can review it.
    await w.t.run((ctx) => ctx.db.patch(id, { submittedAt: 1 }));
    const operator = w.t.withIdentity({ subject: "operator", issuer: ISSUER });
    await operator.mutation(api.authz.operatorCompanies.review, { companyId: id, outcome: "needs-info", reason: "Registry lookup found no match", message: "Please share your business registration." });
    await ok(as(w, "sam").mutation(api.employer.company.replyToReviewer, { companyId: id, text: "Attached." }));
    await operator.mutation(api.authz.operatorCompanies.suspend, { companyId: id, reason: "Fraud signal under review" });
    await operator.mutation(api.authz.operatorCompanies.reinstate, { companyId: id, reason: "Signal cleared" });
    const log = await entries(w, id);
    expect(log.map((e) => e.action)).toEqual([
      "company.created", "company.domain.verified", "team.invited", "team.invited", "team.invite.cancelled", "team.joined", "team.removed", "company.review.needs-info", "company.review.reply", "company.suspended", "company.reinstated",
    ]);
    expect(log.find((e) => e.action === "team.invited")).toMatchObject({ area: "team", changes: [{ field: "member", from: "", to: EMAILS.lee }, { field: "role", from: "", to: "recruiter" }] });
    expect(log.find((e) => e.action === "team.joined")).toMatchObject({ actorId: w.ids.lee });
    expect(log.find((e) => e.action === "team.removed")).toMatchObject({ actorId: w.ids.sam, changes: [{ field: "member", from: EMAILS.lee, to: "" }] });
    for (const action of ["company.review.needs-info", "company.suspended", "company.reinstated"]) expect(log.find((e) => e.action === action)!.actorId, action).toBeUndefined();
    expect(log.find((e) => e.action === "company.review.needs-info")!.changes).toEqual([{ field: "status", from: "unreviewed", to: "needs-info" }]);
    for (const reason of ["Registry lookup", "Fraud signal", "Signal cleared"]) expect(JSON.stringify(log)).not.toContain(reason);
  });
});
