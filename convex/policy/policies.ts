import { v } from "convex/values";
import { mutation, query } from "../_generated/server";
import { acceptPolicy, ownPolicyStatus, ownPrivacyRecords, publicPolicies, publishPolicy, recordGpc as recordGpcAuthz } from "../authz/policies";

/**
 * RC1: policy versions and re-consent (prototype claims.js). Each function hands the request to convex/authz, which
 * authorizes it, reads or writes the protected tables and audits the change in the same transaction. Nothing here
 * reads a protected table.
 */

/** The current version of each policy. Anyone, signed in or not. */
export const current = query({ args: {}, handler: (ctx) => publicPolicies(ctx) });

/** The operator publishes a new version (Operator → Instance → Policies). */
export const publish = mutation({
  args: { kind: v.string(), version: v.string(), summary: v.string(), effective: v.string() },
  handler: (ctx, input) => publishPolicy(ctx, input),
});

/** The caller's own policy: its current version and whether they still have to accept it. */
export const status = query({ args: {}, handler: (ctx) => ownPolicyStatus(ctx) });

/** Accept the version the page showed. */
export const accept = mutation({
  args: { kind: v.string(), version: v.string() },
  handler: (ctx, input) => acceptPolicy(ctx, input),
});

/** The browser sent a Global Privacy Control signal: recorded once on the account. */
export const recordGpc = mutation({ args: {}, handler: (ctx) => recordGpcAuthz(ctx) });

/** The caller's acceptances and GPC record (candidate Activity). */
export const records = query({ args: {}, handler: (ctx) => ownPrivacyRecords(ctx) });
