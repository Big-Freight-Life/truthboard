import { describe, expect, it } from "vitest";
import { REVEAL_SAFETY_LIMIT, REVEAL_USAGE_KEEP_DAYS, centralDay, daysBefore, effectiveRevealLimit, nextCentralMidnight, revealAllowance, revealUsageCutoff } from "../src/reveal-limit";

const utc = (iso: string) => Date.parse(iso);

describe("the reveal safety limit (spec 2b)", () => {
  it("is 100 a day, the same for every company", () => {
    expect(REVEAL_SAFETY_LIMIT).toBe(100);
  });

  it("allows the 100th reveal of a day and refuses the 101st, saying when reveals open again", () => {
    const at = utc("2027-01-15T18:00:00Z");
    expect(revealAllowance(99, null, at)).toEqual({ allowed: true, limit: 100, used: 100 });
    expect(revealAllowance(100, null, at)).toEqual({ allowed: false, limit: 100, kind: "safety", reopensAt: utc("2027-01-16T06:00:00Z") });
    expect(revealAllowance(250, null, at)).toMatchObject({ allowed: false, kind: "safety" });
    expect(revealAllowance(0, null, at)).toEqual({ allowed: true, limit: 100, used: 1 });
  });

  it("applies a lower operator quota until spec 13a item 2 is decided, never a higher one", () => {
    expect(effectiveRevealLimit(5)).toEqual({ limit: 5, kind: "quota" });
    expect(effectiveRevealLimit(0)).toEqual({ limit: 0, kind: "quota" });
    expect(effectiveRevealLimit(100)).toEqual({ limit: 100, kind: "safety" });
    expect(effectiveRevealLimit(500)).toEqual({ limit: 100, kind: "safety" });
    expect(effectiveRevealLimit(null)).toEqual({ limit: 100, kind: "safety" });
    // A quota that isn't a whole number of reveals never loosens the limit: it is read as none.
    for (const bad of [Number.NaN, -1, 2.5, Number.POSITIVE_INFINITY]) expect(effectiveRevealLimit(bad)).toEqual({ limit: 0, kind: "quota" });
    const at = utc("2027-01-15T18:00:00Z");
    expect(revealAllowance(4, 5, at)).toEqual({ allowed: true, limit: 5, used: 5 });
    expect(revealAllowance(5, 5, at)).toMatchObject({ allowed: false, limit: 5, kind: "quota" });
    expect(revealAllowance(0, 0, at)).toMatchObject({ allowed: false, limit: 0, kind: "quota" });
  });

  it("refuses when the count is unreadable rather than allowing", () => {
    const at = utc("2027-01-15T18:00:00Z");
    for (const bad of [Number.NaN, -1, 1.5]) expect(revealAllowance(bad, null, at)).toMatchObject({ allowed: false });
  });

  it("counts by the U.S. Central calendar day", () => {
    // Winter (CST, UTC-6): Central midnight is 06:00 UTC.
    expect(centralDay(utc("2027-01-15T05:59:59.999Z"))).toBe("2027-01-14");
    expect(centralDay(utc("2027-01-15T06:00:00Z"))).toBe("2027-01-15");
    // Summer (CDT, UTC-5): Central midnight is 05:00 UTC.
    expect(centralDay(utc("2027-07-04T04:59:59.999Z"))).toBe("2027-07-03");
    expect(centralDay(utc("2027-07-04T05:00:00Z"))).toBe("2027-07-04");
    // Across a year end.
    expect(centralDay(utc("2027-01-01T05:00:00Z"))).toBe("2026-12-31");
  });

  it("follows daylight saving: second Sunday in March and first Sunday in November, at 2 AM local", () => {
    // 2027: DST starts Mar 14 at 08:00 UTC (2 AM CST) and ends Nov 7 at 07:00 UTC (2 AM CDT).
    expect(centralDay(utc("2027-03-14T06:00:00Z"))).toBe("2027-03-14"); // midnight CST
    expect(nextCentralMidnight(utc("2027-03-14T12:00:00Z"))).toBe(utc("2027-03-15T05:00:00Z")); // a 23-hour day
    expect(nextCentralMidnight(utc("2027-03-13T12:00:00Z"))).toBe(utc("2027-03-14T06:00:00Z"));
    expect(centralDay(utc("2027-11-07T05:00:00Z"))).toBe("2027-11-07"); // midnight CDT
    expect(nextCentralMidnight(utc("2027-11-07T12:00:00Z"))).toBe(utc("2027-11-08T06:00:00Z")); // a 25-hour day
    expect(nextCentralMidnight(utc("2027-11-06T12:00:00Z"))).toBe(utc("2027-11-07T05:00:00Z"));
    // Between 1 and 2 AM on the November change day, both the first and the repeated hour are Nov 7.
    expect(centralDay(utc("2027-11-07T06:30:00Z"))).toBe("2027-11-07");
    expect(centralDay(utc("2027-11-07T07:30:00Z"))).toBe("2027-11-07");
    // 2026: Mar 8 and Nov 1.
    expect(centralDay(utc("2026-03-08T07:59:59Z"))).toBe("2026-03-08");
    expect(nextCentralMidnight(utc("2026-11-01T10:00:00Z"))).toBe(utc("2026-11-02T06:00:00Z"));
  });

  it("opens again exactly at the next Central midnight, which starts a new day", () => {
    for (const iso of ["2027-01-15T06:00:00Z", "2027-01-16T05:59:59.999Z", "2027-07-04T05:00:00Z", "2027-12-31T23:00:00Z"]) {
      const at = utc(iso);
      const next = nextCentralMidnight(at);
      expect(next).toBeGreaterThan(at);
      expect(centralDay(next)).not.toBe(centralDay(at));
      expect(centralDay(next - 1)).toBe(centralDay(at));
    }
  });
});

describe("(JOB1 retention) how many days of reveal counts are kept", () => {
  it("counts whole calendar days back, across months, years and a leap day", () => {
    expect(daysBefore("2027-03-01", 1)).toBe("2027-02-28");
    expect(daysBefore("2028-03-01", 1)).toBe("2028-02-29");
    expect(daysBefore("2027-01-01", 1)).toBe("2026-12-31");
    expect(daysBefore("2027-01-15", 30)).toBe("2026-12-16");
    expect(daysBefore("2027-01-15", 0)).toBe("2027-01-15");
  });

  it("gives an empty string, which sorts before every day, for anything malformed, so a prune deletes nothing", () => {
    for (const bad of ["", "2027-1-15", "2027-01-15T00:00", "2027-02-30", "2027-13-01", "x027-01-15"]) expect(daysBefore(bad, 1)).toBe("");
    for (const n of [-1, 1.5, Number.NaN]) expect(daysBefore("2027-01-15", n)).toBe("");
    expect("" < "0000-01-01").toBe(true);
  });

  it("keeps today and the 30 Central days before it", () => {
    expect(REVEAL_USAGE_KEEP_DAYS).toBe(30);
    expect(revealUsageCutoff(Date.parse("2027-01-15T18:00:00Z"))).toBe("2026-12-16");
    // 05:30 UTC on Jan 16 is still Jan 15 in Central time.
    expect(revealUsageCutoff(Date.parse("2027-01-16T05:30:00Z"))).toBe("2026-12-16");
    expect(revealUsageCutoff(Date.parse("2027-01-16T06:00:00Z"))).toBe("2026-12-17");
  });
});
