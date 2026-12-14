import { defineTable } from "convex/server";
import { v } from "convex/values";

/**
 * (SC1) The candidate domain's tables. Composed into `convex/schema.ts`. `sources`, `excerpts` and `receipts` are
 * reachable only from convex/candidate and convex/authz (the import boundary's candidate-owned set).
 */
export const candidateTables = {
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
};
