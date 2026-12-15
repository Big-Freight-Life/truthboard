import {
  PAUSE_REASONS,
  RATING_LOCATIONS,
  biasAuditRecord,
  pauseInForce,
  ratingNote,
  ratingStatesOn,
  showRatings,
  stateRatingsOn,
  type PauseReason,
} from "@truthboard/core";
import { ConvexError } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { FORBIDDEN } from "./contract";
import { operatorFields, operatorRead, requireActor } from "./guards";
import { authorize } from "./index";
import { appendAudit } from "./logs";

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
 *  - `pauseRatings(ctx, reason)`: for JM1, inside its own publish: authorizes the caller itself (`operator.aiConfig`,
 *    area `judgment`). Sets the one pause (reason and since), audited. Pausing again keeps the first `since`.
 *  - `recordBiasAudit(ctx, { auditor, auditedOn })` (`operator.aiConfig`, area `ratings`): the only way to lift the
 *    pause. Needs who audited and an audit date on or after the day the pause began (core `biasAuditRecord`); refused
 *    when nothing is paused. Audited.
 */

export type PublicRatingStates = { onStates: string[]; paused: boolean };

const fail = (code: string): never => {
  throw new ConvexError(code);
};
const LOCATION_CODES: ReadonlySet<string> = new Set(RATING_LOCATIONS.map(([code]) => code));

/**
 * Every row of the states list. One row per state is normal; the cap is far above the 52 locations, and a list that
 * reaches it (only a bug could write that many) counts as no state on: a row past the cap could be an off row.
 */
async function stateRows(ctx: QueryCtx): Promise<{ rows: Doc<"ratingStates">[]; capped: boolean }> {
  const rows = await ctx.db.query("ratingStates").withIndex("by_state").take(1000);
  return { rows, capped: rows.length >= 1000 };
}

/** The pause rows, enough to tell none from one from several (several count as paused). */
async function pauseRows(ctx: QueryCtx): Promise<Doc<"aiPause">[]> {
  return ctx.db.query("aiPause").withIndex("by_creation_time").take(2);
}

/** Writers read every pause row (a bounded few), keep the first and delete the rest, so a duplicate is fixed on write. */
async function pauseRowsForWrite(ctx: MutationCtx): Promise<Doc<"aiPause">[]> {
  return ctx.db.query("aiPause").withIndex("by_creation_time").take(100);
}

/** The states with AI ratings on and whether a pause is in force. Every rating surface's reader starts here. */
export async function ratingsSwitch(ctx: QueryCtx): Promise<PublicRatingStates> {
  const paused = pauseInForce(await pauseRows(ctx));
  const { rows, capped } = await stateRows(ctx);
  return { onStates: capped ? [] : ratingStatesOn(rows), paused };
}

/** Whether a job in `code` shows AI ratings (before any candidate's opt-out): core `showRatings` over the switch. */
export function jobRatingsOn(ratings: PublicRatingStates, code: string): boolean {
  return showRatings(stateRatingsOn(ratings.onStates, false, code), ratings.paused, false);
}

export async function publicRatingStates(ctx: QueryCtx): Promise<PublicRatingStates> {
  const decision = await authorize(ctx, { op: "public.ratingStates" });
  if (!decision.allowed) throw new ConvexError(FORBIDDEN);
  return ratingsSwitch(ctx);
}

type StateView = { state: string; ratingsOn: boolean; changedBy: Id<"users"> | null; updatedAt: number | null };

/** (operator.aiConfig, ratings) Every location, on or off, with who last changed it and when. Audited. */
export async function readRatingStates(ctx: MutationCtx) {
  return operatorRead(ctx, { op: "operator.aiConfig", area: "ratings" }, async (capability) => {
    const actor = requireActor(capability);
    const { onStates } = await ratingsSwitch(ctx);
    const { rows } = await stateRows(ctx);
    const latest = new Map<string, Doc<"ratingStates">>();
    for (const row of rows) if ((latest.get(row.state)?.changedAt ?? -1) < row.changedAt) latest.set(row.state, row);
    await appendAudit(ctx, { actorId: actor.userId, action: "ratings.read", targetKind: "ratings", targetId: "states" });
    return RATING_LOCATIONS.map(([state]) => {
      const row = latest.get(state);
      const view: StateView = {
        state,
        ratingsOn: onStates.includes(state),
        changedBy: row && row.changedBy !== "system" ? row.changedBy : null,
        updatedAt: row?.changedAt ?? null,
      };
      return operatorFields(capability, view, ["state", "ratingsOn", "changedBy", "updatedAt"]);
    });
  });
}

type PauseView = {
  paused: boolean;
  pauseReason: PauseReason | null;
  pausedSince: number | null;
  auditedOn: number | null;
  auditRecordedAt: number | null;
  auditRecordedBy: Id<"users"> | null;
};

/** (operator.aiConfig, ratings) The pause and the last bias audit recorded: never the auditor's name. Audited. */
export async function readAiPause(ctx: MutationCtx) {
  return operatorRead(ctx, { op: "operator.aiConfig", area: "ratings" }, async (capability) => {
    const actor = requireActor(capability);
    const rows = await pauseRows(ctx);
    // Several rows count as paused, with nothing else known for sure.
    const row = rows.length === 1 ? rows[0]! : null;
    await appendAudit(ctx, { actorId: actor.userId, action: "ratings.read", targetKind: "ratings", targetId: "pause" });
    const view: PauseView = {
      paused: pauseInForce(rows),
      pauseReason: row?.paused ? (row.reason ?? null) : null,
      pausedSince: row?.paused ? (row.pausedSince ?? null) : null,
      auditedOn: row?.auditedOn ?? null,
      auditRecordedAt: row?.auditRecordedAt ?? null,
      auditRecordedBy: row?.auditRecordedBy ?? null,
    };
    return operatorFields(capability, view, ["paused", "pauseReason", "pausedSince", "auditedOn", "auditRecordedAt", "auditRecordedBy"]);
  });
}

/**
 * (operator.aiConfig, ratings) Turn AI ratings on or off in one state. On needs a note and no pause in force; off is
 * always allowed. The note is kept on the row (the latest one per state) and, clipped, in the audit entry's reason,
 * so the history of who turned what on and why stays in the audit log. Duplicate rows for the state are fixed here.
 */
export async function setStateRatings(ctx: MutationCtx, input: { state: string; on: boolean; note?: string }): Promise<void> {
  await operatorRead(ctx, { op: "operator.aiConfig", area: "ratings" }, async (capability) => {
    const actor = requireActor(capability);
    if (!LOCATION_CODES.has(input.state)) return fail("unknown_state");
    const checked = ratingNote(input.note, input.on === true);
    if ("problem" in checked) return fail(checked.problem);
    if (input.on === true && pauseInForce(await pauseRowsForWrite(ctx))) return fail("ratings_paused");
    const rows = await ctx.db.query("ratingStates").withIndex("by_state", (q) => q.eq("state", input.state)).take(100);
    const isOn = ratingStatesOn(rows).includes(input.state);
    if (isOn === (input.on === true)) return fail(isOn ? "already_on" : "already_off");
    const now = Date.now();
    const fields = { on: input.on === true, changedBy: actor.userId, changedAt: now, note: checked.note === "" ? undefined : checked.note };
    const [first, ...rest] = rows;
    if (first) await ctx.db.patch(first._id, fields);
    else await ctx.db.insert("ratingStates", { state: input.state, ...fields });
    for (const extra of rest) await ctx.db.delete(extra._id);
    await appendAudit(ctx, {
      actorId: actor.userId,
      action: input.on === true ? "ratings.state.on" : "ratings.state.off",
      targetKind: "ratingState",
      targetId: input.state,
      ...(checked.note === "" ? {} : { reason: auditText(checked.note) }),
    });
    return null;
  });
}

/**
 * (For JM1) Pause AI ratings everywhere: called inside JM1's own publish of a provider, model, threshold or
 * question-set change, in the same mutation. It authorizes the caller itself (`operator.aiConfig`, area `judgment`,
 * through `operatorRead`), so only an operator changing the judgment model can pause. Pausing again keeps the first
 * pause time, so an audit has to postdate the earliest unaudited change. Audited.
 */
export async function pauseRatings(ctx: MutationCtx, reason: PauseReason): Promise<void> {
  await operatorRead(ctx, { op: "operator.aiConfig", area: "judgment" }, async (capability) => {
    const actor = requireActor(capability);
    if (!(PAUSE_REASONS as readonly string[]).includes(reason)) return fail("invalid_request");
    const rows = await pauseRowsForWrite(ctx);
    const now = Date.now();
    const since = rows.filter((row) => row.paused !== false && typeof row.pausedSince === "number").map((row) => row.pausedSince!);
    const fields = { paused: true, reason, pausedSince: since.length > 0 ? Math.min(...since) : now, pausedBy: actor.userId, updatedAt: now };
    const [first, ...rest] = rows;
    if (first) await ctx.db.patch(first._id, fields);
    else await ctx.db.insert("aiPause", fields);
    for (const extra of rest) await ctx.db.delete(extra._id);
    await appendAudit(ctx, { actorId: actor.userId, action: "ratings.pause", targetKind: "ratings", targetId: "pause", reason });
    return null;
  });
}

/**
 * (operator.aiConfig, ratings) Record a new bias audit: the only way to lift the pause. Needs who audited and an audit
 * date on or after the day the earliest pause began (core `biasAuditRecord`); refused when nothing is paused. The
 * auditor's name is kept on the pause row (the latest audit) and in the audit entry's reason (every audit). Audited.
 */
export async function recordBiasAudit(ctx: MutationCtx, input: { auditor: string; auditedOn: string }): Promise<void> {
  await operatorRead(ctx, { op: "operator.aiConfig", area: "ratings" }, async (capability) => {
    const actor = requireActor(capability);
    const rows = await pauseRowsForWrite(ctx);
    if (!pauseInForce(rows)) return fail("no_audit_pending");
    const since = rows.map((row) => row.pausedSince).filter((at): at is number => typeof at === "number");
    // A pause row with no start (only a bug or a duplicate writes one) can't bound the date: any past day is accepted.
    const now = Date.now();
    const checked = biasAuditRecord(input, { pausedSince: since.length > 0 ? Math.min(...since) : 0, now });
    if ("problem" in checked) return fail(checked.problem);
    const fields = {
      paused: false,
      reason: undefined,
      pausedSince: undefined,
      pausedBy: undefined,
      auditedBy: checked.auditor,
      auditedOn: checked.auditedOn,
      auditRecordedBy: actor.userId,
      auditRecordedAt: now,
      updatedAt: now,
    };
    const [first, ...rest] = rows;
    await ctx.db.patch(first!._id, fields);
    for (const extra of rest) await ctx.db.delete(extra._id);
    const day = new Date(checked.auditedOn).toISOString().slice(0, 10);
    await appendAudit(ctx, { actorId: actor.userId, action: "ratings.audit.recorded", targetKind: "ratings", targetId: "pause", reason: auditText(`${day} ${checked.auditor}`) });
    return null;
  });
}

/** Free text for an audit entry's reason: control characters and runs of whitespace become one space, clipped to fit. */
function auditText(text: string): string {
  return Array.from(text.replace(/[\p{Cc}\s]+/gu, " ").trim()).slice(0, 128).join("");
}

/**
 * (CP1) e2e only (`e2eSeed.pauseRatings`): pauses ratings as JM1's publish will once it exists, without an audit entry
 * (the seed gates refuse anywhere real). The spec then lifts the pause through the page, which is audited.
 */
export async function pauseRatingsForE2e(ctx: MutationCtx): Promise<void> {
  const rows = await pauseRowsForWrite(ctx);
  const now = Date.now();
  const fields = { paused: true, reason: "model" as const, pausedSince: now, pausedBy: "system" as const, updatedAt: now };
  const [first, ...rest] = rows;
  if (first) await ctx.db.patch(first._id, fields);
  else await ctx.db.insert("aiPause", fields);
  for (const extra of rest) await ctx.db.delete(extra._id);
}

/** (CP1) e2e setup and cleanup only (`e2eSeed.clearRatings`): no state on and no pause, as on a new instance. */
export async function clearRatingsForE2e(ctx: MutationCtx): Promise<number> {
  const rows = [...(await ctx.db.query("ratingStates").withIndex("by_state").take(1000)), ...(await pauseRowsForWrite(ctx))];
  for (const row of rows) await ctx.db.delete(row._id);
  return rows.length;
}
