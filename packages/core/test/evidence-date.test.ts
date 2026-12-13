import { describe, expect, it } from "vitest";
import {
  addMonthsUTC,
  nextBoundary,
  receiptDate as receiptDateAt,
  recencyBand,
  resolveWorkDate,
  validUntil,
} from "../src/evidence-date";

const d = (s: string) => new Date(s);
const now = d("2026-11-05T00:00:00Z");
const receiptDate = (mode: Parameters<typeof receiptDateAt>[0], dates: Parameters<typeof receiptDateAt>[1]) => receiptDateAt(mode, dates, now);

describe("resolveWorkDate", () => {
  it("takes the earliest non-rejected date", () => {
    const r = resolveWorkDate(
      [
        { kind: "publication", date: d("2026-09-01T00:00:00Z") },
        { kind: "source_work", date: d("2026-03-01T00:00:00Z") },
      ],
      now,
    );
    expect(r.date).toEqual(d("2026-03-01T00:00:00Z"));
  });

  it("lets an earlier self-reported work date beat a recent publication date", () => {
    const r = resolveWorkDate(
      [
        { kind: "publication", date: d("2026-10-01T00:00:00Z") },
        { kind: "self_reported", date: d("2023-05-01T00:00:00Z") },
      ],
      now,
    );
    expect(r.date).toEqual(d("2023-05-01T00:00:00Z"));
  });

  it("rejects a work date later than the publication upper bound", () => {
    const r = resolveWorkDate(
      [
        { kind: "publication", date: d("2025-01-01T00:00:00Z") },
        { kind: "self_reported", date: d("2026-06-01T00:00:00Z") },
      ],
      now,
    );
    expect(r.date).toEqual(d("2025-01-01T00:00:00Z"));
    expect(r.rejected.map((x) => x.reason)).toEqual(["after_publication"]);
  });

  it("uses the earliest publication as the bound, so re-publication never resets age", () => {
    const r = resolveWorkDate(
      [
        { kind: "publication", date: d("2024-01-01T00:00:00Z") },
        { kind: "publication", date: d("2026-10-01T00:00:00Z") },
      ],
      now,
    );
    expect(r.date).toEqual(d("2024-01-01T00:00:00Z"));
  });

  describe("a work date later than the EARLIEST publication is rejected, whatever the publication order", () => {
    const early = d("2024-01-01T00:00:00Z");
    const late = d("2026-01-01T00:00:00Z");
    const between = d("2025-01-01T00:00:00Z");
    for (const kind of ["self_reported", "source_work"] as const) {
      for (const [name, pubs] of [["early first", [early, late]], ["late first", [late, early]]] as const) {
        it(`${kind}, publications ${name}`, () => {
          const work = { kind, date: between };
          const r = resolveWorkDate([...pubs.map((date) => ({ kind: "publication" as const, date })), work], now);
          expect(r.rejected).toEqual([{ candidate: work, reason: "after_publication" }]);
          expect(r.date).toEqual(early);
          expect(r.missing).toBe(false);
        });
      }
    }
    it("a work date on or before the earliest publication is kept (and the earlier one wins)", () => {
      const r = resolveWorkDate(
        [
          { kind: "publication", date: late },
          { kind: "source_work", date: early },
          { kind: "self_reported", date: d("2023-06-01T00:00:00Z") },
        ],
        now,
      );
      expect(r.rejected).toEqual([]);
      expect(r.date).toEqual(d("2023-06-01T00:00:00Z"));
    });
  });

  it("keeps very old dates as the earliest evidence; they never make old work look fresh", () => {
    const r = resolveWorkDate(
      [
        { kind: "self_reported", date: d("1969-06-01T00:00:00Z") },
        { kind: "publication", date: d("2026-11-01T00:00:00Z") },
      ],
      now,
    );
    expect(r.date).toEqual(d("1969-06-01T00:00:00Z"));
    expect(recencyBand(r.date, now)).toBe("24+");
  });

  it("throws on an invalid now instead of accepting future dates", () => {
    expect(() => resolveWorkDate([{ kind: "self_reported", date: d("2027-01-01T00:00:00Z") }], new Date("nope"))).toThrow(
      /invalid now/,
    );
    expect(() => recencyBand(d("2026-01-01T00:00:00Z"), new Date("nope"))).toThrow(/invalid now/);
    expect(() => nextBoundary(d("2026-01-01T00:00:00Z"), new Date("nope"))).toThrow(/invalid now/);
  });

  it("rejects future and invalid dates", () => {
    const r = resolveWorkDate(
      [
        { kind: "self_reported", date: d("2027-01-01T00:00:00Z") },
        { kind: "self_reported", date: new Date("nope") },
      ],
      now,
    );
    expect(r.date).toBeNull();
    expect(r.missing).toBe(true);
    expect(r.rejected.map((x) => x.reason).sort()).toEqual(["future", "invalid"]);
  });

  it("reports a missing date when there are no candidates", () => {
    expect(resolveWorkDate([], now)).toEqual({ date: null, rejected: [], missing: true });
  });
});

describe("addMonthsUTC", () => {
  it("clamps to the end of a shorter month", () => {
    expect(addMonthsUTC(d("2026-08-31T00:00:00Z"), 6)).toEqual(d("2027-02-28T00:00:00Z"));
    expect(addMonthsUTC(d("2023-08-31T00:00:00Z"), 6)).toEqual(d("2024-02-29T00:00:00Z"));
  });
  it("does not remap years 0-99 to 1900-1999", () => {
    expect(addMonthsUTC(d("0099-01-01T00:00:00Z"), 6)).toEqual(d("0099-07-01T00:00:00Z"));
  });
  it("rolls the year over", () => {
    expect(addMonthsUTC(d("2026-11-15T00:00:00Z"), 6)).toEqual(d("2027-05-15T00:00:00Z"));
    expect(addMonthsUTC(d("2026-11-15T00:00:00Z"), 24)).toEqual(d("2028-11-15T00:00:00Z"));
  });
});

describe("recencyBand and nextBoundary", () => {
  it("assigns bands by months since the date", () => {
    expect(recencyBand(d("2026-08-01T00:00:00Z"), now)).toBe("0-6");
    expect(recencyBand(d("2026-02-01T00:00:00Z"), now)).toBe("6-12");
    expect(recencyBand(d("2025-03-01T00:00:00Z"), now)).toBe("12-24");
    expect(recencyBand(d("2023-01-01T00:00:00Z"), now)).toBe("24+");
  });
  it("changes band exactly at +6, +12 and +24 months: just before, exactly at, just after", () => {
    const date = d("2026-05-05T00:00:00Z");
    const band = (iso: string) => recencyBand(date, d(iso));
    expect(band("2026-11-04T23:59:59Z")).toBe("0-6");
    expect(band("2026-11-05T00:00:00Z")).toBe("6-12");
    expect(band("2026-11-05T00:00:01Z")).toBe("6-12");
    expect(band("2027-05-04T23:59:59Z")).toBe("6-12");
    expect(band("2027-05-05T00:00:00Z")).toBe("12-24");
    expect(band("2027-05-05T00:00:01Z")).toBe("12-24");
    expect(band("2028-05-04T23:59:59Z")).toBe("12-24");
    expect(band("2028-05-05T00:00:00Z")).toBe("24+");
    expect(band("2028-05-05T00:00:01Z")).toBe("24+");
  });
  it("treats a missing date as the oldest band", () => {
    expect(recencyBand(null, now)).toBe("24+");
  });
  it("changes band exactly at the boundary", () => {
    const date = d("2026-05-05T00:00:00Z");
    expect(recencyBand(date, d("2026-11-04T23:59:59Z"))).toBe("0-6");
    expect(recencyBand(date, d("2026-11-05T00:00:00Z"))).toBe("6-12");
  });
  it("returns the next boundary, or null in the oldest band or with no date", () => {
    expect(nextBoundary(d("2026-08-01T00:00:00Z"), now)).toEqual(d("2027-02-01T00:00:00Z"));
    expect(nextBoundary(d("2023-01-01T00:00:00Z"), now)).toBeNull();
    expect(nextBoundary(null, now)).toBeNull();
  });
});

describe("nextBoundary and validUntil find each band boundary in turn", () => {
  const date = d("2026-05-05T00:00:00Z");
  it("0-6 months old: the next boundary is +6 months", () => {
    expect(nextBoundary(date, d("2026-06-01T00:00:00Z"))).toEqual(d("2026-11-05T00:00:00Z"));
    expect(validUntil([date], d("2026-06-01T00:00:00Z"))).toEqual(d("2026-11-05T00:00:00Z"));
  });
  it("6-12 months old (including exactly at +6): the next boundary is +12 months", () => {
    expect(nextBoundary(date, d("2026-11-05T00:00:00Z"))).toEqual(d("2027-05-05T00:00:00Z"));
    expect(nextBoundary(date, d("2027-05-04T23:59:59Z"))).toEqual(d("2027-05-05T00:00:00Z"));
    expect(validUntil([date], d("2027-01-01T00:00:00Z"))).toEqual(d("2027-05-05T00:00:00Z"));
  });
  it("12-24 months old (including exactly at +12): the next boundary is +24 months", () => {
    expect(nextBoundary(date, d("2027-05-05T00:00:00Z"))).toEqual(d("2028-05-05T00:00:00Z"));
    expect(nextBoundary(date, d("2028-05-04T23:59:59Z"))).toEqual(d("2028-05-05T00:00:00Z"));
    expect(validUntil([date], d("2027-09-01T00:00:00Z"))).toEqual(d("2028-05-05T00:00:00Z"));
  });
  it("24+ months old (including exactly at +24): there is no further boundary", () => {
    expect(nextBoundary(date, d("2028-05-05T00:00:00Z"))).toBeNull();
    expect(validUntil([date], d("2029-01-01T00:00:00Z"))).toBeNull();
  });
});

describe("receiptDate", () => {
  it("independent: latest dated excerpt, ignoring undated ones", () => {
    expect(receiptDate("independent", [d("2024-01-01T00:00:00Z"), d("2026-01-01T00:00:00Z"), null])).toEqual(
      d("2026-01-01T00:00:00Z"),
    );
    expect(receiptDate("independent", [null, null])).toBeNull();
  });
  it("joint: oldest necessary excerpt; any missing date makes it missing", () => {
    expect(receiptDate("joint", [d("2024-01-01T00:00:00Z"), d("2026-01-01T00:00:00Z")])).toEqual(
      d("2024-01-01T00:00:00Z"),
    );
    expect(receiptDate("joint", [d("2024-01-01T00:00:00Z"), null])).toBeNull();
  });
  it("is missing with no excerpts", () => {
    expect(receiptDate("independent", [])).toBeNull();
    expect(receiptDate("joint", [])).toBeNull();
  });
});

describe("time of day is preserved (anniversaries are exact to the millisecond)", () => {
  const date = d("2026-05-05T13:47:21.123Z");
  it("addMonthsUTC keeps hours, minutes, seconds and milliseconds", () => {
    expect(addMonthsUTC(date, 6)).toEqual(d("2026-11-05T13:47:21.123Z"));
    expect(addMonthsUTC(date, 12)).toEqual(d("2027-05-05T13:47:21.123Z"));
    expect(addMonthsUTC(d("2026-08-31T23:59:59.999Z"), 6)).toEqual(d("2027-02-28T23:59:59.999Z"));
  });
  it("nextBoundary, validUntil and recencyBand use the exact timestamp", () => {
    expect(nextBoundary(date, d("2026-06-01T00:00:00Z"))).toEqual(d("2026-11-05T13:47:21.123Z"));
    expect(validUntil([date], d("2026-06-01T00:00:00Z"))).toEqual(d("2026-11-05T13:47:21.123Z"));
    expect(recencyBand(date, d("2026-11-05T13:47:21.122Z"))).toBe("0-6");
    expect(recencyBand(date, d("2026-11-05T13:47:21.123Z"))).toBe("6-12");
  });
});

describe("a date exactly equal to now is not in the future", () => {
  it("is accepted", () => {
    const r = resolveWorkDate([{ kind: "self_reported", date: now }], now);
    expect(r.rejected).toEqual([]);
    expect(r.date).toEqual(now);
    expect(resolveWorkDate([{ kind: "self_reported", date: new Date(now.getTime() + 1) }], now).rejected.map((x) => x.reason)).toEqual(["future"]);
  });
});

describe("a work date exactly equal to the earliest publication is kept", () => {
  for (const kind of ["self_reported", "source_work"] as const) {
    it(kind, () => {
      const at = d("2025-01-01T00:00:00Z");
      const r = resolveWorkDate([{ kind: "publication", date: at }, { kind, date: at }], now);
      expect(r.rejected).toEqual([]);
      expect(r.date).toEqual(at);
    });
  }
});

describe("input validation at public entry points", () => {
  it("validUntil and receiptDate reject invalid dates instead of returning null", () => {
    expect(() => validUntil([], new Date("nope"))).toThrow(/invalid now/);
    expect(() => validUntil([d("2026-01-01T00:00:00Z")], new Date("nope"))).toThrow(/invalid now/);
    expect(() => receiptDate("independent", [new Date("nope")])).toThrow(/invalid evidence date/);
    expect(() => receiptDate("joint", [d("2026-01-01T00:00:00Z"), new Date("nope")])).toThrow(/invalid evidence date/);
  });
});

describe("validUntil", () => {
  it("is the earliest upcoming boundary across the whole input set", () => {
    expect(validUntil([d("2026-08-01T00:00:00Z"), d("2026-06-01T00:00:00Z")], now)).toEqual(
      d("2026-12-01T00:00:00Z"),
    );
  });
  it("is null when no boundary lies ahead (all oldest, undated, or empty)", () => {
    expect(validUntil([d("2023-01-01T00:00:00Z"), null], now)).toBeNull();
    expect(validUntil([], now)).toBeNull();
  });
});

describe("direct entry points reject what the contract rejects", () => {
  const future = d("2026-11-05T00:00:00.001Z"); // now + 1ms
  it("recencyBand, nextBoundary and validUntil reject an evidence date later than now", () => {
    for (const later of [future, d("2027-01-01T00:00:00Z"), d("9999-01-01T00:00:00Z")]) {
      expect(() => recencyBand(later, now), later.toISOString()).toThrow(/in the future/);
      expect(() => nextBoundary(later, now), later.toISOString()).toThrow(/in the future/);
      expect(() => validUntil([d("2026-01-01T00:00:00Z"), later], now), later.toISOString()).toThrow(/in the future/);
    }
  });
  it("still accepts an evidence date exactly equal to now", () => {
    expect(recencyBand(now, now)).toBe("0-6");
    expect(nextBoundary(now, now)).toEqual(d("2027-05-05T00:00:00Z"));
  });
  it("rejects an invalid evidence date passed directly", () => {
    expect(() => recencyBand(new Date("nope"), now)).toThrow(/invalid evidence date/);
    expect(() => nextBoundary(new Date("nope"), now)).toThrow(/invalid evidence date/);
  });
});

describe("malformed candidates and modes throw; unparseable dates are recorded, never used", () => {
  const ok = { kind: "publication" as const, date: d("2026-09-01T00:00:00Z") };
  it("throws on an unknown kind, a non-Date date, or a non-object candidate", () => {
    expect(() => resolveWorkDate([{ kind: "guess" as never, date: d("2026-01-01T00:00:00Z") }], now)).toThrow(/invalid date candidate/);
    expect(() => resolveWorkDate([ok, { kind: "source_work", date: "2026-01-01" as never }], now)).toThrow(/invalid date candidate/);
    expect(() => resolveWorkDate([ok, { kind: "source_work", date: 1767225600000 as never }], now)).toThrow(/invalid date candidate/);
    expect(() => resolveWorkDate([ok, null as never], now)).toThrow(/invalid date candidate/);
    expect(() => resolveWorkDate([ok, undefined as never], now)).toThrow(/invalid date candidate/);
  });
  it("throws before returning anything, even when other candidates are fine", () => {
    expect(() => resolveWorkDate([{ kind: "nope" as never, date: d("2026-01-01T00:00:00Z") }, ok], now)).toThrow(/invalid date candidate/);
  });
  it("a Date that does not parse is recorded as rejected and the publication bound still applies", () => {
    const r = resolveWorkDate([ok, { kind: "self_reported", date: new Date("nope") }], now);
    expect(r.date).toEqual(d("2026-09-01T00:00:00Z"));
    expect(r.rejected.map((x) => x.reason)).toEqual(["invalid"]);
  });
  it("receiptDate rejects an unknown support mode, even with no excerpt dates", () => {
    expect(() => receiptDate("both" as never, [d("2026-01-01T00:00:00Z")])).toThrow(/invalid support mode/);
    expect(() => receiptDate("both" as never, [])).toThrow(/invalid support mode/);
    expect(() => receiptDate(undefined as never, [])).toThrow(/invalid support mode/);
  });
});

describe("addMonthsUTC offsets", () => {
  const base = d("2026-01-31T12:00:00Z");
  it("rejects anything that is not a safe integer", () => {
    for (const bad of [NaN, Infinity, -Infinity, 1.5, -0.5, 2 ** 53, -(2 ** 53), "6" as never, null as never, undefined as never]) {
      expect(() => addMonthsUTC(base, bad), String(bad)).toThrow(/months must be a safe integer/);
    }
  });
  it("rejects an offset that leaves the representable date range", () => {
    expect(() => addMonthsUTC(d("2026-01-01T00:00:00Z"), 1e12)).toThrow(/out of range/);
    expect(() => addMonthsUTC(new Date(8.64e15), 1)).toThrow(/out of range|invalid/);
    expect(() => addMonthsUTC(new Date(-8.64e15), -1)).toThrow(/out of range|invalid/);
    // The offset itself stays in range but the end of the month does not: the result must still be rejected, never an Invalid Date.
    expect(() => addMonthsUTC(new Date(8.64e15), 0)).toThrow(/invalid result/);
  });
  it("accepts zero and negative whole offsets", () => {
    expect(addMonthsUTC(base, 0)).toEqual(base);
    expect(addMonthsUTC(d("2026-03-31T00:00:00Z"), -1)).toEqual(d("2026-02-28T00:00:00Z"));
  });
});

describe("collection arguments must be real arrays with no holes", () => {
  const good = d("2026-01-01T00:00:00Z");
  const notArrays = ["", "abc", {}, { length: 1, 0: good }, null, undefined, 5, new Set([good])];
  it("resolveWorkDate, receiptDate and validUntil throw for a non-array", () => {
    for (const bad of notArrays) {
      expect(() => resolveWorkDate(bad as never, now), String(bad)).toThrow(/candidates must be an array/);
      expect(() => receiptDate("joint", bad as never), String(bad)).toThrow(/excerpt dates must be an array/);
      expect(() => receiptDate("independent", bad as never), String(bad)).toThrow(/excerpt dates must be an array/);
      expect(() => validUntil(bad as never, now), String(bad)).toThrow(/receipt dates must be an array/);
    }
  });
  it("a hole in a sparse array is rejected like an explicit undefined", () => {
    const sparse = new Array(1) as never[];
    expect(() => resolveWorkDate(sparse as never, now)).toThrow(/invalid date candidate/);
    expect(() => receiptDate("joint", sparse as never)).toThrow(/invalid evidence date/);
    expect(() => receiptDate("independent", sparse as never)).toThrow(/invalid evidence date/);
    expect(() => validUntil(sparse as never, now)).toThrow(/invalid evidence date/);
    const holey = [good, , good] as never[];
    expect(() => validUntil(holey as never, now)).toThrow(/invalid evidence date/);
  });
  it("still accepts empty arrays", () => {
    expect(resolveWorkDate([], now)).toEqual({ date: null, rejected: [], missing: true });
    expect(receiptDate("joint", [])).toBeNull();
    expect(validUntil([], now)).toBeNull();
  });
});

describe("receiptDate applies the same date contract as the rest of the module", () => {
  const past = d("2026-01-01T00:00:00Z");
  const oneMsAhead = d("2026-11-05T00:00:00.001Z");
  const farFuture = d("2027-01-01T00:00:00Z");
  for (const mode of ["independent", "joint"] as const) {
    it(`${mode}: rejects a future excerpt date alone, with a past one, and with a missing one`, () => {
      expect(() => receiptDateAt(mode, [farFuture], now)).toThrow(/in the future/);
      expect(() => receiptDateAt(mode, [past, farFuture], now)).toThrow(/in the future/);
      expect(() => receiptDateAt(mode, [farFuture, past], now)).toThrow(/in the future/);
      expect(() => receiptDateAt(mode, [null, farFuture], now)).toThrow(/in the future/);
      expect(() => receiptDateAt(mode, [oneMsAhead], now)).toThrow(/in the future/);
    });
    it(`${mode}: accepts an excerpt date exactly equal to now`, () => {
      expect(receiptDateAt(mode, [now], now)).toEqual(now);
    });
    it(`${mode}: requires a valid now`, () => {
      expect(() => receiptDateAt(mode, [past], new Date("nope"))).toThrow(/invalid now/);
      expect(() => receiptDateAt(mode, [], new Date("nope"))).toThrow(/invalid now/);
      expect(() => receiptDateAt(mode, [past], undefined as never)).toThrow(/invalid now/);
    });
  }
});
