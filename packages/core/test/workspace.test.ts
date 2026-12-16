import { describe, expect, it } from "vitest";
import {
  ADMIN_PAGES,
  EVIDENCE_PAGES,
  WORKSPACE_AREAS,
  accountWorkspace,
  gettingStartedSteps,
  workspaceGate,
  workspaceHome,
  type GateFacts,
} from "../src/workspace";

// Ported from prototype/test.mjs (system.js `sysGate`): the server-side gate in front of every workspace page.
const facts = (over: Partial<GateFacts> = {}): GateFacts => ({
  area: "recruiter",
  page: "jobs",
  maintenance: false,
  session: "active",
  role: "recruiter",
  teamRole: "admin",
  companyStatus: "approved",
  single: false,
  policyDue: null,
  securityGaps: false,
  ...over,
});

describe("workspace areas", () => {
  it("lists the four signed-in workspaces and the prototype's Admin and evidence pages", () => {
    expect([...WORKSPACE_AREAS]).toEqual(["candidate", "recruiter", "manager", "operator"]);
    expect([...ADMIN_PAGES]).toEqual(["company", "rsettings", "reqs"]);
    expect([...EVIDENCE_PAGES]).toEqual(["review", "saved", "compare", "results", "minbox", "mcompare"]);
  });

  it("puts an account in its workspace: a hiring manager works in the manager workspace", () => {
    expect(accountWorkspace("candidate", null)).toBe("candidate");
    expect(accountWorkspace("operator", null)).toBe("operator");
    expect(accountWorkspace("recruiter", null)).toBe("recruiter");
    expect(accountWorkspace("recruiter", "admin")).toBe("recruiter");
    expect(accountWorkspace("recruiter", "recruiter")).toBe("recruiter");
    expect(accountWorkspace("recruiter", "hiring_manager")).toBe("manager");
    expect(accountWorkspace("recruiter", "viewer")).toBeNull();
    expect(accountWorkspace(null, null)).toBeNull();
  });

  it("starts each workspace at its home; the manager workspace at Requests until HM1", () => {
    expect(workspaceHome("candidate")).toBe("/candidate");
    expect(workspaceHome("recruiter")).toBe("/recruiter");
    expect(workspaceHome("operator")).toBe("/operator");
    expect(workspaceHome("manager")).toBe("/manager/requests");
    expect(workspaceHome(null)).toBeNull();
  });
});

describe("the workspace gate", () => {
  it("opens a page the account may use", () => {
    expect(workspaceGate(facts())).toEqual({ kind: "open" });
    expect(workspaceGate(facts({ area: "candidate", page: "home", role: "candidate", teamRole: null, companyStatus: null }))).toEqual({ kind: "open" });
    expect(workspaceGate(facts({ area: "operator", page: "home", role: "operator", teamRole: null, companyStatus: null }))).toEqual({ kind: "open" });
  });

  it("asks a visitor with no session to sign in", () => {
    expect(workspaceGate(facts({ session: "none", role: null, teamRole: null }))).toEqual({ kind: "sign-in" });
  });

  it("shows Session expired for a session that ended, before any role rule", () => {
    expect(workspaceGate(facts({ session: "ended", role: null, teamRole: null }))).toEqual({ kind: "session-expired" });
    expect(workspaceGate(facts({ session: "ended", area: "operator" }))).toEqual({ kind: "session-expired" });
  });

  it("shows Maintenance on every candidate and employer page, over an ended session or a missing one", () => {
    for (const area of ["candidate", "recruiter", "manager"] as const) {
      for (const session of ["none", "ended", "active"] as const) {
        expect(workspaceGate(facts({ area, session, maintenance: true }))).toEqual({ kind: "maintenance" });
      }
    }
  });

  it("keeps the operator workspace reachable in maintenance, so it can be ended", () => {
    const op = facts({ area: "operator", page: "instance", role: "operator", teamRole: null, companyStatus: null, maintenance: true });
    expect(workspaceGate(op)).toEqual({ kind: "open" });
    // Still gated as usual: maintenance never opens the operator workspace to anyone else.
    expect(workspaceGate({ ...op, role: "recruiter" })).toMatchObject({ kind: "access-denied", need: "Operator" });
    expect(workspaceGate({ ...op, session: "none" })).toEqual({ kind: "sign-in" });
  });

  it("denies another workspace's page from the server, naming the role it needs and the account's own home", () => {
    expect(workspaceGate(facts({ area: "operator", page: "home" }))).toEqual({
      kind: "access-denied", need: "Operator", as: "admin", back: "/recruiter",
    });
    expect(workspaceGate(facts({ area: "candidate", page: "home" }))).toEqual({
      kind: "access-denied", need: "Candidate", as: "admin", back: "/recruiter",
    });
    expect(workspaceGate(facts({ area: "recruiter", page: "jobs", role: "candidate", teamRole: null, companyStatus: null }))).toEqual({
      kind: "access-denied", need: "Recruiter", as: "candidate", back: "/candidate",
    });
    expect(workspaceGate(facts({ area: "recruiter", page: "company", role: "operator", teamRole: null, companyStatus: null }))).toEqual({
      kind: "access-denied", need: "Admin", as: "operator", back: "/operator",
    });
    expect(workspaceGate(facts({ area: "manager", page: "minbox", role: "candidate", teamRole: null, companyStatus: null }))).toEqual({
      kind: "access-denied", need: "Hiring manager", as: "candidate", back: "/candidate",
    });
  });

  it("refuses a Recruiter on Admin and company settings, but opens the rest of the recruiter workspace", () => {
    for (const page of ADMIN_PAGES) {
      expect(workspaceGate(facts({ page, teamRole: "recruiter" }))).toEqual({
        kind: "access-denied", need: "Admin", as: "recruiter", back: "/recruiter",
      });
      expect(workspaceGate(facts({ page, teamRole: "admin" }))).toEqual({ kind: "open" });
    }
    expect(workspaceGate(facts({ page: "review", teamRole: "recruiter" }))).toEqual({ kind: "open" });
  });

  it("opens Admin to an employer account with no company yet, so it can set one up", () => {
    expect(workspaceGate(facts({ page: "company", teamRole: null, companyStatus: null }))).toEqual({ kind: "open" });
  });

  it("sends a hiring manager to the manager workspace, except for Your account", () => {
    expect(workspaceGate(facts({ page: "review", teamRole: "hiring_manager" }))).toEqual({
      kind: "access-denied", need: "Recruiter", as: "hiring manager", back: "/manager/requests",
    });
    expect(workspaceGate(facts({ page: "company", teamRole: "hiring_manager" }))).toEqual({
      kind: "access-denied", need: "Admin", as: "hiring manager", back: "/manager/requests",
    });
    expect(workspaceGate(facts({ page: "racct", teamRole: "hiring_manager" }))).toEqual({ kind: "open" });
    // Only a hiring manager keeps Your account there: no other account opens it through that exception.
    expect(workspaceGate(facts({ page: "racct", role: "candidate", teamRole: null }))).toMatchObject({ kind: "access-denied", as: "candidate" });
    expect(workspaceGate(facts({ page: "racct", role: "operator", teamRole: null }))).toMatchObject({ kind: "access-denied", as: "operator" });
    expect(workspaceGate(facts({ page: "racct", teamRole: "viewer" }))).toMatchObject({ kind: "access-denied", as: "viewer" });
    expect(workspaceGate(facts({ area: "manager", page: "minbox", teamRole: "hiring_manager" }))).toEqual({ kind: "open" });
    expect(workspaceGate(facts({ area: "manager", page: "mreqs", teamRole: "hiring_manager" }))).toEqual({ kind: "open" });
  });

  // Q1 (spec 6b): the request queue is an Admin page; a Recruiter gets the access-denied page from the gate.
  it("opens the request queue to an Admin only", () => {
    expect(workspaceGate(facts({ page: "reqs", teamRole: "admin" }))).toEqual({ kind: "open" });
    expect(workspaceGate(facts({ page: "reqs", teamRole: "recruiter" }))).toEqual({ kind: "access-denied", need: "Admin", as: "recruiter", back: "/recruiter" });
    expect(workspaceGate(facts({ page: "reqs", teamRole: "hiring_manager" }))).toEqual({ kind: "access-denied", need: "Admin", as: "hiring manager", back: "/manager/requests" });
  });

  it("keeps an Admin or Recruiter out of the manager workspace, and a viewer out of both", () => {
    expect(workspaceGate(facts({ area: "manager", page: "minbox", teamRole: "admin" }))).toEqual({
      kind: "access-denied", need: "Hiring manager", as: "admin", back: "/recruiter",
    });
    expect(workspaceGate(facts({ page: "jobs", teamRole: "viewer" }))).toEqual({
      kind: "access-denied", need: "Recruiter", as: "viewer", back: null,
    });
    expect(workspaceGate(facts({ area: "manager", page: "minbox", teamRole: "viewer" }))).toEqual({
      kind: "access-denied", need: "Hiring manager", as: "viewer", back: null,
    });
  });

  it("lets an account with no role yet reach only the candidate workspace's role choice", () => {
    expect(workspaceGate(facts({ area: "candidate", page: "home", role: null, teamRole: null, companyStatus: null }))).toEqual({ kind: "open" });
    expect(workspaceGate(facts({ area: "recruiter", page: "jobs", role: null, teamRole: null, companyStatus: null }))).toEqual({
      kind: "access-denied", need: "Recruiter", as: null, back: null,
    });
    expect(workspaceGate(facts({ area: "operator", page: "home", role: null, teamRole: null, companyStatus: null }))).toEqual({
      kind: "access-denied", need: "Operator", as: null, back: null,
    });
  });

  it("shows Account suspended on evidence pages of a suspended company, and nowhere else", () => {
    for (const page of EVIDENCE_PAGES) {
      const area = page === "minbox" || page === "mcompare" ? "manager" : "recruiter";
      const teamRole = area === "manager" ? "hiring_manager" : "recruiter";
      expect(workspaceGate(facts({ area, page, teamRole, companyStatus: "suspended" }))).toEqual({ kind: "account-suspended" });
      expect(workspaceGate(facts({ area, page, teamRole, companyStatus: "approved" }))).toEqual({ kind: "open" });
    }
    for (const page of ["company", "rsettings", "racct", "jobs"]) {
      expect(workspaceGate(facts({ page, companyStatus: "suspended" }))).toEqual({ kind: "open" });
    }
  });

  it("never suspends on a single-company instance, and denial wins over suspension", () => {
    expect(workspaceGate(facts({ page: "review", companyStatus: "suspended", single: true }))).toEqual({ kind: "open" });
    expect(workspaceGate(facts({ area: "manager", page: "minbox", teamRole: "admin", companyStatus: "suspended" }))).toMatchObject({
      kind: "access-denied",
    });
  });

  it("refuses an unknown workspace area or role by default", () => {
    // An unknown area names no account and no way back, whoever asks.
    expect(workspaceGate(facts({ area: "admin" as never }))).toEqual({ kind: "access-denied", need: "Recruiter", as: null, back: null });
    for (const area of ["candidate", "recruiter", "operator"] as const) {
      expect(workspaceGate(facts({ area, role: "root" as never, teamRole: null }))).toEqual({ kind: "access-denied", need: area === "candidate" ? "Candidate" : area === "operator" ? "Operator" : "Recruiter", as: null, back: null });
      // A name the label table inherits from Object is still unknown.
      expect(workspaceGate(facts({ area, teamRole: "constructor" as never }))).toEqual({ kind: "access-denied", need: area === "candidate" ? "Candidate" : area === "operator" ? "Operator" : "Recruiter", as: null, back: null });
      expect(workspaceGate(facts({ area, teamRole: "owner" as never }))).toEqual({ kind: "access-denied", need: area === "candidate" ? "Candidate" : area === "operator" ? "Operator" : "Recruiter", as: null, back: null });
    }
    expect(workspaceGate(facts({ session: "maybe" as never }))).toEqual({ kind: "sign-in" });
  });
});

describe("Getting started", () => {
  it("shows the built steps, read from the company's real state", () => {
    expect(gettingStartedSteps({ status: "unreviewed", domainVerified: false })).toEqual([
      { id: "company", done: true },
      { id: "verify", done: false },
    ]);
    expect(gettingStartedSteps({ status: "approved", domainVerified: true })).toEqual([
      { id: "company", done: true },
      { id: "verify", done: true },
    ]);
  });

  it("counts a set-up company as done whatever its status, as the prototype does", () => {
    for (const status of ["unreviewed", "needs-info", "rejected", "suspended"] as const) {
      expect(gettingStartedSteps({ status, domainVerified: false })[0]).toEqual({ id: "company", done: true });
    }
  });
});

describe("(AC1) sessions, the security policy and closed companies", () => {
  it("an employer session Truthboard hasn't recorded yet is registered before any page opens", () => {
    expect(workspaceGate(facts({ session: "unregistered" }))).toEqual({ kind: "session-unregistered" });
    expect(workspaceGate(facts({ session: "unregistered", page: "racct" }))).toEqual({ kind: "session-unregistered" });
    // Maintenance still comes first.
    expect(workspaceGate(facts({ session: "unregistered", maintenance: true }))).toEqual({ kind: "maintenance" });
  });

  it("a member who doesn't meet the company's security policy sees only Your account", () => {
    for (const teamRole of ["admin", "recruiter", "hiring_manager"] as const) {
      const area = teamRole === "hiring_manager" ? "manager" : "recruiter";
      expect(workspaceGate(facts({ teamRole, area, page: area === "manager" ? "minbox" : "jobs", securityGaps: true }))).toEqual({ kind: "policy-not-met" });
      expect(workspaceGate(facts({ teamRole, area: "recruiter", page: "racct", securityGaps: true }))).toEqual({ kind: "open" });
    }
    expect(workspaceGate(facts({ page: "rsettings", securityGaps: true }))).toEqual({ kind: "policy-not-met" });
  });

  it("a closed company's members see that it is closed, on every page but Your account", () => {
    for (const page of ["jobs", "company", "rsettings", "review"]) {
      expect(workspaceGate(facts({ page, companyStatus: "closed" })), page).toEqual({ kind: "company-closed" });
    }
    expect(workspaceGate(facts({ area: "manager", teamRole: "hiring_manager", page: "minbox", companyStatus: "closed" }))).toEqual({ kind: "company-closed" });
    expect(workspaceGate(facts({ page: "racct", companyStatus: "closed" }))).toEqual({ kind: "open" });
    // Closed wins over the policy: there is nothing left to fix.
    expect(workspaceGate(facts({ page: "jobs", companyStatus: "closed", securityGaps: true }))).toEqual({ kind: "company-closed" });
  });

  it("the policy and closure never open a page the role can't see", () => {
    expect(workspaceGate(facts({ area: "operator", page: "home", securityGaps: true }))).toMatchObject({ kind: "access-denied" });
    expect(workspaceGate(facts({ area: "candidate", page: "home", companyStatus: "closed" }))).toMatchObject({ kind: "access-denied" });
  });

  it("an account with no company has no policy and nothing closed", () => {
    expect(workspaceGate(facts({ teamRole: null, companyStatus: null, page: "company" }))).toEqual({ kind: "open" });
  });
});
