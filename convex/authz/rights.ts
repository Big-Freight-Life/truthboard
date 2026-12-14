import type { MembershipRole } from "./contract";

/**
 * (Z1, spec 6b) What each company role may do: the single source the read-only roles matrix in company settings (E1)
 * displays. `authorize` enforces these rights; `rights.test.ts` probes every operation behind each right for every
 * role and fails if this table and the enforced rules ever disagree.
 *
 *  - `yes`: allowed on any of the company's jobs (subject to every company, job and candidate check).
 *  - `shared`: only for candidates an Admin or Recruiter shared with this person, on jobs they are assigned to, and
 *    always masked.
 *  - `own`: only their own records (job requests they wrote).
 *  - `assignedRound`: only when assigned to the interview round (a hiring manager also needs the share).
 *  - `assignedJob`: only on jobs they are assigned to.
 *  - `no`: never.
 *
 * Nothing here can loosen a check: a right only says which role may ask; `authorize` still applies every other rule
 * (publishing a job, for one, also needs an approved, verified company).
 */
export type Right = "yes" | "shared" | "own" | "assignedRound" | "assignedJob" | "no";

export const RIGHT_NAMES = [
  "readEvidence",
  "reveal",
  "share",
  "comment",
  "giveInterviewFeedback",
  "readInterviewFeedback",
  "writeJobRequests",
  "readJobRequests",
  "approveJobRequests",
  "manageJobs",
  "seeJobResults",
  "seeResultsSummary",
  "seeInviteTallies",
  "seeOwnReferralCounts",
  "manageSettings",
  // Z2 (rev 9): the new settings tabs and the candidate-facing work they open.
  "handleCandidateRequests",
  "rateCandidates",
  "answerDataRequests",
  "manageWritingStyle",
  "manageBranding",
  "manageEmail",
] as const;
export type RightName = (typeof RIGHT_NAMES)[number];
export type Rights = Readonly<Record<RightName, Right>>;

const NONE: Rights = Object.freeze({
  readEvidence: "no",
  reveal: "no",
  share: "no",
  comment: "no",
  giveInterviewFeedback: "no",
  readInterviewFeedback: "no",
  writeJobRequests: "no",
  readJobRequests: "no",
  approveJobRequests: "no",
  manageJobs: "no",
  seeJobResults: "no",
  seeResultsSummary: "no",
  seeInviteTallies: "no",
  seeOwnReferralCounts: "no",
  manageSettings: "no",
  handleCandidateRequests: "no",
  rateCandidates: "no",
  answerDataRequests: "no",
  manageWritingStyle: "no",
  manageBranding: "no",
  manageEmail: "no",
});

const MATRIX: Readonly<Record<MembershipRole, Rights>> = Object.freeze({
  admin: Object.freeze({
    readEvidence: "yes",
    reveal: "yes",
    share: "yes",
    comment: "yes",
    giveInterviewFeedback: "assignedRound",
    readInterviewFeedback: "yes",
    writeJobRequests: "no",
    readJobRequests: "yes",
    // Any active Admin, or only the named approver while they are an active Admin (spec 6b, 6h).
    approveJobRequests: "yes",
    manageJobs: "yes",
    seeJobResults: "yes",
    seeResultsSummary: "yes",
    seeInviteTallies: "yes",
    seeOwnReferralCounts: "yes",
    manageSettings: "yes",
    // Z2: candidate requests routed to the employer (RQ1), human ratings (HR1), the company's data-request questions
    // (DR1), writing style (AG2), branding and email (NT1).
    handleCandidateRequests: "yes",
    rateCandidates: "yes",
    answerDataRequests: "yes",
    manageWritingStyle: "yes",
    manageBranding: "yes",
    manageEmail: "yes",
  }),
  recruiter: Object.freeze({
    readEvidence: "yes",
    reveal: "yes",
    share: "yes",
    comment: "yes",
    giveInterviewFeedback: "assignedRound",
    readInterviewFeedback: "yes",
    writeJobRequests: "no",
    readJobRequests: "no",
    approveJobRequests: "no",
    manageJobs: "yes",
    seeJobResults: "yes",
    seeResultsSummary: "no",
    seeInviteTallies: "yes",
    seeOwnReferralCounts: "yes",
    manageSettings: "no",
    handleCandidateRequests: "yes",
    rateCandidates: "yes",
    answerDataRequests: "no",
    manageWritingStyle: "no",
    manageBranding: "no",
    manageEmail: "no",
  }),
  hiring_manager: Object.freeze({
    readEvidence: "shared",
    reveal: "no",
    share: "no",
    comment: "shared",
    giveInterviewFeedback: "assignedRound",
    readInterviewFeedback: "assignedRound",
    writeJobRequests: "yes",
    readJobRequests: "own",
    approveJobRequests: "no",
    manageJobs: "no",
    seeJobResults: "no",
    seeResultsSummary: "no",
    seeInviteTallies: "no",
    seeOwnReferralCounts: "assignedJob",
    manageSettings: "no",
    handleCandidateRequests: "no",
    rateCandidates: "shared",
    answerDataRequests: "no",
    manageWritingStyle: "no",
    manageBranding: "no",
    manageEmail: "no",
  }),
  // The dropped Reviewer role (spec 13a): nothing.
  viewer: NONE,
});

/** The rights of a company role. An unknown role gets none. */
export function rightsFor(role: MembershipRole): Rights {
  return Object.prototype.hasOwnProperty.call(MATRIX, role) ? MATRIX[role] : NONE;
}
