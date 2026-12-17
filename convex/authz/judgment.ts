import {
  ANCHORS_V1,
  EXAMPLES_MAX,
  JUDGMENT_DEFAULTS,
  JUDGMENT_MODELS,
  JUDGMENT_PROVIDER_IDS,
  QUESTION_KEYS,
  QUESTION_SET_V1,
  QUESTION_SET_V1_VERSION,
  STARTER_EXAMPLES,
  changeNote,
  checkExample,
  checkModelChoice,
  checkQuestionSetDraft,
  checkSettingsInForce,
  checkThresholds,
  checkUsageLimits,
  sameExample,
  type SettingsProblem,
  type EvaluationExample,
  type QuestionKey,
} from "@truthboard/core";
// The simulated judge is not in the core index: only this file may run it (import-boundary rule).
import { runEvaluation } from "@truthboard/core/simulated-judge";
import { ConvexError } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { auditText, pauseRatings } from "./aiRatings";
import { operatorFields, operatorRead, requireActor } from "./guards";
import { appendAudit } from "./logs";

/**
 * JM1: the Judgment model's configuration (prototype judgment.js, `#/operator/judgment`).
 *
 * CONTRACT (published before the implementation). Every function is operator-only (`operator.aiConfig`, area
 * `judgment`, through `operatorRead`), and every change writes its audit entry in the same transaction.
 *  - `judgmentSettings(ctx)`: the settings every Evaluation must store (provider, model id, question-set version and
 *    thresholds), re-checked with the same rules as an operator's change (core `checkSettingsInForce`, and the live
 *    set with `checkQuestionSetDraft`). Anything that fails is `{ ok: false, problem }`, never a fallback: T2 must
 *    stop and judge nothing. Server-internal, no capability: T2 stamps each Evaluation with it. TODO(T2).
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
 *    judges the person, every starter example passing (`starters_failing`) and the operator's own examples at or
 *    above the target (`below_target`), re-run here on the server (never a client's result). The draft becomes the live version (live + 1) with its note and result; the old live one is archived.
 *    Pauses AI ratings (reason `question_set`) in the same mutation.
 *  - `addExample` / `editExample` / `removeExample`: the operator's synthetic examples (core `checkExample`: must be
 *    marked `synthetic: true`; a copy of a starter or another example is refused, `duplicate_example`). Starters live in code and can't be edited or removed. Audited.
 *  - Notices: "How AI ratings work is changing" goes to every approved company's Admins and to the candidates whose
 *    evidence is shared where ratings are on, through NT1's outbox. NT1 doesn't exist yet, so nothing is sent and the
 *    history says nothing about notices. TODO(NT1).
 * No function takes, reads, stores or returns a key or secret.
 */

export type JudgmentSettings =
  | { ok: true; provider: string; model: string; questionSetVersion: number; yes: number; no: number }
  | { ok: false; problem: SettingsProblem | "question_set_invalid" };
export type LiveQuestionSet = { version: number; questions: Record<string, string>; anchors: string[] };
export type ExampleInput = { question: string; input: string; expect: string; synthetic: boolean };

const fail = (code: string): never => {
  throw new ConvexError(code);
};

// ---------- reading the settings ----------

/** The settings rows, oldest first: the oldest is used and any others are removed on the next write. */
async function configRows(ctx: QueryCtx): Promise<Doc<"judgmentConfig">[]> {
  return ctx.db.query("judgmentConfig").withIndex("by_creation_time").take(100);
}

type Config = { provider: string; model: string; yes: number; no: number; dailyCap: number; monthlyBudget: number; updatedAt: number | null };
async function currentConfig(ctx: QueryCtx): Promise<Config> {
  const [row] = await configRows(ctx);
  if (!row) return { ...JUDGMENT_DEFAULTS, updatedAt: null };
  return { provider: row.provider, model: row.model, yes: row.yes, no: row.no, dailyCap: row.dailyCap, monthlyBudget: row.monthlyBudget, updatedAt: row.updatedAt };
}

/** Writes the one settings row (removing any duplicate) with the changed fields. */
async function writeConfig(ctx: MutationCtx, actorId: Id<"users">, changes: Partial<Omit<Config, "updatedAt">>): Promise<void> {
  const rows = await configRows(ctx);
  const current = await currentConfig(ctx);
  const { updatedAt: _ignored, ...kept } = current;
  const fields = { ...kept, ...changes, updatedBy: actorId, updatedAt: Date.now() };
  const [first, ...rest] = rows;
  if (first) await ctx.db.patch(first._id, fields);
  else await ctx.db.insert("judgmentConfig", fields);
  for (const extra of rest) await ctx.db.delete(extra._id);
}

const sets = (ctx: QueryCtx, status: "draft" | "live" | "archived") =>
  ctx.db.query("questionSets").withIndex("by_status_version", (q) => q.eq("status", status)).order("desc");

/** The published live set's row (the highest live version), or null while v1 (in code) is live. */
async function liveRow(ctx: QueryCtx): Promise<Doc<"questionSets"> | null> {
  return sets(ctx, "live").first();
}
async function draftRows(ctx: QueryCtx): Promise<Doc<"questionSets">[]> {
  return sets(ctx, "draft").take(100);
}

export async function liveQuestionSet(ctx: QueryCtx): Promise<LiveQuestionSet> {
  const row = await liveRow(ctx);
  if (!row) return { version: QUESTION_SET_V1_VERSION, questions: { ...QUESTION_SET_V1 }, anchors: [...ANCHORS_V1] };
  return { version: row.version, questions: { ...row.questions }, anchors: [...row.anchors] };
}

/**
 * The settings in force, re-checked: a stored provider that isn't available, a model off its list, thresholds out of
 * bounds or a live question set that no longer passes the draft checks is a refusal. T2 must stop on `ok: false` and
 * judge nothing; there is no fallback to the defaults.
 */
export async function judgmentSettings(ctx: QueryCtx): Promise<JudgmentSettings> {
  const config = await currentConfig(ctx);
  const inForce = checkSettingsInForce(config);
  if ("problem" in inForce) return { ok: false, problem: inForce.problem };
  const live = await liveQuestionSet(ctx);
  if ("problem" in checkQuestionSetDraft({ questions: live.questions, anchors: live.anchors })) return { ok: false, problem: "question_set_invalid" };
  return { ok: true, provider: inForce.provider, model: inForce.model, questionSetVersion: live.version, yes: inForce.yes, no: inForce.no };
}

/** The operator's examples, oldest first. One past the cap is read, so a set over the cap (only a bug) is seen. */
async function exampleRows(ctx: QueryCtx): Promise<Doc<"evaluationCases">[]> {
  // 201 = EXAMPLES_MAX + 1 (a test pins EXAMPLES_MAX).
  return ctx.db.query("evaluationCases").withIndex("by_creation_time").take(201);
}

/** An example row as the run reads it, or null if it no longer passes the checks (it then counts as failed). */
const checkedRow = (row: Doc<"evaluationCases">): EvaluationExample | null => {
  const checked = checkExample({ question: row.question, input: row.input, expect: row.expect, synthetic: row.synthetic });
  return "problem" in checked ? null : checked;
};

/**
 * Runs the starters (core adds them; every one must pass) and the operator's examples (at or above the target) under
 * the wording. A row that fails the checks is passed as null and counts as a failure.
 */
function evaluate(rows: readonly Doc<"evaluationCases">[], wording: Partial<Record<QuestionKey, string>>) {
  const checked = rows.map(checkedRow);
  return { checked, run: runEvaluation(checked, wording) };
}

// ---------- the operator's reads ----------

type ConfigView = {
  kind: "config";
  provider: string | null;
  model: string | null;
  yesThreshold: number;
  noThreshold: number;
  dailyCap: number;
  monthlyBudget: number;
  version: number;
  hasDraft: boolean;
  updatedAt: number | null;
};

/** (operator.aiConfig, judgment) The settings, the live version and whether a draft exists. Audited. */
export async function readJudgmentConfig(ctx: MutationCtx) {
  return operatorRead(ctx, { op: "operator.aiConfig", area: "judgment" }, async (capability) => {
    const actor = requireActor(capability);
    const config = await currentConfig(ctx);
    const live = await liveQuestionSet(ctx);
    const drafts = await draftRows(ctx);
    await appendAudit(ctx, { actorId: actor.userId, action: "judgment.read", targetKind: "judgment", targetId: "config" });
    const view: ConfigView = {
      kind: "config",
      // A stored provider or model no longer on the lists (an older pin) reads as none: the payload names only listed ones.
      provider: (JUDGMENT_PROVIDER_IDS as readonly string[]).includes(config.provider) ? config.provider : null,
      model: JUDGMENT_MODELS.includes(config.model) ? config.model : null,
      yesThreshold: config.yes,
      noThreshold: config.no,
      dailyCap: config.dailyCap,
      monthlyBudget: config.monthlyBudget,
      version: live.version,
      hasDraft: drafts.length > 0,
      updatedAt: config.updatedAt,
    };
    return operatorFields(capability, view, ["kind", "provider", "model", "yesThreshold", "noThreshold", "dailyCap", "monthlyBudget", "version", "hasDraft", "updatedAt"]);
  });
}

/** Any item of the question-set and evaluation lists, as the page reads it. */
export type JudgmentItem = {
  kind?: string;
  status?: string;
  version?: number;
  changeNote?: string | null;
  publishedAt?: number | null;
  passed?: number | null;
  total?: number | null;
  questionKey?: string | null;
  questionText?: string;
  level?: number;
  anchorText?: string;
  _id?: Id<"evaluationCases"> | null;
  starter?: boolean;
  exampleInput?: string | null;
  expected?: string | null;
  result?: string | null;
  pass?: boolean;
  meetsTarget?: boolean;
  startersPassed?: number;
  startersTotal?: number;
};

/** One list item as an operator payload of the one item type, so a list of different items type-checks. */
const item = (capability: Parameters<typeof operatorFields>[0], view: JudgmentItem, fields: readonly (keyof JudgmentItem)[]) =>
  operatorFields<JudgmentItem, keyof JudgmentItem>(capability, view, fields);

type VersionView = { kind: "version"; status: "live" | "archived"; version: number; changeNote: string | null; publishedAt: number | null; passed: number | null; total: number | null };
type QuestionView = { kind: "question"; status: "live" | "draft"; version: number; questionKey: QuestionKey; questionText: string };
type AnchorView = { kind: "anchor"; status: "live" | "draft"; version: number; level: number; anchorText: string };

/**
 * (operator.aiConfig, judgment) Every version (newest first, v1 last), then the live set's questions and anchors, then
 * the draft's, as operator text. Audited.
 */
export async function readQuestionSets(ctx: MutationCtx) {
  return operatorRead(ctx, { op: "operator.aiConfig", area: "judgment" }, async (capability) => {
    const actor = requireActor(capability);
    const live = await liveQuestionSet(ctx);
    const published = [...(await sets(ctx, "live").take(100)), ...(await sets(ctx, "archived").take(1000))];
    const [draft] = await draftRows(ctx);
    await appendAudit(ctx, { actorId: actor.userId, action: "judgment.read", targetKind: "judgment", targetId: "questionSets" });
    const versions: VersionView[] = published
      .sort((a, b) => b.version - a.version)
      .map((row) => ({
        kind: "version",
        status: row.version === live.version ? "live" : "archived",
        version: row.version,
        changeNote: row.changeNote ?? null,
        publishedAt: row.publishedAt ?? null,
        passed: row.evaluation?.passed ?? null,
        total: row.evaluation?.total ?? null,
      }));
    versions.push({ kind: "version", status: live.version === QUESTION_SET_V1_VERSION ? "live" : "archived", version: QUESTION_SET_V1_VERSION, changeNote: null, publishedAt: null, passed: null, total: null });
    const setItems = (status: "live" | "draft", version: number, questions: Record<string, string>, anchors: readonly string[]) => [
      ...QUESTION_KEYS.map((key) => item(capability, { kind: "question", status, version, questionKey: key, questionText: questions[key] ?? "" } as QuestionView, ["kind", "status", "version", "questionKey", "questionText"])),
      ...anchors.map((text, level) => item(capability, { kind: "anchor", status, version, level, anchorText: text } as AnchorView, ["kind", "status", "version", "level", "anchorText"])),
    ];
    return [
      ...versions.map((v) => item(capability, v, ["kind", "status", "version", "changeNote", "publishedAt", "passed", "total"])),
      ...setItems("live", live.version, live.questions, live.anchors),
      ...(draft ? setItems("draft", live.version + 1, draft.questions, draft.anchors) : []),
    ];
  });
}

type RunView = {
  kind: "evaluation"; status: "live" | "draft"; passed: number; total: number; startersPassed: number; startersTotal: number; meetsTarget: boolean;
};
type ExampleView = {
  kind: "example";
  _id: Id<"evaluationCases"> | null;
  starter: boolean;
  questionKey: string | null;
  exampleInput: string | null;
  expected: string | null;
  result: string | null;
  pass: boolean;
};

/**
 * (operator.aiConfig, judgment) The simulated evaluation run over the draft (or the live set), then every example:
 * the starters, then the operator's, each with its expected answer, the simulated answer and pass or fail. Audited.
 */
export async function readEvaluation(ctx: MutationCtx) {
  return operatorRead(ctx, { op: "operator.aiConfig", area: "judgment" }, async (capability) => {
    const actor = requireActor(capability);
    const [draft] = await draftRows(ctx);
    const wording = draft ? draft.questions : (await liveQuestionSet(ctx)).questions;
    const rows = (await exampleRows(ctx)).slice(0, EXAMPLES_MAX);
    const { run, checked } = evaluate(rows, wording);
    await appendAudit(ctx, { actorId: actor.userId, action: "judgment.read", targetKind: "judgment", targetId: "evaluation" });
    const summary: RunView = {
      kind: "evaluation", status: draft ? "draft" : "live", passed: run.passed, total: run.total,
      startersPassed: run.startersPassed, startersTotal: run.startersTotal, meetsTarget: run.meetsTarget,
    };
    const fields = ["kind", "_id", "starter", "questionKey", "exampleInput", "expected", "result", "pass"] as const;
    const starters: ExampleView[] = STARTER_EXAMPLES.map((e, i) => ({
      kind: "example", _id: null, starter: true, questionKey: e.question, exampleInput: e.input, expected: e.expect, result: run.results[i]!.answer, pass: run.results[i]!.pass,
    }));
    const own: ExampleView[] = rows.map((row, i) => {
      const e = checked[i];
      if (!e) return { kind: "example", _id: row._id, starter: false, questionKey: null, exampleInput: null, expected: null, result: null, pass: false };
      const r = run.results[STARTER_EXAMPLES.length + i]!;
      return { kind: "example", _id: row._id, starter: false, questionKey: e.question, exampleInput: e.input, expected: e.expect, result: r.answer, pass: r.pass };
    });
    return [item(capability, summary, ["kind", "status", "passed", "total", "startersPassed", "startersTotal", "meetsTarget"]), ...[...starters, ...own].map((v) => item(capability, v, fields))];
  });
}

// ---------- settings changes ----------

const two = (n: number) => n.toFixed(2);

/**
 * (operator.aiConfig, judgment) Change the provider or model, with a note. Pauses AI ratings in the same mutation
 * (reason `provider` or `model`). Audited.
 */
export async function setJudgmentModel(ctx: MutationCtx, input: { provider: string; model: string; note: string }): Promise<void> {
  await operatorRead(ctx, { op: "operator.aiConfig", area: "judgment" }, async (capability) => {
    const actor = requireActor(capability);
    const note = changeNote(input.note);
    if ("problem" in note) return fail(note.problem);
    const current = await currentConfig(ctx);
    const choice = checkModelChoice(input, current);
    if ("problem" in choice) return fail(choice.problem);
    await writeConfig(ctx, actor.userId, { provider: choice.provider, model: choice.model });
    await appendAudit(ctx, {
      actorId: actor.userId, action: "judgment.model", targetKind: "judgment", targetId: "config",
      reason: auditText(`${current.provider} ${current.model} > ${choice.provider} ${choice.model}: ${note.note}`),
    });
    await pauseRatings(ctx, choice.reason);
    return null;
  });
}

/** (operator.aiConfig, judgment) Change the thresholds within the guarded bounds. Pauses AI ratings. Audited. */
export async function setJudgmentThresholds(ctx: MutationCtx, input: { yes: number; no: number }): Promise<void> {
  await operatorRead(ctx, { op: "operator.aiConfig", area: "judgment" }, async (capability) => {
    const actor = requireActor(capability);
    const checked = checkThresholds(input);
    if ("problem" in checked) return fail(checked.problem);
    const current = await currentConfig(ctx);
    if (checked.yes === current.yes && checked.no === current.no) return fail("no_change");
    await writeConfig(ctx, actor.userId, { yes: checked.yes, no: checked.no });
    await appendAudit(ctx, {
      actorId: actor.userId, action: "judgment.thresholds", targetKind: "judgment", targetId: "config",
      reason: `yes ${two(current.yes)} > ${two(checked.yes)}; no ${two(current.no)} > ${two(checked.no)}`,
    });
    await pauseRatings(ctx, "threshold");
    return null;
  });
}

/** (operator.aiConfig, judgment) Change the usage limits. Audited; no pause (limits don't change how anything is judged). */
export async function setUsageLimits(ctx: MutationCtx, input: { dailyCap: number; monthlyBudget: number }): Promise<void> {
  await operatorRead(ctx, { op: "operator.aiConfig", area: "judgment" }, async (capability) => {
    const actor = requireActor(capability);
    const checked = checkUsageLimits(input);
    if ("problem" in checked) return fail(checked.problem);
    const current = await currentConfig(ctx);
    if (checked.dailyCap === current.dailyCap && checked.monthlyBudget === current.monthlyBudget) return fail("no_change");
    await writeConfig(ctx, actor.userId, checked);
    await appendAudit(ctx, {
      actorId: actor.userId, action: "judgment.limits", targetKind: "judgment", targetId: "config",
      reason: `daily cap ${current.dailyCap} > ${checked.dailyCap}; monthly budget ${current.monthlyBudget} > ${checked.monthlyBudget}`,
    });
    return null;
  });
}

// ---------- question set drafts and publishing ----------

const sameSet = (a: { questions: Record<string, string>; anchors: readonly string[] }, b: { questions: Record<string, string>; anchors: readonly string[] }) =>
  QUESTION_KEYS.every((key) => a.questions[key] === b.questions[key]) && a.anchors.length === b.anchors.length && a.anchors.every((x, i) => x === b.anchors[i]);

/** (operator.aiConfig, judgment) Start a draft copied from the live set. One at a time. Audited. */
export async function startQuestionSetDraft(ctx: MutationCtx): Promise<void> {
  await operatorRead(ctx, { op: "operator.aiConfig", area: "judgment" }, async (capability) => {
    const actor = requireActor(capability);
    if ((await draftRows(ctx)).length > 0) return fail("draft_exists");
    const live = await liveQuestionSet(ctx);
    const now = Date.now();
    await ctx.db.insert("questionSets", {
      status: "draft", version: live.version + 1, questions: live.questions as Doc<"questionSets">["questions"], anchors: live.anchors,
      createdBy: actor.userId, createdAt: now, updatedAt: now,
    });
    await appendAudit(ctx, { actorId: actor.userId, action: "judgment.draft.start", targetKind: "judgment", targetId: "questionSet", reason: `from v${live.version}` });
    return null;
  });
}

/** (operator.aiConfig, judgment) Save the draft's wording and anchors (core `checkQuestionSetDraft`). Audited. */
export async function saveQuestionSetDraft(ctx: MutationCtx, input: { questions: Record<string, string>; anchors: string[] }): Promise<void> {
  await operatorRead(ctx, { op: "operator.aiConfig", area: "judgment" }, async (capability) => {
    const actor = requireActor(capability);
    const [draft] = await draftRows(ctx);
    if (!draft) return fail("no_draft");
    const checked = checkQuestionSetDraft(input);
    if ("problem" in checked) return fail(checked.problem);
    await ctx.db.patch(draft._id, { questions: { ...checked.questions }, anchors: [...checked.anchors], updatedAt: Date.now() });
    await appendAudit(ctx, { actorId: actor.userId, action: "judgment.draft.save", targetKind: "judgment", targetId: "questionSet" });
    return null;
  });
}

/** (operator.aiConfig, judgment) Discard the draft. Audited. */
export async function discardQuestionSetDraft(ctx: MutationCtx): Promise<void> {
  await operatorRead(ctx, { op: "operator.aiConfig", area: "judgment" }, async (capability) => {
    const actor = requireActor(capability);
    const drafts = await draftRows(ctx);
    if (drafts.length === 0) return fail("no_draft");
    for (const row of drafts) await ctx.db.delete(row._id);
    await appendAudit(ctx, { actorId: actor.userId, action: "judgment.draft.discard", targetKind: "judgment", targetId: "questionSet" });
    return null;
  });
}

/**
 * (operator.aiConfig, judgment) Publish the draft: it must differ from the live set, carry a change note, pass the
 * person rule again, pass every starter example and hold the operator's own examples at or above the target, run here.
 * It becomes the next live version with its note and result, the old live version is archived, and AI ratings are
 * paused in the same mutation. Audited.
 */
export async function publishQuestionSet(ctx: MutationCtx, input: { note: string }): Promise<void> {
  await operatorRead(ctx, { op: "operator.aiConfig", area: "judgment" }, async (capability) => {
    const actor = requireActor(capability);
    const [draft, ...otherDrafts] = await draftRows(ctx);
    if (!draft) return fail("no_draft");
    const live = await liveQuestionSet(ctx);
    if (sameSet(draft, live)) return fail("no_changes");
    const note = changeNote(input.note);
    if ("problem" in note) return fail(note.problem);
    // The draft row is re-checked whatever wrote it: every question worded, five anchors, nothing about the person.
    const checked = checkQuestionSetDraft({ questions: draft.questions, anchors: draft.anchors });
    if ("problem" in checked) return fail(checked.problem);
    const rows = await exampleRows(ctx);
    if (rows.length > EXAMPLES_MAX) return fail("too_many_examples");
    const { run: result } = evaluate(rows, checked.questions);
    if (!result.startersPass) return fail("starters_failing");
    if (!result.meetsTarget) return fail("below_target");
    const now = Date.now();
    const version = live.version + 1;
    for (const row of await sets(ctx, "live").take(100)) await ctx.db.patch(row._id, { status: "archived", updatedAt: now });
    await ctx.db.patch(draft._id, {
      status: "live", version, questions: { ...checked.questions }, anchors: [...checked.anchors], changeNote: note.note,
      evaluation: { passed: result.passed, total: result.total }, publishedBy: actor.userId, publishedAt: now, updatedAt: now,
    });
    for (const row of otherDrafts) await ctx.db.delete(row._id);
    await appendAudit(ctx, {
      actorId: actor.userId, action: "judgment.publish", targetKind: "judgment", targetId: "questionSet",
      reason: auditText(`v${version}, ${result.passed} of ${result.total}: ${note.note}`),
    });
    await pauseRatings(ctx, "question_set");
    // TODO(NT1): send "How AI ratings work is changing" to every approved company's Admins and to the candidates whose
    // evidence is shared where ratings are on, through the outbox, and add "Notices sent to N companies and M
    // candidates" to the history. The same applies to the model and threshold changes above.
    return null;
  });
}

// ---------- the evaluation set ----------

/** A copy of a starter or of another of the operator's examples (`except` is the row being edited): it adds no evidence. */
const isDuplicate = (e: EvaluationExample, rows: readonly Doc<"evaluationCases">[], except: Id<"evaluationCases"> | null) =>
  STARTER_EXAMPLES.some((s) => sameExample(e, s)) || rows.some((r) => r._id !== except && sameExample(e, r));

/** (operator.aiConfig, judgment) Add a synthetic example (core `checkExample`), up to the cap. Audited. */
export async function addExample(ctx: MutationCtx, input: ExampleInput): Promise<void> {
  await operatorRead(ctx, { op: "operator.aiConfig", area: "judgment" }, async (capability) => {
    const actor = requireActor(capability);
    const checked = checkExample(input);
    if ("problem" in checked) return fail(checked.problem);
    const rows = await exampleRows(ctx);
    if (isDuplicate(checked, rows, null)) return fail("duplicate_example");
    if (rows.length >= EXAMPLES_MAX) return fail("too_many_examples");
    const now = Date.now();
    const id = await ctx.db.insert("evaluationCases", { ...checked, synthetic: true, createdBy: actor.userId, createdAt: now, updatedAt: now });
    await appendAudit(ctx, { actorId: actor.userId, action: "judgment.example.add", targetKind: "evaluationCase", targetId: id, reason: checked.question });
    return null;
  });
}

/** (operator.aiConfig, judgment) Edit one of the operator's examples. Starters are in code and can't be edited. Audited. */
export async function editExample(ctx: MutationCtx, input: ExampleInput & { id: Id<"evaluationCases"> }): Promise<void> {
  await operatorRead(ctx, { op: "operator.aiConfig", area: "judgment" }, async (capability) => {
    const actor = requireActor(capability);
    const row = await ctx.db.get(input.id);
    if (!row) return fail("not_found");
    const checked = checkExample(input);
    if ("problem" in checked) return fail(checked.problem);
    if (isDuplicate(checked, await exampleRows(ctx), row._id)) return fail("duplicate_example");
    await ctx.db.patch(row._id, { ...checked, synthetic: true, updatedAt: Date.now() });
    await appendAudit(ctx, { actorId: actor.userId, action: "judgment.example.edit", targetKind: "evaluationCase", targetId: row._id, reason: checked.question });
    return null;
  });
}

/** (operator.aiConfig, judgment) Remove one of the operator's examples. Audited. */
export async function removeExample(ctx: MutationCtx, input: { id: Id<"evaluationCases"> }): Promise<void> {
  await operatorRead(ctx, { op: "operator.aiConfig", area: "judgment" }, async (capability) => {
    const actor = requireActor(capability);
    const row = await ctx.db.get(input.id);
    if (!row) return fail("not_found");
    await ctx.db.delete(row._id);
    await appendAudit(ctx, { actorId: actor.userId, action: "judgment.example.remove", targetKind: "evaluationCase", targetId: row._id });
    return null;
  });
}

/** e2e setup and cleanup only (`e2eSeed.clearJudgment`): the code defaults, v1 live, no examples, as on a new instance. */
export async function clearJudgmentForE2e(ctx: MutationCtx): Promise<number> {
  const rows = [
    ...(await configRows(ctx)),
    ...(await sets(ctx, "draft").take(1000)),
    ...(await sets(ctx, "live").take(1000)),
    ...(await sets(ctx, "archived").take(1000)),
    ...(await ctx.db.query("evaluationCases").withIndex("by_creation_time").take(1000)),
  ];
  for (const row of rows) await ctx.db.delete(row._id);
  return rows.length;
}
