import { v } from "convex/values";
import { mutation, query } from "../_generated/server";
import { requireCandidate } from "../authz/candidate";
import { readOwnInvites, setInviteSharing, setShowReferrer, startInvite } from "../authz/invites";

/**
 * I1: the candidate's side of an employer invite (spec 6c; prototype invite.js): start from an invite page, then share
 * approved work with that job or stop sharing. Authorized as `candidate.self`; the rows live in convex/authz.
 */
export const start = mutation({ args: { code: v.string() }, handler: async (ctx, { code }) => startInvite(ctx, (await requireCandidate(ctx)).capability, code) });

export const list = query({ args: {}, handler: async (ctx) => readOwnInvites(ctx, (await requireCandidate(ctx)).capability) });

export const share = mutation({
  args: { inviteId: v.string(), share: v.boolean() },
  handler: async (ctx, { inviteId, share }) => setInviteSharing(ctx, (await requireCandidate(ctx)).capability, inviteId, share),
});

export const showReferrer = mutation({
  args: { inviteId: v.string(), show: v.boolean() },
  handler: async (ctx, { inviteId, show }) => setShowReferrer(ctx, (await requireCandidate(ctx)).capability, inviteId, show),
});
