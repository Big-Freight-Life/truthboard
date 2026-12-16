/// <reference types="vite/client" />
/**
 * B1: the reveal safety limit, counted per company per U.S. Central day and checked with the count in one transaction.
 *  - the 100th reveal of a day is allowed and the 101st refused, with when reveals open again and nothing counted;
 *  - each company counts on its own, and a new Central day starts at zero;
 *  - a lower operator quota applies until spec 13a item 2 is decided;
 *  - a reveal that fails after the count (a thrown transaction) counts nothing.
 */
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import type { Id } from "../_generated/dataModel";
import schema from "../schema";
import { modules } from "../test.setup";
import { REVEAL_USAGE_PRUNE_BATCH, pruneRevealUsage, revealLimitReached, takeRevealAllowance } from "./revealLimit";

const utc = (iso: string) => Date.parse(iso);
const NOON = utc("2027-01-15T18:00:00Z"); // noon Central, Jan 15
const NEXT_MIDNIGHT = utc("2027-01-16T06:00:00Z");

async function world(quota = 100) {
  const t = convexTest(schema, modules);
  const company = await t.run((ctx) => ctx.db.insert("companies", { name: "Acme", nameKey: "acme", website: "https://acme.example", domainVerified: true, status: "approved", revealQuota: quota }));
  const other = await t.run((ctx) => ctx.db.insert("companies", { name: "Other", nameKey: "other", website: "https://other.example", domainVerified: true, status: "approved", revealQuota: quota }));
  return { t, company, other };
}
const take = (t: ReturnType<typeof convexTest>, company: Id<"companies">, at = NOON) => t.run((ctx) => takeRevealAllowance(ctx, company, at));
const reached = (t: ReturnType<typeof convexTest>, company: Id<"companies">, at = NOON) => t.run((ctx) => revealLimitReached(ctx, company, at));
const usage = (t: ReturnType<typeof convexTest>) => t.run((ctx) => ctx.db.query("revealUsage").collect());

describe("reveal safety limit (B1)", () => {
  it("allows 100 reveals a day and refuses the 101st with when reveals open again, counting nothing more", async () => {
    const { t, company } = await world();
    for (let i = 1; i <= 100; i++) expect(await take(t, company)).toEqual({ allowed: true, limit: 100, used: i });
    expect(await reached(t, company)).toEqual({ kind: "safety", reopensAt: NEXT_MIDNIGHT });
    expect(await take(t, company)).toEqual({ allowed: false, limit: 100, kind: "safety", reopensAt: NEXT_MIDNIGHT });
    expect(await take(t, company)).toMatchObject({ allowed: false });
    expect((await usage(t)).map((row) => [row.day, row.used])).toEqual([["2027-01-15", 100]]);
  });

  it("says nothing before the limit is reached", async () => {
    const { t, company } = await world();
    expect(await reached(t, company)).toBeNull();
    for (let i = 0; i < 99; i++) await take(t, company);
    expect(await reached(t, company)).toBeNull();
  });

  it("starts each U.S. Central day at zero, at Central midnight", async () => {
    const { t, company } = await world(3);
    for (let i = 0; i < 3; i++) await take(t, company, utc("2027-01-16T05:59:00Z"));
    expect(await take(t, company, utc("2027-01-16T05:59:59.999Z"))).toMatchObject({ allowed: false, reopensAt: NEXT_MIDNIGHT });
    expect(await take(t, company, NEXT_MIDNIGHT)).toEqual({ allowed: true, limit: 3, used: 1 });
    expect((await usage(t)).map((row) => [row.day, row.used]).sort()).toEqual([["2027-01-15", 3], ["2027-01-16", 1]]);
  });

  it("counts each company on its own", async () => {
    const { t, company, other } = await world(2);
    await take(t, company); await take(t, company);
    expect(await take(t, company)).toMatchObject({ allowed: false });
    expect(await take(t, other)).toEqual({ allowed: true, limit: 2, used: 1 });
    expect(await reached(t, other)).toBeNull();
  });

  it("applies a lower operator quota, as the quota, never a higher one", async () => {
    const low = await world(5);
    for (let i = 0; i < 5; i++) await take(low.t, low.company);
    expect(await take(low.t, low.company)).toEqual({ allowed: false, limit: 5, kind: "quota", reopensAt: NEXT_MIDNIGHT });
    expect(await reached(low.t, low.company)).toEqual({ kind: "quota", reopensAt: NEXT_MIDNIGHT });
    const none = await world(0);
    expect(await take(none.t, none.company)).toMatchObject({ allowed: false, limit: 0, kind: "quota" });
    expect(await usage(none.t)).toEqual([]);
    const high = await world(50);
    await high.t.run((ctx) => ctx.db.patch(high.company, { revealQuota: 5000 }));
    for (let i = 0; i < 100; i++) await take(high.t, high.company);
    expect(await take(high.t, high.company)).toMatchObject({ allowed: false, limit: 100, kind: "safety" });
  });

  it("refuses a company that doesn't exist, counting nothing", async () => {
    const { t, company } = await world();
    await t.run((ctx) => ctx.db.delete(company));
    expect(await take(t, company)).toMatchObject({ allowed: false, limit: 0 });
    expect(await usage(t)).toEqual([]);
  });

  it("counts nothing when the reveal's transaction fails after the check", async () => {
    const { t, company } = await world();
    await expect(t.run(async (ctx) => {
      expect(await takeRevealAllowance(ctx, company, NOON)).toMatchObject({ allowed: true, used: 1 });
      throw new Error("the grant failed");
    })).rejects.toThrow("the grant failed");
    expect(await usage(t)).toEqual([]);
    expect(await take(t, company)).toEqual({ allowed: true, limit: 100, used: 1 });
  });

  it("reads two rows for one day as their total, and keeps counting on one", async () => {
    const { t, company } = await world(10);
    await t.run(async (ctx) => {
      await ctx.db.insert("revealUsage", { companyId: company, day: "2027-01-15", used: 4, updatedAt: 1 });
      await ctx.db.insert("revealUsage", { companyId: company, day: "2027-01-15", used: 5, updatedAt: 1 });
    });
    expect(await take(t, company)).toEqual({ allowed: true, limit: 10, used: 10 });
    expect(await take(t, company)).toMatchObject({ allowed: false });
    expect(await reached(t, company)).toMatchObject({ kind: "quota" });
    expect((await usage(t)).map((row) => row.used)).toEqual([10]);
  });
});

describe("(JOB1 retention) pruning past days of reveal counts", () => {
  const prune = (t: ReturnType<typeof convexTest>, now = NOON) => t.run((ctx) => pruneRevealUsage(ctx, { now }));
  const addDay = (t: ReturnType<typeof convexTest>, companyId: Id<"companies">, day: string, used = 5) =>
    t.run((ctx) => ctx.db.insert("revealUsage", { companyId, day, used, updatedAt: 0 }));

  it("deletes days more than 30 Central days old for every company, and keeps the cutoff day and today", async () => {
    const { t, company, other } = await world();
    for (const day of ["2026-11-01", "2026-12-15"]) await addDay(t, company, day);
    await addDay(t, other, "2026-12-01");
    for (const day of ["2026-12-16", "2027-01-14"]) await addDay(t, company, day);
    await take(t, company);
    expect(await prune(t)).toEqual({ deleted: 3, more: false });
    expect((await usage(t)).map((row) => row.day).sort()).toEqual(["2026-12-16", "2027-01-14", "2027-01-15"]);
    expect(await prune(t)).toEqual({ deleted: 0, more: false });
  });

  it("never changes a limit decision: today's count survives, and the 101st reveal is still refused", async () => {
    const { t, company } = await world();
    await addDay(t, company, "2026-10-01", 100);
    for (let i = 0; i < 100; i++) await take(t, company);
    await prune(t);
    expect((await usage(t)).map((row) => [row.day, row.used])).toEqual([["2027-01-15", 100]]);
    expect(await take(t, company)).toEqual({ allowed: false, limit: 100, kind: "safety", reopensAt: NEXT_MIDNIGHT });
    expect(await reached(t, company)).toEqual({ kind: "safety", reopensAt: NEXT_MIDNIGHT });
  });

  it("works in bounded batches, oldest first, and says when more is left", async () => {
    expect(REVEAL_USAGE_PRUNE_BATCH).toBe(200);
    const { t, company } = await world();
    const days = Array.from({ length: REVEAL_USAGE_PRUNE_BATCH + 5 }, (_, i) => new Date(Date.UTC(2026, 0, 1) + i * 86_400_000).toISOString().slice(0, 10));
    await t.run(async (ctx) => { for (const day of days) await ctx.db.insert("revealUsage", { companyId: company, day, used: 1, updatedAt: 0 }); });
    expect(await prune(t)).toEqual({ deleted: REVEAL_USAGE_PRUNE_BATCH, more: true });
    expect((await usage(t)).map((row) => row.day).sort()).toEqual(days.slice(REVEAL_USAGE_PRUNE_BATCH));
    expect(await prune(t)).toEqual({ deleted: 5, more: false });
    expect(await usage(t)).toEqual([]);
  });
});
