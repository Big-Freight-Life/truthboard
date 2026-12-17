import {
  CORE_REQUIREMENTS,
  DEFAULT_MIN_SAMPLES,
  MIN_SAMPLES_RANGE,
  balancedWeights,
  checkJobContent,
  jobFindings,
  jobLocationLabel,
  nextVersion,
  personWording,
  publishProblems,
  scaleWeights,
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
import { jobRatingsOn, ratingsSwitch } from "./aiRatings";
import { FORBIDDEN, type Capability, type JobDraftCapability, type JobPublishCapability } from "./contract";
import { requireActor, requireCapability } from "./guards";
import { authorize } from "./index";
import { endInviteShares } from "./invites";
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

/** The Jobs list shows at most this many jobs, the most recently updated first (`jobsMore` says when there are more). */
export const MAX_JOBS_LISTED = 200;

/** Active reveals are counted up to this many; beyond it the page shows "99+" (`revealsMore`). */
export const REVEAL_COUNT_CAP = 99;

/** How the server rebalances emphasis on a save: "Spread evenly", or "Scale to fit" (keeps the proportions in range). */
export type Rebalance = "spread" | "scale";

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
  if (!job || job.companyId !== companyId) return fail(FORBIDDEN);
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

/** A company's stored default for samples needed counts only if it is in range (1 to 4); otherwise the default applies. */
function validMinSamples(value: number | undefined): value is number {
  return value !== undefined && Number.isInteger(value) && value >= MIN_SAMPLES_RANGE[0] && value <= MIN_SAMPLES_RANGE[1];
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
  // TODO(RL1): wire the RL1 rate limiter here once its callers land (one bucket per user and per company).
  // TODO(J2 follow-up): cap the number of jobs a company can hold (drafts and open jobs) once the limit is decided; until
  // then the Jobs list reads at most MAX_JOBS_LISTED of them.
  const { companyId } = draftCapability(capability);
  const kinds = CORE_REQUIREMENTS.map(() => "core" as const);
  const weights = balancedWeights(kinds);
  return insertDraftJob(ctx, capability, {
    ...input,
    minSamples: await companyMinSamples(ctx, companyId),
    requirements: CORE_REQUIREMENTS.map((c, i) => ({ kind: "core" as const, key: c.key, weight: weights[i]! })),
  });
}

/** The company's default samples needed for new jobs (E1, spec 6h), or the default when unset or out of range. */
export async function companyMinSamples(ctx: QueryCtx, companyId: Id<"companies">): Promise<number> {
  const settings = await ctx.db.query("companySettings").withIndex("by_company", (q) => q.eq("companyId", companyId)).first();
  return validMinSamples(settings?.defaultMinSamples) ? settings!.defaultMinSamples! : DEFAULT_MIN_SAMPLES;
}

/**
 * Inserts one new, unpublished draft job of the capability's company from full content, checked by core
 * `checkJobContent`, and audits it. New job and (Q1) an approved job request both create jobs only through here.
 */
export async function insertDraftJob(ctx: MutationCtx, capability: JobDraftCapability, input: JobContentInput, reason?: string): Promise<{ jobId: Id<"jobs"> }> {
  const { actorId, companyId } = draftCapability(capability);
  const draft = checked(input);
  const now = Date.now();
  const jobId = await ctx.db.insert("jobs", { companyId, status: "draft", ...jobRowFields(draft, now) });
  await appendAudit(ctx, { actorId, action: "job.create", targetKind: "job", targetId: jobId, ...(reason === undefined ? {} : { reason }) });
  return { jobId };
}

/**
 * Saves the editor's draft. A published job's edits stay in the draft (`dirty`) until Update job; review and every
 * candidate view keep reading the published version. A closed job can't be edited until it is reopened. The first
 * edit after a publish is audited (later saves before the update are not: nothing reaches a candidate until then).
 */
export async function saveJobDraft(
  ctx: MutationCtx, capability: JobDraftCapability, jobId: Id<"jobs">, input: JobContentInput, rebalance: Rebalance | null = null,
): Promise<{ updatedAt: number }> {
  const { actorId, companyId } = draftCapability(capability);
  const job = await ownJob(ctx, companyId, jobId);
  if (job.status === "closed") fail("job_closed");
  // "Spread evenly" (and adding or removing a requirement, prototype changeReqs) or "Scale to fit": the server sets
  // the emphasis, so it is always within range.
  const kinds = input.requirements.map((r) => r.kind);
  const weights = rebalance === "spread" ? balancedWeights(kinds) : rebalance === "scale" ? scaleWeights(kinds, input.requirements.map((r) => r.weight)) : null;
  const draft = checked(weights ? { ...input, requirements: input.requirements.map((r, i) => ({ ...r, weight: weights[i]! })) } : input);
  const updatedAt = Date.now();
  const firstEdit = job.status === "published" && !job.dirty;
  await ctx.db.patch(jobId, { draft, dirty: job.status === "published", updatedAt });
  if (firstEdit) await appendAudit(ctx, { actorId, action: "job.edit", targetKind: "job", targetId: jobId, reason: `draft after version ${job.publishedVersion}` });
  return { updatedAt };
}

/**
 * Publish (a draft) or Update job (a published job with edits): refused while any must-fix finding stands, then one new
 * insert-only version with the suggestions left open. The capability is `access: "publish"`, which authz gives only to
 * an approved, domain-verified company. Refused with `company_closing` while the company's closure is running (AC1).
 */
export async function publishJob(ctx: MutationCtx, capability: JobPublishCapability, jobId: Id<"jobs">): Promise<{ version: number }> {
  const { actorId, companyId } = publishCapability(capability);
  const job = await ownJob(ctx, companyId, jobId);
  const updating = job.status === "published";
  if (job.status === "closed" || (updating && !job.dirty)) fail("invalid_transition");
  if (publishProblems(job.draft).length > 0) fail("job_not_ready");
  // AC1 follow-up: once the company's closure is running it closes every published job, so nothing new goes live.
  const closure = await ctx.db.query("companyClosures").withIndex("by_company", (q) => q.eq("companyId", companyId)).order("desc").first();
  if (closure?.status === "running") fail("company_closing");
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
async function endAccessPage(ctx: MutationCtx, jobId: Id<"jobs">, closedAt: number): Promise<{ grants: number; shares: number; invites: number; more: boolean }> {
  const grants = (await ctx.db.query("revealGrants").withIndex("by_job", (q) => q.eq("jobId", jobId).eq("status", "active")).take(CLOSE_PAGE + 1)).filter((g) => g.createdAt <= closedAt);
  const shares = (await ctx.db.query("shares").withIndex("by_job", (q) => q.eq("jobId", jobId).eq("status", "active")).take(CLOSE_PAGE + 1)).filter((s) => s.createdAt <= closedAt);
  const grantPage = grants.slice(0, CLOSE_PAGE);
  const sharePage = shares.slice(0, CLOSE_PAGE);
  for (const grant of grantPage) await ctx.db.patch(grant._id, { status: "revoked" });
  for (const share of sharePage) await ctx.db.patch(share._id, { status: "ended" });
  // I1: candidates sharing their work with the job through its invite stop sharing.
  const invites = await endInviteShares(ctx, jobId, closedAt, CLOSE_PAGE);
  return { grants: grantPage.length, shares: sharePage.length, invites: invites.ended, more: grants.length > CLOSE_PAGE || shares.length > CLOSE_PAGE || invites.more };
}

/**
 * Close (spec 6g): only a published job, with a reason. Candidates stop being shown at once (authz's job gate reads the
 * status), and every reveal and share made for the job ends: the first page here, the rest in scheduled steps.
 * (I1) Candidates sharing with the job through its invite stop sharing too.
 * TODO(NT1): tell everyone who shared work with the job ("The role was filled" or "This role was closed"), once, and
 * show revealed candidates Access ended (R2). The notices don't exist yet.
 */
export async function closeJob(ctx: MutationCtx, capability: JobDraftCapability, jobId: Id<"jobs">, reason: CloseReason): Promise<void> {
  const { actorId, companyId } = draftCapability(capability);
  const job = await ownJob(ctx, companyId, jobId);
  if (job.status !== "published") fail("invalid_transition");
  if (reason !== "filled" && reason !== "other") fail("invalid_request");
  await closePublishedJob(ctx, actorId, jobId, reason);
}

/**
 * The close itself, for a published job the caller has already checked: the job closes, every reveal, share and invite
 * share made for it ends (the rest in scheduled steps), and it is audited. Used by `closeJob` and by a company's
 * closure (AC1, convex/authz/companyClosure.ts), so a closure closes every job the usual way.
 */
export async function closePublishedJob(ctx: MutationCtx, actorId: Id<"users"> | "system", jobId: Id<"jobs">, reason: CloseReason): Promise<void> {
  const now = Date.now();
  await ctx.db.patch(jobId, { status: "closed", dirty: false, closedAt: now, closeReason: reason, updatedAt: now });
  const page = await endAccessPage(ctx, jobId, now);
  if (page.more) await ctx.scheduler.runAfter(0, internal.authz.employerJobs.endJobAccess, { jobId, closedAt: now, grants: page.grants, shares: page.shares, invites: page.invites, steps: 0 });
  await appendAudit(ctx, {
    actorId, action: "job.close", targetKind: "job", targetId: jobId,
    reason: `${reason}; ${plural(page.grants, "reveal")}, ${plural(page.shares, "share")} and ${plural(page.invites, "invite share")} ended${page.more ? ", more in steps" : ""}`,
  });
}

/**
 * Internal: the next page of a close, with the running counts. Reopen is refused until every reveal and share made up
 * to the close has ended, so the chain always runs to the end; rows made after the close are never touched. The last
 * step audits the totals.
 */
export const endJobAccess = internalMutation({
  args: { jobId: v.id("jobs"), closedAt: v.number(), grants: v.number(), shares: v.number(), invites: v.optional(v.number()), steps: v.number() },
  handler: async (ctx, { jobId, closedAt, grants, shares, invites, steps }) => {
    const page = await endAccessPage(ctx, jobId, closedAt);
    const totals = { grants: grants + page.grants, shares: shares + page.shares, invites: (invites ?? 0) + page.invites, steps: steps + 1 };
    if (page.more) {
      await ctx.scheduler.runAfter(0, internal.authz.employerJobs.endJobAccess, { jobId, closedAt, ...totals });
      return;
    }
    await appendAudit(ctx, {
      actorId: "system", action: "job.close.finished", targetKind: "job", targetId: jobId,
      reason: `${plural(totals.grants, "reveal")}, ${plural(totals.shares, "share")} and ${plural(totals.invites, "invite share")} ended in all, ${plural(totals.steps, "scheduled step")}`,
    });
  },
});

/**
 * Reopen (prototype reopenCurrentJob): a closed job becomes a draft again; earlier reveals do not come back. Refused
 * with `close_in_progress` while the close is still ending reveals or shares.
 */
export async function reopenJob(ctx: MutationCtx, capability: JobDraftCapability, jobId: Id<"jobs">): Promise<void> {
  const { actorId, companyId } = draftCapability(capability);
  const job = await ownJob(ctx, companyId, jobId);
  if (job.status !== "closed") fail("invalid_transition");
  // A close still ending reveals and shares in scheduled steps: reopen once it has finished, so nothing made before
  // the close can stay active on the reopened job.
  const closedAt = job.closedAt ?? Number.MAX_SAFE_INTEGER;
  const grant = await ctx.db.query("revealGrants").withIndex("by_job", (q) => q.eq("jobId", jobId).eq("status", "active")).filter((q) => q.lte(q.field("createdAt"), closedAt)).first();
  const share = grant ? null : await ctx.db.query("shares").withIndex("by_job", (q) => q.eq("jobId", jobId).eq("status", "active")).filter((q) => q.lte(q.field("createdAt"), closedAt)).first();
  // I1: and while any invite share made before the close is still on.
  const invite = grant || share ? null : await ctx.db.query("candidateInvites").withIndex("by_job_shared", (q) => q.eq("jobId", jobId).eq("shared", true)).filter((q) => q.lte(q.field("sharedAt"), closedAt)).first();
  if (grant || share || invite) fail("close_in_progress");
  await ctx.db.patch(jobId, { status: "draft", dirty: false, closedAt: undefined, closeReason: undefined, updatedAt: Date.now() });
  await appendAudit(ctx, { actorId, action: "job.reopen", targetKind: "job", targetId: jobId });
}

// ---- Readers ----

/** Active reveals for a job, counted up to REVEAL_COUNT_CAP (a bounded read, whatever the number). */
async function activeReveals(ctx: QueryCtx, jobId: Id<"jobs">): Promise<{ reveals: number; revealsMore: boolean }> {
  const n = (await ctx.db.query("revealGrants").withIndex("by_job", (q) => q.eq("jobId", jobId).eq("status", "active")).take(REVEAL_COUNT_CAP + 1)).length;
  return { reveals: Math.min(n, REVEAL_COUNT_CAP), revealsMore: n > REVEAL_COUNT_CAP };
}
const NO_REVEALS = { reveals: 0, revealsMore: false };

/** The company's jobs for the list (prototype jobsPage): metadata and reveal counts only, no candidate. */
/**
 * The Jobs list: at most MAX_JOBS_LISTED jobs, the most recently updated first, and whether there are more. Each row
 * counts its active reveals up to REVEAL_COUNT_CAP, so the read stays bounded however large a company grows.
 */
export async function readJobs(ctx: QueryCtx, capability: JobDraftCapability) {
  const { companyId } = draftCapability(capability);
  const jobs = await ctx.db.query("jobs").withIndex("by_company_updated", (q) => q.eq("companyId", companyId)).order("desc").take(MAX_JOBS_LISTED + 1);
  const rows = [];
  for (const job of jobs.slice(0, MAX_JOBS_LISTED)) {
    rows.push({
      id: job._id, title: job.draft.title, status: job.status, dirty: job.dirty, location: job.draft.location, city: job.draft.city, place: jobLocationLabel(job.draft.location, job.draft.city),
      updatedAt: job.updatedAt, closedAt: job.closedAt ?? null, ...(job.status === "published" ? await activeReveals(ctx, job._id) : NO_REVEALS),
    });
  }
  return { jobs: rows, more: jobs.length > MAX_JOBS_LISTED };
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
    // (CP1) Through the one rule every rating surface reads: the operator's states list and the audit pause.
    ratingsOn: jobRatingsOn(await ratingsSwitch(ctx), job.draft.location),
    assessedKeys: [] as string[],
    canPublish,
    closedAt: job.closedAt ?? null,
    closeReason: job.closeReason ?? null,
    updatedAt: job.updatedAt,
    ...(job.status === "published" ? await activeReveals(ctx, jobId) : NO_REVEALS),
  };
}

export type JobsHome =
  | { state: "forbidden" }
  | { state: "none" }
  | { state: "member"; role: string }
  | { state: "jobs"; companyId: Id<"companies">; canPublish: boolean; jobs: Awaited<ReturnType<typeof readJobs>>["jobs"]; jobsMore: boolean };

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
  const list = await readJobs(ctx, draft.capability);
  return { state: "jobs", companyId: membership.companyId, canPublish: publish.allowed, jobs: list.jobs, jobsMore: list.more };
}
