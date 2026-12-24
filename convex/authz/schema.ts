import { defineTable } from "convex/server";
import { v } from "convex/values";

// JM1: one wording per typed question of the question set (core QUESTION_KEYS; judgment.test.ts keeps them equal).
const questionWordingValidator = v.object({
  excerptSupportsClaim: v.string(),
  ageWording: v.string(),
  contradiction: v.string(),
  vagueRequirement: v.string(),
  missingPayRange: v.string(),
  evidencePresent: v.string(),
  rubricRating: v.string(),
  recommendsAction: v.string(),
  judgesPerson: v.string(),
  ranksPerson: v.string(),
  namesProtectedCharacteristic: v.string(),
});

/** E1: a saved template text (subject up to 120 code points, intro up to 600), checked by core `templateProblem`. */
const savedTemplate = v.object({ subject: v.string(), intro: v.string() });
// AG1: an assistant's configuration as stored (core `AssistantConfig`): unlocked switches only; every value re-checked
// by core `checkAssistantConfig` when it's read.
const assistantConfigValidator = v.object({
  instructions: v.string(),
  knowledge: v.record(v.string(), v.boolean()),
  tools: v.record(v.string(), v.boolean()),
  guards: v.record(v.string(), v.boolean()),
  model: v.object({ id: v.string(), temperature: v.number(), maxLen: v.number() }),
});
const assistantTestFields = { name: v.string(), input: v.string(), expect: v.array(v.string()) };
const assistantTestValidator = v.object(assistantTestFields);

const consentPointsValidator = v.object({ age: v.boolean(), score: v.boolean(), reveal: v.boolean(), human: v.boolean() });
const consentRecordValidator = v.object({ version: v.string(), acceptedAt: v.number(), points: consentPointsValidator });
const notificationChannels = v.object({ app: v.boolean(), email: v.boolean() });
const policyKindValidator = v.union(v.literal("candidate"), v.literal("employer"));
// J2: a job's content (core `JobContent`), as the draft and as each published version. Checked by core
// `checkJobContent` on every write: the core four come first with their library wording, own requirements carry the
// key computed from their wording, weights are whole percents.
const jobRequirementValidator = v.object({
  key: v.string(),
  kind: v.union(v.literal("core"), v.literal("own")),
  name: v.string(),
  evidence: v.string(),
  weight: v.number(),
  justification: v.union(v.string(), v.null()),
});
export const jobContentValidator = v.object({
  title: v.string(),
  description: v.string(),
  location: v.string(),
  city: v.string(),
  employmentType: v.string(),
  workMode: v.string(),
  payMin: v.union(v.number(), v.null()),
  payMax: v.union(v.number(), v.null()),
  payPeriod: v.union(v.literal("year"), v.literal("hour")),
  openings: v.number(),
  minSamples: v.number(),
  requirements: v.array(jobRequirementValidator),
});

/**
 * (SC1) The protected tables: reachable only from convex/authz (the import boundary's protected set). Composed into
 * `convex/schema.ts`. Security-owned: a test checks that every table defined here is protected and that no protected
 * table is defined anywhere else. PROVISIONAL (Plan 2 section 5): counsel answers in 2B may change them; tables marked
 * "stub" exist so authorization denials are testable now, and their owning plans extend them.
 */
export const authzTables = {
  companies: defineTable({
    name: v.string(),
    // C4, required since J1: core `companyNameKey(name)`, so a candidate's block by typed name finds the company's
    // grants through `by_name_key`. Set on every create and rename (authz/companies.ts). The candidate gate does not
    // rely on it: it matches the live `name` on every read.
    nameKey: v.string(),
    // J1: the profile (company.js). Optional only so rows made before J1 (operator tests, seeds) still parse; every
    // company created through J1 has them.
    domain: v.optional(v.string()),
    industry: v.optional(v.string()),
    size: v.optional(v.string()),
    city: v.optional(v.string()),
    state: v.optional(v.string()),
    createdAt: v.optional(v.number()),
    // J1 domain verification: the token to publish (TXT at `_truthboard.<domain>` or the well-known file), and how and
    // when it was confirmed. Only the internal step after a successful egress check sets `domainVerified`.
    verifyToken: v.optional(v.string()),
    verifiedAt: v.optional(v.number()),
    verifiedMethod: v.optional(v.union(v.literal("dns_txt"), v.literal("well_known"))),
    lastCheckAt: v.optional(v.number()),
    // J1: when the company asked for operator review (needs a verified domain and a published job).
    submittedAt: v.optional(v.number()),
    website: v.string(),
    domainVerified: v.boolean(),
    // `needs-info` behaves like `unreviewed`: no candidate data, no reveals. Only `approved` unlocks anything.
    status: v.union(
      v.literal("unreviewed"),
      v.literal("approved"),
      v.literal("rejected"),
      v.literal("needs-info"),
      v.literal("suspended"),
      // AC1: closed by its Admin (Settings → Data). Final: every company operation is refused to its members.
      v.literal("closed"),
    ),
    // Daily reveal quota; ramps with good standing.
    revealQuota: v.number(),
    // Set on suspension so reinstatement returns to the same status (never straight to approved).
    statusBeforeSuspension: v.optional(
      v.union(v.literal("unreviewed"), v.literal("approved"), v.literal("rejected"), v.literal("needs-info")),
    ),
  })
    .index("by_name_key", ["nameKey"])
    .index("by_status", ["status"]) // (SC1) the operator review queue for one status
    .index("by_domain", ["domain"]), // J1: one VERIFIED company per domain; unverified claims are released when one verifies

  memberships: defineTable({
    companyId: v.id("companies"),
    userId: v.id("users"),
    // Z1 (spec 6b): `admin`, `recruiter`, `hiring_manager`. `viewer` (the dropped Reviewer role) stays only so existing
    // rows parse; every employer operation refuses it.
    role: v.union(v.literal("admin"), v.literal("recruiter"), v.literal("hiring_manager"), v.literal("viewer")),
    status: v.union(v.literal("active"), v.literal("removed")),
    // J1: the member's provider-verified work email when they created the company or accepted the invitation, shown on
    // the team list. A record, never an authority.
    email: v.optional(v.string()),
    joinedAt: v.optional(v.number()),
  })
    .index("by_user", ["userId"])
    .index("by_company_user", ["companyId", "userId"]),

  // J1: team invitations (spec 6b): domain-bound to the company's verified domain, with a company role and, for a hiring
  // manager, the jobs they may act on. Accepted by the invited person (their verified email must match) or cancelled by
  // an Admin. The identity provider's invitation email arrives in F1; this table is the source of truth.
  invitations: defineTable({
    companyId: v.id("companies"),
    email: v.string(),
    role: v.union(v.literal("admin"), v.literal("recruiter"), v.literal("hiring_manager")),
    jobIds: v.array(v.id("jobs")),
    // `expired`: a lapsed pending invitation, marked when the same email is invited again. A pending row past
    // `expiresAt` already counts as expired everywhere (invitationLive).
    status: v.union(v.literal("pending"), v.literal("accepted"), v.literal("cancelled"), v.literal("expired")),
    invitedBy: v.id("users"),
    createdAt: v.number(),
    expiresAt: v.number(),
    decidedAt: v.optional(v.number()),
  })
    .index("by_company_status", ["companyId", "status"])
    .index("by_email_status", ["email", "status"]),

  // J1: the company's review history as the company sees it: the operator's optional message on each decision, the
  // company's replies and Truthboard's own notices (`system`, e.g. a released domain claim). The operator's internal
  // reason never lands here: it stays in the audit log.
  companyReviewNotes: defineTable({
    companyId: v.id("companies"),
    from: v.union(v.literal("operator"), v.literal("company"), v.literal("system")),
    action: v.string(),
    text: v.optional(v.string()),
    at: v.number(),
  }).index("by_company", ["companyId"]),

  // J2 (was the Plan 4 stub): a company's job. `draft` is what the editor works on. While published, review, the invite
  // page and every candidate view read `publishedVersion` (a `jobVersions` row) and edits change only the draft
  // (`dirty`) until the recruiter updates the job. Closing ends every reveal and share made for the job; reopening
  // makes a draft, and earlier reveals do not come back. Written only by convex/authz/employerJobs.ts.
  jobs: defineTable({
    companyId: v.id("companies"),
    status: v.union(v.literal("draft"), v.literal("published"), v.literal("closed")),
    draft: jobContentValidator,
    dirty: v.boolean(),
    publishedVersion: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
    closedAt: v.optional(v.number()),
    closeReason: v.optional(v.union(v.literal("filled"), v.literal("other"))),
  })
    .index("by_company", ["companyId"])
    // J2 review: the Jobs list reads a bounded page, most recently updated first.
    .index("by_company_updated", ["companyId", "updatedAt"])
    // AC1: a company's closure closes its published jobs a page at a time.
    .index("by_company_status", ["companyId", "status"]),

  // J2: one row per publish or update of a job, insert-only. `findings` are the suggestion ids the recruiter left open
  // when publishing (spec 6a stores findings and resolutions with the job version; must-fix findings never publish).
  // Evaluations key on (job, version) (spec 7.2).
  jobVersions: defineTable({
    jobId: v.id("jobs"),
    companyId: v.id("companies"),
    version: v.number(),
    content: jobContentValidator,
    findings: v.array(v.string()),
    publishedAt: v.number(),
    publishedBy: v.id("users"),
  }).index("by_job", ["jobId", "version"]),

  // Candidate settings (C4 extends the Plan 3 stub). `consent` is the accepted consent text (spec 5 step 2) and
  // `rightsAttestedAt` the publication-rights attestation (step 3): employers see the candidate only while the consent
  // is the current version with every point on and rights are attested (core `readyForEmployers`, read by authz's
  // candidate gate). Self-access never depends on them.
  candidateSettings: defineTable({
    userId: v.id("users"),
    visible: v.boolean(),
    deleted: v.boolean(),
    consent: v.optional(consentRecordValidator),
    rightsAttestedAt: v.optional(v.number()),
  }).index("by_user", ["userId"]),

  // C4: every consent and rights change, for the candidate's history and export. Insert-only.
  consentHistory: defineTable({
    candidateId: v.id("users"),
    kind: v.union(v.literal("consent"), v.literal("rights")),
    version: v.string(),
    points: v.optional(consentPointsValidator),
    at: v.number(),
  }).index("by_candidate", ["candidateId"]),

  // C4: identity fields (spec 4, 7.5). Read only by the candidate until the reveal slice adds the employer identity
  // reader behind `employer.identity`.
  candidateProfiles: defineTable({
    userId: v.id("users"),
    name: v.string(),
    linkedinUrl: v.string(),
    bio: v.string(),
    updatedAt: v.number(),
  }).index("by_user", ["userId"]),

  // Candidate blocks a company. Never restored automatically on unblock.
  blocks: defineTable({
    candidateId: v.id("users"),
    companyId: v.id("companies"),
    createdAt: v.optional(v.number()),
  }).index("by_candidate_company", ["candidateId", "companyId"]).index("by_candidate", ["candidateId"]),

  // C4: a block by typed company name, matched on core `companyNameKey` (NFKC, trimmed, case-insensitive) when an
  // employer reads, so it also covers a company created later. Stored without looking companies up, so blocking can't
  // tell the candidate which companies exist.
  nameBlocks: defineTable({
    candidateId: v.id("users"),
    name: v.string(),
    nameKey: v.string(),
    createdAt: v.number(),
  })
    .index("by_candidate_key", ["candidateId", "nameKey"])
    // J1: the candidates who blocked a name, when a company is created or renamed to it.
    .index("by_name_key", ["nameKey"]),

  // Stub: Plan 6 owns reveal. Scope is exactly one recruiter, company, job and candidate.
  revealGrants: defineTable({
    recruiterId: v.id("users"),
    companyId: v.id("companies"),
    jobId: v.id("jobs"),
    candidateId: v.id("users"),
    status: v.union(v.literal("active"), v.literal("revoked")),
    createdAt: v.number(),
  })
    .index("by_scope", ["recruiterId", "companyId", "jobId", "candidateId"])
    .index("by_company", ["companyId", "status"])
    // Z1: interview feedback needs an active grant on the job for the candidate, whoever revealed.
    .index("by_job_candidate", ["jobId", "candidateId", "status"])
    // J2: closing a job ends every reveal made for it.
    .index("by_job", ["jobId", "status"]),

  // Z1 stub (J1 extends): which jobs a member is assigned to. Only hiring managers are job-scoped today (spec 6b);
  // whether Admins and Recruiters get per-job access is open (spec 13a item 5), so authz ignores their rows.
  jobAccess: defineTable({
    companyId: v.id("companies"),
    jobId: v.id("jobs"),
    userId: v.id("users"),
    status: v.union(v.literal("active"), v.literal("removed")),
  }).index("by_job_user", ["jobId", "userId"]),

  // Z1 stub (HM1 extends): a candidate shared with one hiring manager for one job. A pointer only: no name, profile,
  // source or link field, ever.
  shares: defineTable({
    companyId: v.id("companies"),
    jobId: v.id("jobs"),
    candidateId: v.id("users"),
    hiringManagerId: v.id("users"),
    sharedById: v.id("users"),
    status: v.union(v.literal("active"), v.literal("ended")),
    createdAt: v.number(),
  })
    .index("by_manager_job_candidate", ["hiringManagerId", "jobId", "candidateId"])
    // J2: closing a job ends every share made for it.
    .index("by_job", ["jobId", "status"]),

  // I1 (spec 6c): the links that open a job's invite. One `ats` row per job (the plain link for the ATS auto-reply),
  // tagged source rows (`board`, `careers`, `event`) and one `referral` row per member per job. `code` is the random,
  // unguessable part of the invite URL; every code of a job opens the same invite. Counts only: `opened` and `started`
  // are tallies (the employer's own preview never counts) and `shared` is worked out from `candidateInvites` on each
  // read, so a candidate who stops sharing or is hidden drops out. No row ever lists who used the link. A used link
  // (opened above zero) is never removed. `referrerName` is set only while the referrer has opted in to being named.
  // `emailed` (the `ats` row only) counts invites the team asked Truthboard to email; the addresses are never stored.
  inviteLinks: defineTable({
    companyId: v.id("companies"),
    jobId: v.id("jobs"),
    code: v.string(),
    kind: v.union(v.literal("ats"), v.literal("board"), v.literal("careers"), v.literal("event"), v.literal("referral")),
    label: v.string(),
    memberId: v.optional(v.id("users")),
    referrerName: v.optional(v.string()),
    opened: v.number(),
    started: v.number(),
    emailed: v.optional(v.number()),
    createdAt: v.number(),
  })
    .index("by_code", ["code"])
    .index("by_job", ["jobId"])
    .index("by_job_member", ["jobId", "memberId"]),

  // I1: "opened" counts once per link per browser. `key` is a SHA-256 of the link and a random browser id the web
  // server keeps in an httpOnly cookie, so the same browser can't be followed from one link or company to another.
  inviteOpens: defineTable({
    key: v.string(),
    at: v.number(),
  }).index("by_key", ["key"]),

  // I1: a candidate's invite for one job: which link they started from (only so that link's tally moves; no employer
  // reader returns it) and whether they currently share their approved work with the job. One row per candidate and
  // job. Closing the job ends the share (`endedAt`).
  candidateInvites: defineTable({
    candidateId: v.id("users"),
    companyId: v.id("companies"),
    jobId: v.id("jobs"),
    linkId: v.id("inviteLinks"),
    startedAt: v.number(),
    shared: v.boolean(),
    sharedAt: v.optional(v.number()),
    endedAt: v.optional(v.number()),
    // The candidate chose "Show who referred me" (shown only while the referrer is opted in).
    showReferrer: v.optional(v.boolean()),
  })
    .index("by_candidate_job", ["candidateId", "jobId"])
    // The candidate's own list, newest first (`readOwnInvites`).
    .index("by_candidate_started", ["candidateId", "startedAt"])
    .index("by_link_shared", ["linkId", "shared"])
    .index("by_job_shared", ["jobId", "shared"]),

  // Z1 stub (IV1 extends with name, type and focus requirements): an interview round of a job and who interviews.
  interviewRounds: defineTable({
    companyId: v.id("companies"),
    jobId: v.id("jobs"),
    interviewerIds: v.array(v.id("users")),
  }).index("by_job", ["jobId"]),

  // Company settings (Z1, E1; spec 6h): one row per company at most, written only by convex/authz/companySettings.ts
  // (and cleared by companies.ts when the named approver is removed). Admins only; never read for a candidate.
  // `jobRequestApproverId` names the only Admin who may decide job requests while they are an active Admin; unset means
  // any active Admin (authorize falls back to any Admin when the named one leaves or changes role).
  companySettings: defineTable({
    companyId: v.id("companies"),
    jobRequestApproverId: v.optional(v.id("users")),
    // J2 reads it (E1 edits it, spec 6h): samples needed for "Enough evidence" on new jobs, 1 to 4; unset means 2.
    defaultMinSamples: v.optional(v.number()),
    // E1: a second teammate's OK before a reveal (spec 6.5, 6h). Stored here only; R2's reveal path reads it. Unset: off.
    secondRevealOk: v.optional(v.boolean()),
    // E1: the company's U.S. time zone (core TIME_ZONES). Unset: America/Chicago.
    timeZone: v.optional(v.string()),
    // E1: saved subject and intro per template. There is no field for the required lines: they live in code
    // (@truthboard/core TEMPLATES) and are added on every send, so a saved template can't drop one.
    templates: v.optional(v.object({ invite: v.optional(savedTemplate), referral: v.optional(savedTemplate), update: v.optional(savedTemplate) })),
  }).index("by_company", ["companyId"]),

  // E1 (spec 6h): the company's own audit log, shown to its Admins in Settings: every settings, team and company change,
  // who made it and when. Written only by `appendCompanyAudit` (convex/authz/companyAudit.ts), next to the hash-chained
  // auditLog entry for the same change; a save that changes nothing writes neither. `actorId` unset: a Truthboard
  // operator or the system (never their reason text). Never read for a candidate.
  companyAudit: defineTable({
    companyId: v.id("companies"),
    at: v.number(),
    actorId: v.optional(v.id("users")),
    // AC1 adds `security` (the policy), `data` (export and closure) and `account` (a member's own security changes).
    area: v.union(
      v.literal("approvals"),
      v.literal("templates"),
      v.literal("defaults"),
      v.literal("team"),
      v.literal("company"),
      v.literal("security"),
      v.literal("data"),
      v.literal("account"),
    ),
    action: v.string(),
    // What changed, old and new, as display text (a name, an email, a label); never candidate data.
    changes: v.optional(v.array(v.object({ field: v.string(), from: v.string(), to: v.string() }))),
  }).index("by_company", ["companyId", "at"]),

  // AC1: the company's security policy (Settings → Security). One row at most; none reads as the default (nothing
  // required, 7-day sessions). Written only by convex/authz/companySecurity.ts; read by authorize on every request.
  securityPolicies: defineTable({
    companyId: v.id("companies"),
    requireTwoStep: v.boolean(),
    sessionHours: v.number(),
    domainOnly: v.boolean(),
    updatedAt: v.number(),
    updatedBy: v.optional(v.id("users")),
  }).index("by_company", ["companyId"]),

  // AC1: what Truthboard knows of a person's sign-in methods, kept from the identity adapter after each change (and, in
  // F1, from the provider's webhooks). No row reads as nothing set up: two-step off. Read by authorize for the policy.
  signInMethods: defineTable({
    userId: v.id("users"),
    twoStep: v.boolean(),
    google: v.boolean(),
    passkeys: v.array(v.object({ id: v.string(), name: v.string(), addedAt: v.number() })),
    updatedAt: v.number(),
  }).index("by_user", ["userId"]),

  // AC1: a person's own security log (Your account → Recent security activity). Insert-only. Shown only to that person;
  // each entry also goes to the company audit log when they belong to a company.
  securityLog: defineTable({
    userId: v.id("users"),
    at: v.number(),
    kind: v.union(
      v.literal("name_changed"),
      v.literal("session_signed_out"),
      v.literal("other_sessions_signed_out"),
      v.literal("passkey_removed"),
      v.literal("google_disconnected"),
      v.literal("two_step_off"),
      v.literal("email_updated"),
      v.literal("policy_changed"),
      v.literal("company_exported"),
      v.literal("closure_scheduled"),
      v.literal("closure_cancelled"),
    ),
    // Display text only: a device label, a passkey's name, a count. Never a secret or another person's data.
    detail: v.optional(v.string()),
  }).index("by_user", ["userId", "at"]),

  // AC1: an employer member's display name (Your account → Profile). One row per user at most.
  accountProfiles: defineTable({
    userId: v.id("users"),
    name: v.string(),
    updatedAt: v.number(),
  }).index("by_user", ["userId"]),

  // AC1: each company export: who and when, and counts. The export itself is built on request and never stored.
  companyExports: defineTable({
    companyId: v.id("companies"),
    by: v.id("users"),
    at: v.number(),
    jobs: v.number(),
    team: v.number(),
    auditEntries: v.number(),
    revealed: v.number(),
  }).index("by_company", ["companyId", "at"]),

  // AC1: self-serve closure. Scheduled 14 days out, cancellable until then; the `company.closure` job (JOB1) runs it.
  companyClosures: defineTable({
    companyId: v.id("companies"),
    // `running` from the runner's first step: it can no longer be cancelled.
    status: v.union(v.literal("scheduled"), v.literal("running"), v.literal("cancelled"), v.literal("closed")),
    requestedAt: v.number(),
    requestedBy: v.id("users"),
    effectiveAt: v.number(),
    cancelledAt: v.optional(v.number()),
    cancelledBy: v.optional(v.id("users")),
    startedAt: v.optional(v.number()),
    closedAt: v.optional(v.number()),
    jobsClosed: v.optional(v.number()),
    // The job the runner closes next, marked a step before it closes it (companyClosure.ts): left marked by a run that
    // stopped, it counts as a failed try; after 3 the job is skipped so it can't stall every other closure.
    closing: v.optional(v.object({ jobId: v.id("jobs"), runAt: v.number(), step: v.number(), tries: v.number() })),
    skippedJobs: v.optional(v.array(v.id("jobs"))),
    // The company's status when the closure finished (a company suspended meanwhile stays on record as such).
    statusBefore: v.optional(v.string()),
  })
    .index("by_company", ["companyId", "requestedAt"])
    .index("by_status", ["status", "effectiveAt"]),

  // Q1 (spec 6d): job requests. A hiring manager (`authorId`) writes one; an Admin, or only the named approver, decides.
  // Written only by convex/authz/jobRequests.ts. Employer-internal: no candidate data, never read for a candidate.
  // `sentAt` is set when it is first sent for approval: Admins see only requests that were sent (a draft stays the
  // author's). `jobId` is the one draft job approval created; `fromRequestId` the declined or withdrawn request a new
  // draft was started from (a decided request is never reopened).
  jobRequests: defineTable({
    companyId: v.id("companies"),
    authorId: v.id("users"),
    status: v.union(v.literal("draft"), v.literal("submitted"), v.literal("changes"), v.literal("approved"), v.literal("declined"), v.literal("withdrawn")),
    title: v.string(),
    reason: v.string(),
    headcount: v.union(v.number(), v.null()),
    start: v.string(),
    location: v.string(),
    city: v.string(),
    payMin: v.union(v.number(), v.null()),
    payMax: v.union(v.number(), v.null()),
    payPeriod: v.union(v.literal("year"), v.literal("hour")),
    suggestions: v.array(v.object({ name: v.string(), evidence: v.string() })),
    jobId: v.optional(v.id("jobs")),
    fromRequestId: v.optional(v.id("jobRequests")),
    sentAt: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    // The author's own requests, most recently changed first.
    .index("by_company_author_updated", ["companyId", "authorId", "updatedAt"])
    // The Admin queue: requests that were sent, most recently sent first.
    .index("by_company_sent", ["companyId", "sentAt"]),

  // Q1: each request's history, insert-only: who did what, and when, with the decision note. Written only by
  // convex/authz/jobRequests.ts, in the same transaction as the change it records.
  jobRequestHistory: defineTable({
    requestId: v.id("jobRequests"),
    companyId: v.id("companies"),
    at: v.number(),
    actorId: v.id("users"),
    actorRole: v.union(v.literal("admin"), v.literal("hiring_manager")),
    action: v.union(
      v.literal("started"), v.literal("submitted"), v.literal("resubmitted"), v.literal("approved"), v.literal("changes"), v.literal("declined"),
      v.literal("withdrawn"), v.literal("restarted_from"), v.literal("restarted_as"),
    ),
    note: v.optional(v.string()),
  }).index("by_request", ["requestId", "at"]),

  // Z1, IN1: one row at most. No row (or more than one) means `multiple`: an operator reviews every company, until the
  // operator chooses. Written only by convex/authz/instance.ts.
  instanceSettings: defineTable({
    mode: v.union(v.literal("single"), v.literal("multiple")),
    // IN1: what the operator calls this Truthboard (public, like the site's own name). Unset: "this Truthboard".
    instanceName: v.optional(v.string()),
    // IN1: on a single-company instance, the company it is run for, set when that company is approved. Kept when the
    // instance switches to multiple, and cleared or replaced only by the next switch to single.
    companyId: v.optional(v.id("companies")),
    updatedAt: v.optional(v.number()),
    // WS1: maintenance. While on, every candidate and employer workspace page shows the Maintenance page from the
    // server gate; the operator workspace and public pages stay reachable, so an operator can end it.
    maintenance: v.optional(v.boolean()),
  }),

  // WS1: a person's own workspace preferences. One row per user at most, written only by `workspace.ts`.
  userPrefs: defineTable({
    userId: v.id("users"),
    // The Admin dismissed the Getting started checklist.
    gettingStartedDismissed: v.optional(v.boolean()),
    updatedAt: v.number(),
  }).index("by_user", ["userId"]),

  // CP1: the operator's AI ratings list, one row per state at most (rows that disagree count as off). No row means off:
  // every "on" is an operator's audited choice. The note (who signed off and why) is stored and never shown back to
  // anyone, because operator payloads carry no free text. Written only by convex/authz/aiRatings.ts.
  ratingStates: defineTable({
    state: v.string(),
    on: v.boolean(),
    changedBy: v.union(v.id("users"), v.literal("system")),
    changedAt: v.number(),
    note: v.optional(v.string()),
  }).index("by_state", ["state"]),

  // CP1: the one audit pause. One row at most (two or more count as paused). JM1 sets it on any provider, model,
  // threshold or question-set change; only recording a new bias audit (who audited and when) lifts it. Written only by
  // convex/authz/aiRatings.ts.
  aiPause: defineTable({
    paused: v.boolean(),
    reason: v.optional(v.union(v.literal("provider"), v.literal("model"), v.literal("threshold"), v.literal("question_set"), v.literal("assistant_model"))),
    pausedSince: v.optional(v.number()),
    pausedBy: v.optional(v.union(v.id("users"), v.literal("system"))),
    // The last bias audit recorded: who audited (free text, never shown back), the audit date, who recorded it and when.
    auditedBy: v.optional(v.string()),
    auditedOn: v.optional(v.number()),
    auditRecordedBy: v.optional(v.id("users")),
    auditRecordedAt: v.optional(v.number()),
    updatedAt: v.number(),
  }),

  // JM1: the Judgment model settings. One row at most (two or more: the oldest is used and the rest are removed on the
  // next write); no row means the code defaults. No key field: a provider's key is read from the server environment by
  // packages/judgment only. Written only by convex/authz/judgment.ts.
  judgmentConfig: defineTable({
    provider: v.string(),
    model: v.string(),
    yes: v.number(),
    no: v.number(),
    dailyCap: v.number(),
    monthlyBudget: v.number(),
    updatedBy: v.union(v.id("users"), v.literal("system")),
    updatedAt: v.number(),
  }),

  // JM1: question set versions after v1 (v1 is in code). One draft at most; publishing makes it the live version and
  // archives the one before. Questions are typed (fixed keys); only their wording and the five generic anchors are
  // operator-written. Each published version keeps its change note and its evaluation result. Written only by
  // convex/authz/judgment.ts.
  questionSets: defineTable({
    status: v.union(v.literal("draft"), v.literal("live"), v.literal("archived")),
    version: v.number(),
    questions: questionWordingValidator,
    anchors: v.array(v.string()),
    changeNote: v.optional(v.string()),
    evaluation: v.optional(v.object({ passed: v.number(), total: v.number() })),
    createdBy: v.id("users"),
    createdAt: v.number(),
    updatedAt: v.number(),
    publishedBy: v.optional(v.id("users")),
    publishedAt: v.optional(v.number()),
  }).index("by_status_version", ["status", "version"]),

  // JM1: the operator's synthetic evaluation examples, beside the starter set in code. Synthetic only: every row is
  // marked `synthetic: true` and never holds candidate data. Written only by convex/authz/judgment.ts.
  evaluationCases: defineTable({
    question: v.string(),
    input: v.string(),
    expect: v.string(),
    synthetic: v.literal(true),
    createdBy: v.id("users"),
    createdAt: v.number(),
    updatedAt: v.number(),
  }),

  // AG1: the Agent (prototype judgment.js, `#/operator/agent`). Written only by convex/authz/agent.ts. The locked rules,
  // the locked tools and the locked guardrails live in code (core agent-config) and are never stored. Version 1 of each
  // assistant is the shipped defaults, in code; a row exists only once an operator saves something.
  // One row per assistant: its live version and its General settings (saved straight away, not versioned).
  assistants: defineTable({
    kind: v.string(),
    liveVersion: v.number(),
    on: v.boolean(),
    checks: v.record(v.string(), v.boolean()),
    reviewMonths: v.union(v.number(), v.null()),
    updatedBy: v.id("users"),
    updatedAt: v.number(),
  }).index("by_kind", ["kind"]),
  // Every published version from 2 on (publishing or rolling back): the configuration, the tests it passed and its note.
  assistantVersions: defineTable({
    assistant: v.string(),
    version: v.number(),
    config: assistantConfigValidator,
    tests: v.array(assistantTestValidator),
    changeNote: v.string(),
    rolledBackFrom: v.union(v.number(), v.null()),
    publishedBy: v.id("users"),
    publishedAt: v.number(),
  }).index("by_assistant_version", ["assistant", "version"]),
  // At most one draft per assistant: the edited configuration, before it publishes.
  assistantDrafts: defineTable({
    assistant: v.string(),
    config: assistantConfigValidator,
    updatedBy: v.id("users"),
    updatedAt: v.number(),
  }).index("by_assistant", ["assistant"]),
  // The operator's own tests, beside the starters in code. Synthetic text written by the operator, never candidate data.
  assistantTests: defineTable({
    assistant: v.string(),
    ...assistantTestFields,
    createdBy: v.id("users"),
    createdAt: v.number(),
  }).index("by_assistant", ["assistant"]),
  // Evidence gathering's source switches and limits: one row each (saved straight away, not versioned). C2/UP1 enforce
  // them on every fetch. TODO(C2, UP1).
  agentSources: defineTable({ sources: v.record(v.string(), v.boolean()), updatedBy: v.id("users"), updatedAt: v.number() }),
  agentLimits: defineTable({ limits: v.record(v.string(), v.number()), updatedBy: v.id("users"), updatedAt: v.number() }),
  // A run of an assistant, masked: counts, the guardrail that blocked an output and that output masked, never identity
  // or a candidate id. Nothing writes it yet: C2/UP1 (evidence gathering) and AG2 (the recruiter-side assistants) do.
  assistantRuns: defineTable({
    assistant: v.string(),
    status: v.union(v.literal("done"), v.literal("held"), v.literal("queued"), v.literal("blocked")),
    sourcesRead: v.number(),
    excerptsSuggested: v.number(),
    heldCount: v.number(),
    guard: v.union(v.string(), v.null()),
    maskedOutput: v.union(v.string(), v.null()),
    createdAt: v.number(),
  }).index("by_created", ["createdAt"]),

  // IN1: incidents the operator posts to the public status page (prototype fulfil.js). Operator-written, public text.
  incidents: defineTable({
    title: v.string(),
    part: v.union(v.literal("web_app"), v.literal("sign_in"), v.literal("evidence_processing"), v.literal("ai_ratings"), v.literal("email")),
    state: v.union(v.literal("investigating"), v.literal("identified"), v.literal("resolved")),
    detail: v.optional(v.string()),
    postedAt: v.number(),
    postedBy: v.id("users"),
    resolvedAt: v.optional(v.number()),
  }).index("by_posted", ["postedAt"]),

  // RC1: the operator's published policy versions (privacy notice and candidate terms; employer terms). Insert-only:
  // the newest row of a kind is the current version, in force once published. Public text, but who published it is
  // read only by the audit log.
  policyVersions: defineTable({
    kind: policyKindValidator,
    version: v.string(),
    summary: v.string(),
    // The date the operator says it takes effect (YYYY-MM-DD), shown to people; it applies from publication.
    effective: v.string(),
    publishedBy: v.id("users"),
    publishedAt: v.number(),
  }).index("by_kind", ["kind"]),

  // RC1: each acceptance of a policy version, by the person themselves. Insert-only: the newest row of a person and
  // kind is their accepted version. Shown in the candidate's Activity and export.
  policyAcceptances: defineTable({
    userId: v.id("users"),
    kind: policyKindValidator,
    versionId: v.id("policyVersions"),
    version: v.string(),
    at: v.number(),
  }).index("by_user_kind", ["userId", "kind"]),

  // RC1: a Global Privacy Control signal the person's browser sent, recorded once per account (Activity and export).
  gpcSignals: defineTable({
    userId: v.id("users"),
    at: v.number(),
  }).index("by_user", ["userId"]),

  // Stub: S6 replaces with the counsel-signed EligibilityDecision. No row means denied.
  eligibilityDecisions: defineTable({
    candidateId: v.id("users"),
    jobId: v.id("jobs"),
    outcome: v.union(v.literal("allow"), v.literal("deny"), v.literal("unresolved")),
    version: v.string(),
  }).index("by_pair", ["candidateId", "jobId"]),

  // Insert-only and hash-chained; written only by convex/authz/logs.ts in the same transaction as the action.
  auditLog: defineTable({
    seq: v.number(),
    at: v.number(),
    actorId: v.union(v.id("users"), v.literal("system")),
    action: v.string(),
    targetKind: v.string(),
    targetId: v.string(),
    reason: v.optional(v.string()),
    prevHash: v.string(),
    hash: v.string(),
  }).index("by_seq", ["seq"]),

  // Holds ids and event kinds only: never names, emails, LinkedIn or excerpt text.
  accessLog: defineTable({
    seq: v.number(),
    at: v.number(),
    candidateId: v.id("users"),
    actorId: v.id("users"),
    companyId: v.optional(v.id("companies")),
    jobId: v.optional(v.id("jobs")),
    kind: v.union(v.literal("reveal"), v.literal("identity-read"), v.literal("document-access"), v.literal("evidence-read")),
    prevHash: v.string(),
    hash: v.string(),
  })
    .index("by_seq", ["seq"])
    .index("by_candidate", ["candidateId", "seq"]),

  // C4: a person's notification choices per kind of update (in-app, email), through `self.notifications` (Z2), so
  // keyed by user. Reveals and other always-sent notices ignore them. NT1 reads them when it delivers.
  notificationPrefs: defineTable({
    userId: v.id("users"),
    prefs: v.object({ updates: notificationChannels, replies: notificationChannels, policy: notificationChannels, invites: notificationChannels }),
    updatedAt: v.number(),
  }).index("by_user", ["userId"]),

  // C4: a candidate's request for a human review or a correction. RQ1 routes requests about a job to its employer;
  // until then every request waits as `open`. The operator will see status and age only, never the detail.
  candidateRequests: defineTable({
    candidateId: v.id("users"),
    type: v.union(v.literal("review"), v.literal("correct")),
    receiptId: v.optional(v.id("receipts")),
    detail: v.string(),
    status: v.literal("open"),
    createdAt: v.number(),
  }).index("by_candidate", ["candidateId"]),

  // (SC1) One row per migration and mode (a dry run and the real run are recorded apart). Holds the migration's id,
  // counts and an opaque resume cursor only: never row contents. Written only by convex/authz/migrations.ts.
  migrations: defineTable({
    migrationId: v.string(),
    dryRun: v.boolean(),
    status: v.union(v.literal("running"), v.literal("done"), v.literal("failed")),
    started: v.number(),
    finished: v.union(v.number(), v.null()),
    batches: v.number(),
    changed: v.number(),
    cursor: v.union(v.string(), v.null()),
  }).index("by_migration_mode", ["migrationId", "dryRun"]),

  // (B1) How many reveals a company made on one U.S. Central calendar day (`day`, YYYY-MM-DD), for the safety limit of
  // 100 a day (spec 2b). One row per company and day, checked and incremented by convex/authz/revealLimit.ts in the same
  // transaction as the grant (R2). Counts only: no candidate, job or person. TODO(reveal-usage.prune) (tracked in jobs.ts
  // beside TODO(scheduled-runs.prune)): old days can be pruned by a retention job; nothing reads a day but today.
  revealUsage: defineTable({
    companyId: v.id("companies"),
    day: v.string(),
    used: v.number(),
    updatedAt: v.number(),
  }).index("by_company_day", ["companyId", "day"]),

  // (RL1) One token bucket per use and subject. `key` is a SHA-256 hash of the use and the subject, so no email, token
  // or user id is stored. Read and written only by convex/authz/rateLimit.ts, one bucket at a time by key.
  rateBuckets: defineTable({
    key: v.string(),
    tokens: v.number(),
    updatedAt: v.number(),
    // When the bucket will be full again: from then on it is the same as no bucket, and the sweep may delete it.
    fullAt: v.number(),
  }).index("by_key", ["key"]).index("by_full_at", ["fullAt"]),

  // (JOB1) One row per job run: a job and its key (the start of the period it ran for, as an ISO time), when it was
  // claimed, and its result. The (job, key) pair is claimed once: a re-run of a done key never acts again. Written only
  // by convex/authz/jobs.ts. Holds counts and error codes only, never data from the rows a job touched.
  scheduledRuns: defineTable({
    job: v.string(),
    key: v.string(),
    slotAt: v.number(),
    ranAt: v.number(),
    status: v.union(v.literal("running"), v.literal("done"), v.literal("failed")),
    attempts: v.number(),
    finishedAt: v.union(v.number(), v.null()),
    steps: v.number(),
    changed: v.number(),
    more: v.boolean(),
    missed: v.number(),
    error: v.union(v.string(), v.null()),
  }).index("by_job_key", ["job", "key"]).index("by_job_slot", ["job", "slotAt"]),

  // (FS1) How far the orphan-file sweep has read stored files, by creation time: one row. Every stored file created
  // before `cursor` has been checked once; a file behind a source is deleted with that source, never by the sweep.
  // Read and written only by convex/authz/storageSweep.ts.
  storageSweeps: defineTable({
    cursor: v.number(),
    updatedAt: v.number(),
  }),
};
