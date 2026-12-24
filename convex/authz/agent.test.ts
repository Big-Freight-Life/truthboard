import { describe, expect, it } from "vitest";
import {
  ASSISTANT_KEYS, GATHER_DEFAULTS, OWN_TESTS_MAX, STARTER_TESTS, assistantDefaults, generalDefaults,
} from "@truthboard/core";
import { rubricState, supportState } from "../../packages/judgment/state";
import { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import * as settingsModule from "../agent/settings";
import { assistantInForce, gatherInForce } from "./agent";
import { buildWorld, who } from "./world.test-helper";
import schema from "../schema";

/**
 * (AG1) The Agent's configuration: operator-only, every change audited in the same transaction, the locked rules,
 * tools and guardrails unchangeable by any API, publishing gated on every test passing and a note, rollbacks as new
 * versions, and a model change in the evidence gathering or criteria assistant pausing AI ratings in the same
 * mutation. No key field anywhere; tests run on the simulated assistant on the server.
 */
type World = Awaited<ReturnType<typeof buildWorld>>;
type Item = Record<string, unknown>;
const as = (w: World, name: string) => w.t.withIdentity(who(name));
const op = (w: World) => as(w, "operator");
const a = api.agent.settings;
const audits = (w: World) => w.t.run((ctx) => ctx.db.query("auditLog").collect());
const actions = async (w: World) => (await audits(w)).map((x) => x.action);
const outcome = (p: Promise<unknown>) => p.then(() => "ok", (e: Error) => String((e as { data?: unknown }).data ?? e.message));
const pause = (w: World) => w.t.run((ctx) => ctx.db.query("aiPause").collect());
const read = async (w: World, assistant: string) => (await op(w).mutation(a.read, { assistant })) as unknown as Item[];
const ofKind = (items: Item[], kind: string, status?: string) => items.filter((i) => i.kind === kind && (status === undefined || i.status === status));
const one = (items: Item[], kind: string, status?: string) => {
  const found = ofKind(items, kind, status);
  expect(found, `${kind} ${status ?? ""}`).toHaveLength(1);
  return found[0]!;
};
const switches = (items: Item[], group: string, status = "live") =>
  Object.fromEntries(ofKind(items, "switch", status).filter((i) => i.group === group).map((i) => [i.switchKey, i.on]));
const agentTables = (w: World) => w.t.run(async (ctx) => [
  ...(await ctx.db.query("assistants").collect()),
  ...(await ctx.db.query("assistantVersions").collect()),
  ...(await ctx.db.query("assistantDrafts").collect()),
  ...(await ctx.db.query("assistantTests").collect()),
  ...(await ctx.db.query("agentSources").collect()),
  ...(await ctx.db.query("agentLimits").collect()),
  ...(await ctx.db.query("assistantRuns").collect()),
]);
const test = { assistant: "jda", name: "Keeps lanes", input: "Plan the lanes for two depots.", expect: ["hasOutput"] };

/** Every function with arguments that would succeed for an operator on a new instance. */
const calls: [string, (w: World, name: string) => Promise<unknown>][] = [
  ["read", (w, n) => as(w, n).mutation(a.read, { assistant: "jda" })],
  ["readVersion", (w, n) => as(w, n).mutation(a.readVersion, { assistant: "jda", version: 1 })],
  ["gather", (w, n) => as(w, n).mutation(a.gather, {})],
  ["masking", (w, n) => as(w, n).mutation(a.masking, {})],
  ["runs", (w, n) => as(w, n).mutation(a.runs, {})],
  ["tryOutput", (w, n) => as(w, n).mutation(a.tryOutput, { assistant: "jda", text: "Plan the lanes." })],
  ["setGeneral", (w, n) => as(w, n).mutation(a.setGeneral, { assistant: "criteria", on: true, checks: { contradiction: false, vague: true }, reviewMonths: null })],
  ["setGather", (w, n) => as(w, n).mutation(a.setGather, { sources: { ...GATHER_DEFAULTS.sources }, limits: { ...GATHER_DEFAULTS.limits, pages: 10 } })],
  ["saveInstructions", (w, n) => as(w, n).mutation(a.saveInstructions, { assistant: "jda", text: "Write in short sentences." })],
  ["saveKnowledge", (w, n) => as(w, n).mutation(a.saveKnowledge, { assistant: "jda", knowledge: { library: true } })],
  ["saveTools", (w, n) => as(w, n).mutation(a.saveTools, { assistant: "jda", tools: { readJob: true, propose: true, readLibrary: false } })],
  ["saveGuards", (w, n) => as(w, n).mutation(a.saveGuards, { assistant: "jda", guards: { length: false } })],
  ["saveModel", (w, n) => as(w, n).mutation(a.saveModel, { assistant: "jda", id: "simulated", temperature: 0.4, maxLen: 300 })],
  ["addTest", (w, n) => as(w, n).mutation(a.addTest, test)],
];

describe("AG1 operators only", () => {
  it("refuses every function to anyone but an operator, writing nothing and pausing nothing", async () => {
    const w = await buildWorld();
    for (const [name, call] of calls) {
      for (const person of ["recruiter", "candidate", "viewer"]) expect(await outcome(call(w, person)), `${name} as ${person}`).toBe("forbidden");
    }
    expect(await outcome(w.t.mutation(a.read, { assistant: "jda" }))).toBe("forbidden");
    expect(await outcome(w.t.mutation(a.publish, { assistant: "jda", note: "x" }))).toBe("forbidden");
    expect(await outcome(w.t.mutation(a.rollback, { assistant: "jda", version: 1 }))).toBe("forbidden");
    expect(await outcome(w.t.mutation(a.discardDraft, { assistant: "jda" }))).toBe("forbidden");
    expect(await audits(w)).toEqual([]);
    expect(await pause(w)).toEqual([]);
    expect(await agentTables(w)).toEqual([]);
  });

  it("refuses an unknown assistant", async () => {
    const w = await buildWorld();
    for (const assistant of ["", "JDA", "judgment", "__proto__", "constructor"]) {
      expect(await outcome(op(w).mutation(a.read, { assistant })), assistant).toBe("invalid_request");
      expect(await outcome(op(w).mutation(a.saveInstructions, { assistant, text: "x" })), assistant).toBe("invalid_request");
    }
    expect(await agentTables(w)).toEqual([]);
  });

  it("holds no key field: no table, argument or payload names a key, secret or token", async () => {
    const w = await buildWorld();
    const KEYISH = /^key$|api.?key|secret|token|password|credential/i;
    for (const table of ["assistants", "assistantVersions", "assistantDrafts", "assistantTests", "agentSources", "agentLimits", "assistantRuns"] as const) {
      const fields = Object.keys((schema.tables[table] as unknown as { validator: { fields: Record<string, unknown> } }).validator.fields);
      for (const field of fields) expect(field, `${table}.${field}`).not.toMatch(KEYISH);
    }
    const payloads: Item[] = [];
    for (const assistant of ASSISTANT_KEYS) payloads.push(...(await read(w, assistant)));
    payloads.push(...((await op(w).mutation(a.gather, {})) as unknown as Item[]), ...((await op(w).mutation(a.masking, {})) as unknown as Item[]));
    for (const payload of payloads) for (const field of Object.keys(payload)) expect(field).not.toMatch(KEYISH);
    const argNames = (node: unknown): string[] => {
      if (typeof node !== "object" || node === null) return [];
      const n = node as { type?: string; value?: unknown };
      const own = n.type === "object" && typeof n.value === "object" && n.value !== null ? Object.keys(n.value) : [];
      return [...own, ...Object.values(node).flatMap(argNames)];
    };
    const functions = Object.entries(settingsModule).filter(([, f]) => typeof (f as { exportArgs?: unknown }).exportArgs === "function");
    expect(functions.map(([name]) => name).sort()).toEqual([
      "addTest", "discardDraft", "gather", "masking", "publish", "read", "readVersion", "removeTest", "rollback", "runs",
      "saveGuards", "saveInstructions", "saveKnowledge", "saveModel", "saveTools", "setGather", "setGeneral", "tryOutput",
    ]);
    for (const [name, f] of functions) {
      const names = argNames(JSON.parse((f as unknown as { exportArgs: () => string }).exportArgs()));
      for (const arg of names) expect(arg, `${name}.${arg}`).not.toMatch(KEYISH);
      // No argument can name a locked rule as editable text.
      for (const arg of names) expect(arg, `${name}.${arg}`).not.toMatch(/rule|locked|prompt/i);
    }
  });
});

describe("AG1 the shipped defaults", () => {
  it("each assistant runs version 1 from code on a new instance, and reading it is audited", async () => {
    const w = await buildWorld();
    for (const assistant of ASSISTANT_KEYS) {
      const items = await read(w, assistant);
      expect(one(items, "assistant")).toEqual({ kind: "assistant", assistant, version: 1, hasDraft: false });
      const defaults = assistantDefaults(assistant);
      expect(one(items, "instructions", "live")).toMatchObject({ assistant, instructionsText: defaults.instructions });
      expect(one(items, "model", "live")).toMatchObject({ assistant, modelId: "simulated", temperature: 0.2, maxLen: 300 });
      expect(switches(items, "tool")).toEqual(defaults.tools);
      expect(switches(items, "knowledge")).toEqual(defaults.knowledge);
      expect(switches(items, "guard")).toEqual(defaults.guards);
      expect(ofKind(items, "instructions", "draft")).toEqual([]);
      expect(ofKind(items, "version")).toEqual([expect.objectContaining({ version: 1, status: "live", publishedAt: null })]);
      expect(one(items, "general")).toMatchObject({ assistant, on: true, reviewMonths: generalDefaults(assistant).reviewMonths });
      const run = one(items, "test_run");
      expect(run).toMatchObject({ assistant, passed: STARTER_TESTS[assistant].length, total: STARTER_TESTS[assistant].length, startersPassed: STARTER_TESTS[assistant].length, pass: true });
      expect(ofKind(items, "test").map((t) => [t.starter, t.testName])).toEqual(STARTER_TESTS[assistant].map((t) => [true, t.name]));
      expect(await w.t.run((ctx) => assistantInForce(ctx, assistant))).toEqual({ ok: true, version: 1, config: defaults, general: generalDefaults(assistant) });
    }
    expect(await actions(w)).toEqual(["agent.read", "agent.read", "agent.read"]);
    expect(await agentTables(w)).toEqual([]);
    expect(await w.t.run((ctx) => gatherInForce(ctx))).toEqual({ ok: true, settings: GATHER_DEFAULTS });
  });
});

describe("AG1 locked rules, tools and guardrails", () => {
  it("no API turns on 'Publish or apply changes', turns off the egress read or a locked guardrail", async () => {
    const w = await buildWorld();
    await op(w).mutation(a.saveTools, { assistant: "gather", tools: { readLinks: false, propose: true, publish: true } });
    await op(w).mutation(a.saveTools, { assistant: "jda", tools: { readJob: true, propose: true, readLibrary: true, publish: true } });
    await op(w).mutation(a.saveGuards, { assistant: "jda", guards: { person: false, protected: false, stats: false, identity: false, length: false } });
    const drafts = await w.t.run((ctx) => ctx.db.query("assistantDrafts").collect());
    for (const draft of drafts) {
      expect(draft.config.tools).not.toHaveProperty("publish");
      expect(draft.config.tools).not.toHaveProperty("readLinks");
      for (const locked of ["person", "protected", "stats", "identity"]) expect(draft.config.guards).not.toHaveProperty(locked);
    }
    const jda = await read(w, "jda");
    expect(switches(jda, "tool", "draft")).toEqual({ readJob: true, propose: true, readLibrary: true });
    expect(switches(jda, "guard", "draft")).toEqual({ length: false });
    // A stored row that somehow names a locked tool is refused when read in force, never obeyed.
    await w.t.run(async (ctx) => {
      const draft = drafts.find((d) => d.assistant === "gather")!;
      await ctx.db.insert("assistants", { kind: "gather", liveVersion: 2, on: true, checks: {}, reviewMonths: null, updatedBy: w.ids.operator, updatedAt: 1 });
      await ctx.db.insert("assistantVersions", { assistant: "gather", version: 2, config: { ...draft.config, tools: { ...draft.config.tools, readLinks: false } }, tests: [], changeNote: "x", rolledBackFrom: null, publishedBy: w.ids.operator, publishedAt: 1 });
    });
    expect(await w.t.run((ctx) => assistantInForce(ctx, "gather"))).toEqual({ ok: false, problem: "invalid_config" });
  });
});

describe("AG1 the draft and publishing", () => {
  it("an edit is a draft; publishing needs a change and a note, and makes the next version", async () => {
    const w = await buildWorld();
    expect(await outcome(op(w).mutation(a.publish, { assistant: "jda", note: "Nothing." }))).toBe("no_change");
    await op(w).mutation(a.saveInstructions, { assistant: "jda", text: "Write in short,\n plain sentences." });
    let items = await read(w, "jda");
    expect(one(items, "assistant")).toMatchObject({ version: 1, hasDraft: true });
    expect(one(items, "instructions", "draft")).toMatchObject({ instructionsText: "Write in short, plain sentences." });
    expect(one(items, "instructions", "live")).toMatchObject({ instructionsText: assistantDefaults("jda").instructions });
    for (const note of ["", "   "]) expect(await outcome(op(w).mutation(a.publish, { assistant: "jda", note }))).toBe("note_required");
    expect(await outcome(op(w).mutation(a.publish, { assistant: "jda", note: "x".repeat(301) }))).toBe("note_too_long");
    await op(w).mutation(a.publish, { assistant: "jda", note: "Shorter sentences." });
    items = await read(w, "jda");
    expect(one(items, "assistant")).toMatchObject({ version: 2, hasDraft: false });
    expect(one(items, "instructions", "live")).toMatchObject({ instructionsText: "Write in short, plain sentences." });
    expect(ofKind(items, "version").map((v) => [v.version, v.status, v.changeNote])).toEqual([[2, "live", "Shorter sentences."], [1, "archived", expect.any(String)]]);
    expect(await w.t.run((ctx) => ctx.db.query("assistantDrafts").collect())).toEqual([]);
    expect(await actions(w)).toContain("agent.publish");
    expect(await pause(w)).toEqual([]);
  });

  it("refuses instructions with person or protected wording, links or emails, and over 1,500 characters", async () => {
    const w = await buildWorld();
    for (const [text, code] of [
      ["Prefer young candidates.", "protected_wording"],
      ["Look for a culture fit.", "person_wording"],
      ["Copy www.example.com.", "has_link_or_email"],
      ["x".repeat(1501), "too_long"],
    ] as const) expect(await outcome(op(w).mutation(a.saveInstructions, { assistant: "criteria", text })), text.slice(0, 20)).toBe(code);
    expect(await agentTables(w)).toEqual([]);
  });

  it("refuses a model off the list and parameters out of range", async () => {
    const w = await buildWorld();
    for (const [input, code] of [
      [{ id: "gpt-x", temperature: 0.2, maxLen: 300 }, "unknown_model"],
      [{ id: "simulated", temperature: 1.5, maxLen: 300 }, "invalid_temperature"],
      [{ id: "simulated", temperature: 0.25, maxLen: 300 }, "invalid_temperature"],
      [{ id: "simulated", temperature: 0.2, maxLen: 19 }, "invalid_max_length"],
      [{ id: "simulated", temperature: 0.2, maxLen: 1001 }, "invalid_max_length"],
    ] as const) expect(await outcome(op(w).mutation(a.saveModel, { assistant: "gather", ...input }))).toBe(code);
    expect(await agentTables(w)).toEqual([]);
  });

  it("refuses to publish while any test fails, starters included, re-running them on the server", async () => {
    const w = await buildWorld();
    // An own test the draft fails.
    await op(w).mutation(a.addTest, { ...test, expect: ["mentionsPay"] });
    await op(w).mutation(a.saveInstructions, { assistant: "jda", text: "Write plainly." });
    expect(await outcome(op(w).mutation(a.publish, { assistant: "jda", note: "x" }))).toBe("tests_failing");
    const items = await read(w, "jda");
    expect(one(items, "test_run")).toMatchObject({ passed: 3, total: 4, startersPassed: 3, startersTotal: 3, pass: false });
    // Turning Propose edits off fails every starter, with no own test left.
    const [own] = ofKind(items, "test").filter((t) => t.starter === false);
    await op(w).mutation(a.removeTest, { assistant: "jda", testId: own!._id as Id<"assistantTests"> });
    await op(w).mutation(a.saveTools, { assistant: "jda", tools: { readJob: true, propose: false, readLibrary: true } });
    expect(await outcome(op(w).mutation(a.publish, { assistant: "jda", note: "x" }))).toBe("tests_failing");
    expect(one(await read(w, "jda"), "test_run")).toMatchObject({ startersPassed: 0, pass: false });
    expect(await w.t.run((ctx) => ctx.db.query("assistantVersions").collect())).toEqual([]);
  });

  it("discarding the draft returns to the live version", async () => {
    const w = await buildWorld();
    expect(await outcome(op(w).mutation(a.discardDraft, { assistant: "jda" }))).toBe("no_draft");
    await op(w).mutation(a.saveModel, { assistant: "jda", id: "simulated", temperature: 0.5, maxLen: 300 });
    await op(w).mutation(a.discardDraft, { assistant: "jda" });
    expect(one(await read(w, "jda"), "assistant")).toMatchObject({ hasDraft: false });
    expect(await w.t.run((ctx) => ctx.db.query("assistantDrafts").collect())).toEqual([]);
  });
});

describe("AG1 rollback", () => {
  it("publishes an earlier version again as a new version and drops the draft", async () => {
    const w = await buildWorld();
    await op(w).mutation(a.saveModel, { assistant: "criteria", id: "simulated", temperature: 0.6, maxLen: 300 });
    await op(w).mutation(a.publish, { assistant: "criteria", note: "Warmer." });
    await op(w).mutation(a.saveInstructions, { assistant: "criteria", text: "A draft." });
    expect(await outcome(op(w).mutation(a.rollback, { assistant: "criteria", version: 2 }))).toBe("already_live");
    for (const version of [0, 3, 1.5]) expect(await outcome(op(w).mutation(a.rollback, { assistant: "criteria", version }))).toBe("no_version");
    await op(w).mutation(a.rollback, { assistant: "criteria", version: 1 });
    const items = await read(w, "criteria");
    expect(one(items, "assistant")).toMatchObject({ version: 3, hasDraft: false });
    expect(one(items, "model", "live")).toMatchObject({ temperature: 0.2 });
    expect(ofKind(items, "version").map((v) => [v.version, v.status, v.rolledBackFrom ?? null, v.changeNote])).toEqual([
      [3, "live", 1, "Rolled back to v1."], [2, "archived", null, "Warmer."], [1, "archived", null, expect.any(String)],
    ]);
    const v1 = (await op(w).mutation(a.readVersion, { assistant: "criteria", version: 1 })) as unknown as Item[];
    expect(one(v1, "model")).toMatchObject({ temperature: 0.2 });
    expect(await outcome(op(w).mutation(a.readVersion, { assistant: "criteria", version: 9 }))).toBe("no_version");
  });
});

describe("AG1 the audit pause", () => {
  /** A live version 2 that ran a model an older release offered, so the next publish changes the model. */
  const legacyLive = (w: World, assistant: string) => w.t.run(async (ctx) => {
    const defaults = assistantDefaults(assistant as "jda");
    await ctx.db.insert("assistants", { kind: assistant, liveVersion: 2, on: true, checks: generalDefaults(assistant as "jda").checks, reviewMonths: generalDefaults(assistant as "jda").reviewMonths, updatedBy: w.ids.operator, updatedAt: 1 });
    await ctx.db.insert("assistantVersions", { assistant, version: 2, config: { ...defaults, model: { ...defaults.model, id: "legacy-1" } }, tests: [], changeNote: "Older model.", rolledBackFrom: null, publishedBy: w.ids.operator, publishedAt: 1 });
  });

  for (const assistant of ["gather", "criteria"]) {
    it(`a model change in the ${assistant} assistant pauses AI ratings in the same mutation`, async () => {
      const w = await buildWorld();
      await legacyLive(w, assistant);
      await op(w).mutation(a.saveModel, { assistant, id: "simulated", temperature: 0.2, maxLen: 300 });
      await op(w).mutation(a.publish, { assistant, note: "Back to the supported model." });
      expect(await pause(w)).toEqual([expect.objectContaining({ paused: true, reason: "assistant_model" })]);
      expect(await actions(w)).toContain("ratings.pause");
    });
  }

  it("a model change in the job description assistant, or any other change, doesn't pause", async () => {
    const w = await buildWorld();
    await legacyLive(w, "jda");
    await op(w).mutation(a.saveModel, { assistant: "jda", id: "simulated", temperature: 0.2, maxLen: 300 });
    await op(w).mutation(a.publish, { assistant: "jda", note: "Supported model." });
    await op(w).mutation(a.saveModel, { assistant: "gather", id: "simulated", temperature: 0.9, maxLen: 200 });
    await op(w).mutation(a.saveInstructions, { assistant: "gather", text: "Prefer short excerpts." });
    await op(w).mutation(a.publish, { assistant: "gather", note: "Shorter." });
    await op(w).mutation(a.setGeneral, { assistant: "gather", on: false, checks: {}, reviewMonths: null });
    await op(w).mutation(a.setGather, { sources: { repos: true }, limits: { ...GATHER_DEFAULTS.limits, pages: 5 } });
    expect(await pause(w)).toEqual([]);
  });

  it("a rollback that changes the model pauses too", async () => {
    const w = await buildWorld();
    await legacyLive(w, "criteria");
    await op(w).mutation(a.rollback, { assistant: "criteria", version: 1 });
    expect(await pause(w)).toEqual([expect.objectContaining({ paused: true, reason: "assistant_model" })]);
  });

  it("a rollback re-checks the earlier version: one that ran a model no longer offered is refused", async () => {
    const w = await buildWorld();
    await legacyLive(w, "criteria");
    await w.t.run(async (ctx) => {
      const row = (await ctx.db.query("assistants").collect())[0]!;
      await ctx.db.patch(row._id, { liveVersion: 3 });
      await ctx.db.insert("assistantVersions", { assistant: "criteria", version: 3, config: assistantDefaults("criteria"), tests: [], changeNote: "Supported.", rolledBackFrom: null, publishedBy: w.ids.operator, publishedAt: 2 });
    });
    expect(await outcome(op(w).mutation(a.rollback, { assistant: "criteria", version: 2 }))).toBe("unknown_model");
    expect(await pause(w)).toEqual([]);
  });
});

describe("AG1 General settings and evidence gathering", () => {
  it("saves straight away, audited, and never stores the criteria assistant's fixed checks", async () => {
    const w = await buildWorld();
    await op(w).mutation(a.setGeneral, { assistant: "criteria", on: true, checks: { age: false, pay: false, contradiction: false, vague: true }, reviewMonths: null });
    const [row] = await w.t.run((ctx) => ctx.db.query("assistants").collect());
    expect(row).toMatchObject({ kind: "criteria", liveVersion: 1, on: true, checks: { contradiction: false, vague: true }, reviewMonths: null });
    expect(await actions(w)).toEqual(["agent.general"]);
    expect(await outcome(op(w).mutation(a.setGeneral, { assistant: "jda", on: true, checks: {}, reviewMonths: 25 }))).toBe("invalid_review_months");
    expect(await w.t.run((ctx) => assistantInForce(ctx, "criteria"))).toMatchObject({ ok: true, version: 1, general: { on: true, checks: { contradiction: false, vague: true } } });
  });

  it("checks every limit, keeps only known sources, and the result is what C2/UP1 read", async () => {
    const w = await buildWorld();
    expect(await outcome(op(w).mutation(a.setGather, { sources: {}, limits: { ...GATHER_DEFAULTS.limits, rpm: 121 } }))).toBe("invalid_limit");
    await op(w).mutation(a.setGather, { sources: { repos: true, linkedin: true, web: true }, limits: { ...GATHER_DEFAULTS.limits, pages: 5 } });
    expect(await w.t.run((ctx) => gatherInForce(ctx))).toEqual({
      ok: true,
      settings: { sources: { repos: true, portfolio: false, video: false, docs: false, linkedin: true }, limits: { ...GATHER_DEFAULTS.limits, pages: 5 } },
    });
    const items = (await op(w).mutation(a.gather, {})) as unknown as Item[];
    expect(switches(items, "source")).toEqual({ repos: true, portfolio: false, video: false, docs: false, linkedin: true });
    expect(Object.fromEntries(ofKind(items, "limit").map((i) => [i.limitKey, i.limitValue]))).toEqual({ ...GATHER_DEFAULTS.limits, pages: 5 });
    // A stored limit out of range is refused in force, never used.
    await w.t.run(async (ctx) => {
      const [limits] = await ctx.db.query("agentLimits").collect();
      await ctx.db.patch(limits!._id, { limits: { ...GATHER_DEFAULTS.limits, fileMb: 500 } });
    });
    expect(await w.t.run((ctx) => gatherInForce(ctx))).toEqual({ ok: false, problem: "invalid_limit" });
  });
});

describe("AG1 tests", () => {
  it("adds and removes the operator's own tests; starters can't be removed; the list is capped", async () => {
    const w = await buildWorld();
    expect(await outcome(op(w).mutation(a.addTest, { ...test, expect: [] }))).toBe("no_expected_quality");
    expect(await outcome(op(w).mutation(a.addTest, { ...test, input: "See www.example.com." }))).toBe("has_link_or_email");
    await op(w).mutation(a.addTest, test);
    const [own] = ofKind(await read(w, "jda"), "test").filter((t) => t.starter === false);
    expect(own).toMatchObject({ testName: "Keeps lanes", testInput: "Plan the lanes for two depots.", testIndex: 0 });
    // Another assistant's test can't be removed through this one.
    expect(await outcome(op(w).mutation(a.removeTest, { assistant: "criteria", testId: own!._id as Id<"assistantTests"> }))).toBe("no_test");
    await op(w).mutation(a.removeTest, { assistant: "jda", testId: own!._id as Id<"assistantTests"> });
    expect(await outcome(op(w).mutation(a.removeTest, { assistant: "jda", testId: own!._id as Id<"assistantTests"> }))).toBe("no_test");
    await w.t.run(async (ctx) => {
      for (let i = 0; i < OWN_TESTS_MAX; i++) await ctx.db.insert("assistantTests", { assistant: "jda", name: `T${i}`, input: "Plan the lanes.", expect: ["hasOutput"], createdBy: w.ids.operator, createdAt: i });
    });
    expect(await outcome(op(w).mutation(a.addTest, test))).toBe("too_many_tests");
    expect((await actions(w)).filter((x) => x === "agent.test")).toHaveLength(2);
  });
});

describe("AG1 Try an output, masking and runs", () => {
  it("checks an output against the live guardrails, shows it masked, and records nothing", async () => {
    const w = await buildWorld();
    const blocked = (await op(w).mutation(a.tryOutput, { assistant: "jda", text: "Join our young team at example.com." })) as unknown as Item;
    expect(blocked).toEqual({ kind: "try_output", assistant: "jda", outputBlocked: true, guard: "protected", maskedOutput: "Join our [blocked] team at [hidden]." });
    expect(await op(w).mutation(a.tryOutput, { assistant: "jda", text: "Plan the lanes." })).toEqual({ kind: "try_output", assistant: "jda", outputBlocked: false, guard: null, maskedOutput: null });
    expect(await agentTables(w)).toEqual([]);
    const logged = await audits(w);
    expect(logged.map((x) => x.action)).toEqual(["agent.tryOutput", "agent.tryOutput"]);
    expect(JSON.stringify(logged)).not.toMatch(/young|example\.com|lanes/);
  });

  it("shows the exact masked state the judgment model sees, built by the shared state builder, with no identity", async () => {
    const w = await buildWorld();
    const [state] = (await op(w).mutation(a.masking, {})) as unknown as Item[];
    expect(state).toMatchObject({ kind: "masked_state" });
    const text = String(state!.maskedState);
    expect(text).not.toMatch(/@|https?:|www\.|\.(com|dev|io)\b/);
    const parsed = JSON.parse(text) as { excerpt: string; claim: string };
    // It is exactly what the state builder accepts, and the builder refuses identity.
    expect(supportState(parsed, ["Sample Person"])).toEqual(parsed);
    expect(() => rubricState({ excerpt: `${parsed.excerpt} Mail me at someone@example.com.` }, [])).toThrow();
    expect(() => supportState({ ...parsed, excerpt: `${parsed.excerpt} Sample Person` }, ["Sample Person"])).toThrow();
  });

  it("lists runs newest first, masked, with no candidate id", async () => {
    const w = await buildWorld();
    expect(await op(w).mutation(a.runs, {})).toEqual([]);
    await w.t.run(async (ctx) => {
      await ctx.db.insert("assistantRuns", { assistant: "gather", status: "done", sourcesRead: 2, excerptsSuggested: 3, heldCount: 0, guard: null, maskedOutput: null, createdAt: 1 });
      await ctx.db.insert("assistantRuns", { assistant: "gather", status: "blocked", sourcesRead: 1, excerptsSuggested: 0, heldCount: 1, guard: "identity", maskedOutput: "The results are on [hidden].", createdAt: 2 });
    });
    const runs = (await op(w).mutation(a.runs, {})) as unknown as Item[];
    expect(runs.map((r) => [r.status, r.createdAt])).toEqual([["blocked", 2], ["done", 1]]);
    expect(runs[0]).toMatchObject({ kind: "run", assistant: "gather", guard: "identity", maskedOutput: "The results are on [hidden].", heldCount: 1 });
    for (const run of runs) expect(Object.keys(run)).not.toContain("candidateId");
  });
});

describe("AG1 sweep follow-ups", () => {
  const missingLive = (w: World, assistant: "gather" | "criteria" | "jda") => w.t.run(async (ctx) => {
    // A live version whose row is gone (only a bug or a bad restore could do this).
    await ctx.db.insert("assistants", { kind: assistant, liveVersion: 2, ...generalDefaults(assistant), updatedBy: w.ids.operator, updatedAt: 1 });
  });

  it("a live version with no stored configuration is not in force, and publishing over it pauses (the safe side)", async () => {
    const w = await buildWorld();
    await missingLive(w, "gather");
    expect(await w.t.run((ctx) => assistantInForce(ctx, "gather"))).toEqual({ ok: false, problem: "no_version" });
    await w.t.run(async (ctx) => {
      await ctx.db.insert("assistantDrafts", { assistant: "gather", config: assistantDefaults("gather"), updatedBy: w.ids.operator, updatedAt: 1 });
    });
    await op(w).mutation(a.publish, { assistant: "gather", note: "Restore the defaults." });
    expect((await pause(w)).map((p) => [p.paused, p.reason])).toEqual([[true, "assistant_model"]]);
  });

  it("refuses to publish a draft that matches the live version, even when a draft row exists", async () => {
    const w = await buildWorld();
    await op(w).mutation(a.saveInstructions, { assistant: "jda", text: assistantDefaults("jda").instructions });
    expect(await outcome(op(w).mutation(a.publish, { assistant: "jda", note: "Nothing changed." }))).toBe("no_change");
  });

  it("re-checks a stored draft at publish and refuses one that names a locked tool", async () => {
    const w = await buildWorld();
    await w.t.run(async (ctx) => {
      const d = assistantDefaults("jda");
      await ctx.db.insert("assistantDrafts", { assistant: "jda", config: { ...d, tools: { ...d.tools, publish: true } }, updatedBy: w.ids.operator, updatedAt: 1 });
    });
    expect(await outcome(op(w).mutation(a.publish, { assistant: "jda", note: "Tampered." }))).toBe("invalid_config");
    expect(await w.t.run((ctx) => ctx.db.query("assistantVersions").collect())).toEqual([]);
  });

  it("refuses an output over 2,000 characters in Try an output", async () => {
    const w = await buildWorld();
    expect(await outcome(op(w).mutation(a.tryOutput, { assistant: "jda", text: "x".repeat(2001) }))).toBe("too_long");
    expect(await op(w).mutation(a.tryOutput, { assistant: "jda", text: "Plan ".repeat(400) })).toMatchObject({ kind: "try_output" });
  });

  it("masks identity in a stored run again and leaves out a run of an unknown assistant", async () => {
    const w = await buildWorld();
    await w.t.run(async (ctx) => {
      await ctx.db.insert("assistantRuns", { assistant: "gather", status: "blocked", sourcesRead: 1, excerptsSuggested: 0, heldCount: 0, guard: "identity", maskedOutput: "Mail someone@example.com about it.", createdAt: 1 });
      await ctx.db.insert("assistantRuns", { assistant: "other", status: "done", sourcesRead: 1, excerptsSuggested: 0, heldCount: 0, guard: null, maskedOutput: null, createdAt: 2 });
    });
    const runs = (await op(w).mutation(a.runs, {})) as unknown as Item[];
    expect(runs.map((r) => r.assistant)).toEqual(["gather"]);
    expect(runs[0]).toMatchObject({ maskedOutput: "Mail [hidden] about it." });
  });
});

