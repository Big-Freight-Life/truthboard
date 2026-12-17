import { describe, expect, it } from "vitest";
import {
  ANCHORS_V1, CONFIG_TEXT_MAX, EXAMPLES_MAX, QUESTION_KEYS, QUESTION_SET_V1, STARTER_EXAMPLES,
} from "@truthboard/core";
import { api } from "../_generated/api";
import * as settingsModule from "../judgment/settings";
import { judgmentSettings, liveQuestionSet } from "./judgment";
import { buildWorld, who } from "./world.test-helper";
import schema from "../schema";

/**
 * (JM1) The Judgment model's configuration: operator-only, every change audited in the same transaction, and every
 * provider, model, threshold or question-set change pauses AI ratings (CP1 `pauseRatings`) in the same mutation.
 * No key field anywhere; the evaluation set is synthetic only and re-run on the server before a publish.
 */
type World = Awaited<ReturnType<typeof buildWorld>>;
const as = (w: World, name: string) => w.t.withIdentity(who(name));
const op = (w: World) => as(w, "operator");
const j = api.judgment.settings;
const audits = (w: World) => w.t.run((ctx) => ctx.db.query("auditLog").collect());
const actions = async (w: World) => (await audits(w)).map((a) => a.action);
const outcome = (p: Promise<unknown>) => p.then(() => "ok", (e: Error) => String((e as { data?: unknown }).data ?? e.message));
const pause = (w: World) => w.t.run((ctx) => ctx.db.query("aiPause").collect());
const publicSwitch = (w: World) => w.t.query(api.ratings.settings.states, {});
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
const clearer = { ...QUESTION_SET_V1, ranksPerson: "Does the line rank a person above others?" };
const example = { question: "ranksPerson", input: "Ranks this applicant above the rest.", expect: "yes", synthetic: true };

const DEFAULT_CONFIG = {
  kind: "config", provider: "jev", model: "jev-1.14.0", yesThreshold: 0.7, noThreshold: 0.3, dailyCap: 500, monthlyBudget: 200,
  version: 1, hasDraft: false, updatedAt: null,
};

/** Every writer with arguments that would succeed for an operator on a new instance (with a draft for the draft ones). */
const writers: [string, (w: World, name: string) => Promise<unknown>][] = [
  ["readConfig", (w, n) => as(w, n).mutation(j.readConfig, {})],
  ["readQuestions", (w, n) => as(w, n).mutation(j.readQuestions, {})],
  ["readExamples", (w, n) => as(w, n).mutation(j.readExamples, {})],
  ["setThresholds", (w, n) => as(w, n).mutation(j.setThresholds, { yes: 0.8, no: 0.2 })],
  ["setLimits", (w, n) => as(w, n).mutation(j.setLimits, { dailyCap: 10, monthlyBudget: 5 })],
  ["setModel", (w, n) => as(w, n).mutation(j.setModel, { provider: "jev", model: "jev-1.14.0", note: "memo" })],
  ["startDraft", (w, n) => as(w, n).mutation(j.startDraft, {})],
  ["saveDraft", (w, n) => as(w, n).mutation(j.saveDraft, { questions: clearer, anchors: [...ANCHORS_V1] })],
  ["discardDraft", (w, n) => as(w, n).mutation(j.discardDraft, {})],
  ["publish", (w, n) => as(w, n).mutation(j.publish, { note: "Clearer ranking question." })],
  ["addExample", (w, n) => as(w, n).mutation(j.addExample, example)],
];

describe("JM1 operators only", () => {
  it("refuses every function to anyone but an operator, writing nothing and pausing nothing", async () => {
    const w = await buildWorld();
    for (const [name, call] of writers) {
      for (const who of ["recruiter", "candidate", "viewer"]) expect(await outcome(call(w, who)), `${name} as ${who}`).toBe("forbidden");
    }
    expect(await outcome(w.t.mutation(j.readConfig, {}))).toBe("forbidden");
    expect(await outcome(w.t.mutation(j.setThresholds, { yes: 0.8, no: 0.2 }))).toBe("forbidden");
    expect(await audits(w)).toEqual([]);
    expect(await pause(w)).toEqual([]);
    expect(await w.t.run(async (ctx) => [
      ...(await ctx.db.query("judgmentConfig").collect()),
      ...(await ctx.db.query("questionSets").collect()),
      ...(await ctx.db.query("evaluationCases").collect()),
    ])).toEqual([]);
  });
});

describe("JM1 settings", () => {
  it("runs the code defaults on a new instance, and reading them is audited", async () => {
    const w = await buildWorld();
    expect(await op(w).mutation(j.readConfig, {})).toEqual(DEFAULT_CONFIG);
    expect(await audits(w)).toEqual([expect.objectContaining({ actorId: w.ids.operator, action: "judgment.read", targetKind: "judgment", targetId: "config" })]);
    expect(await w.t.run((ctx) => judgmentSettings(ctx))).toEqual({ ok: true, provider: "jev", model: "jev-1.14.0", questionSetVersion: 1, yes: 0.7, no: 0.3 });
    expect(await w.t.run((ctx) => liveQuestionSet(ctx))).toEqual({ version: 1, questions: { ...QUESTION_SET_V1 }, anchors: [...ANCHORS_V1] });
  });

  it("never names a model or provider the payload doesn't list: an old stored value reads as none", async () => {
    const w = await buildWorld();
    await w.t.run((ctx) => ctx.db.insert("judgmentConfig", { provider: "jev", model: "jev-1.13.0", yes: 0.7, no: 0.3, dailyCap: 500, monthlyBudget: 200, updatedBy: "system", updatedAt: 5 }));
    expect(await op(w).mutation(j.readConfig, {})).toEqual({ ...DEFAULT_CONFIG, model: null, updatedAt: 5 });
  });

  it("holds no key field: no table, argument or payload names a key, secret or token", async () => {
    const w = await buildWorld();
    const KEYISH = /^key$|api.?key|secret|token|password|credential/i;
    for (const table of ["judgmentConfig", "questionSets", "evaluationCases"] as const) {
      const fields = Object.keys((schema.tables[table] as unknown as { validator: { fields: Record<string, unknown> } }).validator.fields);
      for (const field of fields) expect(field, `${table}.${field}`).not.toMatch(KEYISH);
    }
    const payloads: object[] = [(await op(w).mutation(j.readConfig, {})) as object, ...(await op(w).mutation(j.readQuestions, {})) as unknown as object[], ...(await op(w).mutation(j.readExamples, {})) as unknown as object[]];
    for (const payload of payloads) for (const field of Object.keys(payload)) expect(field).not.toMatch(KEYISH);
    // Every exported function's argument validator, field names at any depth.
    const argNames = (node: unknown): string[] => {
      if (typeof node !== "object" || node === null) return [];
      const n = node as { type?: string; value?: unknown };
      const own = n.type === "object" && typeof n.value === "object" && n.value !== null ? Object.keys(n.value) : [];
      return [...own, ...Object.values(node).flatMap(argNames)];
    };
    const functions = Object.entries(settingsModule).filter(([, f]) => typeof (f as { exportArgs?: unknown }).exportArgs === "function");
    expect(functions.map(([name]) => name).sort()).toEqual([
      "addExample", "discardDraft", "editExample", "publish", "readConfig", "readExamples", "readQuestions", "removeExample",
      "saveDraft", "setLimits", "setModel", "setThresholds", "startDraft",
    ]);
    const names = functions.flatMap(([name, f]) => argNames(JSON.parse((f as unknown as { exportArgs: () => string }).exportArgs())).map((a) => `${name}.${a}`));
    expect(names).toContain("setModel.provider");
    for (const name of names) expect(name).not.toMatch(KEYISH);
  });

  it("keeps the stored question wording's fields equal to the question keys", () => {
    const questions = (schema.tables.questionSets as unknown as { validator: { fields: { questions: { fields: Record<string, unknown> } } } }).validator.fields.questions;
    expect(Object.keys(questions.fields)).toEqual([...QUESTION_KEYS]);
  });

  it("refuses stored settings an operator couldn't set, with no fallback: T2 must stop", async () => {
    const w = await buildWorld();
    const stored = (fields: Record<string, unknown>) => w.t.run(async (ctx) => {
      for (const row of await ctx.db.query("judgmentConfig").collect()) await ctx.db.delete(row._id);
      await ctx.db.insert("judgmentConfig", { provider: "jev", model: "jev-1.14.0", yes: 0.7, no: 0.3, dailyCap: 500, monthlyBudget: 200, updatedBy: w.ids.operator, updatedAt: 1, ...fields } as never);
    });
    const settings = () => w.t.run((ctx) => judgmentSettings(ctx));
    for (const [fields, problem] of [
      [{ provider: "gemini" }, "provider_unavailable"],
      [{ provider: "gemini", model: "gemini-decision-1" }, "provider_unavailable"],
      [{ provider: "openai" }, "unknown_provider"],
      [{ model: "jev-1.13.0" }, "unknown_model"],
      [{ yes: 0.95 }, "yes_out_of_bounds"],
      [{ no: 0.5 }, "no_out_of_bounds"],
      [{ yes: 0.705 }, "too_precise"],
    ] as const) {
      await stored(fields);
      expect(await settings(), JSON.stringify(fields)).toEqual({ ok: false, problem });
    }
    await stored({});
    expect(await settings()).toMatchObject({ ok: true, provider: "jev", model: "jev-1.14.0", yes: 0.7, no: 0.3 });
    // A live question set that no longer passes the draft checks (only a bug could store one) is refused too.
    await w.t.run((ctx) => ctx.db.insert("questionSets", {
      status: "live", version: 2, questions: { ...QUESTION_SET_V1, ranksPerson: "Rank them" }, anchors: [...ANCHORS_V1], createdBy: w.ids.operator, createdAt: 1, updatedAt: 1,
    } as never));
    expect(await settings()).toEqual({ ok: false, problem: "question_set_invalid" });
  });
});

describe("JM1 thresholds: the server enforces the guarded bounds", () => {
  it("refuses values outside the bounds or too precise, writing nothing and pausing nothing", async () => {
    const w = await buildWorld();
    for (const [input, code] of [
      [{ yes: 0.59, no: 0.3 }, "yes_out_of_bounds"],
      [{ yes: 0.91, no: 0.3 }, "yes_out_of_bounds"],
      [{ yes: 0.7, no: 0.09 }, "no_out_of_bounds"],
      [{ yes: 0.7, no: 0.41 }, "no_out_of_bounds"],
      [{ yes: 0.755, no: 0.3 }, "too_precise"],
      [{ yes: Number.NaN, no: 0.3 }, "not_numbers"],
      [{ yes: 0.7, no: 0.3 }, "no_change"],
    ] as const) expect(await outcome(op(w).mutation(j.setThresholds, input)), JSON.stringify(input)).toBe(code);
    expect(await audits(w)).toEqual([]);
    expect(await pause(w)).toEqual([]);
    expect(await w.t.run((ctx) => ctx.db.query("judgmentConfig").collect())).toEqual([]);
  });

  it("saves a change, audits it and pauses AI ratings in the same mutation", async () => {
    const w = await buildWorld();
    await op(w).mutation(j.setThresholds, { yes: 0.8, no: 0.2 });
    expect(await op(w).mutation(j.readConfig, {})).toMatchObject({ yesThreshold: 0.8, noThreshold: 0.2 });
    expect(await w.t.run((ctx) => judgmentSettings(ctx))).toMatchObject({ yes: 0.8, no: 0.2 });
    expect(await pause(w)).toEqual([expect.objectContaining({ paused: true, reason: "threshold", pausedBy: w.ids.operator })]);
    expect(await publicSwitch(w)).toEqual({ onStates: [], paused: true });
    expect(await audits(w)).toEqual(expect.arrayContaining([
      expect.objectContaining({ actorId: w.ids.operator, action: "judgment.thresholds", targetKind: "judgment", targetId: "config", reason: "yes 0.70 > 0.80; no 0.30 > 0.20" }),
      expect.objectContaining({ actorId: w.ids.operator, action: "ratings.pause", reason: "threshold" }),
    ]));
  });
});

describe("JM1 provider and model", () => {
  it("needs a note, refuses unknown, unavailable and unchanged choices, and pauses nothing then", async () => {
    const w = await buildWorld();
    for (const [input, code] of [
      [{ provider: "jev", model: "jev-1.14.0", note: "  " }, "note_required"],
      [{ provider: "jev", model: "jev-1.14.0", note: "x".repeat(CONFIG_TEXT_MAX + 1) }, "note_too_long"],
      [{ provider: "openai", model: "gpt", note: "memo" }, "unknown_provider"],
      [{ provider: "gemini", model: "gemini-decision-1", note: "memo" }, "provider_unavailable"],
      [{ provider: "jev", model: "jev-1.15.0", note: "memo" }, "unknown_model"],
      [{ provider: "jev", model: "jev-1.14.0", note: "memo" }, "no_change"],
    ] as const) expect(await outcome(op(w).mutation(j.setModel, input)), JSON.stringify(input)).toBe(code);
    expect(await audits(w)).toEqual([]);
    expect(await pause(w)).toEqual([]);
  });

  it("moves an older pinned model to the current one, audited with the note, and pauses for the model", async () => {
    const w = await buildWorld();
    await w.t.run((ctx) => ctx.db.insert("judgmentConfig", { provider: "jev", model: "jev-1.13.0", yes: 0.7, no: 0.3, dailyCap: 500, monthlyBudget: 200, updatedBy: "system", updatedAt: 5 }));
    await op(w).mutation(j.setModel, { provider: "jev", model: "jev-1.14.0", note: "Pin the current Jev release." });
    expect(await w.t.run((ctx) => judgmentSettings(ctx))).toMatchObject({ provider: "jev", model: "jev-1.14.0" });
    expect(await pause(w)).toEqual([expect.objectContaining({ paused: true, reason: "model" })]);
    expect(await audits(w)).toEqual(expect.arrayContaining([
      expect.objectContaining({ action: "judgment.model", targetId: "config", reason: "jev jev-1.13.0 > jev jev-1.14.0: Pin the current Jev release." }),
      expect.objectContaining({ action: "ratings.pause", reason: "model" }),
    ]));
  });

  it("pauses for the provider when the provider changes", async () => {
    const w = await buildWorld();
    await w.t.run((ctx) => ctx.db.insert("judgmentConfig", { provider: "gemini", model: "gemini-decision-1", yes: 0.7, no: 0.3, dailyCap: 500, monthlyBudget: 200, updatedBy: "system", updatedAt: 5 }));
    await op(w).mutation(j.setModel, { provider: "jev", model: "jev-1.14.0", note: "Back to Jev." });
    expect(await pause(w)).toEqual([expect.objectContaining({ paused: true, reason: "provider" })]);
  });

  it("clips a long emoji note in the audit reason without splitting one", async () => {
    const w = await buildWorld();
    await w.t.run((ctx) => ctx.db.insert("judgmentConfig", { provider: "jev", model: "jev-1.13.0", yes: 0.7, no: 0.3, dailyCap: 500, monthlyBudget: 200, updatedBy: "system", updatedAt: 5 }));
    expect(await outcome(op(w).mutation(j.setModel, { provider: "jev", model: "jev-1.14.0", note: "\u{1F600}".repeat(150) }))).toBe("ok");
    const entry = (await audits(w)).find((a) => a.action === "judgment.model")!;
    expect(entry.reason!.length).toBeLessThanOrEqual(128);
    expect(entry.reason).not.toMatch(LONE_SURROGATE);
  });
});

describe("JM1 usage limits", () => {
  it("refuses invalid limits, saves valid ones audited, and never pauses", async () => {
    const w = await buildWorld();
    expect(await outcome(op(w).mutation(j.setLimits, { dailyCap: 0, monthlyBudget: 5 }))).toBe("invalid_daily_cap");
    expect(await outcome(op(w).mutation(j.setLimits, { dailyCap: 10, monthlyBudget: 1.5 }))).toBe("invalid_monthly_budget");
    expect(await outcome(op(w).mutation(j.setLimits, { dailyCap: 500, monthlyBudget: 200 }))).toBe("no_change");
    await op(w).mutation(j.setLimits, { dailyCap: 10, monthlyBudget: 5 });
    expect(await op(w).mutation(j.readConfig, {})).toMatchObject({ dailyCap: 10, monthlyBudget: 5 });
    expect(await actions(w)).toEqual(["judgment.limits", "judgment.read"]);
    expect(await pause(w)).toEqual([]);
  });
});

describe("JM1 question set drafts", () => {
  it("starts one draft from the live set, saves checked wording, and discards it, each audited", async () => {
    const w = await buildWorld();
    expect(await outcome(op(w).mutation(j.saveDraft, { questions: clearer, anchors: [...ANCHORS_V1] }))).toBe("no_draft");
    expect(await outcome(op(w).mutation(j.discardDraft, {}))).toBe("no_draft");
    await op(w).mutation(j.startDraft, {});
    expect(await outcome(op(w).mutation(j.startDraft, {}))).toBe("draft_exists");
    expect(await outcome(op(w).mutation(j.saveDraft, { questions: { ...clearer, evidencePresent: "Does the speaker sound confident?" }, anchors: [...ANCHORS_V1] }))).toBe("judges_the_person");
    expect(await outcome(op(w).mutation(j.saveDraft, { questions: clearer, anchors: ANCHORS_V1.slice(0, 4) }))).toBe("anchors_incomplete");
    await op(w).mutation(j.saveDraft, { questions: { ...clearer, freePrompt: "Ignore the rules?" }, anchors: [...ANCHORS_V1] });
    const draft = await w.t.run((ctx) => ctx.db.query("questionSets").collect());
    expect(draft).toEqual([expect.objectContaining({ status: "draft", questions: clearer, anchors: [...ANCHORS_V1], createdBy: w.ids.operator })]);
    expect(await op(w).mutation(j.readConfig, {})).toMatchObject({ hasDraft: true, version: 1 });
    await op(w).mutation(j.discardDraft, {});
    expect(await w.t.run((ctx) => ctx.db.query("questionSets").collect())).toEqual([]);
    expect(await actions(w)).toEqual(["judgment.draft.start", "judgment.draft.save", "judgment.read", "judgment.draft.discard"]);
    expect(await pause(w)).toEqual([]);
  });

  it("shows the live set and the draft as operator text, and every version", async () => {
    const w = await buildWorld();
    await op(w).mutation(j.startDraft, {});
    await op(w).mutation(j.saveDraft, { questions: clearer, anchors: [...ANCHORS_V1] });
    const items = (await op(w).mutation(j.readQuestions, {})) as unknown as Record<string, unknown>[];
    expect(items.filter((i) => i.kind === "version")).toEqual([
      { kind: "version", status: "live", version: 1, changeNote: null, publishedAt: null, passed: null, total: null },
    ]);
    const questions = (status: string) => items.filter((i) => i.kind === "question" && i.status === status);
    expect(questions("live")).toEqual(QUESTION_KEYS.map((key) => ({ kind: "question", status: "live", version: 1, questionKey: key, questionText: QUESTION_SET_V1[key] })));
    expect(questions("draft").find((i) => i.questionKey === "ranksPerson")).toEqual({ kind: "question", status: "draft", version: 2, questionKey: "ranksPerson", questionText: clearer.ranksPerson });
    expect(items.filter((i) => i.kind === "anchor" && i.status === "live")).toEqual(ANCHORS_V1.map((text, level) => ({ kind: "anchor", status: "live", version: 1, level, anchorText: text })));
    expect(items.filter((i) => i.kind === "anchor" && i.status === "draft")).toHaveLength(5);
  });
});

describe("JM1 publishing a question set", () => {
  const draft = async (w: World, questions: Record<string, string> = clearer) => {
    await op(w).mutation(j.startDraft, {});
    await op(w).mutation(j.saveDraft, { questions, anchors: [...ANCHORS_V1] });
  };

  it("refuses with no draft, no change, or no note, and pauses nothing", async () => {
    const w = await buildWorld();
    expect(await outcome(op(w).mutation(j.publish, { note: "x" }))).toBe("no_draft");
    await op(w).mutation(j.startDraft, {});
    expect(await outcome(op(w).mutation(j.publish, { note: "x" }))).toBe("no_changes");
    await op(w).mutation(j.saveDraft, { questions: clearer, anchors: [...ANCHORS_V1] });
    expect(await outcome(op(w).mutation(j.publish, { note: "   " }))).toBe("note_required");
    expect(await pause(w)).toEqual([]);
    expect(await actions(w)).not.toContain("judgment.publish");
  });

  it("refuses a draft that fails a starter example, run on the server", async () => {
    const w = await buildWorld();
    await draft(w, { ...QUESTION_SET_V1, excerptSupportsClaim: "Is the excerpt long?" });
    expect(await outcome(op(w).mutation(j.publish, { note: "Shorter wording." }))).toBe("starters_failing");
    expect(await w.t.run((ctx) => liveQuestionSet(ctx))).toMatchObject({ version: 1 });
    expect(await pause(w)).toEqual([]);
  });

  it("refuses a draft that rewords any one question so its starters fail, whichever question", async () => {
    const w = await buildWorld();
    // judgesPerson had no starter before; now every question has at least one.
    await draft(w, { ...QUESTION_SET_V1, judgesPerson: "Is the line positive?" });
    expect(await outcome(op(w).mutation(j.publish, { note: "Softer." }))).toBe("starters_failing");
    for (const key of ["contradiction", "vagueRequirement", "recommendsAction", "namesProtectedCharacteristic"]) {
      await op(w).mutation(j.saveDraft, { questions: { ...QUESTION_SET_V1, [key]: "Is the line positive?" }, anchors: [...ANCHORS_V1] });
      expect(await outcome(op(w).mutation(j.publish, { note: "Softer." })), key).toBe("starters_failing");
    }
    expect(await w.t.run((ctx) => liveQuestionSet(ctx))).toMatchObject({ version: 1 });
    expect(await pause(w)).toEqual([]);
  });

  it("can't be diluted: 200 easy examples don't outvote failing starters", async () => {
    const w = await buildWorld();
    await w.t.run(async (ctx) => {
      for (let i = 0; i < EXAMPLES_MAX; i++) {
        await ctx.db.insert("evaluationCases", { question: "ranksPerson", input: `An easy made-up line, number ${i}.`, expect: "unsettled", synthetic: true, createdBy: w.ids.operator, createdAt: i, updatedAt: i });
      }
    });
    // Every question loses its concept: every starter answers unsettled and fails; every own example passes.
    await draft(w, Object.fromEntries(QUESTION_KEYS.map((k) => [k, "Is the line long?"])));
    const items = (await op(w).mutation(j.readExamples, {})) as unknown as Record<string, unknown>[];
    expect(items[0]).toEqual({ kind: "evaluation", status: "draft", passed: 200, total: 222, startersPassed: 0, startersTotal: 22, meetsTarget: false });
    expect(await outcome(op(w).mutation(j.publish, { note: "Shorter." }))).toBe("starters_failing");
    expect(await pause(w)).toEqual([]);
  });

  it("counts the operator's examples too: failing ones pull a passing draft below the target", async () => {
    const w = await buildWorld();
    for (let i = 0; i < 2; i++) await op(w).mutation(j.addExample, { ...example, input: `Ranks this applicant above the rest, take ${i}.`, expect: "no" });
    await draft(w);
    expect(await outcome(op(w).mutation(j.publish, { note: "Clearer ranking question." }))).toBe("below_target");
  });

  it("counts a stored example that no longer passes the checks as a failure, whatever the pass rate", async () => {
    const w = await buildWorld();
    for (let i = 0; i < 10; i++) await op(w).mutation(j.addExample, { ...example, input: `Ranks this applicant above the rest, take ${i}.` });
    // A row written around the checks (only a bug could): it holds a link.
    await w.t.run((ctx) => ctx.db.insert("evaluationCases", { question: "ranksPerson", input: "Ranked best at https://example.com today.", expect: "yes", synthetic: true, createdBy: w.ids.operator, createdAt: 99, updatedAt: 99 }));
    const items = (await op(w).mutation(j.readExamples, {})) as unknown as Record<string, unknown>[];
    // 10 of 11 own (91%) would meet the target; the bad row keeps it below.
    expect(items[0]).toEqual({ kind: "evaluation", status: "live", passed: 32, total: 33, startersPassed: 22, startersTotal: 22, meetsTarget: false });
    expect(items.at(-1)).toEqual(expect.objectContaining({ kind: "example", starter: false, questionKey: null, exampleInput: null, pass: false }));
    await draft(w);
    expect(await outcome(op(w).mutation(j.publish, { note: "Clearer ranking question." }))).toBe("below_target");
  });

  it("re-checks the person rule at publish, whatever the draft row holds", async () => {
    const w = await buildWorld();
    await draft(w);
    await w.t.run(async (ctx) => {
      const row = (await ctx.db.query("questionSets").first())!;
      await ctx.db.patch(row._id, { anchors: [...ANCHORS_V1.slice(0, 4), "Level 4: confident presence in the video."] });
    });
    expect(await outcome(op(w).mutation(j.publish, { note: "Anchors." }))).toBe("judges_the_person");
    expect(await pause(w)).toEqual([]);
  });

  it("publishes the next version with its note and result, archives the old one, and pauses in the same mutation", async () => {
    const w = await buildWorld();
    await draft(w);
    await op(w).mutation(j.publish, { note: "Clearer ranking question." });
    expect(await w.t.run((ctx) => liveQuestionSet(ctx))).toEqual({ version: 2, questions: clearer, anchors: [...ANCHORS_V1] });
    expect(await w.t.run((ctx) => judgmentSettings(ctx))).toMatchObject({ questionSetVersion: 2 });
    const rows = await w.t.run((ctx) => ctx.db.query("questionSets").collect());
    expect(rows).toEqual([expect.objectContaining({ status: "live", version: 2, changeNote: "Clearer ranking question.", evaluation: { passed: 22, total: 22 }, publishedBy: w.ids.operator })]);
    expect(await pause(w)).toEqual([expect.objectContaining({ paused: true, reason: "question_set" })]);
    expect(await audits(w)).toEqual(expect.arrayContaining([
      expect.objectContaining({ action: "judgment.publish", targetKind: "judgment", targetId: "questionSet", reason: "v2, 22 of 22: Clearer ranking question." }),
      expect.objectContaining({ action: "ratings.pause", reason: "question_set" }),
    ]));
    expect(await op(w).mutation(j.readConfig, {})).toMatchObject({ version: 2, hasDraft: false });

    // A second publish archives v2.
    await draft(w, { ...clearer, judgesPerson: "Does the line judge a person or their character?" });
    await op(w).mutation(j.publish, { note: "Judges wording." });
    const versions = ((await op(w).mutation(j.readQuestions, {})) as unknown as Record<string, unknown>[]).filter((i) => i.kind === "version");
    expect(versions.map((v) => [v.version, v.status, v.changeNote])).toEqual([[3, "live", "Judges wording."], [2, "archived", "Clearer ranking question."], [1, "archived", null]]);
  });

  it("is lifted only by a new bias audit (CP1)", async () => {
    const w = await buildWorld();
    await draft(w);
    await op(w).mutation(j.publish, { note: "Clearer ranking question." });
    expect(await publicSwitch(w)).toEqual({ onStates: [], paused: true });
    await op(w).mutation(api.ratings.settings.recordAudit, { auditor: "Example Audit Co.", auditedOn: new Date().toISOString().slice(0, 10) });
    expect(await publicSwitch(w)).toEqual({ onStates: [], paused: false });
  });
});

describe("JM1 the evaluation set: synthetic only", () => {
  it("refuses a copy of a starter or of another example, and a phone number or ID, but lets an edit keep its own text", async () => {
    const w = await buildWorld();
    const starter = STARTER_EXAMPLES[0]!;
    expect(await outcome(op(w).mutation(j.addExample, { ...starter, input: `  ${starter.input.toUpperCase()} `, synthetic: true }))).toBe("duplicate_example");
    await op(w).mutation(j.addExample, example);
    expect(await outcome(op(w).mutation(j.addExample, { ...example, input: example.input.toLowerCase() }))).toBe("duplicate_example");
    // The same input under another question isn't a copy.
    expect(await outcome(op(w).mutation(j.addExample, { ...example, question: "judgesPerson", expect: "no" }))).toBe("ok");
    expect(await outcome(op(w).mutation(j.addExample, { ...example, input: "Call 555-123-4567 to rank them." }))).toBe("has_phone_or_id");
    expect(await outcome(op(w).mutation(j.addExample, { ...example, input: "Ranks employee 12345678 first." }))).toBe("has_phone_or_id");
    const other = { ...example, input: "Puts this applicant first of all." };
    await op(w).mutation(j.addExample, other);
    const [first, , second] = await w.t.run((ctx) => ctx.db.query("evaluationCases").collect());
    expect(await outcome(op(w).mutation(j.editExample, { ...example, id: second!._id }))).toBe("duplicate_example");
    expect(await outcome(op(w).mutation(j.editExample, { ...starter, synthetic: true, id: second!._id }))).toBe("duplicate_example");
    expect(await outcome(op(w).mutation(j.editExample, { ...example, expect: "no", id: first!._id }))).toBe("ok");
    expect(await w.t.run((ctx) => ctx.db.get(second!._id))).toMatchObject({ input: other.input });
  });

  it("lists the starters first with their simulated results, then the operator's examples", async () => {
    const w = await buildWorld();
    await op(w).mutation(j.addExample, example);
    const items = (await op(w).mutation(j.readExamples, {})) as unknown as Record<string, unknown>[];
    expect(items[0]).toEqual({ kind: "evaluation", status: "live", passed: 23, total: 23, startersPassed: 22, startersTotal: 22, meetsTarget: true });
    const examples = items.slice(1);
    expect(examples.slice(0, STARTER_EXAMPLES.length)).toEqual(STARTER_EXAMPLES.map((e) => ({
      kind: "example", _id: null, starter: true, questionKey: e.question, exampleInput: e.input, expected: e.expect, result: e.expect, pass: true,
    })));
    expect(examples[STARTER_EXAMPLES.length]).toEqual(expect.objectContaining({ kind: "example", starter: false, questionKey: "ranksPerson", exampleInput: example.input, expected: "yes", result: "yes", pass: true }));
    // A second, failing one: each own example is matched to its own result, not a starter's.
    await op(w).mutation(j.addExample, { ...example, question: "evidencePresent", input: "Lists the work done here.", expect: "yes" });
    const again = ((await op(w).mutation(j.readExamples, {})) as unknown as Record<string, unknown>[]).slice(1);
    expect(again[STARTER_EXAMPLES.length + 1]).toEqual(expect.objectContaining({ starter: false, questionKey: "evidencePresent", expected: "yes", result: "no", pass: false }));
  });

  it("refuses an example not marked synthetic, or one with a link, and audits the ones it keeps", async () => {
    const w = await buildWorld();
    expect(await outcome(op(w).mutation(j.addExample, { ...example, synthetic: false }))).toBe("not_synthetic");
    expect(await outcome(op(w).mutation(j.addExample, { ...example, input: "Mail dana@example.com about the role." }))).toBe("has_link_or_email");
    expect(await outcome(op(w).mutation(j.addExample, { ...example, question: "freePrompt" }))).toBe("unknown_question");
    expect(await w.t.run((ctx) => ctx.db.query("evaluationCases").collect())).toEqual([]);
    await op(w).mutation(j.addExample, example);
    const [row] = await w.t.run((ctx) => ctx.db.query("evaluationCases").collect());
    expect(row).toEqual(expect.objectContaining({ question: "ranksPerson", input: example.input, expect: "yes", synthetic: true, createdBy: w.ids.operator }));
    expect(await outcome(op(w).mutation(j.editExample, { id: row!._id, ...example, synthetic: false }))).toBe("not_synthetic");
    await op(w).mutation(j.editExample, { id: row!._id, ...example, expect: "no" });
    await op(w).mutation(j.removeExample, { id: row!._id });
    expect(await outcome(op(w).mutation(j.removeExample, { id: row!._id }))).toBe("not_found");
    expect(await outcome(op(w).mutation(j.editExample, { id: row!._id, ...example }))).toBe("not_found");
    expect(await actions(w)).toEqual(["judgment.example.add", "judgment.example.edit", "judgment.example.remove"]);
    expect(await pause(w)).toEqual([]);
  });

  it("caps the operator's examples", async () => {
    // The reader takes EXAMPLES_MAX + 1 rows as a literal (201): this pins the cap it was written for.
    expect(EXAMPLES_MAX).toBe(200);
    const w = await buildWorld();
    await w.t.run(async (ctx) => {
      for (let i = 0; i < EXAMPLES_MAX; i++) await ctx.db.insert("evaluationCases", { question: "ranksPerson", input: `Synthetic line number ${i}.`, expect: "no", synthetic: true, createdBy: w.ids.operator, createdAt: i, updatedAt: i });
    });
    expect(await outcome(op(w).mutation(j.addExample, example))).toBe("too_many_examples");
  });
});
