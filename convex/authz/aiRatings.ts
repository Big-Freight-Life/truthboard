import type { PauseReason } from "@truthboard/core";
import { ConvexError } from "convex/values";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import type { Capability } from "./contract";

/**
 * CP1: the AI ratings switch (prototype data.js, requirements.js `showRatings`, judgment.js "AI ratings by state").
 *
 * CONTRACT (published before the implementation):
 *  - `ratingsSwitch(ctx)`: the states with AI ratings on (core `ratingStatesOn`: unknown or conflicting rows are off)
 *    and whether an audit pause is in force (core `pauseInForce`: two or more rows count as paused). Every reader in
 *    convex/authz that serves a rating surface takes this and applies core `showRatings`; no surface decides alone.
 *  - `publicRatingStates(ctx)` (`public.ratingStates`): the same, for the job editor and any page: the list and the
 *    pause flag only, never who changed a state, the note, the reason or the auditor.
 *  - `readRatingStates(ctx)` / `readAiPause(ctx)` (`operator.aiConfig`, area `ratings`): the operator's view, as
 *    operator payloads (state, on, who changed it and when; paused, reason, since, the last audit's date and who
 *    recorded it and when). Audited reads.
 *  - `setStateRatings(ctx, { state, on, note })` (`operator.aiConfig`, area `ratings`): operator-only. Turning a state
 *    on needs a note (who signed off and why) and is refused while ratings are paused; turning it off is always
 *    allowed, with an optional note. An unknown state, or no change, is refused. Each change writes one audit entry.
 *  - `pauseRatings(ctx, capability, reason)`: for JM1, inside its own publish: needs an `operator.aiConfig` capability
 *    for area `judgment`. Sets the one pause (reason and since), audited. Pausing again keeps the first `since`.
 *  - `recordBiasAudit(ctx, { auditor, auditedOn })` (`operator.aiConfig`, area `ratings`): the only way to lift the
 *    pause. Needs who audited and an audit date on or after the day the pause began (core `biasAuditRecord`); refused
 *    when nothing is paused. Audited.
 */

export type PublicRatingStates = { onStates: string[]; paused: boolean };

const notBuilt = (): never => {
  throw new ConvexError("not_built");
};

/** Deny-all until built: no state on, and paused. */
export async function ratingsSwitch(_ctx: QueryCtx): Promise<PublicRatingStates> {
  return { onStates: [], paused: true };
}

export async function publicRatingStates(_ctx: QueryCtx): Promise<PublicRatingStates> {
  return { onStates: [], paused: true };
}

export async function readRatingStates(_ctx: MutationCtx): Promise<never> {
  return notBuilt();
}

export async function readAiPause(_ctx: MutationCtx): Promise<never> {
  return notBuilt();
}

export async function setStateRatings(_ctx: MutationCtx, _input: { state: string; on: boolean; note?: string }): Promise<void> {
  notBuilt();
}

export async function pauseRatings(_ctx: MutationCtx, _capability: Capability, _reason: PauseReason): Promise<void> {
  notBuilt();
}

export async function recordBiasAudit(_ctx: MutationCtx, _input: { auditor: string; auditedOn: string }): Promise<void> {
  notBuilt();
}

