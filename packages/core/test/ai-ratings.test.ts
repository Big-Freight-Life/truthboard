import { describe, expect, it } from "vitest";
import {
  AUDITOR_MAX, JOB_LOCATIONS, PAUSE_REASONS, RATING_NOTE_MAX, biasAuditRecord, pauseInForce, ratingNote, ratingStatesOn, showRatings, stateRatingsOn,
} from "../src/index";

const DAY = 86_400_000;
const at = (iso: string) => Date.parse(`${iso}T00:00:00Z`);

describe("CP1 showRatings: the one rule every rating surface reads", () => {
  it("shows ratings only when the job's state is on, nothing is paused and the candidate didn't opt out", () => {
    expect(showRatings(true, false, false)).toBe(true);
    for (const [on, paused, out] of [[false, false, false], [true, true, false], [true, false, true], [false, true, true]] as const) {
      expect(showRatings(on, paused, out), `${on} ${paused} ${out}`).toBe(false);
    }
  });

  it("fails closed on anything that isn't exactly a boolean", () => {
    for (const bad of [undefined, null, 1, 0, "true", "false", {}]) {
      expect(showRatings(bad as never, false, false)).toBe(false);
      expect(showRatings(true, bad as never, false)).toBe(false);
      expect(showRatings(true, false, bad as never)).toBe(false);
    }
  });
});

describe("CP1 the states list", () => {
  it("lists the states the operator turned on, in a stable order", () => {
    expect(ratingStatesOn([{ state: "TX", on: true }, { state: "CO", on: false }, { state: "CA", on: true }])).toEqual(["CA", "TX"]);
    expect(ratingStatesOn([])).toEqual([]);
  });

  it("ignores unknown codes and turns off a state whose rows disagree", () => {
    expect(ratingStatesOn([{ state: "XX", on: true }, { state: "tx", on: true }, { state: "__proto__", on: true }])).toEqual([]);
    expect(ratingStatesOn([{ state: "TX", on: true }, { state: "TX", on: false }])).toEqual([]);
    expect(ratingStatesOn([{ state: "TX", on: false }, { state: "TX", on: true }, { state: "CA", on: true }])).toEqual(["CA"]);
    // Two rows that agree are on (a duplicate, not a conflict).
    expect(ratingStatesOn([{ state: "TX", on: true }, { state: "TX", on: true }])).toEqual(["TX"]);
    // A value that isn't exactly true is off.
    expect(ratingStatesOn([{ state: "TX", on: "yes" as never }])).toEqual([]);
  });

  it("answers per job location: unknown codes off, and any pause turns every state off", () => {
    expect(stateRatingsOn(["TX"], false, "TX")).toBe(true);
    expect(stateRatingsOn(["TX"], false, "CO")).toBe(false);
    expect(stateRatingsOn(["TX"], true, "TX")).toBe(false);
    for (const code of ["", "tx", "XX", "constructor", "__proto__", "toString"]) expect(stateRatingsOn(["TX", code], false, code), code).toBe(false);
    expect(stateRatingsOn(["NYC"], false, "NYC")).toBe(true);
    expect(stateRatingsOn(["TX"], "no" as never, "TX")).toBe(false);
  });

  it("covers every job location and nothing else", () => {
    const codes = JOB_LOCATIONS.map(([c]) => c);
    expect(ratingStatesOn(codes.map((state) => ({ state, on: true })))).toEqual([...codes].sort());
  });
});

describe("CP1 the audit pause", () => {
  it("is off with no row, follows one row, and counts two or more rows as paused", () => {
    expect(pauseInForce([])).toBe(false);
    expect(pauseInForce([{ paused: false }])).toBe(false);
    expect(pauseInForce([{ paused: true }])).toBe(true);
    expect(pauseInForce([{ paused: "false" as never }])).toBe(true);
    expect(pauseInForce([{ paused: false }, { paused: false }])).toBe(true);
  });

  it("knows the four changes that pause ratings", () => {
    expect([...PAUSE_REASONS]).toEqual(["provider", "model", "threshold", "question_set", "assistant_model"]);
  });
});

describe("CP1 what the operator records", () => {
  it("requires a note to turn a state on, and takes an optional one to turn it off", () => {
    expect(ratingNote("  Counsel memo 2026-14 for Colorado  ", true)).toEqual({ note: "Counsel memo 2026-14 for Colorado" });
    for (const empty of ["", "   ", "​", undefined, null, 3]) expect(ratingNote(empty, true)).toEqual({ problem: "note_required" });
    expect(ratingNote("", false)).toEqual({ note: "" });
    expect(ratingNote(undefined, false)).toEqual({ note: "" });
    expect(ratingNote("x".repeat(RATING_NOTE_MAX), true)).toEqual({ note: "x".repeat(RATING_NOTE_MAX) });
    expect(ratingNote("x".repeat(RATING_NOTE_MAX + 1), true)).toEqual({ problem: "note_too_long" });
    expect(ratingNote("x".repeat(RATING_NOTE_MAX + 1), false)).toEqual({ problem: "note_too_long" });
  });

  it("lifts a pause only with who audited and an audit date on or after the pause, never in the future", () => {
    const pausedSince = at("2026-12-10") + 15 * 3_600_000;
    const now = at("2026-12-15") + 9 * 3_600_000;
    expect(biasAuditRecord({ auditor: " Fair Audit LLP ", auditedOn: "2026-12-14" }, { pausedSince, now })).toEqual({ auditor: "Fair Audit LLP", auditedOn: at("2026-12-14") });
    // The day the pause began, and today, both count.
    expect(biasAuditRecord({ auditor: "A", auditedOn: "2026-12-10" }, { pausedSince, now })).toEqual({ auditor: "A", auditedOn: at("2026-12-10") });
    expect(biasAuditRecord({ auditor: "A", auditedOn: "2026-12-15" }, { pausedSince, now })).toEqual({ auditor: "A", auditedOn: at("2026-12-15") });
    expect(biasAuditRecord({ auditor: "A", auditedOn: "2026-12-09" }, { pausedSince, now })).toEqual({ problem: "date_before_pause" });
    expect(biasAuditRecord({ auditor: "A", auditedOn: "2026-12-16" }, { pausedSince, now })).toEqual({ problem: "date_in_future" });
    for (const bad of ["", "2026-13-01", "2026-02-30", "12/14/2026", "2026-12-14T00:00:00Z", 1_765_000_000_000, null]) {
      expect(biasAuditRecord({ auditor: "A", auditedOn: bad }, { pausedSince, now }), String(bad)).toEqual({ problem: "invalid_date" });
    }
    for (const empty of ["", "  ", undefined, 7]) expect(biasAuditRecord({ auditor: empty, auditedOn: "2026-12-14" }, { pausedSince, now })).toEqual({ problem: "auditor_required" });
    expect(biasAuditRecord({ auditor: "x".repeat(AUDITOR_MAX + 1), auditedOn: "2026-12-14" }, { pausedSince, now })).toEqual({ problem: "auditor_too_long" });
    expect(biasAuditRecord({ auditor: "x".repeat(AUDITOR_MAX), auditedOn: "2026-12-14" }, { pausedSince, now })).toEqual({ auditor: "x".repeat(AUDITOR_MAX), auditedOn: at("2026-12-14") });
    expect(DAY).toBe(86_400_000);
  });
});
