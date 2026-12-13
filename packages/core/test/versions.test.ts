import { describe, expect, it } from "vitest";
import { assertVersion, isGeneration, isVersion, nextVersion } from "../src/versions";

const BAD = [0, -1, 1.5, NaN, Infinity, -Infinity, 2 ** 53, 2 ** 53 + 1, "1", null, undefined, {}];

describe("isVersion / isGeneration", () => {
  it("accepts only positive safe integers as versions", () => {
    for (const ok of [1, 2, 41, Number.MAX_SAFE_INTEGER]) expect(isVersion(ok), String(ok)).toBe(true);
    for (const bad of BAD) expect(isVersion(bad), String(bad)).toBe(false);
  });
  it("accepts non-negative safe integers as generations", () => {
    for (const ok of [0, 1, Number.MAX_SAFE_INTEGER]) expect(isGeneration(ok), String(ok)).toBe(true);
    for (const bad of [-1, 1.5, NaN, Infinity, 2 ** 53, "0", null]) expect(isGeneration(bad), String(bad)).toBe(false);
  });
});

describe("assertVersion", () => {
  it("throws a labelled error for every invalid value", () => {
    for (const bad of BAD) expect(() => assertVersion(bad, "job version"), String(bad)).toThrow(/invalid job version/);
    expect(() => assertVersion(7, "job version")).not.toThrow();
  });
});

describe("nextVersion", () => {
  it("increments", () => {
    expect(nextVersion(1, "x")).toBe(2);
    expect(nextVersion(Number.MAX_SAFE_INTEGER - 1, "x")).toBe(Number.MAX_SAFE_INTEGER);
  });
  it("refuses to increment past the safe-integer range instead of reusing a version", () => {
    expect(() => nextVersion(Number.MAX_SAFE_INTEGER, "job version")).toThrow(/job version exhausted/);
  });
  it("refuses to increment an invalid version", () => {
    for (const bad of [0, -1, 1.5, NaN, 2 ** 53]) expect(() => nextVersion(bad, "x"), String(bad)).toThrow(/invalid x/);
  });
});
