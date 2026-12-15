import { type RevealAllowance } from "@truthboard/core";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

/**
 * B1: the reveal safety limit (spec 2b, 6.5). R2's reveal calls `takeRevealAllowance` inside the transaction that
 * writes the grant, so the check and the count commit together or not at all.
 */

/** Check one more reveal for this company today and, if it fits, count it. Contract stub: refuses until B1 lands. */
export async function takeRevealAllowance(_ctx: MutationCtx, _companyId: Id<"companies">, at: number = Date.now()): Promise<RevealAllowance> {
  return { allowed: false, limit: 0, kind: "safety", reopensAt: at };
}

/** Whether the company has reached today's limit, without counting anything: for the notice. Contract stub. */
export async function revealLimitReached(_ctx: QueryCtx, _companyId: Id<"companies">, at: number = Date.now()): Promise<{ kind: "safety" | "quota"; reopensAt: number } | null> {
  return { kind: "safety", reopensAt: at };
}
