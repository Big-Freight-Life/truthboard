import { CONSENT_POINTS, CONSENT_VERSION, INVITE_TTL_MS, claimHash, companyNameKey } from "@truthboard/core";
import { ConvexError, v } from "convex/values";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { internalMutation } from "../_generated/server";
import { inputsHashFor, viewHashFor } from "../candidate/hashes";
import { assertStandInAllowed, realIssuerConfigured, STAND_IN_ISSUER } from "../identity/authProviders";
import { findLink } from "../identity/resolveSession";
import { clearRatingsForE2e, pauseRatingsForE2e } from "./aiRatings";
import { clearAgentForE2e } from "./agent";
import { clearJudgmentForE2e } from "./judgment";
import { jobRowFields, starterDraft } from "./employerJobs";
import { endMaintenanceForE2e, resetToMultipleForE2e } from "./instance";
import { appendAccess } from "./logs";
import { isLoopbackUrl } from "./loopback";

/**
 * Test fixtures for the end-to-end suite only: an internal mutation (no browser can call it; only the Convex CLI with
 * admin rights can), and it refuses to run unless the deployment explicitly opts in with TRUTHBOARD_E2E_SEED=1 and is
 * not beside a real identity provider's issuer. It stands in for the receipt proposer (T1) so the candidate UI can be
 * exercised. The seeded candidate is a stand-in identity like any other: found or created through its `identities` link
 * (provider "stand-in" and the subject), exactly as the session resolves it.
 */

const TEXTS = [
  "Built a retrieval pipeline that cut answer latency from 4s to 1.2s.",
  "Wrote an evaluation harness covering 300 labelled questions.",
  "Reduced hallucinated citations by adding a source-grounding check.",
  "Shipped the feature behind a flag and monitored error rates for a week.",
];

export { isLoopbackUrl } from "./loopback";

/** The stand-in user for this subject: the one its identity link names, or a new candidate with a new link. */
async function seededUser(ctx: MutationCtx, subject: string, role: "candidate" | "recruiter" | "operator" = "candidate"): Promise<Id<"users">> {
  const link = await findLink(ctx, "stand-in", subject);
  if (link) {
    const user = await ctx.db.get(link.userId);
    if (!user) throw new Error("the seeded identity has no user; reset the local deployment");
    if (user.role !== role) throw new Error("the seeded identity has another role; use another subject");
    return link.userId;
  }
  const now = Date.now();
  const userId = await ctx.db.insert("users", { role, createdAt: now });
  await ctx.db.insert("identities", { provider: "stand-in", subject, tokenIdentifier: `${STAND_IN_ISSUER}|${subject}`, userId, createdAt: now });
  return userId;
}

/**
 * C4 account state, reset on every seed: blocks, requests, notification choices and consent history removed. An
 * onboarded candidate gets a profile, the current consent with every point on and rights attested; a new one (the
 * `new` scenario) has none of them, so the app sends them to onboarding.
 */
async function resetAccount(ctx: MutationCtx, userId: Id<"users">, onboarded: boolean) {
  for (const row of await ctx.db.query("notificationPrefs").withIndex("by_user", (q) => q.eq("userId", userId)).collect()) await ctx.db.delete(row._id);
  for (const table of ["blocks", "consentHistory", "candidateRequests"] as const) {
    for (const row of await ctx.db.query(table).withIndex("by_candidate", (q) => q.eq("candidateId", userId)).collect()) await ctx.db.delete(row._id);
  }
  for (const row of await ctx.db.query("nameBlocks").withIndex("by_candidate_key", (q) => q.eq("candidateId", userId)).collect()) await ctx.db.delete(row._id);
  // I1: the candidate's invites.
  for (const row of await ctx.db.query("candidateInvites").withIndex("by_candidate_job", (q) => q.eq("candidateId", userId)).collect()) await ctx.db.delete(row._id);
  for (const row of await ctx.db.query("candidateProfiles").withIndex("by_user", (q) => q.eq("userId", userId)).collect()) await ctx.db.delete(row._id);
  const settings = await ctx.db.query("candidateSettings").withIndex("by_user", (q) => q.eq("userId", userId)).first();
  const now = Date.now();
  const account = onboarded
    ? { consent: { version: CONSENT_VERSION, acceptedAt: now, points: Object.fromEntries(CONSENT_POINTS.map((p) => [p, true])) as Record<(typeof CONSENT_POINTS)[number], boolean> }, rightsAttestedAt: now }
    : { consent: undefined, rightsAttestedAt: undefined };
  if (settings) await ctx.db.patch(settings._id, { visible: true, deleted: false, ...account });
  else await ctx.db.insert("candidateSettings", { userId, visible: true, deleted: false, ...account });
  if (onboarded) {
    await ctx.db.insert("candidateProfiles", { userId, name: "Sam Rivera", linkedinUrl: "https://www.linkedin.com/in/sam-rivera", bio: "Builds evaluation tooling.", updatedAt: now });
  }
}

const SEED_COMPANY = "Northwind Analytics";

/** An access-log entry from a seeded company, so the activity page has a company to show and block. */
async function seedAccess(ctx: MutationCtx, candidateId: Id<"users">) {
  // (SC1) Through C4's name-key index, not a scan of every company.
  const sameKey = await ctx.db.query("companies").withIndex("by_name_key", (q) => q.eq("nameKey", companyNameKey(SEED_COMPANY))).collect();
  const existing = sameKey.find((c) => c.name === SEED_COMPANY);
  const companyId = existing?._id ?? (await ctx.db.insert("companies", { name: SEED_COMPANY, nameKey: companyNameKey(SEED_COMPANY), website: "https://northwind.example", domainVerified: true, status: "approved", revealQuota: 5 }));
  const actorId = await ctx.db.insert("users", { role: "recruiter", createdAt: Date.now() });
  await appendAccess(ctx, { candidateId, actorId, companyId, kind: "evidence-read" });
}

/** The guards every seeding mutation runs first: opted in, local, and no real issuer beside the stand-in. */
function assertSeedingAllowed() {
  if (process.env.TRUTHBOARD_E2E_SEED !== "1") throw new Error("e2e seeding is not enabled on this deployment");
  // Fail closed: only a local deployment (loopback cloud URL) with no real issuer, where the stand-in is allowed.
  if (realIssuerConfigured(process.env)) throw new Error("refusing to seed beside a real issuer");
  assertStandInAllowed(process.env);
  if (!isLoopbackUrl(process.env.CONVEX_CLOUD_URL)) throw new Error("refusing to seed a non-local deployment");
}

export const seedCandidate = internalMutation({
  args: { subject: v.string(), scenario: v.union(v.literal("default"), v.literal("full"), v.literal("empty"), v.literal("new"), v.literal("activity")) },
  handler: async (ctx, { subject, scenario }) => {
    assertSeedingAllowed();
    const userId = await seededUser(ctx, subject);
    await resetAccount(ctx, userId, scenario !== "new");
    // Start clean every time so each test begins from a known state.
    for (const table of ["receipts", "excerpts", "sources"] as const) {
      for (const row of await ctx.db.query(table).withIndex("by_candidate", (q) => q.eq("candidateId", userId)).collect()) await ctx.db.delete(row._id);
    }
    if (scenario === "activity") await seedAccess(ctx, userId);
    if (scenario === "empty" || scenario === "new" || scenario === "activity") return { userId, receipts: 0 };
    const now = Date.now();
    const sourceId = await ctx.db.insert("sources", { candidateId: userId, kind: "link", status: "ingested", url: "https://example.test/portfolio", snapshotHash: "seed-snapshot", createdAt: now });
    const excerptIds: Id<"excerpts">[] = [];
    for (let i = 0; i < TEXTS.length; i++) {
      excerptIds.push(await ctx.db.insert("excerpts", { candidateId: userId, sourceId, text: TEXTS[i]!, location: `p${i + 1}`, snapshotHash: `seed-excerpt-${i}`, dateCandidates: [], effectiveDate: null, createdAt: now }));
    }
    const make = async (index: number, state: "suggested" | "approved") => {
      const excerpt = (await ctx.db.get(excerptIds[index % excerptIds.length]!))!;
      const claim = `Seeded claim ${index + 1}: ${TEXTS[index % TEXTS.length]!.slice(0, 40)}`;
      const inputsHash = await inputsHashFor([excerpt]);
      const viewHash = await viewHashFor(claim, [excerpt]);
      const receiptId = await ctx.db.insert("receipts", { candidateId: userId, sourceId, excerptIds: [excerpt._id], version: 1, state, claim, viewHash, inputsHash, validation: null, createdAt: now, updatedAt: now });
      await ctx.db.patch(receiptId, { validation: { receiptId, receiptVersion: 1, claimHash: claimHash(claim), inputsHash } });
    };
    if (scenario === "full") {
      for (let i = 0; i < 12; i++) await make(i, "approved");
      await make(12, "suggested");
      return { userId, receipts: 13 };
    }
    await make(0, "approved");
    for (let i = 1; i <= 3; i++) await make(i, "suggested");
    return { userId, receipts: 4 };
  },
});

// ---- J1: company fixtures. Each scenario owns its own domain, so parallel tests never share a company. ----

/** Removes a company this seed made earlier for `domain`, with everything attached to it (local deployment only). */
async function removeCompanyFor(ctx: MutationCtx, domain: string) {
  for (const company of await ctx.db.query("companies").withIndex("by_domain", (q) => q.eq("domain", domain)).collect()) {
    for (const row of await ctx.db.query("memberships").withIndex("by_company_user", (q) => q.eq("companyId", company._id)).collect()) await ctx.db.delete(row._id);
    for (const row of await ctx.db.query("invitations").withIndex("by_company_status", (q) => q.eq("companyId", company._id)).collect()) await ctx.db.delete(row._id);
    for (const row of await ctx.db.query("companyReviewNotes").withIndex("by_company", (q) => q.eq("companyId", company._id)).collect()) await ctx.db.delete(row._id);
    // E1: the company's settings and its own audit log.
    for (const row of await ctx.db.query("companySettings").withIndex("by_company", (q) => q.eq("companyId", company._id)).collect()) await ctx.db.delete(row._id);
    for (const row of await ctx.db.query("companyAudit").withIndex("by_company", (q) => q.eq("companyId", company._id)).collect()) await ctx.db.delete(row._id);
    // AC1: the company's security policy, exports and closures.
    for (const row of await ctx.db.query("securityPolicies").withIndex("by_company", (q) => q.eq("companyId", company._id)).collect()) await ctx.db.delete(row._id);
    for (const row of await ctx.db.query("companyExports").withIndex("by_company", (q) => q.eq("companyId", company._id)).collect()) await ctx.db.delete(row._id);
    for (const row of await ctx.db.query("companyClosures").withIndex("by_company", (q) => q.eq("companyId", company._id)).collect()) await ctx.db.delete(row._id);
    // Q1: the company's job requests and their history.
    for (const row of await ctx.db.query("jobRequests").withIndex("by_company_author_updated", (q) => q.eq("companyId", company._id)).collect()) {
      for (const h of await ctx.db.query("jobRequestHistory").withIndex("by_request", (q) => q.eq("requestId", row._id)).collect()) await ctx.db.delete(h._id);
      await ctx.db.delete(row._id);
    }
    for (const job of await ctx.db.query("jobs").withIndex("by_company", (q) => q.eq("companyId", company._id)).collect()) {
      for (const row of await ctx.db.query("jobAccess").withIndex("by_job_user", (q) => q.eq("jobId", job._id)).collect()) await ctx.db.delete(row._id);
      for (const row of await ctx.db.query("jobVersions").withIndex("by_job", (q) => q.eq("jobId", job._id)).collect()) await ctx.db.delete(row._id);
      // I1: the job's invite links and the candidates' invites for it.
      for (const row of await ctx.db.query("inviteLinks").withIndex("by_job", (q) => q.eq("jobId", job._id)).collect()) await ctx.db.delete(row._id);
      for (const row of await ctx.db.query("candidateInvites").withIndex("by_job_shared", (q) => q.eq("jobId", job._id)).collect()) await ctx.db.delete(row._id);
      await ctx.db.delete(job._id);
    }
    await ctx.db.delete(company._id);
  }
}

/** (AC1) Clears the user's name, recorded sign-in methods and security log. Their sessions are left alone. */
async function resetAccountSecurity(ctx: MutationCtx, userId: Id<"users">) {
  for (const row of await ctx.db.query("accountProfiles").withIndex("by_user", (q) => q.eq("userId", userId)).take(10)) await ctx.db.delete(row._id);
  for (const row of await ctx.db.query("signInMethods").withIndex("by_user", (q) => q.eq("userId", userId)).take(10)) await ctx.db.delete(row._id);
  for (const row of await ctx.db.query("securityLog").withIndex("by_user", (q) => q.eq("userId", userId)).take(500)) await ctx.db.delete(row._id);
}

/** Ends every membership the user holds, so they start as a newcomer. */
async function leaveCompanies(ctx: MutationCtx, userId: Id<"users">) {
  for (const row of await ctx.db.query("memberships").withIndex("by_user", (q) => q.eq("userId", userId)).collect()) await ctx.db.delete(row._id);
}

const FIXTURE_COMPANY = { website: "https://larkspur.example", industry: "Technology", size: "51–200", city: "Austin", state: "TX" };

/**
 * A recruiter's company state for the J1 tests:
 * - `newcomer`: no company and nothing pending; any company an earlier run created at `domain` is removed.
 * - `admin`: Admin of a verified, unsubmitted company at `domain`, with a published and a draft job, a teammate and a
 *   pending invitation.
 * - `needs-info`: as `admin`, submitted, and the operator asked a question.
 * - `invitee`: no company, and an Admin's pending invitation for `email` at a verified company at `domain`.
 * - `unverified`: Admin of a company at `domain` whose domain is not verified yet.
 * - `approved`: Admin of an approved, submitted company at `domain` with no industry, size or state, as a company from
 *   before those fields (the profile form must not invent them, and an approved company's name is locked).
 * - `member`: (WS1) as `admin`, but the user is a Recruiter there, not an Admin (Admin pages are denied).
 */
export const seedCompany = internalMutation({
  args: {
    subject: v.string(),
    email: v.string(),
    domain: v.string(),
    scenario: v.union(v.literal("newcomer"), v.literal("admin"), v.literal("needs-info"), v.literal("invitee"), v.literal("unverified"), v.literal("approved"), v.literal("member")),
  },
  handler: async (ctx, { subject, email, domain, scenario }) => {
    assertSeedingAllowed();
    const userId = await seededUser(ctx, subject, "recruiter");
    await leaveCompanies(ctx, userId);
    // (WS1) A fresh start: the Getting started checklist is shown again.
    for (const pref of await ctx.db.query("userPrefs").withIndex("by_user", (q) => q.eq("userId", userId)).take(10)) await ctx.db.delete(pref._id);
    // (AC1) and Your account starts empty: no name, no sign-in methods, no security log.
    await resetAccountSecurity(ctx, userId);
    await removeCompanyFor(ctx, domain);
    if (scenario === "newcomer") return { userId };
    const now = Date.now();
    const name = scenario === "invitee" ? "Harbor Freight Labs" : "Larkspur Labs";
    const verified = scenario !== "unverified";
    const { industry, size, state, ...bare } = FIXTURE_COMPANY;
    const details = scenario === "approved" ? bare : { ...bare, industry, size, state };
    const companyId = await ctx.db.insert("companies", {
      name, nameKey: companyNameKey(name), domain, ...details, domainVerified: verified, revealQuota: 5, createdAt: now - 86_400_000,
      status: scenario === "needs-info" ? "needs-info" : scenario === "approved" ? "approved" : "unreviewed",
      verifyToken: "truthboard-verify=00112233445566778899aabbccddeeff",
      ...(verified ? { verifiedAt: now - 3_600_000, verifiedMethod: "dns_txt" as const } : {}),
      ...(scenario === "needs-info" || scenario === "approved" ? { submittedAt: now - 7_200_000 } : {}),
    });
    const otherAdmin = await ctx.db.insert("users", { role: "recruiter", createdAt: now });
    // J2: one published job (with its version 1) and one draft, as real jobs.
    const live = starterDraft("Support Automation Engineer");
    const published = await ctx.db.insert("jobs", { companyId, status: "published", ...jobRowFields(live, now - 3_600_000), publishedVersion: 1 });
    await ctx.db.insert("jobVersions", { jobId: published, companyId, version: 1, content: live, findings: [], publishedAt: now - 3_600_000, publishedBy: otherAdmin });
    await ctx.db.insert("jobs", { companyId, status: "draft", ...jobRowFields(starterDraft("Warehouse Operations Analyst"), now - 1_800_000) });
    await ctx.db.insert("memberships", { companyId, userId: otherAdmin, role: "admin", status: "active", email: `morgan@${domain}`, joinedAt: now - 86_400_000 });
    if (scenario === "invitee") {
      await ctx.db.insert("invitations", { companyId, email, role: "hiring_manager", jobIds: [published], status: "pending", invitedBy: otherAdmin, createdAt: now, expiresAt: now + INVITE_TTL_MS });
      return { userId, companyId };
    }
    await ctx.db.insert("memberships", { companyId, userId, role: scenario === "member" ? "recruiter" : "admin", status: "active", email, joinedAt: now - 86_400_000 });
    if (scenario === "member") return { userId, companyId };
    await ctx.db.insert("invitations", { companyId, email: `riley@${domain}`, role: "recruiter", jobIds: [], status: "pending", invitedBy: userId, createdAt: now, expiresAt: now + INVITE_TTL_MS });
    if (scenario === "needs-info") {
      await ctx.db.insert("companyReviewNotes", { companyId, from: "company", action: "Company submitted for review", at: now - 7_200_000 });
      await ctx.db.insert("companyReviewNotes", { companyId, from: "operator", action: "Needs info", text: "Please link a public page that names your hiring team.", at: now - 3_600_000 });
    }
    return { userId, companyId };
  },
});

/**
 * (Q1) A teammate in the company at `domain` (seed it first with `seedCompany`): the user leaves any other company and
 * joins this one with `role`, so a test can sign in as a hiring manager, an Admin and a Recruiter of the same company.
 */
export const seedTeammate = internalMutation({
  args: { subject: v.string(), email: v.string(), domain: v.string(), role: v.union(v.literal("admin"), v.literal("recruiter"), v.literal("hiring_manager")) },
  handler: async (ctx, { subject, email, domain, role }) => {
    assertSeedingAllowed();
    const company = await ctx.db.query("companies").withIndex("by_domain", (q) => q.eq("domain", domain)).first();
    if (!company) throw new ConvexError("seed the company first");
    const userId = await seededUser(ctx, subject, "recruiter");
    await leaveCompanies(ctx, userId);
    await ctx.db.insert("memberships", { companyId: company._id, userId, role, status: "active", email, joinedAt: Date.now() - 86_400_000 });
    return { userId, companyId: company._id };
  },
});

/**
 * (I1) An allowing eligibility decision for the seeded candidate `subject` on the published job of the company at
 * `domain`, standing in for the eligibility slice that writes them, so the invite's "shared" tally counts them (it
 * counts only candidates the company may see). Local deployment only.
 */
export const allowCandidateForJob = internalMutation({
  args: { subject: v.string(), domain: v.string() },
  handler: async (ctx, { subject, domain }) => {
    assertSeedingAllowed();
    const candidateId = await seededUser(ctx, subject);
    const company = await ctx.db.query("companies").withIndex("by_domain", (q) => q.eq("domain", domain)).first();
    if (!company) throw new Error("seed the company first");
    const job = (await ctx.db.query("jobs").withIndex("by_company", (q) => q.eq("companyId", company._id)).take(10)).find((j) => j.status === "published");
    if (!job) throw new Error("the seeded company has no published job");
    for (const row of await ctx.db.query("eligibilityDecisions").withIndex("by_pair", (q) => q.eq("candidateId", candidateId).eq("jobId", job._id)).take(10)) await ctx.db.delete(row._id);
    await ctx.db.insert("eligibilityDecisions", { candidateId, jobId: job._id, outcome: "allow", version: "e2e-seed" });
    return { jobId: job._id };
  },
});

/** (IN1) The fixture companies the operator test needs: two, so single company is unavailable whatever ran before. */
const INSTANCE_FIXTURES = [
  { name: "Instance Fixture One", domain: "instance-one.example" },
  { name: "Instance Fixture Two", domain: "instance-two.example" },
] as const;

/**
 * (IN1) An operator for the Instance page tests, and two fixture companies (found through the name key, so seeding
 * again adds none). It never touches the instance setting: the e2e specs share one deployment and run in parallel,
 * and every other spec expects a multiple-company instance with operator review.
 */
export const seedOperator = internalMutation({
  args: { subject: v.string() },
  handler: async (ctx, { subject }) => {
    assertSeedingAllowed();
    const userId = await seededUser(ctx, subject, "operator");
    for (const fixture of INSTANCE_FIXTURES) {
      const nameKey = companyNameKey(fixture.name);
      const existing = await ctx.db.query("companies").withIndex("by_name_key", (q) => q.eq("nameKey", nameKey)).first();
      if (!existing) await ctx.db.insert("companies", { name: fixture.name, nameKey, domain: fixture.domain, website: `https://${fixture.domain}`, domainVerified: true, status: "approved", revealQuota: 5, createdAt: Date.now() });
    }
    return { userId };
  },
});

const COUNTED = ["unreviewed", "needs-info", "approved", "suspended"] as const;
const counted = v.union(...COUNTED.map((status) => v.literal(status)));

/**
 * (IN1) The switch-to-single e2e only: leaves Instance Fixture One (seeded by `seedOperator`) as the only company that
 * counts, by rejecting every other one, and returns what it changed for `restoreCompanies`. It never touches the
 * instance setting: the test switches through the Instance page. Its Playwright project runs after every other spec.
 */
export const isolateInstanceFixture = internalMutation({
  args: {},
  handler: async (ctx) => {
    assertSeedingAllowed();
    const keepKey = companyNameKey(INSTANCE_FIXTURES[0].name);
    const keep = await ctx.db.query("companies").withIndex("by_name_key", (q) => q.eq("nameKey", keepKey)).first();
    if (!keep || keep.status !== "approved" || !keep.domainVerified) throw new ConvexError("fixture_missing");
    const changed: { id: Id<"companies">; status: (typeof COUNTED)[number] }[] = [];
    for (const status of COUNTED) {
      for (const company of await ctx.db.query("companies").withIndex("by_status", (q) => q.eq("status", status)).take(1000)) {
        if (company._id === keep._id) continue;
        await ctx.db.patch(company._id, { status: "rejected" });
        changed.push({ id: company._id, status });
      }
    }
    return { changed };
  },
});

/** (IN1) Puts back what `isolateInstanceFixture` rejected, if still rejected. Local deployment only. */
export const restoreCompanies = internalMutation({
  args: { changed: v.array(v.object({ id: v.id("companies"), status: counted })) },
  handler: async (ctx, { changed }) => {
    assertSeedingAllowed();
    let restored = 0;
    for (const { id, status } of changed) {
      const company = await ctx.db.get(id);
      if (company?.status !== "rejected") continue;
      await ctx.db.patch(id, { status });
      restored += 1;
    }
    return { restored };
  },
});


/**
 * (WS1) The maintenance e2e's cleanup only: ends maintenance if a failed run left it on. No audit entry (it never runs
 * on a real deployment: the seed gates refuse). The test turns maintenance on and off through the Instance page.
 */
export const endMaintenance = internalMutation({
  args: {},
  handler: async (ctx) => {
    assertSeedingAllowed();
    return { changed: await endMaintenanceForE2e(ctx) };
  },
});

/**
 * (RC1) The policy e2e's setup and cleanup only: removes every published policy version, acceptance and GPC record, so
 * nobody is asked to accept anything. The test publishes through the Instance page and accepts through the policy
 * page. Its Playwright project runs alone, after every other spec. No audit entry (the seed gates refuse anywhere real).
 */
export const clearPolicies = internalMutation({
  args: {},
  handler: async (ctx) => {
    assertSeedingAllowed();
    const rows = [
      ...(await ctx.db.query("policyVersions").withIndex("by_kind").take(1000)),
      ...(await ctx.db.query("policyAcceptances").withIndex("by_user_kind").take(1000)),
      ...(await ctx.db.query("gpcSignals").withIndex("by_user").take(1000)),
    ];
    for (const row of rows) await ctx.db.delete(row._id);
    return { removed: rows.length };
  },
});

/**
 * (IN1 follow-up) The switch-to-single e2e's cleanup: whatever the test did, the shared deployment goes back to
 * multiple companies for later specs and CI steps. Local deployment only.
 */
export const resetInstanceToMultiple = internalMutation({
  args: {},
  handler: async (ctx) => {
    assertSeedingAllowed();
    return { changed: await resetToMultipleForE2e(ctx) };
  },
});

/**
 * (CP1) The AI ratings e2e's setup and cleanup: no state on and no pause, so the spec starts from a new instance's
 * state and leaves the shared deployment that way. Its Playwright project runs alone, after every other spec.
 */
export const clearRatings = internalMutation({
  args: {},
  handler: async (ctx) => {
    assertSeedingAllowed();
    return { removed: await clearRatingsForE2e(ctx) };
  },
});

/** (CP1) Pauses AI ratings as JM1's publish will once it exists (local deployment only). */
export const pauseRatings = internalMutation({
  args: {},
  handler: async (ctx) => {
    assertSeedingAllowed();
    await pauseRatingsForE2e(ctx);
    return { paused: true };
  },
});

/**
 * (AC1) The seeded recruiter's sign-in methods as the identity adapter last reported them (two-step, Google, passkeys),
 * and, with `otherSession`, one more live session on another device to sign out. Local deployment only.
 */
export const seedAccountSecurity = internalMutation({
  args: {
    subject: v.string(),
    twoStep: v.boolean(),
    google: v.boolean(),
    passkeys: v.array(v.object({ id: v.string(), name: v.string() })),
    otherSession: v.boolean(),
  },
  handler: async (ctx, { subject, twoStep, google, passkeys, otherSession }) => {
    assertSeedingAllowed();
    const userId = await seededUser(ctx, subject, "recruiter");
    const now = Date.now();
    for (const row of await ctx.db.query("signInMethods").withIndex("by_user", (q) => q.eq("userId", userId)).take(10)) await ctx.db.delete(row._id);
    await ctx.db.insert("signInMethods", { userId, twoStep, google, passkeys: passkeys.map((p) => ({ ...p, addedAt: now - 86_400_000 })), updatedAt: now });
    if (otherSession) {
      await ctx.db.insert("signInSessions", { provider: "stand-in", sessionId: `e2e-other-${now}`, userId, startedAt: now - 3_600_000, device: "Safari on iPhone", createdAt: now });
    }
    return null;
  },
});

/**
 * (JM1) The Judgment model e2e's setup and cleanup: the code defaults, question set v1 live, no draft and no examples,
 * as on a new instance (local deployment only). The spec also clears the pause its changes set (`clearRatings`).
 */
export const clearJudgment = internalMutation({
  args: {},
  handler: async (ctx) => {
    assertSeedingAllowed();
    return { removed: await clearJudgmentForE2e(ctx) };
  },
});

/**
 * (AG1) The Agent e2e's setup and cleanup: every assistant at its shipped defaults, v1 live, no draft, own tests,
 * gathering settings or runs, as on a new instance (local deployment only). The spec also clears the pause its model
 * change sets (`clearRatings`).
 */
export const clearAgent = internalMutation({
  args: {},
  handler: async (ctx) => {
    assertSeedingAllowed();
    return { removed: await clearAgentForE2e(ctx) };
  },
});
