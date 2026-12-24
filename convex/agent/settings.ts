import { v } from "convex/values";
import { mutation } from "../_generated/server";
import {
  addTest as addTestAuthz,
  discardDraft as discardDraftAuthz,
  publishAssistant,
  readAssistant,
  readAssistantVersion,
  readGather,
  readMasking,
  readRuns,
  removeTest as removeTestAuthz,
  rollbackAssistant,
  saveGuards as saveGuardsAuthz,
  saveInstructions as saveInstructionsAuthz,
  saveKnowledge as saveKnowledgeAuthz,
  saveModel as saveModelAuthz,
  saveTools as saveToolsAuthz,
  setGather as setGatherAuthz,
  setGeneral as setGeneralAuthz,
  tryOutput as tryOutputAuthz,
} from "../authz/agent";

/**
 * AG1: the operator's Agent page. Each function hands the request to convex/authz, which authorizes it (operator
 * only), reads or writes the protected tables, pauses AI ratings where the change requires it and audits, all in the
 * same transaction. Nothing here reads a protected table. The reads are mutations only because they are audited. No
 * argument is, or could carry, a key, and none can name a locked rule, tool or guardrail as editable.
 */

const assistant = v.string();
const switches = v.record(v.string(), v.boolean());

/** One assistant: live and draft configuration, versions, tests with their simulated results. Audited. */
export const read = mutation({ args: { assistant }, handler: (ctx, input) => readAssistant(ctx, input) });

/** One version's configuration, for Compare. Audited. */
export const readVersion = mutation({ args: { assistant, version: v.number() }, handler: (ctx, input) => readAssistantVersion(ctx, input) });

/** Evidence gathering's sources and limits. Audited. */
export const gather = mutation({ args: {}, handler: (ctx) => readGather(ctx) });

/** The masked state the judgment model sees, for a synthetic example. Audited. */
export const masking = mutation({ args: {}, handler: (ctx) => readMasking(ctx) });

/** The latest assistant runs, masked. Audited. */
export const runs = mutation({ args: {}, handler: (ctx) => readRuns(ctx) });

/** Check one output against the live guardrails. Nothing is recorded or sent. Audited without the text. */
export const tryOutput = mutation({ args: { assistant, text: v.string() }, handler: (ctx, input) => tryOutputAuthz(ctx, input) });

/** General settings: saved straight away. Audited. */
export const setGeneral = mutation({
  args: { assistant, on: v.boolean(), checks: switches, reviewMonths: v.union(v.number(), v.null()) },
  handler: (ctx, input) => setGeneralAuthz(ctx, input),
});

/** Evidence gathering's source switches and limits: saved straight away. Audited. */
export const setGather = mutation({
  args: { sources: switches, limits: v.record(v.string(), v.number()) },
  handler: (ctx, input) => setGatherAuthz(ctx, input),
});

/** Save the operator's instructions to the draft. Audited. */
export const saveInstructions = mutation({ args: { assistant, text: v.string() }, handler: (ctx, input) => saveInstructionsAuthz(ctx, input) });

/** Save the knowledge switches to the draft. Audited. */
export const saveKnowledge = mutation({ args: { assistant, knowledge: switches }, handler: (ctx, input) => saveKnowledgeAuthz(ctx, input) });

/** Save the tool switches to the draft (locked tools are ignored). Audited. */
export const saveTools = mutation({ args: { assistant, tools: switches }, handler: (ctx, input) => saveToolsAuthz(ctx, input) });

/** Save the guardrail switches to the draft (locked guardrails are ignored). Audited. */
export const saveGuards = mutation({ args: { assistant, guards: switches }, handler: (ctx, input) => saveGuardsAuthz(ctx, input) });

/** Save the model and its parameters to the draft. Audited. */
export const saveModel = mutation({
  args: { assistant, id: v.string(), temperature: v.number(), maxLen: v.number() },
  handler: (ctx, input) => saveModelAuthz(ctx, input),
});

/** Discard the draft. Audited. */
export const discardDraft = mutation({ args: { assistant }, handler: (ctx, input) => discardDraftAuthz(ctx, input) });

/** Add a test. Audited. */
export const addTest = mutation({
  args: { assistant, name: v.string(), input: v.string(), expect: v.array(v.string()) },
  handler: (ctx, input) => addTestAuthz(ctx, input),
});

/** Remove one of the operator's tests. Audited. */
export const removeTest = mutation({ args: { assistant, testId: v.id("assistantTests") }, handler: (ctx, input) => removeTestAuthz(ctx, input) });

/** Publish the draft (every test passing and a change note). May pause AI ratings. Audited. */
export const publish = mutation({ args: { assistant, note: v.string() }, handler: (ctx, input) => publishAssistant(ctx, input) });

/** Publish an earlier version again as a new one. May pause AI ratings. Audited. */
export const rollback = mutation({ args: { assistant, version: v.number() }, handler: (ctx, input) => rollbackAssistant(ctx, input) });
