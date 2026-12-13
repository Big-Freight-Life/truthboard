import { describe, expect, it } from "vitest";
import {
  BOUNDS,
  CORE_DIMENSION_IDS,
  buildDimensionSet,
  confidence,
  normalizeWeights,
  evidenceScore,
} from "../src/scoring";

const sum = (o: Record<string, number>) => Object.values(o).reduce((s, x) => s + x, 0);
const equalCore = { ai_tool_depth: 0.25, shipped_work: 0.25, ai_judgment: 0.25, recency: 0.25 };
const c = (id: string) => ({ id: `custom_${id}` });

describe("buildDimensionSet", () => {
  it("always contains the four core dimensions, tagged core", () => {
    const r = buildDimensionSet([]);
    expect(r.ok && r.dims.map((d) => `${d.id}:${d.kind}`)).toEqual(
      CORE_DIMENSION_IDS.map((id) => `${id}:core`),
    );
  });
  it("tags company-defined dimensions custom and namespaces them", () => {
    const r = buildDimensionSet([c("regulated_data")]);
    expect(r.ok && r.dims.at(-1)).toEqual({ id: "custom_regulated_data", kind: "custom" });
  });
  it("rejects ids that could collide with core ids or object internals", () => {
    for (const id of ["__proto__", "constructor", "ai_judgment", "recency", "Custom_x", "custom_", "custom_A", "x".repeat(60)]) {
      expect(buildDimensionSet([{ id }]), id).toEqual({ ok: false, reason: `invalid_custom_id:${id}` });
    }
  });
  it("rejects duplicate custom ids", () => {
    expect(buildDimensionSet([c("a"), c("a")])).toEqual({ ok: false, reason: "duplicate_dimension:custom_a" });
  });
});

describe("normalizeWeights", () => {
  it("keeps already-valid weights unchanged", () => {
    const r = normalizeWeights(equalCore);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.adjusted).toBe(false);
    expect(r.weights.shipped_work).toBeCloseTo(0.25, 6);
  });

  it("leaves an already-valid ASYMMETRIC profile exactly unchanged", () => {
    const r = normalizeWeights({ ai_tool_depth: 0.4, shipped_work: 0.3, ai_judgment: 0.2, recency: 0.1 });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.adjusted).toBe(false);
    expect(r.weights.ai_tool_depth).toBeCloseTo(0.4, 9);
    expect(r.weights.shipped_work).toBeCloseTo(0.3, 9);
    expect(r.weights.ai_judgment).toBeCloseTo(0.2, 9);
    expect(r.weights.recency).toBeCloseTo(0.1, 9);
  });
  it("projects onto the bounds with independently computed results", () => {
    // lambda = 0 already gives [0.5, 0.3, 0.1, 0.1] (sum 1)
    const a = normalizeWeights({ ai_tool_depth: 0.6, shipped_work: 0.3, ai_judgment: 0.05, recency: 0.05 });
    expect(a.ok && [a.weights.ai_tool_depth, a.weights.shipped_work, a.weights.ai_judgment, a.weights.recency]).toEqual([0.5, 0.3, 0.1, 0.1].map((x) => expect.closeTo(x, 9)));
    // [0.45, 0.35, 0.15, 0.05]: lambda = 1/60 shifts the three free weights; recency clamps at 0.1
    const b = normalizeWeights({ ai_tool_depth: 0.45, shipped_work: 0.35, ai_judgment: 0.15, recency: 0.05 });
    expect(b.ok && [b.weights.ai_tool_depth, b.weights.shipped_work, b.weights.ai_judgment, b.weights.recency]).toEqual(
      [0.45 - 1 / 60, 0.35 - 1 / 60, 0.15 - 1 / 60, 0.1].map((x) => expect.closeTo(x, 9)),
    );
  });
  it("always returns all four core dimensions, even if only some are proposed", () => {
    const r = normalizeWeights({ ai_tool_depth: 0.5, shipped_work: 0.5 });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(Object.keys(r.weights).sort()).toEqual([...CORE_DIMENSION_IDS].sort());
    expect(r.weights.recency).toBeGreaterThanOrEqual(0.1 - 1e-9);
    expect(r.weights.ai_judgment).toBeGreaterThanOrEqual(0.1 - 1e-9);
    expect(sum(r.weights)).toBeCloseTo(1, 9);
  });

  it("clamps a dominating core dimension to the 50% cap", () => {
    const r = normalizeWeights({ ai_tool_depth: 0.9, shipped_work: 0.05, ai_judgment: 0.03, recency: 0.02 });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.adjusted).toBe(true);
    expect(r.weights.ai_tool_depth).toBeCloseTo(0.5, 6);
    expect(sum(r.weights)).toBeCloseTo(1, 9);
    for (const w of Object.values(r.weights)) expect(w).toBeGreaterThanOrEqual(BOUNDS.core.min - 1e-9);
  });

  it("rescales weights given as percentages and reports it as adjusted", () => {
    const r = normalizeWeights({ ai_tool_depth: 25, shipped_work: 25, ai_judgment: 25, recency: 25 });
    expect(r.ok && sum(r.weights)).toBeCloseTo(1, 9);
    expect(r.ok && r.adjusted).toBe(true);
  });

  it("caps ONE dominating custom dimension at its own 20% maximum, below the 30% group cap", () => {
    const r = normalizeWeights({ ...equalCore, custom_a: 5 }, [c("a")]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.weights.custom_a).toBeLessThanOrEqual(BOUNDS.custom.max + 1e-9);
    expect(r.weights.custom_a).toBeCloseTo(0.2, 6);
  });

  it("caps all custom dimensions together at 30%, each within 5%-20%", () => {
    const customs = [c("a"), c("b"), c("c")];
    const r = normalizeWeights({ ...equalCore, custom_a: 0.2, custom_b: 0.2, custom_c: 0.2 }, customs);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const total = r.weights.custom_a! + r.weights.custom_b! + r.weights.custom_c!;
    expect(total).toBeLessThanOrEqual(0.3 + 1e-9);
    expect(sum(r.weights)).toBeCloseTo(1, 9);
    for (const id of ["custom_a", "custom_b", "custom_c"]) {
      expect(r.weights[id]).toBeGreaterThanOrEqual(0.05 - 1e-9);
      expect(r.weights[id]).toBeLessThanOrEqual(0.2 + 1e-9);
    }
  });

  it("redistributes ASYMMETRIC weights correctly when the custom-total cap is active (independently computed)", () => {
    // custom total 0.40 > 0.30 so the groups are projected separately:
    //   custom [0.20, 0.15, 0.05] onto sum 0.30 (lo .05, hi .20): lambda = 0.05 -> [0.15, 0.10, 0.05]
    //   core   [0.25, 0.15, 0.10, 0.10] onto sum 0.70 (lo .10, hi .50): lambda = -0.025 -> [0.275, 0.175, 0.125, 0.125]
    const r = normalizeWeights(
      { ai_tool_depth: 0.25, shipped_work: 0.15, ai_judgment: 0.1, recency: 0.1, custom_a: 0.2, custom_b: 0.15, custom_c: 0.05 },
      [c("a"), c("b"), c("c")],
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const want: Record<string, number> = {
      ai_tool_depth: 0.275, shipped_work: 0.175, ai_judgment: 0.125, recency: 0.125,
      custom_a: 0.15, custom_b: 0.1, custom_c: 0.05,
    };
    for (const [id, w] of Object.entries(want)) expect(r.weights[id], id).toBeCloseTo(w, 9);
  });
  it("preserves a valid profile whose custom total is exactly the 30% maximum", () => {
    const w = { ai_tool_depth: 0.175, shipped_work: 0.175, ai_judgment: 0.175, recency: 0.175, custom_a: 0.15, custom_b: 0.15 };
    const r = normalizeWeights(w, [c("a"), c("b")]);
    expect(r.ok && r.adjusted).toBe(false);
    for (const [id, x] of Object.entries(w)) expect(r.ok && r.weights[id], id).toBeCloseTo(x, 9);
    expect(evidenceScore(w, { ai_tool_depth: 4, shipped_work: 4, ai_judgment: 4, recency: 4, custom_a: 4, custom_b: 4 })).toBeCloseTo(1, 9);
  });
  it("rejects an infeasible dimension set instead of adjusting silently", () => {
    const many = Array.from({ length: 7 }, (_, i) => c(`d${i}`));
    expect(normalizeWeights({ ai_tool_depth: 1 }, many)).toEqual({ ok: false, reason: "infeasible_dimension_set" });
  });

  it("rejects no weight at all", () => {
    expect(normalizeWeights({})).toEqual({ ok: false, reason: "no_weight" });
    expect(normalizeWeights({ recency: 0 })).toEqual({ ok: false, reason: "no_weight" });
  });

  it("rejects unknown, negative, non-finite and non-number weights", () => {
    expect(normalizeWeights({ nope: 1 })).toEqual({ ok: false, reason: "unknown_dimension:nope" });
    expect(normalizeWeights({ recency: -1 })).toEqual({ ok: false, reason: "invalid_weight" });
    expect(normalizeWeights({ recency: NaN })).toEqual({ ok: false, reason: "invalid_weight" });
    expect(normalizeWeights({ recency: Infinity })).toEqual({ ok: false, reason: "invalid_weight" });
    expect(normalizeWeights({ recency: "1" as unknown as number })).toEqual({ ok: false, reason: "invalid_weight" });
  });

  it("rejects a __proto__ key in the proposal and as a custom id", () => {
    const evil = JSON.parse('{"__proto__": 1, "recency": 1}') as Record<string, number>;
    expect(normalizeWeights(evil)).toEqual({ ok: false, reason: "unknown_dimension:__proto__" });
    expect(normalizeWeights({}, [{ id: "__proto__" }])).toEqual({ ok: false, reason: "invalid_custom_id:__proto__" });
  });

  it("does not overflow on huge finite weights", () => {
    const r = normalizeWeights({ ai_tool_depth: 1.7e308, shipped_work: 1e308 });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(Object.values(r.weights).every(Number.isFinite)).toBe(true);
    expect(sum(r.weights)).toBeCloseTo(1, 9);
    expect(r.weights.ai_tool_depth).toBeGreaterThan(r.weights.shipped_work!);
  });

  it("is deterministic", () => {
    const p = { ai_tool_depth: 0.7, shipped_work: 0.2, ai_judgment: 0.05, recency: 0.05 };
    expect(normalizeWeights(p)).toEqual(normalizeWeights(p));
  });
});

describe("evidenceScore", () => {
  const allFour = { ai_tool_depth: 4, shipped_work: 4, ai_judgment: 4, recency: 4 };
  it("uses a fixed denominator and counts no_evidence as zero", () => {
    expect(evidenceScore(equalCore, allFour)).toBeCloseTo(1, 9);
    expect(evidenceScore(equalCore, { ...allFour, recency: "no_evidence" })).toBeCloseTo(0.75, 9);
  });
  it("applies each weight to its own score, and counts a score of 1 as 1", () => {
    const w = { ai_tool_depth: 0.5, shipped_work: 0.2, ai_judgment: 0.2, recency: 0.1 };
    // (0.5*1 + 0.2*2 + 0.2*3 + 0.1*4) / 4
    expect(evidenceScore(w, { ai_tool_depth: 1, shipped_work: 2, ai_judgment: 3, recency: 4 })).toBeCloseTo(0.475, 9);
    // swapping the scores between dimensions must change the result (weights are per dimension)
    expect(evidenceScore(w, { ai_tool_depth: 4, shipped_work: 3, ai_judgment: 2, recency: 1 })).toBeCloseTo(0.775, 9);
  });
  it("applies unequal weights when a dimension has no evidence", () => {
    const w = { ai_tool_depth: 0.5, shipped_work: 0.2, ai_judgment: 0.2, recency: 0.1 };
    // (0 + 0.2*2 + 0.2*3 + 0.1*4) / 4
    expect(evidenceScore(w, { ai_tool_depth: "no_evidence", shipped_work: 2, ai_judgment: 3, recency: 4 })).toBeCloseTo(0.35, 9);
  });
  it("an all-gap candidate is complete, not an error: every requirement is a gap and the internal aggregate is zero", () => {
    const gaps = Object.fromEntries(CORE_DIMENSION_IDS.map((id) => [id, "no_evidence" as const]));
    expect(evidenceScore(equalCore, gaps)).toBe(0);
  });
  it("accepts namespaced custom dimensions", () => {
    const w = { ai_tool_depth: 0.2, shipped_work: 0.2, ai_judgment: 0.2, recency: 0.2, custom_x: 0.2 };
    expect(evidenceScore(w, { ...allFour, custom_x: 2 })).toBeCloseTo(0.9, 9);
  });
  it("rejects weights missing a core dimension", () => {
    expect(() => evidenceScore({ ai_tool_depth: 0.5, shipped_work: 0.5 }, { ai_tool_depth: 1, shipped_work: 1 })).toThrow(
      /missing core dimension/,
    );
  });
  it("rejects negative, NaN, infinite and unknown-key weights", () => {
    expect(() => evidenceScore({ ...equalCore, recency: -0.5, shipped_work: 1 }, allFour)).toThrow(/invalid weight/);
    expect(() => evidenceScore({ ...equalCore, recency: NaN }, allFour)).toThrow(/invalid weight/);
    expect(() => evidenceScore({ ...equalCore, recency: Infinity }, allFour)).toThrow(/invalid weight/);
    expect(() => evidenceScore({ ...equalCore, bogus: 0 }, allFour)).toThrow(/unknown dimension/);
  });
  describe("enforces the weight policy on stored weights", () => {
    const core = (a: number, b: number, c: number, d: number) => ({ ai_tool_depth: a, shipped_work: b, ai_judgment: c, recency: d });
    it("rejects a core weight above 50% or below 10%, each on its own", () => {
      expect(() => evidenceScore(core(1, 0, 0, 0), allFour)).toThrow(/outside the policy bounds/);
      expect(() => evidenceScore(core(0.55, 0.15, 0.15, 0.15), allFour)).toThrow(/outside the policy bounds/);
      expect(() => evidenceScore(core(0.45, 0.45, 0.1, 0), allFour)).toThrow(/outside the policy bounds/);
      expect(() => evidenceScore(core(0.3, 0.3, 0.3, 0.09999), allFour)).toThrow(/outside the policy bounds/);
    });
    it("accepts the exact core bounds", () => {
      expect(evidenceScore(core(0.5, 0.2, 0.2, 0.1), allFour)).toBeCloseTo(1, 9);
    });
    it("rejects a custom weight above 20% or below 5%, each on its own", () => {
      expect(() => evidenceScore({ ...core(0.2, 0.2, 0.2, 0.19), custom_x: 0.21 }, { ...allFour, custom_x: 1 })).toThrow(/outside the policy bounds/);
      expect(() => evidenceScore({ ...core(0.25, 0.25, 0.25, 0.21), custom_x: 0.04 }, { ...allFour, custom_x: 1 })).toThrow(/outside the policy bounds/);
    });
    it("rejects custom weights that exceed the 30% total even when each is within bounds", () => {
      const w = { ...core(0.15, 0.15, 0.125, 0.125), custom_a: 0.15, custom_b: 0.15, custom_c: 0.15 };
      expect(() => evidenceScore(w, { ...allFour, custom_a: 1, custom_b: 1, custom_c: 1 })).toThrow(/total cap/);
    });
  });
  it("rejects weights that do not sum to 1, missing scores and invalid scores", () => {
    expect(() => evidenceScore({ ...equalCore, recency: 0.2 }, allFour)).toThrow(/sum to 1/);
    expect(() => evidenceScore(equalCore, { ai_tool_depth: 1 })).toThrow(/missing score/);
    for (const bad of [0, 5, 2.5, NaN]) {
      expect(() => evidenceScore(equalCore, { ...allFour, recency: bad })).toThrow(/invalid score/);
    }
  });
});

describe("confidence: each condition on its own", () => {
  const r = (sourceId: string, direct: boolean) => ({ sourceId, direct });
  it("high needs 3+ receipts AND 2+ sources AND 2+ direct", () => {
    expect(confidence([r("s1", true), r("s2", true), r("s2", false)])).toBe("high");
  });
  it("two direct receipts from two sources is only medium (needs 3 receipts)", () => {
    expect(confidence([r("s1", true), r("s2", true)])).toBe("medium");
  });
  it("three receipts from two sources with one direct is only medium (needs 2 direct)", () => {
    expect(confidence([r("s1", true), r("s2", false), r("s2", false)])).toBe("medium");
  });
  it("three direct receipts from one source is only medium (needs 2 sources)", () => {
    expect(confidence([r("s1", true), r("s1", true), r("s1", true)])).toBe("medium");
  });
  it("medium with 2 receipts or 1 direct; low otherwise", () => {
    expect(confidence([r("s1", false), r("s2", false)])).toBe("medium");
    expect(confidence([r("s1", true)])).toBe("medium");
    expect(confidence([r("s1", false)])).toBe("low");
    expect(confidence([])).toBe("low");
  });
});
