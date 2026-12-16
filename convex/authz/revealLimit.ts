import { centralDay, effectiveRevealLimit, nextCentralMidnight, revealAllowance, revealUsageCutoff, type RevealAllowance, type RevealLimitKind } from "@truthboard/core";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

/**
 * B1: the reveal safety limit (spec 2b, 6.5). At most 100 reveals per company per U.S. Central day, or a lower operator
 * quota until spec 13a item 2 is decided (core `effectiveRevealLimit`). R2's reveal calls `takeRevealAllowance` inside
 * the transaction that writes the grant, the access log entry and the outbox row, so the check and the count commit
 * together or not at all: a reveal that fails later counts nothing. Two reveals at once both read and write the day's
 * row, so Convex's OCC retries one, which then sees the other's count. A refusal writes nothing and says when reveals
 * open again; there is no way to buy or raise the limit. This file is the only reader and writer of `revealUsage`.
 *
 * These checks count reveals only. R2 still checks everything else (the company is approved, the person may reveal,
 * the candidate is visible) before calling, and the limit applies to every company the same way.
 */

/** Today's rows for a company: one, unless a past write left two, which count together. */
async function todayRows(ctx: QueryCtx, companyId: Id<"companies">, day: string): Promise<Doc<"revealUsage">[]> {
  return ctx.db.query("revealUsage").withIndex("by_company_day", (q) => q.eq("companyId", companyId).eq("day", day)).take(10);
}

const usedOf = (rows: Doc<"revealUsage">[]) => rows.reduce((sum, row) => sum + row.used, 0);

/** Check one more reveal for this company today and, if it fits, count it. A missing company is refused. */
export async function takeRevealAllowance(ctx: MutationCtx, companyId: Id<"companies">, at: number = Date.now()): Promise<RevealAllowance> {
  const company = await ctx.db.get(companyId);
  if (!company) return { allowed: false, limit: 0, kind: "quota", reopensAt: nextCentralMidnight(at) };
  const day = centralDay(at);
  const rows = await todayRows(ctx, companyId, day);
  const allowance = revealAllowance(usedOf(rows), company.revealQuota, at);
  if (!allowance.allowed) return allowance;
  const [first, ...extra] = rows;
  if (first) {
    await ctx.db.patch(first._id, { used: allowance.used, updatedAt: at });
    for (const row of extra) await ctx.db.delete(row._id);
  } else {
    await ctx.db.insert("revealUsage", { companyId, day, used: allowance.used, updatedAt: at });
  }
  return allowance;
}

/** Whether the company has reached today's limit, without counting anything: for the notice. `null` until it does. */
export async function revealLimitReached(ctx: QueryCtx, companyId: Id<"companies">, at: number = Date.now()): Promise<{ kind: RevealLimitKind; reopensAt: number } | null> {
  const company = await ctx.db.get(companyId);
  const { limit, kind } = effectiveRevealLimit(company ? company.revealQuota : 0);
  if (company && usedOf(await todayRows(ctx, companyId, centralDay(at))) < limit) return null;
  return { kind: company ? kind : "quota", reopensAt: nextCentralMidnight(at) };
}

/** (JOB1 retention) Rows deleted per step of `reveal-usage.prune`. */
export const REVEAL_USAGE_PRUNE_BATCH = 200;

/**
 * (JOB1 retention, the `reveal-usage.prune` job) Deletes one bounded batch of reveal counts for Central days before
 * `revealUsageCutoff(now)`, oldest first, for every company. Today's row is never touched, so no limit decision changes.
 */
export async function pruneRevealUsage(ctx: MutationCtx, { now }: { now: number }): Promise<{ deleted: number; more: boolean }> {
  const cutoff = revealUsageCutoff(now);
  // A malformed cutoff is "", before every day: nothing is deleted.
  const rows = await ctx.db.query("revealUsage").withIndex("by_day", (q) => q.lt("day", cutoff)).take(REVEAL_USAGE_PRUNE_BATCH);
  for (const row of rows) await ctx.db.delete(row._id);
  return { deleted: rows.length, more: rows.length === REVEAL_USAGE_PRUNE_BATCH };
}
