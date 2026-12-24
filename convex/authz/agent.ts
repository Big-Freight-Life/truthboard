import {
  ASSISTANT_TOOLS,
  GATHER_DEFAULTS,
  KNOWLEDGE_KEYS,
  LIMIT_KEYS,
  OWN_TESTS_MAX,
  STARTER_TESTS,
  SOURCE_KEYS,
  assistantDefaults,
  changeNote,
  checkAssistantConfig,
  checkAssistantModel,
  checkGatherSettings,
  checkGeneral,
  checkInstructions,
  checkTest,
  generalDefaults,
  guardCheck,
  guardsFor,
  isAssistantKey,
  maskBlockedOutput,
  maskIdentity,
  normalizeGuards,
  normalizeKnowledge,
  normalizeTools,
  pausesRatings,
  sameConfig,
  GUARD_KEYS,
  ASSISTANT_MODEL_IDS,
  type AssistantConfig,
  type AssistantGeneral,
  type AssistantKey,
  type AssistantTest,
  type GatherSettings,
} from "@truthboard/core";
// The simulated assistant is not in the core index: only this file may run it (import-boundary rule).
import { runAssistantTests } from "@truthboard/core/simulated-assistant";
import { ConvexError } from "convex/values";
import { supportState } from "../../packages/judgment/state";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { auditText, pauseRatings } from "./aiRatings";
import { operatorFields, operatorRead, requireActor } from "./guards";
import { appendAudit } from "./logs";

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

const fail = (code: string): never => {
  throw new ConvexError(code);
};
const assistantOf = (value: unknown): AssistantKey => (isAssistantKey(value) ? value : fail("invalid_request"));
/** Version 1's note: the shipped defaults, in code. */
const FIRST_VERSION_NOTE = "First version, from the shipped defaults.";
/** The longest output Try an output takes. */
const TRY_OUTPUT_MAX = 2000;

/** At most `max` UTF-16 units, never splitting a surrogate pair (what the payload's text fields hold). */
function clip(text: string, max: number): string {
  let out = "";
  for (const ch of String(text)) {
    if (out.length + ch.length > max) break;
    out += ch;
  }
  return out;
}

// ---------- the rows ----------

/** The assistant's row, oldest first; any duplicate is removed on the next write. */
async function assistantRows(ctx: QueryCtx, assistant: AssistantKey): Promise<Doc<"assistants">[]> {
  return ctx.db.query("assistants").withIndex("by_kind", (q) => q.eq("kind", assistant)).take(10);
}
async function draftRows(ctx: QueryCtx, assistant: AssistantKey): Promise<Doc<"assistantDrafts">[]> {
  return ctx.db.query("assistantDrafts").withIndex("by_assistant", (q) => q.eq("assistant", assistant)).take(10);
}
async function versionRow(ctx: QueryCtx, assistant: AssistantKey, version: number): Promise<Doc<"assistantVersions"> | null> {
  return ctx.db.query("assistantVersions").withIndex("by_assistant_version", (q) => q.eq("assistant", assistant).eq("version", version)).first();
}
/** The operator's own tests, oldest first. One past the cap is read, so a list over the cap (only a bug) is seen. */
async function testRows(ctx: QueryCtx, assistant: AssistantKey): Promise<Doc<"assistantTests">[]> {
  // 51 = OWN_TESTS_MAX + 1 (a test pins OWN_TESTS_MAX).
  return ctx.db.query("assistantTests").withIndex("by_assistant", (q) => q.eq("assistant", assistant)).take(51);
}

type Live = { version: number; config: AssistantConfig | null; general: AssistantGeneral };
/**
 * The live version as stored, not yet re-checked: version 1 is the shipped defaults; a later version's row must exist
 * (`config` null when it doesn't). The General settings fall back to the defaults while no row exists.
 */
async function liveState(ctx: QueryCtx, assistant: AssistantKey): Promise<Live> {
  const [row] = await assistantRows(ctx, assistant);
  const general = row ? { on: row.on, checks: { ...row.checks }, reviewMonths: row.reviewMonths } : generalDefaults(assistant);
  const version = row?.liveVersion ?? 1;
  if (version === 1) return { version, config: assistantDefaults(assistant), general };
  const stored = await versionRow(ctx, assistant, version);
  return { version, config: stored ? (stored.config as AssistantConfig) : null, general };
}

/** The draft, or a new one copied from the live version (as stored: an edit may be what makes it valid again). */
async function draftFor(ctx: MutationCtx, assistant: AssistantKey, actorId: Id<"users">): Promise<Doc<"assistantDrafts">> {
  const [draft] = await draftRows(ctx, assistant);
  if (draft) return draft;
  const live = await liveState(ctx, assistant);
  if (!live.config) return fail("no_version");
  const id = await ctx.db.insert("assistantDrafts", { assistant, config: live.config, updatedBy: actorId, updatedAt: Date.now() });
  return (await ctx.db.get(id))!;
}

/** Writes the assistant's one row (removing any duplicate). */
async function writeAssistant(ctx: MutationCtx, assistant: AssistantKey, actorId: Id<"users">, changes: Partial<Pick<Doc<"assistants">, "liveVersion" | "on" | "checks" | "reviewMonths">>) {
  const [first, ...rest] = await assistantRows(ctx, assistant);
  const now = Date.now();
  if (first) await ctx.db.patch(first._id, { ...changes, updatedBy: actorId, updatedAt: now });
  else await ctx.db.insert("assistants", { kind: assistant, liveVersion: 1, ...generalDefaults(assistant), ...changes, updatedBy: actorId, updatedAt: now });
  for (const extra of rest) await ctx.db.delete(extra._id);
}

const checkedTests = (rows: readonly Doc<"assistantTests">[], assistant: AssistantKey): (AssistantTest | null)[] =>
  rows.slice(0, OWN_TESTS_MAX).map((row) => {
    const checked = checkTest(assistant, row);
    return "problem" in checked ? null : checked.test;
  });

// ---------- in force ----------

/**
 * The assistant's live version, configuration and General settings, re-checked with the same rules as an edit.
 * `{ ok: false }` on anything that fails, never a fallback: the caller (C2, UP1, AG2) must stop. TODO(C2, UP1, AG2).
 */
export async function assistantInForce(ctx: QueryCtx, assistant: AssistantKey): Promise<AssistantInForce> {
  const live = await liveState(ctx, assistant);
  if (!live.config) return { ok: false, problem: "no_version" };
  const config = checkAssistantConfig(assistant, live.config);
  if ("problem" in config) return { ok: false, problem: config.problem };
  const general = checkGeneral(assistant, live.general);
  if ("problem" in general) return { ok: false, problem: general.problem };
  return { ok: true, version: live.version, config: config.config, general: general.general };
}

async function gatherRows(ctx: QueryCtx) {
  const sources = await ctx.db.query("agentSources").withIndex("by_creation_time").take(10);
  const limits = await ctx.db.query("agentLimits").withIndex("by_creation_time").take(10);
  return { sources, limits };
}
/** The stored source switches and limits (the defaults until an operator saves), not yet re-checked. */
async function gatherStored(ctx: QueryCtx): Promise<{ sources: Record<string, boolean>; limits: Record<string, number> }> {
  const rows = await gatherRows(ctx);
  return { sources: rows.sources[0]?.sources ?? { ...GATHER_DEFAULTS.sources }, limits: rows.limits[0]?.limits ?? { ...GATHER_DEFAULTS.limits } };
}
/** Evidence gathering's source switches and limits, re-checked. C2 and UP1 must stop on `ok: false`. TODO(C2, UP1). */
export async function gatherInForce(ctx: QueryCtx): Promise<GatherInForce> {
  const checked = checkGatherSettings(await gatherStored(ctx));
  if ("problem" in checked) return { ok: false, problem: checked.problem };
  return { ok: true, settings: checked.settings };
}

// ---------- payload items ----------

/** Any item of the Agent page's lists. */
export type AgentItem = {
  kind?: string;
  status?: string;
  assistant?: string;
  version?: number;
  hasDraft?: boolean;
  on?: boolean;
  reviewMonths?: number | null;
  group?: string;
  switchKey?: string;
  modelId?: string | null;
  temperature?: number;
  maxLen?: number;
  instructionsText?: string;
  changeNote?: string | null;
  publishedAt?: number | null;
  rolledBackFrom?: number | null;
  _id?: Id<"assistantTests"> | null;
  starter?: boolean;
  testIndex?: number;
  testName?: string;
  testInput?: string;
  testOutput?: string;
  quality?: string;
  pass?: boolean;
  passed?: number;
  total?: number;
  startersPassed?: number;
  startersTotal?: number;
  limitKey?: string;
  limitValue?: number;
  maskedState?: string;
  outputBlocked?: boolean;
  guard?: string | null;
  maskedOutput?: string | null;
  createdAt?: number;
  sourcesRead?: number;
  excerptsSuggested?: number;
  heldCount?: number;
};
type Cap = Parameters<typeof operatorFields>[0];
const item = (capability: Cap, view: AgentItem, fields: readonly (keyof AgentItem)[]) => operatorFields<AgentItem, keyof AgentItem>(capability, view, fields);

const SWITCH_FIELDS = ["kind", "assistant", "status", "group", "switchKey", "on"] as const;
const switchItems = (capability: Cap, assistant: AssistantKey, status: string, group: string, keys: readonly string[], values: Readonly<Record<string, unknown>>) =>
  keys.map((switchKey) => item(capability, { kind: "switch", assistant, status, group, switchKey, on: Object.prototype.hasOwnProperty.call(values, switchKey) && values[switchKey] === true }, SWITCH_FIELDS));
const unlockedTools = (assistant: AssistantKey) => ASSISTANT_TOOLS[assistant].filter((t) => !t.lock).map((t) => t.key);
const unlockedGuards = (assistant: AssistantKey) => guardsFor(assistant).filter((g) => !g.locked).map((g) => g.key as string);

/** A configuration as items: instructions, model and the unlocked switches. Values off the lists read as none or off. */
function configItems(capability: Cap, assistant: AssistantKey, status: string, config: AssistantConfig) {
  const model = config.model ?? { id: "", temperature: 0, maxLen: 0 };
  return [
    item(capability, { kind: "instructions", assistant, status, instructionsText: clip(String(config.instructions ?? ""), 1500) }, ["kind", "assistant", "status", "instructionsText"]),
    item(capability, {
      kind: "model", assistant, status, modelId: ASSISTANT_MODEL_IDS.includes(model.id) ? model.id : null, temperature: model.temperature, maxLen: model.maxLen,
    }, ["kind", "assistant", "status", "modelId", "temperature", "maxLen"]),
    ...switchItems(capability, assistant, status, "knowledge", KNOWLEDGE_KEYS, config.knowledge ?? {}),
    ...switchItems(capability, assistant, status, "tool", unlockedTools(assistant), config.tools ?? {}),
    ...switchItems(capability, assistant, status, "guard", unlockedGuards(assistant), config.guards ?? {}),
  ];
}

// ---------- the operator's reads ----------

/**
 * (operator.agentConfig) One assistant: its live version and whether a draft differs; its General settings; the live
 * and draft configuration; every version, newest first; its tests (starters first) with their simulated results over
 * the draft (or the live version); and the run's totals. Audited.
 */
export async function readAssistant(ctx: MutationCtx, input: { assistant: string }) {
  return operatorRead(ctx, { op: "operator.agentConfig" }, async (capability) => {
    const actor = requireActor(capability);
    const assistant = assistantOf(input.assistant);
    const live = await liveState(ctx, assistant);
    const [draft] = await draftRows(ctx, assistant);
    const liveConfig = live.config ?? assistantDefaults(assistant);
    const hasDraft = !!draft && !sameConfig(draft.config as AssistantConfig, liveConfig);
    const versions = await ctx.db.query("assistantVersions").withIndex("by_assistant_version", (q) => q.eq("assistant", assistant)).order("desc").take(1000);
    const rows = await testRows(ctx, assistant);
    const tested = hasDraft ? (draft!.config as AssistantConfig) : liveConfig;
    const run = runAssistantTests(assistant, checkedTests(rows, assistant), tested);
    await appendAudit(ctx, { actorId: actor.userId, action: "agent.read", targetKind: "agent", targetId: assistant });
    const testStatus = hasDraft ? "draft" : "live";
    const generalChecks = generalDefaults(assistant).checks;
    return [
      item(capability, { kind: "assistant", assistant, version: live.version, hasDraft }, ["kind", "assistant", "version", "hasDraft"]),
      item(capability, { kind: "general", assistant, on: live.general.on, reviewMonths: live.general.reviewMonths }, ["kind", "assistant", "on", "reviewMonths"]),
      ...switchItems(capability, assistant, "live", "check", Object.keys(generalChecks), live.general.checks),
      ...configItems(capability, assistant, "live", liveConfig),
      ...(hasDraft ? configItems(capability, assistant, "draft", draft!.config as AssistantConfig) : []),
      ...versions.map((row) => item(capability, {
        kind: "version", assistant, status: row.version === live.version ? "live" : "archived", version: row.version,
        changeNote: clip(row.changeNote, 300), publishedAt: row.publishedAt, rolledBackFrom: row.rolledBackFrom,
      }, ["kind", "assistant", "status", "version", "changeNote", "publishedAt", "rolledBackFrom"])),
      item(capability, {
        kind: "version", assistant, status: live.version === 1 ? "live" : "archived", version: 1, changeNote: FIRST_VERSION_NOTE, publishedAt: null, rolledBackFrom: null,
      }, ["kind", "assistant", "status", "version", "changeNote", "publishedAt", "rolledBackFrom"]),
      ...run.results.flatMap((r) => {
        const row = r.starter ? null : rows[r.index]!;
        const name = r.starter ? r.name : clip(String(row!.name), 80);
        const input = r.starter ? r.input : clip(String(row!.input), 400);
        return [
          item(capability, {
            kind: "test", assistant, status: testStatus, _id: row ? row._id : null, starter: r.starter, testIndex: r.index, testName: name, testInput: input,
            testOutput: clip(r.output, 400), pass: r.pass,
          }, ["kind", "assistant", "status", "_id", "starter", "testIndex", "testName", "testInput", "testOutput", "pass"]),
          ...r.checks.map((c) => item(capability, { kind: "test_check", assistant, starter: r.starter, testIndex: r.index, quality: c.quality, pass: c.pass }, ["kind", "assistant", "starter", "testIndex", "quality", "pass"])),
        ];
      }),
      item(capability, {
        kind: "test_run", assistant, status: testStatus, passed: run.passed, total: run.total, startersPassed: run.startersPassed, startersTotal: run.startersTotal, pass: run.allPass,
      }, ["kind", "assistant", "status", "passed", "total", "startersPassed", "startersTotal", "pass"]),
    ];
  });
}

/** A version's configuration: v1 from code, a later one from its row; `null` when there is no such version. */
async function versionConfig(ctx: QueryCtx, assistant: AssistantKey, version: number, liveVersion: number): Promise<AssistantConfig | null> {
  if (!Number.isInteger(version) || version < 1 || version > liveVersion) return null;
  if (version === 1) return assistantDefaults(assistant);
  const row = await versionRow(ctx, assistant, version);
  return row ? (row.config as AssistantConfig) : null;
}

/** (operator.agentConfig) One version's configuration, for Compare. Audited. */
export async function readAssistantVersion(ctx: MutationCtx, input: { assistant: string; version: number }) {
  return operatorRead(ctx, { op: "operator.agentConfig" }, async (capability) => {
    const actor = requireActor(capability);
    const assistant = assistantOf(input.assistant);
    const live = await liveState(ctx, assistant);
    const config = await versionConfig(ctx, assistant, input.version, live.version);
    if (!config) return fail("no_version");
    await appendAudit(ctx, { actorId: actor.userId, action: "agent.read", targetKind: "agent", targetId: assistant, reason: `v${input.version}` });
    return configItems(capability, assistant, input.version === live.version ? "live" : "archived", config);
  });
}

/** (operator.agentConfig) Evidence gathering's source switches and limits. Audited. */
export async function readGather(ctx: MutationCtx) {
  return operatorRead(ctx, { op: "operator.agentConfig" }, async (capability) => {
    const actor = requireActor(capability);
    const stored = await gatherStored(ctx);
    await appendAudit(ctx, { actorId: actor.userId, action: "agent.read", targetKind: "agent", targetId: "gather.settings" });
    return [
      ...switchItems(capability, "gather", "live", "source", SOURCE_KEYS, stored.sources),
      ...LIMIT_KEYS.map((limitKey) => item(capability, {
        kind: "limit", assistant: "gather", limitKey, limitValue: typeof stored.limits[limitKey] === "number" ? stored.limits[limitKey] : GATHER_DEFAULTS.limits[limitKey],
      }, ["kind", "assistant", "limitKey", "limitValue"])),
    ];
  });
}

/**
 * The synthetic example the Masking tab shows: a claim and an excerpt with no identity, and the hidden terms (a made-up
 * name and employer) that the state builder checks it against and never sends. TODO(UP1): the real counts of each
 * candidate's hidden terms and the items the check holds, once hidden terms are stored.
 */
const MASKING_EXAMPLE = Object.freeze({
  claim: "Builds rules that flag exceptions for a person to review.",
  excerpt: "I wrote the routing rules that flag late loads for a dispatcher, then checked them against two weeks of past exceptions.",
  hiddenTerms: Object.freeze(["Sample Person", "Sample Freight Co"]),
});

/** (operator.agentConfig) The exact masked state the judgment model sees, built by the shared state builder. Audited. */
export async function readMasking(ctx: MutationCtx) {
  return operatorRead(ctx, { op: "operator.agentConfig" }, async (capability) => {
    const actor = requireActor(capability);
    // The state builder refuses text holding a hidden term, a link or an email: what it returns is what is sent.
    const state = supportState({ excerpt: MASKING_EXAMPLE.excerpt, claim: MASKING_EXAMPLE.claim }, MASKING_EXAMPLE.hiddenTerms);
    await appendAudit(ctx, { actorId: actor.userId, action: "agent.read", targetKind: "agent", targetId: "masking" });
    return [item(capability, { kind: "masked_state", maskedState: JSON.stringify(state) }, ["kind", "maskedState"])];
  });
}

/**
 * (operator.agentConfig) The latest 50 assistant runs, newest first: counts, the guardrail that blocked an output and
 * that output masked again here. Never a candidate id. Nothing writes runs yet: TODO(C2, UP1, AG2). Audited.
 */
export async function readRuns(ctx: MutationCtx) {
  return operatorRead(ctx, { op: "operator.agentConfig" }, async (capability) => {
    const actor = requireActor(capability);
    const rows = await ctx.db.query("assistantRuns").withIndex("by_created").order("desc").take(50);
    await appendAudit(ctx, { actorId: actor.userId, action: "agent.read", targetKind: "agent", targetId: "runs" });
    return rows
      .filter((row) => isAssistantKey(row.assistant))
      .map((row) => item(capability, {
        kind: "run", assistant: row.assistant, status: row.status, createdAt: row.createdAt, sourcesRead: row.sourcesRead, excerptsSuggested: row.excerptsSuggested,
        heldCount: row.heldCount, guard: row.guard && (GUARD_KEYS as readonly string[]).includes(row.guard) ? row.guard : null,
        maskedOutput: row.maskedOutput === null ? null : clip(maskIdentity(row.maskedOutput), 200),
      }, ["kind", "assistant", "status", "createdAt", "sourcesRead", "excerptsSuggested", "heldCount", "guard", "maskedOutput"]));
  });
}

/**
 * (operator.agentConfig) Check one output against the live guardrails: blocked or not, by which guardrail, and the
 * output masked. Nothing is recorded or sent; the audit entry holds no text.
 */
export async function tryOutput(ctx: MutationCtx, input: { assistant: string; text: string }) {
  return operatorRead(ctx, { op: "operator.agentConfig" }, async (capability) => {
    const actor = requireActor(capability);
    const assistant = assistantOf(input.assistant);
    if (input.text.length > TRY_OUTPUT_MAX) return fail("too_long");
    const live = await liveState(ctx, assistant);
    const hit = guardCheck(assistant, input.text, live.config ?? assistantDefaults(assistant));
    await appendAudit(ctx, { actorId: actor.userId, action: "agent.tryOutput", targetKind: "agent", targetId: assistant });
    const fields = ["kind", "assistant", "outputBlocked", "guard", "maskedOutput"] as const;
    if (!hit) return item(capability, { kind: "try_output", assistant, outputBlocked: false, guard: null, maskedOutput: null }, fields);
    return item(capability, { kind: "try_output", assistant, outputBlocked: true, guard: hit.guard, maskedOutput: maskBlockedOutput(input.text, hit) }, fields);
  });
}

// ---------- General: saved straight away ----------

/** (operator.agentConfig) The assistant's General settings (core `checkGeneral`). Not versioned; no pause. Audited. */
export async function setGeneral(ctx: MutationCtx, input: { assistant: string; on: boolean; checks: Record<string, boolean>; reviewMonths: number | null }): Promise<null> {
  await operatorRead(ctx, { op: "operator.agentConfig" }, async (capability) => {
    const actor = requireActor(capability);
    const assistant = assistantOf(input.assistant);
    const checked = checkGeneral(assistant, input);
    if ("problem" in checked) return fail(checked.problem);
    const g = checked.general;
    await writeAssistant(ctx, assistant, actor.userId, { on: g.on, checks: g.checks, reviewMonths: g.reviewMonths });
    const off = Object.entries(g.checks).filter(([, on]) => !on).map(([k]) => k);
    await appendAudit(ctx, {
      actorId: actor.userId, action: "agent.general", targetKind: "agent", targetId: assistant,
      reason: auditText(`${g.on ? "on" : "off"}${g.reviewMonths === null ? "" : `; review ${g.reviewMonths} months`}; checks off: ${off.join(", ") || "none"}`),
    });
    return null;
  });
  return null;
}

/** (operator.agentConfig) Evidence gathering's source switches and limits (core `checkGatherSettings`). Audited. */
export async function setGather(ctx: MutationCtx, input: { sources: Record<string, boolean>; limits: Record<string, number> }): Promise<null> {
  await operatorRead(ctx, { op: "operator.agentConfig" }, async (capability) => {
    const actor = requireActor(capability);
    const checked = checkGatherSettings(input);
    if ("problem" in checked) return fail(checked.problem);
    const rows = await gatherRows(ctx);
    const now = Date.now();
    const [sources, ...extraSources] = rows.sources;
    const [limits, ...extraLimits] = rows.limits;
    const fields = { updatedBy: actor.userId, updatedAt: now };
    if (sources) await ctx.db.patch(sources._id, { sources: checked.settings.sources, ...fields });
    else await ctx.db.insert("agentSources", { sources: checked.settings.sources, ...fields });
    if (limits) await ctx.db.patch(limits._id, { limits: checked.settings.limits, ...fields });
    else await ctx.db.insert("agentLimits", { limits: checked.settings.limits, ...fields });
    for (const extra of extraSources) await ctx.db.delete(extra._id);
    for (const extra of extraLimits) await ctx.db.delete(extra._id);
    const on = SOURCE_KEYS.filter((k) => checked.settings.sources[k]);
    await appendAudit(ctx, {
      actorId: actor.userId, action: "agent.gather", targetKind: "agent", targetId: "gather.settings",
      reason: auditText(`sources: ${on.join(", ") || "none"}; ${LIMIT_KEYS.map((k) => `${k} ${checked.settings.limits[k]}`).join(", ")}`),
    });
    return null;
  });
  return null;
}

// ---------- the draft ----------

type DraftField = "instructions" | "knowledge" | "tools" | "guards" | "model";
/** Writes one field of the draft (starting the draft from the live version if there is none). Audited. */
async function saveDraftField<F extends DraftField>(ctx: MutationCtx, input: { assistant: string }, field: F, value: (assistant: AssistantKey) => AssistantConfig[F]): Promise<null> {
  await operatorRead(ctx, { op: "operator.agentConfig" }, async (capability) => {
    const actor = requireActor(capability);
    const assistant = assistantOf(input.assistant);
    const next = value(assistant);
    const draft = await draftFor(ctx, assistant, actor.userId);
    await ctx.db.patch(draft._id, { config: { ...draft.config, [field]: next }, updatedBy: actor.userId, updatedAt: Date.now() });
    await appendAudit(ctx, { actorId: actor.userId, action: "agent.draft", targetKind: "agent", targetId: assistant, reason: field });
    return null;
  });
  return null;
}

/** (operator.agentConfig) The operator's instructions (core `checkInstructions`), to the draft. Audited. */
export async function saveInstructions(ctx: MutationCtx, input: { assistant: string; text: string }): Promise<null> {
  return saveDraftField(ctx, input, "instructions", () => {
    const checked = checkInstructions(input.text);
    return "problem" in checked ? fail(checked.problem) : checked.text;
  });
}
/** (operator.agentConfig) The knowledge switches, to the draft. Audited. */
export async function saveKnowledge(ctx: MutationCtx, input: { assistant: string; knowledge: Record<string, boolean> }): Promise<null> {
  return saveDraftField(ctx, input, "knowledge", () => normalizeKnowledge(input.knowledge));
}
/** (operator.agentConfig) The unlocked tools, to the draft: locked and unknown keys are dropped. Audited. */
export async function saveTools(ctx: MutationCtx, input: { assistant: string; tools: Record<string, boolean> }): Promise<null> {
  return saveDraftField(ctx, input, "tools", (assistant) => normalizeTools(assistant, input.tools));
}
/** (operator.agentConfig) The unlocked guardrails, to the draft: locked and unknown keys are dropped. Audited. */
export async function saveGuards(ctx: MutationCtx, input: { assistant: string; guards: Record<string, boolean> }): Promise<null> {
  return saveDraftField(ctx, input, "guards", (assistant) => normalizeGuards(assistant, input.guards));
}
/** (operator.agentConfig) The model and its parameters (core `checkAssistantModel`), to the draft. Audited. */
export async function saveModel(ctx: MutationCtx, input: { assistant: string; id: string; temperature: number; maxLen: number }): Promise<null> {
  return saveDraftField(ctx, input, "model", () => {
    const checked = checkAssistantModel(input);
    return "problem" in checked ? fail(checked.problem) : checked.model;
  });
}

/** (operator.agentConfig) Discard the draft: back to the live version. Refused when nothing differs. Audited. */
export async function discardDraft(ctx: MutationCtx, input: { assistant: string }): Promise<null> {
  await operatorRead(ctx, { op: "operator.agentConfig" }, async (capability) => {
    const actor = requireActor(capability);
    const assistant = assistantOf(input.assistant);
    const drafts = await draftRows(ctx, assistant);
    const live = await liveState(ctx, assistant);
    const changed = drafts.some((d) => !live.config || !sameConfig(d.config as AssistantConfig, live.config));
    if (!changed) return fail("no_draft");
    for (const row of drafts) await ctx.db.delete(row._id);
    await appendAudit(ctx, { actorId: actor.userId, action: "agent.draft", targetKind: "agent", targetId: assistant, reason: "discard" });
    return null;
  });
  return null;
}

// ---------- tests ----------

/** (operator.agentConfig) Add one of the operator's tests (core `checkTest`; at most `OWN_TESTS_MAX`). Audited. */
export async function addTest(ctx: MutationCtx, input: { assistant: string; name: string; input: string; expect: string[] }): Promise<null> {
  await operatorRead(ctx, { op: "operator.agentConfig" }, async (capability) => {
    const actor = requireActor(capability);
    const assistant = assistantOf(input.assistant);
    const checked = checkTest(assistant, input);
    if ("problem" in checked) return fail(checked.problem);
    if ((await testRows(ctx, assistant)).length >= OWN_TESTS_MAX) return fail("too_many_tests");
    await ctx.db.insert("assistantTests", { assistant, ...checked.test, createdBy: actor.userId, createdAt: Date.now() });
    await appendAudit(ctx, { actorId: actor.userId, action: "agent.test", targetKind: "agent", targetId: assistant, reason: auditText(`added: ${checked.test.name}`) });
    return null;
  });
  return null;
}

/** (operator.agentConfig) Remove one of the operator's tests. Starters live in code and can't be removed. Audited. */
export async function removeTest(ctx: MutationCtx, input: { assistant: string; testId: Id<"assistantTests"> }): Promise<null> {
  await operatorRead(ctx, { op: "operator.agentConfig" }, async (capability) => {
    const actor = requireActor(capability);
    const assistant = assistantOf(input.assistant);
    const row = await ctx.db.get(input.testId);
    if (!row || row.assistant !== assistant) return fail("no_test");
    await ctx.db.delete(row._id);
    await appendAudit(ctx, { actorId: actor.userId, action: "agent.test", targetKind: "agent", targetId: assistant, reason: auditText(`removed: ${row.name}`) });
    return null;
  });
  return null;
}

// ---------- versions ----------

/** Publishes `config` as the next version, drops the draft and pauses ratings on a model change that requires it. */
async function publishVersion(ctx: MutationCtx, assistant: AssistantKey, actorId: Id<"users">, live: Live, config: AssistantConfig, note: string, rolledBackFrom: number | null) {
  const version = live.version + 1;
  const tests = checkedTests(await testRows(ctx, assistant), assistant).filter((t): t is AssistantTest => t !== null);
  await ctx.db.insert("assistantVersions", { assistant, version, config, tests, changeNote: note, rolledBackFrom, publishedBy: actorId, publishedAt: Date.now() });
  await writeAssistant(ctx, assistant, actorId, { liveVersion: version });
  for (const row of await draftRows(ctx, assistant)) await ctx.db.delete(row._id);
  await appendAudit(ctx, { actorId, action: "agent.publish", targetKind: "agent", targetId: assistant, reason: auditText(`v${version}: ${note}`) });
  // A live version with no configuration can't be compared: treat it as a model change, the safe side.
  if (!live.config || pausesRatings(assistant, live.config, config)) {
    if (assistant === "gather" || assistant === "criteria") await pauseRatings(ctx, "assistant_model");
  }
}

/**
 * (operator.agentConfig) Publish the draft: it must differ from the live version, carry a change note, pass the same
 * checks as each edit, and pass every test (starters and the operator's), run here. It becomes the next version.
 * A model change in the evidence gathering or criteria assistant pauses AI ratings in the same mutation. Audited.
 */
export async function publishAssistant(ctx: MutationCtx, input: { assistant: string; note: string }): Promise<null> {
  await operatorRead(ctx, { op: "operator.agentConfig" }, async (capability) => {
    const actor = requireActor(capability);
    const assistant = assistantOf(input.assistant);
    const live = await liveState(ctx, assistant);
    const [draft] = await draftRows(ctx, assistant);
    if (!draft || (live.config && sameConfig(draft.config as AssistantConfig, live.config))) return fail("no_change");
    const note = changeNote(input.note);
    if ("problem" in note) return fail(note.problem);
    const checked = checkAssistantConfig(assistant, draft.config);
    if ("problem" in checked) return fail(checked.problem);
    const run = runAssistantTests(assistant, checkedTests(await testRows(ctx, assistant), assistant), checked.config);
    if (!run.allPass) return fail("tests_failing");
    await publishVersion(ctx, assistant, actor.userId, live, checked.config, note.note, null);
    return null;
  });
  return null;
}

/**
 * (operator.agentConfig) Publish an earlier version's configuration again as a new version ("Rolled back to vN."),
 * re-checked first; the draft is dropped. Pauses AI ratings on a model change, as publishing does. Audited.
 */
export async function rollbackAssistant(ctx: MutationCtx, input: { assistant: string; version: number }): Promise<null> {
  await operatorRead(ctx, { op: "operator.agentConfig" }, async (capability) => {
    const actor = requireActor(capability);
    const assistant = assistantOf(input.assistant);
    const live = await liveState(ctx, assistant);
    if (input.version === live.version) return fail("already_live");
    const target = await versionConfig(ctx, assistant, input.version, live.version);
    if (!target) return fail("no_version");
    const checked = checkAssistantConfig(assistant, target);
    if ("problem" in checked) return fail(checked.problem);
    await publishVersion(ctx, assistant, actor.userId, live, checked.config, `Rolled back to v${input.version}.`, input.version);
    return null;
  });
  return null;
}

/** e2e setup and cleanup only (`e2eSeed.clearAgent`): the shipped defaults, v1 live, no drafts, own tests or runs. */
export async function clearAgentForE2e(ctx: MutationCtx): Promise<number> {
  const rows = [
    ...(await ctx.db.query("assistants").withIndex("by_creation_time").take(1000)),
    ...(await ctx.db.query("assistantVersions").withIndex("by_creation_time").take(1000)),
    ...(await ctx.db.query("assistantDrafts").withIndex("by_creation_time").take(1000)),
    ...(await ctx.db.query("assistantTests").withIndex("by_creation_time").take(1000)),
    ...(await ctx.db.query("agentSources").withIndex("by_creation_time").take(1000)),
    ...(await ctx.db.query("agentLimits").withIndex("by_creation_time").take(1000)),
    ...(await ctx.db.query("assistantRuns").withIndex("by_creation_time").take(1000)),
  ];
  for (const row of rows) await ctx.db.delete(row._id);
  return rows.length;
}
