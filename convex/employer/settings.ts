import { v } from "convex/values";
import { mutation, query } from "../_generated/server";
import {
  readCompanyAudit,
  readRolesMatrix,
  resetTemplate as resetTemplateAuthz,
  saveApprovals as saveApprovalsAuthz,
  saveDefaults as saveDefaultsAuthz,
  saveTemplate as saveTemplateAuthz,
  settingsHome,
} from "../authz/companySettings";
import { requireCompanyAdmin } from "../authz/employer";

/**
 * E1: company settings (prototype settings.js). Each function authorizes in its own transaction through convex/authz
 * (`employer.companySettings`, Admins only) and passes the capability to the reader or writer there. A non-Admin is
 * refused by the server with the opaque `forbidden` error; hiding the page is only a convenience.
 */
export const home = query({ args: {}, handler: (ctx) => settingsHome(ctx) });

export const rolesMatrix = query({
  args: { companyId: v.id("companies") },
  handler: async (ctx, { companyId }) => readRolesMatrix(await requireCompanyAdmin(ctx, companyId)),
});

export const audit = query({
  args: { companyId: v.id("companies") },
  handler: async (ctx, { companyId }) => readCompanyAudit(ctx, await requireCompanyAdmin(ctx, companyId)),
});

export const saveApprovals = mutation({
  args: { companyId: v.id("companies"), approver: v.string(), secondOk: v.boolean() },
  handler: async (ctx, { companyId, ...input }) => saveApprovalsAuthz(ctx, await requireCompanyAdmin(ctx, companyId), input),
});

export const saveTemplate = mutation({
  args: { companyId: v.id("companies"), kind: v.string(), subject: v.string(), intro: v.string() },
  handler: async (ctx, { companyId, kind, ...input }) => saveTemplateAuthz(ctx, await requireCompanyAdmin(ctx, companyId), kind, input),
});

export const resetTemplate = mutation({
  args: { companyId: v.id("companies"), kind: v.string() },
  handler: async (ctx, { companyId, kind }) => resetTemplateAuthz(ctx, await requireCompanyAdmin(ctx, companyId), kind),
});

export const saveDefaults = mutation({
  args: { companyId: v.id("companies"), minSamples: v.number(), timeZone: v.string() },
  handler: async (ctx, { companyId, ...input }) => saveDefaultsAuthz(ctx, await requireCompanyAdmin(ctx, companyId), input),
});
