import { ConvexError, v } from "convex/values";
import { validateGenericHttpsUrl, resolveWorkDate as resolveWorkDateCore, invalidate as invalidateCore, type ReceiptRecord } from "@truthboard/core";
import { internalMutation, mutation, query } from "../_generated/server";
import { internal } from "../_generated/api";
import { requireCandidate } from "../authz/candidate";
import { MAX_NEW_SOURCES_PER_DAY, MAX_SOURCES_PER_CANDIDATE, MAX_EXCERPTS_PER_SOURCE, MAX_EXCERPT_CHARS, MAX_STORED_CHARS, PENDING_TIMEOUT_MS, REFRESH_COOLDOWN_MS } from "./sourceLimits";
import { sha256Hex } from "@truthboard/core";


export const applyIngestion = internalMutation({
  args: { candidateId: v.id("users"), sourceId: v.id("sources"), generation: v.number(), status: v.union(v.literal("ingested"), v.literal("failed"), v.literal("unreadable")), message: v.optional(v.string()), text: v.optional(v.string()), snapshotHash: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const source = await ctx.db.get(args.sourceId);
    if (!source || source.candidateId !== args.candidateId || source.status !== "pending" || (source.kind !== "link" && source.kind !== "document")) return "discarded";
    // Only the fetch that was requested last may write: a late result from an older fetch is dropped.
    if (source.fetchGeneration === undefined || source.fetchGeneration !== args.generation) return "discarded";
    if (args.status !== "ingested" || !args.text || !args.snapshotHash) {
      // A result that claims success but carries no text is a failure, never a silent success.
      const status = args.status === "ingested" ? "failed" : args.status;
      await ctx.db.patch(args.sourceId, { status, failureMessage: args.message ?? "This page could not be read. Try another public HTTPS page." });
      return status;
    }
    // An unchanged page keeps its excerpts and any receipts built on them, and is not proposed on again: the proposer
    // runs only for a new snapshot, so refreshing an unchanged page cannot trigger repeat generation calls.
    if (source.snapshotHash === args.snapshotHash) {
      await ctx.db.patch(args.sourceId, { status: "ingested", failureMessage: undefined });
      return "ingested";
    }
    // Re-ingestion is idempotent: replace this source's old excerpt set and invalidate receipts first.
    const oldExcerpts = await ctx.db.query("excerpts").withIndex("by_source", (q) => q.eq("sourceId", args.sourceId)).collect();
    const receipts = await ctx.db.query("receipts").withIndex("by_source", (q) => q.eq("sourceId", args.sourceId)).collect();
    for (const receipt of receipts) if (receipt.state === "approved" || receipt.state === "suggested") {
      const next = invalidateCore({ id: receipt._id, version: receipt.version, state: receipt.state, claim: receipt.claim, viewHash: receipt.viewHash, inputsHash: receipt.inputsHash, validation: receipt.validation });
      await ctx.db.patch(receipt._id, { state: next.state, validation: null, assessment: undefined, updatedAt: Date.now() });
    }
    for (const excerpt of oldExcerpts) await ctx.db.delete(excerpt._id);
    const parts = args.text.split(/\n{2,}/u).map((x) => x.trim()).filter(Boolean).slice(0, MAX_EXCERPTS_PER_SOURCE);
    if (parts.length === 0) {
      await ctx.db.patch(args.sourceId, { status: "unreadable", failureMessage: "This page contained no readable text. Try another public HTTPS page." });
      return "unreadable";
    }
    let count = 0;
    for (let i = 0; i < parts.length && count < MAX_STORED_CHARS; i++) {
      const text = parts[i]!.slice(0, MAX_EXCERPT_CHARS).slice(0, MAX_STORED_CHARS - count);
      if (!text) continue;
      count += text.length;
      await ctx.db.insert("excerpts", { candidateId: args.candidateId, sourceId: args.sourceId, text, location: `p${i + 1}`, snapshotHash: args.snapshotHash, dateCandidates: [], effectiveDate: null, createdAt: Date.now() });
    }
    await ctx.db.patch(args.sourceId, { status: "ingested", failureMessage: undefined, snapshotHash: args.snapshotHash });
    await ctx.scheduler.runAfter(0, internal.candidate.propose.proposeForSource, { candidateId: args.candidateId, sourceId: args.sourceId });
    return "ingested";
  },
});

export const addLink = mutation({
  args: { url: v.string() },
  handler: async (ctx, { url }) => {
    const { candidateId } = await requireCandidate(ctx);
    const valid = validateGenericHttpsUrl(url);
    if (!valid.ok) throw new ConvexError("invalid_url");
    const rows = await ctx.db.query("sources").withIndex("by_candidate", (q) => q.eq("candidateId", candidateId)).collect();
    if (rows.filter((row) => row.status !== "removed").length >= MAX_SOURCES_PER_CANDIDATE) throw new ConvexError("source_limit_reached");
    const now = Date.now();
    // Removed sources still count toward a daily creation limit, so add-and-remove cannot loop unlimited fetches.
    if (rows.filter((row) => row.createdAt > now - 86_400_000).length >= MAX_NEW_SOURCES_PER_DAY) throw new ConvexError("source_rate_limited");
    const sourceId = await ctx.db.insert("sources", { candidateId, kind: "link", status: "pending", url: valid.url, fetchGeneration: 1, fetchRequestedAt: now, createdAt: now });
    await ctx.scheduler.runAfter(0, internal.candidate.ingest.fetchSource, { candidateId, sourceId, url: valid.url, generation: 1 });
    return sourceId;
  },
});

/** Re-fetches a source. Only a settled link source can be refreshed; the result is applied like the first fetch. */
export const refresh = mutation({
  args: { sourceId: v.id("sources") },
  handler: async (ctx, { sourceId }) => {
    const { candidateId } = await requireCandidate(ctx);
    const source = await ctx.db.get(sourceId);
    if (!source || source.candidateId !== candidateId) throw new ConvexError("not_found");
    if (source.kind !== "link" || !source.url) throw new ConvexError("invalid_state");
    const now = Date.now();
    const requestedAt = source.fetchRequestedAt ?? 0;
    if (source.status === "pending") {
      // A fetch that never reported back is treated as lost after a timeout; until then there is nothing to refresh.
      if (now - requestedAt < PENDING_TIMEOUT_MS) throw new ConvexError("invalid_state");
    } else if (!(["ingested", "failed", "unreadable", "stale"] as const).includes(source.status as "ingested")) {
      throw new ConvexError("invalid_state");
    } else if (now - requestedAt < REFRESH_COOLDOWN_MS) {
      throw new ConvexError("refresh_too_soon");
    }
    const generation = (source.fetchGeneration ?? 0) + 1;
    await ctx.db.patch(sourceId, { status: "pending", failureMessage: undefined, fetchGeneration: generation, fetchRequestedAt: now });
    await ctx.scheduler.runAfter(0, internal.candidate.ingest.fetchSource, { candidateId, sourceId, url: source.url, generation });
    return "pending";
  },
});

export const remove = mutation({
  args: { sourceId: v.id("sources") },
  handler: async (ctx, { sourceId }) => {
    const { candidateId } = await requireCandidate(ctx);
    const source = await ctx.db.get(sourceId);
    if (!source || source.candidateId !== candidateId) throw new ConvexError("not_found");
    if (source.status === "removed") return "removed";
    const excerpts = await ctx.db.query("excerpts").withIndex("by_source", (q) => q.eq("sourceId", sourceId)).collect();
    const receipts = await ctx.db.query("receipts").withIndex("by_source", (q) => q.eq("sourceId", sourceId)).collect();
    for (const receipt of receipts) {
      if (receipt.state === "approved" || receipt.state === "suggested") {
        const next = invalidateCore({ id: receipt._id, version: receipt.version, state: receipt.state, claim: receipt.claim, viewHash: receipt.viewHash, inputsHash: receipt.inputsHash, validation: receipt.validation } satisfies ReceiptRecord);
        await ctx.db.patch(receipt._id, { state: next.state, validation: null, assessment: undefined, updatedAt: Date.now() });
      }
    }
    for (const excerpt of excerpts) await ctx.db.delete(excerpt._id);
    // (FS1) Its scan records go too: the tombstone keeps only the source's own metadata.
    for (const scan of await ctx.db.query("fileScans").withIndex("by_source", (q) => q.eq("sourceId", sourceId)).collect()) await ctx.db.delete(scan._id);
    if (source.kind === "document" && source.storageId) {
      // (FS1) The original may already be gone (deleted by screening, or missing when screened): removal must still
      // succeed, so it deletes only a file that exists.
      if (await ctx.db.system.get("_storage", source.storageId)) await ctx.storage.delete(source.storageId);
      await ctx.db.patch(sourceId, { status: "removed", failureMessage: undefined, storageId: undefined });
    } else await ctx.db.patch(sourceId, { status: "removed", failureMessage: undefined });
    return "removed";
  },
});

export const list = query({
  args: {},
  handler: async (ctx) => {
    const { candidateId } = await requireCandidate(ctx);
    const rows = await ctx.db.query("sources").withIndex("by_candidate", (q) => q.eq("candidateId", candidateId)).collect();
    return rows.map(({ storageId: _storageId, ...source }) => source);
  },
});

export const resolveWorkDate = query({
  args: { candidates: v.array(v.object({ kind: v.union(v.literal("source_work"), v.literal("publication"), v.literal("self_reported")), date: v.number() })), now: v.number() },
  handler: async (ctx, { candidates, now }) => {
    await requireCandidate(ctx);
    const result = resolveWorkDateCore(candidates.map((candidate) => ({ kind: candidate.kind, date: new Date(candidate.date) })), new Date(now));
    return { date: result.date?.getTime() ?? null, rejected: result.rejected.map(({ candidate, reason }) => ({ candidate: { kind: candidate.kind, date: candidate.date.getTime() }, reason })), missing: result.missing };
  },
});
