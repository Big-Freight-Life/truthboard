import { v } from "convex/values";
import { mutation, query } from "../_generated/server";
import { cancelClosure as cancelClosureAuthz, exportCompany as exportCompanyAuthz, readClosure, scheduleClosure as scheduleClosureAuthz } from "../authz/companySecurity";
import { requireCompanyAdmin } from "../authz/employer";

/** AC1: Settings → Data: the company export and self-serve closure (Admins only, `employer.companySettings`). */
export const exportCompany = mutation({
  args: { companyId: v.id("companies") },
  handler: async (ctx, { companyId }) => exportCompanyAuthz(ctx, await requireCompanyAdmin(ctx, companyId)),
});

export const closure = query({
  args: { companyId: v.id("companies") },
  handler: async (ctx, { companyId }) => readClosure(ctx, await requireCompanyAdmin(ctx, companyId)),
});

export const scheduleClosure = mutation({
  args: { companyId: v.id("companies"), typedName: v.string() },
  handler: async (ctx, { companyId, typedName }) => scheduleClosureAuthz(ctx, await requireCompanyAdmin(ctx, companyId), typedName),
});

export const cancelClosure = mutation({
  args: { companyId: v.id("companies") },
  handler: async (ctx, { companyId }) => cancelClosureAuthz(ctx, await requireCompanyAdmin(ctx, companyId)),
});
