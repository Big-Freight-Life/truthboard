import { describe, expect, it } from "vitest";
import { confidence } from "../src/scoring";
import {
  MAX_APPROVED_RECEIPTS,
  MIN_RECEIPTS_BOUNDS,
  checkApprovalCapacity,
  evidenceSufficiency,
  groupBySource,
  groupBySufficiency,
  neutralOrder,
  selectHighlights,
  type HighlightInput,
} from "../src/evidence-set";

const ids = (n: number) => Array.from({ length: n }, (_, i) => `r${i + 1}`);

describe("constants", () => {
  it("fix the cap at 12 receipts and the per-job minimum at 1 to 4", () => {
    expect(MAX_APPROVED_RECEIPTS).toBe(12);
    expect(MIN_RECEIPTS_BOUNDS).toEqual({ min: 1, max: 4 });
  });
});

describe("checkApprovalCapacity", () => {
  it("allows a new approval while fewer than 12 are approved", () => {
    expect(checkApprovalCapacity([], "new")).toEqual({ ok: true });
    expect(checkApprovalCapacity(ids(11), "new")).toEqual({ ok: true });
  });
  it("refuses the 13th approval", () => {
    expect(checkApprovalCapacity(ids(12), "new")).toEqual({ ok: false, reason: "cap_reached" });
  });
  it("does not use a new slot for a receipt that is already approved", () => {
    expect(checkApprovalCapacity(ids(12), "r5")).toEqual({ ok: true });
  });
  it("fails closed on a corrupt approved list", () => {
    expect(checkApprovalCapacity(["a", "b", "a"], "c")).toEqual({ ok: false, reason: "duplicate_ids" });
    expect(checkApprovalCapacity(ids(13), "r5")).toEqual({ ok: false, reason: "cap_reached" });
    expect(checkApprovalCapacity(ids(13), "new")).toEqual({ ok: false, reason: "cap_reached" });
  });
});

describe("evidenceSufficiency", () => {
  it("compares usable receipts with the minimum, inclusive", () => {
    expect(evidenceSufficiency(0, 1)).toBe("not_enough");
    expect(evidenceSufficiency(1, 1)).toBe("enough");
    expect(evidenceSufficiency(1, 2)).toBe("not_enough");
    expect(evidenceSufficiency(2, 2)).toBe("enough");
    expect(evidenceSufficiency(12, 4)).toBe("enough");
    expect(evidenceSufficiency(3, 4)).toBe("not_enough");
  });
  it("rejects a minimum outside 1 to 4 or not an integer", () => {
    for (const bad of [0, 5, -1, 1.5, NaN, Infinity]) {
      expect(() => evidenceSufficiency(3, bad), String(bad)).toThrow(/minimum receipts/);
    }
    expect(() => evidenceSufficiency(3, "2" as unknown as number)).toThrow(/minimum receipts/);
  });
  it("rejects an invalid usable count", () => {
    for (const bad of [-1, 1.5, NaN, Infinity, 2 ** 53]) {
      expect(() => evidenceSufficiency(bad, 2), String(bad)).toThrow(/usable receipt count/);
    }
  });
});

describe("groupBySufficiency", () => {
  const people = [
    { id: "a", usableReceipts: 3 },
    { id: "b", usableReceipts: 1 },
    { id: "c", usableReceipts: 2 },
    { id: "d", usableReceipts: 0 },
  ];
  it("puts everyone in exactly one list and keeps the original order", () => {
    const g = groupBySufficiency(people, 2);
    expect(g.enough.map((p) => p.id)).toEqual(["a", "c"]);
    expect(g.notEnough.map((p) => p.id)).toEqual(["b", "d"]);
    expect([...g.enough, ...g.notEnough].map((p) => p.id).sort()).toEqual(["a", "b", "c", "d"]);
  });
  it("never drops anyone, whatever the minimum", () => {
    for (const min of [1, 2, 3, 4]) {
      const g = groupBySufficiency(people, min);
      expect(g.enough.length + g.notEnough.length, String(min)).toBe(4);
    }
  });
  it("moves candidates between lists as the minimum changes", () => {
    expect(groupBySufficiency(people, 1).notEnough.map((p) => p.id)).toEqual(["d"]);
    expect(groupBySufficiency(people, 4).enough.map((p) => p.id)).toEqual([]);
  });
  it("rejects an invalid minimum even for an empty list", () => {
    expect(() => groupBySufficiency([], 0)).toThrow(/minimum receipts/);
  });
});

describe("groupBySource", () => {
  it("groups in first-seen order and keeps item order", () => {
    const g = groupBySource([
      { sourceId: "yt", n: 1 },
      { sourceId: "gh", n: 2 },
      { sourceId: "yt", n: 3 },
    ]);
    expect(g).toEqual([
      { sourceId: "yt", items: [{ sourceId: "yt", n: 1 }, { sourceId: "yt", n: 3 }] },
      { sourceId: "gh", items: [{ sourceId: "gh", n: 2 }] },
    ]);
  });
  it("handles ids that look like object internals", () => {
    expect(groupBySource([{ sourceId: "__proto__" }, { sourceId: "__proto__" }])).toEqual([
      { sourceId: "__proto__", items: [{ sourceId: "__proto__" }, { sourceId: "__proto__" }] },
    ]);
  });
  it("returns nothing for nothing", () => {
    expect(groupBySource([])).toEqual([]);
  });
});

describe("many receipts from one source add depth, not independent confirmation", () => {
  it("twelve direct receipts from one source are not high confidence", () => {
    const twelve = ids(12).map((id) => ({ sourceId: "one-channel", direct: true, id }));
    expect(groupBySource(twelve)).toHaveLength(1);
    expect(confidence(twelve)).toBe("medium");
  });
  it("the same receipts across two sources are high confidence", () => {
    const mixed = ids(12).map((id, i) => ({ sourceId: i < 6 ? "a" : "b", direct: true, id }));
    expect(confidence(mixed)).toBe("high");
  });
});

describe("neutralOrder", () => {
  const people = ids(40);
  it("is a permutation: everyone appears exactly once", () => {
    const out = neutralOrder(people, "session-1");
    expect(out).toHaveLength(40);
    expect([...out].sort()).toEqual([...people].sort());
  });
  it("is the same for the same seed, whatever order the ids are supplied in", () => {
    const a = neutralOrder(people, "session-1");
    expect(neutralOrder([...people].reverse(), "session-1")).toEqual(a);
    expect(neutralOrder([...people.slice(20), ...people.slice(0, 20)], "session-1")).toEqual(a);
  });
  it("differs between seeds", () => {
    const a = neutralOrder(people, "session-1");
    const b = neutralOrder(people, "session-2");
    expect(b).not.toEqual(a);
    expect([...b].sort()).toEqual([...a].sort());
  });
  it("does not leave the list in the supplied order", () => {
    expect(neutralOrder(people, "session-1")).not.toEqual(people);
    expect(neutralOrder(people, "session-1")).not.toEqual([...people].reverse());
  });
  it("spreads who comes first across many seeds", () => {
    const firsts = new Set<string>();
    for (let i = 0; i < 60; i++) firsts.add(neutralOrder(people, `s${i}`)[0]!);
    expect(firsts.size).toBeGreaterThan(15);
  });
  it("handles nothing and one", () => {
    expect(neutralOrder([], "s")).toEqual([]);
    expect(neutralOrder(["only"], "s")).toEqual(["only"]);
  });
  it("rejects a missing seed and duplicate ids", () => {
    expect(() => neutralOrder(people, "")).toThrow(/session seed/);
    expect(() => neutralOrder(people, undefined as unknown as string)).toThrow(/session seed/);
    expect(() => neutralOrder(["a", "b", "a"], "s")).toThrow(/duplicate candidate ids/);
  });
});

const d = (s: string) => new Date(s);
const item = (over: Partial<HighlightInput> & { receiptId: string }): HighlightInput => ({
  sourceId: "s1",
  evidenceDate: null,
  setsScoreFor: [],
  weakensScoreFor: [],
  ...over,
});
const asObject = (m: Map<string, string[]>) => Object.fromEntries(m);

describe("selectHighlights", () => {
  it("highlights a receipt that set a score", () => {
    expect(asObject(selectHighlights([item({ receiptId: "a", setsScoreFor: ["ai_tool_depth"] })]))).toEqual({ a: ["set_score"] });
  });
  it("highlights a receipt that weakens a score", () => {
    expect(asObject(selectHighlights([item({ receiptId: "a", weakensScoreFor: ["shipped_work"] })]))).toEqual({ a: ["weakens_score"] });
  });
  it("lists every reason that applies, in a fixed order", () => {
    const got = selectHighlights([
      item({ receiptId: "a", evidenceDate: d("2026-08-01"), setsScoreFor: ["x"], weakensScoreFor: ["y"] }),
      item({ receiptId: "b", evidenceDate: d("2026-03-01") }),
    ]);
    expect(asObject(got)).toEqual({ a: ["set_score", "weakens_score", "newest"] });
  });
  it("marks the newest receipt of a source with at least two dated receipts", () => {
    const got = selectHighlights([
      item({ receiptId: "old", evidenceDate: d("2026-02-03") }),
      item({ receiptId: "new", evidenceDate: d("2026-08-14") }),
      item({ receiptId: "mid", evidenceDate: d("2026-06-20") }),
    ]);
    expect(asObject(got)).toEqual({ new: ["newest"] });
  });
  it("does not call the only receipt of a source the newest", () => {
    expect(selectHighlights([item({ receiptId: "only", evidenceDate: d("2026-08-14") })]).size).toBe(0);
  });
  it("needs two DATED receipts: an undated one does not make the dated one newest", () => {
    const got = selectHighlights([
      item({ receiptId: "dated", evidenceDate: d("2026-08-14") }),
      item({ receiptId: "undated", evidenceDate: null }),
    ]);
    expect(got.size).toBe(0);
  });
  it("an undated receipt is never the newest", () => {
    const got = selectHighlights([
      item({ receiptId: "a", evidenceDate: d("2026-01-01") }),
      item({ receiptId: "b", evidenceDate: d("2026-02-01") }),
      item({ receiptId: "u", evidenceDate: null }),
    ]);
    expect(asObject(got)).toEqual({ b: ["newest"] });
  });
  it("marks every receipt tied for newest", () => {
    const got = selectHighlights([
      item({ receiptId: "a", evidenceDate: d("2026-08-14") }),
      item({ receiptId: "b", evidenceDate: d("2026-08-14") }),
      item({ receiptId: "c", evidenceDate: d("2026-01-01") }),
    ]);
    expect(asObject(got)).toEqual({ a: ["newest"], b: ["newest"] });
  });
  it("judges newest within each source separately", () => {
    const got = selectHighlights([
      item({ receiptId: "y1", sourceId: "yt", evidenceDate: d("2026-02-01") }),
      item({ receiptId: "y2", sourceId: "yt", evidenceDate: d("2026-04-01") }),
      item({ receiptId: "g1", sourceId: "gh", evidenceDate: d("2025-01-01") }),
      item({ receiptId: "g2", sourceId: "gh", evidenceDate: d("2025-03-01") }),
    ]);
    expect(asObject(got)).toEqual({ y2: ["newest"], g2: ["newest"] });
  });
  it("gives the same answer whatever the input order", () => {
    const base = [
      item({ receiptId: "a", evidenceDate: d("2026-02-01"), setsScoreFor: ["x"] }),
      item({ receiptId: "b", evidenceDate: d("2026-04-01") }),
      item({ receiptId: "c", sourceId: "s2", weakensScoreFor: ["y"] }),
    ];
    const forward = asObject(selectHighlights(base));
    expect(asObject(selectHighlights([...base].reverse()))).toEqual(forward);
    expect(forward).toEqual({ a: ["set_score"], b: ["newest"], c: ["weakens_score"] });
  });
  it("leaves out receipts with no reason", () => {
    const got = selectHighlights([item({ receiptId: "plain" }), item({ receiptId: "x", setsScoreFor: ["d"] })]);
    expect([...got.keys()]).toEqual(["x"]);
  });
  it("rejects duplicate receipt ids and invalid dates", () => {
    expect(() => selectHighlights([item({ receiptId: "a" }), item({ receiptId: "a" })])).toThrow(/duplicate receipt id a/);
    expect(() => selectHighlights([item({ receiptId: "a", evidenceDate: new Date("nope") })])).toThrow(/invalid evidence date for a/);
  });
});
