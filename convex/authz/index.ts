import { companyNameKey, readyForEmployers } from "@truthboard/core";
import type { Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { resolveSession } from "../identity/resolveSession";
import { verifiedEmail } from "../identity/verifiedEmail";
import type { Doc } from "../_generated/dataModel";
import { policyAccepted } from "./policyState";
import { employerSessionExpired, memberGaps } from "./securityState";
import { REQUEST_ENUMS, type Actor, type Authorize, type AuthzRequest, type Capability, type CompanyRole, type DenyReason, type Operation, type RequestFor } from "./contract";

/**
 * Deny by default. Every branch below must reach an explicit `allow`; anything unexpected falls through
 * to a denial. The actor comes from the verified token and the database. Request fields only name the
 * object being asked about: the company is derived from the job, never accepted from the caller.
 */
const deny = (reason: DenyReason) => ({ allowed: false as const, reason });

// The only place a capability is made. The brand exists at the type level only. The capability echoes every field of
// the request (so it records exactly what was authorized: access, view, round, share target) plus what the server
// derived (the company from the job, the caller's company role, how they see the candidate). Derived values win.
/**
 * The request fields each operation's capability echoes: exactly the fields its request type defines, so a field a
 * caller slipped into a request (a role, a `via`, another id) never reaches a capability.
 */
const ASKED = {
  "candidate.self": [],
  "employer.maskedCandidates": ["jobId"],
  "employer.maskedCandidate": ["jobId", "candidateId"],
  "employer.identity": ["jobId", "candidateId"],
  "employer.share": ["jobId", "candidateId", "hiringManagerId"],
  "employer.sharedCandidate": ["jobId", "candidateId"],
  "employer.comment": ["jobId", "candidateId"],
  "employer.interviewFeedback": ["jobId", "candidateId", "roundId", "access"],
  "employer.jobRequest": ["companyId", "access"],
  "employer.companySettings": ["companyId"],
  "employer.jobs": ["companyId", "access"],
  "employer.results": ["jobId"],
  "employer.resultsSummary": ["companyId"],
  "employer.inviteTallies": ["jobId", "view"],
  "operator.companyMetadata": ["companyId"],
  "operator.companyQueue": [],
  "operator.manageCompany": ["companyId"],
  // Z2
  "instance.settings": [],
  "operator.aiConfig": ["area"],
  "operator.support": [],
  "operator.reports": [],
  "operator.dataRequests": [],
  "operator.policies": [],
  "employer.candidateRequest": ["jobId", "candidateId"],
  "employer.humanRating": ["jobId", "candidateId", "access"],
  "employer.companyDataRequests": ["companyId"],
  "employer.writingStyle": ["companyId"],
  "employer.branding": ["companyId"],
  "employer.email": ["companyId"],
  "self.notifications": [],
  "self.policyAcceptance": [],
  "self.account": [],
  "operator.home": [],
  "public.status": [],
  "public.policyVersions": [],
  // CP1
  "public.ratingStates": [],
  // IN1
  "public.instance": [],
  // I1
  "public.invite": [],
  // J1
  "employer.companySetup": [],
} as const satisfies { [Op in Operation]: readonly Exclude<keyof RequestFor<Op>, "op">[] };

/** (Z2) Every operation `authorize` knows, for tests that must cover each one (rights.test.ts). */
export const OPERATIONS = Object.freeze(Object.keys(ASKED) as Operation[]);

const allow = <R extends AuthzRequest>(
  request: R,
  actor: Actor,
  derived: {
    companyId?: Id<"companies">;
    jobId?: Id<"jobs">;
    candidateId?: Id<"users">;
    companyRole?: CompanyRole;
    via?: "review" | "share";
    userId?: Id<"users">;
  } = {},
) => {
  const asked: Record<string, unknown> = {};
  for (const field of ASKED[request.op] as readonly string[]) asked[field] = (request as Record<string, unknown>)[field];
  return { allowed: true as const, capability: { ...asked, ...derived, op: request.op, actor } as unknown as Capability<R["op"], R> };
};

/**
 * Candidate-level gates for an employer reading one candidate for one job: the candidate exists, is visible
 * and not deleted, has the current consent in force and rights attested (C4), does not block the company by id or by
 * name, and has an allowing eligibility decision. Per-row filters for
 * list reads must call this for every candidate, on every read.
 *
 * TODO(R1, HM1, SR1, I1, RS1): the `employer.maskedCandidates` list readers and the count readers
 * (`employer.inviteTallies`, `employer.results`, `employer.resultsSummary`) must call this per candidate, so a
 * candidate on policy hold (RC1) or without consent in force (C4) is neither listed nor counted. See the README.
 */
export async function candidateGate(
  ctx: QueryCtx,
  scope: { companyId: Id<"companies">; jobId: Id<"jobs">; candidateId: Id<"users"> },
): Promise<DenyReason | null> {
  // AC1 follow-up: a closed company's jobs show no one, whatever the candidate's own state. A job its closure skipped
  // stays published until the operator closes it, so every candidate read stops here rather than at the job.
  const company = await ctx.db.get(scope.companyId);
  if (!company) return "company_not_found";
  if (company.status === "closed") return "company_closed";
  const candidate = await ctx.db.get(scope.candidateId);
  if (!candidate || candidate.role !== "candidate") return "candidate_not_found";
  const settings = await ctx.db.query("candidateSettings").withIndex("by_user", (q) => q.eq("userId", scope.candidateId)).unique();
  if (settings?.deleted) return "candidate_deleted";
  if (!settings || !settings.visible) return "candidate_hidden";
  // C4: hidden until the current consent is accepted with every point on and publication rights are attested.
  if (!readyForEmployers({ consent: settings?.consent, rightsAttestedAt: settings?.rightsAttestedAt })) return "consent_not_in_force";
  // RC1: hidden until the current privacy notice and candidate terms are accepted (nothing is asked before the first).
  if (!(await policyAccepted(ctx, scope.candidateId, "candidate"))) return "policy_not_accepted";
  const block = await ctx.db
    .query("blocks")
    .withIndex("by_candidate_company", (q) => q.eq("candidateId", scope.candidateId).eq("companyId", scope.companyId))
    .first();
  if (block) return "candidate_blocks_company";
  // C4: a block by typed name covers whichever company has that name now, including one created after the block.
  const nameKey = companyNameKey(company.name);
  if (nameKey.length === 0) return "company_not_found";
  const nameBlock = await ctx.db
    .query("nameBlocks")
    .withIndex("by_candidate_key", (q) => q.eq("candidateId", scope.candidateId).eq("nameKey", nameKey))
    .first();
  if (nameBlock) return "candidate_blocks_company";
  const eligibility = await ctx.db
    .query("eligibilityDecisions")
    .withIndex("by_pair", (q) => q.eq("candidateId", scope.candidateId).eq("jobId", scope.jobId))
    .first();
  if (!eligibility || eligibility.outcome !== "allow") return "eligibility_not_allowed";
  return null;
}

/** Admins and Recruiters review a job's candidates (spec 6b). Hiring managers only see what was shared with them. */
const canReview = (role: CompanyRole) => role === "admin" || role === "recruiter";

/**
 * How many of a user's membership rows are read to find the active one. A user has one row per company they ever
 * joined (a rejoin reuses the row), so this is far above any real account; past it the active one is not found, and
 * the caller gets the no-company answer, never another company's. `employer.companySetup` fails closed at the cap
 * instead: a full scan with no active row can't show the account has none, so setup is refused.
 */
export const MEMBERSHIP_SCAN = 100;

/**
 * The actor's membership of a company: active, and holding a company role. `viewer` (the dropped Reviewer role) is
 * refused here, so it reaches no employer operation. The company comes from the job or the named company, and the
 * membership from the verified actor: never from the request.
 */
async function activeMembership(ctx: QueryCtx, companyId: Id<"companies">, userId: Id<"users">): Promise<{ role: CompanyRole } | { deny: DenyReason }> {
  const membership = await ctx.db
    .query("memberships")
    .withIndex("by_company_user", (q) => q.eq("companyId", companyId).eq("userId", userId))
    .unique();
  if (!membership) return { deny: "not_a_member" };
  if (membership.status !== "active") return { deny: "membership_removed" };
  if (membership.role === "viewer") return { deny: "role_cannot_review" };
  // AC1: a closed company is read-locked; a member who doesn't meet its security policy is refused until they fix it
  // in Your account (`self.account`, not a company operation).
  const company = await ctx.db.get(companyId);
  if (!company) return { deny: "company_not_found" };
  if (company.status === "closed") return { deny: "company_closed" };
  if ((await memberGaps(ctx, membership, company, () => verifiedEmail(ctx))).length > 0) return { deny: "policy_not_met" };
  return { role: membership.role };
}

/**
 * An approved, domain-verified company and a published (open) job: the first-row conditions of spec 6.6.
 * `alsoClosed` (Z2, candidate requests only) also accepts a closed job: a request routed to the employer has a legal
 * deadline that outlives the job. A draft job is never open.
 */
async function jobOpenForCandidates(ctx: QueryCtx, job: Doc<"jobs">, alsoClosed = false): Promise<DenyReason | null> {
  const company = await ctx.db.get(job.companyId);
  if (!company || company.status !== "approved") return "company_not_approved";
  if (!company.domainVerified) return "company_domain_unverified";
  if (job.status !== "published" && !(alsoClosed && job.status === "closed")) return "job_not_open";
  return null;
}

/** Hiring managers are job-scoped (spec 6b): an active assignment to this job. */
async function assignedToJob(ctx: QueryCtx, jobId: Id<"jobs">, userId: Id<"users">): Promise<boolean> {
  const rows = await ctx.db.query("jobAccess").withIndex("by_job_user", (q) => q.eq("jobId", jobId).eq("userId", userId)).collect();
  return rows.some((row) => row.status === "active");
}

/**
 * An active share of this candidate with this hiring manager for this job, made by someone who is still an active
 * Admin or Recruiter of the job's company. If the sharer leaves or changes role, the share no longer opens anything.
 */
async function activeShare(
  ctx: QueryCtx,
  scope: { companyId: Id<"companies">; jobId: Id<"jobs">; candidateId: Id<"users">; managerId: Id<"users"> },
): Promise<boolean> {
  const rows = await ctx.db
    .query("shares")
    .withIndex("by_manager_job_candidate", (q) => q.eq("hiringManagerId", scope.managerId).eq("jobId", scope.jobId).eq("candidateId", scope.candidateId))
    .collect();
  for (const row of rows) {
    if (row.status !== "active" || row.companyId !== scope.companyId) continue;
    const sharer = await activeMembership(ctx, scope.companyId, row.sharedById);
    if (!("deny" in sharer) && canReview(sharer.role)) return true;
  }
  return false;
}

/**
 * An active reveal grant on this job for this candidate, whoever revealed (interview feedback, spec 6f), held by
 * someone who is still an active Admin or Recruiter of the company.
 */
async function activeGrantOnJob(ctx: QueryCtx, companyId: Id<"companies">, jobId: Id<"jobs">, candidateId: Id<"users">): Promise<boolean> {
  const grants = await ctx.db
    .query("revealGrants")
    .withIndex("by_job_candidate", (q) => q.eq("jobId", jobId).eq("candidateId", candidateId).eq("status", "active"))
    .collect();
  for (const grant of grants) {
    if (grant.companyId !== companyId) continue;
    // A grant counts only while its holder is still an active Admin or Recruiter of this company.
    const holder = await activeMembership(ctx, companyId, grant.recruiterId);
    if (!("deny" in holder) && canReview(holder.role)) return true;
  }
  return false;
}

/**
 * Job requests may be decided by any active Admin, unless company settings name an approver who is still an active
 * Admin of this company: then only by that person (spec 6b, 6h).
 */
async function namedApproverOtherThan(ctx: QueryCtx, companyId: Id<"companies">, userId: Id<"users">): Promise<boolean> {
  const settings = await ctx.db.query("companySettings").withIndex("by_company", (q) => q.eq("companyId", companyId)).collect();
  for (const row of settings) {
    const named = row.jobRequestApproverId;
    if (!named || named === userId) continue;
    const membership = await activeMembership(ctx, companyId, named);
    if (!("deny" in membership) && membership.role === "admin") return true;
  }
  return false;
}

/** (RC1) An operation of the employer workspaces: what an employer user can't use until they accept the employer terms. */
const isEmployerOperation = (op: Operation): boolean => op.startsWith("employer.");

/** (Z2) Public operations: read-only, the same for everyone, so they never look at the session or carry an actor. */
const PUBLIC_OPS: ReadonlySet<Operation> = new Set<Operation>(["public.status", "public.policyVersions", "public.instance", "public.ratingStates", "public.invite"]);

const allowPublic = <R extends AuthzRequest>(request: R) => ({ allowed: true as const, capability: { op: request.op, actor: null } as unknown as Capability<R["op"], R> });

/** (Z2) A request field with a fixed set of values holds one of them (`REQUEST_ENUMS`). */
function requestFieldsValid(request: AuthzRequest): boolean {
  if (!Object.prototype.hasOwnProperty.call(REQUEST_ENUMS, request.op)) return true;
  const fields: Readonly<Record<string, readonly string[]>> = REQUEST_ENUMS[request.op as keyof typeof REQUEST_ENUMS];
  const asked = request as unknown as Record<string, unknown>;
  return Object.entries(fields).every(([field, allowed]) => typeof asked[field] === "string" && allowed.includes(asked[field] as string));
}

export const authorize: Authorize = async (ctx, request) => {
  if (!requestFieldsValid(request)) return deny("invalid_request");
  if (PUBLIC_OPS.has(request.op)) return allowPublic(request);
  const session = await resolveSession(ctx);
  if (session.state === "anonymous") return deny("not_authenticated");
  if (session.state === "needs-role") return deny("needs_role");
  // AC1: an employer session Truthboard hasn't recorded is not signed in.
  if (session.state === "needs-session") return deny("not_authenticated");
  const actor: Actor = { userId: session.userId as Id<"users">, role: session.role, sessionType: session.sessionType };
  // AC1: an employer session older than the company's session length has ended, for every operation.
  if (actor.role === "recruiter" && (await employerSessionExpired(ctx, actor.userId, session.sessionStartedAt))) return deny("session_expired");
  // RC1: an employer user accepts the current employer terms before any employer operation, company setup included.
  // Their own rows (`self.*`) stay open, so they can read the update and accept it.
  if (actor.role === "recruiter" && isEmployerOperation(request.op) && !(await policyAccepted(ctx, actor.userId, "employer"))) {
    return deny("policy_not_accepted");
  }

  switch (request.op) {
    case "candidate.self":
      return actor.role === "candidate" ? allow(request, actor, { candidateId: actor.userId }) : deny("wrong_role");

    case "operator.companyQueue":
    // Z2: rev 9 operator operations. No candidate, job or company scope; payloads go through operatorFields.
    case "instance.settings":
    case "operator.aiConfig":
    case "operator.support":
    case "operator.reports":
    case "operator.dataRequests":
    case "operator.policies":
    case "operator.home":
      return actor.role === "operator" ? allow(request, actor) : deny("wrong_role");

    // Z2: the caller's own rows, for anyone with a role. The user id comes from the session, never the request.
    case "self.notifications":
    case "self.policyAcceptance":
    case "self.account":
      return allow(request, actor, { userId: actor.userId });

    // J1: a recruiter with no active membership anywhere sets up a company or joins one by invitation.
    case "employer.companySetup": {
      if (actor.role !== "recruiter") return deny("wrong_role");
      const memberships = await ctx.db.query("memberships").withIndex("by_user", (q) => q.eq("userId", actor.userId)).take(MEMBERSHIP_SCAN);
      if (memberships.length >= MEMBERSHIP_SCAN || memberships.some((m) => m.status === "active")) return deny("already_member");
      return allow(request, actor, { userId: actor.userId });
    }

    case "operator.companyMetadata":
    case "operator.manageCompany": {
      if (actor.role !== "operator") return deny("wrong_role");
      const company = await ctx.db.get(request.companyId);
      return company ? allow(request, actor, { companyId: request.companyId }) : deny("company_not_found");
    }

    case "employer.maskedCandidates":
    case "employer.maskedCandidate":
    case "employer.identity":
    case "employer.share":
    case "employer.sharedCandidate":
    case "employer.comment":
    case "employer.interviewFeedback":
    case "employer.candidateRequest":
    case "employer.humanRating": {
      if (actor.role !== "recruiter") return deny("wrong_role");
      const job = await ctx.db.get(request.jobId);
      if (!job) return deny("job_not_found");
      const companyId = job.companyId;

      const membership = await activeMembership(ctx, companyId, actor.userId);
      if ("deny" in membership) return deny(membership.deny);
      // Which way this person may see candidates: Admins and Recruiters review; hiring managers see shares only.
      const via = canReview(membership.role) ? "review" : "share";
      const reviewOnly =
        request.op === "employer.maskedCandidates" ||
        request.op === "employer.maskedCandidate" ||
        request.op === "employer.identity" ||
        request.op === "employer.share" ||
        request.op === "employer.candidateRequest";
      if (reviewOnly && via !== "review") return deny("role_cannot_review");
      if (request.op === "employer.sharedCandidate" && via !== "share") return deny("role_cannot_review");

      // Intended: this also closes interview feedback (give and read), comments, shares and human ratings when the job
      // closes. Candidate requests are the one exception: their legal deadline outlives the job.
      const closed = await jobOpenForCandidates(ctx, job, request.op === "employer.candidateRequest");
      if (closed) return deny(closed);
      if (via === "share" && !(await assignedToJob(ctx, request.jobId, actor.userId))) return deny("not_assigned_to_job");

      if (request.op === "employer.maskedCandidates") return allow(request, actor, { companyId, jobId: request.jobId });

      const gate = await candidateGate(ctx, { companyId, jobId: request.jobId, candidateId: request.candidateId });
      if (gate) return deny(gate);
      const scope = { companyId, jobId: request.jobId, candidateId: request.candidateId, via } as const;
      if (via === "share" && !(await activeShare(ctx, { companyId, jobId: request.jobId, candidateId: request.candidateId, managerId: actor.userId }))) {
        return deny("no_active_share");
      }

      switch (request.op) {
        case "employer.maskedCandidate":
        case "employer.sharedCandidate":
        case "employer.comment":
        // Z2: a routed request is handled from the masked view (review only, above); ratings by review or share.
        case "employer.candidateRequest":
        case "employer.humanRating":
          return allow(request, actor, scope);

        case "employer.identity": {
          const grants = await ctx.db
            .query("revealGrants")
            .withIndex("by_scope", (q) =>
              q.eq("recruiterId", actor.userId).eq("companyId", companyId).eq("jobId", request.jobId).eq("candidateId", request.candidateId),
            )
            .collect();
          return grants.some((grant) => grant.status === "active") ? allow(request, actor, scope) : deny("no_active_grant");
        }

        case "employer.share": {
          // The target must be an active hiring manager of this company, assigned to this job.
          const target = await activeMembership(ctx, companyId, request.hiringManagerId);
          if ("deny" in target || target.role !== "hiring_manager") return deny("share_target_invalid");
          if (!(await assignedToJob(ctx, request.jobId, request.hiringManagerId))) return deny("share_target_invalid");
          return allow(request, actor, scope);
        }

        case "employer.interviewFeedback": {
          const round = await ctx.db.get(request.roundId);
          if (!round || round.jobId !== request.jobId || round.companyId !== companyId) return deny("round_not_found");
          if (!(await activeGrantOnJob(ctx, companyId, request.jobId, request.candidateId))) return deny("no_active_grant");
          // Giving feedback needs the round assignment; so does reading it for a hiring manager. Admins and
          // Recruiters on the job may read every round's feedback.
          const mustBeAssigned = request.access === "give" || via === "share";
          if (mustBeAssigned && !round.interviewerIds.includes(actor.userId)) return deny("not_assigned_to_round");
          return allow(request, actor, scope);
        }
      }
      return deny("wrong_role");
    }

    case "employer.jobRequest":
    case "employer.companySettings":
    case "employer.jobs":
    case "employer.resultsSummary":
    case "employer.companyDataRequests":
    case "employer.writingStyle":
    case "employer.branding":
    case "employer.email": {
      // Employer metadata: no candidate data, so company approval is not required (a company is set up, and an Admin
      // keeps its settings, before approval and while suspended). Membership and role are still checked on every
      // call. Publishing a job is the exception: it needs an approved, verified company (below).
      if (actor.role !== "recruiter") return deny("wrong_role");
      const companyId = request.companyId;
      const membership = await activeMembership(ctx, companyId, actor.userId);
      if ("deny" in membership) return deny(membership.deny);
      const role = membership.role;
      const scope = { companyId, companyRole: role };
      switch (request.op) {
        case "employer.companySettings":
        case "employer.resultsSummary":
        // Z2: the rev 9 settings tabs are Admin-only, like the rest of company settings.
        case "employer.companyDataRequests":
        case "employer.writingStyle":
        case "employer.branding":
        case "employer.email":
          return role === "admin" ? allow(request, actor, scope) : deny("role_cannot_review");
        case "employer.jobs": {
          if (!canReview(role)) return deny("role_cannot_review");
          if (request.access === "publish") {
            // Publishing opens a job to candidates: only an approved (so not suspended or rejected), verified company.
            const company = await ctx.db.get(companyId);
            if (!company || company.status !== "approved") return deny("company_not_approved");
            if (!company.domainVerified) return deny("company_domain_unverified");
          }
          return allow(request, actor, scope);
        }
        case "employer.jobRequest":
          if (request.access === "write") return role === "hiring_manager" ? allow(request, actor, scope) : deny("role_cannot_review");
          if (request.access === "read") return role === "hiring_manager" || role === "admin" ? allow(request, actor, scope) : deny("role_cannot_review");
          if (request.access === "decide") {
            if (role !== "admin") return deny("role_cannot_review");
            if (await namedApproverOtherThan(ctx, companyId, actor.userId)) return deny("not_named_approver");
            return allow(request, actor, scope);
          }
          return deny("role_cannot_review");
      }
      return deny("wrong_role");
    }

    case "employer.results":
    case "employer.inviteTallies": {
      // Counts only (spec 6c, 6i), for a published or closed job: a draft has nothing to count.
      if (actor.role !== "recruiter") return deny("wrong_role");
      const job = await ctx.db.get(request.jobId);
      if (!job) return deny("job_not_found");
      const companyId = job.companyId;
      const membership = await activeMembership(ctx, companyId, actor.userId);
      if ("deny" in membership) return deny(membership.deny);
      const role = membership.role;
      const ownReferral = request.op === "employer.inviteTallies" && request.view === "ownReferral";
      if (!canReview(role) && !(ownReferral && role === "hiring_manager")) return deny("role_cannot_review");
      if (job.status !== "published" && job.status !== "closed") return deny("job_not_open");
      if (!canReview(role) && !(await assignedToJob(ctx, request.jobId, actor.userId))) return deny("not_assigned_to_job");
      return allow(request, actor, { companyId, jobId: request.jobId, companyRole: role });
    }

    default:
      return deny("wrong_role");
  }
};
