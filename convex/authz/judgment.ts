import { ConvexError } from "convex/values";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

/**
 * JM1: the Judgment model's configuration (prototype judgment.js, `#/operator/judgment`).
 *
 * CONTRACT (published before the implementation). Every function is operator-only (`operator.aiConfig`, area
 * `judgment`, through `operatorRead`), and every change writes its audit entry in the same transaction.
 *  - `judgmentSettings(ctx)`: the settings every Evaluation must store (provider, model id, question-set version and
 *    thresholds). Server-internal, no capability: T2 stamps each Evaluation with it. TODO(T2).
 *  - `liveQuestionSet(ctx)`: the live version's number, wording and generic anchors (v1 from code until one publishes).
 *  - `readJudgmentConfig(ctx)`: the settings as one operator payload: provider, model, thresholds, usage limits, the
 *    live version and whether a draft exists. Audited read.
 *  - `readQuestionSets(ctx)`: the live set's and the draft's questions and anchors, and every version with its change
 *    note, when it was published and its evaluation result. Audited read.
 *  - `readEvaluation(ctx)`: the evaluation run (simulated, over the draft if there is one, else the live set) and every
 *    example with its expected answer, its simulated answer and pass or fail; starters first. Audited read.
 *  - `setJudgmentModel(ctx, { provider, model, note })`: a provider or model change (core `checkModelChoice`) with a
 *    required change note. Pauses AI ratings (CP1 `pauseRatings`, reason `provider` or `model`) in the same mutation.
 *  - `setJudgmentThresholds(ctx, { yes, no })`: within the guarded bounds (core `checkThresholds`); refused otherwise.
 *    A change pauses AI ratings (reason `threshold`); the same values are no change and do nothing.
 *  - `setUsageLimits(ctx, { dailyCap, monthlyBudget })`: core `checkUsageLimits`. Audited; no pause (limits don't
 *    change how anything is judged).
 *  - `startQuestionSetDraft` / `saveQuestionSetDraft({ questions, anchors })` / `discardQuestionSetDraft`: one draft
 *    at a time, copied from the live set; saving runs core `checkQuestionSetDraft`. Each is audited.
 *  - `publishQuestionSet(ctx, { note })`: needs a draft that differs from the live set, a change note, nothing that
 *    judges the person, and the evaluation set at or above the target, re-run here on the server (never a client's
 *    result). The draft becomes the live version (live + 1) with its note and result; the old live one is archived.
 *    Pauses AI ratings (reason `question_set`) in the same mutation.
 *  - `addExample` / `editExample` / `removeExample`: the operator's synthetic examples (core `checkExample`: must be
 *    marked `synthetic: true`). Starters live in code and can't be edited or removed. Audited.
 *  - Notices: "How AI ratings work is changing" goes to every approved company's Admins and to the candidates whose
 *    evidence is shared where ratings are on, through NT1's outbox. NT1 doesn't exist yet, so nothing is sent and the
 *    history says nothing about notices. TODO(NT1).
 * No function takes, reads, stores or returns a key or secret.
 */

const notBuilt = (): never => {
  throw new ConvexError("forbidden");
};

export type JudgmentSettings = { provider: string; model: string; questionSetVersion: number; yes: number; no: number };
export async function judgmentSettings(_ctx: QueryCtx): Promise<JudgmentSettings> {
  return notBuilt();
}

export type LiveQuestionSet = { version: number; questions: Record<string, string>; anchors: string[] };
export async function liveQuestionSet(_ctx: QueryCtx): Promise<LiveQuestionSet> {
  return notBuilt();
}

export async function readJudgmentConfig(_ctx: MutationCtx): Promise<unknown> {
  return notBuilt();
}
export async function readQuestionSets(_ctx: MutationCtx): Promise<unknown> {
  return notBuilt();
}
export async function readEvaluation(_ctx: MutationCtx): Promise<unknown> {
  return notBuilt();
}

export async function setJudgmentModel(_ctx: MutationCtx, _input: { provider: string; model: string; note: string }): Promise<void> {
  notBuilt();
}
export async function setJudgmentThresholds(_ctx: MutationCtx, _input: { yes: number; no: number }): Promise<void> {
  notBuilt();
}
export async function setUsageLimits(_ctx: MutationCtx, _input: { dailyCap: number; monthlyBudget: number }): Promise<void> {
  notBuilt();
}

export async function startQuestionSetDraft(_ctx: MutationCtx): Promise<void> {
  notBuilt();
}
export async function saveQuestionSetDraft(_ctx: MutationCtx, _input: { questions: Record<string, string>; anchors: string[] }): Promise<void> {
  notBuilt();
}
export async function discardQuestionSetDraft(_ctx: MutationCtx): Promise<void> {
  notBuilt();
}
export async function publishQuestionSet(_ctx: MutationCtx, _input: { note: string }): Promise<void> {
  notBuilt();
}

export type ExampleInput = { question: string; input: string; expect: string; synthetic: boolean };
export async function addExample(_ctx: MutationCtx, _input: ExampleInput): Promise<void> {
  notBuilt();
}
export async function editExample(_ctx: MutationCtx, _input: ExampleInput & { id: Id<"evaluationCases"> }): Promise<void> {
  notBuilt();
}
export async function removeExample(_ctx: MutationCtx, _input: { id: Id<"evaluationCases"> }): Promise<void> {
  notBuilt();
}

/** e2e setup and cleanup only (`e2eSeed.clearJudgment`): the code defaults, v1 live, no examples, as on a new instance. */
export async function clearJudgmentForE2e(_ctx: MutationCtx): Promise<number> {
  return notBuilt();
}
