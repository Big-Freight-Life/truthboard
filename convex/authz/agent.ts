import { type AssistantConfig, type AssistantGeneral, type AssistantKey, type GatherSettings } from "@truthboard/core";
import { ConvexError } from "convex/values";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

/**
 * AG1: the Agent's configuration (prototype judgment.js, `#/operator/agent`).
 *
 * CONTRACT (published before the implementation). Every function below that takes an operator's request is
 * operator-only (`operator.agentConfig`, through `operatorRead`) and writes its audit entry in the same transaction.
 * The locked rules, the locked tools ("Publish or apply changes" off; evidence gathering's egress read on) and the
 * locked guardrails (person wording, protected characteristics and proxies, uncited statistics, identity leak) live in
 * code (core agent-config): no function takes, stores or returns them as editable values, so no API can change them.
 * No function takes, reads, stores or returns a key or secret, and no assistant applies a change: every output is a
 * draft a person accepts (AG2, C2).
 *
 *  - Reads (each audited, `agent.read`):
 *    - `readAssistant(ctx, { assistant })`: the assistant's live version and whether a draft differs from it; its
 *      General settings; the live and draft configuration (switches, model, instructions); every version (newest
 *      first, v1 the shipped defaults); its tests (starters from code first, then the operator's) with each quality's
 *      simulated result over the draft; and the run's totals.
 *    - `readAssistantVersion(ctx, { assistant, version })`: one version's configuration, for Compare.
 *    - `readGather(ctx)`: evidence gathering's source switches and limits.
 *    - `readMasking(ctx)`: the exact masked state the judgment model sees, built by the shared state builder
 *      (packages/judgment) from a labelled synthetic example. Hidden-term counts and held items: TODO(UP1), once
 *      hidden terms are stored and the masking check holds items.
 *    - `readRuns(ctx)`: the latest assistant runs (counts, masked, no candidate id). Nothing writes runs yet: TODO(C2,
 *      UP1, AG2).
 *    - `tryOutput(ctx, { assistant, text })`: checks one output against the live guardrails and returns whether it's
 *      blocked, by which guardrail, and the output masked. Nothing is recorded or sent; the audit entry has no text.
 *  - General, saved straight away, not versioned, no ratings pause (each audited, `agent.general`):
 *    - `setGeneral(ctx, { assistant, on, checks, reviewMonths })`: core `checkGeneral`. The criteria assistant's age
 *      and pay checks can't be turned off: they are never stored.
 *    - `setGather(ctx, { sources, limits })`: core `checkGatherSettings`. C2/UP1 enforce them on every fetch.
 *  - The draft (each audited, `agent.draft`): one per assistant, started from the live configuration on the first edit.
 *    - `saveInstructions(ctx, { assistant, text })`: core `checkInstructions` (no person or protected wording, links
 *      or emails; at most 1,500 characters).
 *    - `saveKnowledge(ctx, { assistant, knowledge })`, `saveTools(ctx, { assistant, tools })`,
 *      `saveGuards(ctx, { assistant, guards })`: switches; locked and unknown keys are dropped.
 *    - `saveModel(ctx, { assistant, id, temperature, maxLen })`: core `checkAssistantModel`.
 *    - `discardDraft(ctx, { assistant })`: back to the live version; refused when there is no draft change.
 *  - Tests (each audited, `agent.test`): `addTest(ctx, { assistant, name, input, expect })` (core `checkTest`; at most
 *    `OWN_TESTS_MAX`) and `removeTest(ctx, { assistant, testId })`. Starters live in code and can't be removed.
 *  - Versions (each audited, `agent.publish`):
 *    - `publishAssistant(ctx, { assistant, note })`: needs a draft that differs from the live version, a change note,
 *      and every test passing (starters and the operator's), re-run here on the server with the simulated assistant,
 *      never a client's result. The draft becomes version live + 1 with its tests and note. A model change in the
 *      evidence gathering or criteria assistant pauses AI ratings (CP1 `pauseRatings`, reason `assistant_model`) in
 *      the same mutation.
 *    - `rollbackAssistant(ctx, { assistant, version })`: publishes an earlier version's configuration again as a new
 *      version (note "Rolled back to vN."), and the draft is dropped. Pauses ratings on a model change, as publishing.
 *  - In force, server-internal (no capability; for C2, UP1 and AG2):
 *    - `assistantInForce(ctx, assistant)`: the live version, its configuration and General settings, re-checked with
 *      the same rules as an edit. Anything that fails is `{ ok: false }`, never a fallback: the caller must stop.
 *    - `gatherInForce(ctx)`: the source switches and limits, re-checked the same way.
 */

export type AssistantInForce =
  | { ok: true; version: number; config: AssistantConfig; general: AssistantGeneral }
  | { ok: false; problem: string };
export type GatherInForce = { ok: true; settings: GatherSettings } | { ok: false; problem: string };

const notBuilt = (..._args: unknown[]): never => {
  throw new ConvexError("not_built");
};

// ---------- in force ----------

export async function assistantInForce(ctx: QueryCtx, assistant: AssistantKey): Promise<AssistantInForce> {
  return notBuilt(ctx, assistant);
}
export async function gatherInForce(ctx: QueryCtx): Promise<GatherInForce> {
  return notBuilt(ctx);
}

// ---------- the operator's reads ----------

export async function readAssistant(ctx: MutationCtx, input: { assistant: string }) {
  return notBuilt(ctx, input);
}
export async function readAssistantVersion(ctx: MutationCtx, input: { assistant: string; version: number }) {
  return notBuilt(ctx, input);
}
export async function readGather(ctx: MutationCtx) {
  return notBuilt(ctx);
}
export async function readMasking(ctx: MutationCtx) {
  return notBuilt(ctx);
}
export async function readRuns(ctx: MutationCtx) {
  return notBuilt(ctx);
}
export async function tryOutput(ctx: MutationCtx, input: { assistant: string; text: string }) {
  return notBuilt(ctx, input);
}

// ---------- General ----------

export async function setGeneral(ctx: MutationCtx, input: { assistant: string; on: boolean; checks: Record<string, boolean>; reviewMonths: number | null }): Promise<null> {
  return notBuilt(ctx, input);
}
export async function setGather(ctx: MutationCtx, input: { sources: Record<string, boolean>; limits: Record<string, number> }): Promise<null> {
  return notBuilt(ctx, input);
}

// ---------- the draft ----------

export async function saveInstructions(ctx: MutationCtx, input: { assistant: string; text: string }): Promise<null> {
  return notBuilt(ctx, input);
}
export async function saveKnowledge(ctx: MutationCtx, input: { assistant: string; knowledge: Record<string, boolean> }): Promise<null> {
  return notBuilt(ctx, input);
}
export async function saveTools(ctx: MutationCtx, input: { assistant: string; tools: Record<string, boolean> }): Promise<null> {
  return notBuilt(ctx, input);
}
export async function saveGuards(ctx: MutationCtx, input: { assistant: string; guards: Record<string, boolean> }): Promise<null> {
  return notBuilt(ctx, input);
}
export async function saveModel(ctx: MutationCtx, input: { assistant: string; id: string; temperature: number; maxLen: number }): Promise<null> {
  return notBuilt(ctx, input);
}
export async function discardDraft(ctx: MutationCtx, input: { assistant: string }): Promise<null> {
  return notBuilt(ctx, input);
}

// ---------- tests ----------

export async function addTest(ctx: MutationCtx, input: { assistant: string; name: string; input: string; expect: string[] }): Promise<null> {
  return notBuilt(ctx, input);
}
export async function removeTest(ctx: MutationCtx, input: { assistant: string; testId: Id<"assistantTests"> }): Promise<null> {
  return notBuilt(ctx, input);
}

// ---------- versions ----------

export async function publishAssistant(ctx: MutationCtx, input: { assistant: string; note: string }): Promise<null> {
  return notBuilt(ctx, input);
}
export async function rollbackAssistant(ctx: MutationCtx, input: { assistant: string; version: number }): Promise<null> {
  return notBuilt(ctx, input);
}
