import { TEMPLATES, TEMPLATE_KINDS, canRevealRole, closureEffectiveAt, closureNameMatches, exportFresh, policyGaps, securityPolicyProblem } from "@truthboard/core";
import { ConvexError } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { recordSecurityChange } from "./accountSecurity";
import type { PolicyGap } from "./accountSecurityTypes";
import type { Capability } from "./contract";
import { requireActor, requireCapability } from "./guards";
import { candidateGate } from "./index";
import { RATE_LIMITS, rateLimitedError, takeTokens } from "./rateLimit";
import { verifiedEmail } from "../identity/verifiedEmail";
import { companyPolicy, memberGaps, twoStepOn } from "./securityState";

/**
 * AC1: Settings → Security and Settings → Data (prototype accounts.js). Admin only: every reader and writer takes an
 * `employer.companySettings` capability, which `authorize` gives only to an active Admin of the company who meets its
 * security policy, and checks it first. The company comes from the capability, never from the browser.
 *
 * Every change goes to the acting Admin's security log, the company audit log (areas `security` and `data`) and the
 * hash-chained auditLog; a save that changes nothing writes nothing.
 *
 * The export is built on request and never stored (only who exported, when, and counts). It holds a candidate's identity
 * only for a job they were revealed for while that reveal is active, and no candidate id; nothing from another company.
 */
type Settings = Capability<"employer.companySettings">;

export type SecurityPolicyView = { requireTwoStep: boolean; sessionHours: number; domainOnly: boolean };
export type SecurityView = {
  policy: SecurityPolicyView;
  domain: string | null;
  domainVerified: boolean;
  gaps: { email: string | null; name: string | null; role: "admin" | "recruiter" | "hiring_manager"; gaps: PolicyGap[] }[];
};

export type CompanyExport = {
  exportedAt: number;
  company: { name: string; domain: string | null; website: string | null; status: string; domainVerified: boolean };
  jobs: {
    id: Id<"jobs">;
    title: string;
    status: string;
    closedAt: number | null;
    requirements: { name: string; description: string; core: boolean; weight: number | null }[];
    revealedCandidates: { name: string | null; linkedIn: string | null; revealedAt: number }[];
  }[];
  team: { email: string | null; name: string | null; role: string; status: string }[];
  auditLog: { at: number; area: string; action: string; by: string | null; changes: { field: string; from: string; to: string }[] }[];
  resultsTotals: { jobs: number; published: number; closed: number; revealed: number };
  settings: {
    securityPolicy: SecurityPolicyView;
    approvals: { approver: string; secondOk: boolean };
    defaults: { minSamples: number | null; timeZone: string | null };
    templates: { kind: string; subject: string; intro: string }[];
  };
  excluded: { what: string; why: string }[];
  truncated: { jobs: boolean; team: boolean; auditLog: boolean; revealed: boolean };
};

export type ClosureView = {
  status: "none" | "scheduled" | "running" | "cancelled" | "closed";
  startedAt: number | null;
  requestedAt: number | null;
  requestedBy: string | null;
  effectiveAt: number | null;
  closedAt: number | null;
  jobsClosed: number | null;
  lastExportAt: number | null;
  lastExportBy: string | null;
  companyName: string;
};

export type SecurityPolicyInput = SecurityPolicyView;

/**
 * Caps for one export, which is one transaction: Convex limits how much one function reads (documents and calls). Each
 * revealed candidate costs a full candidate-gate check, so reveals have one budget across every job. Anything past a
 * cap is flagged in `truncated`. An export that hit a cap still counts as the export closing needs.
 */
export const EXPORT_JOBS = 100;
export const EXPORT_TEAM = 300;
export const EXPORT_AUDIT = 1000;
export const EXPORT_REVEALS = 200;

/** What the export leaves out, and why (prototype CX_EXCLUDED). */
export const EXPORT_EXCLUDED: readonly { what: string; why: string }[] = Object.freeze([
  { what: "Identity of candidates you haven’t revealed", why: "Identity stays hidden until a reveal, and a reveal belongs to one job. A candidate revealed for one job stays masked for every other job." },
  { what: "Candidates’ work samples and excerpts", why: "They belong to the candidates, who shared them to be read in Truthboard for one job." },
  { what: "AI ratings per candidate", why: "They’re hiring records the operator of this Truthboard keeps for 4 years. Results are included as totals." },
  { what: "Self-identification answers", why: "They’re never shown to employers, only counted in audit totals." },
]);

const fail = (code: string): never => {
  throw new ConvexError(code);
};

function settingsCompany(capability: Settings): { actorId: Id<"users">; companyId: Id<"companies"> } {
  const checked = requireCapability(capability, "employer.companySettings", {});
  return { actorId: requireActor(checked).userId, companyId: checked.companyId };
}

async function companyOf(ctx: QueryCtx, companyId: Id<"companies">): Promise<Doc<"companies">> {
  const company = await ctx.db.get(companyId);
  return company ?? fail("company_not_found");
}

const members = (ctx: QueryCtx, companyId: Id<"companies">, cap = EXPORT_TEAM) =>
  ctx.db.query("memberships").withIndex("by_company_user", (q) => q.eq("companyId", companyId)).take(cap + 1);

const nameOf = async (ctx: QueryCtx, userId: Id<"users">) =>
  (await ctx.db.query("accountProfiles").withIndex("by_user", (q) => q.eq("userId", userId)).unique())?.name ?? null;

/** A member's work email for a log line, by user id: never a user id. */
async function emailOf(ctx: QueryCtx, companyId: Id<"companies">, userId: Id<"users"> | undefined): Promise<string | null> {
  if (!userId) return null;
  const m = await ctx.db.query("memberships").withIndex("by_company_user", (q) => q.eq("companyId", companyId).eq("userId", userId)).unique();
  return m?.email ?? null;
}

type CompanyRoleName = "admin" | "recruiter" | "hiring_manager";
const isCompanyRole = (role: string): role is CompanyRoleName => role === "admin" || role === "recruiter" || role === "hiring_manager";

async function gapsFor(ctx: QueryCtx, m: Doc<"memberships">, policy: SecurityPolicyView, domain: string | null): Promise<PolicyGap[]> {
  const twoStep = policy.requireTwoStep && canRevealRole(m.role) ? await twoStepOn(ctx, m.userId) : false;
  return policyGaps(policy, { role: m.role, twoStep, email: m.email ?? null }, domain);
}

export async function readSecurity(ctx: QueryCtx, capability: Settings): Promise<SecurityView> {
  const { companyId } = settingsCompany(capability);
  const company = await companyOf(ctx, companyId);
  const policy = await companyPolicy(ctx, companyId);
  const gaps: SecurityView["gaps"] = [];
  for (const m of await members(ctx, companyId)) {
    if (m.status !== "active" || !isCompanyRole(m.role)) continue;
    const found = await gapsFor(ctx, m, policy, company.domain ?? null);
    if (found.length > 0) gaps.push({ email: m.email ?? null, name: await nameOf(ctx, m.userId), role: m.role, gaps: found });
  }
  return { policy, domain: company.domain ?? null, domainVerified: company.domainVerified === true, gaps };
}

/**
 * Saves the company's security policy. The acting Admin must already meet the policy they save
 * (`admin_must_meet_policy`), which also means the company always keeps at least one Admin who can act.
 *
 * The list of teammates who don't meet it (`readSecurity`) uses each one's work email on record, as Truthboard can't
 * know which email another person will sign in with; access itself is decided by each session's own email.
 */
export async function saveSecurityPolicy(ctx: MutationCtx, capability: Settings, input: SecurityPolicyInput): Promise<void> {
  const { actorId, companyId } = settingsCompany(capability);
  const company = await companyOf(ctx, companyId);
  const next: SecurityPolicyView = { requireTwoStep: input.requireTwoStep === true, sessionHours: input.sessionHours, domainOnly: input.domainOnly === true };
  const problem = securityPolicyProblem(next, { domainVerified: company.domainVerified === true });
  if (problem) fail(problem);
  const own = await ctx.db.query("memberships").withIndex("by_company_user", (q) => q.eq("companyId", companyId).eq("userId", actorId)).unique();
  // The saving Admin as this session stands: domain-only checks the email they signed in with.
  if (!own || (await memberGaps(ctx, own, company, () => verifiedEmail(ctx), next)).length > 0) fail("admin_must_meet_policy");
  const was = await companyPolicy(ctx, companyId);
  const changes = (["requireTwoStep", "sessionHours", "domainOnly"] as const)
    .filter((field) => next[field] !== was[field])
    .map((field) => ({ field, from: String(was[field]), to: String(next[field]) }));
  if (changes.length === 0) return;
  const row = await ctx.db.query("securityPolicies").withIndex("by_company", (q) => q.eq("companyId", companyId)).unique();
  const fields = { ...next, updatedAt: Date.now(), updatedBy: actorId };
  if (row) await ctx.db.patch(row._id, fields);
  else await ctx.db.insert("securityPolicies", { companyId, ...fields });
  await recordSecurityChange(ctx, { userId: actorId, kind: "policy_changed", companyId, area: "security", changes });
}

/** Builds the company export for an Admin, records who exported and when, and returns it (never stored). */
export async function exportCompany(ctx: MutationCtx, capability: Settings): Promise<CompanyExport> {
  const { actorId, companyId } = settingsCompany(capability);
  const company = await companyOf(ctx, companyId);
  await limitCompany(ctx, "company.export", companyId);
  const now = Date.now();

  const jobRows = await ctx.db.query("jobs").withIndex("by_company", (q) => q.eq("companyId", companyId)).take(EXPORT_JOBS + 1);
  let revealedTotal = 0;
  let revealedCut = false;
  // Candidate-gate checks left: one budget for the whole export.
  let budget = EXPORT_REVEALS;
  const jobs: CompanyExport["jobs"] = [];
  for (const job of jobRows.slice(0, EXPORT_JOBS)) {
    // Only the reveals made for this job, and still active: an ended reveal's identity isn't the company's any more.
    // One more than the budget left, so a reveal left out is known (with no budget left, one read says whether any is).
    const grants = await ctx.db.query("revealGrants").withIndex("by_job", (q) => q.eq("jobId", job._id).eq("status", "active")).take(budget + 1);
    if (grants.length > budget) revealedCut = true;
    const seen = new Set<string>();
    const revealedCandidates: CompanyExport["jobs"][number]["revealedCandidates"] = [];
    for (const g of grants.slice(0, budget)) {
      if (g.companyId !== companyId || seen.has(g.candidateId)) continue;
      seen.add(g.candidateId);
      // A reveal doesn't outlast the candidate's own choices: hidden, consent withdrawn, a policy hold, a block or not
      // eligible any more, and their identity stays out, as it does everywhere else the company reads.
      budget -= 1;
      if ((await candidateGate(ctx, { companyId, jobId: job._id, candidateId: g.candidateId })) !== null) continue;
      const profile = await ctx.db.query("candidateProfiles").withIndex("by_user", (q) => q.eq("userId", g.candidateId)).unique();
      revealedCandidates.push({ name: profile?.name ?? null, linkedIn: profile?.linkedinUrl ?? null, revealedAt: g.createdAt });
    }
    revealedTotal += revealedCandidates.length;
    jobs.push({
      id: job._id,
      title: job.draft.title,
      status: job.status,
      closedAt: job.closedAt ?? null,
      requirements: job.draft.requirements.map((r) => ({ name: r.name, description: r.evidence, core: r.kind === "core", weight: r.weight })),
      revealedCandidates,
    });
  }

  const memberRows = await members(ctx, companyId);
  const team: CompanyExport["team"] = [];
  for (const m of memberRows.slice(0, EXPORT_TEAM)) {
    if (!isCompanyRole(m.role)) continue;
    team.push({ email: m.email ?? null, name: await nameOf(ctx, m.userId), role: m.role, status: m.status });
  }
  const emailByUser = new Map(memberRows.map((m) => [m.userId as string, m.email ?? null]));

  const auditRows = await ctx.db.query("companyAudit").withIndex("by_company", (q) => q.eq("companyId", companyId)).order("desc").take(EXPORT_AUDIT + 1);
  const auditLog = auditRows.slice(0, EXPORT_AUDIT).map((e) => ({
    at: e.at,
    area: e.area,
    action: e.action,
    by: e.actorId ? (emailByUser.get(e.actorId) ?? null) : "Truthboard",
    changes: (e.changes ?? []).map((c) => ({ field: c.field, from: c.from, to: c.to })),
  }));

  const settingsRow = await ctx.db.query("companySettings").withIndex("by_company", (q) => q.eq("companyId", companyId)).first();
  const templates = TEMPLATE_KINDS.flatMap((kind) => {
    const saved = settingsRow?.templates?.[kind];
    return [{ kind, subject: saved?.subject ?? TEMPLATES[kind].subject, intro: saved?.intro ?? TEMPLATES[kind].intro }];
  });

  const data: CompanyExport = {
    exportedAt: now,
    company: { name: company.name, domain: company.domain ?? null, website: company.website ?? null, status: company.status, domainVerified: company.domainVerified === true },
    jobs,
    team,
    auditLog,
    resultsTotals: {
      jobs: jobs.length,
      published: jobs.filter((j) => j.status === "published").length,
      closed: jobs.filter((j) => j.status === "closed").length,
      revealed: revealedTotal,
    },
    settings: {
      securityPolicy: await companyPolicy(ctx, companyId),
      approvals: {
        approver: settingsRow?.jobRequestApproverId ? (emailByUser.get(settingsRow.jobRequestApproverId) ?? "a former teammate") : "any",
        secondOk: settingsRow?.secondRevealOk === true,
      },
      defaults: { minSamples: settingsRow?.defaultMinSamples ?? null, timeZone: settingsRow?.timeZone ?? null },
      templates,
    },
    excluded: EXPORT_EXCLUDED.map((e) => ({ what: e.what, why: e.why })),
    truncated: { jobs: jobRows.length > EXPORT_JOBS, team: memberRows.length > EXPORT_TEAM, auditLog: auditRows.length > EXPORT_AUDIT, revealed: revealedCut },
  };

  await ctx.db.insert("companyExports", { companyId, by: actorId, at: now, jobs: jobs.length, team: team.length, auditEntries: auditLog.length, revealed: revealedTotal });
  await recordSecurityChange(ctx, {
    userId: actorId,
    kind: "company_exported",
    detail: `${jobs.length} jobs, ${team.length} teammates`,
    companyId,
    area: "data",
  });
  return data;
}

const latestClosure = (ctx: QueryCtx, companyId: Id<"companies">) =>
  ctx.db.query("companyClosures").withIndex("by_company", (q) => q.eq("companyId", companyId)).order("desc").first();
const latestExport = (ctx: QueryCtx, companyId: Id<"companies">) =>
  ctx.db.query("companyExports").withIndex("by_company", (q) => q.eq("companyId", companyId)).order("desc").first();

export async function readClosure(ctx: QueryCtx, capability: Settings): Promise<ClosureView> {
  const { companyId } = settingsCompany(capability);
  const company = await companyOf(ctx, companyId);
  const closure = await latestClosure(ctx, companyId);
  const lastExport = await latestExport(ctx, companyId);
  return {
    status: closure?.status ?? "none",
    startedAt: closure?.startedAt ?? null,
    requestedAt: closure?.requestedAt ?? null,
    requestedBy: closure ? await emailOf(ctx, companyId, closure.requestedBy) : null,
    effectiveAt: closure?.effectiveAt ?? null,
    closedAt: closure?.closedAt ?? null,
    jobsClosed: closure?.jobsClosed ?? null,
    lastExportAt: lastExport?.at ?? null,
    lastExportBy: lastExport ? await emailOf(ctx, companyId, lastExport.by) : null,
    companyName: company.name,
  };
}

async function requireFreshExport(ctx: QueryCtx, companyId: Id<"companies">): Promise<void> {
  const lastExport = await latestExport(ctx, companyId);
  if (!exportFresh(lastExport?.at ?? null, Date.now())) fail("export_required");
}

/** Per-company rate limits on the export and on scheduling or cancelling closure (`company.export`, `company.closure`). */
async function limitCompany(ctx: MutationCtx, use: "company.export" | "company.closure", companyId: Id<"companies">): Promise<void> {
  const rule = RATE_LIMITS[use];
  const decision = await takeTokens(ctx, { use, subject: companyId, limit: { capacity: rule.capacity, refillEveryMs: rule.refillEveryMs } });
  if (!decision.ok) throw new ConvexError(rateLimitedError(decision.retryAfterMs));
}

/**
 * Schedules the company's closure 14 days out. Needs an export from the last 30 days and the company's name typed;
 * the `company.closure` job (convex/authz/companyClosure.ts) runs it on the date. Not for a suspended company: the
 * operator reinstates it first, so closing never hides a suspension. TODO(NT1): tell the company's Admins it is
 * scheduled, and again before it runs.
 */
export async function scheduleClosure(ctx: MutationCtx, capability: Settings, typedName: string): Promise<void> {
  const { actorId, companyId } = settingsCompany(capability);
  const company = await companyOf(ctx, companyId);
  await limitCompany(ctx, "company.closure", companyId);
  if (company.status === "suspended") fail("company_suspended");
  await requireFreshExport(ctx, companyId);
  const latest = await latestClosure(ctx, companyId);
  if (latest?.status === "scheduled" || latest?.status === "running") fail("closure_scheduled");
  if (!closureNameMatches(typedName, company.name)) fail("name_mismatch");
  const now = Date.now();
  const effectiveAt = closureEffectiveAt(now);
  await ctx.db.insert("companyClosures", { companyId, status: "scheduled", requestedAt: now, requestedBy: actorId, effectiveAt });
  await recordSecurityChange(ctx, {
    userId: actorId,
    kind: "closure_scheduled",
    companyId,
    area: "data",
    changes: [{ field: "closure", from: "none", to: new Date(effectiveAt).toISOString() }],
  });
}

/**
 * Cancels a scheduled closure. Cancelling is the safe direction, so it needs no export. Refused once the runner has
 * started (`closure_started`): some jobs may already be closed.
 */
export async function cancelClosure(ctx: MutationCtx, capability: Settings): Promise<void> {
  const { actorId, companyId } = settingsCompany(capability);
  await companyOf(ctx, companyId);
  await limitCompany(ctx, "company.closure", companyId);
  const closure = await latestClosure(ctx, companyId);
  if (closure?.status === "running" || (closure?.status === "scheduled" && (closure.jobsClosed ?? 0) > 0)) return fail("closure_started");
  if (!closure || closure.status !== "scheduled") return fail("closure_not_scheduled");
  await ctx.db.patch(closure._id, { status: "cancelled", cancelledAt: Date.now(), cancelledBy: actorId });
  await recordSecurityChange(ctx, {
    userId: actorId,
    kind: "closure_cancelled",
    companyId,
    area: "data",
    changes: [{ field: "closure", from: new Date(closure.effectiveAt).toISOString(), to: "cancelled" }],
  });
}
