import { describe, expect, it } from "vitest";
import {
  decideCandidateSelfAccess,
  decideEmployerRead,
  decideReveal,
  type EmployerReadRequest,
  type RevealRequest,
} from "../src/authz";
import { decideEligibility, type Activity, type EligibilityDecision, type EligibilityInput } from "../src/eligibility";

const now = new Date("2026-11-05T00:00:00Z");
const elig = (activity: Activity, over: Partial<EligibilityDecision> = {}): EligibilityDecision => ({
  allowed: true,
  reasons: [],
  candidateId: "k1",
  jobId: "j1",
  activity,
  rulesVersion: "rv1",
  nextExpiry: null,
  ...over,
});
const ctx = () => ({
  actor: { userId: "u1", companyId: "c1", role: "recruiter" as const, active: true },
  company: { id: "c1", status: "approved" as const, domainVerified: true },
  job: { id: "j1", companyId: "c1", status: "open" as const },
  candidate: { id: "k1", userId: "ku", visible: true, deleted: false, blockedCompanyIds: [] as string[] },
  now,
});
const masked = (): EmployerReadRequest => ({ ...ctx(), eligibility: elig("display"), resource: "masked_evidence" });
const grant = { active: true, recruiterId: "u1", companyId: "c1", jobId: "j1", candidateId: "k1" };
const reasonOf = (r: { allow: boolean; reason?: string }) => (r.allow ? "allowed" : r.reason);

describe("decideEmployerRead: masked evidence", () => {
  it("allows an active recruiter of an approved company on an open job", () => {
    expect(decideEmployerRead(masked())).toEqual({ allow: true });
  });

  const cases: [string, (r: EmployerReadRequest) => void, string][] = [
    ["removed member", (r) => (r.actor.active = false), "actor_inactive"],
    ["viewer role", (r) => (r.actor.role = "viewer"), "role_not_permitted"],
    ["other company's member", (r) => (r.actor.companyId = "c2"), "actor_not_in_company"],
    ["job of another company", (r) => (r.job.companyId = "c2"), "job_not_in_company"],
    ["unreviewed company", (r) => (r.company.status = "unreviewed"), "company_unreviewed"],
    ["rejected company", (r) => (r.company.status = "rejected"), "company_rejected"],
    ["suspended company", (r) => (r.company.status = "suspended"), "company_suspended"],
    ["unverified domain", (r) => (r.company.domainVerified = false), "domain_unverified"],
    ["draft job", (r) => (r.job.status = "draft"), "job_not_open"],
    ["closed job", (r) => (r.job.status = "closed"), "job_not_open"],
    ["deleted candidate", (r) => (r.candidate.deleted = true), "candidate_deleted"],
    ["invisible candidate", (r) => (r.candidate.visible = false), "candidate_not_visible"],
    ["candidate blocked the company", (r) => (r.candidate.blockedCompanyIds = ["c1"]), "candidate_blocked_company"],
    ["invalid now", (r) => (r.now = new Date("nope")), "invalid_now"],
    ["eligibility for another candidate", (r) => (r.eligibility = elig("display", { candidateId: "k2" })), "compliance_decision_mismatch"],
    ["eligibility for another job", (r) => (r.eligibility = elig("display", { jobId: "j2" })), "compliance_decision_mismatch"],
    ["eligibility for the wrong activity", (r) => (r.eligibility = elig("reveal")), "compliance_decision_wrong_activity"],
    ["eligibility denied", (r) => (r.eligibility = elig("display", { allowed: false })), "compliance_ineligible"],
    ["eligibility expired at now", (r) => (r.eligibility = elig("display", { nextExpiry: now })), "compliance_expired"],
    ["eligibility expired before now", (r) => (r.eligibility = elig("display", { nextExpiry: new Date("2026-11-04T00:00:00Z") })), "compliance_expired"],
  ];
  for (const [name, mutate, reason] of cases) {
    it(`denies: ${name}`, () => {
      const r = masked();
      mutate(r);
      expect(reasonOf(decideEmployerRead(r))).toBe(reason);
    });
  }
  it("an administrator may review (only viewers are refused)", () => {
    const r = masked();
    r.actor.role = "admin";
    expect(decideEmployerRead(r)).toEqual({ allow: true });
  });
  it("allows eligibility that has not yet expired", () => {
    const r = { ...masked(), eligibility: elig("display", { nextExpiry: new Date("2026-11-05T00:00:01Z") }) };
    expect(decideEmployerRead(r)).toEqual({ allow: true });
  });
});

describe("decideEmployerRead: identity-restricted resources", () => {
  const reveal = (resource: "identity" | "source_urls" | "raw_artifact"): EmployerReadRequest => ({
    ...ctx(),
    eligibility: elig("reveal"),
    resource,
  });

  for (const resource of ["identity", "source_urls"] as const) {
    it(`${resource} needs an active, correctly scoped grant`, () => {
      const r = reveal(resource);
      expect(reasonOf(decideEmployerRead(r))).toBe("no_active_grant");
      expect(decideEmployerRead({ ...r, grant })).toEqual({ allow: true });
      for (const bad of [{ active: false }, { recruiterId: "u2" }, { jobId: "j2" }, { candidateId: "k2" }, { companyId: "c2" }]) {
        expect(reasonOf(decideEmployerRead({ ...r, grant: { ...grant, ...bad } })), JSON.stringify(bad)).toBe("no_active_grant");
      }
    });
    it(`${resource} needs a reveal-activity eligibility decision, not a display one`, () => {
      const r = { ...reveal(resource), grant, eligibility: elig("display") };
      expect(reasonOf(decideEmployerRead(r))).toBe("compliance_decision_wrong_activity");
    });
  }

  it("a valid grant stops working once the member is removed, the company is suspended, or the candidate blocks", () => {
    const r: EmployerReadRequest = { ...reveal("identity"), grant };
    expect(decideEmployerRead(r)).toEqual({ allow: true });
    expect(reasonOf(decideEmployerRead({ ...r, actor: { ...r.actor, active: false } }))).toBe("actor_inactive");
    expect(reasonOf(decideEmployerRead({ ...r, company: { ...r.company, status: "suspended" } }))).toBe("company_suspended");
    expect(reasonOf(decideEmployerRead({ ...r, candidate: { ...r.candidate, blockedCompanyIds: ["c1"] } }))).toBe("candidate_blocked_company");
  });

  describe("raw artifacts need the grant AND an approval bound to that exact artifact version and scope", () => {
    const base = (): EmployerReadRequest => ({
      ...reveal("raw_artifact"),
      grant,
      artifact: { id: "a1", version: 2 },
      artifactApproval: { artifactId: "a1", version: 2, candidateId: "k1", companyId: "c1", jobId: "j1", active: true },
    });
    it("allows an exactly matching approval", () => {
      expect(decideEmployerRead(base())).toEqual({ allow: true });
    });
    it("denies a missing artifact, missing approval, inactive approval", () => {
      expect(reasonOf(decideEmployerRead({ ...base(), artifact: undefined }))).toBe("artifact_not_approved");
      expect(reasonOf(decideEmployerRead({ ...base(), artifactApproval: undefined }))).toBe("artifact_not_approved");
      const b = base();
      expect(reasonOf(decideEmployerRead({ ...b, artifactApproval: { ...b.artifactApproval!, active: false } }))).toBe("artifact_not_approved");
    });
    it("denies an approval for a different artifact, version, candidate, company or job", () => {
      const b = base();
      for (const bad of [{ artifactId: "a2" }, { version: 1 }, { candidateId: "k2" }, { companyId: "c2" }, { jobId: "j2" }]) {
        expect(reasonOf(decideEmployerRead({ ...b, artifactApproval: { ...b.artifactApproval!, ...bad } })), JSON.stringify(bad)).toBe(
          "artifact_not_approved",
        );
      }
    });
    it("rejects unsafe, fractional, zero, negative and infinite artifact versions (no float collisions)", () => {
      const b = base();
      for (const bad of [0, -1, 1.5, Infinity, NaN, 2 ** 53]) {
        expect(reasonOf(decideEmployerRead({ ...b, artifact: { id: "a1", version: bad } })), String(bad)).toBe("invalid_artifact_version");
        expect(reasonOf(decideEmployerRead({ ...b, artifactApproval: { ...b.artifactApproval!, version: bad } })), String(bad)).toBe(
          "invalid_artifact_version",
        );
      }
      // 2**53 and 2**53 + 1 are the SAME double; an approval for one must not unlock the other
      const huge = { ...b, artifact: { id: "a1", version: 2 ** 53 + 1 }, artifactApproval: { ...b.artifactApproval!, version: 2 ** 53 } };
      expect(reasonOf(decideEmployerRead(huge))).toBe("invalid_artifact_version");
    });
    it("still needs the grant", () => {
      expect(reasonOf(decideEmployerRead({ ...base(), grant: undefined }))).toBe("no_active_grant");
    });
  });
});

describe("decideCandidateSelfAccess", () => {
  const cand = { userId: "ku", deleted: false };
  it("allows the owner regardless of visibility, jobs or compliance state", () => {
    expect(decideCandidateSelfAccess({ userId: "ku" }, cand)).toEqual({ allow: true });
  });
  it("denies other users and deleted candidates", () => {
    expect(decideCandidateSelfAccess({ userId: "other" }, cand)).toEqual({ allow: false, reason: "not_owner" });
    expect(decideCandidateSelfAccess({ userId: "ku" }, { ...cand, deleted: true })).toEqual({ allow: false, reason: "candidate_deleted" });
  });
});

describe("decideReveal", () => {
  const req = (over: Partial<RevealRequest> = {}): RevealRequest => ({
    ...ctx(),
    eligibility: elig("reveal"),
    quotas: { recruiter: { used: 0, limit: 3 }, company: { used: 0, limit: 10 } },
    ...over,
  });
  it("allows with headroom in BOTH caps and consumes quota", () => {
    expect(decideReveal(req())).toEqual({ allow: true, consumesQuota: true });
  });
  it("denies when the recruiter cap is exhausted even if the company cap has room", () => {
    expect(decideReveal(req({ quotas: { recruiter: { used: 3, limit: 3 }, company: { used: 0, limit: 10 } } }))).toEqual({
      allow: false,
      reason: "recruiter_quota_exhausted",
    });
  });
  it("denies when the company cap is exhausted even if the recruiter cap has room", () => {
    expect(decideReveal(req({ quotas: { recruiter: { used: 0, limit: 3 }, company: { used: 10, limit: 10 } } }))).toEqual({
      allow: false,
      reason: "company_quota_exhausted",
    });
  });
  it("denies invalid quota state: NaN, negative, fractional, infinite, unsafe", () => {
    for (const bad of [NaN, -1, 1.5, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
      expect(decideReveal(req({ quotas: { recruiter: { used: bad, limit: 3 }, company: { used: 0, limit: 10 } } }))).toEqual({
        allow: false,
        reason: "invalid_quota_state",
      });
      expect(decideReveal(req({ quotas: { recruiter: { used: 0, limit: 3 }, company: { used: 0, limit: bad } } }))).toEqual({
        allow: false,
        reason: "invalid_quota_state",
      });
    }
  });
  it("a retry with an existing matching grant is allowed and consumes no quota, even when quotas are exhausted", () => {
    const exhausted = { recruiter: { used: 3, limit: 3 }, company: { used: 10, limit: 10 } };
    expect(decideReveal(req({ quotas: exhausted, existingGrant: grant }))).toEqual({ allow: true, consumesQuota: false });
  });
  it("an existing grant for a different scope does not bypass quota", () => {
    const exhausted = { recruiter: { used: 3, limit: 3 }, company: { used: 0, limit: 10 } };
    expect(decideReveal(req({ quotas: exhausted, existingGrant: { ...grant, jobId: "j2" } }))).toEqual({
      allow: false,
      reason: "recruiter_quota_exhausted",
    });
  });
  it("an existing grant never bypasses the common checks", () => {
    const r = req({ existingGrant: grant, company: { id: "c1", status: "suspended", domainVerified: true } });
    expect(decideReveal(r)).toEqual({ allow: false, reason: "company_suspended" });
  });
  it("an administrator may reveal", () => {
    const r = req();
    r.actor.role = "admin";
    expect(decideReveal(r)).toEqual({ allow: true, consumesQuota: true });
  });
  it("an unreviewed company can never reveal, even with quota; a display-activity decision is refused", () => {
    expect(decideReveal(req({ company: { id: "c1", status: "unreviewed", domainVerified: true } }))).toEqual({ allow: false, reason: "company_unreviewed" });
    expect(decideReveal(req({ eligibility: elig("display") }))).toEqual({ allow: false, reason: "compliance_decision_wrong_activity" });
  });
});

describe("integration with the real eligibility gate", () => {
  const pointTX = { country: "US", state: "TX", localities: { status: "resolved" as const, ids: [] as string[] } };
  const where = { resolution: "resolved" as const, points: [pointTX] };
  const gateInput = (activity: Activity, over: Partial<EligibilityInput> = {}): EligibilityInput => ({
    candidateId: "k1",
    jobId: "j1",
    activity,
    candidate: where,
    job: where,
    employerNexus: where,
    applicability: { version: "a1", reviewedStates: { TX: [] } },
    signedOff: { US: { version: "fed-1", prerequisites: [] }, "US-TX": { version: "tx-1", prerequisites: [] } },
    evidence: [],
    now,
    ...over,
  });

  it("a real ALLOWED decision lets masked evidence and a reveal through", () => {
    expect(decideEmployerRead({ ...ctx(), eligibility: decideEligibility(gateInput("display")), resource: "masked_evidence" })).toEqual({ allow: true });
    const reveal = decideReveal({
      ...ctx(),
      eligibility: decideEligibility(gateInput("reveal")),
      quotas: { recruiter: { used: 0, limit: 3 }, company: { used: 0, limit: 10 } },
    });
    expect(reveal).toEqual({ allow: true, consumesQuota: true });
  });

  it("a real DENIED decision (any reason) blocks masked evidence, identity and reveal", () => {
    const deniedInputs: Partial<EligibilityInput>[] = [
      { job: { resolution: "unresolved" } },
      { signedOff: { US: { version: "fed-1", prerequisites: [] } } },
      { applicability: { version: "a1", reviewedStates: {} } },
    ];
    for (const over of deniedInputs) {
      const display = decideEligibility(gateInput("display", over));
      const revealDecision = decideEligibility(gateInput("reveal", over));
      expect(display.allowed).toBe(false);
      expect(decideEmployerRead({ ...ctx(), eligibility: display, resource: "masked_evidence" })).toEqual({ allow: false, reason: "compliance_ineligible" });
      expect(decideEmployerRead({ ...ctx(), eligibility: revealDecision, resource: "identity", grant })).toEqual({ allow: false, reason: "compliance_ineligible" });
      expect(
        decideReveal({ ...ctx(), eligibility: revealDecision, quotas: { recruiter: { used: 0, limit: 3 }, company: { used: 0, limit: 10 } } }),
      ).toEqual({ allow: false, reason: "compliance_ineligible" });
    }
  });
});

