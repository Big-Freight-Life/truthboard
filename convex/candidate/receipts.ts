import { ConvexError, v } from "convex/values";
import { MAX_APPROVED_RECEIPTS, approve as approveCore, claimHash, checkApprovalCapacity as checkCapacityCore, invalidate as invalidateCore, reject as rejectCore, reviseReceipt as reviseCore, withdraw as withdrawCore, type ReceiptRecord } from "@truthboard/core";
import type { Id } from "../_generated/dataModel";
import { mutation, query, type MutationCtx } from "../_generated/server";
import { internal } from "../_generated/api";
import { requireCandidate } from "../authz/candidate";
import { inputsHashFor, viewHashFor } from "./hashes";
import { checkReceiptEdit } from "./receiptLimits";

const receiptArgs = { receiptId: v.id("receipts") };

async function owned(ctx: MutationCtx, candidateId: Id<"users">, receiptId: Id<"receipts">) {
  const row = await ctx.db.get(receiptId);
  if (!row || row.candidateId !== candidateId) throw new ConvexError("not_found");
  return row;
}

function asCore(row: { _id: Id<"receipts">; version: number; state: ReceiptRecord["state"]; claim: string; viewHash: string; inputsHash: string; validation: ReceiptRecord["validation"]; excerptIds: readonly unknown[] }): ReceiptRecord {
  return { id: row._id, version: row.version, state: row.state, claim: row.claim, viewHash: row.viewHash, inputsHash: row.inputsHash, validation: row.validation, excerptCount: row.excerptIds.length };
}

/** A stored validation counts only for this exact receipt, version, claim and inputs (the same binding core approve checks). */
function validatedNow(row: { _id: Id<"receipts">; version: number; claim: string; inputsHash: string; validation: ReceiptRecord["validation"] }) {
  const v = row.validation;
  return v !== null && v.receiptId === row._id && v.receiptVersion === row.version && v.inputsHash === row.inputsHash && v.claimHash === claimHash(row.claim);
}

function coreCall<T>(work: () => T): T {
  try { return work(); }
  catch (error) { throw new ConvexError(error instanceof Error ? error.message : "invalid_receipt"); }
}

export const list = query({
  args: {},
  handler: async (ctx) => {
    const { candidateId } = await requireCandidate(ctx);
    return ctx.db.query("receipts").withIndex("by_candidate", (q) => q.eq("candidateId", candidateId)).collect();
  },
});

export const checkApprovalCapacity = query({
  args: {},
  handler: async (ctx) => {
    const { candidateId } = await requireCandidate(ctx);
    const rows = await ctx.db.query("receipts").withIndex("by_candidate", (q) => q.eq("candidateId", candidateId)).collect();
    const approved = rows.filter((r) => r.state === "approved").map((r) => r._id);
    return { ...checkCapacityCore(approved, "capacity-check"), approvedCount: approved.length, limit: MAX_APPROVED_RECEIPTS };
  },
});

/**
 * The exact view a recruiter would see for one receipt: the claim and the excerpts in order, nothing more (no identity,
 * no source URL). `viewHash` is the stored one a confirmation binds to; `current` says it still matches the content;
 * `validated` says the citation check passed for this exact version (approve refuses otherwise).
 */
export const preview = query({
  args: receiptArgs,
  handler: async (ctx, { receiptId }) => {
    const { candidateId } = await requireCandidate(ctx);
    const row = await ctx.db.get(receiptId);
    if (!row || row.candidateId !== candidateId) throw new ConvexError("not_found");
    const found = await Promise.all(row.excerptIds.map((id) => ctx.db.get(id)));
    const excerpts = found.filter((e): e is NonNullable<typeof e> => e !== null && e.candidateId === candidateId);
    const recomputed = excerpts.length === row.excerptIds.length ? await viewHashFor(row.claim, excerpts) : null;
    return {
      receiptId: row._id, state: row.state, version: row.version, claim: row.claim, viewHash: row.viewHash,
      current: recomputed === row.viewHash, validated: validatedNow(row),
      excerpts: excerpts.map((e) => ({ id: e._id, location: e.location, text: e.text })),
    };
  },
});

export const approve = mutation({
  args: { ...receiptArgs, viewHash: v.string() },
  handler: async (ctx, { receiptId, viewHash }) => {
    const { candidateId } = await requireCandidate(ctx);
    const row = await owned(ctx, candidateId, receiptId);
    const next = coreCall(() => approveCore(asCore(row), { channel: "ui", receiptId: row._id, receiptVersion: row.version, viewHash }));
    const rows = await ctx.db.query("receipts").withIndex("by_candidate", (q) => q.eq("candidateId", candidateId)).collect();
    const capacity = checkCapacityCore(rows.filter((r) => r.state === "approved").map((r) => r._id), row._id);
    if (!capacity.ok) throw new ConvexError(capacity.reason);
    await ctx.db.patch(receiptId, { state: next.state, updatedAt: Date.now() });
    return { ...row, state: next.state };
  },
});

export const reject = mutation({
  args: receiptArgs,
  handler: async (ctx, { receiptId }) => {
    const { candidateId } = await requireCandidate(ctx);
    const row = await owned(ctx, candidateId, receiptId);
    const next = coreCall(() => rejectCore(asCore(row)));
    await ctx.db.patch(receiptId, { state: next.state, updatedAt: Date.now() });
    return { ...row, state: next.state };
  },
});

export const withdraw = mutation({
  args: receiptArgs,
  handler: async (ctx, { receiptId }) => {
    const { candidateId } = await requireCandidate(ctx);
    const row = await owned(ctx, candidateId, receiptId);
    const next = coreCall(() => withdrawCore(asCore(row)));
    await ctx.db.patch(receiptId, { state: next.state, updatedAt: Date.now() });
    return { ...row, state: next.state };
  },
});

export const invalidate = mutation({
  args: receiptArgs,
  handler: async (ctx, { receiptId }) => {
    const { candidateId } = await requireCandidate(ctx);
    const row = await owned(ctx, candidateId, receiptId);
    const next = coreCall(() => invalidateCore(asCore(row)));
    await ctx.db.patch(receiptId, { state: next.state, updatedAt: Date.now() });
    return { ...row, state: next.state };
  },
});

export const revise = mutation({
  args: { ...receiptArgs, claim: v.string(), excerptIds: v.array(v.id("excerpts")) },
  handler: async (ctx, { receiptId, claim: requested, excerptIds }) => {
    const { candidateId } = await requireCandidate(ctx);
    const row = await owned(ctx, candidateId, receiptId);
    const claim = checkReceiptEdit(requested, excerptIds);
    const found = await Promise.all(excerptIds.map((id) => ctx.db.get(id)));
    const excerpts = found.filter((e): e is NonNullable<typeof e> => e !== null && e.candidateId === candidateId && e.sourceId === row.sourceId);
    if (excerpts.length !== excerptIds.length) throw new ConvexError("not_found");
    // Both hashes come from the stored content, so the browser cannot choose what a confirmation binds to.
    const viewHash = await viewHashFor(claim, excerpts);
    const inputsHash = await inputsHashFor(excerpts);
    const next = coreCall(() => reviseCore(asCore(row), { claim, viewHash, inputsHash, excerptCount: excerpts.length }));
    await ctx.db.patch(receiptId, { claim: next.claim, viewHash: next.viewHash, inputsHash: next.inputsHash, excerptIds, check: undefined, version: next.version, state: next.state, validation: null, assessment: undefined, updatedAt: Date.now() });
    await ctx.scheduler.runAfter(0, internal.candidate.propose.validateReceipt, { receiptId });
    return { ...row, claim: next.claim, viewHash: next.viewHash, inputsHash: next.inputsHash, excerptIds, version: next.version, state: next.state, validation: null, assessment: undefined };
  },
});

export const CHECK_AGAIN_COOLDOWN_MS = 60_000;

/**
 * Runs the support check again for the current version when it could not run (unavailable), could not be sent
 * (masking_refused) or has been pending for longer than the cooldown. An unsupported result needs an edit instead,
 * and the cooldown keeps a candidate from looping judgment calls.
 */
export const checkAgain = mutation({
  args: receiptArgs,
  handler: async (ctx, { receiptId }) => {
    const { candidateId } = await requireCandidate(ctx);
    const row = await owned(ctx, candidateId, receiptId);
    const check = row.check?.version === row.version ? row.check : undefined;
    if (row.state !== "suggested" || validatedNow(row) || row.excerptIds.length === 0 || check?.status === "unsupported") throw new ConvexError("invalid_state");
    const now = Date.now();
    if (now - (check?.at ?? row.updatedAt) < CHECK_AGAIN_COOLDOWN_MS) throw new ConvexError("check_too_soon");
    await ctx.db.patch(receiptId, { check: { version: row.version, status: "checking", at: now }, updatedAt: now });
    await ctx.scheduler.runAfter(0, internal.candidate.propose.validateReceipt, { receiptId });
    return null;
  },
});
