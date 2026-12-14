import { describe, expect, it } from "vitest";
import { EgressError, resolveTxt, type TxtResolverLike } from "../src/index";

/** A resolver double: answers from a map, records every name asked, and can hang until cancelled. */
function fake(answers: Record<string, string[][] | NodeJS.ErrnoException>, opts: { hang?: boolean } = {}) {
  const asked: string[] = [];
  let cancelled = 0;
  const resolver: TxtResolverLike = {
    resolveTxt(name) {
      asked.push(name);
      if (opts.hang) return new Promise(() => {});
      const answer = answers[name];
      if (answer instanceof Error) return Promise.reject(answer);
      return Promise.resolve(answer ?? []);
    },
    cancel() {
      cancelled += 1;
    },
  };
  return { factory: () => resolver, asked, cancelled: () => cancelled };
}
const code = (error: unknown) => (error instanceof EgressError ? error.code : String(error));
const errno = (c: string) => Object.assign(new Error(c), { code: c }) as NodeJS.ErrnoException;

describe("resolveTxt (egress)", () => {
  it("returns the TXT records of a public hostname", async () => {
    const r = fake({ "_truthboard.northwind.example": [["truthboard-verify=abc"], ["v=spf1 -all"]] });
    expect(await resolveTxt("_truthboard.northwind.example", { factory: r.factory })).toEqual([["truthboard-verify=abc"], ["v=spf1 -all"]]);
    expect(r.asked).toEqual(["_truthboard.northwind.example"]);
  });

  it("treats no record or no such name as an empty answer", async () => {
    for (const c of ["ENODATA", "ENOTFOUND"]) {
      expect(await resolveTxt("_truthboard.n.example", { factory: fake({ "_truthboard.n.example": errno(c) }).factory }).then((records) => records, code), c).toEqual([]);
    }
  });

  it("refuses an IP literal, a malformed name, localhost and internal suffixes before asking DNS", async () => {
    for (const name of ["10.0.0.1", "::1", "-bad.example", "a..b", "localhost", "x.localhost", "printer.local", "db.internal", "", "x".repeat(254)]) {
      const r = fake({});
      expect(await resolveTxt(name, { factory: r.factory }).then(() => "ok", code), name).toBe("invalid_url");
      expect(r.asked, name).toEqual([]);
    }
  });

  it("checks every label and the whole name at their limits, case-insensitively", async () => {
    const label63 = "a".repeat(63);
    const name253 = `${label63}.${label63}.${label63}.${"a".repeat(61)}`;
    expect(name253).toHaveLength(253);
    const accepted = [name253, `${label63}.example`, "_Truthboard.NorthWind.Example", "a-b.example"];
    for (const name of accepted) expect(await resolveTxt(name, { factory: fake({}).factory }).then(() => "ok", code), name).toBe("ok");
    const refused = [`${name253}a`, `${"a".repeat(64)}.example`, "example", "bad-.example", "a.123", "printer.LOCAL", "a b.example"];
    for (const name of refused) {
      const r = fake({});
      expect(await resolveTxt(name, { factory: r.factory }).then(() => "ok", code), name).toBe("invalid_url");
      expect(r.asked, name).toEqual([]);
    }
  });

  it("times out and cancels the lookup", async () => {
    const r = fake({}, { hang: true });
    expect(await resolveTxt("_truthboard.n.example", { factory: r.factory, timeoutMs: 20 }).then(() => "ok", code)).toBe("timeout");
    expect(r.cancelled()).toBe(1);
  });

  it("reports other DNS failures as dns_failed", async () => {
    expect(await resolveTxt("_truthboard.n.example", { factory: fake({ "_truthboard.n.example": errno("ESERVFAIL") }).factory }).then(() => "ok", code)).toBe("dns_failed");
  });

  it("caps the answer: at most 20 records of at most 2,048 characters each, longer ones dropped", async () => {
    const many = Array.from({ length: 30 }, (_, i) => [`r${i}`]);
    expect(await resolveTxt("a.example", { factory: fake({ "a.example": many }).factory })).toHaveLength(20);
    const long = [["x".repeat(2049)], ["ok"]];
    expect(await resolveTxt("a.example", { factory: fake({ "a.example": long }).factory })).toEqual([["ok"]]);
    // A record's length is its chunks joined: exactly 2,048 is kept, one more is dropped.
    const edge = [["x".repeat(2000), "y".repeat(48)], ["x".repeat(2000), "y".repeat(49)]];
    expect(await resolveTxt("a.example", { factory: fake({ "a.example": edge }).factory })).toEqual([edge[0]]);
  });

  it("refuses a timeout outside 1 ms to 30 s", async () => {
    for (const timeoutMs of [0, 30_001, Number.NaN]) {
      expect(await resolveTxt("a.example", { factory: fake({}).factory, timeoutMs }).then(() => "ok", code), String(timeoutMs)).toBe("invalid_options");
    }
  });
});
