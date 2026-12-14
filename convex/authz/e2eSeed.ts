import { claimHash } from "@truthboard/core";
import { v } from "convex/values";
import type { Id } from "../_generated/dataModel";
import { internalMutation } from "../_generated/server";
import { inputsHashFor, viewHashFor } from "../candidate/hashes";

/**
 * Test fixtures for the end-to-end suite only: an internal mutation (no browser can call it; only the Convex CLI with
 * admin rights can), and it refuses to run unless the deployment explicitly opts in with TRUTHBOARD_E2E_SEED=1 and is
 * not beside a production issuer. It stands in for the receipt proposer (T1) so the candidate UI can be exercised.
 */
const STAND_IN_ISSUER = "https://stand-in.truthboard.invalid";

const TEXTS = [
  "Built a retrieval pipeline that cut answer latency from 4s to 1.2s.",
  "Wrote an evaluation harness covering 300 labelled questions.",
  "Reduced hallucinated citations by adding a source-grounding check.",
  "Shipped the feature behind a flag and monitored error rates for a week.",
];

export function isLoopbackUrl(value: string | undefined): boolean {
  if (!value) return false;
  try {
    const host = new URL(value).hostname;
    return host === "127.0.0.1" || host === "localhost" || host === "[::1]";
  } catch { return false; }
}

export const seedCandidate = internalMutation({
  args: { subject: v.string(), scenario: v.union(v.literal("default"), v.literal("full"), v.literal("empty")) },
  handler: async (ctx, { subject, scenario }) => {
    const issuer = process.env.CLERK_JWT_ISSUER_DOMAIN;
    if (process.env.TRUTHBOARD_E2E_SEED !== "1") throw new Error("e2e seeding is not enabled on this deployment");
    // Fail closed: only a local deployment (loopback cloud URL) whose issuer is absent or the stand-in one may be seeded.
    if (issuer && issuer !== STAND_IN_ISSUER) throw new Error("refusing to seed beside a real issuer");
    if (!isLoopbackUrl(process.env.CONVEX_CLOUD_URL)) throw new Error("refusing to seed a non-local deployment");
    const tokenIdentifier = `${STAND_IN_ISSUER}|${subject}`;
    let user = await ctx.db.query("users").withIndex("by_token", (q) => q.eq("tokenIdentifier", tokenIdentifier)).unique();
    const userId = user?._id ?? (await ctx.db.insert("users", { tokenIdentifier, role: "candidate", createdAt: Date.now() }));
    if (!(await ctx.db.query("candidateSettings").withIndex("by_user", (q) => q.eq("userId", userId)).first())) {
      await ctx.db.insert("candidateSettings", { userId, visible: true, deleted: false });
    }
    // Start clean every time so each test begins from a known state.
    for (const table of ["receipts", "excerpts", "sources"] as const) {
      for (const row of await ctx.db.query(table).withIndex("by_candidate", (q) => q.eq("candidateId", userId)).collect()) await ctx.db.delete(row._id);
    }
    if (scenario === "empty") return { userId, receipts: 0 };
    const now = Date.now();
    const sourceId = await ctx.db.insert("sources", { candidateId: userId, kind: "link", status: "ingested", url: "https://example.test/portfolio", snapshotHash: "seed-snapshot", createdAt: now });
    const excerptIds: Id<"excerpts">[] = [];
    for (let i = 0; i < TEXTS.length; i++) {
      excerptIds.push(await ctx.db.insert("excerpts", { candidateId: userId, sourceId, text: TEXTS[i]!, location: `p${i + 1}`, snapshotHash: `seed-excerpt-${i}`, dateCandidates: [], effectiveDate: null, createdAt: now }));
    }
    const make = async (index: number, state: "suggested" | "approved") => {
      const excerpt = (await ctx.db.get(excerptIds[index % excerptIds.length]!))!;
      const claim = `Seeded claim ${index + 1}: ${TEXTS[index % TEXTS.length]!.slice(0, 40)}`;
      const inputsHash = await inputsHashFor([excerpt]);
      const viewHash = await viewHashFor(claim, [excerpt]);
      const receiptId = await ctx.db.insert("receipts", { candidateId: userId, sourceId, excerptIds: [excerpt._id], version: 1, state, claim, viewHash, inputsHash, validation: null, createdAt: now, updatedAt: now });
      await ctx.db.patch(receiptId, { validation: { receiptId, receiptVersion: 1, claimHash: claimHash(claim), inputsHash } });
    };
    if (scenario === "full") {
      for (let i = 0; i < 12; i++) await make(i, "approved");
      await make(12, "suggested");
      return { userId, receipts: 13 };
    }
    await make(0, "approved");
    for (let i = 1; i <= 3; i++) await make(i, "suggested");
    return { userId, receipts: 4 };
  },
});
