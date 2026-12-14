import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import { identityProviderValidator } from "./identity/adapter";

const consentPointsValidator = v.object({ age: v.boolean(), score: v.boolean(), reveal: v.boolean(), human: v.boolean() });
const consentRecordValidator = v.object({ version: v.string(), acceptedAt: v.number(), points: consentPointsValidator });
const notificationChannels = v.object({ app: v.boolean(), email: v.boolean() });

// PROVISIONAL (Plan 2 section 5): 2A tables only; counsel answers in 2B may change them.
// Tables marked "stub" exist so authorization denials are testable now; their owning plans extend them.
export default defineSchema({
  // Who a person is in Truthboard. How they sign in lives in `identities` (ID1), so a provider swap never touches users.
  users: defineTable({
    role: v.union(v.literal("candidate"), v.literal("recruiter"), v.literal("operator")),
    createdAt: v.number(),
  }),

  // ID1: a sign-in identity linked to a user. Written only by convex/identity (role choice); read by the session and
  // by authz (operator grant and revoke), both by (provider, subject) through `by_provider_subject`, so one person is one
  // user however the issuer is spelled. The provider and subject come from a token Convex verified, never from input.
  identities: defineTable({
    provider: identityProviderValidator,
    subject: v.string(),
    // issuer|subject as Convex verified it at role choice. A record only: no lookup uses it (sessions and operator
    // grants use provider and subject).
    tokenIdentifier: v.string(),
    userId: v.id("users"),
    createdAt: v.number(),
  })
    .index("by_provider_subject", ["provider", "subject"])
    // C4: the candidate's own links, for their data export.
    .index("by_user", ["userId"]),

  // ID1: insert-only record of every verified identity-provider webhook event, so a replay is recognised and ignored.
  // A `user.deleted` row also signs the subject out for good; the deletion slice (S6) consumes these rows.
  webhookEvents: defineTable({
    provider: identityProviderValidator,
    eventId: v.string(),
    type: v.union(v.literal("user.deleted"), v.literal("ignored")),
    subject: v.optional(v.string()),
    occurredAt: v.number(),
    processedAt: v.number(),
  })
    .index("by_provider_event", ["provider", "eventId"])
    .index("by_provider_type_subject", ["provider", "type", "subject"]),

  companies: defineTable({
    name: v.string(),
    // C4: core `companyNameKey(name)`, so a candidate's block by typed name finds the company's grants through
    // `by_name_key`. Whoever creates or renames a company must set it. The candidate gate does not rely on it: it
    // matches the live `name` on every read.
    nameKey: v.optional(v.string()),
    website: v.string(),
    domainVerified: v.boolean(),
    // `needs-info` behaves like `unreviewed`: no candidate data, no reveals. Only `approved` unlocks anything.
    status: v.union(
      v.literal("unreviewed"),
      v.literal("approved"),
      v.literal("rejected"),
      v.literal("needs-info"),
      v.literal("suspended"),
    ),
    // Daily reveal quota; ramps with good standing.
    revealQuota: v.number(),
    // Set on suspension so reinstatement returns to the same status (never straight to approved).
    statusBeforeSuspension: v.optional(
      v.union(v.literal("unreviewed"), v.literal("approved"), v.literal("rejected"), v.literal("needs-info")),
    ),
  }).index("by_name_key", ["nameKey"]),

  memberships: defineTable({
    companyId: v.id("companies"),
    userId: v.id("users"),
    // Z1 (spec 6b): `admin`, `recruiter`, `hiring_manager`. `viewer` (the dropped Reviewer role) stays only so existing
    // rows parse; every employer operation refuses it.
    role: v.union(v.literal("admin"), v.literal("recruiter"), v.literal("hiring_manager"), v.literal("viewer")),
    status: v.union(v.literal("active"), v.literal("removed")),
  })
    .index("by_user", ["userId"])
    .index("by_company_user", ["companyId", "userId"]),

  // Stub: Plan 4 owns jobs.
  jobs: defineTable({
    companyId: v.id("companies"),
    status: v.union(v.literal("draft"), v.literal("published"), v.literal("closed")),
  }).index("by_company", ["companyId"]),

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
  }).index("by_candidate_key", ["candidateId", "nameKey"]),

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
    .index("by_job_candidate", ["jobId", "candidateId", "status"]),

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
  }).index("by_manager_job_candidate", ["hiringManagerId", "jobId", "candidateId"]),

  // Z1 stub (IV1 extends with name, type and focus requirements): an interview round of a job and who interviews.
  interviewRounds: defineTable({
    companyId: v.id("companies"),
    jobId: v.id("jobs"),
    interviewerIds: v.array(v.id("users")),
  }).index("by_job", ["jobId"]),

  // Z1 stub (E1 extends): company settings. `jobRequestApproverId` names the only Admin who may decide job requests
  // while they are an active Admin; unset means any active Admin.
  companySettings: defineTable({
    companyId: v.id("companies"),
    jobRequestApproverId: v.optional(v.id("users")),
  }).index("by_company", ["companyId"]),

  // Z1 stub (IN1 extends with instance name and company): one row at most. No row means `multiple` (operator review).
  instanceSettings: defineTable({
    mode: v.union(v.literal("single"), v.literal("multiple")),
  }),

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

  sources: defineTable({
    candidateId: v.id("users"),
    kind: v.union(v.literal("video-link"), v.literal("github"), v.literal("gitlab"), v.literal("link"), v.literal("document"), v.literal("linkedin-export")),
    status: v.union(v.literal("pending"), v.literal("ingested"), v.literal("failed"), v.literal("unreadable"), v.literal("stale"), v.literal("removed")),
    url: v.optional(v.string()),
    storageId: v.optional(v.id("_storage")),
    contentHash: v.optional(v.string()),
    byteSize: v.optional(v.number()),
    originalName: v.optional(v.string()),
    documentType: v.optional(v.union(v.literal("text"), v.literal("markdown"), v.literal("pdf"))),
    failureMessage: v.optional(v.string()),
    snapshotHash: v.optional(v.string()),
    // Which fetch may write its result: bumped on every (re)fetch so a late result from an older one is discarded.
    fetchGeneration: v.optional(v.number()),
    fetchRequestedAt: v.optional(v.number()),
    createdAt: v.number(),
  }).index("by_candidate", ["candidateId"]).index("by_storage", ["storageId"]),

  uploadTickets: defineTable({
    candidateId: v.id("users"),
    createdAt: v.number(),
    expiresAt: v.number(),
    consumedAt: v.optional(v.number()),
  }).index("by_candidate", ["candidateId"]),

  excerpts: defineTable({
    candidateId: v.id("users"),
    sourceId: v.id("sources"),
    text: v.string(),
    location: v.string(),
    snapshotHash: v.string(),
    dateCandidates: v.array(v.object({ kind: v.union(v.literal("source_work"), v.literal("publication"), v.literal("self_reported")), date: v.number() })),
    effectiveDate: v.union(v.number(), v.null()),
    createdAt: v.number(),
  }).index("by_candidate", ["candidateId"]).index("by_source", ["sourceId"]),

  receipts: defineTable({
    candidateId: v.id("users"),
    sourceId: v.id("sources"),
    excerptIds: v.array(v.id("excerpts")),
    version: v.number(),
    state: v.union(v.literal("suggested"), v.literal("approved"), v.literal("rejected"), v.literal("withdrawn"), v.literal("invalidated")),
    claim: v.string(),
    viewHash: v.string(),
    inputsHash: v.string(),
    validation: v.union(v.null(), v.object({ receiptId: v.string(), receiptVersion: v.number(), claimHash: v.string(), inputsHash: v.string() })),
    // The latest support check that did not validate this version, so the candidate sees why (validated is `validation`).
    check: v.optional(v.object({ version: v.number(), status: v.union(v.literal("checking"), v.literal("unavailable"), v.literal("unsupported"), v.literal("masking_refused")), at: v.number() })),
    assessment: v.optional(v.any()),
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index("by_candidate", ["candidateId"]).index("by_source", ["sourceId"]),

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
});
