import { query } from "../_generated/server";
import { requireCandidate } from "../authz/candidate";
import { exportProtected } from "../authz/candidateAccount";

/**
 * C4: everything Truthboard holds about the signed-in candidate, and nothing about anyone else (spec 8): the protected
 * part from authz plus the candidate-owned tables. Self-access: works while hidden or blocked. Stored originals are
 * listed by name, size and hash; their bytes are not served (no stored file is ever served yet).
 */
export const EXPORT_FORMAT = "truthboard-export-1";

export const exportData = query({
  args: {},
  handler: async (ctx) => {
    const { candidateId, capability } = await requireCandidate(ctx);
    const sources = (await ctx.db.query("sources").withIndex("by_candidate", (q) => q.eq("candidateId", candidateId)).collect()).map((s) => ({
      id: s._id, kind: s.kind, status: s.status, url: s.url ?? null, originalName: s.originalName ?? null, documentType: s.documentType ?? null,
      byteSize: s.byteSize ?? null, contentHash: s.contentHash ?? null, snapshotHash: s.snapshotHash ?? null, failureMessage: s.failureMessage ?? null, createdAt: s.createdAt,
    }));
    const excerpts = (await ctx.db.query("excerpts").withIndex("by_candidate", (q) => q.eq("candidateId", candidateId)).collect()).map((e) => ({
      id: e._id, sourceId: e.sourceId, text: e.text, location: e.location, dateCandidates: e.dateCandidates, effectiveDate: e.effectiveDate, createdAt: e.createdAt,
    }));
    const receipts = (await ctx.db.query("receipts").withIndex("by_candidate", (q) => q.eq("candidateId", candidateId)).collect()).map((r) => ({
      id: r._id, sourceId: r.sourceId, excerptIds: r.excerptIds, version: r.version, state: r.state, claim: r.claim,
      validated: r.validation !== null, check: r.check ?? null, assessment: r.assessment ?? null, createdAt: r.createdAt, updatedAt: r.updatedAt,
    }));
    const uploads = (await ctx.db.query("uploadTickets").withIndex("by_candidate", (q) => q.eq("candidateId", candidateId)).collect()).map((u) => ({
      createdAt: u.createdAt, expiresAt: u.expiresAt, consumedAt: u.consumedAt ?? null,
    }));
    const requests = (await ctx.db.query("candidateRequests").withIndex("by_candidate", (q) => q.eq("candidateId", candidateId)).collect()).map((r) => ({
      id: r._id, type: r.type, receiptId: r.receiptId ?? null, detail: r.detail, status: r.status, createdAt: r.createdAt,
    }));
    const notifications = (await ctx.db.query("notificationPrefs").withIndex("by_candidate", (q) => q.eq("candidateId", candidateId)).unique())?.prefs ?? null;
    return { format: EXPORT_FORMAT, exportedAt: Date.now(), ...(await exportProtected(ctx, capability)), sources, excerpts, receipts, uploads, requests, notifications };
  },
});
