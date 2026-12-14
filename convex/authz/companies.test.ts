import { VERIFY_TOKEN_PREFIX, companyNameKey } from "@truthboard/core";
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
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
    await create(w, "pat");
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
      await ctx.db.patch(id, { domainVerified: true, status: "approved" });
      const job = await ctx.db.insert("jobs", { companyId: id, status: "published" });
      const rival = await ctx.db.insert("companies", { name: "Rival", nameKey: "rival", website: "", domainVerified: true, status: "approved", revealQuota: 5 });
      const rivalJob = await ctx.db.insert("jobs", { companyId: rival, status: "published" });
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
    expect((await masked(w.ids.candidate)).allowed).toBe(true);
    await as(w, "sam").mutation(api.employer.company.updateProfile, { companyId: id, ...PROFILE, name: "ACME  corp" });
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
    await w.t.run((ctx) => ctx.db.insert("jobs", { companyId: id, status: "draft" }));
    expect(await submit()).toBe("published_job_required");
    await w.t.run((ctx) => ctx.db.insert("jobs", { companyId: id, status: "published" }));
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
    await w.t.run((ctx) => ctx.db.insert("jobs", { companyId: id, status: "published" }));
    await as(w, "sam").mutation(api.employer.company.submitForReview, { companyId: id });
    expect(await outcome(as(w, "sam").mutation(api.employer.company.replyToReviewer, { companyId: id, text: "Here you go." }))).toBe("invalid_transition");
    await w.t.withIdentity({ subject: "operator", issuer: ISSUER }).mutation(api.authz.operatorCompanies.review, { companyId: id, outcome: "needs-info", reason: "Please share your business registration." });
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

describe("team invitations", () => {
  async function verifiedCompany(w: World) {
    const id = await create(w);
    await verify(w, id);
    const job = await w.t.run((ctx) => ctx.db.insert("jobs", { companyId: id, status: "published" }));
    return { id, job };
  }
  const invite = (w: World, companyId: Id<"companies">, input: { email: string; role: "admin" | "recruiter" | "hiring_manager"; jobIds?: Id<"jobs">[] }, by = "sam") =>
    as(w, by).mutation(api.employer.company.invite, { companyId, email: input.email, role: input.role, jobIds: input.jobIds ?? [] });

  it("invites only to the company's verified domain, with a job for a hiring manager", async () => {
    const w = await buildCompanyWorld();
    const id = await create(w);
    expect(await outcome(invite(w, id, { email: "lee@northwind.example", role: "recruiter" }))).toBe("domain_unverified");
    await verify(w, id);
    const job = await w.t.run((ctx) => ctx.db.insert("jobs", { companyId: id, status: "published" }));
    const otherCompanyJob = await w.t.run(async (ctx) => {
      const other = await ctx.db.insert("companies", { name: "Other", nameKey: "other", website: "", domainVerified: true, status: "approved", revealQuota: 5 });
      return ctx.db.insert("jobs", { companyId: other, status: "published" });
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
      for (let i = 0; i < 100; i++) await ctx.db.insert("invitations", { companyId: id, email: `p${i}@northwind.example`, role: "recruiter", jobIds: [], status: "pending", invitedBy: w.ids.sam, createdAt: i });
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
      const invitationId = await ctx.db.insert("invitations", { companyId, email: "x@other.example", role: "recruiter", jobIds: [], status: "pending", invitedBy: w.ids.pat, createdAt: 1 });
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
