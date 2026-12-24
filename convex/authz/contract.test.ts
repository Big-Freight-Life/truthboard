import { describe, expect, expectTypeOf, test } from "vitest";
import { INVITABLE_ROLES } from "../identity/adapter";
import type { Id } from "../_generated/dataModel";
import {
  COMPANY_ROLES,
  DENY_REASONS,
  FORBIDDEN,
  type Actor,
  type Authorize,
  type Capability,
  type CapabilityWith,
  type CompanyRole,
  type Decision,
  type FeedbackGiveCapability,
  type HumanRatingGiveCapability,
  type InstanceMode,
  type JobDraftCapability,
  type JobPublishCapability,
  type JobRequestDecideCapability,
  type JobRequestReadCapability,
  type JobRequestWriteCapability,
  type MembershipRole,
  type Operation,
  type PublicOperation,
  type RequestFor,
} from "./contract";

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
      // Z2
      | "instance.settings"
      | "operator.aiConfig"
      | "operator.agentConfig"
      | "operator.support"
      | "operator.reports"
      | "operator.dataRequests"
      | "operator.policies"
      | "employer.candidateRequest"
      | "employer.humanRating"
      | "employer.companyDataRequests"
      | "employer.writingStyle"
      | "employer.branding"
      | "employer.email"
      | "self.notifications"
      | "self.policyAcceptance"
      | "self.account"
      | "public.status"
      | "public.policyVersions"
      | "public.ratingStates"
      | "public.invite"
      // IN1
      | "public.instance"
      // J1
      | "employer.companySetup"
      // WS1
      | "operator.home"
    >();
  });

  test("a capability cannot be built from a plain object", () => {
    // @ts-expect-error the brand makes capabilities unforgeable outside convex/authz
    const forged: Capability<"employer.identity"> = { op: "employer.identity", actor: { userId: "x", role: "recruiter", sessionType: "recruiter-web" } };
    void forged;
  });

  test("operators have no candidate-data operation", () => {
    expectTypeOf<Extract<Operation, `operator.${string}`>>().toEqualTypeOf<
      "operator.companyMetadata" | "operator.companyQueue" | "operator.manageCompany" | "operator.aiConfig" | "operator.agentConfig" | "operator.support" | "operator.reports" | "operator.dataRequests" | "operator.policies" | "operator.home"
    >();
    // (Z2) No operator, instance, self or public request can name a candidate or a job, and a self request cannot
    // name whose rows it wants.
    type Unscoped = RequestFor<Extract<Operation, `operator.${string}` | `self.${string}` | `public.${string}` | "instance.settings">>;
    expectTypeOf<Extract<Unscoped, { candidateId: unknown }>>().toBeNever();
    expectTypeOf<Extract<Unscoped, { jobId: unknown }>>().toBeNever();
    expectTypeOf<Extract<Unscoped, { userId: unknown }>>().toBeNever();
  });

  test("(Z2) a capability is typed by the access it was authorized for", () => {
    type Publish = { op: "employer.jobs"; companyId: Id<"companies">; access: "publish" };
    expectTypeOf<Capability<"employer.jobs", Publish>["access"]>().toEqualTypeOf<"publish">();
    expectTypeOf<Decision<"employer.jobs", Publish>>().toEqualTypeOf<{ allowed: true; capability: JobPublishCapability } | { allowed: false; reason: (typeof DENY_REASONS)[number] }>();
    expectTypeOf<JobPublishCapability>().toMatchTypeOf<Capability<"employer.jobs">>();
    const publishOnly = (capability: JobPublishCapability) => capability.access;
    const decideOnly = (capability: JobRequestDecideCapability) => capability.access;
    const giveOnly = (capability: FeedbackGiveCapability) => capability.access;
    const rateOnly = (capability: HumanRatingGiveCapability) => capability.access;
    const typed = <C,>() => undefined as unknown as C;
    // Type checks only: never called.
    const typeOnly = () => {
      // @ts-expect-error a draft capability is not a publish capability
      publishOnly(typed<JobDraftCapability>());
      // @ts-expect-error nor is a capability for either access
      publishOnly(typed<Capability<"employer.jobs">>());
      // @ts-expect-error another operation's capability never fits
      publishOnly(typed<Capability<"employer.companySettings">>());
      // @ts-expect-error a read of job requests is not a decision
      decideOnly(typed<JobRequestReadCapability>());
      // @ts-expect-error a hiring manager's write is not a decision either
      decideOnly(typed<JobRequestWriteCapability>());
      // @ts-expect-error reading feedback does not let anyone give it
      giveOnly(typed<CapabilityWith<"employer.interviewFeedback", { access: "read" }>>());
      // @ts-expect-error reading human ratings does not let anyone rate
      rateOnly(typed<CapabilityWith<"employer.humanRating", { access: "read" }>>());
    };
    void typeOnly;
  });

  test("(Z2) public capabilities carry no actor; every other capability carries the verified caller", () => {
    expectTypeOf<PublicOperation>().toEqualTypeOf<"public.status" | "public.policyVersions" | "public.instance" | "public.ratingStates" | "public.invite">();
    expectTypeOf<Capability<"public.status">["actor"]>().toEqualTypeOf<null>();
    expectTypeOf<Capability<"self.account">["actor"]>().toEqualTypeOf<Actor>();
    expectTypeOf<Capability<"operator.support">["actor"]>().toEqualTypeOf<Actor>();
    expectTypeOf<Capability["actor"]>().toEqualTypeOf<Actor | null>();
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
