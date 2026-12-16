import { describe, expect, it } from "vitest";
import {
  POLICY_KINDS,
  POLICY_SUMMARY_MAX,
  POLICY_TITLE,
  compareVersions,
  policyDraftProblem,
  policyKindFor,
  policySummary,
  workspaceGate,
  type GateFacts,
  type PolicyDraft,
} from "../src/index";

const draft = (over: Partial<PolicyDraft> = {}): PolicyDraft => ({
  kind: "candidate",
  version: "1.1",
  summary: "We now keep sign-in logs for 90 days.",
  effective: "2027-01-15",
  ...over,
});

describe("policy versions", () => {
  it("names the two policies (prototype POL_AUD)", () => {
    expect([...POLICY_KINDS]).toEqual(["candidate", "employer"]);
    expect(POLICY_TITLE).toEqual({ candidate: "Privacy notice and candidate terms", employer: "Employer terms" });
  });

  it("compares version numbers part by part", () => {
    expect(compareVersions("1.1", "1.0")).toBeGreaterThan(0);
    expect(compareVersions("1.0", "1.1")).toBeLessThan(0);
    expect(compareVersions("1.10", "1.9")).toBeGreaterThan(0);
    expect(compareVersions("2", "1.9.9")).toBeGreaterThan(0);
    expect(compareVersions("1", "1.0")).toBe(0);
    expect(compareVersions("1.0.0", "1")).toBe(0);
    expect(compareVersions("1.0.1", "1")).toBeGreaterThan(0);
  });

  it("collapses whitespace and invisible characters in the summary", () => {
    expect(policySummary("  We now keep\n\nsign-in   logs.​ ")).toBe("We now keep sign-in logs.");
    expect(policySummary("​​")).toBe("");
  });

  it("accepts a well-formed version after the current one", () => {
    expect(policyDraftProblem(draft(), "1.0")).toBeNull();
    expect(policyDraftProblem(draft({ kind: "employer", version: "2.0" }), "1.9")).toBeNull();
    // The first version of a policy: any well-formed number.
    expect(policyDraftProblem(draft({ version: "1.0" }), null)).toBeNull();
  });

  it("refuses an unknown policy", () => {
    for (const kind of ["", "Candidate", "operator", "terms", "constructor", "__proto__"]) expect(policyDraftProblem(draft({ kind }), null), kind).toBe("invalid_kind");
  });

  it("refuses a malformed version number (prototype: “Use a version number like 1.1.”)", () => {
    for (const version of ["", "v1.1", "1.", ".1", "1..1", "1.1.1.1", "one", "1.1 ", " 1.1", "12345", "1,1", "-1", "1e2"]) {
      expect(policyDraftProblem(draft({ version }), null), version).toBe("invalid_version");
    }
  });

  it("refuses a version that isn't after the current one (prototype: “Use a version after 1.0.”)", () => {
    expect(policyDraftProblem(draft({ version: "1.0" }), "1.0")).toBe("version_not_after_current");
    expect(policyDraftProblem(draft({ version: "1" }), "1.0")).toBe("version_not_after_current");
    expect(policyDraftProblem(draft({ version: "0.9" }), "1.0")).toBe("version_not_after_current");
    expect(policyDraftProblem(draft({ version: "1.9" }), "1.10")).toBe("version_not_after_current");
  });

  it("needs a summary of 10 to 400 characters, counted after tidying", () => {
    expect(policyDraftProblem(draft({ summary: "Too short" }), null)).toBe("summary_too_short");
    expect(policyDraftProblem(draft({ summary: "   short    \n  x " }), null)).toBe("summary_too_short");
    expect(policyDraftProblem(draft({ summary: "x".repeat(POLICY_SUMMARY_MAX) }), null)).toBeNull();
    expect(policyDraftProblem(draft({ summary: "x".repeat(POLICY_SUMMARY_MAX + 1) }), null)).toBe("summary_too_long");
    expect(policyDraftProblem(draft({ summary: "0123456789" }), null)).toBeNull();
  });

  it("needs a real calendar date for the effective date", () => {
    for (const effective of ["", "2027-1-15", "15/01/2027", "2027-02-30", "2027-13-01", "2027-00-10", "2027-01-15T00:00:00Z", "tomorrow", "20270115"]) {
      expect(policyDraftProblem(draft({ effective }), null), effective).toBe("invalid_effective_date");
    }
    expect(policyDraftProblem(draft({ effective: "2028-02-29" }), null)).toBeNull();
    expect(policyDraftProblem(draft({ effective: "2027-02-29" }), null)).toBe("invalid_effective_date");
  });

  it("checks the kind first, then the version, the summary and the date", () => {
    expect(policyDraftProblem({ kind: "x", version: "x", summary: "", effective: "" }, null)).toBe("invalid_kind");
    expect(policyDraftProblem({ kind: "candidate", version: "x", summary: "", effective: "" }, null)).toBe("invalid_version");
    expect(policyDraftProblem({ kind: "candidate", version: "1.0", summary: "", effective: "" }, "1.0")).toBe("version_not_after_current");
    expect(policyDraftProblem({ kind: "candidate", version: "1.1", summary: "", effective: "" }, "1.0")).toBe("summary_too_short");
  });

  it("gives each account the policy it accepts; an operator accepts none", () => {
    expect(policyKindFor("candidate")).toBe("candidate");
    expect(policyKindFor("recruiter")).toBe("employer");
    expect(policyKindFor("operator")).toBeNull();
    expect(policyKindFor(null)).toBeNull();
    expect(policyKindFor("admin" as never)).toBeNull();
  });
});

describe("the workspace gate and a policy update (prototype sysGate wrapper)", () => {
  const facts = (over: Partial<GateFacts> = {}): GateFacts => ({
    area: "candidate", page: "evidence", maintenance: false, session: "active", role: "candidate", teamRole: null,
    companyStatus: null, single: false, policyDue: null, securityGaps: false, ...over,
  });

  it("shows the policy update before any page of the account's own workspace", () => {
    expect(workspaceGate(facts({ policyDue: "candidate" }))).toEqual({ kind: "policy-update", policy: "candidate" });
    expect(workspaceGate(facts({ page: "settings", policyDue: "candidate" }))).toEqual({ kind: "policy-update", policy: "candidate" });
    for (const [area, page, teamRole] of [["recruiter", "jobs", "recruiter"], ["recruiter", "company", "admin"], ["manager", "minbox", "hiring_manager"], ["recruiter", "racct", "hiring_manager"]] as const) {
      expect(workspaceGate(facts({ area, page, role: "recruiter", teamRole, companyStatus: "approved", policyDue: "employer" })), `${area}/${page}`).toEqual({ kind: "policy-update", policy: "employer" });
    }
    // An employer account with no company yet sets one up only after accepting too.
    expect(workspaceGate(facts({ area: "recruiter", page: "company", role: "recruiter", policyDue: "employer" }))).toEqual({ kind: "policy-update", policy: "employer" });
    expect(workspaceGate(facts())).toEqual({ kind: "open" });
  });

  it("comes after maintenance, the session and every access rule: it never opens what they refuse", () => {
    expect(workspaceGate(facts({ maintenance: true, policyDue: "candidate" }))).toEqual({ kind: "maintenance" });
    expect(workspaceGate(facts({ session: "ended", policyDue: "candidate" }))).toEqual({ kind: "session-expired" });
    expect(workspaceGate(facts({ session: "none", policyDue: "candidate" }))).toEqual({ kind: "sign-in" });
    // Another workspace stays denied.
    expect(workspaceGate(facts({ area: "operator", page: "home", policyDue: "candidate" }))).toMatchObject({ kind: "access-denied", need: "Operator" });
    // A Recruiter on an Admin page is still denied.
    expect(workspaceGate(facts({ area: "recruiter", page: "company", role: "recruiter", teamRole: "recruiter", companyStatus: "approved", policyDue: "employer" }))).toMatchObject({ kind: "access-denied", need: "Admin" });
    // A suspended company's evidence page is still Account suspended.
    expect(workspaceGate(facts({ area: "recruiter", page: "review", role: "recruiter", teamRole: "recruiter", companyStatus: "suspended", policyDue: "employer" }))).toEqual({ kind: "account-suspended" });
  });

  it("only asks for the policy the account accepts", () => {
    // A candidate is never shown the employer terms, and an employer user never the candidate policy.
    expect(workspaceGate(facts({ policyDue: "employer" }))).toEqual({ kind: "open" });
    expect(workspaceGate(facts({ area: "recruiter", page: "jobs", role: "recruiter", teamRole: "recruiter", companyStatus: "approved", policyDue: "candidate" }))).toEqual({ kind: "open" });
    // An operator accepts no policy, and an account with no role yet opens its role choice.
    expect(workspaceGate(facts({ area: "operator", page: "home", role: "operator", policyDue: "employer" }))).toEqual({ kind: "open" });
    expect(workspaceGate(facts({ role: null, policyDue: "candidate" }))).toEqual({ kind: "open" });
  });
});
