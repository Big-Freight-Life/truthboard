/**
 * THE AUTHORIZATION CONTRACT (S3). Types only: nothing in this file runs.
 *
 * Rules for everyone building against it:
 *  1. Protected data is read only through `convex/authz/data` using a `Capability` that `authorize`
 *     returned. A capability cannot be constructed anywhere else (it carries a unique-symbol brand).
 *  2. `authorize` is deny-by-default and operation-specific. Every employer-side read re-checks
 *     membership, company, job, candidate visibility, blocks and eligibility on each call.
 *  3. The browser never supplies a role, session type, company or approval flag. The actor comes from
 *     the verified token and the database; request fields only name the object being asked about.
 *  4. A denial reaches the client as one opaque `forbidden` error. `DenyReason` is for tests and the
 *     audit log only, so the API is not an oracle for whether a job or candidate exists.
 *  5. Candidate self-access is a separate path (`candidate.self`): it needs only the candidate's own
 *     identity and works while hiring activity is suspended.
 *  6. Operators have no candidate-data operation at all.
 */
import type { Id } from "../_generated/dataModel";

declare const capabilityBrand: unique symbol;

/** Who is asking. Derived server-side by `resolveSession`; never from arguments. */
export type Actor = {
  userId: Id<"users">;
  role: "candidate" | "recruiter" | "operator";
  sessionType: "candidate-web" | "recruiter-web" | "operator-web";
};

/** What the caller wants to do. Operation names are the complete list of what can be authorized. */
export type AuthzRequest =
  /** The candidate's own data (receipts, scores, access log, settings, export, deletion). */
  | { op: "candidate.self" }
  /** Masked candidate list for a job. */
  | { op: "employer.maskedCandidates"; jobId: Id<"jobs"> }
  /** One masked candidate (redacted receipts and evaluations) for a job. */
  | { op: "employer.maskedCandidate"; jobId: Id<"jobs">; candidateId: Id<"users"> }
  /** Identity fields and source URLs. Needs an active grant for this recruiter, company, job and candidate. */
  | { op: "employer.identity"; jobId: Id<"jobs">; candidateId: Id<"users"> }
  /** Company, membership and job metadata only. Operator reads are audited, so they are mutations. */
  | { op: "operator.companyMetadata"; companyId: Id<"companies"> }
  /** The company review queue: company metadata only. Audited like every operator read. */
  | { op: "operator.companyQueue" }
  /** Review outcome, quota, suspension and reinstatement of one company. Always audited in the same transaction. */
  | { op: "operator.manageCompany"; companyId: Id<"companies"> };

export type Operation = AuthzRequest["op"];

export const DENY_REASONS = [
  "not_authenticated",
  "needs_role",
  "wrong_role",
  "not_a_member",
  "membership_removed",
  "role_cannot_review",
  "company_not_approved",
  "company_domain_unverified",
  "company_not_found",
  "job_not_found",
  "job_not_open",
  "candidate_not_found",
  "candidate_hidden",
  "candidate_deleted",
  "candidate_blocks_company",
  "eligibility_not_allowed",
  "no_active_grant",
] as const;
export type DenyReason = (typeof DENY_REASONS)[number];

/** Proof that `authorize` allowed exactly this operation for exactly this scope. Unforgeable by type. */
export type Capability<Op extends Operation = Operation> = {
  readonly [capabilityBrand]: true;
  readonly op: Op;
  readonly actor: Actor;
  /** Present for employer operations: the actor's active membership's company. */
  readonly companyId?: Id<"companies">;
  readonly jobId?: Id<"jobs">;
  readonly candidateId?: Id<"users">;
};

export type Decision<Op extends Operation = Operation> =
  | { allowed: true; capability: Capability<Op> }
  | { allowed: false; reason: DenyReason };

/** Narrow a request type by its operation name. */
export type RequestFor<Op extends Operation> = Extract<AuthzRequest, { op: Op }>;

/** The function S3 implements in `convex/authz/index.ts`. */
export type Authorize = <R extends AuthzRequest>(ctx: import("../_generated/server").QueryCtx, request: R) => Promise<Decision<R["op"]>>;

/** The only error a client ever sees for a denial. */
export const FORBIDDEN = "forbidden" as const;
