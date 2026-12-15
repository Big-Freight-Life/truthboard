import type { PolicyKind } from "@truthboard/core";
import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";

/**
 * RC1: where a policy stands, for the authorization checks (`authorize`, `candidateGate`) and the workspace gate. No
 * authorization of its own and no import of it, so the checks can call it. Reads only.
 */

/** The current version of a policy: the newest published, or `null` before its first. */
export async function currentPolicy(_ctx: QueryCtx, _kind: PolicyKind): Promise<Doc<"policyVersions"> | null> {
  return null; // RC1 contract stub
}

/** Whether this person has accepted the current version of the policy (true while none is published). */
export async function policyAccepted(_ctx: QueryCtx, _userId: Id<"users">, _kind: PolicyKind): Promise<boolean> {
  return true; // RC1 contract stub
}
