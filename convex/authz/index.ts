import type { Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { resolveSession } from "../identity/resolveSession";
import type { Actor, Authorize, Capability, DenyReason, Operation } from "./contract";

/**
 * Deny by default. Every branch below must reach an explicit `allow`; anything unexpected falls through
 * to a denial. The actor comes from the verified token and the database. Request fields only name the
 * object being asked about: the company is derived from the job, never accepted from the caller.
 */
const deny = (reason: DenyReason) => ({ allowed: false as const, reason });

// The only place a capability is made. The brand exists at the type level only.
const allow = <Op extends Operation>(
  op: Op,
  actor: Actor,
  scope: { companyId?: Id<"companies">; jobId?: Id<"jobs">; candidateId?: Id<"users"> } = {},
) => ({ allowed: true as const, capability: { op, actor, ...scope } as unknown as Capability<Op> });

/**
 * Candidate-level gates for an employer reading one candidate for one job: the candidate exists, is visible
 * and not deleted, does not block the company, and has an allowing eligibility decision. Per-row filters for
 * list reads must call this for every candidate, on every read.
 */
export async function candidateGate(
  ctx: QueryCtx,
  scope: { companyId: Id<"companies">; jobId: Id<"jobs">; candidateId: Id<"users"> },
): Promise<DenyReason | null> {
  const candidate = await ctx.db.get(scope.candidateId);
  if (!candidate || candidate.role !== "candidate") return "candidate_not_found";
  const settings = await ctx.db.query("candidateSettings").withIndex("by_user", (q) => q.eq("userId", scope.candidateId)).unique();
  if (settings?.deleted) return "candidate_deleted";
  if (!settings || !settings.visible) return "candidate_hidden";
  const block = await ctx.db
    .query("blocks")
    .withIndex("by_candidate_company", (q) => q.eq("candidateId", scope.candidateId).eq("companyId", scope.companyId))
    .first();
  if (block) return "candidate_blocks_company";
  const eligibility = await ctx.db
    .query("eligibilityDecisions")
    .withIndex("by_pair", (q) => q.eq("candidateId", scope.candidateId).eq("jobId", scope.jobId))
    .first();
  if (!eligibility || eligibility.outcome !== "allow") return "eligibility_not_allowed";
  return null;
}

export const authorize: Authorize = async (ctx, request) => {
  const session = await resolveSession(ctx);
  if (session.state === "anonymous") return deny("not_authenticated");
  if (session.state === "needs-role") return deny("needs_role");
  const actor: Actor = { userId: session.userId as Id<"users">, role: session.role, sessionType: session.sessionType };

  switch (request.op) {
    case "candidate.self":
      return actor.role === "candidate" ? allow(request.op, actor, { candidateId: actor.userId }) : deny("wrong_role");

    case "operator.companyQueue":
      return actor.role === "operator" ? allow(request.op, actor) : deny("wrong_role");

    case "operator.companyMetadata":
    case "operator.manageCompany": {
      if (actor.role !== "operator") return deny("wrong_role");
      const company = await ctx.db.get(request.companyId);
      return company ? allow(request.op, actor, { companyId: request.companyId }) : deny("company_not_found");
    }

    case "employer.maskedCandidates":
    case "employer.maskedCandidate":
    case "employer.identity": {
      if (actor.role !== "recruiter") return deny("wrong_role");
      const job = await ctx.db.get(request.jobId);
      if (!job) return deny("job_not_found");
      const companyId = job.companyId;

      const membership = await ctx.db
        .query("memberships")
        .withIndex("by_company_user", (q) => q.eq("companyId", companyId).eq("userId", actor.userId))
        .unique();
      if (!membership) return deny("not_a_member");
      if (membership.status !== "active") return deny("membership_removed");
      if (membership.role === "viewer") return deny("role_cannot_review");

      const company = await ctx.db.get(companyId);
      if (!company || company.status !== "approved") return deny("company_not_approved");
      if (!company.domainVerified) return deny("company_domain_unverified");
      if (job.status !== "published") return deny("job_not_open");

      if (request.op === "employer.maskedCandidates") return allow(request.op, actor, { companyId, jobId: request.jobId });

      const gate = await candidateGate(ctx, { companyId, jobId: request.jobId, candidateId: request.candidateId });
      if (gate) return deny(gate);
      const scope = { companyId, jobId: request.jobId, candidateId: request.candidateId };
      if (request.op === "employer.maskedCandidate") return allow(request.op, actor, scope);

      const grants = await ctx.db
        .query("revealGrants")
        .withIndex("by_scope", (q) =>
          q.eq("recruiterId", actor.userId).eq("companyId", companyId).eq("jobId", request.jobId).eq("candidateId", request.candidateId),
        )
        .collect();
      return grants.some((grant) => grant.status === "active") ? allow(request.op, actor, scope) : deny("no_active_grant");
    }

    default:
      return deny("wrong_role");
  }
};
