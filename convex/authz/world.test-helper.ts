import { CONSENT_VERSION } from "@truthboard/core";
import { convexTest } from "convex-test";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { STAND_IN_ISSUER } from "../identity/authProviders";
import schema from "../schema";
import { modules } from "../test.setup";
import { jobRowFields, starterDraft } from "./employerJobs";

// Test identities come from the stand-in provider (enabled for tests in convex/vitest.config.mts).
export const ISSUER = STAND_IN_ISSUER;
/**
 * A stand-in token's claims for `name`. (AC1) It names a sign-in session, `sess_<name>`, which `insertUser` records for an
 * employer account, as signing in does: an employer session Truthboard has no record of is refused.
 */
export const who = (name: string) => ({ subject: name, issuer: ISSUER, sid: sessionIdOf(name), sat: Math.floor(Date.now() / 1000) - 1 });
export const sessionIdOf = (name: string) => `sess_${name}`;
export const tokenOf = (name: string) => `${ISSUER}|${name}`;

/** A user with a stand-in sign-in identity linked to it, as role choice creates them. */
export async function insertUser(ctx: MutationCtx, name: string, role: "candidate" | "recruiter" | "operator", createdAt = 1): Promise<Id<"users">> {
  const userId = await ctx.db.insert("users", { role, createdAt });
  await ctx.db.insert("identities", { provider: "stand-in", subject: name, tokenIdentifier: tokenOf(name), userId, createdAt });
  if (role === "recruiter") await recordSession(ctx, name, userId);
  return userId;
}

/** (AC1) Records the employer session `who(name)` names, started now, as signing in does. */
export async function recordSession(ctx: MutationCtx, name: string, userId: Id<"users">, startedAt = Date.now()): Promise<Id<"signInSessions">> {
  return await ctx.db.insert("signInSessions", { provider: "stand-in", sessionId: sessionIdOf(name), userId, startedAt, device: "Chrome on macOS", createdAt: startedAt });
}

/** (AC1) Restarts every recorded session now: for tests that move the clock past the session length on purpose. */
export async function restartSessions(ctx: MutationCtx): Promise<void> {
  const now = Date.now();
  for (const row of await ctx.db.query("signInSessions").collect()) await ctx.db.patch(row._id, { startedAt: now });
}

/** The current consent with every point on: what an onboarded candidate has accepted (C4). */
export const CONSENT_IN_FORCE = { version: CONSENT_VERSION, acceptedAt: 1, points: { age: true, score: true, reveal: true, human: true } };

/** A small world: one approved, verified company with a published job; a recruiter member; a visible, onboarded (consent in force, rights attested), eligible candidate. */
export async function buildWorld() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const user = (name: string, role: "candidate" | "recruiter" | "operator") => insertUser(ctx, name, role);
    const recruiter = await user("recruiter", "recruiter");
    const viewer = await user("viewer", "recruiter");
    const outsider = await user("outsider", "recruiter");
    const candidate = await user("candidate", "candidate");
    const otherCandidate = await user("candidate2", "candidate");
    const operator = await user("operator", "operator");
    const company = await ctx.db.insert("companies", { name: "Acme", nameKey: "acme", website: "https://acme.example", domainVerified: true, status: "approved", revealQuota: 5, submittedAt: 1 });
    const otherCompany = await ctx.db.insert("companies", { name: "Other", nameKey: "other", website: "https://other.example", domainVerified: true, status: "approved", revealQuota: 5, submittedAt: 1 });
    await ctx.db.insert("memberships", { companyId: company, userId: recruiter, role: "recruiter", status: "active" });
    await ctx.db.insert("memberships", { companyId: company, userId: viewer, role: "viewer", status: "active" });
    await ctx.db.insert("memberships", { companyId: otherCompany, userId: outsider, role: "admin", status: "active" });
    const job = await ctx.db.insert("jobs", { companyId: company, status: "published", ...jobRowFields(starterDraft("Test job"), 1) });
    const otherJob = await ctx.db.insert("jobs", { companyId: otherCompany, status: "published", ...jobRowFields(starterDraft("Test job"), 1) });
    for (const c of [candidate, otherCandidate]) {
      await ctx.db.insert("candidateSettings", { userId: c, visible: true, deleted: false, consent: CONSENT_IN_FORCE, rightsAttestedAt: 1 });
      await ctx.db.insert("eligibilityDecisions", { candidateId: c, jobId: job, outcome: "allow", version: "test-1" });
    }
    return { recruiter, viewer, outsider, candidate, otherCandidate, operator, company, otherCompany, job, otherJob };
  });
  return { t, ids };
}

/**
 * (Z1) The small world plus the rev 8 roles on the same company: an Admin, a hiring manager assigned to the job, one
 * who is not, and an interview round of the job. No share, grant or round assignment exists yet: tests add the ones
 * they need, so every allow is earned.
 */
export async function buildRolesWorld() {
  const w = await buildWorld();
  const more = await w.t.run(async (ctx) => {
    const { company, job, otherCompany } = w.ids;
    const admin = await insertUser(ctx, "admin", "recruiter");
    const manager = await insertUser(ctx, "manager", "recruiter");
    const unassigned = await insertUser(ctx, "unassigned", "recruiter");
    const otherManager = await insertUser(ctx, "otherManager", "recruiter");
    await ctx.db.insert("memberships", { companyId: company, userId: admin, role: "admin", status: "active" });
    await ctx.db.insert("memberships", { companyId: company, userId: manager, role: "hiring_manager", status: "active" });
    await ctx.db.insert("memberships", { companyId: company, userId: unassigned, role: "hiring_manager", status: "active" });
    await ctx.db.insert("memberships", { companyId: otherCompany, userId: otherManager, role: "hiring_manager", status: "active" });
    await ctx.db.insert("jobAccess", { companyId: company, jobId: job, userId: manager, status: "active" });
    const round = await ctx.db.insert("interviewRounds", { companyId: company, jobId: job, interviewerIds: [] });
    const otherRound = await ctx.db.insert("interviewRounds", { companyId: otherCompany, jobId: w.ids.otherJob, interviewerIds: [] });
    return { admin, manager, unassigned, otherManager, round, otherRound };
  });
  return { t: w.t, ids: { ...w.ids, ...more } };
}

export type RolesWorld = Awaited<ReturnType<typeof buildRolesWorld>>;

/** Share the candidate with a hiring manager for the job, as `sharedBy` (default: the recruiter). */
export async function share(w: RolesWorld, opts: { manager?: Id<"users">; candidate?: Id<"users">; sharedBy?: Id<"users">; status?: "active" | "ended" } = {}) {
  return w.t.run((ctx) =>
    ctx.db.insert("shares", {
      companyId: w.ids.company,
      jobId: w.ids.job,
      candidateId: opts.candidate ?? w.ids.candidate,
      hiringManagerId: opts.manager ?? w.ids.manager,
      sharedById: opts.sharedBy ?? w.ids.recruiter,
      status: opts.status ?? "active",
      createdAt: 1,
    }),
  );
}

/** An active (or revoked) reveal grant for `recruiterId` on the job for the candidate. */
export async function grant(w: RolesWorld, recruiterId: Id<"users">, opts: { candidate?: Id<"users">; status?: "active" | "revoked" } = {}) {
  return w.t.run((ctx) =>
    ctx.db.insert("revealGrants", {
      recruiterId,
      companyId: w.ids.company,
      jobId: w.ids.job,
      candidateId: opts.candidate ?? w.ids.candidate,
      status: opts.status ?? "active",
      createdAt: 1,
    }),
  );
}

/** Assign people to the job's interview round. */
export async function assignRound(w: RolesWorld, ...interviewers: Id<"users">[]) {
  await w.t.run((ctx) => ctx.db.patch(w.ids.round, { interviewerIds: interviewers }));
}

/** Change one person's membership in the company. */
export async function setMembership(w: RolesWorld, userId: Id<"users">, patch: { role?: "admin" | "recruiter" | "hiring_manager" | "viewer"; status?: "active" | "removed" }) {
  await w.t.run(async (ctx) => {
    const m = (await ctx.db.query("memberships").collect()).find((row) => row.userId === userId && row.companyId === w.ids.company)!;
    await ctx.db.patch(m._id, patch);
  });
}
