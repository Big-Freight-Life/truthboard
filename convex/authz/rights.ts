import type { MembershipRole } from "./contract";

/**
 * (Z1, spec 6b) What each company role may do: the single source the read-only roles matrix in company settings (E1)
 * displays. `authorize` enforces these rights; `rights.test.ts` probes `authorize` for every role and right and fails
 * if this table and the enforced rules ever disagree.
 *
 *  - `yes`: allowed on any of the company's jobs (subject to every company, job and candidate check).
 *  - `shared`: only for candidates an Admin or Recruiter shared with this person, on jobs they are assigned to, and
 *    always masked.
 *  - `assigned`: only when assigned to the interview round.
 *  - `no`: never.
 *
 * Nothing here can loosen a check: a right only says which role may ask; `authorize` still applies every other rule.
 */
export type Right = "yes" | "shared" | "assigned" | "no";

export const RIGHT_NAMES = [
  "readEvidence",
  "reveal",
  "share",
  "comment",
  "interviewFeedback",
  "writeJobRequests",
  "approveJobRequests",
  "manageJobs",
  "seeResults",
  "manageSettings",
] as const;
export type RightName = (typeof RIGHT_NAMES)[number];
export type Rights = Readonly<Record<RightName, Right>>;

const NONE: Rights = Object.freeze({
  readEvidence: "no",
  reveal: "no",
  share: "no",
  comment: "no",
  interviewFeedback: "no",
  writeJobRequests: "no",
  approveJobRequests: "no",
  manageJobs: "no",
  seeResults: "no",
  manageSettings: "no",
});

const MATRIX: Readonly<Record<MembershipRole, Rights>> = Object.freeze({
  admin: Object.freeze({
    readEvidence: "yes",
    reveal: "yes",
    share: "yes",
    comment: "yes",
    interviewFeedback: "assigned",
    writeJobRequests: "no",
    // Any active Admin, or only the named approver while they are an active Admin (spec 6b, 6h).
    approveJobRequests: "yes",
    manageJobs: "yes",
    seeResults: "yes",
    manageSettings: "yes",
  }),
  recruiter: Object.freeze({
    readEvidence: "yes",
    reveal: "yes",
    share: "yes",
    comment: "yes",
    interviewFeedback: "assigned",
    writeJobRequests: "no",
    approveJobRequests: "no",
    manageJobs: "yes",
    seeResults: "yes",
    manageSettings: "no",
  }),
  hiring_manager: Object.freeze({
    readEvidence: "shared",
    reveal: "no",
    share: "no",
    comment: "shared",
    interviewFeedback: "assigned",
    writeJobRequests: "yes",
    approveJobRequests: "no",
    manageJobs: "no",
    seeResults: "no",
    manageSettings: "no",
  }),
  // The dropped Reviewer role (spec 13a): nothing.
  viewer: NONE,
});

/** The rights of a company role. An unknown role gets none. */
export function rightsFor(role: MembershipRole): Rights {
  return Object.prototype.hasOwnProperty.call(MATRIX, role) ? MATRIX[role] : NONE;
}
