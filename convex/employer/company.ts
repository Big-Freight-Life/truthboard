import { COMPANY_INDUSTRIES, COMPANY_SIZES, HQ_STATES, MAX_COMPANY_FIELD, MAX_REVIEW_REPLY } from "@truthboard/core";
import { v } from "convex/values";
import { mutation, query } from "../_generated/server";
import {
  acceptInvitation as acceptInvitationAuthz,
  cancelInvitation as cancelInvitationAuthz,
  companyHome,
  createCompany,
  inviteTeammate,
  removeMember as removeMemberAuthz,
  replyToReviewer as replyToReviewerAuthz,
  submitForReview as submitForReviewAuthz,
  updateCompanyProfile,
} from "../authz/companies";
import { requireCompanyAdmin, requireCompanySetup } from "../authz/employer";
import { verifiedEmail } from "../identity/verifiedEmail";

/**
 * J1: the recruiter's company page (prototype company.js, "Admin & team"). Each function authorizes in its own
 * transaction through convex/authz and passes the capability to the reader or writer there; nothing here reads a
 * protected table, and no company, user or role ever comes from the browser except the company id the Admin acts on,
 * which `authorize` checks against their membership.
 */
const profile = { name: v.string(), domain: v.string(), website: v.string(), industry: v.string(), size: v.string(), city: v.string(), state: v.string() };

export const home = query({ args: {}, handler: (ctx) => companyHome(ctx) });

export const create = mutation({
  args: profile,
  handler: async (ctx, input) => createCompany(ctx, await requireCompanySetup(ctx), input, await verifiedEmail(ctx)),
});

export const acceptInvitation = mutation({
  args: { invitationId: v.string() },
  handler: async (ctx, { invitationId }) => acceptInvitationAuthz(ctx, await requireCompanySetup(ctx), invitationId, await verifiedEmail(ctx)),
});

export const updateProfile = mutation({
  args: { companyId: v.id("companies"), ...profile },
  handler: async (ctx, { companyId, ...input }) => updateCompanyProfile(ctx, await requireCompanyAdmin(ctx, companyId), input, await verifiedEmail(ctx)),
});

export const submitForReview = mutation({
  args: { companyId: v.id("companies") },
  handler: async (ctx, { companyId }) => submitForReviewAuthz(ctx, await requireCompanyAdmin(ctx, companyId)),
});

export const replyToReviewer = mutation({
  args: { companyId: v.id("companies"), text: v.string() },
  handler: async (ctx, { companyId, text }) => replyToReviewerAuthz(ctx, await requireCompanyAdmin(ctx, companyId), text),
});

export const invite = mutation({
  args: {
    companyId: v.id("companies"),
    email: v.string(),
    role: v.union(v.literal("admin"), v.literal("recruiter"), v.literal("hiring_manager")),
    jobIds: v.array(v.string()),
  },
  handler: async (ctx, { companyId, ...input }) => inviteTeammate(ctx, await requireCompanyAdmin(ctx, companyId), input),
});

export const cancelInvitation = mutation({
  args: { companyId: v.id("companies"), invitationId: v.string() },
  handler: async (ctx, { companyId, invitationId }) => cancelInvitationAuthz(ctx, await requireCompanyAdmin(ctx, companyId), invitationId),
});

export const removeMember = mutation({
  args: { companyId: v.id("companies"), membershipId: v.string() },
  handler: async (ctx, { companyId, membershipId }) => removeMemberAuthz(ctx, await requireCompanyAdmin(ctx, companyId), membershipId),
});

/** The company form's choices, from core: the page never keeps its own copy of the lists the server checks against. */
export const formOptions = query({
  args: {},
  handler: () => ({ industries: [...COMPANY_INDUSTRIES], sizes: [...COMPANY_SIZES], states: HQ_STATES.map(([code, name]) => ({ code, name })), maxField: MAX_COMPANY_FIELD, maxReply: MAX_REVIEW_REPLY }),
});
