import { claimHash } from "@truthboard/core";
import { ConvexError, v } from "convex/values";
import { internalMutation, internalQuery } from "../_generated/server";
import { inputsHashFor, viewHashFor } from "./hashes";
import { hiddenTermsFor } from "./hiddenTerms";
import { claimLength, MAX_CLAIM_LENGTH, MAX_EXCERPTS_PER_RECEIPT, visibleClaim } from "./receiptLimits";

/**
 * The only place a receipt is created from a proposal and the only place a receipt's `validation` record is written
 * (enforced by scripts/import-boundary.mjs). Both are internal: only a trusted server action (the proposer and the
 * support check, which run the model) can call them, never a browser. Everything the model returned is treated as
 * untrusted input and re-checked here against the stored excerpts.
 */
export { MAX_CLAIM_LENGTH, MAX_EXCERPTS_PER_RECEIPT };
export const MAX_OPEN_SUGGESTIONS_PER_SOURCE = 20;

const proposal = v.object({ claim: v.string(), excerptIds: v.array(v.id("excerpts")) });

export const insertProposals = internalMutation({
  args: { candidateId: v.id("users"), sourceId: v.id("sources"), proposals: v.array(proposal) },
  handler: async (ctx, { candidateId, sourceId, proposals }) => {
    const source = await ctx.db.get(sourceId);
    if (!source || source.candidateId !== candidateId || source.status !== "ingested") throw new ConvexError("not_found");
    const existing = await ctx.db.query("receipts").withIndex("by_source", (q) => q.eq("sourceId", sourceId)).collect();
    let open = existing.filter((r) => r.state === "suggested").length;
    const seen = new Set(existing.map((r) => `${r.inputsHash}|${r.claim}`));
    let created = 0;
    let skipped = 0;
    for (const item of proposals) {
      const claim = item.claim.trim();
      const ids = [...new Set(item.excerptIds)];
      const found = await Promise.all(ids.map((id) => ctx.db.get(id)));
      const excerpts = found.filter((e): e is NonNullable<typeof e> => e !== null && e.candidateId === candidateId && e.sourceId === sourceId);
      const valid = visibleClaim(claim).length > 0 && claimLength(claim) <= MAX_CLAIM_LENGTH && ids.length > 0 && ids.length <= MAX_EXCERPTS_PER_RECEIPT && excerpts.length === ids.length;
      if (!valid || open >= MAX_OPEN_SUGGESTIONS_PER_SOURCE) { skipped++; continue; }
      const inputsHash = await inputsHashFor(excerpts);
      const key = `${inputsHash}|${claim}`;
      if (seen.has(key)) { skipped++; continue; }
      seen.add(key);
      const now = Date.now();
      await ctx.db.insert("receipts", { candidateId, sourceId, excerptIds: excerpts.map((e) => e._id), version: 1, state: "suggested", claim, viewHash: await viewHashFor(claim, excerpts), inputsHash, validation: null, createdAt: now, updatedAt: now });
      open++;
      created++;
    }
    return { created, skipped };
  },
});

/** What the support check needs: the current claim, its excerpts and the hashes to bind a result to. */
export const getForValidation = internalQuery({
  args: { receiptId: v.id("receipts") },
  handler: async (ctx, { receiptId }) => {
    const row = await ctx.db.get(receiptId);
    if (!row || row.state !== "suggested") return null;
    // A claim with no excerpts has nothing to check, so it can never be validated (the support loop would not run).
    if (row.excerptIds.length < 1 || row.excerptIds.length > MAX_EXCERPTS_PER_RECEIPT) return null;
    const found = await Promise.all(row.excerptIds.map((id) => ctx.db.get(id)));
    const excerpts = found.filter((e): e is NonNullable<typeof e> => e !== null && e.candidateId === row.candidateId && e.sourceId === row.sourceId);
    if (excerpts.length !== row.excerptIds.length) return null;
    const hiddenTerms = await hiddenTermsFor(ctx, row.candidateId);
    return { receiptId: row._id, version: row.version, claim: row.claim, claimHash: claimHash(row.claim), inputsHash: row.inputsHash, hiddenTerms, excerpts: excerpts.map((e) => ({ id: e._id, location: e.location, text: e.text })) };
  },
});

/** Records that the support check passed for exactly this version, claim and set of excerpts; a stale result is refused. */
export const recordValidation = internalMutation({
  args: { receiptId: v.id("receipts"), version: v.number(), claimHash: v.string(), inputsHash: v.string() },
  handler: async (ctx, args) => {
    const row = await ctx.db.get(args.receiptId);
    if (!row || row.state !== "suggested") throw new ConvexError("not_found");
    if (row.version !== args.version || claimHash(row.claim) !== args.claimHash || row.inputsHash !== args.inputsHash) throw new ConvexError("stale_validation");
    if (row.excerptIds.length < 1) throw new ConvexError("no_excerpts");
    const found = await Promise.all(row.excerptIds.map((id) => ctx.db.get(id)));
    const excerpts = found.filter((e): e is NonNullable<typeof e> => e !== null && e.candidateId === row.candidateId && e.sourceId === row.sourceId);
    // A missing excerpt changes the recomputed hash, so one comparison covers changed and vanished excerpts.
    if ((await inputsHashFor(excerpts)) !== row.inputsHash) throw new ConvexError("stale_validation");
    await ctx.db.patch(row._id, { validation: { receiptId: row._id, receiptVersion: row.version, claimHash: args.claimHash, inputsHash: args.inputsHash }, check: undefined, updatedAt: Date.now() });
    return null;
  },
});

export const CHECK_OUTCOMES = ["checking", "unavailable", "unsupported", "masking_refused"] as const;
const checkOutcome = v.union(...CHECK_OUTCOMES.map((status) => v.literal(status)));

/**
 * Records why the support check did not validate this version (or that one is running), for the candidate to see.
 * Only for the version that was checked: a result for an older version is dropped, and it never touches `validation`.
 */
export const recordCheck = internalMutation({
  args: { receiptId: v.id("receipts"), version: v.number(), status: checkOutcome },
  handler: async (ctx, { receiptId, version, status }) => {
    const row = await ctx.db.get(receiptId);
    if (!row || row.state !== "suggested" || row.version !== version || row.validation !== null) return false;
    await ctx.db.patch(receiptId, { check: { version, status, at: Date.now() }, updatedAt: Date.now() });
    return true;
  },
});
