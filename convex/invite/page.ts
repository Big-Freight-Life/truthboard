import { v } from "convex/values";
import { mutation, query } from "../_generated/server";
import { countInviteOpen, readInvitePage, readInviteReferrer } from "../authz/invites";

/**
 * I1: the public invite page (spec 6c; prototype `invitePage`), through convex/authz (`public.invite`). Anyone, signed
 * in or not. An unknown code, a draft or closed job, or a company that isn't approved opens nothing.
 */
export const page = query({ args: { code: v.string() }, handler: (ctx, { code }) => readInvitePage(ctx, code) });

/** "Show who referred me": the referrer's chosen name, only if they opted in. */
export const referrer = query({ args: { code: v.string() }, handler: (ctx, { code }) => readInviteReferrer(ctx, code) });

/**
 * Counts a visit, once per link per browser (`browser`: the web server's httpOnly browser id). Only with `secret`, the
 * server-only `INVITE_OPEN_SECRET` the web server's invite action passes; otherwise nothing counts. Returns nothing.
 */
export const countOpen = mutation({
  args: { code: v.string(), browser: v.string(), secret: v.string() },
  handler: async (ctx, { code, browser, secret }) => {
    await countInviteOpen(ctx, code, browser, secret);
  },
});
