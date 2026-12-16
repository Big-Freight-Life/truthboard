import {
  LINK_KIND_LABEL,
  MAX_SOURCE_LINKS,
  SOURCE_KINDS,
  applicantEmails,
  composeEmail,
  hiddenShared,
  inviteLive,
  jobLocationLabel,
  readyForEmployers,
  referrerName,
  referrerView,
  shareProblem,
  sourceLabel,
  type InviteLinkKind,
  type JobContent,
  type ReferrerView,
  type ShareProblem,
  type TemplateKind,
} from "@truthboard/core";
import { ConvexError } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import type { Capability } from "./contract";
import { requireActor, requireCapability } from "./guards";
import { authorize, candidateGate } from "./index";
import { appendAudit } from "./logs";
import { RATE_LIMITS, rateLimitedAttempt, takeTokens } from "./rateLimit";

/**
 * I1: employer invites, sources and referrals (spec 6c; build plan I1; prototype invite.js and sources.js).
 *
 *  - One invite per job. Its plain link (`ats`) is for the ATS auto-reply; tagged source links and one referral link
 *    per member per job open the same invite. A link opens anything only while the job is published at an approved,
 *    verified company; an unknown code, a draft or a closed job opens nothing.
 *  - Counts only. A link keeps `opened` and `started` tallies; `shared` is the candidates currently sharing through it,
 *    counted on each read through authz's candidate gate, so a hidden, blocked or ineligible candidate is not counted.
 *    No reader returns which link a candidate used, or any list of who opened, started or shared.
 *  - Small-count suppression (core `hiddenShared`, `referrerView`) is applied here, in the readers, never in a page.
 *  - Messages are composed only by core `composeEmail` with the company's saved E1 template, so the locked lines
 *    (optional, another way, the link) are always there. Truthboard sends nothing yet: TODO(EM1).
 *
 * Writers check their capability first (`requireCapability`, `requireActor`) and act only on the capability's job.
 * Employers use `employer.inviteTallies`: `job` (Admins and Recruiters: the invite, its source links and applicant
 * emails) or `ownReferral` (any member on the job, hiring managers only when assigned: their own referral link only).
 * Candidates use `candidate.self`. The invite page is `public.invite`.
 */
type Tallies = Capability<"employer.inviteTallies">;
type Self = Capability<"candidate.self">;

const fail = (code: string): never => {
  throw new ConvexError(code);
};

/** A link code: 24 lower-case hex characters (96 random bits). Anything else opens nothing. */
export const INVITE_CODE = /^[0-9a-f]{24}$/;
/** The browser id the web server keeps in an httpOnly cookie: 32 lower-case hex characters. */
export const BROWSER_ID = /^[0-9a-f]{32}$/;
/** Links read per job: the plain link, up to MAX_SOURCE_LINKS source links and one referral link per member. */
export const LINKS_READ = 500;
/** Sharing candidates counted per link and read, each through the candidate gate (a bounded read). */
export const SHARED_SCAN = 500;
/** A candidate's own invites shown, newest first. */
export const OWN_INVITES_SHOWN = 50;
/** A candidate's receipts read to count approved samples (at most 12 can be approved). */
const RECEIPTS_SCAN = 500;

function newCode(): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * The site origin the page passed, for the link inside a composed message: an http(s) origin and nothing more.
 * TODO(EM1): sending uses the deployment's configured site origin, never one from the browser.
 */
export function siteOrigin(raw: string): string {
  throw new Error("not_implemented");
}

export const inviteUrl = (origin: string, code: string) => `${origin}/invite/${code}`;

type JobState = { job: Doc<"jobs">; company: Doc<"companies"> | null; live: boolean; content: JobContent };

/** The job, its company, whether its invite opens, and the content candidates see (the published version). */
async function jobState(ctx: QueryCtx, job: Doc<"jobs">): Promise<JobState> {
  const company = await ctx.db.get(job.companyId);
  const version = job.publishedVersion === undefined
    ? null
    : await ctx.db.query("jobVersions").withIndex("by_job", (q) => q.eq("jobId", job._id).eq("version", job.publishedVersion!)).first();
  const live = inviteLive(job, company) && company!.domainVerified === true && version !== null;
  return { job, company, live, content: version?.content ?? job.draft };
}

async function jobStateOf(ctx: QueryCtx, jobId: Id<"jobs">): Promise<JobState> {
  const job = await ctx.db.get(jobId);
  if (!job) return fail("forbidden");
  return jobState(ctx, job);
}

/** The company's saved E1 template for `kind`, composed with the job, company and link (locked lines included). */
async function composed(ctx: QueryCtx, kind: TemplateKind, state: JobState, link: string) {
  const settings = await ctx.db.query("companySettings").withIndex("by_company", (q) => q.eq("companyId", state.job.companyId)).first();
  const saved = settings?.templates?.[kind] ?? null;
  return composeEmail(kind, { job: state.content.title, company: state.company?.name ?? "", link }, saved);
}

async function jobLinks(ctx: QueryCtx, jobId: Id<"jobs">, companyId: Id<"companies">): Promise<Doc<"inviteLinks">[]> {
  const rows = await ctx.db.query("inviteLinks").withIndex("by_job", (q) => q.eq("jobId", jobId)).take(LINKS_READ);
  return rows.filter((row) => row.companyId === companyId);
}

/** Candidates currently sharing through a link, each through the candidate gate. Counts only. */
async function sharedThrough(ctx: QueryCtx, link: Doc<"inviteLinks">): Promise<number> {
  const rows = await ctx.db.query("candidateInvites").withIndex("by_link_shared", (q) => q.eq("linkId", link._id).eq("shared", true)).take(SHARED_SCAN);
  let n = 0;
  for (const row of rows) if ((await candidateGate(ctx, { companyId: row.companyId, jobId: row.jobId, candidateId: row.candidateId })) === null) n++;
  return n;
}

async function memberActive(ctx: QueryCtx, companyId: Id<"companies">, userId: Id<"users"> | undefined): Promise<boolean> {
  if (!userId) return false;
  const membership = await ctx.db.query("memberships").withIndex("by_company_user", (q) => q.eq("companyId", companyId).eq("userId", userId)).unique();
  return membership?.status === "active";
}

/** The referrer's chosen name, only while they are opted in and still an active member of the company. */
async function shownReferrer(ctx: QueryCtx, link: Doc<"inviteLinks">): Promise<string | null> {
  if (link.kind !== "referral" || !link.referrerName) return null;
  return (await memberActive(ctx, link.companyId, link.memberId)) ? link.referrerName : null;
}

// ---- Employer: the invite, its source links and applicant emails (`employer.inviteTallies`, view `job`) ----

function jobScope(capability: Tallies) {
  const checked = requireCapability(capability, "employer.inviteTallies", { view: "job" });
  return { actorId: requireActor(checked).userId, companyId: checked.companyId!, jobId: checked.jobId! };
}

function referralScope(capability: Tallies) {
  const checked = requireCapability(capability, "employer.inviteTallies", { view: "ownReferral" });
  return { actorId: requireActor(checked).userId, companyId: checked.companyId!, jobId: checked.jobId! };
}

export type InviteLinkRow = {
  id: Id<"inviteLinks">;
  kind: InviteLinkKind;
  label: string;
  name: string;
  url: string;
  opened: number;
  started: number;
  /** Null where it is hidden: fewer than 3 people started (spec 6c). */
  shared: number | null;
  removable: boolean;
};

export type InviteView = {
  open: boolean;
  jobTitle: string;
  links: InviteLinkRow[];
  /** Every referral link of the job pooled into one row (no referrer is named), or null when there is none. */
  referrals: { links: number; opened: number; started: number; shared: number | null } | null;
  totals: { opened: number; started: number; shared: number };
  emailed: number;
  /** The invite message for the ATS auto-reply or applicant email, with its locked lines; null while the invite is closed. */
  message: { subject: string; body: string } | null;
};

const SOURCE_KIND_SET: ReadonlySet<string> = new Set(SOURCE_KINDS);

/** The invite dialog (prototype `invite-applicants` and `srcLinksBlock`): links with their counts, totals and the message. */
export async function readInvite(ctx: QueryCtx, capability: Tallies, rawOrigin: string): Promise<InviteView> {
  throw new Error("not_implemented");
}

/** The job's plain link, made on first use. Refused (`invite_inactive`) unless the invite is open. */
async function plainLink(ctx: MutationCtx, state: JobState): Promise<Doc<"inviteLinks">> {
  if (!state.live) return fail("invite_inactive");
  const rows = await jobLinks(ctx, state.job._id, state.job.companyId);
  const existing = rows.find((l) => l.kind === "ats");
  if (existing) return existing;
  const id = await ctx.db.insert("inviteLinks", { companyId: state.job.companyId, jobId: state.job._id, code: await freshCode(ctx), kind: "ats", label: "", opened: 0, started: 0, createdAt: Date.now() });
  return (await ctx.db.get(id))!;
}

async function freshCode(ctx: QueryCtx): Promise<string> {
  for (;;) {
    const code = newCode();
    if (!(await ctx.db.query("inviteLinks").withIndex("by_code", (q) => q.eq("code", code)).first())) return code;
  }
}

/** Makes the job's plain invite link if it has none (the dialog calls this when it opens). */
export async function ensureInviteLink(ctx: MutationCtx, capability: Tallies): Promise<void> {
  throw new Error("not_implemented");
}

/** Adds a tagged source link (prototype `src-add-form`): a kind other than the plain link, and an optional name. */
export async function addSourceLink(ctx: MutationCtx, capability: Tallies, kind: string, rawLabel: string): Promise<{ id: Id<"inviteLinks"> }> {
  throw new Error("not_implemented");
}

/** Removes a source link nobody has used (opened or started); a used link stays (spec 6c). */
export async function removeSourceLink(ctx: MutationCtx, capability: Tallies, rawLinkId: string): Promise<void> {
  throw new Error("not_implemented");
}

/**
 * "Email applicants from Truthboard" (prototype `invite-email-form`): the addresses are checked, one invite message is
 * composed for them with the locked lines, and only the count is kept. The addresses are never stored, logged or
 * returned. Rate limited per company (`invite.email`, one token per address).
 * TODO(EM1): hand each address and the composed message to the email sender here, in this request; nothing is sent yet.
 */
export async function emailApplicants(ctx: MutationCtx, capability: Tallies, rawEmails: string, rawOrigin: string): Promise<{ count: number }> {
  throw new Error("not_implemented");
}

// ---- Employer: the caller's own referral link (`employer.inviteTallies`, view `ownReferral`) ----

export type OwnReferral = {
  open: boolean;
  jobTitle: string;
  link: { url: string; named: boolean; name: string | null; counts: ReferrerView } | null;
  /** The referral message for the referrer to send themselves, with its locked lines; null without a link or while closed. */
  message: { subject: string; body: string } | null;
};

async function ownReferralLink(ctx: QueryCtx, jobId: Id<"jobs">, companyId: Id<"companies">, actorId: Id<"users">) {
  const rows = await ctx.db.query("inviteLinks").withIndex("by_job_member", (q) => q.eq("jobId", jobId).eq("memberId", actorId)).take(2);
  return rows.find((row) => row.kind === "referral" && row.companyId === companyId) ?? null;
}

/** The referrer's own link, counts (only once no one person's choice can show) and message. */
export async function readOwnReferral(ctx: QueryCtx, capability: Tallies, rawOrigin: string): Promise<OwnReferral> {
  throw new Error("not_implemented");
}

/** Makes the caller's one referral link for the job (prototype `ref-get`); a second call keeps the first. */
export async function createOwnReferral(ctx: MutationCtx, capability: Tallies): Promise<void> {
  throw new Error("not_implemented");
}

/**
 * The referrer opts in to being named to people they refer, with the name to show (core `referrerName`), or out
 * (null). Off by default (spec 6c).
 */
export async function setOwnReferrerName(ctx: MutationCtx, capability: Tallies, rawName: string | null): Promise<void> {
  throw new Error("not_implemented");
}

// ---- Public: the invite page (`public.invite`) ----

export type InvitePage =
  | { state: "inactive" }
  | {
      state: "open";
      company: string;
      jobTitle: string;
      place: string;
      employmentType: string;
      workMode: string;
      pay: { min: number | null; max: number | null; period: "year" | "hour" };
      requirements: { name: string; evidence: string }[];
      /** A referral link: whether the referrer agreed to be named (the name itself comes from `readInviteReferrer`). */
      referral: { canShow: boolean } | null;
    };

async function liveLink(ctx: QueryCtx, code: string): Promise<{ link: Doc<"inviteLinks">; state: JobState } | null> {
  if (typeof code !== "string" || !INVITE_CODE.test(code)) return null;
  const link = await ctx.db.query("inviteLinks").withIndex("by_code", (q) => q.eq("code", code)).first();
  if (!link) return null;
  const job = await ctx.db.get(link.jobId);
  if (!job || job.companyId !== link.companyId) return null;
  const state = await jobState(ctx, job);
  return state.live ? { link, state } : null;
}

async function requirePublic(ctx: QueryCtx): Promise<void> {
  const decision = await authorize(ctx, { op: "public.invite" });
  if (!decision.allowed) return fail("forbidden");
  requireCapability(decision.capability, "public.invite", {});
}

/** The invite page (prototype `invitePage`): the job and its published requirements, or nothing. Never a count. */
export async function readInvitePage(ctx: QueryCtx, code: string): Promise<InvitePage> {
  throw new Error("not_implemented");
}

/** "Show who referred me": the referrer's chosen name, only if they opted in (and are still on the team). */
export async function readInviteReferrer(ctx: QueryCtx, code: string): Promise<{ name: string } | null> {
  throw new Error("not_implemented");
}

/**
 * Counts a visit to the invite page as "opened": once per link per browser (a hash of the link and the browser id, so
 * one browser can't be followed across links), never for a member of the job's company previewing it, and within the
 * `invite.open` rate limit per link. Best effort: anything else counts nothing and is not an error.
 */
export async function countInviteOpen(ctx: MutationCtx, code: string, browser: string): Promise<{ counted: boolean }> {
  throw new Error("not_implemented");
}

// ---- Candidate: their own invites (`candidate.self`) ----

function candidateOf(capability: Self): Id<"users"> {
  const checked = requireCapability(capability, "candidate.self", {});
  return requireActor(checked).userId;
}

/**
 * The candidate presses start on an invite page (prototype `invite-start`): one invite per candidate and job, and the
 * link's `started` tally moves once. Starting again, from any link of the same job, changes nothing.
 */
export async function startInvite(ctx: MutationCtx, capability: Self, code: string): Promise<{ inviteId: Id<"candidateInvites"> }> {
  throw new Error("not_implemented");
}

async function approvedSamples(ctx: QueryCtx, candidateId: Id<"users">): Promise<number> {
  const receipts = await ctx.db.query("receipts").withIndex("by_candidate", (q) => q.eq("candidateId", candidateId)).take(RECEIPTS_SCAN);
  return receipts.filter((r) => r.state === "approved").length;
}

async function readyOf(ctx: QueryCtx, candidateId: Id<"users">): Promise<boolean> {
  const settings = await ctx.db.query("candidateSettings").withIndex("by_user", (q) => q.eq("userId", candidateId)).unique();
  return readyForEmployers({ consent: settings?.consent, rightsAttestedAt: settings?.rightsAttestedAt });
}

export type OwnInvite = {
  id: Id<"candidateInvites">;
  company: string;
  jobTitle: string;
  /** The job is still open: published at an approved company. */
  open: boolean;
  shared: boolean;
  sharedAt: number | null;
  /** Why "Share with this job" is not available yet, or null. */
  shareProblem: ShareProblem | null;
  /** A referral: whether the referrer agreed to be named, and their name once the candidate chose to see it. */
  referral: { canShow: boolean; name: string | null } | null;
};

/** The candidate's own invites (prototype `inviteBanner`), newest first. */
export async function readOwnInvites(ctx: QueryCtx, capability: Self): Promise<OwnInvite[]> {
  throw new Error("not_implemented");
}

async function ownInvite(ctx: QueryCtx, candidateId: Id<"users">, rawId: string): Promise<Doc<"candidateInvites">> {
  const id = ctx.db.normalizeId("candidateInvites", rawId);
  const row = id ? await ctx.db.get(id) : null;
  if (!row || row.candidateId !== candidateId) return fail("forbidden");
  return row!;
}

/**
 * Share or stop sharing approved work with an invited job (prototype `invite-share`, `invite-unshare`). Sharing needs
 * the job still open, confirmed sharing choices and at least one approved sample; stopping always works.
 * TODO(CP2, R1): CP2 shows and records the AI pre-use notice before a first share with a ratings-on job; until then
 * nothing is rated (R1 isn't built), and R1 must not rate a share that has no recorded notice.
 */
export async function setInviteSharing(ctx: MutationCtx, capability: Self, rawId: string, share: boolean): Promise<void> {
  throw new Error("not_implemented");
}

/** "Show who referred me": the candidate's choice to see the referrer's name (shown only while the referrer opts in). */
export async function setShowReferrer(ctx: MutationCtx, capability: Self, rawId: string, show: boolean): Promise<void> {
  throw new Error("not_implemented");
}

/** The candidate's invites for the export (C4): every field of their own rows, with the job and company names. */
export async function exportOwnInvites(ctx: QueryCtx, candidateId: Id<"users">) {
  throw new Error("not_implemented");
}

/** Ends invite shares made for a closed job, up to `limit` rows; returns how many ended and whether more remain. */
export async function endInviteShares(ctx: MutationCtx, jobId: Id<"jobs">, closedAt: number, limit: number): Promise<{ ended: number; more: boolean }> {
  throw new Error("not_implemented");
}
