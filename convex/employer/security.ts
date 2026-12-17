import { v } from "convex/values";
import { mutation, query } from "../_generated/server";
import { readSecurity, saveSecurityPolicy } from "../authz/companySecurity";
import { requireCompanyAdmin } from "../authz/employer";

/** AC1: Settings → Security (Admins only, `employer.companySettings`). */
export const policy = query({
  args: { companyId: v.id("companies") },
  handler: async (ctx, { companyId }) => readSecurity(ctx, await requireCompanyAdmin(ctx, companyId)),
});

export const savePolicy = mutation({
  args: { companyId: v.id("companies"), requireTwoStep: v.boolean(), sessionHours: v.number(), domainOnly: v.boolean() },
  handler: async (ctx, { companyId, ...input }) => saveSecurityPolicy(ctx, await requireCompanyAdmin(ctx, companyId), input),
});
