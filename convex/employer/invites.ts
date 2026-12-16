import { v } from "convex/values";
import { mutation, query } from "../_generated/server";
import { requireInviteTallies } from "../authz/employer";
import {
  addSourceLink, createOwnReferral, emailApplicants, ensureInviteLink, readInvite, readOwnReferral, removeSourceLink, setOwnReferrerName,
} from "../authz/invites";

/**
 * I1: a job's invite for its team (spec 6c; prototype invite.js and sources.js). Each function authorizes through
 * convex/authz (`employer.inviteTallies`) in its own transaction and passes the capability to the reader or writer
 * there; nothing here reads a protected table. `origin` is the site origin the page runs on, used only for the link in
 * the composed message it shows back.
 */
export const home = query({
  args: { jobId: v.string(), origin: v.string() },
  handler: async (ctx, { jobId, origin }) => readInvite(ctx, await requireInviteTallies(ctx, jobId, "job"), origin),
});

export const ensure = mutation({
  args: { jobId: v.string() },
  handler: async (ctx, { jobId }) => ensureInviteLink(ctx, await requireInviteTallies(ctx, jobId, "job")),
});

export const addSource = mutation({
  args: { jobId: v.string(), kind: v.string(), label: v.string() },
  handler: async (ctx, { jobId, kind, label }) => addSourceLink(ctx, await requireInviteTallies(ctx, jobId, "job"), kind, label),
});

export const removeSource = mutation({
  args: { jobId: v.string(), linkId: v.string() },
  handler: async (ctx, { jobId, linkId }) => removeSourceLink(ctx, await requireInviteTallies(ctx, jobId, "job"), linkId),
});

export const emailInvites = mutation({
  args: { jobId: v.string(), emails: v.string(), origin: v.string() },
  handler: async (ctx, { jobId, emails, origin }) => emailApplicants(ctx, await requireInviteTallies(ctx, jobId, "job"), emails, origin),
});

export const referral = query({
  args: { jobId: v.string(), origin: v.string() },
  handler: async (ctx, { jobId, origin }) => readOwnReferral(ctx, await requireInviteTallies(ctx, jobId, "ownReferral"), origin),
});

export const getReferral = mutation({
  args: { jobId: v.string() },
  handler: async (ctx, { jobId }) => createOwnReferral(ctx, await requireInviteTallies(ctx, jobId, "ownReferral")),
});

export const setReferrerName = mutation({
  args: { jobId: v.string(), name: v.union(v.string(), v.null()) },
  handler: async (ctx, { jobId, name }) => setOwnReferrerName(ctx, await requireInviteTallies(ctx, jobId, "ownReferral"), name),
});
