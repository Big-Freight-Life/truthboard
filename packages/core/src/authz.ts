import type { Activity, EligibilityDecision } from "./eligibility";
import { isVersion } from "./versions";

export type CompanyStatus = "unreviewed" | "approved" | "rejected" | "suspended";
export type JobStatus = "draft" | "open" | "closed";
export type Role = "admin" | "recruiter" | "viewer";
export type Resource = "masked_evidence" | "identity" | "source_urls" | "raw_artifact";

export interface Actor {
  userId: string;
  companyId: string;
  role: Role;
  /** False once the member is removed from the company. */
  active: boolean;
}

export interface CompanyCtx {
  id: string;
  status: CompanyStatus;
  domainVerified: boolean;
}

export interface JobCtx {
  id: string;
  companyId: string;
  status: JobStatus;
}

export interface CandidateCtx {
  id: string;
  userId: string;
  visible: boolean;
  deleted: boolean;
  blockedCompanyIds: string[];
}

export interface Grant {
  active: boolean;
  recruiterId: string;
  companyId: string;
  jobId: string;
  candidateId: string;
}

/** The raw artifact (and exact version) being requested. */
export interface ArtifactRef {
  id: string;
  version: number;
}

/** Candidate's stored approval for ONE exact artifact version and disclosure scope (spec 6.6). */
export interface ArtifactApproval {
  artifactId: string;
  version: number;
  candidateId: string;
  companyId: string;
  jobId: string;
  active: boolean;
}

export type Deny = { allow: false; reason: string };
export type Decision = { allow: true } | Deny;

const deny = (reason: string): Deny => ({ allow: false, reason });

interface Common {
  actor: Actor;
  company: CompanyCtx;
  job: JobCtx;
  candidate: CandidateCtx;
  /** Must be bound to this candidate, job and activity, and unexpired at `now`. */
  eligibility: EligibilityDecision;
  now: Date;
}

export interface EmployerReadRequest extends Common {
  resource: Resource;
  grant?: Grant;
  artifact?: ArtifactRef;
  artifactApproval?: ArtifactApproval;
}

function commonChecks(req: Common, activity: Activity): Deny | null {
  const { actor, company, job, candidate, eligibility } = req;
  if (!(req.now instanceof Date) || Number.isNaN(req.now.getTime())) return deny("invalid_now");
  if (!actor.active) return deny("actor_inactive");
  if (actor.role === "viewer") return deny("role_not_permitted");
  if (actor.companyId !== company.id) return deny("actor_not_in_company");
  if (job.companyId !== company.id) return deny("job_not_in_company");
  if (company.status !== "approved") return deny(`company_${company.status}`);
  if (!company.domainVerified) return deny("domain_unverified");
  if (job.status !== "open") return deny("job_not_open");
  if (candidate.deleted) return deny("candidate_deleted");
  if (!candidate.visible) return deny("candidate_not_visible");
  if (candidate.blockedCompanyIds.includes(company.id)) return deny("candidate_blocked_company");
  if (eligibility.candidateId !== candidate.id || eligibility.jobId !== job.id) {
    return deny("compliance_decision_mismatch");
  }
  if (eligibility.activity !== activity) return deny("compliance_decision_wrong_activity");
  if (!eligibility.allowed) return deny("compliance_ineligible");
  if (eligibility.nextExpiry !== null && !(req.now < eligibility.nextExpiry)) return deny("compliance_expired");
  return null;
}

/** Employer-side read rules (spec 6.5, 6.6). Every condition must hold. */
export function decideEmployerRead(req: EmployerReadRequest): Decision {
  const activity: Activity = req.resource === "masked_evidence" ? "display" : "reveal";
  const failed = commonChecks(req, activity);
  if (failed) return failed;
  if (req.resource === "masked_evidence") return { allow: true };

  if (!grantMatches(req.grant, req)) return deny("no_active_grant");

  if (req.resource === "raw_artifact") {
    const a = req.artifact;
    const ap = req.artifactApproval;
    if ((a !== undefined && !isVersion(a.version)) || (ap !== undefined && !isVersion(ap.version))) {
      return deny("invalid_artifact_version");
    }
    const ok =
      a !== undefined &&
      ap !== undefined &&
      ap.active &&
      ap.artifactId === a.id &&
      ap.version === a.version &&
      ap.candidateId === req.candidate.id &&
      ap.companyId === req.company.id &&
      ap.jobId === req.job.id;
    if (!ok) return deny("artifact_not_approved");
  }
  return { allow: true };
}

function grantMatches(g: Grant | undefined, req: Common): boolean {
  return (
    g !== undefined &&
    g.active &&
    g.recruiterId === req.actor.userId &&
    g.companyId === req.company.id &&
    g.jobId === req.job.id &&
    g.candidateId === req.candidate.id
  );
}

/**
 * Candidate self-access (view, correct, accommodation, export, consent, block, delete).
 * Deliberately NOT gated by visibility, jobs, eligibility or hiring suspensions (spec 6.6).
 */
export function decideCandidateSelfAccess(
  actor: { userId: string },
  candidate: Pick<CandidateCtx, "userId" | "deleted">,
): Decision {
  if (actor.userId !== candidate.userId) return deny("not_owner");
  if (candidate.deleted) return deny("candidate_deleted");
  return { allow: true };
}

export interface QuotaCounter {
  used: number;
  limit: number;
}

export interface RevealRequest extends Common {
  /** Independent caps (spec 6.5); both must have headroom. */
  quotas: { recruiter: QuotaCounter; company: QuotaCounter };
  /** An already-active grant for this exact scope makes a retry idempotent. */
  existingGrant?: Grant;
}

export type RevealDecision =
  | { allow: true; consumesQuota: boolean }
  | { allow: false; reason: string };

const validCount = (n: number) => Number.isSafeInteger(n) && n >= 0;

/**
 * Reveal needs the reveal-activity eligibility decision and headroom in BOTH the recruiter and
 * company caps. A retry with an existing matching grant is allowed and consumes no quota.
 */
export function decideReveal(req: RevealRequest): RevealDecision {
  const failed = commonChecks(req, "reveal");
  if (failed) return failed;
  if (grantMatches(req.existingGrant, req)) return { allow: true, consumesQuota: false };
  for (const [name, q] of [["recruiter", req.quotas.recruiter], ["company", req.quotas.company]] as const) {
    if (!validCount(q.used) || !validCount(q.limit)) return deny("invalid_quota_state");
    if (q.used >= q.limit) return deny(`${name}_quota_exhausted`);
  }
  return { allow: true, consumesQuota: true };
}
