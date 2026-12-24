/**
 * THE AUTHORIZATION CONTRACT (S3). Types only: nothing in this file runs.
 *
 * Rules for everyone building against it:
 *  1. Protected data is read only through `convex/authz/data` using a `Capability` that `authorize`
 *     returned. A capability cannot be constructed anywhere else (it carries a unique-symbol brand).
 *  2. `authorize` is deny-by-default and operation-specific. Every employer-side read re-checks
 *     membership, company, job, candidate visibility, blocks and eligibility on each call.
 *  3. The browser never supplies a role, session type, company or approval flag. The actor comes from
 *     the verified token and the database; request fields only name the object being asked about.
 *  4. A denial reaches the client as one opaque `forbidden` error. `DenyReason` is for tests and the
 *     audit log only, so the API is not an oracle for whether a job or candidate exists.
 *  5. Candidate self-access is a separate path (`candidate.self`): it needs only the candidate's own
 *     identity and works while hiring activity is suspended.
 *  6. Operators have no candidate-data operation at all.
 *  7. (Z1, rev 8) Company roles are `admin`, `recruiter` and `hiring_manager`. A hiring manager acts only on jobs they
 *     are assigned to and only ever gets the masked view of candidates an Admin or Recruiter shared with them: no
 *     operation returns identity to a hiring manager, whoever revealed the person. `viewer` (the dropped Reviewer
 *     role) is kept only so existing rows still parse; it is refused by every employer operation.
 *  8. (Z2, rev 9) Operator operations carry no candidate scope: their payloads are status, ages and counts, never
 *     evidence, excerpt text, identity or a candidate's own words (`operatorFields` in `convex/authz/guards.ts`
 *     enforces it). `self.*` operations reach only the caller's own rows (the capability carries the caller's user
 *     id, never one from the request). `public.*` operations are read-only and carry no actor at all.
 */
import {
  AGENT_SWITCH_KEYS,
  ASSISTANT_KEYS,
  ASSISTANT_MODEL_IDS,
  EXAMPLE_ANSWERS,
  GUARD_KEYS,
  JUDGMENT_MODELS,
  JUDGMENT_PROVIDER_IDS,
  LIMIT_KEYS,
  PAUSE_REASONS,
  QUESTION_KEYS,
  RATING_LOCATIONS,
  TEST_QUALITIES,
} from "@truthboard/core";
import type { Id } from "../_generated/dataModel";

declare const capabilityBrand: unique symbol;

/** Who is asking. Derived server-side by `resolveSession`; never from arguments. */
/** Company roles on memberships (spec 6b). `viewer` is legacy and allowed nothing. */
export const COMPANY_ROLES = ["admin", "recruiter", "hiring_manager"] as const;
export type CompanyRole = (typeof COMPANY_ROLES)[number];
export type MembershipRole = CompanyRole | "viewer";

/**
 * Instance company mode (spec 14.1), an explicit state that company approval reads. `multiple`: an operator reviews
 * every company. `single`: no operator review; the one company is approved once its domain is verified (IN1, J1).
 * An instance with no recorded mode is treated as `multiple`, the stricter of the two.
 */
export type InstanceMode = "single" | "multiple";

export type Actor = {
  userId: Id<"users">;
  role: "candidate" | "recruiter" | "operator";
  sessionType: "candidate-web" | "recruiter-web" | "operator-web";
};

/** What the caller wants to do. Operation names are the complete list of what can be authorized. */
export type AuthzRequest =
  /** The candidate's own data (receipts, scores, access log, settings, export, deletion). */
  | { op: "candidate.self" }
  /** Masked candidate list for a job. */
  | { op: "employer.maskedCandidates"; jobId: Id<"jobs"> }
  /** One masked candidate (redacted receipts and evaluations) for a job. */
  | { op: "employer.maskedCandidate"; jobId: Id<"jobs">; candidateId: Id<"users"> }
  /** Identity fields and source URLs. Needs an active grant for this recruiter, company, job and candidate. */
  | { op: "employer.identity"; jobId: Id<"jobs">; candidateId: Id<"users"> }
  /**
   * (Z1) Share one candidate with one hiring manager for one job: the caller may review the candidate (Admin or
   * Recruiter, every masked-read check) and the target is an active hiring manager of the job's company assigned to
   * the job. A share is a pointer to (candidate, job); it never carries identity.
   */
  | { op: "employer.share"; jobId: Id<"jobs">; candidateId: Id<"users">; hiringManagerId: Id<"users"> }
  /**
   * (Z1) The masked view of one candidate for a hiring manager: needs assignment to the job, an active share made to
   * this hiring manager by a still-active Admin or Recruiter, and every masked-read check. Never identity.
   */
  | { op: "employer.sharedCandidate"; jobId: Id<"jobs">; candidateId: Id<"users"> }
  /** (Z1) Read and write comments on one candidate for one job: whoever may see that candidate (review or share). */
  | { op: "employer.comment"; jobId: Id<"jobs">; candidateId: Id<"users"> }
  /**
   * (Z1) Interview feedback on one candidate for one round of a job. Needs whoever may see the candidate, an active
   * reveal grant on the job for the candidate, and the round to belong to the job. `give` needs the caller assigned to
   * the round; a hiring manager also needs that assignment to `read`. Admins and Recruiters on the job may `read`.
   */
  | { op: "employer.interviewFeedback"; jobId: Id<"jobs">; candidateId: Id<"users">; roundId: Id<"interviewRounds">; access: "give" | "read" }
  /**
   * (Z1) Job requests of a company. `write`: hiring managers. `read`: hiring managers (their own; the reader filters)
   * and Admins (all). `decide`: Admins, or only the named approver while they are an active Admin. Employer metadata
   * only: no candidate data.
   */
  | { op: "employer.jobRequest"; companyId: Id<"companies">; access: "write" | "read" | "decide" }
  /** (Z1) Company settings, read and write: Admins only. */
  | { op: "employer.companySettings"; companyId: Id<"companies"> }
  /**
   * (Z1) The company's jobs: Admins and Recruiters. `draft` (create and edit drafts, close) needs only an active
   * membership, so a company can prepare jobs before approval. `publish` also needs an approved, domain-verified
   * company (so never a suspended, rejected or unreviewed one).
   */
  | { op: "employer.jobs"; companyId: Id<"companies">; access: "draft" | "publish" }
  /** (Z1) Results for one published or closed job (Admins and Recruiters): counts and timings only, no candidate rows. */
  | { op: "employer.results"; jobId: Id<"jobs"> }
  /** (Z1) The company's monthly results summary: Admins only. Counts only. */
  | { op: "employer.resultsSummary"; companyId: Id<"companies"> }
  /**
   * (Z1) Invite, source and referral tallies for a published or closed job: counts only, small counts suppressed by
   * the reader. `job`: every tally (Admins and Recruiters). `ownReferral`: only the caller's own referral link (any
   * member on the job, hiring managers only when assigned).
   */
  | { op: "employer.inviteTallies"; jobId: Id<"jobs">; view: "job" | "ownReferral" }
  /** Company, membership and job metadata only. Operator reads are audited, so they are mutations. */
  | { op: "operator.companyMetadata"; companyId: Id<"companies"> }
  /** The company review queue: company metadata only. Audited like every operator read. */
  | { op: "operator.companyQueue" }
  /** Review outcome, quota, suspension and reinstatement of one company. Always audited in the same transaction. */
  | { op: "operator.manageCompany"; companyId: Id<"companies"> }
  // ----- Z2 (rev 9). Every operation below is operator-only, a company's own, the caller's own, or public. -----
  /** (Z2) Instance settings: company mode, instance name, maintenance, incidents, subprocessor notices (IN1, WS1). */
  | { op: "instance.settings" }
  /**
   * (Z2) AI configuration: the judgment model and its question sets (JM1), or (CP1) the AI ratings switch: the states
   * list and the audit pause. (AG1 moved the assistants to their own operation, `operator.agentConfig`.)
   */
  | { op: "operator.aiConfig"; area: "judgment" | "ratings" }
  /**
   * (AG1) The Agent: the three assistants (job description, criteria, evidence gathering), evidence gathering's
   * sources and limits, masking and run history. Operator only; its own text fields (`CONFIG_TEXT_OPERATIONS`).
   */
  | { op: "operator.agentConfig" }
  /** (Z2) The support inbox (SP1). Operator only. */
  | { op: "operator.support" }
  /** (Z2) Reports and takedown actions (RP1). Operator only; no excerpt text (see the README's open question). */
  | { op: "operator.reports" }
  /**
   * (Z2) Data requests (DR1) and oversight of candidate requests routed to employers (RQ1): type, status, age, due
   * date, assignee. Never the evidence or the candidate's words.
   */
  | { op: "operator.dataRequests" }
  /** (Z2) Publishing policy versions (RC1). Operator only. */
  | { op: "operator.policies" }
  /**
   * (WS1) Operator Home: each built queue's open count and the oldest item's age. Counts only, never an item; a queue's
   * slice registers its row (`OPERATOR_ENUMS["operator.home"].queue`). Operators only.
   */
  | { op: "operator.home" }
  /**
   * (Z2) A candidate's request about a job routed to the employer (RQ1): the job's Admins and Recruiters, with every
   * masked-read check, so masked evidence only and never identity.
   */
  | { op: "employer.candidateRequest"; jobId: Id<"jobs">; candidateId: Id<"users"> }
  /**
   * (Z2) Human ratings of one candidate for one job (HR1): whoever may see the candidate (Admins and Recruiters by
   * review, hiring managers by share). `give` adds, edits or removes only the caller's own rating (the writer checks
   * the rater); `read` shows teammates' ratings (the reader hides them until the caller has rated).
   */
  | { op: "employer.humanRating"; jobId: Id<"jobs">; candidateId: Id<"users">; access: "give" | "read" }
  /** (Z2) Questions the operator asked the company about a data request, and the company's answers (DR1): Admins. */
  | { op: "employer.companyDataRequests"; companyId: Id<"companies"> }
  /** (Z2) The company's writing style for the job description assistant (AG1): Admins. */
  | { op: "employer.writingStyle"; companyId: Id<"companies"> }
  /** (Z2) Logo and accent colour for the invite page and emails (NT1): Admins. */
  | { op: "employer.branding"; companyId: Id<"companies"> }
  /** (Z2) Sender name and reply-to (NT1): Admins. */
  | { op: "employer.email"; companyId: Id<"companies"> }
  /** (Z2) The caller's own notifications and notification preferences (NT1). Any signed-in person with a role. */
  | { op: "self.notifications" }
  /** (Z2) The caller's own policy acceptances and re-consent (RC1). Any signed-in person with a role. */
  | { op: "self.policyAcceptance" }
  /** (Z2) The caller's own account page: sessions, security log, preferences (AC1). Any signed-in person with a role. */
  | { op: "self.account" }
  /** (Z2) The public status page: open incidents (IN1). Read-only, anyone, signed in or not. */
  | { op: "public.status" }
  /**
   * (IN1) Who this Truthboard is run for: the instance name and, on a single-company instance, the name and domain of
   * its approved company (shown on sign-in, For employers and the landing page). Read-only, anyone, signed in or not.
   */
  | { op: "public.instance" }
  /** (Z2) Published policy versions (RC1). Read-only, anyone, signed in or not. */
  | { op: "public.policyVersions" }
  /**
   * (CP1) Which states have AI ratings on and whether an audit pause is in force: what every rating surface and the job
   * editor read. Read-only, anyone; never who changed it or their note.
   */
  | { op: "public.ratingStates" }
  /**
   * (I1) An invite page by its link code (spec 6c): the job's title, place, pay and published requirements and the
   * company's name, only while the job is published and the company approved; anything else opens nothing. Also counts
   * a visit ("opened", once per link per browser). Anyone, signed in or not; the reader takes the code.
   */
  | { op: "public.invite" }
  /**
   * (J1) Company setup: a signed-in recruiter who is an active member of no company creates a company or accepts an
   * invitation sent to their verified work email. The capability carries their user id, from the session.
   */
  | { op: "employer.companySetup" };

export type Operation = AuthzRequest["op"];

export const DENY_REASONS = [
  "not_authenticated",
  "needs_role",
  "wrong_role",
  "not_a_member",
  "membership_removed",
  "role_cannot_review",
  "company_not_approved",
  "company_domain_unverified",
  "company_not_found",
  "job_not_found",
  "job_not_open",
  "candidate_not_found",
  "candidate_hidden",
  "candidate_deleted",
  "candidate_blocks_company",
  "eligibility_not_allowed",
  "no_active_grant",
  // Z1
  "not_assigned_to_job",
  "no_active_share",
  "share_target_invalid",
  "round_not_found",
  "not_assigned_to_round",
  "not_named_approver",
  // Z2
  "invalid_request",
  // C4: the candidate's consent is not the current version with every point on, or publication rights are not attested.
  "consent_not_in_force",
  // J1: company setup is only for a recruiter who is not yet an active member of a company.
  "already_member",
  // RC1: the candidate hasn't accepted the current privacy notice and candidate terms (hidden from employers), or the
  // employer user hasn't accepted the current employer terms (their employer operations are refused).
  "policy_not_accepted",
  // AC1: the employer session is older than the company's session length; the member doesn't meet the company's
  // security policy (Your account stays open to fix it); the company is closed.
  "session_expired",
  "policy_not_met",
  "company_closed",
] as const;
export type DenyReason = (typeof DENY_REASONS)[number];

/** (Z2) The rev 9 operator operations. Their payloads go through `operatorFields` (`convex/authz/guards.ts`). */
export type OperatorOperation = "instance.settings" | "operator.aiConfig" | "operator.agentConfig" | "operator.support" | "operator.reports" | "operator.dataRequests" | "operator.policies" | "operator.home";
/** (Z2) Operations on the caller's own rows. */
export type SelfOperation = Extract<Operation, `self.${string}`>;

/**
 * (Z2) What each field an operator payload may carry holds. `id`: a database id shape, 16 to 40 letters and digits.
 * That refuses any text with a space or punctuation, so no sentence fits, but a single name-like token of that length
 * still would: the shape is a backstop, not proof the value is an id. `number`: a date, age or count. `enum`: only a value on its operation's list in
 * `OPERATOR_ENUMS`, never free text. Strings are allowed nowhere else.
 */
export const OPERATOR_FIELD_KINDS = Object.freeze({
  _id: "id",
  _creationTime: "number",
  kind: "enum",
  type: "enum",
  topic: "enum",
  status: "enum",
  outcome: "enum",
  routedTo: "enum",
  createdAt: "number",
  updatedAt: "number",
  receivedAt: "number",
  dueAt: "number",
  extendedDueAt: "number",
  ageDays: "number",
  assigneeId: "id",
  companyId: "id",
  // IN1: the instance company mode, why single mode is unavailable, and how many companies the instance holds.
  mode: "enum",
  blocked: "enum",
  companyCount: "number",
  // WS1: Operator Home's rows: which queue, how many items are open, whether that count stopped at the read cap, and
  // the oldest one's age (`ageDays`).
  queue: "enum",
  openCount: "number",
  capped: "boolean",
  // WS1: whether the operator turned maintenance on (instance settings).
  maintenance: "enum",
  // CP1: a state on the AI ratings list and whether ratings are on there; the audit pause, why and since when, and the
  // last bias audit's date and when it was recorded. Never the note or the auditor's name (free text), and not who
  // made a change (the page doesn't show it; it stays in the rows and the audit log).
  state: "enum",
  ratingsOn: "boolean",
  paused: "boolean",
  pauseReason: "enum",
  pausedSince: "number",
  auditedOn: "number",
  auditRecordedAt: "number",
  // JM1: the Judgment model settings (provider, model, thresholds, usage limits, the live question-set version and
  // whether a draft exists), the question set's questions and anchors by version, the versions list, the synthetic
  // evaluation examples with their simulated results, and the run's summary.
  provider: "enum",
  model: "enum",
  yesThreshold: "number",
  noThreshold: "number",
  dailyCap: "number",
  monthlyBudget: "number",
  version: "number",
  hasDraft: "boolean",
  questionKey: "enum",
  level: "number",
  publishedAt: "number",
  expected: "enum",
  result: "enum",
  pass: "boolean",
  starter: "boolean",
  passed: "number",
  total: "number",
  meetsTarget: "boolean",
  startersPassed: "number",
  startersTotal: "number",
  // JM1: operator-written settings text, allowed only for the operations in `CONFIG_TEXT_OPERATIONS`: question
  // wording, a generic rubric anchor, a synthetic example's input and a version's change note. Never candidate data:
  // only the questionSets and evaluationCases rows hold it, and every value is checked (a string of at most
  // `CONFIG_TEXT_MAX` UTF-16 units with no control character).
  questionText: "text",
  anchorText: "text",
  exampleInput: "text",
  changeNote: "text",
  // AG1: the Agent page. Which assistant, a switch (its group, key and whether it's on), a model and its parameters, a
  // limit and its value, a test (its position, a quality and pass or fail), the test run, and a run of the agent
  // (counts only). Its text: the operator's instructions, a test's name and input, a blocked output masked, and the
  // masked state built from a synthetic example. Never candidate data: only the assistant tables and code hold it.
  assistant: "enum",
  group: "enum",
  switchKey: "enum",
  on: "boolean",
  reviewMonths: "number",
  modelId: "enum",
  temperature: "number",
  maxLen: "number",
  limitKey: "enum",
  limitValue: "number",
  testIndex: "number",
  quality: "enum",
  guard: "enum",
  outputBlocked: "boolean",
  rolledBackFrom: "number",
  sourcesRead: "number",
  excerptsSuggested: "number",
  heldCount: "number",
  instructionsText: "text",
  testName: "text",
  testInput: "text",
  testOutput: "text",
  maskedOutput: "text",
  maskedState: "text",
} as const);
export type OperatorField = keyof typeof OPERATOR_FIELD_KINDS;
/**
 * (JM1) The only operations whose payloads may carry `text` fields: operator-written settings shown back to the
 * operator who wrote them. Every other operation stays free of text. Security-owned; a test pins this list.
 */
export const CONFIG_TEXT_OPERATIONS: readonly OperatorOperation[] = Object.freeze(["operator.aiConfig", "operator.agentConfig"] as OperatorOperation[]);
/**
 * (AG1) The longest value each text field may hold, in UTF-16 units; any text field not named here holds at most
 * `CONFIG_TEXT_MAX` (300). Security-owned; a test pins it.
 */
export const TEXT_FIELD_MAX: Readonly<Partial<Record<OperatorField, number>>> = Object.freeze({
  instructionsText: 1500,
  testName: 80,
  testInput: 400,
  testOutput: 400,
  maskedOutput: 200,
  maskedState: 2000,
});
export type OperatorEnumField = { [F in OperatorField]: (typeof OPERATOR_FIELD_KINDS)[F] extends "enum" ? F : never }[OperatorField];

/**
 * (Z2) The only row fields an operator payload may carry, per operation: kind, status, dates, age, assignee and
 * company. A slice that needs another field adds it to its own operation's list only (and to `OPERATOR_FIELD_KINDS`),
 * never to the base list; both are security-owned and reviewed. A name in `OPERATOR_NEVER` can never be added (a test enforces it).
 */
export const OPERATOR_BASE_FIELDS: readonly OperatorField[] = Object.freeze([
  "_id", "_creationTime", "kind", "type", "topic", "status", "outcome", "routedTo", "createdAt", "updatedAt", "receivedAt",
  "dueAt", "extendedDueAt", "ageDays", "assigneeId", "companyId",
] as OperatorField[]);
export const OPERATOR_FIELDS: Readonly<Record<OperatorOperation, readonly OperatorField[]>> = Object.freeze({
  // IN1 and WS1 fields are this operation's own: the mode, why single is unavailable, the company count, maintenance.
  "instance.settings": Object.freeze([...OPERATOR_BASE_FIELDS, "mode", "blocked", "companyCount", "maintenance"] as OperatorField[]),
  // CP1 fields are this operation's own: the states list and the audit pause.
  "operator.aiConfig": Object.freeze([
    ...OPERATOR_BASE_FIELDS, "state", "ratingsOn", "paused", "pauseReason", "pausedSince", "auditedOn", "auditRecordedAt",
    // JM1: the Judgment model page.
    "provider", "model", "yesThreshold", "noThreshold", "dailyCap", "monthlyBudget", "version", "hasDraft", "questionKey",
    "level", "publishedAt", "expected", "result", "pass", "starter", "passed", "total", "startersPassed", "startersTotal", "meetsTarget",
    "questionText", "anchorText", "exampleInput", "changeNote",
  ] as OperatorField[]),
  // AG1 fields are this operation's own: the Agent page.
  "operator.agentConfig": Object.freeze([
    ...OPERATOR_BASE_FIELDS, "assistant", "group", "switchKey", "on", "reviewMonths", "modelId", "temperature", "maxLen",
    "limitKey", "limitValue", "testIndex", "quality", "guard", "outputBlocked", "rolledBackFrom", "sourcesRead", "excerptsSuggested",
    "heldCount", "version", "hasDraft", "publishedAt", "pass", "starter", "passed", "total", "startersPassed", "startersTotal",
    "instructionsText", "testName", "testInput", "testOutput", "maskedOutput", "maskedState", "changeNote",
  ] as OperatorField[]),
  "operator.support": OPERATOR_BASE_FIELDS,
  "operator.reports": OPERATOR_BASE_FIELDS,
  "operator.dataRequests": OPERATOR_BASE_FIELDS,
  "operator.policies": OPERATOR_BASE_FIELDS,
  // WS1: counts only.
  "operator.home": Object.freeze(["queue", "openCount", "capped", "ageDays"] as OperatorField[]),
});

const values = (...list: string[]) => Object.freeze(list);
/**
 * (Z2) The values each enum field may hold, per operation. A field with no list here holds no string at all for that
 * operation. The slices that add these tables refine the lists through review (values from the rev 9 plan rows).
 */
export const OPERATOR_ENUMS: Readonly<Record<OperatorOperation, Readonly<Partial<Record<OperatorEnumField, readonly string[]>>>>> = Object.freeze({
  // IN1, WS1
  "instance.settings": Object.freeze({
    kind: values("incident", "subprocessor_notice", "maintenance"),
    status: values("open", "monitoring", "resolved", "scheduled", "sent"),
    mode: values("single", "multiple"),
    // IN1: why the instance can't be switched to single company now (`null` when it can).
    blocked: values("too_many_companies", "company_suspended"),
    // WS1: maintenance, as the operator set it.
    maintenance: values("on", "off"),
  }),
  // JM1, CP1
  "operator.aiConfig": Object.freeze({
    // JM1 adds the kinds of the Judgment model page's items: the settings, a question, an anchor, a version, an
    // evaluation example and the evaluation run.
    kind: values("judgment", "config", "question", "anchor", "version", "example", "evaluation"),
    status: values("draft", "live", "archived"),
    // JM1: the providers, the models they run, the question keys and the answers an example can expect or get.
    provider: values(...JUDGMENT_PROVIDER_IDS),
    model: values(...JUDGMENT_MODELS),
    questionKey: values(...QUESTION_KEYS),
    expected: values(...EXAMPLE_ANSWERS),
    result: values(...EXAMPLE_ANSWERS),
    // CP1: the job locations (states, D.C., territories and New York City) and why ratings are paused.
    state: values(...RATING_LOCATIONS.map(([code]) => code)),
    pauseReason: values(...PAUSE_REASONS),
  }),
  // AG1: the Agent page's items, and the values each of its enum fields may hold (all from code).
  "operator.agentConfig": Object.freeze({
    kind: values("assistant", "general", "switch", "model", "instructions", "version", "test", "test_check", "test_run", "limit", "masked_state", "try_output", "run"),
    status: values("live", "draft", "archived", "done", "held", "queued", "blocked"),
    assistant: values(...ASSISTANT_KEYS),
    group: values("tool", "knowledge", "guard", "check", "source"),
    switchKey: values(...AGENT_SWITCH_KEYS),
    modelId: values(...ASSISTANT_MODEL_IDS),
    limitKey: values(...LIMIT_KEYS),
    quality: values(...TEST_QUALITIES),
    guard: values(...GUARD_KEYS),
  }),
  // SP1 (the private-information topic goes to Reports instead)
  "operator.support": Object.freeze({ topic: values("account", "company", "candidate", "employer", "accessibility", "other"), status: values("open", "assigned", "resolved") }),
  // RP1
  "operator.reports": Object.freeze({
    kind: values("takedown", "accessibility", "private_information"),
    status: values("open", "in_review", "actioned", "closed"),
    outcome: values("excerpt_hidden", "excerpt_restored", "candidate_notified", "account_suspended", "suspension_lifted", "forwarded_to_company", "no_action"),
  }),
  // DR1, and RQ1's employer-routed requests
  "operator.dataRequests": Object.freeze({
    type: values("access", "delete", "correct", "human_review", "accommodation", "without_ai_ratings"),
    status: values("received", "verifying", "in_progress", "with_employer", "done", "refused"),
    outcome: values("reviewed_no_change", "corrected"),
    routedTo: values("employer", "operator"),
  }),
  // RC1
  "operator.policies": Object.freeze({ kind: values("privacy_notice", "candidate_terms", "employer_terms"), status: values("draft", "published") }),
  // WS1: the queues Operator Home counts. Registration point: each queue's slice adds its value here and its count in
  // `convex/authz/workspace.ts` (`OPERATOR_QUEUES`): requirements (Q1), data requests (DR1), reports (RP1),
  // fairness flags (B1), candidate requests (RQ1), support (SP1). TODO(Q1, DR1, RP1, B1, RQ1, SP1).
  "operator.home": Object.freeze({ queue: values("companies") }),
});

declare const operatorPayloadBrand: unique symbol;
/**
 * (Z2) An operator payload: made only by `operatorFields`, so a row read from a table never type-checks as one.
 * `operatorRead` (`convex/authz/guards.ts`) takes a reader that must return these. The brand is a type only, so a cast
 * or a spread could fake it: `operatorRead` therefore also checks at runtime that every payload it returns is one
 * `operatorFields` made (and froze), and the import boundary refuses this name outside the contract and the guards.
 */
export type OperatorPayload<T> = Readonly<T> & { readonly [operatorPayloadBrand]: true };
/** What an operator reader returns: one payload, a list of them, or nothing (a writer). */
export type OperatorResult<T> = OperatorPayload<T> | readonly OperatorPayload<T>[] | null;

/** (Z2) Candidate evidence, excerpt text, identity and a candidate's own words: never in an operator payload. */
export const OPERATOR_NEVER = Object.freeze([
  "evidence", "excerpt", "excerpts", "excerptText", "quote", "receipt", "receipts",
  "identity", "candidateId", "candidateName", "candidateEmail", "candidatePhone", "linkedinUrl", "sourceUrl", "sourceUrls",
  "requestText", "requestWording", "wording", "words",
] as const);

/**
 * (Z2) Every request field with a fixed set of values, and those values. `authorize` refuses any other value with
 * `invalid_request` before anything else, so an unknown `access` or `area` never reaches a capability.
 */
export const REQUEST_ENUMS = Object.freeze({
  "employer.interviewFeedback": Object.freeze({ access: Object.freeze(["give", "read"] as const) }),
  "employer.jobRequest": Object.freeze({ access: Object.freeze(["write", "read", "decide"] as const) }),
  "employer.jobs": Object.freeze({ access: Object.freeze(["draft", "publish"] as const) }),
  "employer.inviteTallies": Object.freeze({ view: Object.freeze(["job", "ownReferral"] as const) }),
  "employer.humanRating": Object.freeze({ access: Object.freeze(["give", "read"] as const) }),
  "operator.aiConfig": Object.freeze({ area: Object.freeze(["judgment", "ratings"] as const) }),
}) satisfies { readonly [Op in Operation]?: { readonly [F in Exclude<keyof RequestFor<Op>, "op">]?: readonly RequestFor<Op>[F][] } };

/** (Z2) Operations anyone may ask, signed in or not. Read-only; their capability carries no actor. */
export type PublicOperation = Extract<Operation, `public.${string}`>;

/** The fields of a request other than `op`. A capability echoes them all (see `Capability`). */
type AskedOf<R extends AuthzRequest> = R extends AuthzRequest ? Readonly<Omit<R, "op">> : never;

/**
 * Proof that `authorize` allowed exactly this operation for exactly this scope. Unforgeable by type. It echoes every
 * field of the request that was authorized (access, view, round, share target, ...), so a reader can tell, for
 * example, a hiring manager's `read` of job requests from an Admin's `decide`, and must act only within it. Fields
 * derived on the server (`companyId` from the job, `companyRole`, `via`) are set by `authorize`, never by the request.
 */
/**
 * (Z2) The capability is typed by the request that was authorized: asking with `access: "publish"` returns a
 * capability whose `access` is `"publish"`, so a writer that takes a `JobPublishCapability` does not type-check with a
 * draft capability. `R` defaults to every request of the operation (any access).
 */
export type Capability<Op extends Operation = Operation, R extends AuthzRequest = RequestFor<Op>> = AskedOf<R> & {
  readonly [capabilityBrand]: true;
  readonly op: Op;
  /**
   * The verified caller. `null` only for `public.*` operations, which never depend on who asks; a capability that may
   * be for a public operation says so in its type.
   */
  readonly actor: [Op] extends [PublicOperation] ? null : [Op] extends [Exclude<Operation, PublicOperation>] ? Actor : Actor | null;
  /** Present for employer operations: the actor's active membership's company. */
  readonly companyId?: Id<"companies">;
  readonly jobId?: Id<"jobs">;
  readonly candidateId?: Id<"users">;
  /** (Z1) The caller's company role, for operations whose reader narrows by it (job requests: own or all). */
  readonly companyRole?: CompanyRole;
  /** (Z1) How the caller may see the candidate: `review` (Admin or Recruiter) or `share` (hiring manager, masked). */
  readonly via?: "review" | "share";
  readonly roundId?: Id<"interviewRounds">;
  /** (Z2) For `self.*` operations, and (J1) `employer.companySetup`: the caller's own user id, the only rows the capability reaches. */
  readonly userId?: Id<"users">;
};

/** (Z2) A capability narrowed to one value of its request fields, e.g. `{ access: "publish" }`. */
export type CapabilityWith<Op extends Operation, Fields extends Partial<Omit<RequestFor<Op>, "op">>> = Capability<Op, RequestFor<Op> & Fields>;

/** (Z2) What writers take, so a capability for a weaker access does not type-check where a stronger one is needed. */
export type JobDraftCapability = CapabilityWith<"employer.jobs", { access: "draft" }>;
export type JobPublishCapability = CapabilityWith<"employer.jobs", { access: "publish" }>;
export type JobRequestWriteCapability = CapabilityWith<"employer.jobRequest", { access: "write" }>;
export type JobRequestReadCapability = CapabilityWith<"employer.jobRequest", { access: "read" }>;
export type JobRequestDecideCapability = CapabilityWith<"employer.jobRequest", { access: "decide" }>;
export type FeedbackGiveCapability = CapabilityWith<"employer.interviewFeedback", { access: "give" }>;
export type HumanRatingGiveCapability = CapabilityWith<"employer.humanRating", { access: "give" }>;

export type Decision<Op extends Operation = Operation, R extends AuthzRequest = RequestFor<Op>> =
  | { allowed: true; capability: Capability<Op, R> }
  | { allowed: false; reason: DenyReason };

/** Narrow a request type by its operation name. */
export type RequestFor<Op extends Operation> = Extract<AuthzRequest, { op: Op }>;

/** The function S3 implements in `convex/authz/index.ts`. */
export type Authorize = <R extends AuthzRequest>(ctx: import("../_generated/server").QueryCtx, request: R) => Promise<Decision<R["op"], R>>;

/** The only error a client ever sees for a denial. */
export const FORBIDDEN = "forbidden" as const;
