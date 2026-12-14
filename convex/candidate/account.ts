import { v } from "convex/values";
import { mutation, query } from "../_generated/server";
import { requireCandidate } from "../authz/candidate";
import { readAccount, readOwnConsentHistory, writeConsent, writeProfile, writeRightsAttestation } from "../authz/candidateAccount";

/**
 * C4 onboarding and account (spec 5 steps 1-3). The rules live in core (`consent.ts`) and the protected rows in
 * `authz/candidateAccount.ts`; these entry points only guard and forward the signed-in candidate's capability.
 */
const points = v.object({ age: v.boolean(), score: v.boolean(), reveal: v.boolean(), human: v.boolean() });

export const status = query({
  args: {},
  handler: async (ctx) => {
    const { capability } = await requireCandidate(ctx);
    return readAccount(ctx, capability);
  },
});

export const saveProfile = mutation({
  args: { name: v.string(), linkedinUrl: v.string(), bio: v.string() },
  handler: async (ctx, input) => {
    const { capability } = await requireCandidate(ctx);
    await writeProfile(ctx, capability, input);
  },
});

export const saveConsent = mutation({
  args: { version: v.string(), points },
  handler: async (ctx, input) => {
    const { capability } = await requireCandidate(ctx);
    return writeConsent(ctx, capability, input);
  },
});

export const attestRights = mutation({
  args: { confirmed: v.literal(true) },
  handler: async (ctx) => {
    const { capability } = await requireCandidate(ctx);
    await writeRightsAttestation(ctx, capability);
  },
});

export const consentHistory = query({
  args: {},
  handler: async (ctx) => {
    const { capability } = await requireCandidate(ctx);
    return readOwnConsentHistory(ctx, capability);
  },
});
