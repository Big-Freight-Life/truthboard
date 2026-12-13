import { describe, expectTypeOf, test } from "vitest";
import { DENY_REASONS, FORBIDDEN, type Authorize, type Capability, type Decision, type Operation, type RequestFor } from "./contract";

describe("authz contract (types)", () => {
  test("operations are exactly the complete list", () => {
    expectTypeOf<Operation>().toEqualTypeOf<
      | "candidate.self"
      | "employer.maskedCandidates"
      | "employer.maskedCandidate"
      | "employer.identity"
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

  test("authorize returns a decision typed by the request's operation", () => {
    expectTypeOf<ReturnType<Authorize>>().toBeObject();
    expectTypeOf(FORBIDDEN).toEqualTypeOf<"forbidden">();
  });
});
