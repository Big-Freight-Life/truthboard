import { CONSENT_POINTS, CONSENT_VERSION, claimHash, companyNameKey } from "@truthboard/core";
import { v } from "convex/values";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { internalMutation } from "../_generated/server";
import { inputsHashFor, viewHashFor } from "../candidate/hashes";
import { assertStandInAllowed, realIssuerConfigured, STAND_IN_ISSUER } from "../identity/authProviders";
import { findLink } from "../identity/resolveSession";
import { appendAccess } from "./logs";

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

/**
 * C4 account state, reset on every seed: blocks, requests, notification choices and consent history removed. An
 * onboarded candidate gets a profile, the current consent with every point on and rights attested; a new one (the
 * `new` scenario) has none of them, so the app sends them to onboarding.
 */
async function resetAccount(ctx: MutationCtx, userId: Id<"users">, onboarded: boolean) {
  for (const row of await ctx.db.query("notificationPrefs").withIndex("by_user", (q) => q.eq("userId", userId)).collect()) await ctx.db.delete(row._id);
  for (const table of ["blocks", "consentHistory", "candidateRequests"] as const) {
    for (const row of await ctx.db.query(table).withIndex("by_candidate", (q) => q.eq("candidateId", userId)).collect()) await ctx.db.delete(row._id);
  }
  for (const row of await ctx.db.query("nameBlocks").withIndex("by_candidate_key", (q) => q.eq("candidateId", userId)).collect()) await ctx.db.delete(row._id);
  for (const row of await ctx.db.query("candidateProfiles").withIndex("by_user", (q) => q.eq("userId", userId)).collect()) await ctx.db.delete(row._id);
  const settings = await ctx.db.query("candidateSettings").withIndex("by_user", (q) => q.eq("userId", userId)).first();
  const now = Date.now();
  const account = onboarded
    ? { consent: { version: CONSENT_VERSION, acceptedAt: now, points: Object.fromEntries(CONSENT_POINTS.map((p) => [p, true])) as Record<(typeof CONSENT_POINTS)[number], boolean> }, rightsAttestedAt: now }
    : { consent: undefined, rightsAttestedAt: undefined };
  if (settings) await ctx.db.patch(settings._id, { visible: true, deleted: false, ...account });
  else await ctx.db.insert("candidateSettings", { userId, visible: true, deleted: false, ...account });
  if (onboarded) {
    await ctx.db.insert("candidateProfiles", { userId, name: "Sam Rivera", linkedinUrl: "https://www.linkedin.com/in/sam-rivera", bio: "Builds evaluation tooling.", updatedAt: now });
  }
}

const SEED_COMPANY = "Northwind Analytics";

/** An access-log entry from a seeded company, so the activity page has a company to show and block. */
async function seedAccess(ctx: MutationCtx, candidateId: Id<"users">) {
  // (SC1) Through C4's name-key index, not a scan of every company.
  const sameKey = await ctx.db.query("companies").withIndex("by_name_key", (q) => q.eq("nameKey", companyNameKey(SEED_COMPANY))).collect();
  const existing = sameKey.find((c) => c.name === SEED_COMPANY);
  const companyId = existing?._id ?? (await ctx.db.insert("companies", { name: SEED_COMPANY, nameKey: companyNameKey(SEED_COMPANY), website: "https://northwind.example", domainVerified: true, status: "approved", revealQuota: 5 }));
  const actorId = await ctx.db.insert("users", { role: "recruiter", createdAt: Date.now() });
  await appendAccess(ctx, { candidateId, actorId, companyId, kind: "evidence-read" });
}

export const seedCandidate = internalMutation({
  args: { subject: v.string(), scenario: v.union(v.literal("default"), v.literal("full"), v.literal("empty"), v.literal("new"), v.literal("activity")) },
  handler: async (ctx, { subject, scenario }) => {
    if (process.env.TRUTHBOARD_E2E_SEED !== "1") throw new Error("e2e seeding is not enabled on this deployment");
    // Fail closed: only a local deployment (loopback cloud URL) with no real issuer, where the stand-in is allowed.
    if (realIssuerConfigured(process.env)) throw new Error("refusing to seed beside a real issuer");
    assertStandInAllowed(process.env);
    if (!isLoopbackUrl(process.env.CONVEX_CLOUD_URL)) throw new Error("refusing to seed a non-local deployment");
    const userId = await seededUser(ctx, subject);
    await resetAccount(ctx, userId, scenario !== "new");
    // Start clean every time so each test begins from a known state.
    for (const table of ["receipts", "excerpts", "sources"] as const) {
      for (const row of await ctx.db.query(table).withIndex("by_candidate", (q) => q.eq("candidateId", userId)).collect()) await ctx.db.delete(row._id);
    }
    if (scenario === "activity") await seedAccess(ctx, userId);
    if (scenario === "empty" || scenario === "new" || scenario === "activity") return { userId, receipts: 0 };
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
