import { claimHash } from "@truthboard/core";
import { v } from "convex/values";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { internalMutation } from "../_generated/server";
import { inputsHashFor, viewHashFor } from "../candidate/hashes";
import { assertStandInAllowed, realIssuerConfigured, STAND_IN_ISSUER } from "../identity/authProviders";
import { findLink } from "../identity/resolveSession";

/**
 * Test fixtures for the end-to-end suite only: an internal mutation (no browser can call it; only the Convex CLI with
 * admin rights can), and it refuses to run unless the deployment explicitly opts in with TRUTHBOARD_E2E_SEED=1 and is
 * not beside a real identity provider's issuer. It stands in for the receipt proposer (T1) so the candidate UI can be
 * exercised. The seeded candidate is a stand-in identity like any other: found or created through its `identities` link
 * (provider "stand-in" and the subject), exactly as the session resolves it.
 */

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

/** The stand-in user for this subject: the one its identity link names, or a new candidate with a new link. */
async function seededUser(ctx: MutationCtx, subject: string): Promise<Id<"users">> {
  const link = await findLink(ctx, "stand-in", subject);
  if (link) {
    if (!(await ctx.db.get(link.userId))) throw new Error("the seeded identity has no user; reset the local deployment");
    return link.userId;
  }
  const now = Date.now();
  const userId = await ctx.db.insert("users", { role: "candidate", createdAt: now });
  await ctx.db.insert("identities", { provider: "stand-in", subject, tokenIdentifier: `${STAND_IN_ISSUER}|${subject}`, userId, createdAt: now });
  return userId;
}

export const seedCandidate = internalMutation({
  args: { subject: v.string(), scenario: v.union(v.literal("default"), v.literal("full"), v.literal("empty")) },
  handler: async (ctx, { subject, scenario }) => {
    if (process.env.TRUTHBOARD_E2E_SEED !== "1") throw new Error("e2e seeding is not enabled on this deployment");
    // Fail closed: only a local deployment (loopback cloud URL) with no real issuer, where the stand-in is allowed.
    if (realIssuerConfigured(process.env)) throw new Error("refusing to seed beside a real issuer");
    assertStandInAllowed(process.env);
    if (!isLoopbackUrl(process.env.CONVEX_CLOUD_URL)) throw new Error("refusing to seed a non-local deployment");
    const userId = await seededUser(ctx, subject);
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
