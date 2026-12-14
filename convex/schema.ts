import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import { identityProviderValidator } from "./identity/adapter";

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
  }).index("by_provider_subject", ["provider", "subject"]),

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
  }),

  memberships: defineTable({
    companyId: v.id("companies"),
    userId: v.id("users"),
    // `viewer` (the prototype's "Reviewer") cannot read candidates.
    role: v.union(v.literal("admin"), v.literal("recruiter"), v.literal("viewer")),
    status: v.union(v.literal("active"), v.literal("removed")),
  })
    .index("by_user", ["userId"])
    .index("by_company_user", ["companyId", "userId"]),

  // Stub: Plan 4 owns jobs.
  jobs: defineTable({
    companyId: v.id("companies"),
    status: v.union(v.literal("draft"), v.literal("published"), v.literal("closed")),
  }).index("by_company", ["companyId"]),

  // Stub: Plan 3 owns candidate settings.
  candidateSettings: defineTable({
    userId: v.id("users"),
    visible: v.boolean(),
    deleted: v.boolean(),
  }).index("by_user", ["userId"]),

  // Candidate blocks a company. Never restored automatically on unblock.
  blocks: defineTable({
    candidateId: v.id("users"),
    companyId: v.id("companies"),
  }).index("by_candidate_company", ["candidateId", "companyId"]),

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
    .index("by_company", ["companyId", "status"]),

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
});
