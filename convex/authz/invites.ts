import {
  LINK_KIND_LABEL,
  SMALL_COUNT_MIN,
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
import { isLoopbackUrl } from "./loopback";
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
/**
 * Candidate-gate checks per read, across every link the read counts (plain, sources and referrals together): each check
 * is several reads, so the whole read stays bounded however many people share. Past the budget a count is a lower
 * bound and comes with `sharedMore`, shown as "at least N" (like J2's `REVEAL_COUNT_CAP`).
 */
export const SHARED_GATE_CHECKS = 200;
/** The shortest `INVITE_OPEN_SECRET` that counts opens; anything shorter (or unset) counts nothing. */
export const INVITE_OPEN_SECRET_MIN = 32;
/**
 * The fixed value local e2e uses (`scripts/e2e-prepare.mjs`). It is public, so it counts nothing unless the deployment
 * is local (loopback `CONVEX_CLOUD_URL`), as the e2e seeding guard checks: copying it to a real deployment does no harm.
 */
export const PUBLIC_TEST_OPEN_SECRET = "test-only-invite-open-secret-for-local-e2e";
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
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return fail("invalid_request");
  }
  if ((url.protocol !== "https:" && url.protocol !== "http:") || url.origin !== raw) fail("invalid_request");
  return url.origin;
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

/** The job's published title, or null when no published version exists (the draft is never used). */
async function publishedTitle(ctx: QueryCtx, job: Doc<"jobs">): Promise<string | null> {
  if (job.publishedVersion === undefined) return null;
  const version = await ctx.db.query("jobVersions").withIndex("by_job", (q) => q.eq("jobId", job._id).eq("version", job.publishedVersion!)).first();
  return version?.content.title ?? null;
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

/** What is left of a read's `SHARED_GATE_CHECKS`. */
type GateBudget = { left: number };
const gateBudget = (): GateBudget => ({ left: SHARED_GATE_CHECKS });

/**
 * Candidates currently sharing through a link, each through the candidate gate, spending the read's budget. Counts
 * only. `more`: sharers were left unchecked, so `shared` is a lower bound.
 */
async function sharedThrough(ctx: QueryCtx, link: Doc<"inviteLinks">, budget: GateBudget): Promise<{ shared: number; more: boolean }> {
  const rows = await ctx.db.query("candidateInvites").withIndex("by_link_shared", (q) => q.eq("linkId", link._id).eq("shared", true)).take(budget.left + 1);
  const checked = rows.slice(0, budget.left);
  budget.left -= checked.length;
  let shared = 0;
  for (const row of checked) if ((await candidateGate(ctx, { companyId: row.companyId, jobId: row.jobId, candidateId: row.candidateId })) === null) shared++;
  return { shared, more: rows.length > checked.length };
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
  /** `shared` is a lower bound ("at least"): the read's gate-check budget ran out. Always false for a hidden count. */
  sharedMore: boolean;
  removable: boolean;
};

export type InviteView = {
  open: boolean;
  jobTitle: string;
  links: InviteLinkRow[];
  /** Every referral link of the job pooled into one row (no referrer is named), or null when there is none. */
  referrals: { links: number; opened: number; started: number; shared: number | null; sharedMore: boolean } | null;
  /**
   * The job's totals. `shared` is null whenever any row's shared count is hidden or fewer than 3 started in all, since
   * the total would give a hidden count away (spec 6c).
   */
  totals: { opened: number; started: number; shared: number | null; sharedMore: boolean };
  emailed: number;
  /** The invite message for the ATS auto-reply or applicant email, with its locked lines; null while the invite is closed. */
  message: { subject: string; body: string } | null;
};

const SOURCE_KIND_SET: ReadonlySet<string> = new Set(SOURCE_KINDS);

/** The invite dialog (prototype `invite-applicants` and `srcLinksBlock`): links with their counts, totals and the message. */
export async function readInvite(ctx: QueryCtx, capability: Tallies, rawOrigin: string): Promise<InviteView> {
  const { companyId, jobId } = jobScope(capability);
  const origin = siteOrigin(rawOrigin);
  const state = await jobStateOf(ctx, jobId);
  const all = await jobLinks(ctx, jobId, companyId);
  const plain = all.find((l) => l.kind === "ats") ?? null;
  const sources = all.filter((l) => SOURCE_KIND_SET.has(l.kind)).sort((a, b) => a.createdAt - b.createdAt);
  const refs = all.filter((l) => l.kind === "referral");
  const listed = [...(plain ? [plain] : []), ...sources];
  const budget = gateBudget();
  const tallies: { opened: number; started: number; shared: number; more: boolean }[] = [];
  for (const link of listed) tallies.push({ opened: link.opened, started: link.started, ...(await sharedThrough(ctx, link, budget)) });
  const pooled = { opened: 0, started: 0, shared: 0, more: false };
  for (const link of refs) {
    const counted = await sharedThrough(ctx, link, budget);
    pooled.opened += link.opened;
    pooled.started += link.started;
    pooled.shared += counted.shared;
    pooled.more ||= counted.more;
  }
  const rows = refs.length ? [...tallies, pooled] : tallies;
  const hide = hiddenShared(rows);
  const sum = rows.reduce((a, r) => ({ opened: a.opened + r.opened, started: a.started + r.started, shared: a.shared + r.shared, more: a.more || r.more }), { opened: 0, started: 0, shared: 0, more: false });
  const totalHidden = hide.some(Boolean) || sum.started < SMALL_COUNT_MIN;
  const totals = { opened: sum.opened, started: sum.started, shared: totalHidden ? null : sum.shared, sharedMore: !totalHidden && sum.more };
  const last = rows.length - 1;
  const message = state.live && plain ? await composed(ctx, "invite", state, inviteUrl(origin, plain.code)) : null;
  return {
    open: state.live,
    jobTitle: state.content.title,
    links: listed.map((link, i) => ({
      id: link._id,
      kind: link.kind,
      label: link.label ? `${LINK_KIND_LABEL[link.kind]}: ${link.label}` : LINK_KIND_LABEL[link.kind],
      name: link.label,
      url: inviteUrl(origin, link.code),
      opened: tallies[i]!.opened,
      started: tallies[i]!.started,
      shared: hide[i] ? null : tallies[i]!.shared,
      sharedMore: !hide[i] && tallies[i]!.more,
      removable: link.kind !== "ats" && link.opened === 0 && link.started === 0,
    })),
    referrals: refs.length ? { links: refs.length, opened: pooled.opened, started: pooled.started, shared: hide[last] ? null : pooled.shared, sharedMore: !hide[last] && pooled.more } : null,
    totals,
    emailed: plain?.emailed ?? 0,
    message: message ? { subject: message.subject, body: message.body } : null,
  };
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
  const { jobId } = jobScope(capability);
  await plainLink(ctx, await jobStateOf(ctx, jobId));
}

/** Adds a tagged source link (prototype `src-add-form`): a kind other than the plain link, and an optional name. */
export async function addSourceLink(ctx: MutationCtx, capability: Tallies, kind: string, rawLabel: string): Promise<{ id: Id<"inviteLinks"> }> {
  const { actorId, companyId, jobId } = jobScope(capability);
  if (!SOURCE_KIND_SET.has(kind)) fail("invalid_request");
  const label = sourceLabel(rawLabel);
  if ("problem" in label) return fail(label.problem);
  const state = await jobStateOf(ctx, jobId);
  await plainLink(ctx, state);
  const sources = (await jobLinks(ctx, jobId, companyId)).filter((l) => SOURCE_KIND_SET.has(l.kind));
  if (sources.length >= MAX_SOURCE_LINKS) fail("source_limit");
  const id = await ctx.db.insert("inviteLinks", {
    companyId, jobId, code: await freshCode(ctx), kind: kind as InviteLinkKind, label: label.label, opened: 0, started: 0, createdAt: Date.now(),
  });
  await appendAudit(ctx, { actorId, action: "invite.source.added", targetKind: "job", targetId: jobId, reason: LINK_KIND_LABEL[kind as InviteLinkKind] });
  return { id };
}

/** Removes a source link nobody has used (opened or started); a used link stays (spec 6c). */
export async function removeSourceLink(ctx: MutationCtx, capability: Tallies, rawLinkId: string): Promise<void> {
  const { actorId, companyId, jobId } = jobScope(capability);
  const linkId = ctx.db.normalizeId("inviteLinks", rawLinkId);
  const link = linkId ? await ctx.db.get(linkId) : null;
  if (!link || link.jobId !== jobId || link.companyId !== companyId || !SOURCE_KIND_SET.has(link.kind)) return fail("forbidden");
  if (link.opened > 0 || link.started > 0) fail("link_used");
  await ctx.db.delete(link!._id);
  await appendAudit(ctx, { actorId, action: "invite.source.removed", targetKind: "job", targetId: jobId, reason: LINK_KIND_LABEL[link!.kind] });
}

/**
 * "Email applicants from Truthboard" (prototype `invite-email-form`): the addresses are checked, one invite message is
 * composed for them with the locked lines, and only the count is kept. The addresses are never stored, logged or
 * returned. Rate limited per company (`invite.email`, one token per address).
 * TODO(EM1): hand each address and the composed message to the email sender here, in this request; nothing is sent yet.
 */
export async function emailApplicants(ctx: MutationCtx, capability: Tallies, rawEmails: string, rawOrigin: string): Promise<{ count: number }> {
  const { actorId, companyId, jobId } = jobScope(capability);
  const origin = siteOrigin(rawOrigin);
  const parsed = applicantEmails(rawEmails);
  // Positions and a count only: never the pasted text, which could land in function logs.
  if ("problem" in parsed) throw new ConvexError({ code: parsed.problem, positions: parsed.positions, badCount: parsed.badCount });
  const state = await jobStateOf(ctx, jobId);
  const plain = await plainLink(ctx, state);
  const count = parsed.emails.length;
  const outcome = await rateLimitedAttempt(ctx, "invite.email", companyId, async () => {
    // TODO(EM1): for each address, send `message` (plain text, link tracking and auto-linking off), then forget it.
    const message = await composed(ctx, "invite", state, inviteUrl(origin, plain.code));
    void message;
    await ctx.db.patch(plain._id, { emailed: (plain.emailed ?? 0) + count });
    await appendAudit(ctx, { actorId, action: "invite.emailed", targetKind: "job", targetId: jobId, reason: `${count}` });
    return { ok: true as const, value: count };
  }, Math.min(count, RATE_LIMITS["invite.email"].capacity));
  return { count: outcome.ok ? outcome.value : 0 };
}

// ---- Employer: the caller's own referral link (`employer.inviteTallies`, view `ownReferral`) ----

export type OwnReferral = {
  open: boolean;
  jobTitle: string;
  /** `sharedMore`: the shared count is a lower bound ("at least"); false while it is hidden. */
  link: { url: string; named: boolean; name: string | null; counts: ReferrerView; sharedMore: boolean } | null;
  /** The referral message for the referrer to send themselves, with its locked lines; null without a link or while closed. */
  message: { subject: string; body: string } | null;
};

async function ownReferralLink(ctx: QueryCtx, jobId: Id<"jobs">, companyId: Id<"companies">, actorId: Id<"users">) {
  const rows = await ctx.db.query("inviteLinks").withIndex("by_job_member", (q) => q.eq("jobId", jobId).eq("memberId", actorId)).take(2);
  return rows.find((row) => row.kind === "referral" && row.companyId === companyId) ?? null;
}

/** The referrer's own link, counts (only once no one person's choice can show) and message. */
export async function readOwnReferral(ctx: QueryCtx, capability: Tallies, rawOrigin: string): Promise<OwnReferral> {
  const { actorId, companyId, jobId } = referralScope(capability);
  const origin = siteOrigin(rawOrigin);
  const state = await jobStateOf(ctx, jobId);
  const link = await ownReferralLink(ctx, jobId, companyId, actorId);
  if (!link) return { open: state.live, jobTitle: state.content.title, link: null, message: null };
  const url = inviteUrl(origin, link.code);
  const message = state.live ? await composed(ctx, "referral", state, url) : null;
  const { shared, more } = await sharedThrough(ctx, link, gateBudget());
  const counts = referrerView({ opened: link.opened, started: link.started, shared });
  return {
    open: state.live,
    jobTitle: state.content.title,
    link: { url, named: !!link.referrerName, name: link.referrerName ?? null, counts, sharedMore: counts.ready && counts.shared !== null && more },
    message: message ? { subject: message.subject, body: message.body } : null,
  };
}

/** Makes the caller's one referral link for the job (prototype `ref-get`); a second call keeps the first. */
export async function createOwnReferral(ctx: MutationCtx, capability: Tallies): Promise<void> {
  const { actorId, companyId, jobId } = referralScope(capability);
  if (await ownReferralLink(ctx, jobId, companyId, actorId)) return;
  const state = await jobStateOf(ctx, jobId);
  if (!state.live) fail("invite_inactive");
  await ctx.db.insert("inviteLinks", { companyId, jobId, code: await freshCode(ctx), kind: "referral", label: "", memberId: actorId, opened: 0, started: 0, createdAt: Date.now() });
  await appendAudit(ctx, { actorId, action: "invite.referral.created", targetKind: "job", targetId: jobId });
}

/**
 * The referrer opts in to being named to people they refer, with the name to show (core `referrerName`), or out
 * (null). Off by default (spec 6c).
 */
export async function setOwnReferrerName(ctx: MutationCtx, capability: Tallies, rawName: string | null): Promise<void> {
  const { actorId, companyId, jobId } = referralScope(capability);
  const link = await ownReferralLink(ctx, jobId, companyId, actorId);
  if (!link) return fail("forbidden");
  if (rawName === null) {
    if (link.referrerName === undefined) return;
    await ctx.db.patch(link._id, { referrerName: undefined });
    await appendAudit(ctx, { actorId, action: "invite.referral.unnamed", targetKind: "job", targetId: jobId });
    return;
  }
  const name = referrerName(rawName);
  if ("problem" in name) return fail(name.problem);
  if (link.referrerName === name.name) return;
  await ctx.db.patch(link._id, { referrerName: name.name });
  await appendAudit(ctx, { actorId, action: "invite.referral.named", targetKind: "job", targetId: jobId });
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
  await requirePublic(ctx);
  const found = await liveLink(ctx, code);
  if (!found) return { state: "inactive" };
  const { link, state } = found;
  const c = state.content;
  return {
    state: "open",
    company: state.company!.name,
    jobTitle: c.title,
    place: jobLocationLabel(c.location, c.city),
    employmentType: c.employmentType,
    workMode: c.workMode,
    pay: { min: c.payMin, max: c.payMax, period: c.payPeriod },
    requirements: c.requirements.map((r) => ({ name: r.name, evidence: r.evidence })),
    referral: link.kind === "referral" ? { canShow: (await shownReferrer(ctx, link)) !== null } : null,
  };
}

/** "Show who referred me": the referrer's chosen name, only if they opted in (and are still on the team). */
export async function readInviteReferrer(ctx: QueryCtx, code: string): Promise<{ name: string } | null> {
  await requirePublic(ctx);
  const found = await liveLink(ctx, code);
  if (!found) return null;
  const name = await shownReferrer(ctx, found.link);
  return name ? { name } : null;
}

/**
 * Whether `given` is the server's `INVITE_OPEN_SECRET`, compared in constant time (both are hashed first, so neither
 * the length nor any prefix shows in the timing). Unset, or shorter than `INVITE_OPEN_SECRET_MIN`: never (fail closed).
 * The public e2e value (`PUBLIC_TEST_OPEN_SECRET`) only on a loopback deployment.
 * TODO(F1): the owner sets the same random value in Vercel (the web server's env) and Convex; until then nothing counts.
 */
async function openSecretMatches(given: unknown): Promise<boolean> {
  const expected = process.env.INVITE_OPEN_SECRET ?? "";
  if (expected.length < INVITE_OPEN_SECRET_MIN || typeof given !== "string") return false;
  if (expected === PUBLIC_TEST_OPEN_SECRET && !isLoopbackUrl(process.env.CONVEX_CLOUD_URL)) return false;
  const [a, b] = await Promise.all([sha256Hex(expected), sha256Hex(given)]);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * Counts a visit to the invite page as "opened": once per link per browser (a hash of the link and the browser id, so
 * one browser can't be followed across links), never for a member of the job's company previewing it, and within the
 * `invite.open` rate limit per link. Only the web server's invite action can count: it passes the server-only
 * `INVITE_OPEN_SECRET`, so a direct call with made-up browser ids counts nothing and spends no tokens. Returns nothing,
 * whatever happened, so no caller learns whether a visit counted.
 * TODO(invite-opens.prune): `inviteOpens` only grows; a later sweep slice deletes rows for closed jobs (or older than
 * a set age) in pages, as JOB1's sweeps do.
 */
export async function countInviteOpen(ctx: MutationCtx, code: string, browser: string, secret: string): Promise<void> {
  await requirePublic(ctx);
  if (!(await openSecretMatches(secret))) return;
  if (typeof browser !== "string" || !BROWSER_ID.test(browser)) return;
  const found = await liveLink(ctx, code);
  if (!found) return;
  const { link } = found;
  // The employer's own preview: anyone who may see this job's referral counts is on the job's team.
  if ((await authorize(ctx, { op: "employer.inviteTallies", jobId: link.jobId, view: "ownReferral" })).allowed) return;
  const key = await sha256Hex(`${link._id}\u0000${browser}`);
  if (await ctx.db.query("inviteOpens").withIndex("by_key", (q) => q.eq("key", key)).first()) return;
  const rule = RATE_LIMITS["invite.open"];
  const decision = await takeTokens(ctx, { use: "invite.open", subject: link.code, limit: { capacity: rule.capacity, refillEveryMs: rule.refillEveryMs } });
  if (!decision.ok) return;
  await ctx.db.insert("inviteOpens", { key, at: Date.now() });
  await ctx.db.patch(link._id, { opened: link.opened + 1 });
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
  const candidateId = candidateOf(capability);
  const found = await liveLink(ctx, code);
  if (!found) return fail("invite_inactive");
  const { link } = found;
  const existing = await ctx.db.query("candidateInvites").withIndex("by_candidate_job", (q) => q.eq("candidateId", candidateId).eq("jobId", link.jobId)).first();
  if (existing) return { inviteId: existing._id };
  const inviteId = await ctx.db.insert("candidateInvites", { candidateId, companyId: link.companyId, jobId: link.jobId, linkId: link._id, startedAt: Date.now(), shared: false });
  await ctx.db.patch(link._id, { started: link.started + 1 });
  return { inviteId };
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

/** The candidate's own invites (prototype `inviteBanner`): the newest `OWN_INVITES_SHOWN`, newest first (by start). */
export async function readOwnInvites(ctx: QueryCtx, capability: Self): Promise<OwnInvite[]> {
  const candidateId = candidateOf(capability);
  const rows = await ctx.db.query("candidateInvites").withIndex("by_candidate_started", (q) => q.eq("candidateId", candidateId)).order("desc").take(OWN_INVITES_SHOWN);
  const problem = shareProblem({ approvedSamples: await approvedSamples(ctx, candidateId), readyForEmployers: await readyOf(ctx, candidateId) });
  const out: OwnInvite[] = [];
  for (const row of rows) {
    const job = await ctx.db.get(row.jobId);
    if (!job) continue;
    const state = await jobState(ctx, job);
    const link = await ctx.db.get(row.linkId);
    const name = link ? await shownReferrer(ctx, link) : null;
    out.push({
      id: row._id,
      company: state.company?.name ?? "",
      jobTitle: state.content.title,
      open: state.live,
      shared: row.shared,
      sharedAt: row.sharedAt ?? null,
      shareProblem: problem,
      referral: link?.kind === "referral" ? { canShow: name !== null, name: row.showReferrer && name !== null ? name : null } : null,
    });
  }
  return out;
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
  const candidateId = candidateOf(capability);
  const row = await ownInvite(ctx, candidateId, rawId);
  if (!share) {
    if (row.shared) await ctx.db.patch(row._id, { shared: false });
    return;
  }
  const job = await ctx.db.get(row.jobId);
  if (!job || !(await jobState(ctx, job)).live) fail("invite_inactive");
  const problem = shareProblem({ approvedSamples: await approvedSamples(ctx, candidateId), readyForEmployers: await readyOf(ctx, candidateId) });
  if (problem) fail(problem);
  if (row.shared) return;
  await ctx.db.patch(row._id, { shared: true, sharedAt: Date.now(), endedAt: undefined });
}

/** "Show who referred me": the candidate's choice to see the referrer's name (shown only while the referrer opts in). */
export async function setShowReferrer(ctx: MutationCtx, capability: Self, rawId: string, show: boolean): Promise<void> {
  const candidateId = candidateOf(capability);
  const row = await ownInvite(ctx, candidateId, rawId);
  await ctx.db.patch(row._id, { showReferrer: show });
}

/** The candidate's invites for the export (C4): every field of their own rows, with the job and company names. */
export async function exportOwnInvites(ctx: QueryCtx, candidateId: Id<"users">) {
  const rows = await ctx.db.query("candidateInvites").withIndex("by_candidate_job", (q) => q.eq("candidateId", candidateId)).collect();
  const out = [];
  for (const row of rows) {
    const job = await ctx.db.get(row.jobId);
    const company = await ctx.db.get(row.companyId);
    const link = await ctx.db.get(row.linkId);
    out.push({
      jobId: row.jobId,
      // The title candidates were shown (the published version), never an unpublished draft.
      jobTitle: job ? await publishedTitle(ctx, job) : null,
      company: company?.name ?? null,
      via: link?.kind === "referral" ? "referral" : link?.kind === "ats" ? "invite link" : "source link",
      startedAt: row.startedAt,
      shared: row.shared,
      sharedAt: row.sharedAt ?? null,
      endedAt: row.endedAt ?? null,
      showReferrer: row.showReferrer ?? false,
    });
  }
  return out;
}

/** Ends invite shares made for a closed job, up to `limit` rows; returns how many ended and whether more remain. */
export async function endInviteShares(ctx: MutationCtx, jobId: Id<"jobs">, closedAt: number, limit: number): Promise<{ ended: number; more: boolean }> {
  const rows = (await ctx.db.query("candidateInvites").withIndex("by_job_shared", (q) => q.eq("jobId", jobId).eq("shared", true)).take(limit + 1)).filter((r) => (r.sharedAt ?? 0) <= closedAt);
  const page = rows.slice(0, limit);
  for (const row of page) await ctx.db.patch(row._id, { shared: false, endedAt: closedAt });
  return { ended: page.length, more: rows.length > limit };
}
