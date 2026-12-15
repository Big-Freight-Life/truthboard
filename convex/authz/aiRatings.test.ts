import { describe, expect, it } from "vitest";
import { JOB_LOCATIONS } from "@truthboard/core";
import { api } from "../_generated/api";
import { pauseRatings } from "./aiRatings";
import { buildWorld, who } from "./world.test-helper";

/**
 * (CP1) The AI ratings switch: an operator-managed states list where every change is audited, and one audit pause that
 * only recording a new bias audit lifts. Unknown or conflicting rows fail closed to off; two pause rows count as paused.
 */
type World = Awaited<ReturnType<typeof buildWorld>>;
const as = (w: World, name: string) => w.t.withIdentity(who(name));
const states = (w: World) => w.t.query(api.ratings.settings.states, {});
const setState = (w: World, name: string, input: { state: string; on: boolean; note?: string }) => as(w, name).mutation(api.ratings.settings.setState, input);
const audits = (w: World) => w.t.run((ctx) => ctx.db.query("auditLog").collect());
const outcome = (p: Promise<unknown>) => p.then(() => "ok", (e: Error) => String((e as { data?: unknown }).data ?? e.message));
const today = () => new Date().toISOString().slice(0, 10);
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

/** Pause as JM1 will, inside its own publish (`pauseRatings` authorizes the operator itself). */
const pause = (w: World, reason: "provider" | "model" | "threshold" | "question_set" = "model") =>
  as(w, "operator").run((ctx) => pauseRatings(ctx as never, reason));

describe("CP1 the states list", () => {
  it("is empty and unpaused on a new instance: no state has AI ratings until an operator turns one on", async () => {
    const w = await buildWorld();
    expect(await states(w)).toEqual({ onStates: [], paused: false });
  });

  it("lets only an operator turn a state on, with a required note, and audits it", async () => {
    const w = await buildWorld();
    for (const name of ["recruiter", "candidate", "viewer"]) expect(await outcome(setState(w, name, { state: "TX", on: true, note: "memo" })), name).toBe("forbidden");
    expect(await outcome(w.t.mutation(api.ratings.settings.setState, { state: "TX", on: true, note: "memo" }))).toBe("forbidden");
    expect(await outcome(setState(w, "operator", { state: "TX", on: true }))).toBe("note_required");
    expect(await outcome(setState(w, "operator", { state: "TX", on: true, note: "   " }))).toBe("note_required");
    expect(await outcome(setState(w, "operator", { state: "TX", on: true, note: "x".repeat(301) }))).toBe("note_too_long");
    expect(await states(w)).toEqual({ onStates: [], paused: false });
    expect(await audits(w)).toEqual([]);

    await setState(w, "operator", { state: "TX", on: true, note: "Counsel memo TX-1, signed off by J. Doe" });
    expect(await states(w)).toEqual({ onStates: ["TX"], paused: false });
    const row = await w.t.run((ctx) => ctx.db.query("ratingStates").collect());
    expect(row).toEqual([expect.objectContaining({ state: "TX", on: true, changedBy: w.ids.operator, note: "Counsel memo TX-1, signed off by J. Doe" })]);
    expect(await audits(w)).toEqual([expect.objectContaining({ actorId: w.ids.operator, action: "ratings.state.on", targetKind: "ratingState", targetId: "TX" })]);
  });

  it("refuses an unknown state and a change that changes nothing; turning off needs no note and is audited", async () => {
    const w = await buildWorld();
    for (const state of ["XX", "tx", "", "__proto__"]) expect(await outcome(setState(w, "operator", { state, on: true, note: "memo" })), state).toBe("unknown_state");
    expect(await outcome(setState(w, "operator", { state: "TX", on: false }))).toBe("already_off");
    await setState(w, "operator", { state: "TX", on: true, note: "memo" });
    expect(await outcome(setState(w, "operator", { state: "TX", on: true, note: "memo" }))).toBe("already_on");
    await setState(w, "operator", { state: "TX", on: false });
    expect(await states(w)).toEqual({ onStates: [], paused: false });
    expect((await audits(w)).map((a) => a.action)).toEqual(["ratings.state.on", "ratings.state.off"]);
    expect(await w.t.run((ctx) => ctx.db.query("ratingStates").collect())).toHaveLength(1);
  });

  it("keeps a note of 300 emoji: the audit reason fits the log's 128 UTF-16 units with no split emoji", async () => {
    const w = await buildWorld();
    expect(await outcome(setState(w, "operator", { state: "TX", on: true, note: "\u{1F600}".repeat(300) }))).toBe("ok");
    expect(await states(w)).toEqual({ onStates: ["TX"], paused: false });
    const [entry] = await audits(w);
    expect(entry!.reason!.length).toBeLessThanOrEqual(128);
    expect(entry!.reason).toBe("\u{1F600}".repeat(64));
    expect(entry!.reason).not.toMatch(LONE_SURROGATE);
  });

  it("fails closed on rows it doesn't trust: an unknown code is ignored and a state whose rows disagree is off", async () => {
    const w = await buildWorld();
    await w.t.run(async (ctx) => {
      await ctx.db.insert("ratingStates", { state: "ZZ", on: true, changedBy: "system", changedAt: 1 });
      await ctx.db.insert("ratingStates", { state: "TX", on: true, changedBy: "system", changedAt: 1 });
      await ctx.db.insert("ratingStates", { state: "TX", on: false, changedBy: "system", changedAt: 2 });
      await ctx.db.insert("ratingStates", { state: "CA", on: true, changedBy: "system", changedAt: 1 });
    });
    expect(await states(w)).toEqual({ onStates: ["CA"], paused: false });
  });

  it("counts a list that reaches the read cap as no state on: a row past the cap could be an off row", async () => {
    const w = await buildWorld();
    await w.t.run(async (ctx) => {
      for (let i = 0; i < 999; i++) await ctx.db.insert("ratingStates", { state: "TX", on: true, changedBy: "system", changedAt: i });
    });
    expect(await states(w)).toEqual({ onStates: ["TX"], paused: false });
    await w.t.run((ctx) => ctx.db.insert("ratingStates", { state: "TX", on: true, changedBy: "system", changedAt: 999 }));
    expect(await states(w)).toEqual({ onStates: [], paused: false });
  });

  it("fixes a state's duplicate rows to one on the next change", async () => {
    const w = await buildWorld();
    await w.t.run(async (ctx) => {
      await ctx.db.insert("ratingStates", { state: "TX", on: true, changedBy: "system", changedAt: 1 });
      await ctx.db.insert("ratingStates", { state: "TX", on: false, changedBy: "system", changedAt: 2 });
    });
    await setState(w, "operator", { state: "TX", on: true, note: "memo" });
    expect(await w.t.run((ctx) => ctx.db.query("ratingStates").collect())).toEqual([expect.objectContaining({ state: "TX", on: true, changedBy: w.ids.operator })]);
    expect(await states(w)).toEqual({ onStates: ["TX"], paused: false });
  });

  it("shows the operator the list as operator payloads, never the note, and audits the read", async () => {
    const w = await buildWorld();
    await setState(w, "operator", { state: "CO", on: true, note: "Counsel memo CO-3" });
    const list = (await as(w, "operator").mutation(api.ratings.settings.readStates, {})) as readonly { state: string; ratingsOn: boolean; updatedAt: number | null }[];
    // Every job location, on or off, in the list's order; only the one changed says when. Never who, the note or more.
    expect(list.map((row) => row.state)).toEqual(JOB_LOCATIONS.map(([code]) => code));
    expect(list.filter((row) => row.ratingsOn)).toEqual([{ state: "CO", ratingsOn: true, updatedAt: expect.any(Number) }]);
    expect(list.filter((row) => row.updatedAt !== null).map((row) => row.state)).toEqual(["CO"]);
    for (const row of list) expect(Object.keys(row).sort()).toEqual(["ratingsOn", "state", "updatedAt"]);
    expect(JSON.stringify(list)).not.toContain("Counsel memo");
    expect((await audits(w)).map((a) => a.action)).toContain("ratings.read");
    for (const name of ["recruiter", "candidate"]) expect(await outcome(as(w, name).mutation(api.ratings.settings.readStates, {})), name).toBe("forbidden");
  });
});

describe("CP1 the audit pause", () => {
  it("is set inside a judgment-model change, turns every state off, and keeps the first pause time", async () => {
    const w = await buildWorld();
    await setState(w, "operator", { state: "TX", on: true, note: "memo" });
    await pause(w, "threshold");
    expect(await states(w)).toEqual({ onStates: ["TX"], paused: true });
    const first = await w.t.run((ctx) => ctx.db.query("aiPause").collect());
    expect(first).toEqual([expect.objectContaining({ paused: true, reason: "threshold", pausedBy: w.ids.operator })]);
    await pause(w, "model");
    const second = await w.t.run((ctx) => ctx.db.query("aiPause").collect());
    expect(second).toHaveLength(1);
    expect(second[0]!.pausedSince).toBe(first[0]!.pausedSince);
    expect(second[0]!.reason).toBe("model");
    expect((await audits(w)).filter((a) => a.action === "ratings.pause")).toHaveLength(2);
  });

  it("lets only an operator pause, through its own authorization, and refuses a reason that isn't one of the four", async () => {
    const w = await buildWorld();
    for (const name of ["recruiter", "candidate", "viewer"]) expect(await outcome(as(w, name).run((ctx) => pauseRatings(ctx as never, "model"))), name).toBe("forbidden");
    expect(await outcome(w.t.run((ctx) => pauseRatings(ctx as never, "model")))).toBe("forbidden");
    expect(await outcome(as(w, "operator").run((ctx) => pauseRatings(ctx as never, "price" as never)))).toBe("invalid_request");
    expect(await w.t.run((ctx) => ctx.db.query("aiPause").collect())).toEqual([]);
    expect(await audits(w)).toEqual([]);
  });

  it("refuses to turn a state on while paused, but lets one be turned off", async () => {
    const w = await buildWorld();
    await setState(w, "operator", { state: "TX", on: true, note: "memo" });
    await pause(w);
    expect(await outcome(setState(w, "operator", { state: "CA", on: true, note: "memo" }))).toBe("ratings_paused");
    await setState(w, "operator", { state: "TX", on: false });
    expect(await states(w)).toEqual({ onStates: [], paused: true });
  });

  it("lifts only by recording a new bias audit (who and when), audited, and only an operator can record one", async () => {
    const w = await buildWorld();
    const record = (name: string, input: { auditor: string; auditedOn: string }) => as(w, name).mutation(api.ratings.settings.recordAudit, input);
    expect(await outcome(record("operator", { auditor: "Fair Audit LLP", auditedOn: today() }))).toBe("no_audit_pending");
    await pause(w);
    for (const name of ["recruiter", "candidate"]) expect(await outcome(record(name, { auditor: "A", auditedOn: today() })), name).toBe("forbidden");
    expect(await outcome(record("operator", { auditor: "  ", auditedOn: today() }))).toBe("auditor_required");
    expect(await outcome(record("operator", { auditor: "A", auditedOn: "2020-01-01" }))).toBe("date_before_pause");
    expect(await outcome(record("operator", { auditor: "A", auditedOn: "2999-01-01" }))).toBe("date_in_future");
    expect(await outcome(record("operator", { auditor: "A", auditedOn: "soon" }))).toBe("invalid_date");
    expect((await states(w)).paused).toBe(true);

    await record("operator", { auditor: "Fair Audit LLP", auditedOn: today() });
    expect((await states(w)).paused).toBe(false);
    const row = (await w.t.run((ctx) => ctx.db.query("aiPause").collect()))[0]!;
    expect(row).toMatchObject({ paused: false, auditedBy: "Fair Audit LLP", auditedOn: Date.parse(`${today()}T00:00:00Z`), auditRecordedBy: w.ids.operator });
    expect((await audits(w)).map((a) => a.action)).toContain("ratings.audit.recorded");
    const view = await as(w, "operator").mutation(api.ratings.settings.readPause, {});
    expect(view).toEqual({ paused: false, pauseReason: null, pausedSince: null, auditedOn: row.auditedOn, auditRecordedAt: row.auditRecordedAt });
    expect(JSON.stringify(view)).not.toContain("Fair Audit");
  });

  it("records an auditor of 120 emoji: the audit reason fits the log's 128 UTF-16 units with no split emoji", async () => {
    const w = await buildWorld();
    await pause(w);
    expect(await outcome(as(w, "operator").mutation(api.ratings.settings.recordAudit, { auditor: "\u{1F600}".repeat(120), auditedOn: today() }))).toBe("ok");
    expect((await states(w)).paused).toBe(false);
    const entry = (await audits(w)).find((a) => a.action === "ratings.audit.recorded")!;
    // "YYYY-MM-DD " is 11 units, then whole emoji while they fit: 58 of them (127 units), never a half at unit 128.
    expect(entry.reason).toBe(`${today()} ${"\u{1F600}".repeat(58)}`);
    expect(entry.reason!.length).toBe(127);
    expect(entry.reason).not.toMatch(LONE_SURROGATE);
  });

  it("bounds the audit date by a pause row's last update when it has no recorded start, never accepting any past day", async () => {
    const w = await buildWorld();
    const yesterday = Date.parse(`${today()}T00:00:00Z`) - 86_400_000;
    await w.t.run((ctx) => ctx.db.insert("aiPause", { paused: true, updatedAt: Date.now() }));
    const record = (auditedOn: string) => outcome(as(w, "operator").mutation(api.ratings.settings.recordAudit, { auditor: "A", auditedOn }));
    expect(await record(new Date(yesterday).toISOString().slice(0, 10))).toBe("date_before_pause");
    expect(await record("2020-01-01")).toBe("date_before_pause");
    expect(await record(today())).toBe("ok");
  });

  it("ignores a stale cleared duplicate when bounding the audit date, so it can't loosen the bound", async () => {
    const w = await buildWorld();
    const startOfToday = Date.parse(`${today()}T00:00:00Z`);
    await w.t.run(async (ctx) => {
      await ctx.db.insert("aiPause", { paused: false, auditedOn: 1, updatedAt: 1 });
      await ctx.db.insert("aiPause", { paused: true, reason: "model", pausedSince: Date.now(), updatedAt: Date.now() });
    });
    const record = (auditedOn: string) => outcome(as(w, "operator").mutation(api.ratings.settings.recordAudit, { auditor: "A", auditedOn }));
    expect(await record("2020-01-01")).toBe("date_before_pause");
    expect(await record(new Date(startOfToday - 86_400_000).toISOString().slice(0, 10))).toBe("date_before_pause");
    expect(await record(today())).toBe("ok");
    expect(await w.t.run((ctx) => ctx.db.query("aiPause").collect())).toEqual([expect.objectContaining({ paused: false })]);
  });

  it("bounds the audit date by the latest update when only cleared duplicates hold the pause", async () => {
    const w = await buildWorld();
    await w.t.run(async (ctx) => {
      await ctx.db.insert("aiPause", { paused: false, updatedAt: 1 });
      await ctx.db.insert("aiPause", { paused: false, updatedAt: Date.now() });
    });
    const record = (auditedOn: string) => outcome(as(w, "operator").mutation(api.ratings.settings.recordAudit, { auditor: "A", auditedOn }));
    expect(await record("2020-01-01")).toBe("date_before_pause");
    expect(await record(today())).toBe("ok");
  });

  it("counts two pause rows as paused, and lifting with a recorded audit fixes them to one", async () => {
    const w = await buildWorld();
    await w.t.run(async (ctx) => {
      await ctx.db.insert("aiPause", { paused: false, updatedAt: 1 });
      await ctx.db.insert("aiPause", { paused: false, updatedAt: 1 });
    });
    expect((await states(w)).paused).toBe(true);
    expect(await outcome(as(w, "operator").mutation(api.ratings.settings.setState, { state: "TX", on: true, note: "memo" }))).toBe("ratings_paused");
    await as(w, "operator").mutation(api.ratings.settings.recordAudit, { auditor: "Fair Audit LLP", auditedOn: today() });
    expect(await w.t.run((ctx) => ctx.db.query("aiPause").collect())).toEqual([expect.objectContaining({ paused: false })]);
    expect((await states(w)).paused).toBe(false);
  });
});
