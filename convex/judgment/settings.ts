import { v } from "convex/values";
import { mutation } from "../_generated/server";
import {
  addExample as addExampleAuthz,
  discardQuestionSetDraft,
  editExample as editExampleAuthz,
  publishQuestionSet,
  readEvaluation,
  readJudgmentConfig,
  readQuestionSets,
  removeExample as removeExampleAuthz,
  saveQuestionSetDraft,
  setJudgmentModel,
  setJudgmentThresholds,
  setUsageLimits,
  startQuestionSetDraft,
} from "../authz/judgment";

/**
 * JM1: the operator's Judgment model page. Each function hands the request to convex/authz, which authorizes it (operator
 * only), reads or writes the protected tables, pauses AI ratings where the change requires it and audits, all in the
 * same transaction. Nothing here reads a protected table. The reads are mutations only because they are audited. No
 * argument is, or could carry, a key.
 */

/** The settings: provider, model, thresholds, usage limits, the live version and whether a draft exists. Audited. */
export const readConfig = mutation({ args: {}, handler: (ctx) => readJudgmentConfig(ctx) });

/** The live set and the draft (questions and anchors), and every version. Audited. */
export const readQuestions = mutation({ args: {}, handler: (ctx) => readQuestionSets(ctx) });

/** The simulated evaluation run and every example with its result. Audited. */
export const readExamples = mutation({ args: {}, handler: (ctx) => readEvaluation(ctx) });

/** Change the provider or model (a note is required). Pauses AI ratings. Audited. */
export const setModel = mutation({
  args: { provider: v.string(), model: v.string(), note: v.string() },
  handler: (ctx, input) => setJudgmentModel(ctx, input),
});

/** Change the decision thresholds, within the guarded bounds. Pauses AI ratings. Audited. */
export const setThresholds = mutation({
  args: { yes: v.number(), no: v.number() },
  handler: (ctx, input) => setJudgmentThresholds(ctx, input),
});

/** Change the daily request cap and the monthly spend cap. Audited. */
export const setLimits = mutation({
  args: { dailyCap: v.number(), monthlyBudget: v.number() },
  handler: (ctx, input) => setUsageLimits(ctx, input),
});

/** Start a draft copied from the live question set. Audited. */
export const startDraft = mutation({ args: {}, handler: (ctx) => startQuestionSetDraft(ctx) });

/** Save the draft's wording and anchors. Audited. */
export const saveDraft = mutation({
  args: { questions: v.record(v.string(), v.string()), anchors: v.array(v.string()) },
  handler: (ctx, input) => saveQuestionSetDraft(ctx, input),
});

/** Discard the draft. Audited. */
export const discardDraft = mutation({ args: {}, handler: (ctx) => discardQuestionSetDraft(ctx) });

/** Publish the draft (a change note and the evaluation set at or above the target). Pauses AI ratings. Audited. */
export const publish = mutation({ args: { note: v.string() }, handler: (ctx, input) => publishQuestionSet(ctx, input) });

const example = { question: v.string(), input: v.string(), expect: v.string(), synthetic: v.boolean() };

/** Add a synthetic evaluation example. Audited. */
export const addExample = mutation({ args: example, handler: (ctx, input) => addExampleAuthz(ctx, input) });

/** Edit one of the operator's examples. Audited. */
export const editExample = mutation({ args: { id: v.id("evaluationCases"), ...example }, handler: (ctx, input) => editExampleAuthz(ctx, input) });

/** Remove one of the operator's examples. Audited. */
export const removeExample = mutation({ args: { id: v.id("evaluationCases") }, handler: (ctx, input) => removeExampleAuthz(ctx, input) });
