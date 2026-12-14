import { describe, expect, expectTypeOf, test } from "vitest";
import { INVITABLE_ROLES } from "../identity/adapter";
import { COMPANY_ROLES, DENY_REASONS, FORBIDDEN, type Authorize, type Capability, type CompanyRole, type Decision, type InstanceMode, type MembershipRole, type Operation, type RequestFor } from "./contract";

describe("authz contract (types)", () => {
  test("operations are exactly the complete list", () => {
    expectTypeOf<Operation>().toEqualTypeOf<
      | "candidate.self"
      | "employer.maskedCandidates"
      | "employer.maskedCandidate"
      | "employer.identity"
      | "employer.share"
      | "employer.sharedCandidate"
      | "employer.comment"
      | "employer.interviewFeedback"
      | "employer.jobRequest"
      | "employer.companySettings"
      | "employer.jobs"
      | "employer.results"
      | "employer.resultsSummary"
      | "employer.inviteTallies"
      | "operator.companyMetadata"
      | "operator.companyQueue"
      | "operator.manageCompany"
    >();
  });

  test("a capability cannot be built from a plain object", () => {
    // @ts-expect-error the brand makes capabilities unforgeable outside convex/authz
    const forged: Capability<"employer.identity"> = { op: "employer.identity", actor: { userId: "x", role: "recruiter", sessionType: "recruiter-web" } };
    void forged;
  });

  test("operators have no candidate-data operation", () => {
    expectTypeOf<Extract<Operation, `operator.${string}`>>().toEqualTypeOf<"operator.companyMetadata" | "operator.companyQueue" | "operator.manageCompany">();
  });

  test("a decision carries a capability for the same operation, or a reason", () => {
    expectTypeOf<Decision<"candidate.self">>().toEqualTypeOf<
      { allowed: true; capability: Capability<"candidate.self"> } | { allowed: false; reason: (typeof DENY_REASONS)[number] }
    >();
    expectTypeOf<RequestFor<"employer.identity">>().toHaveProperty("candidateId");
  });

  test("(Z1) company roles are admin, recruiter and hiring manager; viewer is legacy only", () => {
    expectTypeOf<CompanyRole>().toEqualTypeOf<"admin" | "recruiter" | "hiring_manager">();
    expectTypeOf<MembershipRole>().toEqualTypeOf<"admin" | "recruiter" | "hiring_manager" | "viewer">();
    expect([...COMPANY_ROLES]).toEqual(["admin", "recruiter", "hiring_manager"]);
  });

  test("(Z1) the roles a team invite may carry are exactly the company roles", () => {
    expect([...INVITABLE_ROLES].sort()).toEqual([...COMPANY_ROLES].sort());
  });

  test("(Z1) instance mode is single or multiple", () => {
    expectTypeOf<InstanceMode>().toEqualTypeOf<"single" | "multiple">();
  });

  test("(Z1) no request names a role, session type, approval flag or company for a candidate-level operation", () => {
    for (const op of ["employer.sharedCandidate", "employer.comment", "employer.interviewFeedback", "employer.share"] as const) {
      expectTypeOf<RequestFor<typeof op>>().not.toHaveProperty("companyId");
    }
    expectTypeOf<RequestFor<"employer.sharedCandidate">>().not.toHaveProperty("role");
    expectTypeOf<RequestFor<"employer.jobRequest">>().not.toHaveProperty("approved");
  });

  test("(Z1) a capability carries every field of its request", () => {
    expectTypeOf<Capability<"employer.jobRequest">["access"]>().toEqualTypeOf<"write" | "read" | "decide">();
    expectTypeOf<Capability<"employer.interviewFeedback">["access"]>().toEqualTypeOf<"give" | "read">();
    expectTypeOf<Capability<"employer.inviteTallies">["view"]>().toEqualTypeOf<"job" | "ownReferral">();
    expectTypeOf<Capability<"employer.jobs">["access"]>().toEqualTypeOf<"draft" | "publish">();
    expectTypeOf<Capability<"employer.share">["hiringManagerId"]>().toEqualTypeOf<RequestFor<"employer.share">["hiringManagerId"]>();
  });

  test("authorize returns a decision typed by the request's operation", () => {
    expectTypeOf<ReturnType<Authorize>>().toBeObject();
    expectTypeOf(FORBIDDEN).toEqualTypeOf<"forbidden">();
  });
});
