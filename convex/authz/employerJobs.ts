import {
  CORE_REQUIREMENTS,
  DEFAULT_MIN_SAMPLES,
  balancedWeights,
  checkJobContent,
  jobFindings,
  jobLocationLabel,
  nextVersion,
  personWording,
  publishProblems,
  ratingsOnByDefault,
  suggestRequirements,
  weightsProblem,
  type CloseReason,
  type JobContent,
  type JobContentInput,
  type PayPeriod,
} from "@truthboard/core";
import { ConvexError, v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { internalMutation, type MutationCtx, type QueryCtx } from "../_generated/server";
import type { Capability, JobDraftCapability, JobPublishCapability } from "./contract";
import { requireActor, requireCapability } from "./guards";
import { authorize } from "./index";
import { appendAudit } from "./logs";

/**
 * J2: a company's jobs: drafts, published versions, close and reopen (spec 6 step 3, 6a, 6g, 7.2; build plan J2;
 * prototype jobs.js, requirements.js and the job editor). Every writer checks its `employer.jobs` capability first
 * (`requireCapability`, `requireActor`) and acts only on a job of the capability's company; the content rules are core
 * `checkJobContent` and `publishProblems`, so the page and the server agree. Job text is untrusted input: it is stored
 * and shown as text, matched by plain rules, and never interpreted.
 *
 * (Named employerJobs.ts because convex/authz/jobs.ts is JOB1's scheduled-job runner.)
 */
type Jobs = Capability<"employer.jobs">;

/** Grants and shares ended in one transaction when a job closes; the rest end in scheduled steps. */
export const CLOSE_PAGE = 100;

const fail = (code: string): never => {
  throw new ConvexError(code);
};

function draftCapability(capability: Jobs) {
  const checked = requireCapability(capability, "employer.jobs", { access: "draft" });
  return { actorId: requireActor(checked).userId, companyId: checked.companyId! };
}

function publishCapability(capability: Jobs) {
  const checked = requireCapability(capability, "employer.jobs", { access: "publish" });
  return { actorId: requireActor(checked).userId, companyId: checked.companyId! };
}

/** The job, only if it belongs to the capability's company; anything else is refused like a missing job. */
async function ownJob(ctx: QueryCtx, companyId: Id<"companies">, jobId: Id<"jobs">): Promise<Doc<"jobs">> {
  const job = await ctx.db.get(jobId);
  if (!job || job.companyId !== companyId) return fail("forbidden");
  return job!;
}

function checked(input: JobContentInput): JobContent {
  const result = checkJobContent(input);
  if ("problem" in result) return fail(result.problem);
  return (result as { content: JobContent }).content;
}

/** The fields a new jobs row needs around its draft. Exported for seeds and tests that insert jobs directly. */
export function jobRowFields(draft: JobContent, now: number) {
  return { draft, dirty: false, createdAt: now, updatedAt: now };
}

/** A minimal valid draft: the title, Texas, and the core four spread evenly. For seeds and tests. */
export function starterDraft(title: string, minSamples = DEFAULT_MIN_SAMPLES): JobContent {
  return checked({
    title, description: "", location: "TX", city: "", employmentType: "Full-time", workMode: "Hybrid", payMin: null, payMax: null, payPeriod: "year", openings: 1, minSamples,
    requirements: CORE_REQUIREMENTS.map((c, i) => ({ kind: "core" as const, key: c.key, weight: balancedWeights(["core", "core", "core", "core"])[i]! })),
  });
}

export interface NewJobInput {
  title: string;
  description: string;
  location: string;
  city: string;
  employmentType: string;
  workMode: string;
  payMin: number | null;
  payMax: number | null;
  payPeriod: PayPeriod;
  openings: number;
}

// ---- Writers ----

/**
 * New job (prototype new-job form): a draft with the role details, the four core requirements spread evenly, and the
 * company's default samples needed. A company may draft before approval (spec 6 step 2); publishing needs approval.
 */
export async function createJob(ctx: MutationCtx, capability: JobDraftCapability, input: NewJobInput): Promise<{ jobId: Id<"jobs"> }> {
  const { actorId, companyId } = draftCapability(capability);
  const settings = await ctx.db.query("companySettings").withIndex("by_company", (q) => q.eq("companyId", companyId)).first();
  const kinds = CORE_REQUIREMENTS.map(() => "core" as const);
  const weights = balancedWeights(kinds);
  const draft = checked({
    ...input,
    minSamples: settings?.defaultMinSamples ?? DEFAULT_MIN_SAMPLES,
    requirements: CORE_REQUIREMENTS.map((c, i) => ({ kind: "core" as const, key: c.key, weight: weights[i]! })),
  });
  const now = Date.now();
  const jobId = await ctx.db.insert("jobs", { companyId, status: "draft", ...jobRowFields(draft, now) });
  await appendAudit(ctx, { actorId, action: "job.create", targetKind: "job", targetId: jobId });
  return { jobId };
}

/**
 * Saves the editor's draft. A published job's edits stay in the draft (`dirty`) until Update job; review and every
 * candidate view keep reading the published version. A closed job can't be edited until it is reopened.
 */
export async function saveJobDraft(ctx: MutationCtx, capability: JobDraftCapability, jobId: Id<"jobs">, input: JobContentInput, spread = false): Promise<{ updatedAt: number }> {
  const { companyId } = draftCapability(capability);
  const job = await ownJob(ctx, companyId, jobId);
  if (job.status === "closed") fail("job_closed");
  // "Spread evenly", and adding or removing a requirement (prototype changeReqs): the server spreads 100% again.
  const weights = spread ? balancedWeights(input.requirements.map((r) => r.kind)) : null;
  const draft = checked(weights ? { ...input, requirements: input.requirements.map((r, i) => ({ ...r, weight: weights[i]! })) } : input);
  const updatedAt = Date.now();
  await ctx.db.patch(jobId, { draft, dirty: job.status === "published", updatedAt });
  return { updatedAt };
}

/**
 * Publish (a draft) or Update job (a published job with edits): refused while any must-fix finding stands, then one new
 * insert-only version with the suggestions left open. The capability is `access: "publish"`, which authz gives only to
 * an approved, domain-verified company.
 */
export async function publishJob(ctx: MutationCtx, capability: JobPublishCapability, jobId: Id<"jobs">): Promise<{ version: number }> {
  const { actorId, companyId } = publishCapability(capability);
  const job = await ownJob(ctx, companyId, jobId);
  const updating = job.status === "published";
  if (job.status === "closed" || (updating && !job.dirty)) fail("invalid_transition");
  if (publishProblems(job.draft).length > 0) fail("job_not_ready");
  const version = job.publishedVersion === undefined ? 1 : nextVersion(job.publishedVersion, "job version");
  const now = Date.now();
  const findings = jobFindings(job.draft).filter((f) => !f.required).map((f) => f.id);
  await ctx.db.insert("jobVersions", { jobId, companyId, version, content: job.draft, findings, publishedAt: now, publishedBy: actorId });
  await ctx.db.patch(jobId, { status: "published", dirty: false, publishedVersion: version, updatedAt: now });
  await appendAudit(ctx, { actorId, action: updating ? "job.update" : "job.publish", targetKind: "job", targetId: jobId, reason: `version ${version}` });
  return { version };
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/**
 * Ends up to one page of the reveals and shares made for a closed job, as of the close: only rows created up to the
 * close. Returns what it ended and whether more remain.
 */
async function endAccessPage(ctx: MutationCtx, jobId: Id<"jobs">, closedAt: number): Promise<{ grants: number; shares: number; more: boolean }> {
  const grants = (await ctx.db.query("revealGrants").withIndex("by_job", (q) => q.eq("jobId", jobId).eq("status", "active")).take(CLOSE_PAGE + 1)).filter((g) => g.createdAt <= closedAt);
  const shares = (await ctx.db.query("shares").withIndex("by_job", (q) => q.eq("jobId", jobId).eq("status", "active")).take(CLOSE_PAGE + 1)).filter((s) => s.createdAt <= closedAt);
  const grantPage = grants.slice(0, CLOSE_PAGE);
  const sharePage = shares.slice(0, CLOSE_PAGE);
  for (const grant of grantPage) await ctx.db.patch(grant._id, { status: "revoked" });
  for (const share of sharePage) await ctx.db.patch(share._id, { status: "ended" });
  return { grants: grantPage.length, shares: sharePage.length, more: grants.length > CLOSE_PAGE || shares.length > CLOSE_PAGE };
}

/**
 * Close (spec 6g): only a published job, with a reason. Candidates stop being shown at once (authz's job gate reads the
 * status), and every reveal and share made for the job ends: the first page here, the rest in scheduled steps.
 * TODO(NT1, I1): tell everyone who shared work with the job ("The role was filled" or "This role was closed"), once,
 * and show revealed candidates Access ended (R2). Neither the notices nor job sharing exist yet.
 */
export async function closeJob(ctx: MutationCtx, capability: JobDraftCapability, jobId: Id<"jobs">, reason: CloseReason): Promise<void> {
  const { actorId, companyId } = draftCapability(capability);
  const job = await ownJob(ctx, companyId, jobId);
  if (job.status !== "published") fail("invalid_transition");
  if (reason !== "filled" && reason !== "other") fail("invalid_request");
  const now = Date.now();
  await ctx.db.patch(jobId, { status: "closed", dirty: false, closedAt: now, closeReason: reason, updatedAt: now });
  const page = await endAccessPage(ctx, jobId, now);
  if (page.more) await ctx.scheduler.runAfter(0, internal.authz.employerJobs.endJobAccess, { jobId, closedAt: now });
  await appendAudit(ctx, {
    actorId, action: "job.close", targetKind: "job", targetId: jobId,
    reason: `${reason}; ${plural(page.grants, "reveal")} and ${plural(page.shares, "share")} ended${page.more ? ", more in steps" : ""}`,
  });
}

/**
 * Internal: the next page of a close. It runs to the end even if the job was reopened meanwhile, because every reveal
 * and share made up to the close ends with it ("earlier reveals don't come back"); rows made after the close are never
 * touched, so a reopened job's new reveals are safe.
 */
export const endJobAccess = internalMutation({
  args: { jobId: v.id("jobs"), closedAt: v.number() },
  handler: async (ctx, { jobId, closedAt }) => {
    const page = await endAccessPage(ctx, jobId, closedAt);
    if (page.more) await ctx.scheduler.runAfter(0, internal.authz.employerJobs.endJobAccess, { jobId, closedAt });
  },
});

/** Reopen (prototype reopenCurrentJob): a closed job becomes a draft again; earlier reveals do not come back. */
export async function reopenJob(ctx: MutationCtx, capability: JobDraftCapability, jobId: Id<"jobs">): Promise<void> {
  const { actorId, companyId } = draftCapability(capability);
  const job = await ownJob(ctx, companyId, jobId);
  if (job.status !== "closed") fail("invalid_transition");
  await ctx.db.patch(jobId, { status: "draft", dirty: false, closedAt: undefined, closeReason: undefined, updatedAt: Date.now() });
  await appendAudit(ctx, { actorId, action: "job.reopen", targetKind: "job", targetId: jobId });
}

// ---- Readers ----

async function activeReveals(ctx: QueryCtx, jobId: Id<"jobs">): Promise<number> {
  return (await ctx.db.query("revealGrants").withIndex("by_job", (q) => q.eq("jobId", jobId).eq("status", "active")).collect()).length;
}

/** The company's jobs for the list (prototype jobsPage): metadata and reveal counts only, no candidate. */
export async function readJobs(ctx: QueryCtx, capability: JobDraftCapability) {
  const { companyId } = draftCapability(capability);
  const jobs = await ctx.db.query("jobs").withIndex("by_company", (q) => q.eq("companyId", companyId)).collect();
  const rows = [];
  for (const job of jobs) {
    rows.push({
      id: job._id, title: job.draft.title, status: job.status, dirty: job.dirty, location: job.draft.location, city: job.draft.city, place: jobLocationLabel(job.draft.location, job.draft.city),
      updatedAt: job.updatedAt, closedAt: job.closedAt ?? null, reveals: job.status === "published" ? await activeReveals(ctx, job._id) : 0,
    });
  }
  return rows.sort((a, b) => b.updatedAt - a.updatedAt);
}

/**
 * One job for the editor: the draft with its findings, the published version (while published), whether the company
 * may publish, and the AI ratings line. `assessedKeys` is the requirement keys with any assessment (T2 fills it), so the
 * editor can say "Not assessed yet" for new wording.
 */
export async function readJob(ctx: QueryCtx, capability: JobDraftCapability, jobId: Id<"jobs">, canPublish: boolean) {
  const { companyId } = draftCapability(capability);
  const job = await ownJob(ctx, companyId, jobId);
  const version = job.publishedVersion === undefined
    ? null
    : await ctx.db.query("jobVersions").withIndex("by_job", (q) => q.eq("jobId", jobId).eq("version", job.publishedVersion!)).first();
  // Up to six, so the page can still offer some after the recruiter dismisses a few (dismissals stay in the page).
  const suggestions = suggestRequirements(job.draft.description, job.draft.requirements.filter((r) => r.kind === "own"), []);
  return {
    id: job._id,
    status: job.status,
    dirty: job.dirty,
    draft: job.draft,
    published: job.status === "published" && version ? version.content : null,
    publishedVersion: job.publishedVersion ?? null,
    findings: jobFindings(job.draft),
    // Per requirement: the person-wording hit on an own requirement's wording (prototype reqFlag), else null.
    requirementFlags: job.draft.requirements.map((r) => (r.kind === "own" ? personWording(`${r.name} ${r.evidence}`) : null)),
    place: jobLocationLabel(job.draft.location, job.draft.city),
    weights: { total: job.draft.requirements.reduce((a, r) => a + r.weight, 0), problem: weightsProblem(job.draft.requirements.map((r) => r.kind), job.draft.requirements.map((r) => r.weight)) },
    suggestions: suggestions.list.map((l) => ({ key: l.key, name: l.name, evidence: l.evidence })),
    suggestionsFromDescription: suggestions.fromDescription,
    ratingsOn: ratingsOnByDefault(job.draft.location),
    assessedKeys: [] as string[],
    canPublish,
    closedAt: job.closedAt ?? null,
    closeReason: job.closeReason ?? null,
    updatedAt: job.updatedAt,
    reveals: job.status === "published" ? await activeReveals(ctx, jobId) : 0,
  };
}

export type JobsHome =
  | { state: "forbidden" }
  | { state: "none" }
  | { state: "member"; role: string }
  | { state: "jobs"; companyId: Id<"companies">; canPublish: boolean; jobs: Awaited<ReturnType<typeof readJobs>> };

/**
 * The Jobs page: the caller's company's jobs for an Admin or Recruiter; `member` for a hiring manager (their jobs
 * arrive with HM1); `none` for a recruiter with no company yet; `forbidden` for anyone else.
 */
export async function jobsHome(ctx: QueryCtx): Promise<JobsHome> {
  const setup = await authorize(ctx, { op: "employer.companySetup" });
  if (setup.allowed) return { state: "none" };
  if (setup.reason !== "already_member") return { state: "forbidden" };
  const self = await authorize(ctx, { op: "self.account" });
  if (!self.allowed) return { state: "forbidden" };
  const membership = (await ctx.db.query("memberships").withIndex("by_user", (q) => q.eq("userId", self.capability.actor.userId)).collect()).find((m) => m.status === "active");
  if (!membership) return { state: "forbidden" };
  const draft = await authorize(ctx, { op: "employer.jobs", companyId: membership.companyId, access: "draft" });
  if (!draft.allowed) return { state: "member", role: membership.role };
  const publish = await authorize(ctx, { op: "employer.jobs", companyId: membership.companyId, access: "publish" });
  return { state: "jobs", companyId: membership.companyId, canPublish: publish.allowed, jobs: await readJobs(ctx, draft.capability) };
}
