/**
 * The workspace shell's server-side gate and the pages around it (build plan WS1; prototype system.js and app.js).
 * Pure rules: the authorization layer gathers the facts on the server and the web app shows the decision. A system
 * page is decided here, before any workspace page renders, never by hiding a link.
 */
import type { CompanyStatusName } from "./instance";
import { policyKindFor, type PolicyKind } from "./policy";

/** The four signed-in workspaces. Employers work in `recruiter` (Admin, Recruiter) or `manager` (Hiring manager). */
export const WORKSPACE_AREAS = Object.freeze(["candidate", "recruiter", "manager", "operator"] as const);
export type WorkspaceArea = (typeof WORKSPACE_AREAS)[number];

/** A company team role (spec 6b). `viewer` is the dropped Reviewer role: it opens nothing. */
export type TeamRole = "admin" | "recruiter" | "hiring_manager" | "viewer";

/** The role a denied page needs, as the access-denied page names it. */
export type NeededRole = "Candidate" | "Recruiter" | "Admin" | "Hiring manager" | "Operator";

/** How the account is described on the access-denied page ("You’re signed in as a …"); `null`: no role chosen yet. */
export type AccountLabel = "candidate" | "recruiter" | "admin" | "hiring manager" | "viewer" | "operator" | null;

/** Recruiter-workspace pages that only an Admin opens (prototype `company`, `rsettings`; Q1 `reqs`, the request queue). */
export const ADMIN_PAGES = Object.freeze(["company", "rsettings", "reqs"] as const);
/** Pages that read candidate evidence: a suspended company can't open them (prototype `SYS_EVIDENCE_PAGES`). */
export const EVIDENCE_PAGES = Object.freeze(["review", "saved", "compare", "results", "minbox", "mcompare"] as const);

export type GateFacts = {
  area: WorkspaceArea;
  page: string;
  /** The operator turned maintenance on (IN1's settings). The operator workspace and public pages stay reachable. */
  maintenance: boolean;
  /** `none`: no session was sent. `ended`: one was sent but is no longer valid (expired, revoked, deleted account). */
  session: "none" | "ended" | "active" | "unregistered";
  /** The account's role; `null` while it has none (role choice). */
  role: "candidate" | "recruiter" | "operator" | null;
  /** The account's active team role, for a recruiter account in a company. */
  teamRole: TeamRole | null;
  /** That company's status. */
  companyStatus: CompanyStatusName | null;
  /** A single-company instance (no approval rules to suspend a company under). */
  single: boolean;
  /** (RC1) The policy this account must accept before continuing: a newer version than it last accepted. */
  policyDue: PolicyKind | null;
  /** (AC1) The account doesn't meet its company's security policy (two-step off, or a work email off the domain). */
  securityGaps: boolean;
};

export type GateDecision =
  | { kind: "open" }
  | { kind: "maintenance" }
  | { kind: "session-expired" }
  /** (AC1) A sign-in session Truthboard hasn't recorded yet: the web server records it, then asks again. */
  | { kind: "session-unregistered" }
  /** (AC1) The company's security policy isn't met: only Your account opens, to fix it. */
  | { kind: "policy-not-met" }
  /** (AC1) The company is closed: its records are read-locked. */
  | { kind: "company-closed" }
  | { kind: "sign-in" }
  | { kind: "access-denied"; need: NeededRole; as: AccountLabel; back: string | null }
  | { kind: "account-suspended" }
  /** (RC1) A newer version of the account's policy: shown before any workspace page until it is accepted. */
  | { kind: "policy-update"; policy: PolicyKind };

const ROLES = new Set(["candidate", "recruiter", "operator"]);
const TEAM_ROLES = new Set(["admin", "recruiter", "hiring_manager", "viewer"]);
const ACCOUNT_LABEL: Record<TeamRole, AccountLabel> = { admin: "admin", recruiter: "recruiter", hiring_manager: "hiring manager", viewer: "viewer" };
const isAdminPage = (page: string) => (ADMIN_PAGES as readonly string[]).includes(page);
const isEvidencePage = (page: string) => (EVIDENCE_PAGES as readonly string[]).includes(page);
/** The hiring manager's own page in the recruiter workspace (prototype `racct`, Your account). */
const OWN_ACCOUNT_PAGE = "racct";
const ownAccountPage = (area: WorkspaceArea, page: string) => area === "recruiter" && page === OWN_ACCOUNT_PAGE;

/** The workspace an account works in: a hiring manager's is `manager`; an account with no role has none yet. */
export function accountWorkspace(role: GateFacts["role"], teamRole: TeamRole | null): WorkspaceArea | null {
  if (role === "candidate") return "candidate";
  if (role === "operator") return "operator";
  if (role !== "recruiter") return null;
  if (teamRole === null || teamRole === "admin" || teamRole === "recruiter") return "recruiter";
  if (teamRole === "hiring_manager") return "manager";
  return null; // a viewer, or a team role this build doesn't know, opens nothing
}

/** Where an account's workspace starts, or `null` while that workspace has no page yet. */
export function workspaceHome(area: WorkspaceArea | null): string | null {
  if (area === "candidate" || area === "recruiter" || area === "operator") return `/${area}`;
  // Q1 opens the manager workspace with Requests. TODO(HM1): its Home (Shared with you) becomes the start.
  if (area === "manager") return "/manager/requests";
  return null;
}

/** How the access-denied page names the account. */
function accountLabel(role: GateFacts["role"], teamRole: TeamRole | null): AccountLabel {
  if (role === "recruiter" && teamRole !== null) return TEAM_ROLES.has(teamRole) ? ACCOUNT_LABEL[teamRole] : null;
  return role !== null && ROLES.has(role) ? role : null;
}

/** The role a page needs, as the access-denied page names it. */
function neededRole(area: WorkspaceArea, page: string): NeededRole {
  if (area === "candidate") return "Candidate";
  if (area === "operator") return "Operator";
  if (area === "manager") return "Hiring manager";
  return isAdminPage(page) ? "Admin" : "Recruiter";
}

/**
 * What to show instead of a workspace page, or `open` (prototype `sysGate`). Maintenance and an ended session win over
 * everything, so they come before the sign-in check. Then: another workspace's page is denied, naming the account's
 * own home; within the recruiter workspace the company role decides; a suspended company can't open evidence pages.
 * Anything this build doesn't recognize is denied.
 */
export function workspaceGate(facts: GateFacts): GateDecision {
  const { area, page, role, teamRole } = facts;
  // The operator workspace stays reachable in maintenance, so an operator can end it.
  if (facts.maintenance && area !== "operator") return { kind: "maintenance" };
  if (facts.session === "ended") return { kind: "session-expired" };
  // (AC1) A session Truthboard hasn't recorded: the web server records it and asks again before any page opens.
  if (facts.session === "unregistered") return { kind: "session-unregistered" };
  if (facts.session !== "active") return { kind: "sign-in" };
  if (!(WORKSPACE_AREAS as readonly string[]).includes(area)) return { kind: "access-denied", need: "Recruiter", as: null, back: null };
  // A role or team role this build doesn't know gets no label and no workspace (both helpers return null), so it is
  // denied below.
  const as = accountLabel(role, teamRole);
  const own = accountWorkspace(role, teamRole);
  const deny = (need: NeededRole = neededRole(area, page)): GateDecision => ({ kind: "access-denied", need, as, back: workspaceHome(own) });
  // No role chosen yet: role choice lives in the candidate workspace's entry page.
  if (role === null) return area === "candidate" ? { kind: "open" } : deny();
  // A hiring manager keeps Your account in the recruiter workspace (prototype `racct`).
  const ownAccount = area === "recruiter" && page === OWN_ACCOUNT_PAGE && teamRole === "hiring_manager";
  if (own !== area && !ownAccount) return deny();
  // Admin pages need the Admin role; an employer account with no company may open Admin to set one up.
  if (area === "recruiter" && isAdminPage(page) && teamRole !== null && teamRole !== "admin") return deny("Admin");
  // (AC1) A closed company is read-locked, and a member who doesn't meet its security policy sees only Your account,
  // where they fix it. Both only after the access rules above, so they never open a page the role can't see.
  const team = area === "recruiter" || area === "manager";
  if (team && teamRole !== null && !ownAccountPage(area, page)) {
    if (facts.companyStatus === "closed") return { kind: "company-closed" };
    if (facts.securityGaps) return { kind: "policy-not-met" };
  }
  // A suspended company keeps its account, Admin and records, but can't read evidence. A single-company instance has no
  // approval rules to suspend a company under.
  if ((area === "recruiter" || area === "manager") && facts.companyStatus === "suspended" && !facts.single && isEvidencePage(page)) {
    return { kind: "account-suspended" };
  }
  // (RC1) A newer version of the account's own policy is accepted before any page of its workspace; only after every
  // access rule above, so it never opens what they refuse. An operator, or an account with no role yet, has none.
  const policy = policyKindFor(role);
  if (policy !== null && facts.policyDue === policy) return { kind: "policy-update", policy };
  return { kind: "open" };
}

/** A Getting started step the Admin's checklist shows (prototype `gsSteps`), read from real company state. */
export type GettingStartedStepId = "company" | "verify";
export type GettingStartedStep = { id: GettingStartedStepId; done: boolean };

/**
 * The steps whose state exists today. Registration point: J2 adds `job` and `reqs` (create a job, add requirements),
 * I1 adds `invite` (send the invite link), R1 adds `review` (review your first candidate). TODO(J2, I1, R1).
 */
export function gettingStartedSteps(company: { status: CompanyStatusName; domainVerified: boolean }): GettingStartedStep[] {
  // A company exists once it is set up, whatever its status (prototype: `!!c.name && c.status !== 'none'`).
  return [
    { id: "company", done: true },
    { id: "verify", done: company.domainVerified === true },
  ];
}
