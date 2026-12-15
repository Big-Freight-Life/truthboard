import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";

/**
 * (E1, spec 6h) The company's own audit log: one entry per change, shown to its Admins on the Audit log tab. A leaf
 * module (it imports only generated types), so the company, team, domain, instance and operator writers can add to it
 * without importing the settings module and the cycle that would bring.
 */
export type CompanyAuditArea = Doc<"companyAudit">["area"];
export type CompanyAuditChange = { field: string; from: string; to: string };
export type CompanyAuditEntry = { companyId: Id<"companies">; actorId?: Id<"users">; area: CompanyAuditArea; action: string; changes?: CompanyAuditChange[] };

/**
 * Adds one entry to the company's audit log, inside the caller's mutation. Called by the settings writers (companySettings.ts) and by
 * the company, team, domain, instance and operator writers (companies.ts, instance.ts, operatorCompanies.ts), always next to their auditLog
 * entry. Callers pass only what changed: a save that changes nothing doesn't call it.
 */
export async function appendCompanyAudit(ctx: MutationCtx, entry: CompanyAuditEntry): Promise<void> {
  await ctx.db.insert("companyAudit", {
    companyId: entry.companyId,
    at: Date.now(),
    ...(entry.actorId ? { actorId: entry.actorId } : {}),
    area: entry.area,
    action: entry.action,
    ...(entry.changes && entry.changes.length > 0 ? { changes: entry.changes } : {}),
  });
}
