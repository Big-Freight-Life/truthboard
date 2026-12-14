import { ConvexError } from "convex/values";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { FORBIDDEN, type Capability } from "./contract";
import { authorize } from "./index";

/**
 * The guard for the candidate domain (convex/candidate). Every public function there must call it first
 * (the import-boundary check enforces that). It returns the signed-in candidate's id from the verified session:
 * candidate functions never accept a candidate id from the browser, and must scope every read and write to
 * the returned id. A denial is the opaque `forbidden` error. The `candidate.self` capability is returned too, for the
 * candidate's own protected rows (settings, blocks, access log, export: `candidateAccount.ts`).
 */
export async function requireCandidate(ctx: QueryCtx | MutationCtx): Promise<{ candidateId: Id<"users">; capability: Capability<"candidate.self"> }> {
  const decision = await authorize(ctx, { op: "candidate.self" });
  if (!decision.allowed) throw new ConvexError(FORBIDDEN);
  return { candidateId: decision.capability.actor.userId, capability: decision.capability };
}
