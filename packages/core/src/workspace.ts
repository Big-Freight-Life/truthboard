/**
 * The workspace shell's server-side gate and the pages around it (build plan WS1; prototype system.js and app.js).
 * Pure rules: the authorization layer gathers the facts on the server and the web app shows the decision. A system
 * page is decided here, before any workspace page renders, never by hiding a link.
 */
import type { CompanyStatusName } from "./instance";

/** The four signed-in workspaces. Employers work in `recruiter` (Admin, Recruiter) or `manager` (Hiring manager). */
export const WORKSPACE_AREAS = Object.freeze(["candidate", "recruiter", "manager", "operator"] as const);
export type WorkspaceArea = (typeof WORKSPACE_AREAS)[number];

/** A company team role (spec 6b). `viewer` is the dropped Reviewer role: it opens nothing. */
export type TeamRole = "admin" | "recruiter" | "hiring_manager" | "viewer";

/** The role a denied page needs, as the access-denied page names it. */
export type NeededRole = "Candidate" | "Recruiter" | "Admin" | "Hiring manager" | "Operator";

/** How the account is described on the access-denied page ("You’re signed in as a …"); `null`: no role chosen yet. */
export type AccountLabel = "candidate" | "recruiter" | "admin" | "hiring manager" | "viewer" | "operator" | null;

/** Recruiter-workspace pages that only an Admin opens (prototype `company`, `rsettings`). */
export const ADMIN_PAGES = Object.freeze(["company", "rsettings"] as const);
/** Pages that read candidate evidence: a suspended company can't open them (prototype `SYS_EVIDENCE_PAGES`). */
export const EVIDENCE_PAGES = Object.freeze(["review", "saved", "compare", "results", "minbox", "mcompare"] as const);

export type GateFacts = {
  area: WorkspaceArea;
  page: string;
  /** The operator turned maintenance on (IN1's settings). The operator workspace and public pages stay reachable. */
  maintenance: boolean;
  /** `none`: no session was sent. `ended`: one was sent but is no longer valid (expired, revoked, deleted account). */
  session: "none" | "ended" | "active";
  /** The account's role; `null` while it has none (role choice). */
  role: "candidate" | "recruiter" | "operator" | null;
  /** The account's active team role, for a recruiter account in a company. */
  teamRole: TeamRole | null;
  /** That company's status. */
  companyStatus: CompanyStatusName | null;
  /** A single-company instance (no approval rules to suspend a company under). */
  single: boolean;
};

export type GateDecision =
  | { kind: "open" }
  | { kind: "maintenance" }
  | { kind: "session-expired" }
  | { kind: "sign-in" }
  | { kind: "access-denied"; need: NeededRole; as: AccountLabel; back: string | null }
  | { kind: "account-suspended" };

/** The workspace an account works in: a hiring manager's is `manager`; an account with no role has none yet. */
export function accountWorkspace(role: GateFacts["role"], teamRole: TeamRole | null): WorkspaceArea | null {
  void role; void teamRole;
  return null; // WS1 contract: implemented with the rules below.
}

/** Where an account's workspace starts, or `null` while that workspace has no page yet. */
export function workspaceHome(area: WorkspaceArea | null): string | null {
  void area;
  return null;
}

/** What to show instead of a workspace page, or `open`. Deny by default until the rules land. */
export function workspaceGate(facts: GateFacts): GateDecision {
  void facts;
  return { kind: "sign-in" };
}

/** A Getting started step the Admin's checklist shows (prototype `gsSteps`), read from real company state. */
export type GettingStartedStepId = "company" | "verify";
export type GettingStartedStep = { id: GettingStartedStepId; done: boolean };

/**
 * The steps whose state exists today. Registration point: J2 adds `job` and `reqs` (create a job, add requirements),
 * I1 adds `invite` (send the invite link), R1 adds `review` (review your first candidate). TODO(J2, I1, R1).
 */
export function gettingStartedSteps(company: { status: CompanyStatusName; domainVerified: boolean }): GettingStartedStep[] {
  void company;
  return [];
}
