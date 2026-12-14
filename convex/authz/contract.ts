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
 *  7. (Z1, rev 8) Company roles are `admin`, `recruiter` and `hiring_manager`. A hiring manager acts only on jobs they
 *     are assigned to and only ever gets the masked view of candidates an Admin or Recruiter shared with them: no
 *     operation returns identity to a hiring manager, whoever revealed the person. `viewer` (the dropped Reviewer
 *     role) is kept only so existing rows still parse; it is refused by every employer operation.
 */
import type { Id } from "../_generated/dataModel";

declare const capabilityBrand: unique symbol;

/** Who is asking. Derived server-side by `resolveSession`; never from arguments. */
/** Company roles on memberships (spec 6b). `viewer` is legacy and allowed nothing. */
export const COMPANY_ROLES = ["admin", "recruiter", "hiring_manager"] as const;
export type CompanyRole = (typeof COMPANY_ROLES)[number];
export type MembershipRole = CompanyRole | "viewer";

/**
 * Instance company mode (spec 14.1), an explicit state that company approval reads. `multiple`: an operator reviews
 * every company. `single`: no operator review; the one company is approved once its domain is verified (IN1, J1).
 * An instance with no recorded mode is treated as `multiple`, the stricter of the two.
 */
export type InstanceMode = "single" | "multiple";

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
  /**
   * (Z1) Share one candidate with one hiring manager for one job: the caller may review the candidate (Admin or
   * Recruiter, every masked-read check) and the target is an active hiring manager of the job's company assigned to
   * the job. A share is a pointer to (candidate, job); it never carries identity.
   */
  | { op: "employer.share"; jobId: Id<"jobs">; candidateId: Id<"users">; hiringManagerId: Id<"users"> }
  /**
   * (Z1) The masked view of one candidate for a hiring manager: needs assignment to the job, an active share made to
   * this hiring manager by a still-active Admin or Recruiter, and every masked-read check. Never identity.
   */
  | { op: "employer.sharedCandidate"; jobId: Id<"jobs">; candidateId: Id<"users"> }
  /** (Z1) Read and write comments on one candidate for one job: whoever may see that candidate (review or share). */
  | { op: "employer.comment"; jobId: Id<"jobs">; candidateId: Id<"users"> }
  /**
   * (Z1) Interview feedback on one candidate for one round of a job. Needs whoever may see the candidate, an active
   * reveal grant on the job for the candidate, and the round to belong to the job. `give` needs the caller assigned to
   * the round; a hiring manager also needs that assignment to `read`. Admins and Recruiters on the job may `read`.
   */
  | { op: "employer.interviewFeedback"; jobId: Id<"jobs">; candidateId: Id<"users">; roundId: Id<"interviewRounds">; access: "give" | "read" }
  /**
   * (Z1) Job requests of a company. `write`: hiring managers. `read`: hiring managers (their own; the reader filters)
   * and Admins (all). `decide`: Admins, or only the named approver while they are an active Admin. Employer metadata
   * only: no candidate data.
   */
  | { op: "employer.jobRequest"; companyId: Id<"companies">; access: "write" | "read" | "decide" }
  /** (Z1) Company settings, read and write: Admins only. */
  | { op: "employer.companySettings"; companyId: Id<"companies"> }
  /**
   * (Z1) The company's jobs: Admins and Recruiters. `draft` (create and edit drafts, close) needs only an active
   * membership, so a company can prepare jobs before approval. `publish` also needs an approved, domain-verified
   * company (so never a suspended, rejected or unreviewed one).
   */
  | { op: "employer.jobs"; companyId: Id<"companies">; access: "draft" | "publish" }
  /** (Z1) Results for one published or closed job (Admins and Recruiters): counts and timings only, no candidate rows. */
  | { op: "employer.results"; jobId: Id<"jobs"> }
  /** (Z1) The company's monthly results summary: Admins only. Counts only. */
  | { op: "employer.resultsSummary"; companyId: Id<"companies"> }
  /**
   * (Z1) Invite, source and referral tallies for a published or closed job: counts only, small counts suppressed by
   * the reader. `job`: every tally (Admins and Recruiters). `ownReferral`: only the caller's own referral link (any
   * member on the job, hiring managers only when assigned).
   */
  | { op: "employer.inviteTallies"; jobId: Id<"jobs">; view: "job" | "ownReferral" }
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
  // Z1
  "not_assigned_to_job",
  "no_active_share",
  "share_target_invalid",
  "round_not_found",
  "not_assigned_to_round",
  "not_named_approver",
] as const;
export type DenyReason = (typeof DENY_REASONS)[number];

/** The fields of a request other than `op`, per operation. A capability echoes them all (see `Capability`). */
type AskedFor<Op extends Operation> = Op extends Operation ? Readonly<Omit<RequestFor<Op>, "op">> : never;

/**
 * Proof that `authorize` allowed exactly this operation for exactly this scope. Unforgeable by type. It echoes every
 * field of the request that was authorized (access, view, round, share target, ...), so a reader can tell, for
 * example, a hiring manager's `read` of job requests from an Admin's `decide`, and must act only within it. Fields
 * derived on the server (`companyId` from the job, `companyRole`, `via`) are set by `authorize`, never by the request.
 */
export type Capability<Op extends Operation = Operation> = AskedFor<Op> & {
  readonly [capabilityBrand]: true;
  readonly op: Op;
  readonly actor: Actor;
  /** Present for employer operations: the actor's active membership's company. */
  readonly companyId?: Id<"companies">;
  readonly jobId?: Id<"jobs">;
  readonly candidateId?: Id<"users">;
  /** (Z1) The caller's company role, for operations whose reader narrows by it (job requests: own or all). */
  readonly companyRole?: CompanyRole;
  /** (Z1) How the caller may see the candidate: `review` (Admin or Recruiter) or `share` (hiring manager, masked). */
  readonly via?: "review" | "share";
  readonly roundId?: Id<"interviewRounds">;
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
