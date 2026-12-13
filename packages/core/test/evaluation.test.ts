import { describe, expect, it } from "vitest";
import {
  approvedInputSetHash,
  publishDecision,
  selectValid,
  type CurrentState,
  type EffectiveContext,
  type EvaluationRecord,
  type WorkerContext,
} from "../src/evaluation";

const now = new Date("2026-11-05T00:00:00Z");
const eff: EffectiveContext = {
  candidateId: "k1",
  jobId: "j1",
  jobVersion: 2,
  rubricVersion: "r1",
  promptVersion: "p1",
  modelConfig: "m1",
  inputSetHash: "h1",
};
const ev = (over: Partial<EvaluationRecord> = {}): EvaluationRecord => ({
  ...eff,
  id: "e1",
  status: "complete",
  requestGeneration: 1,
  validUntil: null,
  ...over,
});

describe("approvedInputSetHash", () => {
  it("is order-independent and changes when any version changes", () => {
    const a = approvedInputSetHash([{ id: "a", version: 1 }, { id: "b", version: 1 }]);
    expect(approvedInputSetHash([{ id: "b", version: 1 }, { id: "a", version: 1 }])).toBe(a);
    expect(approvedInputSetHash([{ id: "a", version: 2 }, { id: "b", version: 1 }])).not.toBe(a);
  });
  it("changes when one receipt is replaced by another at the same version", () => {
    expect(approvedInputSetHash([{ id: "a", version: 1 }])).not.toBe(approvedInputSetHash([{ id: "b", version: 1 }]));
    const set = (x: string) => approvedInputSetHash([{ id: "a", version: 1 }, { id: x, version: 2 }, { id: "c", version: 3 }]);
    expect(set("b")).not.toBe(set("z"));
  });
  it("changes when a receipt is added, even one that would not be cited", () => {
    const a = approvedInputSetHash([{ id: "a", version: 1 }]);
    expect(approvedInputSetHash([{ id: "a", version: 1 }, { id: "z", version: 1 }])).not.toBe(a);
  });
  it("rejects unsafe integer versions", () => {
    expect(() => approvedInputSetHash([{ id: "a", version: 2 ** 53 }])).toThrow(/invalid receipt version/);
  });
  it("rejects ambiguous ids, bad versions and duplicates", () => {
    expect(() => approvedInputSetHash([{ id: "a@1", version: 1 }])).toThrow(/invalid receipt id/);
    expect(() => approvedInputSetHash([{ id: "a", version: 0 }])).toThrow(/invalid receipt version/);
    expect(() => approvedInputSetHash([{ id: "a", version: 1 }, { id: "a", version: 2 }])).toThrow(/duplicate/);
  });
});

describe("selectValid", () => {
  it("returns a current complete evaluation", () => {
    expect(selectValid([ev()], eff, now)?.id).toBe("e1");
  });
  it("is scoped to the candidate and job: another candidate's or job's evaluation never matches", () => {
    expect(selectValid([ev({ candidateId: "k2" })], eff, now)).toBeNull();
    expect(selectValid([ev({ jobId: "j2" })], eff, now)).toBeNull();
    // identical empty-input hashes and job-version numbers across candidates must not collide
    const same = [ev({ id: "other", candidateId: "k2", requestGeneration: 9 }), ev({ id: "mine" })];
    expect(selectValid(same, eff, now)?.id).toBe("mine");
  });
  it("does not fall back to an older generation when the newest is invalid", () => {
    const old = ev({ id: "old", requestGeneration: 1 });
    const newer = ev({ id: "new", requestGeneration: 2, inputSetHash: "other" });
    expect(selectValid([old, newer], eff, now)).toBeNull();
  });
  it("ignores pending, error, stale and superseded results", () => {
    for (const status of ["pending", "error", "stale", "superseded"] as const) {
      expect(selectValid([ev({ status })], eff, now)).toBeNull();
    }
  });
  it("is invalid when the input set, rubric, prompt, model or job version differs", () => {
    expect(selectValid([ev({ inputSetHash: "x" })], eff, now)).toBeNull();
    expect(selectValid([ev({ rubricVersion: "r0" })], eff, now)).toBeNull();
    expect(selectValid([ev({ promptVersion: "p0" })], eff, now)).toBeNull();
    expect(selectValid([ev({ modelConfig: "m0" })], eff, now)).toBeNull();
    expect(selectValid([ev({ jobVersion: 1 })], eff, now)).toBeNull();
  });
  it("expires at valid_until independent of any scheduler, and null never expires", () => {
    const soon = ev({ validUntil: new Date("2026-11-05T00:00:00Z") });
    expect(selectValid([soon], eff, new Date("2026-11-04T23:59:59Z"))?.id).toBe("e1");
    expect(selectValid([soon], eff, now)).toBeNull();
    expect(selectValid([ev({ validUntil: null })], eff, new Date("2040-01-01T00:00:00Z"))?.id).toBe("e1");
  });
  it("throws on an invalid now", () => {
    expect(() => selectValid([ev()], eff, new Date("nope"))).toThrow(/invalid now/);
  });
  it("rejects unsafe, fractional, zero, negative and infinite job versions", () => {
    for (const bad of [0, -1, 1.5, Infinity, NaN, 2 ** 53]) {
      expect(() => selectValid([ev()], { ...eff, jobVersion: bad }, now), String(bad)).toThrow(/invalid job version/);
      expect(selectValid([ev({ jobVersion: bad })], eff, now), String(bad)).toBeNull();
    }
  });
  it("picks the highest generation regardless of the order of the records", () => {
    const g1 = ev({ id: "g1", requestGeneration: 1 });
    const g2 = ev({ id: "g2", requestGeneration: 2 });
    const g3 = ev({ id: "g3", requestGeneration: 3, inputSetHash: "changed" });
    expect(selectValid([g1, g2], eff, now)?.id).toBe("g2");
    expect(selectValid([g2, g1], eff, now)?.id).toBe("g2");
    expect(selectValid([g1, g3, g2], eff, now)).toBeNull();
    expect(selectValid([g3, g2, g1], eff, now)).toBeNull();
  });
  it("another job's or another job version's higher-generation record never suppresses the valid one", () => {
    const mine = ev({ id: "mine", requestGeneration: 1 });
    expect(selectValid([mine, ev({ id: "otherJob", jobId: "j2", requestGeneration: 9 })], eff, now)?.id).toBe("mine");
    expect(selectValid([mine, ev({ id: "otherVersion", jobVersion: 1, requestGeneration: 9 })], eff, now)?.id).toBe("mine");
    expect(selectValid([ev({ id: "otherJob", jobId: "j2", requestGeneration: 9 }), mine], eff, now)?.id).toBe("mine");
  });
  it("fails closed on an ambiguous top generation", () => {
    expect(selectValid([ev({ id: "a" }), ev({ id: "b" })], eff, now)).toBeNull();
  });
  it("fails closed on a malformed validUntil or an unsafe generation", () => {
    expect(selectValid([ev({ validUntil: new Date("nope") })], eff, now)).toBeNull();
    expect(selectValid([ev({ requestGeneration: 2 ** 53 })], eff, now)).toBeNull();
    expect(selectValid([ev({ requestGeneration: -1 })], eff, now)).toBeNull();
  });
});

describe("publishDecision", () => {
  const started: WorkerContext = {
    ...eff,
    requestGeneration: 3,
    deletionGeneration: 0,
    eligibilityRulesVersion: "rv1",
  };
  const current: CurrentState = { ...started, tombstoned: false, eligibilityAllowed: true, completeGenerations: [] };
  const decide = (over: Partial<CurrentState> = {}, validUntil: Date | null = null, at = now) =>
    publishDecision(started, { ...current, ...over }, validUntil, at);

  it("publishes when nothing changed", () => {
    expect(decide()).toBe("publish");
  });
  it("discards all content on a deletion generation mismatch or tombstone", () => {
    expect(decide({ deletionGeneration: 1 })).toBe("discard_deleted");
    expect(decide({ tombstoned: true })).toBe("discard_deleted");
  });
  it("is ineligible when eligibility is no longer allowed or its rules version changed", () => {
    expect(decide({ eligibilityAllowed: false })).toBe("ineligible");
    expect(decide({ eligibilityRulesVersion: "rv2" })).toBe("ineligible");
    expect(decide({ eligibilityRulesVersion: null })).toBe("ineligible");
  });
  it("never treats a missing or empty compliance fingerprint as an allowed decision, even when both sides match", () => {
    for (const missing of [null, ""]) {
      const noRules: WorkerContext = { ...started, eligibilityRulesVersion: missing };
      expect(publishDecision(noRules, { ...noRules, tombstoned: false, eligibilityAllowed: true, completeGenerations: [] }, null, now), String(missing)).toBe("ineligible");
    }
    const undef = { ...started, eligibilityRulesVersion: undefined as unknown as string };
    expect(publishDecision(undef, { ...undef, tombstoned: false, eligibilityAllowed: true, completeGenerations: [] }, null, now)).toBe("ineligible");
  });
  it("supersedes on EACH changed input: generation, receipts, job version, rubric, prompt, model", () => {
    expect(decide({ requestGeneration: 4 })).toBe("superseded");
    expect(decide({ inputSetHash: "h2" })).toBe("superseded");
    expect(decide({ jobVersion: 3 })).toBe("superseded");
    expect(decide({ rubricVersion: "r2" })).toBe("superseded");
    expect(decide({ promptVersion: "p2" })).toBe("superseded");
    expect(decide({ modelConfig: "m2" })).toBe("superseded");
  });
  it("is expired if a recency boundary passed during the run", () => {
    expect(decide({}, new Date("2026-11-04T00:00:00Z"))).toBe("expired");
    expect(decide({}, now)).toBe("expired");
    expect(decide({}, new Date("2026-11-06T00:00:00Z"))).toBe("publish");
  });
  it("an invalid clock does not stop deletion from discarding content, but throws otherwise", () => {
    const bad = new Date("nope");
    expect(decide({ tombstoned: true }, null, bad)).toBe("discard_deleted");
    expect(decide({ deletionGeneration: 1 }, null, bad)).toBe("discard_deleted");
    expect(() => decide({}, null, bad)).toThrow(/invalid now/);
    expect(() => decide({ eligibilityAllowed: false }, null, bad)).toThrow(/invalid now/);
    // the candidate/job scope check still comes first
    expect(() => publishDecision(started, { ...current, tombstoned: true, candidateId: "other" }, null, bad)).toThrow(/different candidate or job/);
  });
  it("a retry for a generation that already has a complete result must not publish a second one", () => {
    expect(decide({ completeGenerations: [3] })).toBe("already_published");
    expect(decide({ completeGenerations: [1, 2, 3] })).toBe("already_published");
    expect(decide({ completeGenerations: [1, 2] })).toBe("publish");
    expect(decide({ completeGenerations: [] })).toBe("publish");
    expect(() => decide({ completeGenerations: [1.5] })).toThrow(/invalid generation/);
    expect(() => decide({ completeGenerations: [0, -1] })).toThrow(/invalid generation/);
    expect(() => decide({ completeGenerations: ["3" as never] })).toThrow(/invalid generation/);
    expect(() => decide({ completeGenerations: undefined as never })).toThrow(/must be an array/);
    expect(() => decide({ completeGenerations: "3" as never })).toThrow(/must be an array/);
  });
  it("a result below an existing complete generation is superseded, because reads would never select it", () => {
    expect(decide({ completeGenerations: [4] })).toBe("superseded");
    expect(decide({ completeGenerations: [1, 2, 4] })).toBe("superseded");
    expect(decide({ completeGenerations: [1, 2, 3, 4] })).toBe("superseded");
    expect(decide({ completeGenerations: [3, 2, 1] })).toBe("already_published");
  });
  it("publication/read parity: publishing below a stale higher generation is refused, so reads never go null because of it", () => {
    const stale = ev({ id: "g4", requestGeneration: 4, inputSetHash: "old", status: "complete" });
    const records = [stale];
    const verdict = decide({ completeGenerations: records.map((r) => r.requestGeneration) });
    expect(verdict).toBe("superseded");
    // the read side agrees that generation 4 (stale) is the only candidate and is not valid for the effective context
    expect(selectValid(records, eff, now)).toBeNull();
  });
  it("already_published ranks below deletion, eligibility and supersession, and above expiry", () => {
    const past = new Date("2026-11-04T00:00:00Z");
    expect(decide({ completeGenerations: [3], tombstoned: true })).toBe("discard_deleted");
    expect(decide({ completeGenerations: [3], eligibilityAllowed: false })).toBe("ineligible");
    expect(decide({ completeGenerations: [9], requestGeneration: 9, inputSetHash: "h2" })).toBe("superseded");
    expect(decide({ completeGenerations: [3] }, past)).toBe("already_published");
  });
  it("publication cannot create an ambiguous top generation: a retry after a successful publish is refused and reads still work", () => {
    const records: EvaluationRecord[] = [];
    const commit = () => {
      const verdict = decide({ completeGenerations: records.filter((r) => r.status === "complete").map((r) => r.requestGeneration) });
      if (verdict === "publish") records.push({ ...eff, id: `e${records.length + 1}`, status: "complete", requestGeneration: started.requestGeneration, validUntil: null });
      return verdict;
    };
    expect(commit()).toBe("publish");
    expect(commit()).toBe("already_published");
    expect(commit()).toBe("already_published");
    expect(records).toHaveLength(1);
    expect(selectValid(records, eff, now)?.id).toBe("e1");
  });
  it("has the precedence deletion > ineligible > superseded > expired", () => {
    const past = new Date("2026-11-04T00:00:00Z");
    expect(decide({ tombstoned: true, eligibilityAllowed: false, requestGeneration: 9 }, past)).toBe("discard_deleted");
    expect(decide({ eligibilityAllowed: false, requestGeneration: 9 }, past)).toBe("ineligible");
    expect(decide({ requestGeneration: 9 }, past)).toBe("superseded");
  });
  it("deletion discards content even when the rest of the result metadata is malformed", () => {
    expect(decide({ tombstoned: true }, new Date("nope"))).toBe("discard_deleted");
    expect(decide({ deletionGeneration: 1 }, new Date("nope"))).toBe("discard_deleted");
    expect(decide({ tombstoned: true, requestGeneration: 2 ** 53 })).toBe("discard_deleted");
    expect(decide({ tombstoned: true, jobVersion: 2 ** 53 })).toBe("discard_deleted");
    // ...but without a deletion, malformed metadata still throws
    expect(() => decide({}, new Date("nope"))).toThrow(/invalid validUntil/);
  });
  it("rejects unsafe job versions so a changed job version cannot look unchanged", () => {
    const big = { ...started, jobVersion: 2 ** 53 };
    expect(() => publishDecision(big, { ...big, jobVersion: 2 ** 53 + 1, tombstoned: false, eligibilityAllowed: true, completeGenerations: [] }, null, now)).toThrow(
      /invalid job version/,
    );
    for (const bad of [0, -1, 1.5, Infinity, NaN]) {
      expect(() => decide({ jobVersion: bad }), String(bad)).toThrow(/invalid job version/);
    }
  });
  it("rejects a malformed validUntil and unsafe generations", () => {
    expect(() => decide({}, new Date("nope"))).toThrow(/invalid validUntil/);
    expect(() => decide({ requestGeneration: 2 ** 53 })).toThrow(/invalid generation/);
    const unsafeBoth = { ...started, deletionGeneration: 2 ** 53 };
    expect(() => publishDecision(unsafeBoth, { ...unsafeBoth, tombstoned: false, eligibilityAllowed: true, completeGenerations: [] }, null, now)).toThrow(/invalid generation/);
    expect(() => publishDecision({ ...started, requestGeneration: -1 }, current, null, now)).toThrow(/invalid generation/);
  });
  describe("parity with selectValid: publication refuses exactly what reads refuse", () => {
    const mismatches: [string, Partial<EffectiveContext>][] = [
      ["input set", { inputSetHash: "h2" }],
      ["job version", { jobVersion: 3 }],
      ["rubric", { rubricVersion: "r2" }],
      ["prompt", { promptVersion: "p2" }],
      ["model", { modelConfig: "m2" }],
    ];
    for (const [name, change] of mismatches) {
      it(`${name} mismatch: not published and not selectable`, () => {
        expect(decide(change as Partial<CurrentState>)).not.toBe("publish");
        // the record was computed under `started`; reads use the (changed) effective context
        const record = ev({ requestGeneration: 3 });
        expect(selectValid([record], { ...eff, ...change }, now)).toBeNull();
      });
    }
    it("expiry: both refuse an expired result, both accept an unexpired one", () => {
      const past = new Date("2026-11-04T00:00:00Z");
      expect(decide({}, past)).toBe("expired");
      expect(selectValid([ev({ requestGeneration: 3, validUntil: past })], eff, now)).toBeNull();
      const future = new Date("2026-11-06T00:00:00Z");
      expect(decide({}, future)).toBe("publish");
      expect(selectValid([ev({ requestGeneration: 3, validUntil: future })], eff, now)?.id).toBe("e1");
    });
    it("invalid expiry: both refuse", () => {
      expect(() => decide({}, new Date("nope"))).toThrow();
      expect(selectValid([ev({ validUntil: new Date("nope") })], eff, now)).toBeNull();
    });
  });
  it("throws if the commit state belongs to a different candidate or job, or now is invalid", () => {
    expect(() => decide({ candidateId: "k2" })).toThrow(/different candidate or job/);
    expect(() => decide({ jobId: "j2" })).toThrow(/different candidate or job/);
    expect(() => decide({}, null, new Date("nope"))).toThrow(/invalid now/);
  });
});

describe("approvedInputSetHash line separation", () => {
  it("keeps receipt lines distinct, so two different sets can never concatenate to the same text", () => {
    // Without a separator both sets sort and concatenate to the same text: "1@23" + "4@5" and "1@2" + "34@5".
    expect(approvedInputSetHash([{ id: "1", version: 23 }, { id: "4", version: 5 }])).not.toBe(
      approvedInputSetHash([{ id: "1", version: 2 }, { id: "34", version: 5 }]),
    );
  });
});
